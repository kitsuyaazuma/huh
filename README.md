# huh

An Agent Skill that turns a pull request, diff, mechanism, or concept into a short narrated MP4 with hand-drawn animated diagrams.

## Install

```bash
npx skills add kitsuyaazuma/huh
```

## Usage

Ask your agent:

- `/huh this PR`
- `I don't get how ETag and 304 work, show me a video`

`script.ts`, `video.ts`, and custom `voice.command` entries run as local code. Run only projects from sources you trust.

## How it works

| Part            | Default                                                                   | Needs                                |
| --------------- | ------------------------------------------------------------------------- | ------------------------------------ |
| Video & diagram | [`@kitsuyaazuma/excaliclip`](https://github.com/kitsuyaazuma/excaliclip)  | Node.js 24+, Google Chrome, `ffmpeg` |
| Japanese voice  | [VOICEVOX](https://voicevox.hiroshiba.jp/)                                | `uv`, Apple Silicon Mac              |
| English voice   | [Ming-3.0 TTS 0.5B](https://huggingface.co/inclusionAI/Ming-3.0-tts-0.5B) | `uv`, Apple Silicon Mac              |

You can replace the built-in voices with any TTS you prefer via `voice.command` in `script.ts`, or use `voice: "silent"` on any platform. The skill asks before it downloads models or fonts into `~/.cache/huh/`.

## License

MIT. See [LICENSE](LICENSE).
