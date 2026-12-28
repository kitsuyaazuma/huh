import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HUH = join(ROOT, "skills", "huh", "scripts", "huh.ts");

function runHuh(args: string[], env: NodeJS.ProcessEnv = {}) {
  const res = spawnSync(process.execPath, [HUH, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  let json: Record<string, unknown> | undefined;
  const trimmed = res.stdout.trim();
  if (trimmed.startsWith("{")) {
    json = JSON.parse(trimmed) as Record<string, unknown>;
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("--help exits 0 and prints usage and exit codes", () => {
  const res = runHuh(["--help"]);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /Usage:/);
  assert.match(res.stdout, /Exit codes:/);
});

test("script validation catches bad scripts with actionable errors", () => {
  const dir = makeTempDir("huh-val-");
  try {
    // 1. Unknown speaker in lines[0].who
    writeFileSync(
      join(dir, "script.ts"),
      `export default {
        viewer: "dev",
        takeaway: "x",
        lang: "ja",
        voice: "silent",
        speakers: { "ずんだもん": {} },
        lines: [{ who: "zunda", say: "テスト" }],
      };`,
    );
    let res = runHuh(["voice", dir]);
    assert.equal(res.status, 2);
    assert.match(String(res.json?.error), /lines\[0\]\.who is "zunda"/);
    assert.match(String(res.json?.error), /ずんだもん/);

    // 2. Duplicate shows
    writeFileSync(
      join(dir, "script.ts"),
      `export default {
        viewer: "dev",
        takeaway: "x",
        lang: "en",
        voice: "silent",
        speakers: { narrator: {} },
        lines: [
          { who: "narrator", say: "First line.", shows: ["dup"] },
          { who: "narrator", say: "Second line.", shows: ["dup"] },
        ],
      };`,
    );
    res = runHuh(["voice", dir]);
    assert.equal(res.status, 2);
    assert.match(String(res.json?.error), /Duplicate shows name "dup"/);

    // 3. English + voicevox
    writeFileSync(
      join(dir, "script.ts"),
      `export default {
        viewer: "dev",
        takeaway: "x",
        lang: "en",
        voice: "voicevox",
        speakers: { narrator: {} },
        lines: [{ who: "narrator", say: "Hello." }],
      };`,
    );
    res = runHuh(["voice", dir]);
    assert.equal(res.status, 2);
    assert.match(String(res.json?.error), /ming/);

    // 4. Ming with [kana, accent] tuple
    writeFileSync(
      join(dir, "script.ts"),
      `export default {
        viewer: "dev",
        takeaway: "x",
        lang: "en",
        voice: "ming",
        speakers: { narrator: {} },
        readings: { API: ["エーピーアイ", 5] },
        lines: [{ who: "narrator", say: "Hello API." }],
      };`,
    );
    res = runHuh(["voice", dir]);
    assert.equal(res.status, 2);
    assert.match(String(res.json?.error), /plain string/);

    // 5. VOICEVOX custom numeric speaker without credit
    writeFileSync(
      join(dir, "script.ts"),
      `export default {
        viewer: "dev",
        takeaway: "x",
        lang: "ja",
        voice: "voicevox",
        speakers: { host: { voice: 99 } },
        lines: [{ who: "host", say: "こんにちは" }],
      };`,
    );
    res = runHuh(["voice", dir]);
    assert.equal(res.status, 2);
    assert.match(String(res.json?.error), /credit/);

    // 6. readings on non-VOICEVOX
    writeFileSync(
      join(dir, "script.ts"),
      `export default {
        viewer: "dev",
        takeaway: "x",
        lang: "en",
        voice: "ming",
        speakers: { narrator: {} },
        lines: [{ who: "narrator", say: "Hello." }],
      };`,
    );
    res = runHuh(["readings", dir]);
    assert.equal(res.status, 2);
    assert.match(String(res.json?.error), /VOICEVOX/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("new refuses non-empty directory without overwriting", () => {
  const dir = makeTempDir("huh-nonempty-");
  try {
    writeFileSync(join(dir, "keep.txt"), "safe");
    const res = runHuh(["new", dir]);
    assert.equal(res.status, 2);
    assert.equal(readFileSync(join(dir, "keep.txt"), "utf8"), "safe");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("custom voice command synthesizes WAVs, caches unchanged lines, and detects stale timeline", () => {
  const dir = makeTempDir("huh-cmdvoice-");
  try {
    // A tiny Node script that reads request JSON from stdin and writes 0.5s silent 16-bit PCM mono WAVs
    const synthScript = join(dir, "fake-tts.mjs");
    writeFileSync(
      synthScript,
      `import { readFileSync, writeFileSync } from "node:fs";
      const req = JSON.parse(readFileSync(0, "utf8"));
      const rate = 24000;
      const samples = rate / 2; // 0.5s
      const dataLen = samples * 2;
      for (const line of req.lines) {
        const buf = Buffer.alloc(44 + dataLen);
        buf.write("RIFF", 0); buf.writeUInt32LE(36 + dataLen, 4);
        buf.write("WAVE", 8); buf.write("fmt ", 12);
        buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
        buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
        buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32);
        buf.writeUInt16LE(16, 34); buf.write("data", 36);
        buf.writeUInt32LE(dataLen, 40);
        writeFileSync(line.out, buf);
      }`,
    );

    const makeScript = (line2: string) => `export default {
      viewer: "dev",
      takeaway: "caching works",
      lang: "en",
      voice: { command: "node fake-tts.mjs" },
      speakers: { host: {}, guide: {} },
      lines: [
        { who: "host", say: "Line one.", shows: ["one"] },
        { who: "guide", say: ${JSON.stringify(line2)}, shows: ["two"] },
        { who: "guide", say: "Line three.", shows: ["three"] },
      ],
    };`;

    writeFileSync(join(dir, "script.ts"), makeScript("Line two."));
    const first = runHuh(["voice", dir]);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.json?.synthesized, 3);
    assert.equal(first.json?.cached, 0);
    assert.ok(existsSync(join(dir, "out", "voice.wav")));

    // Change only line 2 -> only 1 line should be re-synthesized
    writeFileSync(join(dir, "script.ts"), makeScript("Line two edited."));
    const second = runHuh(["voice", dir]);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.json?.synthesized, 1);
    assert.equal(second.json?.cached, 2);

    // Edit script.ts without running voice -> check fails with exit 2 (stale timeline)
    writeFileSync(join(dir, "script.ts"), makeScript("Line two stale."));
    const stale = runHuh(["check", dir]);
    assert.equal(stale.status, 2);
    assert.match(String(stale.json?.error), /changed since out\/timeline\.json/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("M0 end-to-end: new -> silent voice -> check -> sheet -> render, plus check failures", () => {
  const parent = makeTempDir("huh-e2e-");
  const dir = join(parent, "demo");
  try {
    const newRes = runHuh(["new", dir]);
    assert.equal(newRes.status, 0, newRes.stderr);

    const scriptPath = join(dir, "script.ts");
    writeFileSync(
      scriptPath,
      readFileSync(scriptPath, "utf8").replace('lang: "en",', 'lang: "en",\n  voice: "silent",'),
    );

    const voiceRes = runHuh(["voice", dir]);
    assert.equal(voiceRes.status, 0, voiceRes.stderr);
    assert.equal(voiceRes.json?.engine, "silent");

    const checkRes = runHuh(["check", dir]);
    assert.equal(checkRes.status, 0, checkRes.stderr);
    assert.equal(checkRes.json?.ok, true);

    const sheetRes = runHuh(["sheet", dir]);
    assert.equal(sheetRes.status, 0, sheetRes.stderr);
    assert.ok(existsSync(join(dir, "out", "sheet-40-1.png")));
    assert.ok(existsSync(join(dir, "out", "sheet-80-1.png")));

    // An overlay is drawn, but check ignores what it covers
    const plainSheet = readFileSync(join(dir, "out", "sheet-80-1.png"));
    const plainVideo = readFileSync(join(dir, "video.ts"), "utf8");
    writeFileSync(
      join(dir, "video.ts"),
      plainVideo.replace(/\]\);\s*$/, '], () => [note("OVERLAY", 200, 420)]);\n'),
    );
    assert.equal(runHuh(["check", dir]).status, 0);
    assert.equal(runHuh(["sheet", dir]).status, 0);
    assert.notDeepEqual(readFileSync(join(dir, "out", "sheet-80-1.png")), plainSheet);
    writeFileSync(join(dir, "video.ts"), plainVideo);

    const renderRes = runHuh(["render", dir]);
    assert.equal(renderRes.status, 0, renderRes.stderr);
    assert.ok(existsSync(join(dir, "out", "video.mp4")));

    // Broken video: overlapping text -> exit 1
    const videoPath = join(dir, "video.ts");
    const origVideo = readFileSync(videoPath, "utf8");
    writeFileSync(
      videoPath,
      origVideo.replace(
        "...api,",
        '...api, note("OVERLAP1", 200, 420), note("OVERLAP2", 200, 420),',
      ),
    );
    const overlapRes = runHuh(["check", dir]);
    assert.equal(overlapRes.status, 1);
    assert.equal(overlapRes.json?.ok, false);

    // Broken video: unknown shows name -> exit 2
    writeFileSync(videoPath, origVideo.replace('at("queue")', 'at("missing")'));
    const missingShowRes = runHuh(["check", dir]);
    assert.equal(missingShowRes.status, 2);

    // Broken video: short-lived text (< 1s) -> exit 1
    writeFileSync(
      videoPath,
      origVideo.replace(
        "...api,",
        '...api, ...(t >= 2 && t < 2.5 ? [note("FLASH", 200, 200)] : []),',
      ),
    );
    const shortTextRes = runHuh(["check", dir]);
    assert.equal(shortTextRes.status, 1);
    const issues = (shortTextRes.json?.issues as Array<{ kind: string }>) ?? [];
    assert.ok(issues.some((i) => i.kind === "short-text"));
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
