"""Export weights only, then check that ORT reproduces a PyTorch forward pass."""

import argparse
import hashlib
import tempfile
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as rt
import torch
from network import NameNet
from prepare import ALPHABET


def export(weights, target):
    destination = Path(target)
    if destination.resolve() == Path(weights).resolve():
        raise ValueError("The export path must differ from the checkpoint")
    net = NameNet(len(ALPHABET))
    net.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))
    net.eval()
    torch.manual_seed(321)
    # An interrupted or invalid export must never look like a completed one.
    with torch.no_grad(), tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        candidate = Path(tmp) / "reader.onnx"
        batch = torch.rand(1, 1, 24, 128)
        torch.onnx.export(
            net,
            batch,
            str(candidate),
            opset_version=17,
            dynamo=False,
            input_names=["ink"],
            output_names=["logits"],
            dynamic_axes={"ink": {3: "width"}, "logits": {1: "frames"}},
        )
        model = onnx.load(candidate)
        onnx.checker.check_model(model)
        opts = rt.SessionOptions()
        opts.intra_op_num_threads = 1
        session = rt.InferenceSession(str(candidate), opts, providers=["CPUExecutionProvider"])
        for width in [72, 128, 256, 376]:
            x = torch.rand(1, 1, 24, width)
            expected = net(x).numpy()
            actual = session.run(None, {"ink": x.numpy()})[0]
            if actual.shape != (1, width // 4, len(ALPHABET)) or not np.isfinite(actual).all():
                raise ValueError("Invalid compact reader output")
            np.testing.assert_allclose(actual, expected, rtol=2e-4, atol=8e-5, equal_nan=False)
        del session
        candidate.replace(destination)
    print("Verified ONNX export", target, hashlib.sha256(Path(target).read_bytes()).hexdigest())


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("weights")
    p.add_argument("target")
    args = p.parse_args()
    export(args.weights, args.target)
