"""Use the MIT TrOCR Base visual transformer with a new handwritten-name head.
The generic word decoder is not used in this path.
"""
from pathlib import Path
import cv2
import numpy as np
import onnx
from onnx import numpy_helper as nh, helper as h
import hashlib

BASE_SHA256 = "8689f7a6122816789922e2e4f1063646ab69396ad0d1144437bba95dcbab5c86"
ROWS, COLS = 3, 24
DIMS = 128
LEVELS = [5, 8, 11]


def backbone(source):
    if hashlib.sha256(Path(source).read_bytes()).hexdigest() != BASE_SHA256:
        raise ValueError('Unexpected TrOCR Base encoder')
    m = onnx.load(source)
    g = m.graph
    # A name line is much wider than it is high. Interpolate the learned
    # positional grid for 48 x 384 instead of distorting handwriting to a square.
    for t in g.initializer:
        if t.name == 'embeddings.position_embeddings':
            emb = nh.to_array(t)
            grid = emb[:,1:].reshape(24,24,3,256)
            pos = np.stack([cv2.resize(grid[:,:,i,:],(COLS,ROWS),interpolation=cv2.INTER_CUBIC)
                            for i in range(3)], axis=2)
            result = np.concatenate([emb[:,:1], pos.reshape(1,ROWS*COLS,768)],axis=1)
            t.CopyFrom(nh.from_array(result, t.name))
    for dim, n in zip(g.input[0].type.tensor_type.shape.dim, [1,3,ROWS*16,COLS*16]):
        dim.dim_value = n
    del g.output[:]
    # Expose local detail and deeper context, prior to the final layer norm.
    for level in LEVELS:
        key = f'/encoder/layer.{level}/output/Add_output_0'
        assert any(key in node.output for node in g.node)
        g.output.append(h.make_tensor_value_info(key,onnx.TensorProto.FLOAT,[1, ROWS*COLS+1, 768]))
    onnx.checker.check_model(m)
    return m


def pool(outputs):
    # Discard the classification token. Preserve each horizontal location.
    rows = np.stack(outputs)[:,0,1:].reshape(len(LEVELS),ROWS,COLS,768)
    pooled = (rows[:,0]+2*rows[:,1]+rows[:,2])*.25
    return (pooled - pooled.mean(-1, keepdims=True)) / np.sqrt(pooled.var(-1, keepdims=True) + 1e-5)


def projection(values):
    # The basis is fitted on training lines only. Whitening keeps features
    # numerically stable while caching them as signed bytes on CPU systems.
    means, weights = [], []
    for layer in range(len(LEVELS)):
        x = values[:,layer].reshape(-1,768).astype(np.float64)
        mu = x.mean(axis=0)
        x -= mu
        e, v = np.linalg.eigh((x.T @ x) / len(x))
        e, v = e[-DIMS:], v[:,-DIMS:]
        for j in range(v.shape[1]):
            if v[np.argmax(np.abs(v[:,j])),j] < 0:
                v[:,j] *= -1
        means.append(mu)
        weights.append(v / np.sqrt(np.maximum(e, .0001)))
    return np.array(means, dtype=np.float32), np.array(weights, dtype=np.float32)
