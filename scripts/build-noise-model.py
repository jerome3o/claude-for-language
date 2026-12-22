"""
Builds shared/data/noise/gtcrn.bin — the noise-cancelling network of a video call (docs/VIDEO_CALLS.md "Noise
cancellation") — and the golden answers its test checks (shared/calls/noise/gtcrn.golden.json).

Source: https://github.com/Xiaobin-Rong/gtcrn (MIT), stream/onnx_models/gtcrn_simple.onnx
        sha256 b4718df6228e7bdf1a8a435cf98f838636eb2fd331acabf86ba87c5192ebcb87

    pip install onnx onnxruntime numpy
    python scripts/build-noise-model.py gtcrn_simple.onnx

The file is every weight as little-endian float32, in the order shared/calls/noise/gtcrn.ts reads them. The batch
norms are folded into the convolutions before them, and the decoder's transposed convolutions are written as plain
(causal) ones. Nothing is trained, quantised or rounded.
"""
import json
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import numpy_helper

ROOT = Path(__file__).resolve().parent.parent
graph = onnx.load(sys.argv[1]).graph
init = {i.name: numpy_helper.to_array(i) for i in graph.initializer}
nodes = list(graph.node)
users: dict = {}
for n in nodes:
    for i in n.input:
        users.setdefault(i, []).append(n)
out: list = []


def put(a) -> None:
    out.append(np.asarray(a, dtype="<f4").ravel())


def attrs(n) -> dict:
    return {a.name: onnx.helper.get_attribute_value(a) for a in n.attribute}


def conv(n) -> None:
    w = init[n.input[1]].astype(np.float64)
    b = init[n.input[2]].astype(np.float64)
    groups = attrs(n).get("group", 1)
    if n.op_type == "ConvTranspose":
        bn = users[n.output[0]][0]
        assert bn.op_type == "BatchNormalization"
        scale, shift, mean, var = (init[x].astype(np.float64) for x in bn.input[1:5])
        k = scale / np.sqrt(var + attrs(bn)["epsilon"])
        # (in, out/g, time, freq) -> (out, in/g, time, freq)
        ci, co, kt, kf = w.shape
        t = np.zeros((co * groups, ci // groups, kt, kf))
        for g in range(groups):
            t[g * co : (g + 1) * co] = w[g * (ci // groups) : (g + 1) * (ci // groups)].transpose(1, 0, 2, 3)
        if kt == 3:
            t = t[:, :, ::-1, ::-1]
        w = t * k[:, None, None, None]
        b = b * k + (shift - mean * k)
    put(w)
    put(b)


matmuls = [n for n in nodes if n.op_type == "MatMul"]
erb = init[matmuls[0].input[1]]  # 192 bins -> 64 bands; the last MatMul is its transpose
assert erb.shape == (192, 64) and np.allclose(erb.T, init[matmuls[-1].input[1]])
ranges, triangles = [], []
for band in range(64):
    nz = np.flatnonzero(np.abs(erb[:, band]) > 1e-9)
    ranges += [nz[0], nz[-1] - nz[0] + 1]
    triangles += list(erb[nz[0] : nz[-1] + 1, band])
put(ranges)
put(triangles)

for n in nodes:
    if n.op_type in ("Conv", "ConvTranspose"):
        conv(n)
    elif n.op_type == "PRelu":
        put(init[n.input[1]])
    elif n.op_type == "GRU":
        w, r, b = (init[x] for x in n.input[1:4])
        for d in range(w.shape[0]):
            half = b.shape[1] // 2
            put(w[d]), put(r[d]), put(b[d][:half]), put(b[d][half:])
    elif n.op_type == "MatMul" and n is not matmuls[0] and n is not matmuls[-1]:
        put(init[n.input[1]].T)
        put(init[next(x for x in users[n.output[0]][0].input if x in init)])
    elif n.op_type == "Mul" and any(x.endswith("_ln.weight") for x in n.input):
        name = next(x for x in n.input if x.endswith("_ln.weight"))
        put(init[name]), put(init[name.replace("weight", "bias")])

weights = np.concatenate(out)
target = ROOT / "shared/data/noise/gtcrn.bin"
weights.tofile(target)
print(f"{target}: {weights.size} weights, {weights.nbytes} bytes")

# ---- golden answers: the published model itself, on a made-up spectrum any language can rebuild
import onnxruntime as ort  # noqa: E402


def spectrum(t: int) -> np.ndarray:
    k = np.arange(257)
    loud = 3.0 / (1 + k / 24) * (0.2 + abs(np.sin(t * 0.31)))
    return np.stack([loud * np.sin(k * 0.7 + t * 1.3), loud * np.cos(k * 1.1 - t * 0.9)], axis=-1)


session = ort.InferenceSession(sys.argv[1])
names = [i.name for i in session.get_inputs()]
state = [np.zeros(i.shape, dtype=np.float32) for i in session.get_inputs()[1:]]
frames = {}
for t in range(40):
    r = session.run(None, dict(zip(names, [spectrum(t).astype(np.float32)[None, :, None, :], *state])))
    state = r[1:]
    if t in (0, 12, 39):
        frames[t] = [round(float(x), 6) for x in r[0].ravel()]
golden = ROOT / "shared/calls/noise/gtcrn.golden.json"
golden.write_text(json.dumps(frames) + "\n")
print(golden)
