// Gate 4 parity check: every scalar field in prisma/schema.prisma must exist
// as a column in the SQLite database created by scripts/bootstrap-db.mjs
// (and vice versa for tables). Run after bootstrap:
//   DATABASE_URL=file:./dev.db node scripts/check-schema-parity.mjs
// Exits non-zero on any mismatch.
import { createClient } from "@libsql/client";
import fs from "node:fs";

const schema = fs.readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
const SCALARS = new Set(["String", "Int", "Float", "Boolean", "DateTime", "Bytes", "Decimal"]);

function parseSchema(text) {
  const models = new Map();
  const blocks = text.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g);
  for (const [, name, body] of blocks) {
    const fields = new Map();
    for (const line of body.split("\n")) {
      const m = line.trim().match(/^(\w+)\s+([A-Za-z]+)(\[\])?\??(?:\s|$)/);
      if (!m) continue;
      const [, field, type, isList] = m;
      if (field.startsWith("@@")) continue;
      if (isList || !SCALARS.has(type)) continue; // relation fields aren't columns
      fields.set(field, type);
    }
    models.set(name, fields);
  }
  return models;
}

const models = parseSchema(schema);
const url = process.env.DATABASE_URL || "file:./dev.db";
const db = createClient({ url: url.startsWith("file:") ? url : `file:${url}` });

let failures = 0;
const tables = (await db.execute("SELECT name FROM sqlite_master WHERE type='table'")).rows.map((r) => r.name);
for (const [model, fields] of models) {
  if (!tables.includes(model)) {
    console.log(`MISSING TABLE ${model}`);
    failures++;
    continue;
  }
  const cols = (await db.execute(`PRAGMA table_info("${model}")`)).rows.map((r) => r.name);
  for (const f of fields.keys()) {
    if (!cols.includes(f)) {
      console.log(`MISSING COLUMN ${model}.${f}`);
      failures++;
    }
  }
  for (const c of cols) {
    if (!fields.has(c)) {
      console.log(`EXTRA COLUMN ${model}.${c} (in DB, not in schema)`);
      failures++;
    }
  }
}
for (const t of tables) {
  if (!models.has(t) && !t.startsWith("sqlite_") && t !== "_prisma_migrations") {
    console.log(`EXTRA TABLE ${t}`);
    failures++;
  }
}
console.log(failures === 0 ? `PARITY OK: ${models.size} models match ${url}` : `PARITY FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
