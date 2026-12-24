// Single, fast, deterministic verification entrypoint shared by local dev and GitHub Actions CI.
// Orchestrates: C# Release build -> static checks -> core unit, host, fixture-detection, and version tests.
//
// Options:
//   --no-host   Skip C# build, host self-tests, fixture detection, and version test (JS-only)
//   --verbose   Print full output for passing checks as well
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

function formatUnitFailure(tapOutput) {
  const lines = tapOutput.split(/\r?\n/);
  const out = [];
  let capturing = false;
  for (const line of lines) {
    if (/^not ok\b/.test(line) || /^# file:/.test(line) || /SyntaxError|TypeError|AssertionError/.test(line)) {
      capturing = true;
      out.push(line);
      continue;
    }
    if (capturing) {
      out.push(line);
      if (line.trim() === '...') capturing = false;
    }
  }
  return out.length > 0 ? out.join('\n') : lines.slice(-40).join('\n');
}

function formatHostFailure(rawOutput) {
  const lines = rawOutput.split(/\r?\n/);
  const interesting = lines.filter((line) => /\b(FAIL|error\s+[A-Z]+\d+|error:|Exception|Unhandled)\b/i.test(line));
  return interesting.length > 0 ? interesting.join('\n') : lines.slice(-30).join('\n');
}

async function runFixtureDetection(harnessExe) {
  const expectedPath = path.join(root, 'tests', 'fixtures', 'expected.json');
  const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8')).detect;
  const names = Object.keys(expected);
  const fixtureArgs = ['detect', ...names.map((name) => path.join('tests', 'fixtures', name))];
  const run = await spawnTask('detect', harnessExe, fixtureArgs);
  if (!run.ok) {
    return { ok: false, output: run.output };
  }
  const lines = run.output.split(/\r?\n/).filter(Boolean);
  const failures = [];
  for (let i = 0; i < names.length; i += 1) {
    const got = (lines[i] || '').split('\t')[0];
    const wantedPreview = Boolean(expected[names[i]]);
    const previewable = got !== '-' && got !== '';
    if (previewable !== wantedPreview) {
      failures.push(`tests/fixtures/${names[i]}: expected previewable=${wantedPreview}, got "${got}"`);
    }
  }
  return { ok: failures.length === 0, output: failures.join('\n') };
}

async function runHostChain(dotnet) {
  const started = Date.now();
  const hasAssets = fs.existsSync(path.join(root, 'src', 'obj', 'project.assets.json'))
    && fs.existsSync(path.join(root, 'tools', 'Harness', 'obj', 'project.assets.json'));
  const buildArgs = ['build', 'tools/Harness/TrailViewer.Harness.csproj', '-c', 'Release', '-v', 'q', '/nologo'];
  if (hasAssets) buildArgs.push('--no-restore');

  let build = await spawnTask('dotnet:build', dotnet, buildArgs);
  if (!build.ok && hasAssets && /assets file|project\.assets\.json|restore/i.test(build.output)) {
    build = await spawnTask('dotnet:build', dotnet, [
      'build', 'tools/Harness/TrailViewer.Harness.csproj', '-c', 'Release', '-v', 'q', '/nologo',
    ]);
  }
  if (!build.ok) {
    return {
      name: 'host (build + tests)',
      ok: false,
      ms: Date.now() - started,
      output: formatHostFailure(build.output),
    };
  }

  const forbiddenCommonDll = path.join(root, 'bin', 'Release', 'QuickLook.Common.dll');
  if (fs.existsSync(forbiddenCommonDll)) {
    return {
      name: 'host (build + tests)',
      ok: false,
      ms: Date.now() - started,
      output: 'bin/Release/QuickLook.Common.dll must not be packaged',
    };
  }
  const pluginDll = path.join(root, 'bin', 'Release', 'QuickLook.Plugin.TrailViewer.dll');
  const metadataCfg = path.join(root, 'bin', 'Release', 'QuickLook.Plugin.Metadata.config');
  if (!fs.existsSync(pluginDll) || !fs.existsSync(metadataCfg)) {
    return {
      name: 'host (build + tests)',
      ok: false,
      ms: Date.now() - started,
      output: 'Release build did not produce plugin DLL and QuickLook.Plugin.Metadata.config',
    };
  }

  const harnessExe = path.join(root, 'bin', 'Harness', 'TrailViewer.Harness.exe');
  const [selftest, detect, versionTest] = await Promise.all([
    spawnTask('host:selftest', harnessExe, ['selftest']),
    runFixtureDetection(harnessExe),
    spawnTask('test:version', process.execPath, [path.join(root, 'tests', 'version-test.cjs')]),
  ]);

  const errors = [];
  if (!selftest.ok) errors.push(`[host:selftest]\n${formatHostFailure(selftest.output)}`);
  if (!detect.ok) errors.push(`[host:detect]\n${detect.output}`);
  if (!versionTest.ok) errors.push(`[test:version]\n${versionTest.output}`);

  return {
    name: 'host (build + tests)',
    ok: errors.length === 0,
    ms: Date.now() - started,
    output: errors.length > 0 ? errors.join('\n\n') : selftest.output,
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
      '-p', 'jsconfig.json', '--pretty', 'false',
    ]),
    spawnTask('typecheck:strict', process.execPath, [
      path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      '-p', 'jsconfig.strict.json', '--pretty', 'false',
    ]),
    spawnTask('docs:check', process.execPath, [path.join(root, 'scripts', 'docs-check.cjs')]),
    spawnTask('theme:check', process.execPath, [path.join(root, 'scripts', 'theme-check.cjs')]),
    spawnTask('branding:check', process.execPath, [path.join(root, 'scripts', 'branding-check.cjs')]),
    spawnTask('secrets:check', process.execPath, [path.join(root, 'scripts', 'secrets-check.cjs')]),
    spawnTask('dead-code:check', process.execPath, [path.join(root, 'scripts', 'dead-code-check.cjs')]),
    spawnTask('test:unit', process.execPath, ['--test', ...unitFiles]),
  ];

  if (!skipHost) {
    const dotnet = resolveDotnet();
    if (!dotnet) {
      console.error('FAIL  host (build + tests)    (dotnet CLI not found; pass --no-host for JS-only)');
      process.exit(1);
    }
    tasks.push(runHostChain(dotnet));
  }

  const results = await Promise.all(tasks);
  const failed = results.filter((item) => !item.ok);

  for (const item of results) {
    const seconds = (item.ms / 1000).toFixed(2);
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name.padEnd(22)} (${seconds}s)`);
    if (!item.ok && item.output) {
      const display = item.name === 'test:unit' ? formatUnitFailure(item.output) : item.output;
      console.log(display);
      console.log('');
    } else if (verbose && item.output) {
      console.log(item.output);
      console.log('');
    }
  }

  const totalSec = ((Date.now() - totalStart) / 1000).toFixed(2);
  console.log(`\n[verify] ${results.length - failed.length}/${results.length} passed in ${totalSec}s`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
