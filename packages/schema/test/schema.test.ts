import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BookGuideSchema, validateGuideSubmission } from "../src/index.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seedDir = path.resolve(__dirname, "../../../seed");

describe("@marginalia/schema seeded guides", () => {
  it("validates Mistborn: The Final Empire v2.1 seed guide", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(seedDir, "mistborn-the-final-empire.v2.1.json"), "utf8"));
    const parsed = BookGuideSchema.parse(raw);
    assert.equal(parsed.meta.title, "Mistborn: The Final Empire");
    assert.equal(parsed.meta.coverDataUrl, null);
    assert.equal(parsed.chapters.length, 41);

    const check = validateGuideSubmission(parsed);
    assert.equal(check.ok, true, `Expected clean submission check, got errors: ${check.errors.join("; ")}`);
    assert.equal(check.stats.chaptersCovered, 41);
    assert.ok(check.stats.quoteVerificationRate >= 0.95);
    assert.equal(check.stats.emDashCount, 0);
  });

  it("validates The Fires of December v1.0 seed guide", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(seedDir, "the-fires-of-december.v1.0.json"), "utf8"));
    const parsed = BookGuideSchema.parse(raw);
    assert.equal(parsed.meta.title, "The Fires of December");
    assert.equal(parsed.meta.coverDataUrl, null);
    assert.equal(parsed.chapters.length, 45);

    const check = validateGuideSubmission(parsed);
    assert.equal(check.ok, true, `Expected clean submission check, got errors: ${check.errors.join("; ")}`);
    assert.equal(check.stats.chaptersCovered, 45);
    assert.ok(check.stats.quoteVerificationRate >= 0.95);
  });
});
