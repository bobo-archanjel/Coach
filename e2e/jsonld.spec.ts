import { expect, test } from "@playwright/test";
import { jsonLdString } from "../lib/site";

test("JSON-LD: text trénera nemôže ukončiť <script> a dáta ostanú rovnaké", () => {
  const data = { name: "</script><script>alert(1)</script><!--" };
  const out = jsonLdString(data);
  expect(out).not.toContain("<");
  expect(JSON.parse(out)).toEqual(data);
});
