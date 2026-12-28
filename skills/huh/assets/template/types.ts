export type Script = {
  viewer: string;
  takeaway: string;
  lang: "ja" | "en";
  voice?: "voicevox" | "ming" | "silent" | { command: string };
  subtitles?: boolean;
  speakers: Record<string, { voice?: Voice; color?: string; credit?: string }>;
  readings?: Record<string, string | [kana: string, accent: number]>;
  lines: Line[];
};

export type Voice = string | number | { sample: string; text: string };

export type Line = {
  who: string;
  say: string;
  shows?: string[];
  pause?: number;
  seed?: number;
};
