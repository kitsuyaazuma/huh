# /// script
# requires-python = ">=3.15"
# dependencies = []
# ///
"""Speak lines with VOICEVOX CORE.

Run: uv run --with <voicevox_core wheel> voicevox.py < request.json
With --readings it prints how each line is read, as JSON, and makes no sound.
"""

import json
import os
import sys
from pathlib import Path
from typing import TypedDict

from voicevox_core import UserDictWord
from voicevox_core.blocking import (
    Onnxruntime,
    OpenJtalk,
    Synthesizer,
    UserDict,
    VoiceModelFile,
)


class LineRequest(TypedDict):
    """Single narration line to synthesize or inspect."""

    voice: int
    text: str
    seed: int
    out: str


class VoiceRequest(TypedDict):
    """JSON payload sent on stdin by huh.ts."""

    lang: str
    readings: dict[str, list[str | int]]
    lines: list[LineRequest]


def main() -> None:
    """Read request JSON from stdin and synthesize WAVs or print kana readings."""
    files = Path(os.environ["HUH_CACHE"])
    request: VoiceRequest = json.load(sys.stdin)
    # Longest first, so that "Cloud Storage" is replaced before "Storage".
    readings = sorted(request["readings"].items(), key=lambda item: -len(item[0]))

    words = UserDict()
    for _, entry in readings:
        kana, accent = str(entry[0]), int(entry[1])
        words.add_word(UserDictWord(kana, kana, accent, "PROPER_NOUN", 9))

    jtalk = OpenJtalk(str(files / "open_jtalk_dic_utf_8-1.11"))
    jtalk.use_user_dict(words)
    runtime = next(
        files.glob("voicevox_onnxruntime-*/lib/libvoicevox_onnxruntime.1*.dylib")
    )
    core = Synthesizer(Onnxruntime.load_once(filename=str(runtime)), jtalk)
    with VoiceModelFile.open(str(files / "0.vvm")) as model:
        core.load_voice_model(model)

    heard: list[dict[str, str]] = []
    for line in request["lines"]:
        text = line["text"].replace(" ", "")  # A space makes VOICEVOX pause.
        for written, entry in readings:
            text = text.replace(written.replace(" ", ""), str(entry[0]))
        if "--readings" in sys.argv:
            query = core.create_audio_query(text, line["voice"])
            heard.append({"text": line["text"], "kana": query.kana})
        else:
            Path(line["out"]).write_bytes(core.tts(text, line["voice"]))

    if heard:
        sys.stdout.write(f"{json.dumps(heard, ensure_ascii=False, indent=1)}\n")


if __name__ == "__main__":
    main()
