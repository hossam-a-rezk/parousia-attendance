import assert from "node:assert/strict";
import { test } from "node:test";
import { parseGrades, readSheet } from "../lib/sheet.ts";

test("reads Arabic CSV, keeps leading zeros and converts Arabic digits", async () => {
  const { headers, rows } = await readSheet(new File(["\uFEFFكود,اسم,نصف الترم (30),عملي\n007,منى,٢٥,90\n8,علي,31,x\n"], "g.csv"));
  assert.equal(rows[0][0], "007");
  const { grades, bad } = parseGrades(headers, rows);
  assert.deepEqual(grades, [{ code: "007", title: "نصف الترم", score: 25, max: 30 }, { code: "007", title: "عملي", score: 90, max: 100 }]);
  assert.equal(bad.length, 2);
});
test("a file without a code column is refused", () => assert.throws(() => parseGrades(["اسم", "x"], []), /NO_CODE_COLUMN/));
