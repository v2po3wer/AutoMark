"""Generate additional typeset examples from training labels only.

The main handwriting corpus includes relatively little lower case. The same
rendering distribution as mixed.py lets us test whether adding limited print
variation improves the large reader's transfer across letter styles.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as rt
import torch
from features import CHUNK, SCALE
from local import LOCAL_SCALE, local_model, strokes, verify_source
from mixed import fonts, render
from prepare import ALPHABET
from vision import COLS, backbone, pool

EXTRA_CHUNKS = 32


def sample(styles, labels, words, i):
    rng = np.random.default_rng(3112027 + i)
    ids = rng.choice(words, size=3 if rng.random() < 0.07 else 2)
    label = " ".join("".join(ALPHABET[c] for c in labels[j] if c) for j in ids)
    image = render(styles[rng.integers(len(styles))], label, rng)
    mask = (image > 50).astype(np.uint8)
    x, y, w, h = cv2.boundingRect(mask)
    target = np.zeros(41, dtype=np.uint8)
    target[: len(label)] = [ALPHABET.index(c) for c in label]
    width = int(np.clip(round(w * 18 / h * rng.uniform(0.91, 1.3)), 52, 180))
    height = int(rng.integers(16, 21))
    dx = (192 - width) // 2 + rng.integers(-4, 5)
    dy = (24 - height) // 2 + rng.integers(-1, 2)
    frame = np.zeros((24, 192), np.uint8)
    frame[dy : dy + height, dx : dx + width] = cv2.resize(
        image[y : y + h, x : x + w], (width, height), interpolation=cv2.INTER_LINEAR
    )
    pixels = (
        1.0 - cv2.resize(frame.astype("f") / 255, (384, 48), interpolation=cv2.INTER_LINEAR) * 2
    )
    return np.repeat(pixels[None, None], 3, axis=1), target


@torch.no_grad()
def cache(args):
    opts = rt.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.log_severity_level = 3
    cv2.setNumThreads(1)
    directory = Path(args.strokes)
    directory.mkdir(exist_ok=True)
    verify_source(args.compact, directory)
    model = local_model(args.compact).to(memory_format=torch.channels_last)
    session = rt.InferenceSession(
        backbone(args.encoder).SerializeToString(), opts, providers=["CPUExecutionProvider"]
    )
    with np.load("features/projection.npz") as stats, np.load("train.npz") as raw:
        mean, weight = stats["mean"], stats["weight"]
        labels = raw["labels"]
    words = np.flatnonzero(
        ((labels > 0).sum(axis=1) <= 13) & ~(labels == ALPHABET.index(" ")).any(axis=1)
    )
    styles = fonts()

    def encode(pixels):
        a = pool(session.run(None, {"pixel_values": pixels}))
        out = (a - mean[:, None, :]) @ weight
        return np.clip(
            np.round(SCALE * out.transpose(1, 0, 2).reshape(COLS, -1)), -127, 127
        ).astype(np.int8)

    with ThreadPoolExecutor(max_workers=args.workers) as workers:
        for index in range(EXTRA_CHUNKS):
            name = f"extra-{index:04d}.npz"
            base = Path("features") / name
            local = directory / name
            if base.exists() and local.exists():
                continue
            frames, keys = zip(
                *(sample(styles, labels, words, i + index * CHUNK) for i in range(CHUNK))
            )
            y = np.stack(keys)
            if not base.exists():
                xs = np.stack(list(workers.map(encode, frames)))
                with base.with_suffix(".partial").open("wb") as f:
                    np.savez(f, x=xs, labels=y)
                base.with_suffix(".partial").replace(base)
            if not local.exists():
                x = []
                for j in range(0, len(frames), 128):
                    batch = torch.from_numpy(np.concatenate(frames[j : j + 128], axis=0))
                    x.append(strokes(model, batch).numpy())
                z = np.clip(np.round(np.concatenate(x, axis=0) * LOCAL_SCALE), 0, 255).astype(
                    np.uint8
                )
                with local.with_suffix(".partial").open("wb") as f:
                    np.savez(f, x=z, labels=y)
                local.with_suffix(".partial").replace(local)
            print(name, len(y), "rendered training lines", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("encoder")
    parser.add_argument("compact")
    parser.add_argument("--strokes", default="strokes")
    parser.add_argument("--workers", type=int, default=2)
    cache(parser.parse_args())
