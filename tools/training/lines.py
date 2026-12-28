"""Generate reproducible evaluation lines inside the private scratch directory.

The original charity form has separate first-name and surname boxes. Measure
naturally multiword entries as one group and joined crops as another. Never
infer which crops belonged to the same person.
"""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from prepare import ALPHABET, HEIGHT


def scanner_copy(ink, rng):
    # A sensitivity check on the same labels, not additional independent data.
    # Mimic a second scan, a faint pen and slight line skew. The original source
    # crops have already been normalised and retain their original resolution.
    h, w = ink.shape
    scale = rng.uniform(1.05, 1.9)
    image = cv2.resize(
        ink, (int(w * scale + 0.5), int(h * scale + 0.5)), interpolation=cv2.INTER_CUBIC
    )
    image = np.pad(image, ((12, 12), (30, 30)))
    h, w = image.shape
    matrix = cv2.getRotationMatrix2D((w / 2, h / 2), float(rng.uniform(-1.9, 1.9)), 1.0)
    image = cv2.warpAffine(image, matrix, (w, h))
    image = cv2.GaussianBlur(image, (3, 3), float(rng.uniform(0.25, 0.78)))
    opacity = rng.uniform(0.44, 1.0)
    background = rng.uniform(0.0, 13.0)
    noise = rng.normal(0.0, 3.6, size=image.shape)
    image = np.clip(np.round(image * opacity + background + noise), 0.0, 255.0).astype("uint8")
    success, encoded = cv2.imencode(
        ".jpg", 255 - image, [int(cv2.IMWRITE_JPEG_QUALITY), int(rng.integers(62, 93))]
    )
    if not success:
        raise OSError("JPEG encoding failed")
    return 255 - cv2.imdecode(encoded, 0)


def lines(split, count, directory, scan=False):
    folder = Path(directory)
    folder.mkdir(exist_ok=True)
    data = np.load(split + ".npz")
    labels, x, widths = data["labels"], data["x"], data["widths"]
    order = np.random.default_rng(2027140).permutation(len(labels))
    text = ["".join(ALPHABET[c] for c in label if c) for label in labels]
    multi = [i for i in order if " " in text[i]]
    single = [i for i in order if " " not in text[i]]
    assert len(multi) >= count and len(single) >= count * 2
    metadata = []
    for i in range(count):
        a, b = single[2 * i : 2 * i + 2]
        c = multi[i]
        for kind, ids in [("multiword", [c]), ("joined", [a, b])]:
            parts = [x[j, :, : int(widths[j])] for j in ids]
            if len(parts) == 2:
                parts.insert(1, np.zeros((HEIGHT, 18), dtype=np.uint8))
            pixels = np.pad(np.concatenate(parts, axis=1), ((5, 5), (12, 12)))
            if scan:
                pixels = scanner_copy(pixels, np.random.default_rng(814150 + len(metadata)))
            name = f"{len(metadata):04d}.png"
            if not cv2.imwrite(str(folder / name), 255 - pixels):
                raise OSError("Unable to write line")
            metadata.append(
                {"kind": kind, "file": name, "expected": " ".join(text[j] for j in ids)}
            )
    (folder / "labels.json").write_text(json.dumps(metadata))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=["validation", "test"])
    parser.add_argument("count", type=int)
    parser.add_argument("directory")
    parser.add_argument("--scan", action="store_true")
    args = parser.parse_args()
    lines(args.split, args.count, args.directory, args.scan)
