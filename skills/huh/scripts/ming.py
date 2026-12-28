# /// script
# requires-python = ">=3.15"
# dependencies = ["mlx-audio==0.6.13", "soundfile==0.14.0", "onnx==1.24.0"]
# ///
"""Speak lines with Ming-3.0 TTS 0.5B on an Apple Silicon Mac.

Run: uv run ming.py < request.json
"""

import json
import sys
from typing import TYPE_CHECKING, Protocol, TypedDict

import mlx.core as mx
import numpy as np
import soundfile as sf
from huggingface_hub import snapshot_download
from mlx_audio.tts.utils import load

if TYPE_CHECKING:
    from collections.abc import Iterable

REVISION = "ffd36ab5764c39c7e5565dfed66a3aeeced58ab9"
SILENCE_RATIO = 0.02
PAD_DIVISOR = 50
PAD_TAIL_MULTIPLIER = 3
RMS_GATE = 0.01
TARGET_RMS = 0.1
PEAK_LIMIT = 0.95


class VoiceSample(TypedDict):
    """Reference audio sample for voice cloning."""

    sample: str
    text: str


class LineRequest(TypedDict):
    """Single narration line to synthesize."""

    voice: str | VoiceSample
    text: str
    seed: int
    out: str


class VoiceRequest(TypedDict):
    """JSON payload sent on stdin by huh.ts."""

    lang: str
    readings: dict[str, list[str | int]]
    lines: list[LineRequest]


class AudioTensor(Protocol):
    """Minimal MLX array interface returned by mlx-audio."""

    def astype(self, dtype: object) -> object:
        """Cast tensor to target dtype."""
        ...


class GenerationResult(Protocol):
    """Single chunk yielded by model.generate."""

    audio: AudioTensor
    sample_rate: int


class TtsModel(Protocol):
    """Minimal mlx-audio TTS model interface."""

    def generate(
        self,
        text: str,
        *,
        lang_code: str,
        **kwargs: str,
    ) -> Iterable[GenerationResult]:
        """Yield synthesized audio chunks."""
        ...


def speak(model: TtsModel, lang: str, line: LineRequest) -> tuple[object, int]:
    """Synthesize, trim silence, and normalize loudness for one line."""
    voice = line["voice"]
    how = (
        {"voice": voice}
        if isinstance(voice, str)
        else {"ref_audio": voice["sample"], "ref_text": voice["text"]}
    )
    # Without a fixed seed the same line sounds different on every run.
    # generate() ignores a seed argument.
    mx.random.seed(line["seed"])
    result = next(iter(model.generate(line["text"], lang_code=lang, **how)))
    clip = np.asarray(result.audio.astype(mx.float32)).reshape(-1)
    loud = np.flatnonzero(np.abs(clip) > SILENCE_RATIO * np.abs(clip).max())
    pad = result.sample_rate // PAD_DIVISOR
    clip = clip[max(0, loud[0] - pad) : loud[-1] + PAD_TAIL_MULTIPLIER * pad]
    rms = np.sqrt((clip[np.abs(clip) > RMS_GATE] ** 2).mean())
    gain = min(TARGET_RMS / rms, PEAK_LIMIT / np.abs(clip).max())
    return clip * gain, int(result.sample_rate)


def main() -> None:
    """Read request JSON from stdin and write normalized 16-bit PCM WAV files."""
    request: VoiceRequest = json.load(sys.stdin)
    model: TtsModel = load(
        snapshot_download("inclusionAI/Ming-3.0-tts-0.5B", revision=REVISION)
    )
    lang = request["lang"]
    lines = request["lines"]
    if lines:
        # The first call of a run sounds different from the rest.
        speak(model, lang, lines[0])
    for line in lines:
        clip, rate = speak(model, lang, line)
        sf.write(line["out"], clip, rate, subtype="PCM_16")


if __name__ == "__main__":
    main()
