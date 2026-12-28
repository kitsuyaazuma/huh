import type { Script } from "./types.ts";

export default {
  viewer: "A web developer who has never used a job queue",
  takeaway: "A fast answer means the work is in the queue, not that it is done.",
  lang: "en",
  speakers: { narrator: {} },
  lines: [
    { who: "narrator", say: "You send a request, and the API answers right away.", shows: ["ask"] },
    {
      who: "narrator",
      say: "It has not done the work yet. It only put it in a queue.",
      shows: ["queue"],
    },
    {
      who: "narrator",
      say: "A worker takes it from the queue later, and does the work.",
      shows: ["worker"],
      pause: 0.6,
    },
  ],
} satisfies Script;
