"""Dynamic int8 quantization of a wav2vec2 ONNX export (from export_w2v2.py) for the app's model registry.

Usage: uv run --with onnxruntime==1.23.2 quantize_w2v2.py <model.onnx> <out.onnx>

The transformer's MatMul weights hold most of the model and become int8; the convolutional feature
encoder stays float, since it is sensitive and small. On the evaluation library the int8 models time
syllables as well as the float ones, at a quarter of the size.
"""
import sys

from onnxruntime.quantization import QuantType, quantize_dynamic


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    quantize_dynamic(src, dst, weight_type=QuantType.QInt8, op_types_to_quantize=["MatMul"])
    print(f"quantized {src} -> {dst}")


if __name__ == "__main__":
    main()
