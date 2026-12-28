"""Measure exact single-field transcription on the original test split.

This evaluates the two trained ONNX components, with one standard input view.
The application requires a multi-part name before it offers any suggestion.
Only aggregate results are reported. Do not select weights using this test.
"""

import argparse
import json
import time
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import onnxruntime as rt
from features import frame
from prepare import ALPHABET


def collapse(seq):
    prev = 0
    letters = []
    for c in seq:
        if c and c != prev:
            letters.append(ALPHABET[c])
        prev = c
    return "".join(letters).strip()


def network(path):
    options = rt.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.log_severity_level = 3
    return rt.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def run(args):
    cv2.setNumThreads(1)
    small = network(args.compact)
    large = network(args.large)
    with np.load("train.npz") as data:
        known = {label.tobytes() for label in data["labels"]}
    with np.load(args.split + ".npz") as data:
        fields = dict(data)

    def read(index):
        row = fields["labels"][index]
        target = "".join(ALPHABET[c] for c in row if c)
        w = int(fields["widths"][index])
        width = max(72, ((w + 17) // 4) * 4)
        pixels = np.zeros((1, 1, 24, width), np.float32)
        pixels[0, 0, 3:21, 5 : 5 + w] = fields["x"][index, :, :w].astype("f") / 255
        first = small.run(None, {"ink": pixels})[0]
        rgb, _ = frame(fields, [index], index, True)
        second = large.run(None, {"pixel_values": rgb})[0]
        return (
            row.tobytes() in known,
            " " in target,
            collapse(first.argmax(-1)[0]) == target,
            collapse(second.argmax(-1)[0]) == target,
        )

    def empty():
        return {"total": 0, "compact": 0, "large": 0, "both": 0}

    groups = {}
    start = time.monotonic()
    size = len(fields["labels"])
    if args.limit:
        size = min(size, args.limit)
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for index, (in_train, multi, small_ok, big_ok) in enumerate(
            pool.map(read, range(size)), start=1
        ):
            for key in [
                "total",
                "labelSeen" if in_train else "labelUnseen",
                "multiword" if multi else "singleWord",
            ]:
                if key not in groups:
                    groups[key] = empty()
                record = groups[key]
                record["total"] += 1
                record["compact"] += int(small_ok)
                record["large"] += int(big_ok)
                record["both"] += int(small_ok and big_ok)
            if index % 2048 == 0:
                print(
                    index, "of", size, "in", round(time.monotonic() - start), "seconds", flush=True
                )
    print(json.dumps(groups, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("compact")
    parser.add_argument("large")
    parser.add_argument("--split", choices=["validation", "test"], default="validation")
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--limit", type=int)
    run(parser.parse_args())
