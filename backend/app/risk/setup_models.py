"""Reproducible pretrained model setup and verification script for SP RiskEngine.

Downloads pinned HuggingFace revisions into local cache / `models/` (gitignored;
never commit model weights) and verifies spoof label mapping, preprocessing,
and ONNX Runtime inference.

Usage:
    python -m app.risk.setup_models
    python -m app.risk.setup_models --verify-only
    python -m app.risk.setup_models --skip-whisper
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[3]
MODELS_DIR = REPO_ROOT / "models"
SPOOF_TARGET_PATH = MODELS_DIR / "wav2vec2_spoof.onnx"

# Pinned HuggingFace Hub commit SHAs for reproducible local setup
PINNED_MODELS: dict[str, dict[str, str]] = {
    "spoof": {
        "repo_id": "ai8shiro/deepfake-audio-wav2vec2-ONNX",
        "revision": "78a7991b7f413bd6ce15efd7cb27000736acc78a",
        "onnx_filename": "onnx/model_q4.onnx",
    },
    "whisper_small": {
        "repo_id": "Systran/faster-whisper-small",
        "revision": "536b0662742c02347bc0e980a01041f333bce120",
    },
    "whisper_base": {
        "repo_id": "Systran/faster-whisper-base",
        "revision": "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66",
    },
}


def verify_spoof_metadata(config: dict[str, Any], preproc: dict[str, Any]) -> None:
    """Assert spoof model label mapping (0=real, 1=fake) and 16 kHz normalized input."""
    id2label = {str(k): str(v).lower() for k, v in config.get("id2label", {}).items()}
    if id2label.get("0") != "real" or id2label.get("1") != "fake":
        raise ValueError(f"Unexpected spoof id2label mapping: {id2label} (expected 0=real, 1=fake)")

    if preproc.get("sampling_rate") != 16000:
        raise ValueError(f"Expected 16000 Hz sampling_rate, got {preproc.get('sampling_rate')}")
    if preproc.get("do_normalize") is not True:
        raise ValueError(f"Expected do_normalize=true, got {preproc.get('do_normalize')}")


def verify_spoof_onnx_inference(model_path: Path) -> float:
    """Run a 3-second normalized float32 smoke inference on the ONNX spoof model."""
    import onnxruntime as ort

    if not model_path.is_file():
        raise FileNotFoundError(f"Spoof ONNX model not found at {model_path}")

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    session = ort.InferenceSession(str(model_path), sess_options=opts, providers=["CPUExecutionProvider"])

    inputs = session.get_inputs()
    outputs = session.get_outputs()
    if len(inputs) != 1 or len(outputs) != 1:
        raise ValueError(f"Unexpected ONNX IO signature: inputs={len(inputs)}, outputs={len(outputs)}")

    t = np.linspace(0.0, 3.0, 48000, endpoint=False, dtype=np.float32)
    sample = 0.25 * np.sin(2.0 * np.pi * 220.0 * t)
    norm_sample = (sample - float(np.mean(sample))) / float(np.sqrt(float(np.var(sample)) + 1e-7))

    logits = np.asarray(
        session.run(None, {inputs[0].name: norm_sample.reshape(1, -1).astype(np.float32)})[0],
        dtype=np.float32,
    ).squeeze()
    if logits.shape != (2,):
        raise ValueError(f"Expected 2-class logits shape (2,), got {logits.shape}")

    exps = np.exp(logits - np.max(logits))
    spoof_prob = float((exps / np.sum(exps))[1])
    if not (0.0 <= spoof_prob <= 1.0):
        raise ValueError(f"Invalid spoof probability: {spoof_prob}")
    return round(spoof_prob, 4)


def setup_spoof_model(verify_only: bool = False) -> Path:
    """Download pinned wav2vec2 ONNX spoof model + metadata and verify inference."""
    from huggingface_hub import hf_hub_download

    spec = PINNED_MODELS["spoof"]
    cfg_path = Path(
        hf_hub_download(
            repo_id=spec["repo_id"],
            filename="config.json",
            revision=spec["revision"],
            local_files_only=verify_only,
        )
    )
    pp_path = Path(
        hf_hub_download(
            repo_id=spec["repo_id"],
            filename="preprocessor_config.json",
            revision=spec["revision"],
            local_files_only=verify_only,
        )
    )
    config = json.loads(cfg_path.read_text(encoding="utf-8"))
    preproc = json.loads(pp_path.read_text(encoding="utf-8"))
    verify_spoof_metadata(config, preproc)

    if not verify_only or not SPOOF_TARGET_PATH.is_file():
        onnx_cached = Path(
            hf_hub_download(
                repo_id=spec["repo_id"],
                filename=spec["onnx_filename"],
                revision=spec["revision"],
                local_files_only=verify_only,
            )
        )
        MODELS_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(onnx_cached, SPOOF_TARGET_PATH)

    prob = verify_spoof_onnx_inference(SPOOF_TARGET_PATH)
    print(
        f"[spoof] OK: {spec['repo_id']}@{spec['revision'][:8]} -> {SPOOF_TARGET_PATH.relative_to(REPO_ROOT)} "
        f"(id2label={{0:real,1:fake}}, do_normalize=True, smoke_prob={prob})"
    )
    return SPOOF_TARGET_PATH


def setup_whisper_models(verify_only: bool = False) -> None:
    """Download/verify pinned faster-whisper small and base models in HF cache."""
    from faster_whisper import WhisperModel
    from huggingface_hub import snapshot_download

    allow_patterns = [
        "config.json",
        "preprocessor_config.json",
        "model.bin",
        "tokenizer.json",
        "vocabulary.*",
    ]
    for key, size in (("whisper_small", "small"), ("whisper_base", "base")):
        spec = PINNED_MODELS[key]
        local_dir = snapshot_download(
            repo_id=spec["repo_id"],
            revision=spec["revision"],
            allow_patterns=allow_patterns,
            local_files_only=verify_only,
        )
        # Verify CTranslate2 INT8 model loads from the pinned snapshot
        _ = WhisperModel(local_dir, device="cpu", compute_type="int8", cpu_threads=2, local_files_only=True)
        print(f"[{key}] OK: {spec['repo_id']}@{spec['revision'][:8]} ({size} INT8)")


def verify_silero_vad() -> None:
    """Verify bundled ONNX Silero VAD loads cleanly."""
    from silero_vad import load_silero_vad

    _ = load_silero_vad(onnx=True)
    print("[vad] OK: silero_vad (ONNX)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Download and verify pinned TrustVoice RiskEngine models.")
    parser.add_argument("--verify-only", action="store_true", help="Verify locally cached models without downloading")
    parser.add_argument("--skip-whisper", action="store_true", help="Skip faster-whisper small/base download/check")
    args = parser.parse_args()

    verify_silero_vad()
    setup_spoof_model(verify_only=args.verify_only)
    if not args.skip_whisper:
        setup_whisper_models(verify_only=args.verify_only)
    print("Model setup and verification COMPLETE.")
    return 0


if __name__ == "__main__":
    if str(REPO_ROOT / "backend") not in sys.path:
        sys.path.insert(0, str(REPO_ROOT / "backend"))
    raise SystemExit(main())
