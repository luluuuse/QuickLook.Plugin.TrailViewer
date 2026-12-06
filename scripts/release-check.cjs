// Local 1:1 preflight gate mirroring .github/workflows/release.yml.
// Run this before merging dev -> main or pushing a v*.*.* release tag.
//
// Options:
//   --skip-pack      Skip building the .qlplugin archive at the end
//   --skip-fixtures  Skip python fixture reproducibility check
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const args = new Set(process.argv.slice(2));
const skipPack = args.has('--skip-pack');
const skipFixtures = args.has('--skip-fixtures');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function findExisting(candidates) {
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || null;
}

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
  throw new Error('dotnet CLI not found. Set DOTNET_EXE or install .NET SDK.');
}

function resolveChromium() {
  if (process.env.CHROMIUM && fs.existsSync(process.env.CHROMIUM)) {
    return process.env.CHROMIUM;
  }
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  // Prefer Edge first to match GitHub Actions windows-latest, falling back to Chrome.
  const browser = findExisting([
    path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ]);
  if (!browser) {
    throw new Error('No Edge or Chrome binary found. Set CHROMIUM env var.');
  }
  return browser;
}

function resolvePython() {
  for (const candidate of ['python', 'py', 'python3']) {
    if (commandWorks(candidate, ['--version'])) return candidate;
  }
  return null;
}

function runStep(title, command, commandArgs, extraEnv) {
  console.log(`\n=== [release:check] ${title} ===`);
  const useShell = process.platform === 'win32' && command.endsWith('.cmd');
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
    shell: useShell,
  });
  if (result.error) {
    throw new Error(`${title} failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${title} failed with exit code ${result.status}`);
  }
}

function main() {
  const startedAt = Date.now();
  const dotnet = resolveDotnet();
  const chromium = resolveChromium();
  console.log(`[release:check] dotnet:   ${dotnet}`);
  console.log(`[release:check] browser:  ${chromium}`);

  runStep('Static checks (lint, typecheck, docs, theme, branding, secrets)', npmCmd, ['run', 'check']);

  if (!skipFixtures) {
    const python = resolvePython();
    if (python) {
      const pyArgs = python === 'py' ? ['-3', '-B', 'tools/make-fixtures.py'] : ['-B', 'tools/make-fixtures.py'];
      runStep('Fixtures reproducibility', python, pyArgs);
      runStep('Verify tests/fixtures clean', 'git', ['diff', '--exit-code', '--stat', '--', 'tests/fixtures']);
      const untracked = spawnSync('git', ['status', '--porcelain', '--', 'tests/fixtures'], {
        cwd: root,
        encoding: 'utf8',
      });
      if (untracked.status !== 0 || (untracked.stdout || '').trim().length > 0) {
        throw new Error(`tests/fixtures has untracked or modified files:\n${untracked.stdout || ''}`);
      }
    } else {
      console.log('\n=== [release:check] Fixtures reproducibility (skipped: python not found) ===');
    }
  }

  runStep('Build plugin (Release)', dotnet, ['build', 'src/QuickLook.Plugin.TrailViewer.csproj', '-c', 'Release']);
  runStep('Build Harness (Release)', dotnet, ['build', 'tools/Harness/TrailViewer.Harness.csproj', '-c', 'Release']);

  const forbiddenCommonDll = path.join(root, 'bin', 'Release', 'QuickLook.Common.dll');
  if (fs.existsSync(forbiddenCommonDll)) {
    throw new Error('bin/Release/QuickLook.Common.dll must not be packaged');
  }

  runStep('Host self-tests', npmCmd, ['run', 'test:host']);
  runStep('Version consistency test', npmCmd, ['run', 'test:version']);
  runStep('Unit tests (local timezone)', npmCmd, ['run', 'test:unit']);
  runStep('Playwright E2E suite (parallel)', process.execPath, [path.join('scripts', 'test.cjs'), '--jobs=4'], {
    CHROMIUM: chromium,
  });
  runStep('Timezone parity check (TZ=UTC unit + key E2E)', npmCmd, ['run', 'test:unit'], { TZ: 'UTC' });
  runStep('Timezone parity E2E (TZ=UTC)', process.execPath, [
    path.join('scripts', 'test.cjs'),
    '--jobs=4',
    'photo',
    'profile',
    'scrub',
    'lang',
  ], { CHROMIUM: chromium, TZ: 'UTC' });
  runStep('Release notes extraction check', process.execPath, [path.join('scripts', 'release-notes.cjs')]);

  if (!skipPack) {
    runStep('Pack .qlplugin', process.execPath, [path.join('scripts', 'pack.cjs')]);
  }

  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n[release:check] ALL CHECKS PASSED in ${seconds}s.`);
}

try {
  main();
} catch (error) {
  console.error(`\n[release:check] FAILED: ${error.message}`);
  process.exit(1);
}
