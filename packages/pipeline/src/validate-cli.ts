#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BookGuideSchema, validateGuideSubmission } from "@marginalia/schema";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultSeedDir = path.resolve(__dirname, "../../../seed");

const args = process.argv.slice(2);
const targets =
  args.length > 0
    ? args.map((p) => path.resolve(process.cwd(), p))
    : fs
        .readdirSync(defaultSeedDir)
        .filter((f) => f.endsWith(".json") && f !== "catalog.json")
        .map((f) => path.join(defaultSeedDir, f));

if (targets.length === 0) {
  console.error("Usage: marginalia-validate <guide.json> [more.json...]");
  process.exit(1);
}

let failed = 0;

for (const filePath of targets) {
  const label = path.relative(process.cwd(), filePath);
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const guide = BookGuideSchema.parse(raw);
    const check = validateGuideSubmission(guide);
    const errors = [...check.errors];
    const warnings = [...check.warnings];

    if (guide.meta.coverDataUrl) {
      errors.push("coverDataUrl must be null in published/committed guide JSONs (zero copyrighted image hosting).");
    }

    const status = errors.length === 0 ? "PASS" : "FAIL";
    const quotePct = (check.stats.quoteVerificationRate * 100).toFixed(1);
    const cost =
      typeof guide.verification.usage.estimatedCostUsd === "number"
        ? `$${guide.verification.usage.estimatedCostUsd.toFixed(2)}`
        : "n/a";

    console.log(
      `[${status}] ${label} | ${guide.meta.title} (${guide.meta.model}) | ch ${check.stats.chaptersCovered}/${check.stats.chaptersExpected} | quotes ${quotePct}% (max ${check.stats.maxQuoteWords}w) | em-dashes ${check.stats.emDashCount} | cost ${cost}`,
    );

    for (const err of errors) console.error(`  ERROR: ${err}`);
    for (const warn of warnings) console.warn(`  WARN:  ${warn}`);

    if (errors.length > 0) failed++;
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (failed > 0) {
  console.error(`\nValidation failed for ${failed} guide file(s).`);
  process.exit(1);
}

console.log(`\nAll ${targets.length} guide submission(s) passed verification.`);
