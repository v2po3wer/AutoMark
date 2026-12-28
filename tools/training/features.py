"""Cache frozen TrOCR features. Run inside a local ignored scratch directory."""

import argparse
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as rt
from prepare import ALPHABET, HEIGHT
from provenance import load_projection
from vision import COLS, backbone, pool, projection

CHUNK = 512
SEED = 482006
SCALE = 20.0


def plan(data, validation):
    rng = np.random.default_rng(SEED + validation)
    order = rng.permutation(len(data["widths"]))
    if validation:
        order = order[:3200]
    # Exactly one pair plus three singles per five separate source crops.
    rows = []
    for start in range(0, len(order), 5):
        group = order[start : start + 5].tolist()
        rows.extend([[i] for i in group[:3]])
        if group[3:]:
            rows.append(group[3:])
    return rows


def frame(dataset, item, idx, validation):
    rng = np.random.default_rng(SEED * 10 + idx + 1000000 * validation)
    parts = []
    target = np.zeros(41, dtype=np.uint8)
    pos = 0
    for i in item:
        if parts:
            parts.append(np.zeros((HEIGHT, 18 if validation else rng.integers(10, 27)), np.uint8))
            target[pos] = ALPHABET.index(" ")
            pos += 1
        parts.append(dataset["x"][i, :, : int(dataset["widths"][i])])
        chars = dataset["labels"][i]
        n = int((chars > 0).sum())
        target[pos : pos + n] = chars[:n]
        pos += n
    line = np.concatenate(parts, axis=1)
    w = line.shape[1]
    # Centre and leave a border. Keep short names at a readable scale.
    scale = 1.15 if validation else rng.uniform(0.87, 1.43)
    width = np.clip(int(w * scale + 0.5), 52, 180)
    height = 18 if validation else rng.integers(16, 21)
    dx = (192 - width) // 2 + (0 if validation else rng.integers(-4, 5))
    dy = (24 - height) // 2 + (0 if validation else rng.integers(-1, 2))
    frame = np.zeros((24, 192), np.uint8)
    frame[dy : dy + height, dx : dx + width] = cv2.resize(
        line, (int(width), int(height)), interpolation=cv2.INTER_LINEAR
    )
    pixels = (
        1.0
        - cv2.resize(frame.astype(np.float32) / 255.0, (384, 48), interpolation=cv2.INTER_LINEAR)
        * 2
    )
    return np.repeat(pixels[None, None], 3, axis=1), target


def reduce_features(a, mean, weight):
    out = (a - mean[:, None, :]) @ weight
    return np.clip(np.round(SCALE * out.transpose(1, 0, 2).reshape(COLS, -1)), -127, 127).astype(
        np.int8
    )


def create_cache(args):
    directory = Path("features")
    directory.mkdir(exist_ok=True)
    mean, weight, _ = load_projection(directory, allow_empty=True, pin=True)
    opts = rt.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.log_severity_level = 3
    cv2.setNumThreads(1)
    session = rt.InferenceSession(
        backbone(args.encoder).SerializeToString(), opts, providers=["CPUExecutionProvider"]
    )
    with ThreadPoolExecutor(max_workers=args.workers) as workers:
        # Prepare a calibration set, then the held-out validation features,
        # then the remaining training chunks. No test cases enter this stage.
        for mode in ["calibration", "validation", "train"]:
            valid = mode == "validation"
            if mode == "calibration" and mean is not None:
                continue
            if mode != "calibration" and mean is None:
                raise ValueError("Cannot fit the projection outside training calibration")
            with np.load(("validation" if valid else "train") + ".npz") as raw:
                data = dict(raw)
            rows = plan(data, valid)
            limit = CHUNK if mode == "calibration" else min(args.limit, len(rows))

            def encode(idx, data=data, rows=rows, valid=valid, mean=mean, weight=weight):
                pixels, target = frame(data, rows[idx], idx, valid)
                a = pool(session.run(None, {"pixel_values": pixels}))
                if mean is None:
                    return a, target
                return reduce_features(a, mean, weight), target

            start = time.monotonic()
            count = 0
            for number, lo in enumerate(range(0, limit, CHUNK)):
                name = ("validation" if valid else "train") + f"-{number:04d}"
                path = directory / (name + ".npz")
                if path.exists():
                    continue
                batch = list(workers.map(encode, range(lo, min(lo + CHUNK, len(rows)))))
                x, y = zip(*batch)
                if mean is None:
                    mean, weight = projection(np.stack(x))
                    temp = directory / "projection.partial"
                    with temp.open("wb") as f:
                        np.savez(f, mean=mean, weight=weight)
                    temp.replace(directory / "projection.npz")
                    mean, weight, _ = load_projection(directory, pin=True)
                    x = [reduce_features(a, mean, weight) for a in x]
                x = np.stack(x)
                temp = directory / (name + "-partial")
                with temp.open("wb") as f:
                    np.savez(f, x=x, labels=np.stack(y))
                temp.replace(path)
                count += len(x)
                print(
                    name,
                    len(x),
                    "rows",
                    round(count / (time.monotonic() - start), 1),
                    "per second",
                    "std",
                    round(x.astype("f").std() / SCALE, 3),
                    flush=True,
                )
                if Path("pause-cache").exists():
                    return
            del encode, data


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("encoder")
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--limit", type=int, default=10**9)
    create_cache(p.parse_args())
