#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { cpus, homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const EXIT_CHECK_FAILED = 1;
const EXIT_ERROR = 2;
const EXIT_DOWNLOAD_NEEDED = 3;
const EXIT_MISSING_SOFTWARE = 4;

const FPS = 30;
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = resolve(SCRIPT_DIR, "..");
const TEMPLATE_DIR = join(SKILL_DIR, "assets", "template");
const CACHE_DIR = process.env.HUH_CACHE || join(homedir(), ".cache", "huh");

type Lang = "ja" | "en";
type VoiceSample = { sample: string; text: string };
type VoiceValue = string | number | VoiceSample;
type EngineConfig =
  | { kind: "voicevox" }
  | { kind: "ming" }
  | { kind: "silent" }
  | { kind: "command"; command: string };

interface ResolvedSpeaker {
  voice: VoiceValue;
  color: string;
  credit?: string;
}

interface ValidatedLine {
  who: string;
  say: string;
  shows: string[];
  pause: number;
  seed: number;
}

interface ValidatedScript {
  viewer: string;
  takeaway: string;
  lang: Lang;
  engine: EngineConfig;
  subtitles: boolean;
  speakers: Record<string, ResolvedSpeaker>;
  stringReadings: Array<[string, string]>;
  tupleReadings: Record<string, [string, number]>;
  lines: ValidatedLine[];
}

interface TimelineLine {
  who: string;
  say: string;
  shows: string[];
  start: number;
  end: number;
}

interface Timeline {
  script: string;
  duration: number;
  subtitles: boolean;
  speakers: Record<string, { color: string; credit?: string }>;
  lines: TimelineLine[];
}

interface CheckIssue {
  kind: string;
  time: number;
  message: string;
}

interface DownloadAsset {
  name: string;
  url: string;
  size: string;
  sha256: string;
  extract?: boolean;
  checkPath: string;
  terms: string;
}

const VOICEVOX_BY_NAME: Record<string, { id: number; credit: string; color: string }> = {
  ずんだもん: { id: 3, credit: "VOICEVOX:ずんだもん", color: "#3b6d07" },
  四国めたん: { id: 2, credit: "VOICEVOX:四国めたん", color: "#b0247f" },
};
const VOICEVOX_BY_ID: Record<number, { name: string; credit: string; color: string }> = {
  3: { name: "ずんだもん", credit: "VOICEVOX:ずんだもん", color: "#3b6d07" },
  2: { name: "四国めたん", credit: "VOICEVOX:四国めたん", color: "#b0247f" },
};
const VOICEVOX_DEFAULT_ORDER = ["ずんだもん", "四国めたん"] as const;
const MING_VOICES = ["US_Emma", "UK_George", "UK_Charlotte"] as const;
const DEFAULT_COLORS = ["#1971c2", "#3b6d07"] as const;

const VOICEVOX_WHEEL_NAME = "voicevox_core-0.17.2-cp310-abi3-macosx_11_0_arm64.whl";
const VOICEVOX_ENGINE_VERSION = "voicevox:0.17.2:0.17.1";
const MING_ENGINE_VERSION = "ming:0.6.13:ffd36ab5764c39c7e5565dfed66a3aeeced58ab9";
const PATCHED_FONT_NAME = "setofont-huh.ttf";

const VOICEVOX_ASSETS: DownloadAsset[] = [
  {
    name: VOICEVOX_WHEEL_NAME,
    url: `https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.2/${VOICEVOX_WHEEL_NAME}`,
    size: "1.5 MB",
    sha256: "2849809b62374de46c93844ac57dfb5852b9b8dcb6bb0445dccdc48ea96f397a",
    checkPath: VOICEVOX_WHEEL_NAME,
    terms: "VOICEVOX Terms: https://voicevox.hiroshiba.jp/term/",
  },
  {
    name: "voicevox_onnxruntime-osx-arm64-1.17.3.tgz",
    url: "https://github.com/VOICEVOX/onnxruntime-builder/releases/download/voicevox_onnxruntime-1.17.3/voicevox_onnxruntime-osx-arm64-1.17.3.tgz",
    size: "5 MB",
    sha256: "96d7ea1928a0a15485492d37621387df50f40a792e2a6817d4df73ecd18571f2",
    extract: true,
    checkPath: "voicevox_onnxruntime-osx-arm64-1.17.3",
    terms:
      "onnxruntime TERMS.txt inside archive (https://github.com/VOICEVOX/onnxruntime-builder/releases/tag/voicevox_onnxruntime-1.17.3)",
  },
  {
    name: "0.vvm",
    url: "https://github.com/VOICEVOX/voicevox_vvm/releases/download/0.17.1/0.vvm",
    size: "57 MB",
    sha256: "ecd35374d4182cd883cba5040376f7f888cc6ba248b1c2f4cea07cdb34bb1318",
    checkPath: "0.vvm",
    terms: "Voice terms: https://zunko.jp/con_ongen_kiyaku.html & https://zunko.jp/guideline.html",
  },
  {
    name: "open_jtalk_dic_utf_8-1.11.tar.gz",
    url: "https://github.com/r9y9/open_jtalk/releases/download/v1.11.1/open_jtalk_dic_utf_8-1.11.tar.gz",
    size: "23 MB",
    sha256: "fe6ba0e43542cef98339abdffd903e062008ea170b04e7e2a35da805902f382a",
    extract: true,
    checkPath: "open_jtalk_dic_utf_8-1.11",
    terms: "Open JTalk dictionary (Modified BSD / NAIST Japanese Dictionary)",
  },
];

const SETOFONT_ASSET: DownloadAsset = {
  name: "fonts-seto_6.20.orig.tar.xz",
  url: "https://deb.debian.org/debian/pool/main/f/fonts-seto/fonts-seto_6.20.orig.tar.xz",
  size: "7 MB",
  sha256: "816056d54776edb012da3eeabe00fd78a11ce47e200cb34984eb75b062bbd98a",
  extract: true,
  checkPath: PATCHED_FONT_NAME,
  terms: "SetoFont: SIL Open Font License 1.1 (OFL-1.1)",
};

class HuhError extends Error {
  readonly code: number;
  readonly payload: Record<string, unknown> | undefined;
  constructor(code: number, message: string, payload?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.payload = payload;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const sha256Buffer = (buf: Buffer | string): string =>
  createHash("sha256").update(buf).digest("hex");

const sha256File = (path: string): string => sha256Buffer(readFileSync(path));

function emitJson(obj: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function logErr(msg: string): void {
  process.stderr.write(`${msg}\n`);
}

function commandExists(cmd: string): boolean {
  const res = spawnSync("which", [cmd], { stdio: "ignore" });
  return res.status === 0;
}

function chromeExists(): boolean {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return true;
  if (process.platform === "darwin") {
    if (existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")) return true;
    if (existsSync("/Applications/Chromium.app/Contents/MacOS/Chromium")) return true;
  }
  return (
    commandExists("google-chrome") || commandExists("chromium") || commandExists("chromium-browser")
  );
}

function checkBasePrereqs(): void {
  const missing: string[] = [];
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 24) missing.push(`Node.js 24+ (found ${process.versions.node})`);
  if (!chromeExists()) missing.push("Google Chrome");
  if (!commandExists("ffmpeg")) missing.push("ffmpeg");
  if (!commandExists("ffprobe")) missing.push("ffprobe");
  if (missing.length > 0) {
    throw new HuhError(
      EXIT_MISSING_SOFTWARE,
      `Missing required software: ${missing.join(", ")}. Install them and try again.`,
    );
  }
}

function checkAppleSilicon(engineName: string): void {
  if (process.platform !== "darwin" || process.arch !== "arm64") {
    throw new HuhError(
      EXIT_MISSING_SOFTWARE,
      `${engineName} requires an Apple Silicon Mac (darwin arm64). On ${process.platform} ${process.arch}, set voice to "silent" or { command: "..." } in script.ts.`,
    );
  }
  if (!commandExists("uv")) {
    throw new HuhError(
      EXIT_MISSING_SOFTWARE,
      `Missing required software: uv (needed for ${engineName}). Install uv (https://docs.astral.sh/uv/) or set voice to "silent".`,
    );
  }
}

function excaliclipCliPath(dir: string): string {
  const cli = join(dir, "node_modules", "@kitsuyaazuma", "excaliclip", "dist", "cli.js");
  if (!existsSync(cli)) {
    throw new HuhError(
      EXIT_MISSING_SOFTWARE,
      `excaliclip is not installed in "${dir}". Run "npm install" in "${dir}" first.`,
    );
  }
  return cli;
}

function patchedFontPath(): string | undefined {
  const p = join(CACHE_DIR, PATCHED_FONT_NAME);
  return existsSync(p) ? p : undefined;
}

async function loadAndValidateScript(
  dir: string,
): Promise<{ script: ValidatedScript; hash: string }> {
  const scriptPath = join(dir, "script.ts");
  if (!existsSync(scriptPath)) {
    throw new HuhError(
      EXIT_ERROR,
      `No script.ts found in "${dir}". Run "node scripts/huh.ts new ${dir}" or create script.ts.`,
    );
  }
  const hash = sha256File(scriptPath);
  let mod: { default?: unknown };
  try {
    mod = (await import(`${pathToFileURL(scriptPath).href}?t=${Date.now()}`)) as {
      default?: unknown;
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new HuhError(EXIT_ERROR, `Failed to load script.ts: ${msg}`);
  }
  const raw = mod.default;
  if (!isRecord(raw)) {
    throw new HuhError(EXIT_ERROR, `script.ts must default-export an object matching Script.`);
  }

  if (typeof raw.viewer !== "string" || raw.viewer.trim() === "") {
    throw new HuhError(
      EXIT_ERROR,
      `script.viewer must be a non-empty string describing who watches and what they know.`,
    );
  }
  if (typeof raw.takeaway !== "string" || raw.takeaway.trim() === "") {
    throw new HuhError(
      EXIT_ERROR,
      `script.takeaway must be a non-empty string (one sentence the viewer can say afterwards).`,
    );
  }
  if (raw.lang !== "ja" && raw.lang !== "en") {
    throw new HuhError(
      EXIT_ERROR,
      `script.lang is ${JSON.stringify(raw.lang)}. Expected "ja" or "en".`,
    );
  }
  const lang: Lang = raw.lang;

  // Voice engine
  let engine: EngineConfig;
  if (raw.voice === undefined) {
    engine = lang === "ja" ? { kind: "voicevox" } : { kind: "ming" };
  } else if (raw.voice === "voicevox" || raw.voice === "ming" || raw.voice === "silent") {
    engine = { kind: raw.voice };
  } else if (
    isRecord(raw.voice) &&
    typeof raw.voice.command === "string" &&
    raw.voice.command.trim() !== ""
  ) {
    engine = { kind: "command", command: raw.voice.command };
  } else {
    throw new HuhError(
      EXIT_ERROR,
      `script.voice is invalid. Expected "voicevox", "ming", "silent", or { command: "..." }.`,
    );
  }

  if (engine.kind === "voicevox" && lang === "en") {
    throw new HuhError(
      EXIT_ERROR,
      `VOICEVOX only speaks Japanese, but script.lang is "en". Set voice: "ming" (or remove voice to use the English default).`,
    );
  }

  // Subtitles
  let subtitles: boolean;
  if (raw.subtitles === undefined) {
    subtitles = lang === "ja" || engine.kind === "silent";
  } else if (typeof raw.subtitles === "boolean") {
    subtitles = raw.subtitles;
  } else {
    throw new HuhError(EXIT_ERROR, `script.subtitles must be a boolean if specified.`);
  }

  // Readings
  const stringReadings: Array<[string, string]> = [];
  const tupleReadings: Record<string, [string, number]> = {};
  if (raw.readings !== undefined) {
    if (!isRecord(raw.readings)) {
      throw new HuhError(
        EXIT_ERROR,
        `script.readings must be an object mapping words to readings.`,
      );
    }
    for (const [word, val] of Object.entries(raw.readings)) {
      if (word.trim() === "") {
        throw new HuhError(EXIT_ERROR, `script.readings contains an empty key. Remove it.`);
      }
      if (typeof val === "string") {
        stringReadings.push([word, val]);
      } else if (
        Array.isArray(val) &&
        val.length === 2 &&
        typeof val[0] === "string" &&
        val[0].trim() !== "" &&
        typeof val[1] === "number" &&
        Number.isInteger(val[1]) &&
        val[1] >= 0
      ) {
        if (engine.kind === "ming") {
          throw new HuhError(
            EXIT_ERROR,
            `script.readings["${word}"] uses a [kana, accent] tuple, which Ming does not support. Use a plain string instead (e.g. { "${word}": "${val[0]}" }).`,
          );
        }
        tupleReadings[word] = [val[0], val[1]];
      } else {
        throw new HuhError(
          EXIT_ERROR,
          `script.readings["${word}"] is invalid. Expected a string or [kana: string, accent: number].`,
        );
      }
    }
  }
  stringReadings.sort((a, b) => b[0].length - a[0].length);

  // Speakers
  if (!isRecord(raw.speakers) || Object.keys(raw.speakers).length === 0) {
    throw new HuhError(
      EXIT_ERROR,
      `script.speakers must be a non-empty object mapping speaker names to settings.`,
    );
  }

  const speakers: Record<string, ResolvedSpeaker> = {};
  const usedVoices = new Set<string | number>();
  let fallbackColorIdx = 0;

  // First pass: record explicitly assigned voices or known key names
  const speakerEntries = Object.entries(raw.speakers);
  for (const [key, cfg] of speakerEntries) {
    if (!isRecord(cfg)) {
      throw new HuhError(EXIT_ERROR, `script.speakers["${key}"] must be an object (e.g. {}).`);
    }
    if (cfg.voice !== undefined) {
      if (typeof cfg.voice === "string") {
        if (engine.kind === "voicevox" && VOICEVOX_BY_NAME[cfg.voice]) {
          usedVoices.add(VOICEVOX_BY_NAME[cfg.voice]!.id);
        } else {
          usedVoices.add(cfg.voice);
        }
      } else if (typeof cfg.voice === "number") {
        usedVoices.add(cfg.voice);
      }
    } else if (engine.kind === "voicevox" || (engine.kind === "command" && lang === "ja")) {
      const known = VOICEVOX_BY_NAME[key];
      if (known) usedVoices.add(known.id);
    } else if (engine.kind === "ming" || (engine.kind === "command" && lang === "en")) {
      if ((MING_VOICES as readonly string[]).includes(key)) usedVoices.add(key);
    }
  }

  for (const [key, cfgRaw] of speakerEntries) {
    const cfg = cfgRaw as Record<string, unknown>;
    if (cfg.color !== undefined && typeof cfg.color !== "string") {
      throw new HuhError(EXIT_ERROR, `script.speakers["${key}"].color must be a string.`);
    }
    if (cfg.credit !== undefined && typeof cfg.credit !== "string") {
      throw new HuhError(EXIT_ERROR, `script.speakers["${key}"].credit must be a string.`);
    }

    let voice: VoiceValue;
    let autoCredit: string | undefined;
    let autoColor: string | undefined;

    const useVoicevoxDefaults =
      engine.kind === "voicevox" || (engine.kind === "command" && lang === "ja");
    const useMingDefaults = engine.kind === "ming" || (engine.kind === "command" && lang === "en");

    if (cfg.voice === undefined) {
      if (useVoicevoxDefaults) {
        const known = VOICEVOX_BY_NAME[key];
        if (known) {
          voice = known.id;
          autoCredit = known.credit;
          autoColor = known.color;
        } else {
          const nextName =
            VOICEVOX_DEFAULT_ORDER.find((n) => !usedVoices.has(VOICEVOX_BY_NAME[n]!.id)) ??
            VOICEVOX_DEFAULT_ORDER[0];
          const info = VOICEVOX_BY_NAME[nextName]!;
          usedVoices.add(info.id);
          voice = info.id;
          autoCredit = info.credit;
          autoColor = info.color;
        }
      } else if (useMingDefaults) {
        if ((MING_VOICES as readonly string[]).includes(key)) {
          voice = key;
        } else {
          const nextVoice = MING_VOICES.find((v) => !usedVoices.has(v)) ?? MING_VOICES[0];
          usedVoices.add(nextVoice);
          voice = nextVoice;
        }
      } else {
        voice = key;
      }
    } else if (typeof cfg.voice === "string") {
      if (cfg.voice.trim() === "") {
        throw new HuhError(EXIT_ERROR, `script.speakers["${key}"].voice must not be empty.`);
      }
      if (engine.kind === "voicevox" || (engine.kind === "command" && lang === "ja")) {
        const known = VOICEVOX_BY_NAME[cfg.voice];
        if (known) {
          voice = known.id;
          autoCredit = known.credit;
          autoColor = known.color;
        } else if (engine.kind === "voicevox") {
          throw new HuhError(
            EXIT_ERROR,
            `Unknown VOICEVOX voice name "${cfg.voice}" for speaker "${key}". Use "ずんだもん", "四国めたん", or a numeric speaker ID with credit.`,
          );
        } else {
          voice = cfg.voice;
        }
      } else {
        voice = cfg.voice;
      }
    } else if (typeof cfg.voice === "number") {
      if (!Number.isInteger(cfg.voice) || cfg.voice < 0) {
        throw new HuhError(
          EXIT_ERROR,
          `script.speakers["${key}"].voice must be a non-negative integer.`,
        );
      }
      voice = cfg.voice;
      const known = VOICEVOX_BY_ID[cfg.voice];
      if (known) {
        autoCredit = known.credit;
        autoColor = known.color;
      }
    } else if (isRecord(cfg.voice)) {
      if (
        typeof cfg.voice.sample !== "string" ||
        cfg.voice.sample.trim() === "" ||
        typeof cfg.voice.text !== "string" ||
        cfg.voice.text.trim() === ""
      ) {
        throw new HuhError(
          EXIT_ERROR,
          `script.speakers["${key}"].voice object must have non-empty "sample" and "text" strings.`,
        );
      }
      if (engine.kind === "voicevox") {
        throw new HuhError(
          EXIT_ERROR,
          `VOICEVOX does not support voice cloning samples. Use voice: "ming" for sample-based voices.`,
        );
      }
      voice = { sample: resolve(dir, cfg.voice.sample), text: cfg.voice.text };
    } else {
      throw new HuhError(
        EXIT_ERROR,
        `script.speakers["${key}"].voice must be a string, number, or { sample, text }.`,
      );
    }

    const credit = cfg.credit !== undefined ? cfg.credit : autoCredit;
    if (engine.kind === "voicevox" && (!credit || credit.trim() === "")) {
      throw new HuhError(
        EXIT_ERROR,
        `script.speakers["${key}"] uses VOICEVOX voice ${JSON.stringify(voice)} without a credit. Add credit (e.g. "VOICEVOX:...") to speakers["${key}"].`,
      );
    }

    const knownByKey = VOICEVOX_BY_NAME[key];
    const color =
      cfg.color ??
      autoColor ??
      knownByKey?.color ??
      DEFAULT_COLORS[fallbackColorIdx++ % DEFAULT_COLORS.length]!;

    speakers[key] = { voice, color, ...(credit ? { credit } : {}) };
  }

  // Lines
  if (!Array.isArray(raw.lines) || raw.lines.length === 0) {
    throw new HuhError(EXIT_ERROR, `script.lines must be a non-empty array of Line objects.`);
  }
  const speakerNames = Object.keys(speakers);
  const seenShows = new Map<string, number>();
  const lines: ValidatedLine[] = [];

  for (let i = 0; i < raw.lines.length; i++) {
    const item: unknown = raw.lines[i];
    if (!isRecord(item)) {
      throw new HuhError(EXIT_ERROR, `lines[${i}] must be an object.`);
    }
    if (typeof item.who !== "string" || !(item.who in speakers)) {
      const expected = speakerNames.map((n) => `"${n}"`).join(", ");
      throw new HuhError(
        EXIT_ERROR,
        `lines[${i}].who is ${JSON.stringify(item.who)}. Expected one of: ${expected}. Add it to speakers or fix the name.`,
      );
    }
    if (typeof item.say !== "string" || item.say.trim() === "") {
      throw new HuhError(EXIT_ERROR, `lines[${i}].say must be a non-empty string.`);
    }
    const shows: string[] = [];
    if (item.shows !== undefined) {
      if (!Array.isArray(item.shows)) {
        throw new HuhError(EXIT_ERROR, `lines[${i}].shows must be an array of strings.`);
      }
      for (const s of item.shows) {
        if (typeof s !== "string" || s.trim() === "") {
          throw new HuhError(EXIT_ERROR, `lines[${i}].shows must contain only non-empty strings.`);
        }
        const prev = seenShows.get(s);
        if (prev !== undefined) {
          throw new HuhError(
            EXIT_ERROR,
            `Duplicate shows name "${s}" in lines[${prev}] and lines[${i}]. Every shows name must be unique.`,
          );
        }
        seenShows.set(s, i);
        shows.push(s);
      }
    }
    let pause = 0;
    if (item.pause !== undefined) {
      if (typeof item.pause !== "number" || !Number.isFinite(item.pause) || item.pause < 0) {
        throw new HuhError(EXIT_ERROR, `lines[${i}].pause must be a non-negative finite number.`);
      }
      pause = item.pause;
    }
    let seed = 1;
    if (item.seed !== undefined) {
      if (typeof item.seed !== "number" || !Number.isInteger(item.seed) || item.seed < 0) {
        throw new HuhError(EXIT_ERROR, `lines[${i}].seed must be a non-negative integer.`);
      }
      seed = item.seed;
    }
    lines.push({ who: item.who, say: item.say, shows, pause, seed });
  }

  return {
    script: {
      viewer: raw.viewer,
      takeaway: raw.takeaway,
      lang,
      engine,
      subtitles,
      speakers,
      stringReadings,
      tupleReadings,
      lines,
    },
    hash,
  };
}

function loadFreshTimeline(dir: string): Timeline {
  const scriptPath = join(dir, "script.ts");
  if (!existsSync(scriptPath)) {
    throw new HuhError(EXIT_ERROR, `No script.ts found in "${dir}".`);
  }
  const scriptHash = sha256File(scriptPath);
  const timelinePath = join(dir, "out", "timeline.json");
  if (!existsSync(timelinePath)) {
    throw new HuhError(
      EXIT_ERROR,
      `out/timeline.json not found in "${dir}". Run "node scripts/huh.ts voice ${dir}" first.`,
    );
  }
  let timeline: Timeline;
  try {
    timeline = JSON.parse(readFileSync(timelinePath, "utf8")) as Timeline;
  } catch (err) {
    throw new HuhError(
      EXIT_ERROR,
      `Failed to parse out/timeline.json: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (timeline.script !== scriptHash) {
    throw new HuhError(
      EXIT_ERROR,
      `script.ts has changed since out/timeline.json was generated. Run "node scripts/huh.ts voice ${dir}" first.`,
    );
  }
  return timeline;
}

interface NeededDownload {
  name: string;
  source: string;
  size: string;
  terms: string;
}

function findMissingDownloads(
  engineKind: "voicevox" | "ming" | "silent" | "command",
  lang: Lang,
  needsVoiceSynth: boolean,
): { assets: DownloadAsset[]; extraNotices: NeededDownload[] } {
  const assets: DownloadAsset[] = [];
  const extraNotices: NeededDownload[] = [];

  if (needsVoiceSynth && engineKind === "voicevox") {
    for (const a of VOICEVOX_ASSETS) {
      if (!existsSync(join(CACHE_DIR, a.checkPath))) {
        assets.push(a);
      }
    }
    if (!existsSync(join(CACHE_DIR, "voicevox.ok")) && assets.length === 0) {
      extraNotices.push({
        name: "VOICEVOX Python environment (uv)",
        source: "PyPI / local wheel",
        size: "~10 MB",
        terms: "VOICEVOX Terms: https://voicevox.hiroshiba.jp/term/",
      });
    }
  }

  if (needsVoiceSynth && engineKind === "ming" && !existsSync(join(CACHE_DIR, "ming.ok"))) {
    extraNotices.push({
      name: "inclusionAI/Ming-3.0-tts-0.5B (rev ffd36ab5) + mlx-audio==0.6.13, soundfile==0.14.0, onnx==1.24.0",
      source: "https://huggingface.co/inclusionAI/Ming-3.0-tts-0.5B & PyPI",
      size: "~3.0 GB + Python packages",
      terms: "MIT License",
    });
  }

  if (lang === "ja" && engineKind !== "silent") {
    if (!existsSync(join(CACHE_DIR, SETOFONT_ASSET.checkPath))) {
      assets.push(SETOFONT_ASSET);
    }
  }

  return { assets, extraNotices };
}

async function ensureDownloads(
  engineKind: "voicevox" | "ming" | "silent" | "command",
  lang: Lang,
  needsVoiceSynth: boolean,
  command: "readings" | "voice",
  dirArg: string,
  allowDownload: boolean,
): Promise<void> {
  const missing = findMissingDownloads(engineKind, lang, needsVoiceSynth);
  if (missing.assets.length === 0 && missing.extraNotices.length === 0) return;
  if (!allowDownload) {
    const items: NeededDownload[] = [
      ...missing.assets.map((a) => ({
        name: a.name,
        source: a.url,
        size: a.size,
        terms: a.terms,
      })),
      ...missing.extraNotices,
    ];
    logErr(
      `Download required before running ${command}. Re-run with --download after user approval.`,
    );
    throw new HuhError(EXIT_DOWNLOAD_NEEDED, "Download permission required.", {
      ok: false,
      downloadRequired: true,
      items,
      command: `node scripts/huh.ts ${command} ${dirArg} --download`,
    });
  }
  await downloadAndPrepareAssets(missing.assets);
}

async function downloadAndPrepareAssets(assets: DownloadAsset[]): Promise<void> {
  mkdirSync(CACHE_DIR, { recursive: true });
  for (const asset of assets) {
    const dest = join(CACHE_DIR, asset.name);
    if (!existsSync(dest) || sha256File(dest) !== asset.sha256) {
      logErr(`Downloading ${asset.name} (${asset.size}) from ${asset.url}...`);
      const resp = await fetch(asset.url);
      if (!resp.ok) {
        throw new HuhError(
          EXIT_ERROR,
          `Failed to download ${asset.url}: HTTP ${resp.status} ${resp.statusText}`,
        );
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      const actual = sha256Buffer(buf);
      if (actual !== asset.sha256) {
        throw new HuhError(
          EXIT_ERROR,
          `SHA-256 mismatch for ${asset.name}. Expected ${asset.sha256}, got ${actual}. File was not saved.`,
        );
      }
      writeFileSync(dest, buf);
    }

    if (asset.extract) {
      logErr(`Extracting ${asset.name}...`);
      const res = spawnSync("tar", ["-xf", dest, "-C", CACHE_DIR], { encoding: "utf8" });
      if (res.status !== 0) {
        throw new HuhError(EXIT_ERROR, `Failed to extract ${asset.name}: ${res.stderr}`);
      }
      if (asset.name.startsWith("voicevox_onnxruntime-")) {
        const termsPath = join(CACHE_DIR, "voicevox_onnxruntime-osx-arm64-1.17.3", "TERMS.txt");
        if (existsSync(termsPath)) {
          logErr(`onnxruntime terms extracted to: ${termsPath}`);
        }
      }
      if (asset.name === SETOFONT_ASSET.name) {
        buildPatchedSetoFont();
      }
    }
  }
}

function findFileRecursive(dir: string, filename: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFileRecursive(full, filename);
      if (found) return found;
    } else if (entry.name.toLowerCase() === filename.toLowerCase()) {
      return full;
    }
  }
  return undefined;
}

function buildPatchedSetoFont(): void {
  if (!commandExists("uvx")) {
    throw new HuhError(
      EXIT_MISSING_SOFTWARE,
      `uvx is required to patch SetoFont (remove heart-shaped ！ and ？). Install uv and re-run with --download.`,
    );
  }
  const srcFont = findFileRecursive(CACHE_DIR, "setofont.ttf");
  if (!srcFont) {
    throw new HuhError(
      EXIT_ERROR,
      `setofont.ttf not found after extracting ${SETOFONT_ASSET.name}.`,
    );
  }
  const outFont = join(CACHE_DIR, PATCHED_FONT_NAME);
  logErr(`Creating patched SetoFont without U+FF01 and U+FF1F at ${outFont}...`);
  const pyCode = [
    "import sys",
    "from fontTools.ttLib import TTFont",
    "font = TTFont(sys.argv[1])",
    "for table in font['cmap'].tables:",
    "    table.cmap.pop(0xFF01, None)",
    "    table.cmap.pop(0xFF1F, None)",
    "font.save(sys.argv[2])",
  ].join("\n");
  const res = spawnSync("uvx", ["--from", "fonttools", "python", "-c", pyCode, srcFont, outFont], {
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new HuhError(EXIT_ERROR, `Failed to patch SetoFont: ${res.stderr}`);
  }
}

interface WavData {
  sampleRate: number;
  pcm: Buffer;
}

function readWav(filePath: string): WavData {
  const buf = readFileSync(filePath);
  if (
    buf.length < 44 ||
    buf.toString("ascii", 0, 4) !== "RIFF" ||
    buf.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new HuhError(EXIT_ERROR, `Invalid WAV file: "${filePath}".`);
  }
  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let pcm: Buffer | null = null;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (chunkId === "fmt ") {
      audioFormat = buf.readUInt16LE(dataStart);
      numChannels = buf.readUInt16LE(dataStart + 2);
      sampleRate = buf.readUInt32LE(dataStart + 4);
      bitsPerSample = buf.readUInt16LE(dataStart + 14);
    } else if (chunkId === "data") {
      pcm = buf.subarray(dataStart, Math.min(dataStart + chunkSize, buf.length));
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (!pcm || audioFormat !== 1 || numChannels !== 1 || bitsPerSample !== 16 || sampleRate <= 0) {
    throw new HuhError(
      EXIT_ERROR,
      `WAV "${filePath}" must be 16-bit PCM mono (got format=${audioFormat}, ch=${numChannels}, bits=${bitsPerSample}, rate=${sampleRate}).`,
    );
  }
  return { sampleRate, pcm };
}

function writeWav(filePath: string, sampleRate: number, pcmChunks: Buffer[]): void {
  const dataLength = pcmChunks.reduce((sum, b) => sum + b.length, 0);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataLength, 40);
  writeFileSync(filePath, Buffer.concat([header, ...pcmChunks]));
}

function silenceBuffer(seconds: number, sampleRate: number): Buffer {
  const samples = Math.max(0, Math.round(seconds * sampleRate));
  return Buffer.alloc(samples * 2);
}

function runAsync(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; stdin?: string } = {},
): Promise<{ status: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolvePromise({ status: code ?? 1, stdout, stderr });
    });
    if (opts.stdin !== undefined) {
      child.stdin.write(opts.stdin);
    }
    child.stdin.end();
  });
}

function applyStringReadings(text: string, stringReadings: Array<[string, string]>): string {
  let out = text;
  for (const [written, replacement] of stringReadings) {
    out = out.split(written).join(replacement);
  }
  return out;
}

async function cmdNew(dirArg: string): Promise<void> {
  checkBasePrereqs();
  if (!commandExists("uv")) {
    logErr(
      "Warning: uv is not installed. Built-in voices (VOICEVOX and Ming) require uv. Silent mode still works.",
    );
  }
  const dir = resolve(dirArg);
  if (existsSync(dir)) {
    const stat = statSync(dir);
    if (!stat.isDirectory()) {
      throw new HuhError(EXIT_ERROR, `Target "${dir}" already exists and is not a directory.`);
    }
    const entries = readdirSync(dir);
    if (entries.length > 0) {
      throw new HuhError(
        EXIT_ERROR,
        `Target directory "${dir}" is not empty. Choose an empty or new directory.`,
      );
    }
  } else {
    mkdirSync(dir, { recursive: true });
  }

  cpSync(TEMPLATE_DIR, dir, { recursive: true });
  const files = readdirSync(dir).sort();
  logErr(`Copied template files into ${dir}. Running npm install...`);

  const res = await runAsync("npm", ["install"], { cwd: dir });
  if (res.status !== 0) {
    if (res.stderr) logErr(res.stderr.trim());
    throw new HuhError(
      EXIT_MISSING_SOFTWARE,
      `npm install failed in "${dir}". Template files remain in place. Run "cd ${dir} && npm install" manually.`,
    );
  }

  emitJson({ ok: true, dir, files });
}

async function cmdReadings(dirArg: string, allowDownload: boolean): Promise<void> {
  const dir = resolve(dirArg);
  const { script } = await loadAndValidateScript(dir);
  if (script.engine.kind !== "voicevox") {
    throw new HuhError(
      EXIT_ERROR,
      `"readings" is only available for VOICEVOX. This script uses "${script.engine.kind}".`,
    );
  }
  checkAppleSilicon("VOICEVOX");

  await ensureDownloads("voicevox", script.lang, true, "readings", dirArg, allowDownload);

  const request = {
    lang: script.lang,
    readings: script.tupleReadings,
    lines: script.lines.map((line) => ({
      voice: script.speakers[line.who]!.voice,
      text: applyStringReadings(line.say, script.stringReadings),
      seed: line.seed,
      out: "",
    })),
  };

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HUH_CACHE: CACHE_DIR,
    ...(!allowDownload && { UV_OFFLINE: "1", HF_HUB_OFFLINE: "1" }),
  };

  const wheel = join(CACHE_DIR, VOICEVOX_WHEEL_NAME);
  const res = await runAsync(
    "uv",
    ["run", "--with", wheel, join(SCRIPT_DIR, "voicevox.py"), "--readings"],
    { cwd: dir, env, stdin: JSON.stringify(request) },
  );
  if (res.status !== 0) {
    if (res.stderr) logErr(res.stderr.trim());
    throw new HuhError(EXIT_ERROR, `voicevox.py --readings failed (exit ${res.status}).`);
  }

  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(join(CACHE_DIR, "voicevox.ok"), "ok\n");

  const parsed: unknown = JSON.parse(res.stdout);
  emitJson({ ok: true, readings: parsed });
}

function estimateSilentDuration(say: string): number {
  const fullWidth = [...say].filter((c) => c > "\u00ff").length;
  const englishWords = (say.match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)*/g) ?? []).length;
  return Math.max(1.8, 0.8 + fullWidth / 8 + englishWords / 3);
}

async function cmdVoice(dirArg: string, allowDownload: boolean): Promise<void> {
  const dir = resolve(dirArg);
  const { script, hash } = await loadAndValidateScript(dir);
  const outDir = join(dir, "out");
  mkdirSync(outDir, { recursive: true });

  const timelineSpeakers: Record<string, { color: string; credit?: string }> = {};
  for (const [name, sp] of Object.entries(script.speakers)) {
    timelineSpeakers[name] = { color: sp.color, ...(sp.credit ? { credit: sp.credit } : {}) };
  }

  // Silent mode
  if (script.engine.kind === "silent") {
    if (script.lang === "ja" && !patchedFontPath()) {
      logErr(
        `Warning: SetoFont is not downloaded yet (${join(CACHE_DIR, PATCHED_FONT_NAME)}). Japanese kanji may render with Chinese glyphs until downloaded.`,
      );
    }
    const voiceWav = join(outDir, "voice.wav");
    if (existsSync(voiceWav)) unlinkSync(voiceWav);

    let cursor = 0.2;
    const timelineLines: TimelineLine[] = [];
    for (let i = 0; i < script.lines.length; i++) {
      const line = script.lines[i]!;
      if (i > 0) cursor += 0.3;
      cursor += line.pause;
      const start = Number(cursor.toFixed(4));
      const dur = estimateSilentDuration(line.say);
      cursor += dur;
      const end = Number(cursor.toFixed(4));
      timelineLines.push({ who: line.who, say: line.say, shows: line.shows, start, end });
    }
    const duration = Number((cursor + 1.5).toFixed(4));
    const timeline: Timeline = {
      script: hash,
      duration,
      subtitles: script.subtitles,
      speakers: timelineSpeakers,
      lines: timelineLines,
    };
    const timelinePath = join(outDir, "timeline.json");
    writeFileSync(timelinePath, `${JSON.stringify(timeline, null, 2)}\n`);
    emitJson({
      ok: true,
      engine: "silent",
      duration,
      lines: timelineLines.length,
      synthesized: 0,
      cached: 0,
      timeline: timelinePath,
    });
    return;
  }

  // Voiced engines (voicevox, ming, command)
  const linesDir = join(outDir, "lines");
  mkdirSync(linesDir, { recursive: true });

  const engineVersion =
    script.engine.kind === "voicevox"
      ? VOICEVOX_ENGINE_VERSION
      : script.engine.kind === "ming"
        ? MING_ENGINE_VERSION
        : `command:${script.engine.command}`;

  const sortedTupleReadings = Object.keys(script.tupleReadings)
    .sort()
    .map((k) => [k, script.tupleReadings[k]]);

  const linePlans = script.lines.map((line) => {
    const sp = script.speakers[line.who]!;
    const text = applyStringReadings(line.say, script.stringReadings);
    let voiceKey: unknown = sp.voice;
    if (isRecord(sp.voice)) {
      if (!existsSync(sp.voice.sample)) {
        throw new HuhError(EXIT_ERROR, `Voice sample file not found: "${sp.voice.sample}".`);
      }
      voiceKey = { sampleHash: sha256File(sp.voice.sample), text: sp.voice.text };
    }
    const cacheHash = sha256Buffer(
      JSON.stringify({
        engineVersion,
        lang: script.lang,
        voice: voiceKey,
        text,
        tupleReadings: sortedTupleReadings,
        seed: line.seed,
      }),
    );
    return {
      line,
      voice: sp.voice,
      text,
      cacheHash,
      wavPath: join(linesDir, `${cacheHash}.wav`),
    };
  });

  // Deduplicate uncached lines
  const uncachedByHash = new Map<string, (typeof linePlans)[number]>();
  for (const plan of linePlans) {
    if (!existsSync(plan.wavPath) && !uncachedByHash.has(plan.cacheHash)) {
      uncachedByHash.set(plan.cacheHash, plan);
    }
  }
  const toSynthesize = [...uncachedByHash.values()];

  const needsSynth = toSynthesize.length > 0;
  const needsFont = script.lang === "ja" && !patchedFontPath();

  if (needsSynth && (script.engine.kind === "voicevox" || script.engine.kind === "ming")) {
    checkAppleSilicon(script.engine.kind === "voicevox" ? "VOICEVOX" : "Ming");
  }

  if (needsSynth || needsFont) {
    await ensureDownloads(
      script.engine.kind,
      script.lang,
      needsSynth,
      "voice",
      dirArg,
      allowDownload,
    );
  }

  if (toSynthesize.length > 0) {
    logErr(`Synthesizing ${toSynthesize.length} line(s) with ${script.engine.kind}...`);
    const request = {
      lang: script.lang,
      readings: script.tupleReadings,
      lines: toSynthesize.map((p) => ({
        voice: p.voice,
        text: p.text,
        seed: p.line.seed,
        out: p.wavPath,
      })),
    };
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HUH_CACHE: CACHE_DIR,
      ...(!allowDownload && { UV_OFFLINE: "1", HF_HUB_OFFLINE: "1" }),
    };

    let res: { status: number; stdout: string; stderr: string };
    if (script.engine.kind === "voicevox") {
      const wheel = join(CACHE_DIR, VOICEVOX_WHEEL_NAME);
      res = await runAsync("uv", ["run", "--with", wheel, join(SCRIPT_DIR, "voicevox.py")], {
        cwd: dir,
        env,
        stdin: JSON.stringify(request),
      });
    } else if (script.engine.kind === "ming") {
      res = await runAsync("uv", ["run", join(SCRIPT_DIR, "ming.py")], {
        cwd: dir,
        env,
        stdin: JSON.stringify(request),
      });
    } else {
      res = await runAsync("sh", ["-c", script.engine.command], {
        cwd: dir,
        env,
        stdin: JSON.stringify(request),
      });
    }

    if (res.status !== 0) {
      if (res.stderr) logErr(res.stderr.trim());
      throw new HuhError(
        EXIT_ERROR,
        `Voice engine "${script.engine.kind}" failed (exit ${res.status}).`,
      );
    }

    for (const p of toSynthesize) {
      if (!existsSync(p.wavPath)) {
        throw new HuhError(
          EXIT_ERROR,
          `Voice engine did not produce expected WAV file: "${p.wavPath}".`,
        );
      }
    }

    if (script.engine.kind === "voicevox" || script.engine.kind === "ming") {
      mkdirSync(CACHE_DIR, { recursive: true });
      writeFileSync(join(CACHE_DIR, `${script.engine.kind}.ok`), "ok\n");
    }
  }

  const wavs = linePlans.map((p) => readWav(p.wavPath));
  const sampleRate = wavs[0]!.sampleRate;
  for (let i = 1; i < wavs.length; i++) {
    if (wavs[i]!.sampleRate !== sampleRate) {
      throw new HuhError(
        EXIT_ERROR,
        `Sample rate mismatch: lines[0] is ${sampleRate} Hz, lines[${i}] is ${wavs[i]!.sampleRate} Hz. All lines must use the same sample rate.`,
      );
    }
  }

  const isVoicevox = script.engine.kind === "voicevox";
  const initialGap = isVoicevox ? 0 : 0.6;
  const sameGap = isVoicevox ? 0 : 0.3;
  const changeGap = isVoicevox ? 0 : 0.45;
  const finalGap = 1.5;

  const chunks: Buffer[] = [];
  let cursorSamples = 0;
  const pushSilence = (sec: number): void => {
    if (sec <= 0) return;
    const buf = silenceBuffer(sec, sampleRate);
    chunks.push(buf);
    cursorSamples += buf.length / 2;
  };

  pushSilence(initialGap);
  const timelineLines: TimelineLine[] = [];

  for (let i = 0; i < linePlans.length; i++) {
    const plan = linePlans[i]!;
    const wav = wavs[i]!;
    if (i > 0) {
      const prevWho = linePlans[i - 1]!.line.who;
      pushSilence(prevWho === plan.line.who ? sameGap : changeGap);
    }
    pushSilence(plan.line.pause);

    const clipStartSec = cursorSamples / sampleRate;
    chunks.push(wav.pcm);
    const clipSamples = wav.pcm.length / 2;
    cursorSamples += clipSamples;
    const clipDurSec = clipSamples / sampleRate;
    const clipEndSec = cursorSamples / sampleRate;

    const trim = isVoicevox && clipDurSec > 0.25 ? 0.1 : 0;
    timelineLines.push({
      who: plan.line.who,
      say: plan.line.say,
      shows: plan.line.shows,
      start: Number((clipStartSec + trim).toFixed(4)),
      end: Number((clipEndSec - trim).toFixed(4)),
    });
  }

  pushSilence(finalGap);

  const voiceWav = join(outDir, "voice.wav");
  writeWav(voiceWav, sampleRate, chunks);
  const duration = Number((cursorSamples / sampleRate).toFixed(4));

  const timeline: Timeline = {
    script: hash,
    duration,
    subtitles: script.subtitles,
    speakers: timelineSpeakers,
    lines: timelineLines,
  };
  const timelinePath = join(outDir, "timeline.json");
  writeFileSync(timelinePath, `${JSON.stringify(timeline, null, 2)}\n`);

  emitJson({
    ok: true,
    engine: script.engine.kind,
    duration,
    lines: timelineLines.length,
    synthesized: toSynthesize.length,
    cached: linePlans.length - toSynthesize.length,
    voice: voiceWav,
    timeline: timelinePath,
  });
}

const HUH_CHECK_HELPER = `
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[1];
const timeline = JSON.parse(process.argv[2]);

const videoMod = await import(pathToFileURL(join(dir, "video.ts")).href);
const video = videoMod.default;
if (!video || typeof video.duration !== "number" || typeof video.frame !== "function") {
  throw new Error("video.ts must default-export a Video with duration and frame(t).");
}

let used = null;
const filmPath = join(dir, "film.ts");
if (existsSync(filmPath)) {
  const filmMod = await import(pathToFileURL(filmPath).href);
  if (filmMod.used instanceof Set) used = filmMod.used;
}

const WIDTHS = [[/[ijl.,:;'!|]/, 0.29], [/[ ()\\-1rI?]/, 0.43], [/[mw0-9]/, 0.64], [/[A-Z@%&#$]/, 0.7], [/[\\x20-\\x7e]/, 0.55]];
const widthOf = (e) => Math.max(...e.text.split('\\n').map((row) => [...row].reduce((sum, c) =>
  sum + (c > '\\u00ff' ? 1 : e.fontFamily === 8 ? 0.55 : WIDTHS.find(([letters]) => letters.test(c))?.[1] ?? 0.55), 0))) * e.fontSize;
const visible = (e) => (e.opacity ?? 100) >= 20;
const boxOf = (e) => {
  const width = widthOf(e);
  const x = e.x + (e.textAlign === 'center' ? (e.width - width) / 2 : e.textAlign === 'right' ? e.width - width : 0);
  const height = e.text.split('\\n').length * e.fontSize * 1.25;
  return { x, y: e.y + height * 0.15, width, height: height * 0.7 };
};
const problems = (elements) => {
  const boxes = elements.filter((e) => e.type === 'rectangle' && visible(e));
  return elements.filter((e) => e.type === 'text' && typeof e.text === 'string' && e.text.trim() && visible(e)).flatMap((e) => {
    const words = \`"\${e.text.trim()}"\`;
    const b = boxOf(e);
    if (e.id === 'subtitle') return b.width > e.width ? [\`subtitle \${words} is wider than its row.\`] : [];
    const holds = (r) => b.x + b.width / 2 > r.x && b.x + b.width / 2 < r.x + r.width && b.y + b.height / 2 > r.y && b.y + b.height / 2 < r.y + r.height;
    const home = boxes.filter(holds).toSorted((p, q) => p.width * p.height - q.width * q.height)[0];
    if (home && (b.x < home.x + 4 || b.x + b.width > home.x + home.width - 4)) return [\`\${words} is wider than its box.\`];
    const hit = boxes.find((r) => !holds(r) && Math.min(b.x + b.width, r.x + r.width) - Math.max(b.x, r.x) > 6 && Math.min(b.y + b.height, r.y + r.height) - Math.max(b.y, r.y) > 6);
    return hit ? [\`\${words} runs into \${hit.id || 'a box'}.\`] : [];
  });
};

const step = 0.1;
const frameCount = Math.max(1, Math.floor(video.duration / step) + 1);
const frameProblems = [];
const frameTexts = [];

for (let i = 0; i < frameCount; i++) {
  const t = Math.min(video.duration, Number((i * step).toFixed(4)));
  const f = video.frame(t);
  const elements = f?.elements ?? [];
  frameProblems.push(new Set(problems(elements)));
  const texts = new Set();
  for (const e of elements) {
    if (
      e.type === 'text' &&
      typeof e.text === 'string' &&
      e.text.trim() &&
      visible(e) &&
      e.id !== 'subtitle' &&
      e.id !== 'credit' &&
      !(typeof e.id === 'string' && e.id.startsWith('packet'))
    ) {
      texts.add(e.text.trim());
    }
  }
  frameTexts.push(texts);
}

const issues = [];

// 1. Text width / box overflow lasting >= 0.45s
const allProblemMsgs = new Set(frameProblems.flatMap((s) => [...s]));
for (const msg of allProblemMsgs) {
  let runStart = -1;
  for (let i = 0; i <= frameCount; i++) {
    const present = i < frameCount && frameProblems[i].has(msg);
    if (present && runStart < 0) {
      runStart = i;
    } else if (!present && runStart >= 0) {
      const dur = (i - runStart) * step;
      if (dur >= 0.45 - 1e-9) {
        issues.push({ kind: "text-fit", time: Number((runStart * step).toFixed(2)), message: msg });
      }
      runStart = -1;
    }
  }
}

// 2. Text visible for < 1s (excluding growing prefixes)
const allTexts = new Set(frameTexts.flatMap((s) => [...s]));
for (const txt of allTexts) {
  let runStart = -1;
  for (let i = 0; i <= frameCount; i++) {
    const present = i < frameCount && frameTexts[i].has(txt);
    if (present && runStart < 0) {
      runStart = i;
    } else if (!present && runStart >= 0) {
      const dur = (i - runStart) * step;
      if (dur < 1.0 - 1e-9) {
        const nextSet = i < frameCount ? frameTexts[i] : null;
        const growing = nextSet ? [...nextSet].some((n) => n.length > txt.length && n.startsWith(txt)) : false;
        if (!growing) {
          issues.push({
            kind: "short-text",
            time: Number((runStart * step).toFixed(2)),
            message: \`Text "\${txt}" is visible for only \${dur.toFixed(1)}s (< 1s).\`,
          });
        }
      }
      runStart = -1;
    }
  }
}

// 3. Unused shows names
if (used) {
  for (const line of timeline.lines) {
    for (const name of line.shows) {
      if (!used.has(name)) {
        issues.push({
          kind: "unused-show",
          time: Number(line.start.toFixed(2)),
          message: \`shows name "\${name}" in script.ts is never used by at() in video.ts.\`,
        });
      }
    }
  }
}

process.stdout.write(JSON.stringify({ issues }) + "\\n");
`;

async function cmdCheck(dirArg: string): Promise<void> {
  const dir = resolve(dirArg);
  const timeline = loadFreshTimeline(dir);
  const cli = excaliclipCliPath(dir);
  const videoPath = join(dir, "video.ts");
  if (!existsSync(videoPath)) {
    throw new HuhError(EXIT_ERROR, `No video.ts found in "${dir}".`);
  }

  const env = { ...process.env, HUH_CHECK: "1" };

  // 1. Run excaliclip check
  const exRes = await runAsync(process.execPath, [cli, "check", videoPath], { cwd: dir, env });
  const lastLine = exRes.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .at(-1);

  let exIssues: CheckIssue[] = [];
  if (lastLine) {
    try {
      const parsed: unknown = JSON.parse(lastLine);
      if (isRecord(parsed) && typeof parsed.ok === "boolean" && Array.isArray(parsed.issues)) {
        exIssues = parsed.issues as CheckIssue[];
      } else {
        throw new Error("not check json");
      }
    } catch {
      if (exRes.stderr) logErr(exRes.stderr.trim());
      throw new HuhError(
        EXIT_ERROR,
        `excaliclip check failed to run: ${exRes.stderr || exRes.stdout || "unknown error"}`,
      );
    }
  } else {
    if (exRes.stderr) logErr(exRes.stderr.trim());
    throw new HuhError(
      EXIT_ERROR,
      `excaliclip check failed to run: ${exRes.stderr || "no output"}`,
    );
  }

  // 2. Run huh's own check pass
  const huhRes = await runAsync(
    process.execPath,
    ["--input-type=module", "-e", HUH_CHECK_HELPER, dir, JSON.stringify(timeline)],
    { cwd: dir, env },
  );
  if (huhRes.status !== 0) {
    if (huhRes.stderr) logErr(huhRes.stderr.trim());
    throw new HuhError(EXIT_ERROR, `Failed to inspect video.ts: ${huhRes.stderr.trim()}`);
  }
  const huhParsed = JSON.parse(huhRes.stdout.trim()) as { issues: CheckIssue[] };

  const issues = [...exIssues, ...huhParsed.issues];
  emitJson({ ok: issues.length === 0, issues });
  if (issues.length > 0) {
    process.exitCode = EXIT_CHECK_FAILED;
  }
}

async function cmdSheet(dirArg: string): Promise<void> {
  checkBasePrereqs();
  const dir = resolve(dirArg);
  const { script } = await loadAndValidateScript(dir);
  loadFreshTimeline(dir);
  const cli = excaliclipCliPath(dir);
  const videoPath = join(dir, "video.ts");
  if (!existsSync(videoPath)) {
    throw new HuhError(EXIT_ERROR, `No video.ts found in "${dir}".`);
  }
  const outDir = join(dir, "out");
  mkdirSync(outDir, { recursive: true });

  const font = script.lang === "ja" ? patchedFontPath() : undefined;
  const createdSheets: string[] = [];

  for (const [ratio, label] of [
    ["0.4", "40"],
    ["0.8", "80"],
  ] as const) {
    // Clean old sheets for this label
    for (const f of readdirSync(outDir)) {
      if (f.startsWith(`sheet-${label}-`) && f.endsWith(".png")) {
        unlinkSync(join(outDir, f));
      }
    }

    const tmpMp4 = join(outDir, `.sheet-${label}.mp4`);
    const args = [cli, videoPath, "-o", tmpMp4, "--fps", "1", ...(font ? ["--font", font] : [])];
    logErr(`Rendering sheet frames at ${label}%...`);
    const renderRes = await runAsync(process.execPath, args, {
      cwd: dir,
      env: { ...process.env, SHEET: ratio },
    });
    if (renderRes.status !== 0) {
      if (renderRes.stderr) logErr(renderRes.stderr.trim());
      throw new HuhError(
        EXIT_ERROR,
        `Failed to render sheet (${label}%): ${renderRes.stderr.trim()}`,
      );
    }

    const pattern = join(outDir, `sheet-${label}-%d.png`);
    const ffRes = await runAsync("ffmpeg", [
      "-y",
      "-i",
      tmpMp4,
      "-vf",
      "tile=3x4",
      "-frames:v",
      "100",
      pattern,
    ]);
    rmSync(tmpMp4, { force: true });
    if (ffRes.status !== 0) {
      if (ffRes.stderr) logErr(ffRes.stderr.trim());
      throw new HuhError(
        EXIT_ERROR,
        `ffmpeg tile failed for sheet-${label}: ${ffRes.stderr.trim()}`,
      );
    }

    const sheets = readdirSync(outDir)
      .filter((f) => f.startsWith(`sheet-${label}-`) && f.endsWith(".png"))
      .sort()
      .map((f) => join(outDir, f));
    createdSheets.push(...sheets);
  }

  emitJson({ ok: true, sheets: createdSheets });
}

function probeDuration(filePath: string, streamSelector: "v:0" | "a:0"): number {
  const res = spawnSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      streamSelector,
      "-show_entries",
      "stream=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ],
    { encoding: "utf8" },
  );
  if (res.status !== 0) {
    throw new HuhError(EXIT_ERROR, `ffprobe failed on "${filePath}": ${res.stderr.trim()}`);
  }
  const val = Number(res.stdout.trim());
  if (!Number.isFinite(val)) {
    throw new HuhError(EXIT_ERROR, `Could not read ${streamSelector} duration from "${filePath}".`);
  }
  return val;
}

async function cmdRender(dirArg: string): Promise<void> {
  checkBasePrereqs();
  const dir = resolve(dirArg);
  const { script } = await loadAndValidateScript(dir);
  const timeline = loadFreshTimeline(dir);
  const cli = excaliclipCliPath(dir);
  const videoPath = join(dir, "video.ts");
  if (!existsSync(videoPath)) {
    throw new HuhError(EXIT_ERROR, `No video.ts found in "${dir}".`);
  }
  const outDir = join(dir, "out");
  mkdirSync(outDir, { recursive: true });

  const font = script.lang === "ja" ? patchedFontPath() : undefined;
  const parts = Math.max(
    1,
    Math.min(Math.floor(cpus().length / 2), Math.floor(timeline.duration / 10)),
  );
  const partFiles: string[] = [];

  logErr(`Rendering ${timeline.duration.toFixed(2)}s video in ${parts} part(s)...`);
  try {
    await Promise.all(
      Array.from({ length: parts }, async (_, idx) => {
        const partNum = idx + 1;
        const partFile = join(outDir, `.part-${partNum}.mp4`);
        partFiles[idx] = partFile;
        const args = [
          cli,
          videoPath,
          "-o",
          partFile,
          "--fps",
          String(FPS),
          ...(font ? ["--font", font] : []),
        ];
        const res = await runAsync(process.execPath, args, {
          cwd: dir,
          env: { ...process.env, PART: `${partNum}/${parts}` },
        });
        if (res.status !== 0) {
          if (res.stderr) logErr(res.stderr.trim());
          throw new HuhError(
            EXIT_ERROR,
            `excaliclip render failed on part ${partNum}/${parts}: ${res.stderr.trim()}`,
          );
        }
      }),
    );

    const outMp4 = join(outDir, "video.mp4");
    const voiceWav = join(outDir, "voice.wav");
    const hasAudio = existsSync(voiceWav);
    const concatList = join(outDir, ".concat.txt");

    const ffArgs: string[] = ["-y"];
    if (parts === 1) {
      ffArgs.push("-i", partFiles[0]!);
    } else {
      writeFileSync(
        concatList,
        partFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n") + "\n",
      );
      ffArgs.push("-f", "concat", "-safe", "0", "-i", concatList);
    }

    if (hasAudio) {
      ffArgs.push("-i", voiceWav);
    }

    ffArgs.push(
      "-c:v",
      "libx264",
      "-crf",
      "23",
      "-tune",
      "animation",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
    );

    if (hasAudio) {
      ffArgs.push("-c:a", "aac", "-b:a", "128k", "-map", "0:v:0", "-map", "1:a:0");
    }

    ffArgs.push(outMp4);

    logErr("Encoding final MP4 with ffmpeg...");
    const ffRes = await runAsync("ffmpeg", ffArgs, { cwd: dir });
    rmSync(concatList, { force: true });
    if (ffRes.status !== 0) {
      if (ffRes.stderr) logErr(ffRes.stderr.trim());
      throw new HuhError(EXIT_ERROR, `ffmpeg failed: ${ffRes.stderr.trim()}`);
    }

    const videoDuration = probeDuration(outMp4, "v:0");
    if (hasAudio) {
      const audioDuration = probeDuration(outMp4, "a:0");
      const diff = Math.abs(videoDuration - audioDuration);
      if (diff > 1 / FPS + 0.001) {
        emitJson({
          ok: false,
          path: outMp4,
          videoDuration,
          audioDuration,
          issues: [
            {
              kind: "duration-mismatch",
              time: 0,
              message: `Video duration (${videoDuration.toFixed(3)}s) and audio duration (${audioDuration.toFixed(3)}s) differ by ${diff.toFixed(3)}s (> 1 frame).`,
            },
          ],
        });
        process.exitCode = EXIT_CHECK_FAILED;
        return;
      }
    }

    emitJson({ ok: true, path: outMp4, duration: Number(videoDuration.toFixed(2)) });
  } finally {
    for (const f of partFiles) {
      if (f) rmSync(f, { force: true });
    }
  }
}

function printHelp(): void {
  process.stdout.write(`Usage: node scripts/huh.ts <command> <dir> [--download]

Commands:
  new <dir>         Copy template project into <dir> and run npm install
  readings <dir>    Show how VOICEVOX will read each line (kana, no audio)
  voice <dir>       Generate narration audio (out/voice.wav) and out/timeline.json
  check <dir>       Check video.ts for visual, text-fit, timing, and shows defects
  sheet <dir>       Render contact sheets at 40% and 80% of each line
  render <dir>      Render video in parallel and mux audio into out/video.mp4

Options:
  --download        Approve downloading voice models / SetoFont into HUH_CACHE
  -h, --help        Show this help message

Examples:
  node scripts/huh.ts new ./my-explainer
  node scripts/huh.ts readings ./my-explainer
  node scripts/huh.ts voice ./my-explainer --download
  node scripts/huh.ts check ./my-explainer
  node scripts/huh.ts sheet ./my-explainer
  node scripts/huh.ts render ./my-explainer

Exit codes:
  0  Success
  1  Check found issues (or audio/video duration mismatch)
  2  Invalid arguments, script.ts/video.ts error, stale timeline, or render/ffmpeg error
  3  Download approval required (re-run with --download)
  4  Missing required software or unsupported platform
`);
}

// --- Main ---
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  let allowDownload = false;
  const positional: string[] = [];
  for (const arg of args) {
    if (arg === "--download") {
      allowDownload = true;
    } else if (arg.startsWith("-")) {
      throw new HuhError(EXIT_ERROR, `Unknown option "${arg}". Run with --help for usage.`);
    } else {
      positional.push(arg);
    }
  }

  const [command, dirArg] = positional;
  if (!command || !dirArg || positional.length > 2) {
    throw new HuhError(EXIT_ERROR, `Expected "<command> <dir>". Run with --help for usage.`);
  }

  switch (command) {
    case "new":
      await cmdNew(dirArg);
      break;
    case "readings":
      await cmdReadings(dirArg, allowDownload);
      break;
    case "voice":
      await cmdVoice(dirArg, allowDownload);
      break;
    case "check":
      await cmdCheck(dirArg);
      break;
    case "sheet":
      await cmdSheet(dirArg);
      break;
    case "render":
      await cmdRender(dirArg);
      break;
    default:
      throw new HuhError(EXIT_ERROR, `Unknown command "${command}". Run with --help for usage.`);
  }
}

await main().catch((err: unknown) => {
  if (err instanceof HuhError) {
    if (err.payload) {
      emitJson(err.payload);
    } else {
      emitJson({ ok: false, error: err.message });
    }
    logErr(`Error: ${err.message}`);
    process.exitCode = err.code;
  } else {
    const msg = err instanceof Error ? err.message : String(err);
    emitJson({ ok: false, error: msg });
    logErr(`Error: ${msg}`);
    process.exitCode = EXIT_ERROR;
  }
});
