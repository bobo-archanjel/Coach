import { test, expect } from "@playwright/test";
import {
  validateComment,
  cleanExerciseKey,
  groupComments,
  commentCount,
  hasUnseen,
  isMissingTable,
  type WorkoutComment,
} from "../lib/workouts/comments";

const c = (over: Partial<WorkoutComment>): WorkoutComment => ({
  id: "1",
  logId: "L",
  exerciseKey: null,
  body: "x",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  seenAt: null,
  ...over,
});

test.describe("komentáre k tréningu — validácia", () => {
  test("prázdny a biely text je chyba, text sa očistí", () => {
    expect(validateComment("   \n ", null)).toEqual({ ok: false, code: "empty" });
    expect(validateComment(42, null)).toEqual({ ok: false, code: "empty" });
    expect(validateComment("  Super​ práca \r\n\r\n\r\n\r\nzajtra viac ", null)).toEqual({
      ok: true,
      body: "Super práca\n\nzajtra viac",
      exerciseKey: null,
    });
  });
  test("limity: celý tréning 1000, cvik 300 znakov (emoji = 1 znak)", () => {
    expect(validateComment("a".repeat(1000), null).ok).toBe(true);
    expect(validateComment("a".repeat(1001), null)).toEqual({ ok: false, code: "tooLong" });
    expect(validateComment("a".repeat(300), "e1").ok).toBe(true);
    expect(validateComment("a".repeat(301), "e1")).toEqual({ ok: false, code: "tooLong" });
    expect(validateComment("💪".repeat(300), "e1").ok).toBe(true);
  });
  test("kľúč cviku", () => {
    expect(cleanExerciseKey(undefined)).toBeNull();
    expect(cleanExerciseKey("")).toBeNull();
    expect(cleanExerciseKey("p0")).toBe("p0");
    expect(cleanExerciseKey("a".repeat(81))).toBeUndefined();
    expect(cleanExerciseKey("a\nb")).toBeUndefined();
    expect(cleanExerciseKey(5)).toBeUndefined();
    expect(validateComment("ok", "a".repeat(81))).toEqual({ ok: false, code: "badKey" });
  });
  test("zoskupenie, počet, nevidené, chýbajúca tabuľka", () => {
    const g = groupComments([c({}), c({ id: "2", exerciseKey: "e1", seenAt: "2026-01-02T00:00:00Z" }), c({ id: "3", logId: "M" })]);
    expect(Object.keys(g).sort()).toEqual(["L", "M"]);
    expect(commentCount(g.L)).toBe(2);
    expect(hasUnseen(g.L)).toBe(true);
    expect(hasUnseen({ whole: null, byExercise: { e1: c({ seenAt: "x" }) } })).toBe(false);
    expect(hasUnseen(undefined)).toBe(false);
    expect(isMissingTable({ code: "42P01" })).toBe(true);
    expect(isMissingTable({ code: "PGRST205" })).toBe(true);
    expect(isMissingTable({ code: "42501" })).toBe(false);
  });
});
