// Fast parallel feedback loop: runs all static checks, JS unit tests, C# incremental build,
// and host self-tests concurrently in a single command (target: < 15s).
//
// Options:
//   --no-host   Skip C# build and host self-tests (JS-only checks)
//   --verbose   Print full output for passing tasks as well
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const args = new Set(process.argv.slice(2));
const skipHost = args.has('--no-host');
const verbose = args.has('--verbose');

function commandWorks(command, testArgs) {
  const result = spawnSync(command, testArgs, { cwd: root, stdio: 'ignore', shell: false });
  return !result.error && result.status === 0;
}

function resolveDotnet() {
  if (process.env.DOTNET_EXE && fs.existsSync(process.env.DOTNET_EXE)) {
    return process.env.DOTNET_EXE;
  }
  const userDotnet = path.join(os.homedir(), '.dotnet', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet');
  if (fs.existsSync(userDotnet)) return userDotnet;
  if (commandWorks('dotnet', ['--version'])) return 'dotnet';
  return null;
}

function spawnTask(name, command, commandArgs, extraEnv) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(command, commandArgs, {
      cwd: root,
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { output += chunk.toString('utf8'); });
    child.on('error', (error) => {
      resolve({
        name,
        ok: false,
        ms: Date.now() - started,
        output: `${output}\n${error.message}`.trim(),
      });
    });
    child.on('close', (code) => {
      resolve({
        name,
        ok: code === 0,
        ms: Date.now() - started,
        output: output.trim(),
      });
    });
  });
}

async function runHostChain(dotnet) {
  const started = Date.now();
  const buildArgs = ['build', 'tools/Harness/TrailViewer.Harness.csproj', '-c', 'Release', '--no-restore', '-v', 'q'];
  let build = await spawnTask('dotnet:build', dotnet, buildArgs);
  if (!build.ok && /assets file|project\.assets\.json|restore/i.test(build.output)) {
    build = await spawnTask('dotnet:build', dotnet, ['build', 'tools/Harness/TrailViewer.Harness.csproj', '-c', 'Release', '-v', 'q']);
  }
  if (!build.ok) {
    return {
      name: 'host (build + selftest)',
      ok: false,
      ms: Date.now() - started,
      output: build.output,
    };
  }
  const harnessExe = path.join(root, 'bin', 'Harness', 'TrailViewer.Harness.exe');
  const selftest = await spawnTask('host:selftest', harnessExe, ['selftest']);
  return {
    name: 'host (build + selftest)',
    ok: selftest.ok,
    ms: Date.now() - started,
    output: [build.output, selftest.output].filter(Boolean).join('\n'),
  };
}

async function main() {
  const totalStart = Date.now();
  const unitFiles = fs.readdirSync(path.join(root, 'tests', 'unit'))
    .filter((file) => file.endsWith('.test.mjs'))
    .sort()
    .map((file) => path.join('tests', 'unit', file));

  const tasks = [
    spawnTask('lint', process.execPath, [
      path.join(root, 'node_modules', 'eslint', 'bin', 'eslint.js'),
      'viewer', 'scripts', 'tests',
    ]),
    spawnTask('typecheck', process.execPath, [
      path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      '-p', 'jsconfig.json',
    ]),
    spawnTask('typecheck:strict', process.execPath, [
      path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      '-p', 'jsconfig.strict.json',
    ]),
    spawnTask('docs:check', process.execPath, [path.join(root, 'scripts', 'docs-check.cjs')]),
    spawnTask('theme:check', process.execPath, [path.join(root, 'scripts', 'theme-check.cjs')]),
    spawnTask('branding:check', process.execPath, [path.join(root, 'scripts', 'branding-check.cjs')]),
    spawnTask('secrets:check', process.execPath, [path.join(root, 'scripts', 'secrets-check.cjs')]),
    spawnTask('test:unit', process.execPath, ['--test', ...unitFiles]),
  ];

  if (!skipHost) {
    const dotnet = resolveDotnet();
    if (dotnet) {
      tasks.push(runHostChain(dotnet));
    } else {
      console.log('SKIP  host (build + selftest)  (dotnet CLI not found)');
    }
  }

  const results = await Promise.all(tasks);
  const failed = results.filter((item) => !item.ok);

  for (const item of results) {
    const seconds = (item.ms / 1000).toFixed(2);
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name.padEnd(24)} (${seconds}s)`);
    if ((!item.ok || verbose) && item.output) {
      console.log(item.output);
      console.log('');
    }
  }

  const totalSec = ((Date.now() - totalStart) / 1000).toFixed(2);
  console.log(`\n[test:fast] ${results.length - failed.length}/${results.length} passed in ${totalSec}s`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
