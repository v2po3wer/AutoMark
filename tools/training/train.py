"""Train a CTC reader on word crops. No name list is used for decoding."""

import argparse
import math
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from network import NameNet
from prepare import ALPHABET, HEIGHT

SPACE = ALPHABET.index(" ")
BATCH = 128
SEED = 140
EPOCHS = 8


class Crops:
    def __init__(self, split):
        with np.load(split + ".npz") as data:
            self.x, self.w = data["x"], data["widths"].astype(int)
            self.labels = data["labels"].astype(np.int64)
            self.lengths = (self.labels > 0).sum(axis=1)

    def batch(self, indices, rng=None, pair=False):
        n = len(indices) // (2 if pair else 1)
        width = 256 if pair else 128
        x = np.zeros((n, 24, width), dtype=np.uint8)
        labels = np.zeros((n, 41 if pair else 20), dtype=np.int64)
        randoms = rng.random((n, 2, 9)) if rng is not None else None
        for row in range(n):
            pos = 0
            offset = 0
            for j in range(2 if pair else 1):
                i = indices[2 * row + j] if pair else indices[row]
                size = self.w[i]
                image = self.x[i, :, :size]
                if randoms is not None:
                    scale_x, scale_y, dx, dy, tilt, slant, pen, opacity, gap = randoms[row, j]
                    w = max(10, min(112 if pair else 116, int(size * (0.72 + 0.52 * scale_x))))
                    h = 15 + int(6 * scale_y)
                    shear = (slant - 0.5) * 5
                    skew = (tilt - 0.5) * 4
                    matrix = np.array(
                        [
                            [w / size, shear / HEIGHT, 3 - shear / 2],
                            [skew / size, h / HEIGHT, (24 - h) / 2 + (dy - 0.5) * 2 - skew / 2],
                        ]
                    )
                    crop = cv2.warpAffine(image, matrix, (w + 6, 24))
                    if pen < 0.12:
                        crop = cv2.dilate(crop, np.ones((2, 2), dtype=np.uint8))
                    if opacity < 0.35:
                        crop = cv2.convertScaleAbs(crop, alpha=0.72 + opacity * 1.65)
                    # Pad either side of the ink. For a pair leave a word gap.
                    if j == 0:
                        offset = int(dx * (6 if pair else min(20, width - w - 6)))
                    else:
                        offset += int(6 + gap * 12)
                    end = min(offset + w + 6, width)
                    x[row, :, offset:end] = crop[:, : end - offset]
                    offset = end
                else:
                    w = min(size, 108 if pair else 116)
                    if w != size:
                        image = cv2.resize(image, (w, HEIGHT))
                    offset += 17 if j else 5
                    x[row, 3:21, offset : offset + w] = image
                    offset += w
                if j:
                    labels[row, pos] = SPACE
                    pos += 1
                length = self.lengths[i]
                labels[row, pos : pos + length] = self.labels[i, :length]
                pos += length
        target = torch.from_numpy(labels)
        images = torch.from_numpy(x[:, None]).float().div_(255)
        return images.contiguous(memory_format=torch.channels_last), target, (target > 0).sum(1)


def greedy(pred):
    last = -1
    s = []
    for c in pred:
        if c and c != last:
            s.append(ALPHABET[c])
        last = c
    return "".join(s).strip()


@torch.no_grad()
def score(net, dataset, indices, pair=False):
    net.eval()
    correct = total = 0
    for start in range(0, len(indices), BATCH):
        images, labels, sizes = dataset.batch(indices[start : start + BATCH], pair=pair)
        output = net(images).argmax(-1).numpy()
        for seq, target, n in zip(output, labels.numpy(), sizes.numpy()):
            guess = greedy(seq)
            actual = "".join(ALPHABET[c] for c in target[:n])
            correct += actual == guess
            total += 1
    net.train()
    return correct, total


def train(args):
    torch.manual_seed(SEED)
    cv2.setNumThreads(1)
    rng = np.random.default_rng(SEED)
    data = Crops("train")
    val = Crops("validation")
    sample = np.random.default_rng(2027).permutation(len(val.x))[:4096]
    net = NameNet(len(ALPHABET)).to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(net.parameters(), lr=0.001, weight_decay=0.003)
    ctc = torch.nn.CTCLoss(blank=0, zero_infinity=True)
    start_epoch = 0
    best = -1
    if args.resume:
        bundle = torch.load("latest.pt", weights_only=True)
        net.load_state_dict(bundle["net"])
        opt.load_state_dict(bundle["opt"])
        rng.bit_generator.state = bundle["rng"]
        torch.set_rng_state(bundle["torch"])
        start_epoch, best = bundle["epoch"], bundle["best"]
    print(
        "Training",
        len(data.x),
        "crops",
        sum(p.numel() for p in net.parameters()),
        "parameters",
        flush=True,
    )
    for epoch in range(start_epoch, EPOCHS):
        start = time.monotonic()
        shuffled = rng.permutation(len(data.x))
        losses = []
        steps = len(shuffled) // BATCH
        for step in range(steps):
            indices = shuffled[step * BATCH : (step + 1) * BATCH]
            # Pair two independently shuffled words on every fourth step.
            pair = step % 4 == 3 and (epoch > 0 or step >= 700)
            batch, labels, n = data.batch(indices, rng, pair)
            progress = epoch + step / steps
            lr = 0.00045 + 0.00175 * min(progress * 12, 1)
            lr *= 0.08 + 0.92 * (1 + math.cos(math.pi * progress / EPOCHS)) / 2
            opt.param_groups[0]["lr"] = lr
            opt.zero_grad(set_to_none=True)
            with torch.autocast(device_type="cpu", dtype=torch.bfloat16, enabled=args.bfloat):
                out = net(batch)
            log_prob = out.float().log_softmax(-1).transpose(0, 1)
            loss = ctc(log_prob, labels, torch.full((len(batch),), log_prob.shape[0]), n)
            if not torch.isfinite(loss):
                raise ValueError("Non-finite training loss")
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 5.0)
            opt.step()
            losses.append(loss.item())
            if step in (0, 30, 100) or step % 200 == 199:
                elapsed = time.monotonic() - start
                print(
                    "epoch",
                    epoch + 1,
                    "batch",
                    step + 1,
                    "of",
                    steps,
                    "loss",
                    round(float(np.mean(losses[-100:])), 4),
                    "crops/s",
                    round(BATCH * (step + 1) / elapsed),
                    "elapsed",
                    round(elapsed),
                    flush=True,
                )
            if epoch == 0 and step in (199, 599, 1199, 1999):
                print("Sample validation at", step + 1, score(net, val, sample[:768]), flush=True)
                torch.save(net.state_dict(), "pilot.pt")
        single = score(net, val, sample)
        paired = score(net, val, sample, pair=True)
        merit = single[0] + 2 * paired[0]
        print(
            "Validation epoch",
            epoch + 1,
            "single",
            single,
            "joined",
            paired,
            "merit",
            merit,
            flush=True,
        )
        if merit > best:
            best = merit
            torch.save(net.state_dict(), "best.pt")
        torch.save(
            {
                "net": net.state_dict(),
                "opt": opt.state_dict(),
                "rng": rng.bit_generator.state,
                "torch": torch.get_rng_state(),
                "epoch": epoch + 1,
                "best": best,
            },
            "next.pt",
        )
        Path("next.pt").replace("latest.pt")
        if Path("stop-after-epoch").exists():
            break


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--resume", action="store_true")
    parser.add_argument(
        "--bfloat", action="store_true", help="Use mixed precision on CPUs with BF16 support."
    )
    train(parser.parse_args())
