// The actionlint install, `.github/actions/actionlint-install`, and the two `actionlint` jobs that
// run it: the one every caller's CI runs (in `ci.yml`) and this repository's own required check (in
// `self-check.yml`).
//
// WHAT IS ASSERTED, AND WHY. The action installs rhysd/actionlint's own release binary at one
// version, checks the download against one SHA-256 before unpacking it, and requires shellcheck.
// Both jobs install through that action and nothing else, and fail on actionlint's own exit status
// over every tracked workflow file. Nothing here uses reviewdog/action-actionlint, which from
// v1.75.0 installs actionlint by piping a download script from a fork into bash.
//
// THE RELEASE IS CACHED, AND THE CACHE IS TRUSTED NO FURTHER THAN A DOWNLOAD. GitHub's release
// downloads answered 504 for hours on 2026-11-08 and failed this job everywhere, so the action
// restores the tarball with actions/cache, keyed on the version and the SHA-256, downloads only when
// the cache has no copy that matches, saves on a miss, and checks the SHA-256 of whatever it unpacks.
//
// ONE INSTALL, NOT TWO. The version, the SHA-256 and the download live in the action alone, so no
// workflow file here may download an actionlint release of its own.
//
// `ci.yml` RUNS IN A CALLER'S REPOSITORY, where a local `./` path names the caller's tree, so it
// checks this repository out at `job.workflow_sha` and runs the action from that checkout. The test
// holds that checkout to the commit the caller resolved, and before the install.
//
// THE STEPS ARE RUN, NOT ONLY READ. A checksum line that reads right and is wired wrong (a `|| true`,
// a check after the unpack, a hash compared with nothing) would pass every textual assertion, so the
// install step is executed against a fake `curl` serving a tarball built here: the right hash
// installs it, a wrong one fails before anything is unpacked, and a runner without shellcheck fails
// rather than linting without the shell checks. The lint step is executed against a fake actionlint
// in a real git repository, so which files it is handed and whose exit status decides are measured.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseWorkflow } from './workflow-reader.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const WORKFLOWS = '.github/workflows';
const ACTION = '.github/actions/actionlint-install/action.yml';
const FILES = ['ci.yml', 'self-check.yml'];
const RESTORE = 'Restore the actionlint release from the cache';
const INSTALL = 'Install actionlint at the pinned version and checksum';
const SAVE = 'Save the actionlint release to the cache';
const USE_ACTION = 'Install actionlint';
const TOOLING = 'Check out the shared CI tooling';
const CACHE_PATH = '${{ runner.temp }}/actionlint-cache';
const LINT = 'actionlint over .github/workflows/';
const RELEASES = 'https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/${tarball}';
const CHECKOUT = /^actions\/checkout@[0-9a-f]{40}$/;

const read = (relative) => readFileSync(join(REPO, relative), 'utf8');
const indentOf = (line) => line.length - line.replace(/^ */, '').length;
const unquote = (value) => value.replace(/^"(.*)"$/, '$1');

/**
 * The `actionlint` job alone, read through the shared reader. `ci.yml` as a whole is outside the
 * reader's subset (its matrix nests a level deeper), so the job's own block is handed to it under a
 * `jobs:` key, which is exactly the subset the reader declares.
 */
function actionlintJob(name) {
  const lines = read(join(WORKFLOWS, name)).split('\n');
  const start = lines.indexOf('  actionlint:');
  assert.notEqual(start, -1, `${name} has no \`actionlint\` job`);
  let end = start + 1;
  while (end < lines.length && !/^ {0,2}\S/.test(lines[end])) end += 1;
  const block = lines.slice(start, end);
  const [job] = parseWorkflow(['jobs:', ...block].join('\n')).jobs;
  return { job, text: block.join('\n') };
}

/**
 * The action's `runs.steps`, read through the same reader. An action's steps sit two spaces
 * shallower than a job's, so they are moved two spaces right and handed over as the steps of one
 * job: the same steps, in the subset the reader declares. Anything else in the file (`outputs:`,
 * `runs.using:`) is asserted on the text.
 */
function actionSteps() {
  const text = read(ACTION);
  const lines = text.split('\n');
  const start = lines.indexOf('  steps:');
  assert.notEqual(start, -1, 'the action has no `runs.steps`');
  assert.equal(lines[start - 2], 'runs:', 'the steps are not under `runs:`');
  assert.equal(lines[start - 1], '  using: composite', 'the action is not a composite action');
  let end = start + 1;
  while (end < lines.length && !/^ {0,2}\S/.test(lines[end])) end += 1;
  const shifted = lines.slice(start + 1, end).map((line) => (line === '' ? line : `  ${line}`));
  const [job] = parseWorkflow(['jobs:', '  install:', '    runs-on: ubuntu-latest', '    steps:', ...shifted].join('\n')).jobs;
  return { job, text: shifted.join('\n'), whole: text };
}

/** The `run: |` body of the step labelled `stepName`, dedented to what the runner hands to bash. */
function runScript(text, stepName) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line === `      - name: ${stepName}`);
  assert.notEqual(at, -1, `no step is labelled ${JSON.stringify(stepName)}`);
  const body = [];
  let seenRun = false;
  for (let index = at + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '') continue;
    if (indentOf(line) <= 6) break;
    if (/^ {8}run: \|$/.test(line)) {
      seenRun = true;
      continue;
    }
    if (!seenRun) continue;
    if (indentOf(line) < 10) break;
    body.push(line.slice(10));
  }
  assert.ok(seenRun && body.length > 0, `the step ${JSON.stringify(stepName)} has no \`run: |\` block`);
  return `${body.join('\n')}\n`;
}

/** The absolute path of a tool this test hands the step, so PATH can hold nothing else. */
function which(tool) {
  const found = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' });
  assert.equal(found.status, 0, `${tool} is not installed, and this test needs it`);
  return found.stdout.trim();
}
const BASH = which('bash');

/** The version and the SHA-256 the install step pins. */
function pin() {
  const install = actionSteps().job.steps.find((step) => step.label === INSTALL);
  assert.ok(install, 'the action has no install step');
  return { version: unquote(install.env?.ACTIONLINT_VERSION ?? ''), sha: unquote(install.env?.ACTIONLINT_SHA256 ?? '') };
}

// ---------------------------------------------------------------------------
// The pins
// ---------------------------------------------------------------------------

test('no workflow here uses reviewdog/action-actionlint, which installs actionlint from a fork', () => {
  for (const name of readdirSync(join(REPO, WORKFLOWS)).filter((file) => /\.ya?ml$/.test(file))) {
    for (const line of read(join(WORKFLOWS, name)).split('\n')) {
      assert.ok(!/^\s*-?\s*uses:\s*reviewdog\/action-actionlint/.test(line), `${name}: ${line.trim()}`);
    }
  }
  assert.doesNotMatch(read(ACTION), /^\s*-?\s*uses:\s*reviewdog\/action-actionlint/m);
});

test('Dependabot here is told never to propose reviewdog/action-actionlint again', () => {
  assert.match(read('.github/dependabot.yml'), /^ {6}- dependency-name: "reviewdog\/action-actionlint"$/m);
});

test('the action pins one exact version and one full SHA-256, and the gate in CLAUDE.md names that version', () => {
  const { version, sha } = pin();
  assert.match(version, /^\d+\.\d+\.\d+$/, 'an exact version, never a range or `latest`');
  assert.match(sha, /^[0-9a-f]{64}$/, 'a full SHA-256');
  assert.ok(read('CLAUDE.md').includes(`actionlint@${version}`), 'CLAUDE.md names another version for the local gate');
});

test('no workflow file here downloads actionlint or pins its version itself: the action is the one install', () => {
  for (const name of readdirSync(join(REPO, WORKFLOWS)).filter((file) => /\.ya?ml$/.test(file))) {
    const text = read(join(WORKFLOWS, name));
    assert.doesNotMatch(text, /rhysd\/actionlint\/releases/, `${name} downloads actionlint itself`);
    assert.doesNotMatch(text, /ACTIONLINT_(VERSION|SHA256)/, `${name} pins actionlint itself`);
  }
});

test('the action installs from the official release, checks the hash before unpacking, and requires shellcheck', () => {
  const { job, text, whole } = actionSteps();
  assert.deepEqual(job.steps.map((step) => step.label), [RESTORE, INSTALL, SAVE], 'the action steps');
  const step = job.steps[1];
  assert.equal(step.fields.id, 'install');
  assert.equal(step.fields.shell, 'bash', 'a composite run step must name its shell');
  assert.equal(step.fields['continue-on-error'], undefined, 'the install may not swallow a failure');
  assert.equal(step.fields.if, undefined, 'the install always runs');
  const install = runScript(text, INSTALL);
  assert.ok(install.includes(RELEASES), "the download is not rhysd/actionlint's release");
  // The last check stands unconditionally on the line before the unpack, so whichever branch put
  // the tarball there, cached or downloaded, the bytes unpacked are the bytes just checked.
  const lines = install.split('\n');
  const unpack = lines.findIndex((line) => line.startsWith('tar -xzf '));
  assert.notEqual(unpack, -1, 'nothing is unpacked');
  assert.equal(lines[unpack - 1], 'echo "${ACTIONLINT_SHA256}  ${cache_dir}/${tarball}" | sha256sum -c -', 'the hash is checked before the unpack');
  assert.equal(lines[unpack], 'tar -xzf "${cache_dir}/${tarball}" -C "${RUNNER_TEMP}" actionlint', 'the unpack reads the checked file');
  assert.match(install, /^cache_dir="\$\{RUNNER_TEMP\}\/actionlint-cache"$/m, 'the install reads where the cache restores');
  assert.match(install, /^shellcheck --version$/m, 'shellcheck must be present, or the shell checks are skipped');
  assert.match(install, /^set -euo pipefail$/m);
  assert.doesNotMatch(install, /\|\|\s*true|\$\{\{/, 'a swallowed failure or an interpolated expression');
  // It takes no input, so a caller cannot hand it another version, and it says where the binary is.
  assert.doesNotMatch(whole, /^inputs:/m, 'the action takes no input');
  assert.match(whole, /^outputs:\n {2}path:\n {4}description: .+\n {4}value: \$\{\{ steps\.install\.outputs\.path \}\}$/m);
});

test('the action restores the release from the cache, keyed on the pinned version and SHA-256, and saves it only on a miss', () => {
  const { job, text } = actionSteps();
  const [restore, , save] = job.steps;
  const { version, sha } = pin();
  const restoreUses = /^actions\/cache\/restore@([0-9a-f]{40})$/.exec(restore.fields.uses ?? '');
  const saveUses = /^actions\/cache\/save@([0-9a-f]{40})$/.exec(save.fields.uses ?? '');
  assert.ok(restoreUses && saveUses, 'actions/cache restore and save, each pinned to a full commit SHA');
  for (const uses of [restore.fields.uses, save.fields.uses]) {
    const line = text.split('\n').find((candidate) => candidate.trim().startsWith(`uses: ${uses} `)) ?? '';
    assert.match(line, / # v\d+\.\d+\.\d+$/, `${uses} has no version beside it`);
  }
  assert.equal(restoreUses[1], saveUses[1], 'restore and save are one actions/cache commit');
  assert.equal(restore.fields.id, 'actionlint-cache');
  assert.equal(restore.with.path, CACHE_PATH);
  // The key names the same pair the install checks, so a new version can never restore an old one.
  assert.equal(restore.with.key, `actionlint-${version}-linux-amd64-${sha}`);
  assert.equal(restore.with['restore-keys'], undefined, 'a partial match would restore another version');
  assert.equal(restore.fields['continue-on-error'], undefined);
  // Saved under the key the restore missed on, from the path it restores to, and only on a miss.
  assert.equal(save.fields.if, "${{ steps.actionlint-cache.outputs.cache-hit != 'true' }}");
  assert.equal(save.with.path, CACHE_PATH);
  assert.equal(save.with.key, '${{ steps.actionlint-cache.outputs.cache-primary-key }}');
});

// ---------------------------------------------------------------------------
// The two jobs
// ---------------------------------------------------------------------------

test('self-check.yml installs through the action in its own checkout, then lints', () => {
  const { job } = actionlintJob('self-check.yml');
  assert.deepEqual(job.steps.map((step) => step.label).slice(1), [USE_ACTION, LINT], 'the steps after the checkout');
  assert.match(job.steps[0].fields.uses ?? '', CHECKOUT);
  assert.equal(job.steps[1].fields.uses, './.github/actions/actionlint-install');
  assert.equal(job.keys['continue-on-error'], undefined, 'the job may not swallow a failure');
  assert.equal(job.keys.if, undefined, 'the required check here is never skipped');
  assert.equal(job.keys['timeout-minutes'], '5');
});

test("ci.yml checks this repository out at the caller's resolved commit, after its own checkout, and installs through the action there", () => {
  const { job } = actionlintJob('ci.yml');
  assert.deepEqual(job.steps.map((step) => step.label).slice(1), [TOOLING, USE_ACTION, LINT], 'the steps after the checkout');
  const [own, tooling, use] = job.steps;
  // The caller's own checkout comes first: a checkout cleans its workspace, so one after the
  // tooling checkout would delete the action before it runs.
  assert.match(own.fields.uses ?? '', CHECKOUT);
  assert.equal(own.with?.repository, undefined, "the first checkout is the caller's own tree");
  assert.match(tooling.fields.uses ?? '', CHECKOUT);
  assert.equal(tooling.with.repository, 'cosyte/.github');
  assert.equal(tooling.with.ref, '${{ job.workflow_sha }}', 'the action is the one at the commit the caller resolved');
  assert.equal(tooling.with.path, '.cosyte-ci-tooling');
  assert.equal(tooling.with['persist-credentials'], 'false');
  assert.equal(use.fields.uses, './.cosyte-ci-tooling/.github/actions/actionlint-install');
  assert.equal(job.keys['continue-on-error'], undefined, 'the job may not swallow a failure');
  assert.equal(job.keys['timeout-minutes'], '5');
  // The caller-facing half keeps its id and its one condition, so `<caller job> / actionlint` and
  // `run-actionlint: false` both mean what they meant.
  assert.equal(job.keys.if, '${{ inputs.run-actionlint }}');
});

// ---------------------------------------------------------------------------
// The install step, run
// ---------------------------------------------------------------------------

/** A release tarball holding a fake `actionlint`, and its SHA-256. */
function fakeRelease(dir) {
  const stage = join(dir, 'stage');
  mkdirSync(stage);
  writeFileSync(join(stage, 'actionlint'), '#!/bin/sh\necho "fake actionlint $*"\n');
  chmodSync(join(stage, 'actionlint'), 0o755);
  const tarball = join(dir, 'release.tar.gz');
  const packed = spawnSync('tar', ['-czf', tarball, '-C', stage, 'actionlint']);
  assert.equal(packed.status, 0);
  return { tarball, sha: createHash('sha256').update(readFileSync(tarball)).digest('hex') };
}

/**
 * A PATH holding only the tools the install step calls, a fake `curl`, and a fake `shellcheck` if
 * asked. The fake `curl` records the URL and serves the tarball built above, or exits 22, curl's
 * code for an HTTP error such as a 504, when `curlFails` is set.
 */
function toolbox(dir, { tarball, shellcheck, curlFails = false }) {
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  for (const tool of ['tar', 'gzip', 'sha256sum', 'cp', 'mkdir']) symlinkSync(which(tool), join(bin, tool));
  // `curl ... -o <file> <url>`: the URL is the last bare word. The numbers after `--retry` and the
  // like are bare words too, and are overwritten by the URL that follows them.
  writeFileSync(
    join(bin, 'curl'),
    `#!${BASH}\nout=""; url=""\nwhile [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; -*) ;; *) url="$1" ;; esac; shift; done\n` +
      `printf '%s\\n' "$url" > '${join(dir, 'curl-url')}'\n` +
      (curlFails ? 'echo "curl: (22) The requested URL returned error: 504" >&2\nexit 22\n' : `cp '${tarball}' "$out"\n`),
  );
  chmodSync(join(bin, 'curl'), 0o755);
  if (shellcheck) {
    writeFileSync(join(bin, 'shellcheck'), `#!${BASH}\necho "ShellCheck fake"\n`);
    chmodSync(join(bin, 'shellcheck'), 0o755);
  }
  return bin;
}

/**
 * Run the install step. `cached` puts a file where the cache restores to first: `'release'` the
 * release tarball itself, `'tampered'` other bytes under its name. `curlFails` makes every download
 * fail as GitHub's release downloads did on 2026-11-08.
 */
function install({ sha, shellcheck = true, cached, curlFails = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'actionlint-pinned-'));
  const release = fakeRelease(dir);
  const temp = join(dir, 'runner-temp');
  mkdirSync(temp);
  const output = join(dir, 'github-output');
  writeFileSync(output, '');
  if (cached !== undefined) {
    const cacheDir = join(temp, 'actionlint-cache');
    mkdirSync(cacheDir);
    const target = join(cacheDir, 'actionlint_1.7.12_linux_amd64.tar.gz');
    if (cached === 'release') writeFileSync(target, readFileSync(release.tarball));
    else writeFileSync(target, 'not the release\n');
  }
  const bin = toolbox(dir, { tarball: release.tarball, shellcheck, curlFails });
  const result = spawnSync(BASH, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', runScript(actionSteps().text, INSTALL)], {
    encoding: 'utf8',
    env: { PATH: bin, RUNNER_TEMP: temp, GITHUB_OUTPUT: output, ACTIONLINT_VERSION: '1.7.12', ACTIONLINT_SHA256: sha ?? release.sha },
  });
  const url = existsSync(join(dir, 'curl-url')) ? readFileSync(join(dir, 'curl-url'), 'utf8').trim() : '';
  const installed = existsSync(join(temp, 'actionlint'));
  const downloaded = url !== '';
  const outputs = readFileSync(output, 'utf8');
  rmSync(dir, { recursive: true, force: true });
  return { code: result.status, output: `${result.stdout}${result.stderr}`, url, installed, downloaded, outputs, temp };
}

test('the matching hash installs actionlint from the release URL for that version, and names its path', () => {
  const run = install();
  assert.equal(run.code, 0, run.output);
  assert.equal(run.url, 'https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz');
  assert.equal(run.installed, true);
  assert.match(run.output, /fake actionlint --version/);
  assert.equal(run.outputs, `path=${join(run.temp, 'actionlint')}\n`);
});

test('a hash that does not match fails the step before anything is unpacked', () => {
  const run = install({ sha: '0'.repeat(64) });
  assert.notEqual(run.code, 0, run.output);
  assert.match(run.output, /FAILED/);
  assert.equal(run.installed, false, 'an unverified binary was unpacked');
  assert.equal(run.outputs, '', 'a failed install names no path');
});

test('a runner without shellcheck fails the step rather than linting without the shell checks', () => {
  const run = install({ shellcheck: false });
  assert.notEqual(run.code, 0, run.output);
  assert.equal(run.outputs, '');
});

test('a cached release whose hash matches installs with no download, so a release outage cannot fail it', () => {
  const run = install({ cached: 'release', curlFails: true });
  assert.equal(run.code, 0, run.output);
  assert.equal(run.downloaded, false, 'the release was downloaded although the cache held it');
  assert.equal(run.installed, true);
  assert.match(run.output, /the cached release matches the pinned SHA-256/);
});

test('a cached file whose hash does not match is downloaded again, and the download is checked', () => {
  const run = install({ cached: 'tampered' });
  assert.equal(run.code, 0, run.output);
  assert.match(run.output, /::warning::the cached actionlint release does not match the pinned SHA-256/);
  assert.equal(run.url, 'https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz');
  assert.equal(run.installed, true);
});

test('a cached release is checked against the pinned hash too, and a mismatch installs nothing', () => {
  const run = install({ cached: 'release', sha: '0'.repeat(64) });
  assert.notEqual(run.code, 0, run.output);
  assert.equal(run.installed, false, 'an unverified binary was unpacked');
});

test('with nothing cached, a failed download fails the step and installs nothing', () => {
  const run = install({ curlFails: true });
  assert.notEqual(run.code, 0, run.output);
  assert.equal(run.downloaded, true);
  assert.equal(run.installed, false);
});


// ---------------------------------------------------------------------------
// The lint step, run
// ---------------------------------------------------------------------------

function lint(name, { workflows, exit = 0 }) {
  const dir = mkdtempSync(join(tmpdir(), 'actionlint-lint-'));
  const repo = join(dir, 'repo');
  const temp = join(dir, 'runner-temp');
  mkdirSync(join(repo, WORKFLOWS), { recursive: true });
  mkdirSync(temp);
  const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  git('init', '--quiet');
  for (const file of workflows) writeFileSync(join(repo, WORKFLOWS, file), 'on: push\n');
  writeFileSync(join(repo, WORKFLOWS, 'untracked.yml'), 'on: push\n');
  if (workflows.length > 0) git('add', ...workflows.map((file) => `${WORKFLOWS}/${file}`));
  writeFileSync(join(temp, 'actionlint'), `#!${BASH}\nprintf '%s\\n' "$@" > '${join(dir, 'argv')}'\nexit ${exit}\n`);
  chmodSync(join(temp, 'actionlint'), 0o755);
  const result = spawnSync(BASH, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', runScript(actionlintJob(name).text, LINT)], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, RUNNER_TEMP: temp },
  });
  const argv = existsSync(join(dir, 'argv')) ? readFileSync(join(dir, 'argv'), 'utf8').trim().split('\n') : null;
  rmSync(dir, { recursive: true, force: true });
  return { code: result.status, output: `${result.stdout}${result.stderr}`, argv };
}

for (const name of FILES) {
  test(`${name}: actionlint is handed every tracked workflow file, and nothing untracked`, () => {
    const run = lint(name, { workflows: ['a.yml', 'b.yaml'] });
    assert.equal(run.code, 0, run.output);
    assert.deepEqual(run.argv, ['-color', `${WORKFLOWS}/a.yml`, `${WORKFLOWS}/b.yaml`]);
    assert.match(run.output, /actionlint clean over 2 workflow file\(s\)\./);
  });

  test(`${name}: actionlint's own exit status decides the job`, () => {
    const run = lint(name, { workflows: ['a.yml'], exit: 1 });
    assert.equal(run.code, 1, run.output);
    assert.doesNotMatch(run.output, /actionlint clean/);
  });

  test(`${name}: a tree with no tracked workflow file fails rather than reporting clean over nothing`, () => {
    const run = lint(name, { workflows: [] });
    assert.equal(run.code, 1, run.output);
    assert.equal(run.argv, null, 'actionlint was run over nothing');
    assert.match(run.output, /::error::no workflow file found under \.github\/workflows\//);
  });
}
