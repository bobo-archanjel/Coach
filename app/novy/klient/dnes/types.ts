/** Predpripravené (preložené na serveri) údaje gamifikácie pre kartu Dnes. */
export type GamView = {
  rings: { id: string; label: string; value: number; goal: number; fraction: number; done: boolean; hint: string }[];
  weekLine: string;
  levelLine: string;
  xpLine: string;
  levelPercent: number;
  toNextLine: string;
  badgesLine: string;
  nextLine: string | null;
  freezeLine: string | null;
  rest: { available: boolean; active: boolean; workoutToday: boolean };
};

export type DiaryGlance = {
  kcal: number;
  goalKcal: number | null;
  macros: { key: "protein" | "carbs" | "fat"; value: number; goal: number | null }[];
};

export type MissionView = { id: string; text: string; value: number; goal: number; done: boolean; progressText: string };
export type ChallengeView = { id: string; name: string; value: number; target: number; done: boolean; metricText: string; footText: string };
