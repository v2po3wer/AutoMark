"""Local cache and selected-head checks. Records contain no paths or examples."""

import hashlib
import io
import json
from pathlib import Path
from zipfile import BadZipFile

import numpy as np
from vision import BASE_SHA256, DIMS, LEVELS


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def write_record(path, text):
    temp = path.with_name(path.name + ".partial")
    temp.write_text(text + "\n", encoding="utf-8")
    temp.replace(path)


def load_projection(directory, *, allow_empty=False, pin=False):
    stats = directory / "projection.npz"
    marker = directory / "projection.sha256"
    if not stats.is_file():
        if allow_empty and not marker.exists() and not any(directory.glob("*.npz")):
            return None, None, None
        raise ValueError("Missing training projection. Restore it or use a fresh feature cache.")
    blob = stats.read_bytes()
    sha = digest(blob)
    if marker.exists() and marker.read_text(encoding="utf-8").strip() != sha:
        raise ValueError("Feature projection checksum mismatch")
    try:
        with np.load(io.BytesIO(blob), allow_pickle=False) as archive:
            mean, weight = archive["mean"], archive["weight"]
    except (BadZipFile, EOFError, KeyError, TypeError, ValueError) as exc:
        raise ValueError("Invalid training projection archive") from exc
    if (
        mean.shape != (len(LEVELS), 768)
        or weight.shape != (*mean.shape, DIMS)
        or mean.dtype != np.float32
        or weight.dtype != np.float32
        or not np.isfinite(mean).all()
        or not np.isfinite(weight).all()
        or not np.any(weight, axis=1).all()
    ):
        raise ValueError("Invalid training projection arrays")
    # Each basis comes from orthonormal eigenvectors scaled by inverse
    # standard deviations, with a variance floor of 0.0001 in vision.py.
    basis = weight.astype(np.float64)
    norms = np.linalg.norm(basis, axis=1, keepdims=True)
    basis /= norms
    if norms.max() > 100.001 or not np.allclose(
        basis.transpose(0, 2, 1) @ basis, np.eye(DIMS), atol=1e-6
    ):
        raise ValueError("Invalid training projection basis")
    # A running pre-marker cache can be adopted on first guarded use.
    if pin and not marker.exists():
        write_record(marker, sha)
    return mean, weight, sha


def split_digest(arrays):
    # Include the exact validation and training inputs, including row order.
    sha = hashlib.sha256()
    for array in arrays:
        sha.update(str((array.shape, array.dtype.str)).encode("ascii"))
        for start in range(0, len(array), 512):
            sha.update(np.ascontiguousarray(array[start : start + 512]))
    return sha.hexdigest()


def model_sources(compact, projection_sha):
    return {
        "version": 1,
        "encoder_sha256": BASE_SHA256,
        "compact_sha256": digest(compact),
        "projection_sha256": projection_sha,
    }


def read_selection(path, sources):
    record = json.loads(Path(str(path) + ".json").read_text(encoding="utf-8"))
    if record.get("sources") != sources:
        raise ValueError("Selected head uses a different compact reader, projection or encoder")
    trained = Path(path).read_bytes()
    if record.get("selected_sha256") != digest(trained):
        raise ValueError("Selected head checksum mismatch")
    return record, trained
