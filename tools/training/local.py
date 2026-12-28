"""Cache fine strokes for the adapted reader using the compact CNN trunk.
Frames and labels have identical indices to those used in features.py."""

import argparse
import hashlib
from pathlib import Path

import cv2
import numpy as np
import torch
from features import CHUNK, frame, plan
from network import NameNet
from prepare import ALPHABET

LOCAL_SCALE = 24.0


def local_model(path):
    model = NameNet(len(ALPHABET))
    model.load_state_dict(torch.load(path, weights_only=True, map_location="cpu"))
    return model.layers[:5].eval()


def strokes(model, images):
    # Both deployment and fitting use the exact tensor given to TrOCR.
    ink = (1 - images[:, :1]) * 0.5
    raw = model(torch.nn.functional.avg_pool2d(ink, 2))
    return raw.squeeze(2).transpose(1, 2).reshape(-1, 24, 192)


def verify_source(compact, directory):
    sha = hashlib.sha256(Path(compact).read_bytes()).hexdigest()
    marker = directory / "compact.sha256"
    if marker.is_file():
        if marker.read_text().strip() != sha:
            raise ValueError(
                "This directory contains a different compact reader. Use a fresh cache."
            )
    elif any(directory.glob("*.npz")):
        raise ValueError("Existing stroke cache has no source record. Use a fresh cache.")
    else:
        marker.write_text(sha + "\n")


@torch.no_grad()
def cache(args):
    model = local_model(args.compact).to(memory_format=torch.channels_last)
    directory = Path(args.dest)
    directory.mkdir(exist_ok=True)
    verify_source(args.compact, directory)
    cv2.setNumThreads(1)
    for valid in (True, False):
        split = "validation" if valid else "train"
        with np.load(split + ".npz") as raw:
            data = dict(raw)
        rows = plan(data, valid)
        for block, offset in enumerate(range(0, len(rows), CHUNK)):
            if not valid and args.limit and block >= args.limit:
                break
            name = split + f"-{block:04d}"
            out = directory / (name + ".npz")
            if out.exists():
                continue
            images, targets = zip(
                *(
                    frame(data, rows[i], i, valid)
                    for i in range(offset, min(len(rows), offset + CHUNK))
                )
            )
            y = np.stack(targets)
            x = []
            for j in range(0, len(images), 128):
                sample = torch.from_numpy(np.concatenate(images[j : j + 128], axis=0))
                x.append(strokes(model, sample).numpy())
            x = np.clip(np.round(np.concatenate(x, axis=0) * LOCAL_SCALE), 0, 255).astype(np.uint8)
            temp = directory / (name + ".partial")
            with temp.open("wb") as f:
                np.savez(f, x=x, labels=y)
            temp.replace(out)
            if block % 20 == 0:
                print(name, len(x), round(float((x == 255).mean()), 6), "clipped", flush=True)
        del data


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("compact")
    p.add_argument("--dest", default="strokes")
    p.add_argument("--limit", type=int)
    cache(p.parse_args())
