---
name: huh
description: Use this skill when the user wants an explainer video, animated diagram, or narrated walkthrough of a pull request, diff, mechanism, system, or concept. Triggers include "huh?", "I don't get this PR", "show me how this works", and Japanese requests such as 解説動画, 動画で説明して, 仕組みを見せて, よく分からないから動画にして. Creates a short narrated MP4 with hand-drawn animated diagrams. Not for editing existing footage, recording a screen, or writing a plain text explanation.
license: MIT
compatibility: Requires Node.js 24+, Google Chrome, and ffmpeg. Built-in voices also require uv, a one-time download, and an Apple Silicon Mac.
---

# huh

Explain one thing in a short video. You decide the story and draw the pictures. `scripts/huh.ts` (relative to this skill directory) handles voice, timing, checks, and rendering. Run it with `--help` for all options.

## Workflow

- [ ] 1. Read the real source: the diff, the code, or the docs. Do not guess to fill a gap. Tell the user what is missing.
- [ ] 2. `node scripts/huh.ts new <dir>`
- [ ] 3. Write `<dir>/script.ts`. Fill in `viewer` (who watches, and what they know about this topic) and `takeaway` (one sentence they can say afterwards) first. Every line must serve the takeaway.
- [ ] 4. For VOICEVOX, run `node scripts/huh.ts readings <dir>` first. Compare every reading with what you meant and fix `readings`. Then run `node scripts/huh.ts voice <dir>`.
- [ ] 5. Draw `<dir>/video.ts`. Get every time from `at("<name>")`.
- [ ] 6. Run `node scripts/huh.ts check <dir>`. Fix the errors and run it again until it passes.
- [ ] 7. Run `node scripts/huh.ts sheet <dir>`, then open every picture. Does each change come with its words, and does every arrow point at something? Could `viewer` say `takeaway` after this? If not, change the story and go back to step 3.
- [ ] 8. Run `node scripts/huh.ts render <dir>`.
- [ ] 9. Give the user the MP4, its length, and anything you could not check. Then ask one question that makes them use the takeaway, such as "What happens if the worker dies here?", not "What is this part called?". Do not show the answer. When they reply, say what is right, what is not, and why. If they ask for more, ask one question at a time about a point you have not covered. If they got a point wrong, ask it again in a new way. Stop when the points run out or they stop. Skip the question if the video only announces a change or is for someone else.

Read [references/how-to-explain.md](references/how-to-explain.md) when you are not sure how much to explain, what to cut, or whether something should move, and whenever step 7 fails.

## Defaults

- One narrator. In either language, use two speakers if the user asks for a dialogue: one asks what `viewer` would wonder or get wrong, and the other answers. Japanese: ずんだもん asks, 四国めたん answers. English: `US_Emma` asks, `UK_George` answers.
- Japanese: VOICEVOX, ずんだもん, small subtitles. English: Ming, `US_Emma`, no subtitles, no characters.
- When ずんだもん or 四国めたん speaks, suggest their talking faces, [zundamon-metan.ts](https://gist.github.com/kitsuyaazuma/cace9c206c745790e589e8ffe7d08ea5), before you write `video.ts`. Tell the user that they are unofficial fan work under the [character guideline](https://zunko.jp/guideline.html), and that a company may need a paid license. If the user agrees, run `curl -fsSL -o <dir>/zundamon-metan.ts https://gist.githubusercontent.com/kitsuyaazuma/cace9c206c745790e589e8ffe7d08ea5/raw/zundamon-metan.ts` and follow the comment at the top of the file. If not, make the video without faces.
- If the language or subtitle preference is unclear, ask which language to use and whether to show subtitles.
- Use another voice only if the user asks: set `voice` in `script.ts`. Ming can also speak Japanese, with an accent. VOICEVOX speaks only Japanese. Write the lines to suit the speaker: 「〜なのだ」 is for ずんだもん, not for a Ming voice.
- No quiz inside the video. If the user asks for one, put one question at the end, keep it on screen, and set `pause` on the line that answers it.
- If a still picture and three sentences explain it as well, say so before you make a video.

## Gotchas

- `check` finds broken videos, not unclear ones. Passing it does not finish step 7.
- The voice sets the timing. After you change a line, run `voice` again before you look at the picture. Unchanged lines keep their audio.
- `voice` and `readings` exit with code 3 when they need a download, and print the file, source, size, and terms. Ask the user, then run the command again with `--download`.
- Node.js runs `.ts` files without checking types. Trust the errors from `huh.ts`, not the absence of a type error.
- If one Ming line sounds wrong, set `seed: 2` on that line. Do not rewrite a good sentence for it.
- Write `say` as the viewer reads it. If the voice misreads a word, add it to `readings`. Do not respell the subtitle. VOICEVOX reads two adjacent words from `readings` as one phrase, so put a particle between them.
- In Japanese, the word that matters often comes last, and a change that waits for it is late. Wait for an earlier word: `at("queue", "リクエスト")`.
- `frame(t)` in `video.ts` must return the same picture for the same `t`: no clock, no randomness.
- Without `--font`, Japanese kanji appear with Chinese glyph shapes. `huh.ts` passes the font after you download it.
- Keep a part in the same place for as long as it means the same thing. A part that jumps looks like a new part. Parts drawn the same in two scenes stay on screen by themselves.
- For a second language or speaker, share `video.ts` and move the words on screen into `words.ts`. Write the lines again. Do not translate them.
- `script.ts`, `video.ts`, and a custom voice command run as code. Do not run ones from a source the user does not trust.
