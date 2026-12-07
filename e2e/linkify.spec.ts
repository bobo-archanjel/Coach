import { expect, test } from "@playwright/test";
import { linkify } from "../lib/linkify";

const hrefs = (s: string) => linkify(s).flatMap((p) => (p.href ? [p.href] : []));

test("odkaz v správe: text ostane celý, interpunkcia vety k odkazu nepatrí", () => {
  const body = "Pozri https://youtu.be/abc?t=5, potom (www.myfitpilot.sk). Ďakujem!";
  expect(hrefs(body)).toEqual(["https://youtu.be/abc?t=5", "https://www.myfitpilot.sk/"]);
  expect(linkify(body).map((p) => p.text).join("")).toBe(body);
  expect(hrefs("https://sk.wikipedia.org/wiki/Drep_(cvik)")).toEqual(["https://sk.wikipedia.org/wiki/Drep_(cvik)"]);
});

test("iné schémy, e-mail ani bežný text nie sú odkaz", () => {
  for (const s of ["javascript:alert(1)", "data:text/html,x", "jan@www.test.sk", "https://banka.sk@podvod.sk/login", "3x10.potom pauza", "https://", "www.", "", "ahoj"]) {
    expect(hrefs(s)).toEqual([]);
    expect(linkify(s).map((p) => p.text).join("")).toBe(s);
  }
});
