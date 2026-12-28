"""Fit an image-to-character head using frozen Base context and local strokes."""

import argparse
import io
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
from features import CHUNK, SCALE
from local import LOCAL_SCALE
from network import NameNet
from prepare import ALPHABET
from provenance import (
    digest, load_projection, model_sources, read_selection, split_digest, write_record,
)
from torch import nn
from train import greedy
from typeset import EXTRA_CHUNKS
from vision import COLS, DIMS, LEVELS

DIM = len(LEVELS) * DIMS
SYMBOLS = len(ALPHABET)
BATCH = 128
SEED = 30108


class FusedHead(nn.Module):
    def __init__(self, compact=None):
        super().__init__()
        c = 96
        self.context = nn.Sequential(
            nn.BatchNorm2d(DIM),
            nn.Dropout(0.10),
            nn.Conv2d(DIM, 2 * c, 1, bias=False),
            nn.BatchNorm2d(2 * c),
        )
        nn.init.constant_(self.context[-1].weight, 0.08)
        small = NameNet(SYMBOLS)
        if compact is not None:
            small.load_state_dict(torch.load(compact, map_location="cpu", weights_only=True))
        self.output = small.layers[5:]

    def forward(self, features, ink):
        # Add two sub-column predictions at each of the 24 patch positions.
        context = self.context(features.transpose(1, 2).unsqueeze(2)).squeeze(2)
        sequence = context.transpose(1, 2) + ink
        sequence = sequence.reshape(-1, COLS * 2, 96).transpose(1, 2).unsqueeze(2)
        return self.output(sequence).squeeze(2).transpose(1, 2)


def data(kind, cap, directory):
    xs = []
    ys = []
    zs = []
    for number in range(999):
        path = kind + f"-{number:04d}.npz"
        cached = Path("features") / path
        if not cached.exists() or (cap is not None and number >= cap):
            break
        with np.load(cached) as base, np.load(Path(directory) / path) as ink:
            x, z, y = base["x"], ink["x"], base["labels"]
            if (
                y.ndim != 2 or y.shape[1] != 41 or not 0 < len(y) <= CHUNK
                or x.shape != (len(y), COLS, DIM) or x.dtype != np.int8
                or z.shape != (len(y), COLS, 192) or z.dtype != np.uint8
                or y.dtype != np.uint8 or y.max() >= SYMBOLS
                or not np.array_equal(y, ink["labels"])
            ):
                raise ValueError("Invalid or misaligned feature and stroke cache: " + path)
            xs.append(x)
            zs.append(z)
            ys.append(y)
    if not xs:
        raise FileNotFoundError("Missing " + kind + " features")
    return np.concatenate(xs), np.concatenate(zs), np.concatenate(ys)


def inputs(batch, index):
    x, z, y = batch
    return (
        torch.from_numpy(x[index]).float() / SCALE,
        torch.from_numpy(z[index]).float() / LOCAL_SCALE,
        torch.from_numpy(y[index]).long(),
    )


@torch.no_grad()
def score(net, rows, baseline=False):
    net.eval()
    correct = total = pairs = paired = 0
    for start in range(0, len(rows[0]), BATCH):
        x, z, y = inputs(rows, slice(start, start + BATCH))
        if baseline:
            logits = (
                net.output(z.reshape(-1, COLS * 2, 96).transpose(1, 2).unsqueeze(2))
                .squeeze(2)
                .transpose(1, 2)
            )
        else:
            logits = net(x, z)
        for seq, target in zip(logits.argmax(-1).numpy(), y.numpy()):
            s = "".join(ALPHABET[c] for c in target if c)
            ok = greedy(seq) == s
            correct += int(ok)
            if " " in s:
                paired += 1
                pairs += int(ok)
            total += 1
    net.train()
    return correct, total, pairs, paired


def train(args):
    if args.epochs < 1 or (args.chunks is not None and args.chunks < 1):
        raise ValueError("Epochs and chunks must be positive")
    head = Path(args.out + ".pt")
    manifest = Path(args.out + ".pt.json")
    latest = Path(args.out + "-latest.pt")
    if not args.resume and any(path.exists() for path in (head, manifest, latest)):
        raise FileExistsError("Output already exists. Use --resume or choose another --out.")
    torch.manual_seed(SEED)
    rng = np.random.default_rng(SEED)
    _, _, projection_sha = load_projection(Path("features"), pin=not args.resume)
    compact = Path(args.compact).read_bytes()
    sources = model_sources(compact, projection_sha)
    marker = Path(args.strokes) / "compact.sha256"
    if not marker.is_file() or marker.read_text().strip() != sources["compact_sha256"]:
        raise ValueError("Missing or mismatched compact reader checksum in stroke cache")
    options = {
        "epochs": args.epochs, "chunks": args.chunks, "typeset": args.typeset,
        "bfloat": args.bfloat, "batch": BATCH, "seed": SEED,
        "scale": SCALE, "local_scale": LOCAL_SCALE, "alphabet": ALPHABET,
    }
    if args.resume:
        selected, _ = read_selection(head, sources)
        bundle = torch.load(latest, map_location="cpu", weights_only=True)
        if (
            bundle.get("selected") != selected
            or selected.get("options") != options
            or selected.get("best") != bundle["best"]
            or not 1 <= selected["epoch"] <= bundle["epoch"] <= args.epochs
        ):
            raise ValueError("Incompatible checkpoint, selected head or fusion options")
    val = data("validation", None, args.strokes)
    examples = data("train", args.chunks, args.strokes)
    if len(val[0]) != 2560:
        raise ValueError("Incomplete validation cache")
    expected = 262232 if not args.chunks else min(CHUNK * args.chunks, 262232)
    if len(examples[0]) != expected:
        raise ValueError("Incomplete training cache")
    if args.typeset:
        additional = data("extra", None, args.strokes)
        if len(additional[0]) != CHUNK * EXTRA_CHUNKS:
            raise ValueError("Incomplete typeset cache")
        examples = tuple(np.concatenate([part, extra]) for part, extra in zip(examples, additional))
        del additional
    n = len(examples[0])
    cache = {"training": split_digest(examples), "validation": split_digest(val)}
    print("Fitting the Base decoder with", n, "lines. Validation", len(val[0]), flush=True)
    net = FusedHead(io.BytesIO(compact)).to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(
        [{"params": net.context.parameters()}, {"params": net.output.parameters()}],
        lr=0.001,
        weight_decay=0.005,
    )
    ctc = nn.CTCLoss(blank=0, zero_infinity=True)
    best = -1
    steps = (n + BATCH - 1) // BATCH
    start_epoch = 0
    if args.resume:
        if bundle["count"] != n or selected.get("cache") != cache:
            raise ValueError("Training or validation cache changed since the checkpoint")
        net.load_state_dict(bundle["net"])
        opt.load_state_dict(bundle["opt"])
        rng.bit_generator.state = bundle["rng"]
        torch.set_rng_state(bundle["torch"])
        start_epoch, best = bundle["epoch"], bundle["best"]
    print("Reference crop without Base features", score(net, val, True), flush=True)
    for epoch in range(start_epoch, args.epochs):
        start = time.monotonic()
        order = rng.permutation(n)
        losses = []
        for step in range(steps):
            indices = order[step * BATCH : (step + 1) * BATCH]
            x, z, y = inputs(examples, indices)
            lengths = (y > 0).sum(1)
            progress = (epoch + step / steps) / args.epochs
            warmup = min(1.0, 0.25 + (step + epoch * steps) / 120)
            factor = warmup * (0.06 + 0.94 * (1 + math.cos(math.pi * progress)) / 2)
            opt.param_groups[0]["lr"] = 0.0022 * factor
            opt.param_groups[1]["lr"] = 0.00065 * factor
            opt.zero_grad(set_to_none=True)
            with torch.autocast(device_type="cpu", dtype=torch.bfloat16, enabled=args.bfloat):
                logits = net(x, z)
            log_prob = logits.float().log_softmax(-1).transpose(0, 1)
            loss = ctc(log_prob, y, torch.full((len(x),), log_prob.shape[0]), lengths)
            if not torch.isfinite(loss):
                raise ValueError("Non-finite training loss")
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 5.0)
            opt.step()
            losses.append(loss.item())
            if step % 400 == 399 or (epoch == 0 and step in (0, 49, 149, 249)):
                print(
                    "epoch",
                    epoch + 1,
                    step + 1,
                    "of",
                    steps,
                    "loss",
                    round(float(np.mean(losses[-50:])), 4),
                    "lines per second",
                    round((step + 1) * BATCH / (time.monotonic() - start)),
                    flush=True,
                )
        correct, total, pairs, paired = score(net, val)
        merit = correct + pairs
        print(
            "epoch",
            epoch + 1,
            "validation",
            correct,
            "of",
            total,
            "multiword",
            pairs,
            "of",
            paired,
            "time",
            round(time.monotonic() - start, 1),
            flush=True,
        )
        new_best = merit > best
        if new_best:
            best = merit
            temp = Path(args.out + "-best-tmp.pt")
            torch.save(net.state_dict(), temp)
            selected = {
                "sources": sources, "options": options, "cache": cache,
                "epoch": epoch + 1, "best": best, "selected_sha256": digest(temp.read_bytes()),
            }
        torch.save(
            {
                "net": net.state_dict(),
                "opt": opt.state_dict(),
                "rng": rng.bit_generator.state,
                "torch": torch.get_rng_state(),
                "epoch": epoch + 1,
                "best": best,
                "count": n,
                "selected": selected,
            },
            args.out + "-tmp.pt",
        )
        # Stage both writes before replacing any previous good checkpoint.
        if new_best:
            write_record(manifest, json.dumps(selected, sort_keys=True, indent=2))
            temp.replace(head)
        Path(args.out + "-tmp.pt").replace(latest)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("compact")
    p.add_argument("--strokes", default="strokes")
    p.add_argument("--chunks", type=int)
    p.add_argument("--typeset", action="store_true")
    p.add_argument("--epochs", type=int, default=8)
    p.add_argument("--resume", action="store_true")
    p.add_argument("--bfloat", action="store_true")
    p.add_argument("--out", default="fused")
    train(p.parse_args())
