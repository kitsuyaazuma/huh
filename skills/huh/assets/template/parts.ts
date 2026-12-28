import { along, arrow, ellipse, lerp, rect, text, tween } from "@kitsuyaazuma/excaliclip";
import type { Element, Point, Rect } from "@kitsuyaazuma/excaliclip";

export type Color = readonly [stroke: string, fill: string];

/** One color per meaning for the whole video. Rename and recolor these for the subject. */
export const COLORS = {
  blue: ["#1971c2", "#d0ebff"],
  green: ["#2f9e44", "#d3f9d8"],
  yellow: ["#f08c00", "#fff3bf"],
  red: ["#e03131", "#ffe3e3"],
  gray: ["#868e96", "#f1f3f5"],
} satisfies Record<string, Color>;
export const INK = "#1e1e1e";
export const MUTED = "#495057";

export const area = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** Fades in from `start` while moving up a little. */
export const show = (t: number, start: number, elements: Element[]): Element[] => {
  const k = tween(t, start, 0.45);
  return k <= 0
    ? []
    : elements.map((e) => ({ ...e, opacity: e.opacity * k, y: e.y + (1 - k) * 14 }));
};

export const note = (
  value: string,
  x: number,
  y: number,
  fontSize = 30,
  strokeColor = MUTED,
): Element => text(value, x, y, { fontSize, strokeColor });

export const centered = (
  value: string,
  r: Rect,
  y: number,
  fontSize: number,
  strokeColor = INK,
): Element => text(value, r.x, y, { width: r.width, textAlign: "center", fontSize, strokeColor });

/** A box with a name and, under it, a smaller line. Pass "" for no smaller line. */
export function card(
  r: Rect,
  title: string,
  sub: string,
  [strokeColor, backgroundColor]: Color,
  size = 36,
): Element[] {
  const middle = r.y + r.height / 2;
  return [
    rect(r, { id: `card ${title}`, strokeColor, backgroundColor }),
    centered(title, r, sub ? middle - size * 1.25 - 1 : middle - size * 0.625, size),
    ...(sub ? [centered(sub, r, middle + 7, 28, MUTED)] : []),
  ];
}

/** An arrow that is drawn from `start`. */
export const link = (
  t: number,
  start: number,
  points: readonly Point[],
  style: Partial<Element> = {},
): Element[] => arrow(points, tween(t, start, 0.45), style);

/** A dot that travels along a path of any length. */
export function dot(
  t: number,
  start: number,
  seconds: number,
  path: readonly Point[],
  color = COLORS.yellow[0],
): Element[] {
  if (t < start || t > start + seconds) return [];
  const [x, y] = along(path, tween(t, start, seconds)).at(-1)!;
  return [
    ellipse(area(x - 13, y - 13, 26, 26), { id: "dot", strokeColor: INK, backgroundColor: color }),
  ];
}

/** A labelled thing that travels along a path. The path must be longer than the label. */
export function packet(
  t: number,
  start: number,
  seconds: number,
  path: readonly Point[],
  value: string,
  color: Color,
): Element[] {
  if (t < start || t > start + seconds) return [];
  const width = Math.max(
    110,
    [...value].reduce((sum, c) => sum + (c > "\u00ff" ? 30 : 17), 36),
  );
  const length = path
    .slice(1)
    .reduce((sum, [x, y], i) => sum + Math.hypot(x - path[i]![0], y - path[i]![1]), 0);
  // How far the label reaches along the path at each end, so that it stops beside the boxes.
  const reach = ([ax, ay]: Point, [bx, by]: Point) => {
    const [dx, dy] = [Math.abs(bx - ax), Math.abs(by - ay)];
    return (
      (Math.min(width / 2 / (dx || 1e-6), 28 / (dy || 1e-6)) * Math.hypot(dx, dy) + 4) / length
    );
  };
  const from = reach(path[0]!, path[1]!);
  const to = 1 - reach(path.at(-1)!, path.at(-2)!);
  if ((to - from) * length < 60)
    throw new Error(
      `packet "${value}" has no room to move: its path is ${Math.round(length)} px long. Use dot() there.`,
    );
  const [x, y] = along(path, lerp(from, to, tween(t, start, seconds))).at(-1)!;
  return card(area(x - width / 2, y - 28, width, 56), value, "", color, 28).map((e) => ({
    ...e,
    id: `packet ${e.id}`,
  }));
}
