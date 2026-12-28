import { readFileSync } from "node:fs";
import { lerp, mixColor, text, tween } from "@kitsuyaazuma/excaliclip";
import type { Element, Video } from "@kitsuyaazuma/excaliclip";

/** `from` is a name in `shows`. Its line opens the scene. `t` in `draw` is the time in the whole video. */
export interface Scene {
  from: string;
  title?: string;
  draw(t: number): Element[];
}
interface Line {
  who: string;
  say: string;
  shows: string[];
  start: number;
  end: number;
}
interface Timeline {
  duration: number;
  subtitles: boolean;
  speakers: Record<string, { color: string; credit?: string }>;
  lines: Line[];
}

const FPS = 30;
const timeline: Timeline = JSON.parse(
  readFileSync(new URL("./out/timeline.json", import.meta.url), "utf8"),
);
const { duration, subtitles, speakers, lines } = timeline;

/** The names that the video asked for. `huh check` compares them with `shows`. */
export const used = new Set<string>();

/** When a line starts, or about when it reaches a word: at("queue"), at("queue", "worker"). */
export function at(name: string, word?: string): number {
  used.add(name);
  const line = lines.find((l) => l.shows.includes(name));
  if (!line)
    throw new Error(
      `No line in script.ts shows "${name}". Known names: ${lines.flatMap((l) => l.shows).join(", ")}.`,
    );
  if (!word) return line.start;
  const index = line.say.indexOf(word);
  if (index < 0) throw new Error(`The line that shows "${name}" does not say "${word}".`);
  return line.start + (line.end - line.start) * (index / line.say.length);
}

/** Two elements with the same key are the same part of the diagram, even in another color or paler. */
const key = (e: Element): string =>
  JSON.stringify([e.type, e.text, e.points, ...[e.x, e.y, e.width, e.height].map(Math.round)]);
const isHex = (color: unknown): color is string =>
  typeof color === "string" && color.startsWith("#");
const blend = (from: unknown, to: unknown, k: number): unknown =>
  from !== to && isHex(from) && isHex(to) ? mixColor(from, to, k) : to;

function captions(t: number, lastScene: number): Element[] {
  const line = lines.findLast((l) => t >= l.start - 0.1);
  const credits = [...new Set(lines.flatMap((l) => speakers[l.who]?.credit ?? []))];
  const row = { width: 1240, textAlign: "center" };
  return [
    ...(credits.length && t > lastScene
      ? [
          text(credits.join(" / "), 340, 1024, {
            ...row,
            id: "credit",
            fontSize: 22,
            strokeColor: "#868e96",
            opacity: 100 * tween(t, lastScene, 0.4),
          }),
        ]
      : []),
    ...(line && subtitles
      ? [
          text(line.say, 340, 950, {
            ...row,
            id: "subtitle",
            fontSize: 32,
            strokeColor: speakers[line.who]?.color ?? "#1e1e1e",
          }),
        ]
      : []),
  ];
}

/** The scenes one after another. `huh` sets the variables: PART=2/6 is one part of the video,
 * SHEET=0.8 is one second per line, showing the moment 80% into it.
 * `overlay` is drawn over every scene and does not fade between them. `check` leaves it out, because
 * the parts of a character overlap on purpose. */
export function film(scenes: readonly Scene[], overlay?: (t: number) => Element[]): Video {
  const starts = scenes.map(({ from }, i) => {
    const start = at(from);
    return i ? start - 0.45 : 0;
  });
  const whole = (scene: Scene, t: number): Element[] => [
    ...(scene.title ? [text(scene.title, 80, 36, { fontSize: 48 })] : []),
    ...scene.draw(t),
  ];
  /** Where scene i begins: every part just before and just after. */
  const borders = scenes.map((scene, i) => {
    const parts = (s: Scene) => new Map(whole(s, starts[i]!).map((e) => [key(e), e]));
    return i ? { before: parts(scenes[i - 1]!), after: parts(scene) } : undefined;
  });
  const frame = (t: number) => {
    const i = starts.findLastIndex((start) => t >= start);
    // The first scene is there from the first frame, which is also the preview picture.
    const entered = i ? tween(t, starts[i]!, 0.3) : 1;
    const left = i + 1 < scenes.length ? tween(t, starts[i + 1]! - 0.25, 0.25) : 0;
    // Parts that the neighboring scene also has stay. Only the others fade.
    const picture = whole(scenes[i]!, t).flatMap((e) => {
      const old = borders[i]?.before.get(key(e));
      const opacity =
        lerp(old?.opacity ?? 0, e.opacity, entered) *
        (borders[i + 1]?.after.has(key(e)) ? 1 : 1 - left);
      if (opacity <= 0) return [];
      return [
        {
          ...e,
          opacity,
          strokeColor: blend(old?.strokeColor ?? e.strokeColor, e.strokeColor, entered),
          backgroundColor: blend(
            old?.backgroundColor ?? e.backgroundColor,
            e.backgroundColor,
            entered,
          ),
        },
      ];
    });
    return {
      camera: { x: 0, y: 0, width: 1920, height: 1080 },
      elements: [
        ...picture,
        ...(overlay && !process.env.HUH_CHECK ? overlay(t) : []),
        ...captions(t, starts.at(-1)!),
      ],
    };
  };

  const { PART, SHEET } = process.env;
  if (SHEET)
    return {
      duration: lines.length,
      frame: (t) => {
        const line = lines[Math.min(lines.length - 1, Math.floor(t + 0.01))]!;
        return frame(line.start + (line.end - line.start) * Number(SHEET));
      },
    };
  const [part = 1, parts = 1] = (PART ?? "1/1").split("/").map(Number);
  const total = Math.round(duration * FPS);
  // excaliclip refuses a video that ends on an empty picture, so no part may end between two scenes.
  const cut = (n: number): number => {
    let end = Math.floor((total * n) / parts);
    while (
      n > 0 &&
      n < parts &&
      end > 1 &&
      !frame((end - 1) / FPS).elements.some((e) => e.opacity >= 20)
    )
      end--;
    return end / FPS;
  };
  const begin = cut(part - 1);
  return { duration: cut(part) - begin, frame: (t) => frame(begin + t) };
}
