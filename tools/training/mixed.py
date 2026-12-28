"""Optional compact-reader adaptation on real handwriting plus typeset renderings.

The extra lines use shuffled training labels, with case, size and spacing
varied independently. They give the same network examples of lower-case
letter shapes and narrow spaces. No pupil data or evaluation labels are used.
"""

import argparse
import math
import time
import tempfile
from pathlib import Path

import cv2
import numpy as np
import torch
from network import NameNet
from PIL import ImageFont
from prepare import ALPHABET
from train import Crops, score

SEED = 426191
ROOT = Path(__file__).resolve().parents[2]


def fonts():
    paths = sorted((ROOT / "src/assets/fonts").glob("Liberation*.ttf"))
    assert len(paths) == 5
    return [
        ImageFont.truetype(str(path), size, layout_engine=ImageFont.Layout.BASIC)
        for path in paths
        for size in (17, 23, 31, 43)
    ]


def render(font, label, rng):
    # Rendering one line keeps ascenders, descenders and natural spaces.
    mode = rng.random()
    words = label.title() if mode < 0.75 else (label.lower() if mode < 0.83 else label)
    mask = font.getmask(words, mode="L")
    image = np.asarray(mask, dtype=np.uint8).reshape(mask.size[1], mask.size[0])
    x, y, w, h = cv2.boundingRect((image > 60).astype(np.uint8))
    image = image[y : y + h, x : x + w]
    width = int(np.clip(w * 18 / h * rng.uniform(0.75, 1.16), 16, 236))
    height = rng.integers(16, 21)
    dx = rng.integers(4, 11)
    dy = (24 - height) / 2 + rng.uniform(-1, 1)
    shear = rng.uniform(-2.2, 2.2)
    tilt = rng.uniform(-1.6, 1.6)
    matrix = np.array(
        [[width / w, shear / h, dx - shear / 2], [tilt / w, height / h, dy - tilt / 2]]
    )
    output = cv2.warpAffine(image, matrix, (256, 24))
    if rng.random() < 0.45:
        output = cv2.GaussianBlur(output, (3, 3), float(rng.uniform(0.35, 0.9)))
    return cv2.convertScaleAbs(output, alpha=rng.uniform(0.82, 1.25))


def train(args):
    torch.manual_seed(SEED)
    cv2.setNumThreads(1)
    rng = np.random.default_rng(SEED)
    styles = fonts()
    data = Crops("train")
    val = Crops("validation")
    sample = np.random.default_rng(2027).permutation(len(val.x))[:4096]
    single = np.flatnonzero(
        (data.lengths <= 13) & ~(data.labels == ALPHABET.index(" ")).any(axis=1)
    )
    net = NameNet(len(ALPHABET))
    net.load_state_dict(torch.load(args.compact, weights_only=True, map_location="cpu"))
    net.to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(net.parameters(), lr=0.0003, weight_decay=0.003)
    ctc = torch.nn.CTCLoss(blank=0, zero_infinity=True)
    start = time.monotonic()

    def report(step):
        print(
            "step",
            step,
            "single",
            score(net, val, sample),
            "paired",
            score(net, val, sample, True),
            "seconds",
            round(time.monotonic() - start),
            flush=True,
        )

    report(0)
    for step in range(args.steps):
        pair = step % 2 == 1
        real = 48 if pair else 96
        count = 16
        batch, labels, lengths = data.batch(rng.integers(len(data.x), size=96), rng, pair)
        if not pair:
            batch = torch.nn.functional.pad(batch, (0, 128))
            labels = torch.nn.functional.pad(labels, (0, 21))
        generated = np.zeros((count, 24, 256), dtype=np.uint8)
        targets = np.zeros((count, 41), dtype=np.int64)
        for k, ids in enumerate(rng.choice(single, size=(count, 3))):
            fields = 3 if rng.random() < 0.07 else 2
            label = " ".join(
                "".join(ALPHABET[c] for c in data.labels[i] if c) for i in ids[:fields]
            )
            generated[k] = render(styles[rng.integers(len(styles))], label, rng)
            targets[k, : len(label)] = [ALPHABET.index(c) for c in label]
        images = torch.cat([batch, torch.from_numpy(generated[:, None]).float() / 255])
        images = images.contiguous(memory_format=torch.channels_last)
        labels = torch.cat([labels, torch.from_numpy(targets)])
        lengths = (labels > 0).sum(1)
        opt.param_groups[0]["lr"] = (
            0.000035 + 0.00033 * (1 + math.cos(math.pi * step / args.steps)) / 2
        )
        opt.zero_grad(set_to_none=True)
        with torch.autocast(device_type="cpu", dtype=torch.bfloat16, enabled=args.bfloat):
            logits = net(images)
        lp = logits.float().log_softmax(-1).transpose(0, 1)
        loss = ctc(lp, labels, torch.full((real + count,), lp.shape[0]), lengths)
        if not torch.isfinite(loss):
            raise ValueError("Non-finite training loss")
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 5.0)
        opt.step()
        if (step + 1) % 100 == 0 or step == 0:
            print(
                "step",
                step + 1,
                "loss",
                round(loss.item(), 4),
                "sec",
                round(time.monotonic() - start),
                flush=True,
            )
        if (step + 1) % 400 == 0 or step + 1 == args.steps:
            report(step + 1)
            target = Path(f"{args.out}-{step + 1}.pt")
            if target.resolve() == Path(args.compact).resolve():
                raise ValueError("Mixed weights cannot overwrite the starting checkpoint")
            with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
                candidate = Path(tmp) / target.name
                torch.save(net.state_dict(), candidate)
                candidate.replace(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("compact")
    parser.add_argument("--steps", type=int, default=1200)
    parser.add_argument("--bfloat", action="store_true")
    parser.add_argument("--out", default="mixed")
    train(parser.parse_args())
