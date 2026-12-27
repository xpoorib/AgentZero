// Manual reproduction helper for the sample benchmark (no server needed):
//   npm run benchmark:calculator
// Copies the calculator template to a temp dir, transpiles TS with the
// project's TypeScript, and runs the visible + regression suites.
// Expected on the unmodified code: several visible failures, regression green.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.join(process.cwd(), "sample-benchmarks/calculator");
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "az-calc-"));
await fs.cp(path.join(root, "src"), path.join(tmp, "src"), { recursive: true });
await fs.cp(path.join(root, "tests"), path.join(tmp, "tests"), { recursive: true });
const src = await fs.readFile(path.join(tmp, "src/calculator.ts"), "utf8");
const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
await fs.writeFile(path.join(tmp, "src/calculator.mjs"), out);
console.log("workspace:", tmp);
for (const suite of ["visible/visible.test.mjs", "regression/regression.test.mjs"]) {
  console.log(`\n=== ${suite} ===`);
  try {
    execFileSync("node", ["--test", "--test-reporter=tap", path.join(tmp, "tests", suite)], { stdio: "inherit" });
  } catch {
    console.log("(failures above are the benchmark's intentional bugs)");
  }
}
