import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_DIR = join(ROOT, "skills", "huh");

test("SKILL.md is within 100 lines and has required frontmatter", () => {
  const content = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");
  const lines = content.trimEnd().split("\n");
  assert.ok(lines.length <= 100, `SKILL.md has ${lines.length} lines (max 100)`);
  assert.match(content, /^---\n/);
  assert.match(content, /\nname:\s*huh\n/);
  assert.match(content, /\nlicense:\s*MIT\n/);
  assert.match(content, /\ndescription:\s*.+\n/);
});

test("references/how-to-explain.md is within 60 lines", () => {
  const content = readFileSync(join(SKILL_DIR, "references", "how-to-explain.md"), "utf8");
  const lines = content.trimEnd().split("\n");
  assert.ok(lines.length <= 60, `how-to-explain.md has ${lines.length} lines (max 60)`);
});

test("evals/evals.json is valid and referenced files exist", () => {
  const evals = JSON.parse(readFileSync(join(SKILL_DIR, "evals", "evals.json"), "utf8")) as {
    skill_name: string;
    evals: Array<{ id: number; prompt: string; expected_output: string; files?: string[] }>;
  };
  assert.equal(evals.skill_name, "huh");
  assert.equal(evals.evals.length, 3);
  for (const item of evals.evals) {
    for (const rel of item.files ?? []) {
      assert.ok(existsSync(join(SKILL_DIR, rel)), `Missing eval file: ${rel}`);
    }
  }
});

test("skills/huh/package.json sets type module", () => {
  const pkg = JSON.parse(readFileSync(join(SKILL_DIR, "package.json"), "utf8")) as {
    type?: string;
  };
  assert.equal(pkg.type, "module");
});
