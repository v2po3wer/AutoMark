"""Turn the original CC0 archive into disjoint, transient training arrays.
Use an ignored scratch directory as the working directory. Nothing from
individual respondents is shipped in AutoMark.
"""

import csv
import hashlib
import io
import re
import sys
import time
from pathlib import Path
from zipfile import ZipFile

import cv2
import numpy as np

ARCHIVE_SHA256 = "e775cb04116be0c669121ae0f7b2141489abe25902d2bc10c62e501ca69e4659"
ALPHABET = "_ABCDEFGHIJKLMNOPQRSTUVWXYZ '-"  # index 0 is the CTC blank
HEIGHT, WIDTH = 18, 140


def remove_form(img):
    # Three layouts in this version. Remove printed field captions/barcodes
    # and the edge of the next row before doing any fitting to the ink.
    h, w = img.shape
    if w == 388:
        return img[8 if h >= 35 else 0 :, 79:]
    if w == 324:
        return img
    if w == 284:
        if h >= 55:
            return img[19 : h - 8]
        if h > 40:
            return img[25 if h >= 49 else 18 :]
        return img
    return None


def normalize(img):
    img = remove_form(img)
    if img is None or min(img.shape) < 8:
        return
    ink = (img < 170).astype(np.uint8)
    # Ignore tiny isolated specks, retain punctuation in the actual crop.
    ink[ink.sum(axis=1) > img.shape[1] * 0.65, :] = 0
    valid = ink * (cv2.boxFilter(ink, -1, (3, 3), normalize=False) >= 3)
    x, y, w, h = cv2.boundingRect(valid)
    if w < 12 or h < 6 or valid.sum() < 24:
        return
    patch = img[y : y + h, x : x + w]
    size = int(np.clip(round(w * HEIGHT / h), 12, WIDTH))
    return cv2.resize(255 - patch, (size, HEIGHT), interpolation=cv2.INTER_LINEAR)


def prepare(z, split, seen):
    csv_file = z.read("written_name_" + split + "_v2.csv").decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(csv_file)))
    # Follow archive order for sequential I/O, then shuffle for optimisation.
    rows.sort(key=lambda r: r["FILENAME"])
    x = np.zeros((len(rows), HEIGHT, WIDTH), dtype=np.uint8)
    widths = np.zeros(len(rows), dtype=np.uint8)
    labels = np.zeros((len(rows), 20), dtype=np.uint8)
    n = duplicates = 0
    start = time.monotonic()
    for i, row in enumerate(rows):
        if i and i % 50000 == 0:
            print(split, i, round(time.monotonic() - start, 1), flush=True)
        s = " ".join(row["IDENTITY"].upper().split())
        if s in {"UNREADABLE", "EMPTY", "EMPTYI"} or not re.fullmatch(
            r"[A-Z][A-Z '\-]{0,18}[A-Z]", s
        ):
            continue
        img = cv2.imdecode(
            np.frombuffer(z.read(f"{split}_v2/{split}/" + row["FILENAME"]), np.uint8), 0
        )
        if img is None:
            continue
        patch = normalize(img)
        if patch is None:
            continue
        key = hashlib.sha256(patch).digest()
        if key in seen:
            duplicates += 1
            continue
        seen.add(key)
        w = patch.shape[1]
        x[n, :, :w] = patch
        widths[n] = w
        labels[n, : len(s)] = [ALPHABET.index(c) for c in s]
        n += 1
    np.savez(split + ".npz", x=x[:n], widths=widths[:n], labels=labels[:n])
    print(split, n, "of", len(rows), "used,", duplicates, "exact repeats excluded", flush=True)


if __name__ == "__main__":
    source = Path(sys.argv[1])
    with source.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != ARCHIVE_SHA256:
            raise ValueError("Expected the original Handwriting Recognition v1 zip")
    cv2.setNumThreads(1)
    seen = set()
    with ZipFile(source) as archive:
        for split in ["train", "validation", "test"]:
            prepare(archive, split, seen)
