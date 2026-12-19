import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Regression coverage for the authenticated planner PDF route and generator.
// The CI job installs reportlab into the system python3 used by the HTTP service.
test("planner PDF generator emits a valid PDF for Persian schedule data", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-pdf-test-"));
  const out = path.join(dir, "planner.pdf");
  try {
    const input = {
      title: "برنامه شخصی هفتگی",
      subtitle: "آزمایش خروجی فارسی",
      events: [
        { title: "مطالعه کتاب", start: "۱۴۰۵/۱۰/۰۱، ۱۰:۰۰", end: "۱۱:۰۰", status: "scheduled", notes: "فصل اول" },
        { title: "قرار کاری", start: "۱۴۰۵/۱۰/۰۲، ۱۳:۰۰", end: "۱۴:۰۰", status: "done", notes: "" }
      ]
    };
    const result = spawnSync("python3", ["planner_pdf.py", out], {
      input: JSON.stringify(input), encoding: "utf8", timeout: 20000
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.ok(fs.existsSync(out));
    const bytes = fs.readFileSync(out);
    assert.ok(bytes.length > 500);
    assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-");
    assert.match(result.stdout, /"ok": true/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
