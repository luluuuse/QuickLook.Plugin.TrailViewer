// Runs all Node/Playwright suites, or only those matching the supplied names.
// Supports --list, --jobs=N (default 4 when running multiple suites; 1 for serial),
// and --shard=k/n for deterministic CI matrix splitting.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const allTests = fs.readdirSync(path.join(root, 'tests'))
  .filter((name) => name.endsWith('-test.cjs'))
  .sort();
const args = process.argv.slice(2);

let listOnly = false;
let jobs = null;
let shard = null;
const selectors = [];
const unknownFlags = [];

for (const arg of args) {
  if (arg === '--list') {
    listOnly = true;
  } else if (arg.startsWith('--jobs=')) {
    const parsed = Number.parseInt(arg.slice('--jobs='.length), 10);
    if (!Number.isInteger(parsed) || parsed < 1) unknownFlags.push(arg);
    else jobs = parsed;
  } else if (arg.startsWith('--shard=')) {
    const m = /^(\d+)\/(\d+)$/.exec(arg.slice('--shard='.length));
    if (!m) {
      unknownFlags.push(arg);
    } else {
      const index = Number.parseInt(m[1], 10);
      const total = Number.parseInt(m[2], 10);
      if (index < 1 || total < 1 || index > total) unknownFlags.push(arg);
      else shard = { index, total };
    }
  } else if (arg.startsWith('-')) {
    unknownFlags.push(arg);
  } else {
    selectors.push(arg);
  }
}

if (unknownFlags.length) {
  console.error(`Unknown option(s): ${unknownFlags.join(', ')}`);
  process.exit(2);
}

const normalized = (value) => value.replaceAll('\\', '/').split('/').pop()
  .replace(/-test\.cjs$/i, '').toLowerCase();
const matches = (name, selector) => normalized(name).includes(normalized(selector));
const unmatched = selectors.filter((selector) => !allTests.some((name) => matches(name, selector)));
if (unmatched.length) {
  console.error(`No test suite matches: ${unmatched.join(', ')}`);
  process.exit(2);
}

let tests = selectors.length
  ? allTests.filter((name) => selectors.some((selector) => matches(name, selector)))
  : allTests;

if (shard) {
  tests = tests.filter((_, idx) => (idx % shard.total) + 1 === shard.index);
}

if (listOnly) {
  console.log(tests.join('\n'));
  process.exit(0);
}

const envJobs = Number.parseInt(process.env.TEST_JOBS || '', 10);
const defaultJobs = Math.max(1, Math.min(4, os.cpus()?.length || 4));
const concurrency = Math.min(
  tests.length || 1,
  jobs ?? (Number.isInteger(envJobs) && envJobs >= 1 ? envJobs : defaultJobs),
);

function runSerial(list) {
  const failures = [];
  for (const name of list) {
    console.log(`\n=== ${name}`);
    const result = spawnSync(process.execPath, [path.join(root, 'tests', name)], {
      cwd: root,
      env: process.env,
      stdio: 'inherit',
    });
    if (result.error) {
      console.error(result.error.message);
      failures.push(name);
    } else if (result.status !== 0) {
      failures.push(name);
    }
  }
  return failures;
}

function runSuiteAsync(name) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(root, 'tests', name)], {
      cwd: root,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', (error) => {
      resolve({
        name,
        ok: false,
        ms: Date.now() - started,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: `${Buffer.concat(err).toString('utf8')}\n${error.message}`.trim(),
      });
    });
    child.on('close', (code) => {
      resolve({
        name,
        ok: code === 0,
        ms: Date.now() - started,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      });
    });
  });
}

async function runParallel(list, limit) {
  const failures = [];
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const name = list[cursor];
      cursor += 1;
      const res = await runSuiteAsync(name);
      const sec = (res.ms / 1000).toFixed(1);
      process.stdout.write(`\n=== ${res.name} (${res.ok ? 'PASS' : 'FAIL'}, ${sec}s)\n`);
      if (res.stdout) process.stdout.write(res.stdout);
      if (res.stderr) process.stderr.write(res.stderr);
      if (!res.ok) failures.push(res.name);
    }
  }
  console.log(`Running ${list.length} suite(s) with concurrency=${limit}${shard ? ` (shard ${shard.index}/${shard.total})` : ''}`);
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return failures;
}

async function main() {
  const started = Date.now();
  const failures = concurrency <= 1
    ? runSerial(tests)
    : await runParallel(tests, concurrency);

  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  if (failures.length) {
    console.error(`\n${failures.length} suite(s) failed in ${elapsed}s: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log(`\nAll ${tests.length} ${selectors.length ? 'selected ' : ''}suites passed in ${elapsed}s.`);
}

main();
