import type { Element, Point } from "@kitsuyaazuma/excaliclip";
import { at, film } from "./film.ts";
import { area, card, COLORS, dot, link, note, show } from "./parts.ts";

const API = area(140, 380, 380, 170);
const QUEUE = area(770, 380, 380, 170);
const WORKER = area(1400, 380, 380, 170);
const toQueue: Point[] = [
  [532, 465],
  [758, 465],
];
const toWorker: Point[] = [
  [1162, 465],
  [1388, 465],
];

const api = card(API, "API", "answers right away", COLORS.blue);
const queue = (jobs: string): Element[] => card(QUEUE, "Queue", jobs, COLORS.yellow);

export default film([
  {
    from: "ask",
    title: "The answer comes first",
    draw: (t) => [
      ...api,
      ...show(t, at("ask", "answers"), [note("202 Accepted", 235, 580)]),
      ...show(t, at("queue"), queue(t < at("queue", "put") + 1 ? "empty" : "1 job")),
      ...link(t, at("queue", "only"), toQueue),
      ...dot(t, at("queue", "put"), 1, toQueue),
    ],
  },
  {
    from: "worker",
    title: "The work comes later",
    draw: (t) => [
      ...api,
      ...queue(t < at("worker", "takes") ? "1 job" : "empty"),
      ...link(t, 0, toQueue),
      ...show(
        t,
        at("worker"),
        card(
          WORKER,
          "Worker",
          t < at("worker", "does") ? "waiting" : "doing the work",
          COLORS.green,
        ),
      ),
      ...link(t, at("worker"), toWorker),
      ...dot(t, at("worker", "takes"), 1, toWorker),
    ],
  },
]);
