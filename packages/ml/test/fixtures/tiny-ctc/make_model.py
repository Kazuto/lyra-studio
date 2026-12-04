# /// script
# requires-python = ">=3.10"
# dependencies = ["onnx==1.23.2"]
# ///
"""A tiny CTC "model" for tests, a few KB instead of hundreds of MB.

Like wav2vec2 it takes 16 kHz samples (input_values [1, n]) and returns logits [1, frames, 32] with
one frame per 320 samples, each looking at 400 samples. Instead of recognizing speech it measures
loudness: loud frames favour every letter equally, silent ones the blank, and the word separator is
likely in silence too. So letters land on the loud parts of a test tone. Its vocabulary is
wav2vec2-base-960h's (vocab.json).

Run: uv run make_model.py  (writes model.onnx next to this file)
"""

import json
import pathlib

import onnx
from onnx import TensorProto, helper

HERE = pathlib.Path(__file__).parent
vocab = json.loads((HERE / "vocab.json").read_text())
V = max(vocab.values()) + 1
letters = {i for k, i in vocab.items() if len(k) == 1 and k != "|"}

# logit = weight * log(frame energy) + bias
weight = [1.0 if i in letters else 0.0 for i in range(V)]
bias = [5.0 if i in letters else -1.0 if i == vocab["|"] else 0.0 if i == vocab["<pad>"] else -20.0 for i in range(V)]

nodes = [
    helper.make_node("Unsqueeze", ["input_values", "axis1"], ["x"]),
    helper.make_node("Mul", ["x", "x"], ["power"]),
    helper.make_node("Conv", ["power", "window"], ["energy"], strides=[320]),
    helper.make_node("Add", ["energy", "epsilon"], ["energy_eps"]),
    helper.make_node("Log", ["energy_eps"], ["loudness"]),
    helper.make_node("Transpose", ["loudness"], ["frames"], perm=[0, 2, 1]),
    helper.make_node("MatMul", ["frames", "weight"], ["scaled"]),
    helper.make_node("Add", ["scaled", "bias"], ["logits"]),
]
initializers = [
    helper.make_tensor("axis1", TensorProto.INT64, [1], [1]),
    helper.make_tensor("window", TensorProto.FLOAT, [1, 1, 400], [1 / 400] * 400),
    helper.make_tensor("epsilon", TensorProto.FLOAT, [], [1e-6]),
    helper.make_tensor("weight", TensorProto.FLOAT, [1, V], weight),
    helper.make_tensor("bias", TensorProto.FLOAT, [V], bias),
]
graph = helper.make_graph(
    nodes,
    "tiny-ctc",
    [helper.make_tensor_value_info("input_values", TensorProto.FLOAT, [1, "samples"])],
    [helper.make_tensor_value_info("logits", TensorProto.FLOAT, [1, "frames", V])],
    initializers,
)
model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=8, producer_name="lyra-tiny-ctc")
onnx.checker.check_model(model)
onnx.save(model, HERE / "model.onnx")
print(f"model.onnx: {(HERE / 'model.onnx').stat().st_size} bytes, vocabulary {V}")
