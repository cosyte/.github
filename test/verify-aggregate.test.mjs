// `ci.yml`'s `checks` and `coverage` jobs, and `verify`, which reports the two under the check names a
// caller's ruleset requires.
//
// THE FAILURE THIS FILE REFUSES: a coverage run that fails, is canceled, runs out of time or never
// runs, while `verify` is green or skipped. Both of those satisfy a required context (README.md,
// "What a skipped required context does to a merge"), so the pull request would merge.
//
// The parse is line based, for the reason `test/ci-docs-content.test.mjs` gives.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CI = readFileSync(join(REPO, '.github/workflows/ci.yml'), 'utf8');

/** A job's lines, comments and blanks dropped. */
function job(id) {
  const lines = CI.split('\n');
  const at = lines.indexOf(`  ${id}:`);
  assert.notEqual(at, -1, `ci.yml has no job ${id}`);
  const rest = lines.slice(at + 1).filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
  const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/** The lines of a job above its steps. */
const preamble = (id) => job(id).slice(0, job(id).indexOf('    steps:'));

/** A job's steps, one string each. */
function steps(id) {
  const out = [];
  for (const line of job(id).slice(job(id).indexOf('    steps:') + 1)) {
    if (/^ {6}- /.test(line)) out.push(line);
    else out[out.length - 1] += `\n${line}`;
  }
  return out;
}

const MATRIX = [
  '    strategy:',
  '      fail-fast: false',
  '      matrix:',
  '        node: ${{ fromJSON(inputs.node-versions) }}',
  '        os: ${{ fromJSON(inputs.os) }}',
];

test('checks and coverage run on the whole matrix, on the system each leg names, with no condition', () => {
  for (const id of ['checks', 'coverage']) {
    assert.deepEqual(preamble(id), [
      ...MATRIX,
      '    runs-on: ${{ matrix.os }}',
      '    timeout-minutes: 30',
      '    defaults:',
      '      run:',
      '        working-directory: ${{ inputs.working-directory }}',
    ], id);
  }
});

test('the plain run is in checks, the coverage run is in coverage, and neither can be skipped or excused', () => {
  const commands = (id) => steps(id).filter((step) => /^ {6}- run: /.test(step)).map((step) => step.trim());
  assert.deepEqual(commands('checks'), [
    '- run: pnpm install --frozen-lockfile',
    '- run: pnpm typecheck',
    '- run: pnpm lint',
    '- run: pnpm format:check',
    '- run: pnpm test',
    '- run: pnpm build',
    '- run: pnpm attw',
  ]);
  assert.deepEqual(commands('coverage'), ['- run: pnpm install --frozen-lockfile', '- run: pnpm test:coverage']);
  assert.equal(job('coverage').some((line) => /\bif:|continue-on-error/.test(line)), false);
  assert.equal(job('checks').some((line) => /continue-on-error/.test(line)), false);
});

test('coverage sets up exactly as checks does', () => {
  const setup = (id) => steps(id).filter((step) => !step.includes('docs-content')).slice(0, 5);
  assert.equal(setup('checks')[4], '      - run: pnpm install --frozen-lockfile');
  assert.deepEqual(setup('coverage'), setup('checks'));
});

test('verify has the matrix that makes its check names, always runs, and waits for both jobs', () => {
  // No `name:`: the names callers require are the job id and the matrix values.
  assert.deepEqual(preamble('verify'), [
    '    needs: [checks, coverage]',
    '    if: ${{ always() }}',
    ...MATRIX,
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 5',
  ]);
  assert.equal(steps('verify').length, 1);
  assert.equal(job('verify').some((line) => /continue-on-error/.test(line)), false);
});

test('verify passes on two successes and on nothing else', () => {
  const [step] = steps('verify');
  assert.match(step, /^ {10}CHECKS: \$\{\{ needs\.checks\.result \}\}$/m);
  assert.match(step, /^ {10}COVERAGE: \$\{\{ needs\.coverage\.result \}\}$/m);
  assert.doesNotMatch(step, /^ {8}if:/m);
  const lines = step.split('\n');
  const script = lines.slice(lines.indexOf('        run: |') + 1).map((line) => line.slice(10)).join('\n');
  // The four results GitHub gives a needed job, and the empty string an unknown job id reads as.
  const results = ['success', 'failure', 'cancelled', 'skipped', ''];
  for (const checks of results) {
    for (const coverage of results) {
      const run = spawnSync('bash', ['-c', script], { env: { PATH: process.env.PATH, CHECKS: checks, COVERAGE: coverage }, encoding: 'utf8' });
      const green = checks === 'success' && coverage === 'success';
      assert.equal(run.status, green ? 0 : 1, `checks ${checks}, coverage ${coverage}: ${run.stdout}${run.stderr}`);
      assert.equal(run.stdout.includes('::error::'), !green);
    }
  }
});
