#!/usr/bin/env node
// Hash gate for the spec and test files.
//
//   node scripts/hash-gate.mjs check                    exit 1 if any gated file changed, appeared or disappeared
//   node scripts/hash-gate.mjs sign --reason "<why>"    record the current hashes (a deliberate re-sign)
//
// Gated files: specs/**/*.md and server/test/**/*.ts. Signatures live in specs/signatures.json.
// Line endings are normalised to LF before hashing so a Windows checkout does not trip the gate.
// No dependencies, so CI can run it before `npm ci`.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'specs', 'signatures.json');
const GATED = [
  { dir: 'specs', ext: '.md' },
  { dir: join('server', 'test'), ext: '.ts' },
];

function gatedFiles() {
  const files = [];
  for (const { dir, ext } of GATED) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    for (const entry of readdirSync(abs, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(ext)) continue;
      files.push(relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
    }
  }
  return files.sort();
}

const hashFile = (rel) =>
  createHash('sha256').update(readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n')).digest('hex');

const current = () => Object.fromEntries(gatedFiles().map((f) => [f, hashFile(f)]));

function check() {
  if (!existsSync(manifestPath)) {
    console.error('hash-gate: specs/signatures.json is missing. Run: npm run gate:sign -- --reason "<why>"');
    process.exit(1);
  }
  const signed = JSON.parse(readFileSync(manifestPath, 'utf8')).files ?? {};
  const now = current();
  const problems = [];
  for (const [file, hash] of Object.entries(now)) {
    if (!(file in signed)) problems.push(`added    ${file}`);
    else if (signed[file] !== hash) problems.push(`changed  ${file}`);
  }
  for (const file of Object.keys(signed)) if (!(file in now)) problems.push(`removed  ${file}`);

  if (problems.length) {
    console.error('hash-gate: FAILED. Spec/test files differ from their signed hashes:');
    for (const p of problems) console.error(`  ${p}`);
    console.error('\nIf the change is intended and reviewed, re-sign it with a reason:');
    console.error('  npm run gate:sign -- --reason "<why the spec or test changed>"');
    process.exit(1);
  }
  console.log(`hash-gate: OK (${Object.keys(now).length} files match specs/signatures.json)`);
}

function sign(args) {
  const i = args.indexOf('--reason');
  const reason = i >= 0 ? args[i + 1]?.trim() : '';
  if (!reason) {
    console.error('hash-gate: a reason is required: npm run gate:sign -- --reason "<why>"');
    process.exit(1);
  }
  const files = current();
  const manifest = { signedAt: new Date().toISOString(), reason, files };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`hash-gate: signed ${Object.keys(files).length} files -> specs/signatures.json`);
}

const [cmd = 'check', ...rest] = process.argv.slice(2);
if (cmd === 'check') check();
else if (cmd === 'sign') sign(rest);
else {
  console.error(`hash-gate: unknown command "${cmd}" (use check or sign)`);
  process.exit(2);
}
