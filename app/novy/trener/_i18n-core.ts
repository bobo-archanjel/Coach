export type TrainerMessages = Record<string, string>;
export type TT = (key: string, params?: Record<string, string | number>) => string;

export function translate(messages: TrainerMessages, key: string, params?: Record<string, string | number>): string {
  const raw = messages[key] ?? key;
  return params ? raw.replace(/\{(\w+)\}/g, (_, n: string) => String(params[n] ?? "")) : raw;
}
