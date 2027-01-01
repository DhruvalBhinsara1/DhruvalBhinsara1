import test from "node:test";
import assert from "node:assert/strict";
import { score, pick, oneLine, reasons, NEVER } from "./pick.mjs";

const now = Date.parse("2027-01-01");
const repo = (o) => {
  const r = { name: "a", language: "JS", live: false, tests: false, commits: 1, readme: 0, ownFilm: false, pushed: "2027-01-01", described: false, stars: 0, ...o };
  return { ...r, ...score(r, now) };
};

test("a working, tested, recent project beats an old stub", () => {
  assert.ok(repo({ live: true, tests: true, commits: 30 }).total > repo({ pushed: "2025-01-01" }).total + 30);
});
test("the same project is worth less as it gets older", () => {
  assert.ok(repo({ pushed: "2026-05-01" }).total < repo({}).total);
});
test("one language can't take every place when scores are close", () => {
  const all = [1, 2, 3, 4].map((n) => repo({ name: "js" + n, commits: 30 })).concat(repo({ name: "ml", language: "Python", commits: 20 }));
  assert.ok(pick(all, 3).some((r) => r.name === "ml"));
});
test("skipped repos never appear, and too few repos is not an error", () => {
  assert.deepEqual(pick([repo({ name: NEVER[0], live: true }), repo({ name: "b" })], 6).map((r) => r.name), ["b"]);
});
test("the reasons read as a sentence", () => {
  assert.equal(reasons({ live: true, tests: true, commits: 33, stars: 0 }), "a live site, tests and 33 commits");
  assert.equal(reasons({ commits: 1, stars: 0 }), "1 commit");
});
test("descriptions become one clean line", () => {
  assert.equal(oneLine("CiteSlip — private document chat. And more.", "citeslip"), "Private document chat. And more");
  assert.equal(oneLine("Scored 83.9% on data. Next.", "x"), "Scored 83.9% on data. Next");
  assert.equal(oneLine("NexaBrew is a full-stack café platform: - one - two", "NexaBrew"), "Full-stack café platform");
  assert.equal(oneLine(`Short one. ${"Long ".repeat(40)}`, "x"), "Short one");
  assert.ok(!/[|<>`]/.test(oneLine("a | <b> `c`", "x")));
  assert.ok(oneLine("word ".repeat(80), "x").length <= 150);
});
