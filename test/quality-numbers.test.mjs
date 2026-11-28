// `scripts/quality-numbers.mjs`: the "Current numbers" sections of a library's two quality pages,
// `testing-and-quality.md` and `performance.md`, filled at release from what that release's own run
// measured. `measure` runs in the `version` job, after the gates, and writes what the run measured
// (coverage, the floors, the weekly mutation run the gate read, the benchmark readings) to one
// directory, kept as an artifact. `fill` runs in the job that cuts the GitHub release, just before
// the caller's pack-docs command, and writes those numbers into the pages of that job's checkout.
//
// The rules these tests hold it to: a number on a page is one this run measured, or it is left out
// with the reason written beside it; a page with nothing measured for it keeps its placeholder and
// the log says why; a page whose section holds anything but the placeholder is never touched; and
// neither command can fail a release.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { MAX_PAYLOAD_BYTES, PLACEHOLDER, cell, decodePayload, fillPage, main, measure, payloadOf, renderPerformance, renderTesting } from '../scripts/quality-numbers.mjs';
import { parseWorkflow } from './workflow-reader.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const FIXTURES = join(HERE, 'fixtures/quality-numbers');
const COMMIT = '1111111111111111111111111111111111111111';
const NOW = Date.parse('2026-11-27T10:00:00Z');

const ENV = {
  GITHUB_SHA: COMMIT,
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_REPOSITORY: 'example/lib',
  GITHUB_RUN_ID: '9001',
  RUNNER_ENVIRONMENT: 'github-hosted',
  RUNNER_OS: 'Linux',
  RUNNER_ARCH: 'X64',
  ImageOS: 'ubuntu24',
  ImageVersion: '20261120.1',
};
const MACHINE = { cpus: () => [{ model: 'Example CPU 3000' }, {}, {}, {}], nodeVersion: 'v22.20.0' };

/** A copy of the fixture repository, so a test can change it. */
function copyRepo() {
  const root = mkdtempSync(join(tmpdir(), 'quality-numbers-'));
  const repo = join(root, 'repo');
  cpSync(join(FIXTURES, 'repo'), repo, { recursive: true });
  return { root, repo };
}

/**
 * Run `measure` over a copy of the fixture repository, as the workflow does, and return what it
 * recorded and the payload it wrote to `GITHUB_OUTPUT` (`out`).
 */
async function measured({ coverageRun = '0', benchmarksOn = 'true', bench = join(FIXTURES, 'bench'), mutation = join(FIXTURES, 'mutation-gate.json'), change } = {}) {
  const { root, repo } = copyRepo();
  if (change) change(repo);
  const output = join(root, 'github-output');
  const lines = [];
  const argv = ['measure', '--repo', repo, '--coverage-run', coverageRun, '--benchmarks-on', benchmarksOn, '--benchmarks', bench, '--mutation', mutation];
  const code = await main(argv, { env: { ...ENV, GITHUB_OUTPUT: output }, now: NOW, ...MACHINE, out: (s) => lines.push(s) });
  const written = existsSync(output) ? readFileSync(output, 'utf8') : '';
  const match = /^quality-numbers-b64=(\S*)\n$/.exec(written);
  assert.ok(match, `measure writes exactly one output line: ${JSON.stringify(written)}`);
  const { numbers } = measure({ repo, coverageRun, benchmarksOn, benchmarks: bench, mutation }, { env: ENV, now: NOW, ...MACHINE });
  return { code, out: match[1], repo, root, numbers, log: lines.join('') };
}

/** Run `fill` over `repo` from the payload `encoded`, as the workflow hands it over. */
async function filled(repo, encoded, extra = []) {
  const lines = [];
  const summary = join(dirname(repo), 'summary.md');
  const code = await main(['fill', '--repo', repo, ...extra], { env: { GITHUB_STEP_SUMMARY: summary, QUALITY_NUMBERS_B64: encoded }, out: (s) => lines.push(s) });
  const page = (name) => readFileSync(join(repo, 'docs-content', `${name}.md`), 'utf8');
  return {
    code,
    log: lines.join(''),
    summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '',
    testing: page('testing-and-quality'),
    performance: page('performance'),
  };
}

const original = (name) => readFileSync(join(FIXTURES, 'repo/docs-content', `${name}.md`), 'utf8');

// -- measure ---------------------------------------------------------------------------------------

test('measure records the coverage totals, the floors, the mutation run the gate read, and where and when it ran', async () => {
  const { code, numbers } = await measured();
  assert.equal(code, 0);
  assert.equal(numbers.schema, 1);
  assert.deepEqual(numbers.package, { name: '@cosyte/example', version: '0.1.3' });
  assert.equal(numbers.commit, COMMIT);
  assert.equal(numbers.measuredAt, '2026-11-27T10:00:00.000Z');
  assert.equal(numbers.run, 'https://github.com/example/lib/actions/runs/9001');
  assert.deepEqual(numbers.machine, {
    environment: 'github-hosted',
    os: 'Linux',
    arch: 'X64',
    image: 'ubuntu24',
    imageVersion: '20261120.1',
    cpu: 'Example CPU 3000',
    logicalCpus: 4,
    node: 'v22.20.0',
  });
  assert.deepEqual(numbers.coverage, {
    status: 'measured',
    command: 'pnpm run test:coverage',
    totals: {
      lines: { covered: 1188, total: 1200 },
      branches: { covered: 582, total: 600 },
      functions: { covered: 140, total: 140 },
      statements: { covered: 1236, total: 1250 },
    },
  });
  assert.deepEqual(numbers.floors, {
    status: 'read',
    coverage: { lines: 97.5, branches: 95, functions: 100, statements: 97.5 },
    mutation: 81.25,
  });
  assert.deepEqual(numbers.mutation, {
    status: 'read',
    run: { url: 'https://github.com/example/lib/actions/runs/42', finishedAt: '2026-11-25T04:30:00Z', conclusion: 'success' },
  });
});

test('measure renders each reading the benchmarks gate wrote, and names the files it could not read', async () => {
  const { numbers, out } = await measured();
  assert.equal(numbers.benchmarks.status, 'measured');
  assert.equal(numbers.benchmarks.scalingGate, 'passed');
  assert.deepEqual(numbers.benchmarks.readings, ['parse.bench.json']);
  assert.deepEqual(numbers.benchmarks.unreadable, ['broken.bench.json']);
  const payload = decodePayload(out);
  assert.equal(payload.commit, COMMIT);
  assert.equal(payload.version, '0.1.3');
  assert.deepEqual(Object.keys(payload.pages), ['testing-and-quality.md', 'performance.md']);
  assert.match(payload.pages['performance.md'].body, /^### example parse$/m);
  assert.doesNotMatch(payload.pages['performance.md'].body, /compare/, 'a comparison is not a reading');
});

test('a payload too large to hand between jobs drops the performance section, saying why, and keeps the testing one', async () => {
  const { numbers } = await measured();
  const doc = JSON.parse(readFileSync(join(FIXTURES, 'bench/parse.bench.json'), 'utf8'));
  const big = { ...doc, reading: { ...doc.reading, cases: Array.from({ length: 2000 }, (_, i) => ({ ...doc.reading.cases[0], size: `size ${i}` })) } };
  const { payload, encoded } = payloadOf(numbers, [big]);
  assert.ok(encoded.length <= MAX_PAYLOAD_BYTES);
  assert.match(payload.pages['performance.md'].reason, /^its section rendered to \d+ KiB, more than this release hands between its jobs$/);
  assert.equal(typeof payload.pages['testing-and-quality.md'].body, 'string');
  assert.ok(MAX_PAYLOAD_BYTES < 128 * 1024, 'under the kernel bound on one environment string');
});

test('measure writes a reason, never a number, for each thing this run did not measure', async () => {
  const noScript = await measured({ coverageRun: 'skipped' });
  assert.deepEqual(noScript.numbers.coverage, { status: 'not-measured', reason: 'package.json has no test:coverage script' });

  const failed = await measured({ coverageRun: '1' });
  assert.deepEqual(failed.numbers.coverage, { status: 'not-measured', reason: 'the coverage run (`pnpm run test:coverage`) exited with status 1' });

  // 124 is `timeout` stopping the run at its bound, 137 is its kill after the grace period: both are
  // the bound, never "exited with status".
  for (const status of ['124', '137']) {
    const stopped = await measured({ coverageRun: status });
    assert.deepEqual(stopped.numbers.coverage, { status: 'not-measured', reason: 'the coverage run (`pnpm run test:coverage`) did not finish inside its 15 minute bound' }, status);
  }

  const noSummary = await measured({ change: (repo) => rmSync(join(repo, 'coverage'), { recursive: true }) });
  assert.deepEqual(noSummary.numbers.coverage, { status: 'not-measured', reason: 'the coverage run left no coverage/coverage-summary.json' });

  const badSummary = await measured({ change: (repo) => writeFileSync(join(repo, 'coverage/coverage-summary.json'), '{"total":{"lines":{"covered":"many"}}}') });
  assert.deepEqual(badSummary.numbers.coverage, { status: 'not-measured', reason: 'coverage/coverage-summary.json holds no total this can read' });

  const off = await measured({ benchmarksOn: 'false' });
  assert.deepEqual(off.numbers.benchmarks, { status: 'not-measured', reason: 'run-benchmarks is off, so no benchmark ran in this release run' });

  const empty = mkdtempSync(join(tmpdir(), 'quality-numbers-bench-'));
  const noSuite = await measured({ bench: empty });
  assert.deepEqual(noSuite.numbers.benchmarks, {
    status: 'not-measured',
    reason: 'the benchmarks gate ran no bench suite, so only the scaling gate ran, and it yields no number',
  });

  const noRecord = await measured({ mutation: join(empty, 'absent.json') });
  assert.deepEqual(noRecord.numbers.mutation, { status: 'not-measured', reason: 'the mutation gate left no record of the run it read' });

  const skipped = join(empty, 'skip.json');
  writeFileSync(skipped, JSON.stringify({ verdict: 'skip', message: 'example/lib has no .github/workflows/weekly-mutation.yml, so it has not adopted the weekly mutation run', run: null }));
  const notAdopted = await measured({ mutation: skipped });
  assert.deepEqual(notAdopted.numbers.mutation, { status: 'not-measured', reason: 'example/lib has no .github/workflows/weekly-mutation.yml, so it has not adopted the weekly mutation run' });

  const noFloor = await measured({ change: (repo) => rmSync(join(repo, 'quality-floor.json')) });
  assert.deepEqual(noFloor.numbers.floors, { status: 'not-read', reason: 'the package has no quality-floor.json' });
});

test('measure never fails the release: a tree with nothing in it still writes its reasons and exits 0', async () => {
  const { code, numbers, log } = await measured({ change: (repo) => rmSync(repo, { recursive: true }) });
  assert.equal(code, 0, log);
  assert.equal(numbers.package, null);
  assert.equal(numbers.coverage.status, 'not-measured');
  assert.equal(numbers.floors.status, 'not-read');
});

// -- fill ------------------------------------------------------------------------------------------

test('fill writes both sections from this run, and leaves every other line of each page as it was', async () => {
  const { repo, out } = await measured();
  const result = await filled(repo, out, ['--expect-commit', COMMIT, '--expect-version', '0.1.3']);
  assert.equal(result.code, 0, result.log);
  assert.match(result.log, /^quality numbers: filled docs-content\/testing-and-quality\.md from this run's measurements$/m);
  assert.match(result.log, /^quality numbers: filled docs-content\/performance\.md from this run's measurements$/m);
  assert.match(result.summary, /^### Quality pages$/m);

  for (const [name, page] of [['testing-and-quality', result.testing], ['performance', result.performance]]) {
    const before = original(name);
    const head = before.slice(0, before.indexOf('## Current numbers') + '## Current numbers'.length);
    assert.ok(page.startsWith(head), `${name}: everything above the section is unchanged`);
    assert.ok(!page.replace(/\s+/g, ' ').includes(PLACEHOLDER), `${name}: the placeholder is gone`);
  }
  assert.ok(result.performance.endsWith('## Run the benchmarks yourself\n\n```bash\npnpm bench:reading\n```\n'), 'the section after it is kept');
});

test('the testing page carries the method, the machine, the date, the commit and the run beside each number', async () => {
  const { repo, out } = await measured();
  const { testing } = await filled(repo, out);
  const section = testing.slice(testing.indexOf('## Current numbers'));
  for (const line of [
    'Measured for version 0.1.3 at commit `1111111` on 2026-11-27, in [the release run](https://github.com/example/lib/actions/runs/9001) that published it, on a GitHub-hosted runner: Linux X64, image ubuntu24 20261120.1, Example CPU 3000 with 4 logical CPUs, Node.js v22.20.0.',
    '### Coverage',
    "The package's own test suite with v8 coverage over `src/`, run once in the release run by `pnpm run test:coverage`. The floor is the lowest coverage the package's checks accept, read from `quality-floor.json` at the same commit.",
    '| Measure | Covered | Total | Coverage | Floor |',
    '| Lines | 1,188 | 1,200 | 99.00% | 97.5% |',
    '| Branches | 582 | 600 | 97.00% | 95% |',
    '| Functions | 140 | 140 | 100.00% | 100% |',
    '| Statements | 1,236 | 1,250 | 98.88% | 97.5% |',
    '### Mutation score',
    'No mutation run is part of a release: a full run takes hours, so it runs on a schedule instead, and the weekly run fails when the score falls below its floor. The floor in `quality-floor.json` at this commit is 81.25%. Before it published, the release read [the latest weekly mutation run](https://github.com/example/lib/actions/runs/42), which finished on 2026-11-25 and concluded success.',
  ]) {
    assert.ok(section.split('\n').includes(line), `missing line: ${line}\n---\n${section}`);
  }
});

test('the testing page says why a number is missing, and shows no number in its place', async () => {
  const empty = mkdtempSync(join(tmpdir(), 'quality-numbers-none-'));
  const { repo, out } = await measured({ coverageRun: '1', mutation: join(empty, 'absent.json') });
  const { testing } = await filled(repo, out);
  const section = testing.slice(testing.indexOf('## Current numbers'));
  assert.ok(section.includes('Not measured for this release: the coverage run (`pnpm run test:coverage`) exited with status 1.'), section);
  assert.ok(section.includes('The floor in `quality-floor.json` at this commit is lines 97.5%, branches 95%, functions 100% and statements 97.5%.'), section);
  assert.ok(section.includes('Not measured for this release: the mutation gate left no record of the run it read. The floor in `quality-floor.json` at this commit is 81.25%.'), section);
  assert.doesNotMatch(section, /99\.00%|1,188/);
});

test('the performance page carries the tool, the machine and the date of each reading, and escapes what a suite names', async () => {
  const { repo, out } = await measured();
  const { performance } = await filled(repo, out);
  const section = performance.slice(performance.indexOf('## Current numbers'), performance.indexOf('## Run the benchmarks yourself'));
  for (const line of [
    'Measured for version 0.1.3 at commit `1111111` on 2026-11-27, in [the release run](https://github.com/example/lib/actions/runs/9001) that published it. Each reading below was taken in that run by `@cosyte/bench` (`cosyte-bench run`) against the built entry, in fresh Node.js processes, after the scaling gate (`pnpm test:perf`) passed. A reading is one run on one machine, not a bound.',
    '### example parse',
    '`bench/parse.bench.mjs` against `dist/index.mjs`, by `@cosyte/bench` 0.1.6 on 2026-11-27: 5 fresh processes for each case, on a GitHub-hosted runner (github-actions-ubuntu24-x64, image ubuntu24 20261120.1), Example CPU 3000 with 4 logical CPUs, Node.js v24.11.0.',
    '| Benchmark | Size | Input | Per call | Throughput | p50 | p95 | p99 | Allocated per call | Peak heap |',
    '| parse | 1 KiB | 1.0 KiB | 12.50 us | 78.13 MiB/s | 12.00 us | 15.50 us | not measured: too few calls | 6.0 KiB | 20.0 KiB |',
    '| parse \\| write | 4 MiB | no byte count | not measured: warmup-unstable | not measured: warmup-unstable | not measured: not asked for | not measured: not asked for | not measured: not asked for | not measured: allocation-fell | not measured: not asked for |',
    'Not measured in this reading: write at 4 MiB (timing): the measuring process exited with code 1.',
    'Cold import of `dist/index.mjs`: a median of 7.500 ms, 6.250 ms above an empty module, loading 3 files of 150.0 KiB (40.0 KiB gzipped).',
  ]) {
    assert.ok(section.split('\n').includes(line), `missing line: ${line}\n---\n${section}`);
  }
});

test('a page with nothing measured for it keeps its placeholder, and the log says why', async () => {
  const { repo, out } = await measured({ benchmarksOn: 'false' });
  const result = await filled(repo, out);
  assert.equal(result.code, 0);
  assert.equal(result.performance, original('performance'));
  assert.match(result.log, /^quality numbers: left the placeholder in docs-content\/performance\.md: run-benchmarks is off, so no benchmark ran in this release run$/m);
  assert.notEqual(result.testing, original('testing-and-quality'));
});

test('fill writes into the docs directory it is given', async () => {
  const { repo, out } = await measured();
  const { renameSync } = await import('node:fs');
  mkdirSync(join(repo, 'site'));
  renameSync(join(repo, 'docs-content'), join(repo, 'site/docs'));
  const lines = [];
  const code = await main(['fill', '--repo', repo, '--docs-dir', 'site/docs'], { env: { QUALITY_NUMBERS_B64: out }, out: (s) => lines.push(s) });
  assert.equal(code, 0);
  assert.match(lines.join(''), /^quality numbers: filled site\/docs\/testing-and-quality\.md from this run's measurements$/m);
  assert.ok(!readFileSync(join(repo, 'site/docs/testing-and-quality.md'), 'utf8').replace(/\s+/g, ' ').includes(PLACEHOLDER));
});

test('a payload that cannot be decoded is no numbers, not a failure', async () => {
  const { repo } = copyRepo();
  const result = await filled(repo, 'not base64 json');
  assert.equal(result.code, 0);
  assert.equal(result.testing, original('testing-and-quality'));
  assert.match(result.log, /left the placeholder in docs-content\/testing-and-quality\.md: no numbers measured in this run reached this job/);
});

test('with no numbers from this run, both pages keep their placeholder and the reason given is printed', async () => {
  const { repo } = copyRepo();
  const result = await filled(repo, '', ['--absent', 'this run published nothing, so it measured nothing']);
  assert.equal(result.code, 0);
  assert.equal(result.testing, original('testing-and-quality'));
  assert.equal(result.performance, original('performance'));
  assert.match(result.log, /^quality numbers: left the placeholder in docs-content\/testing-and-quality\.md: this run published nothing, so it measured nothing$/m);
});

test('numbers measured at another commit or for another version are not carried over', async () => {
  const { repo, out } = await measured();
  const commit = await filled(repo, out, ['--expect-commit', '2'.repeat(40)]);
  assert.equal(commit.testing, original('testing-and-quality'));
  assert.match(commit.log, /left the placeholder in docs-content\/testing-and-quality\.md: the numbers were measured at commit 1111111, not at 2222222, the commit being released/);
  const version = await filled(repo, out, ['--expect-version', '0.1.4']);
  assert.equal(version.performance, original('performance'));
  assert.match(version.log, /the numbers were measured for version 0\.1\.3, not for 0\.1\.4, the version being released/);
});

test('a caller with no quality pages, or a section that holds more than the placeholder, is left alone and not failed', async () => {
  const { repo, out } = await measured();
  const typed = join(repo, 'docs-content/testing-and-quality.md');
  writeFileSync(typed, `${original('testing-and-quality').trimEnd()}\n\nA typed sentence.\n`);
  rmSync(join(repo, 'docs-content/performance.md'));
  const result = await filled2(repo, out);
  assert.equal(result.code, 0, result.log);
  assert.equal(readFileSync(typed, 'utf8'), `${original('testing-and-quality').trimEnd()}\n\nA typed sentence.\n`);
  assert.match(result.log, /left docs-content\/testing-and-quality\.md as it is: its "## Current numbers" section holds something other than the placeholder/);
  assert.match(result.log, /^quality numbers: no docs-content\/performance\.md, so there is no performance page to fill$/m);

  rmSync(join(repo, 'docs-content'), { recursive: true });
  const none = await filled2(repo, out);
  assert.equal(none.code, 0);
  assert.match(none.log, /^quality numbers: no docs-content\/testing-and-quality\.md, so there is no testing and quality page to fill$/m);
});

/** `fill` where the pages may not exist, so nothing is read back. */
async function filled2(repo, encoded) {
  const lines = [];
  const code = await main(['fill', '--repo', repo], { env: { QUALITY_NUMBERS_B64: encoded }, out: (s) => lines.push(s) });
  return { code, log: lines.join('') };
}

test('fill and measure answer a command line they cannot use with 2, which the workflow turns into a warning', async () => {
  for (const argv of [[], ['nonsense'], ['fill', '--repo'], ['fill', '--numbers', 'x'], ['measure', '--repo', '.', '--coverage-run', 'soon', '--benchmarks-on', 'true']]) {
    assert.equal(await main(argv, { env: {}, out: () => {} }), 2, JSON.stringify(argv));
  }
});

test('fillPage replaces only the placeholder, however it wraps, up to the next heading of level one or two', () => {
  const page = `# T\n\n## Current numbers\n\n${PLACEHOLDER.replace('at each', 'at\neach')}\n\n### Kept inside\n`;
  assert.throws(() => fillPage(page, 'Body.'), /holds something other than the placeholder/);
  const plain = `# T\n\n## Current numbers\n\n${PLACEHOLDER.replace('at each', 'at\neach')}\n\n## Next\n\nText.\n`;
  assert.equal(fillPage(plain, 'Body.\n'), '# T\n\n## Current numbers\n\nBody.\n\n## Next\n\nText.\n');
  assert.equal(fillPage(`## Current numbers\n${PLACEHOLDER}\n`, 'Body.'), '## Current numbers\n\nBody.\n');
  assert.throws(() => fillPage('# T\n', 'Body.'), /has no "## Current numbers" section/);
});

test('a value a suite or a runner names cannot open MDX or end a table cell', () => {
  assert.equal(cell('a|b {c} <d> \\e'), 'a\\|b \\{c\\} \\<d\\> \\\\e');
  // A line break would end a table row, or start a line MDX reads as an import.
  assert.equal(cell('one\nimport x from "y"\r\nthree|four'), 'one import x from "y" three\\|four');
  const multiLine = renderTesting({ ...BASE_NUMBERS, mutation: { status: 'not-measured', reason: 'first line\nimport x from "y"' } });
  assert.ok(!multiLine.split('\n').some((line) => line.startsWith('import')), multiLine);
  assert.ok(multiLine.includes('Not measured for this release: first line import x from "y".'), multiLine);
  const doc = JSON.parse(readFileSync(join(FIXTURES, 'bench/parse.bench.json'), 'utf8'));
  doc.suite.name = '<script>{x}</script>';
  doc.environment.cpuModel = 'CPU | {1}';
  const body = renderPerformance({ ...BASE_NUMBERS, benchmarks: { status: 'measured', scalingGate: 'passed', readings: ['a.json'], unreadable: [] } }, [doc]);
  for (const raw of ['<script>', '{x}', 'CPU | {1}']) assert.ok(!body.includes(raw), `${raw} reaches the page unescaped`);
  assert.ok(body.split('\n').includes('### \\<script\\>\\{x\\}\\</script\\>'), body);
  assert.ok(body.includes('CPU \\| \\{1\\}'), body);
});

const BASE_NUMBERS = {
  schema: 1,
  package: { name: '@cosyte/example', version: '0.1.3' },
  commit: COMMIT,
  measuredAt: '2026-11-27T10:00:00.000Z',
  run: null,
  machine: { environment: null, os: null, arch: null, image: null, imageVersion: null, cpu: null, logicalCpus: null, node: 'v22.20.0' },
  coverage: { status: 'not-measured', reason: 'package.json has no test:coverage script' },
  floors: { status: 'not-read', reason: 'the package has no quality-floor.json' },
  mutation: { status: 'not-measured', reason: 'the mutation gate left no record of the run it read' },
  benchmarks: { status: 'not-measured', reason: 'run-benchmarks is off, so no benchmark ran in this release run' },
};

test('a run link that could end a Markdown link is not written as one', () => {
  const body = renderTesting({ ...BASE_NUMBERS, run: 'https://example.test/runs/1) [x](https://example.test' });
  assert.ok(body.includes(', in the release run that published it'), body);
  assert.doesNotMatch(body, /\]\(/);
});

test('with no run link and no runner details, the testing page says only what it knows', () => {
  const body = renderTesting(BASE_NUMBERS);
  assert.ok(body.startsWith('Measured for version 0.1.3 at commit `1111111` on 2026-11-27, in the release run that published it, on Node.js v22.20.0.\n'), body);
  assert.doesNotMatch(body, /\d+(\.\d+)?%/);
});

// -- the mutation gate's record ----------------------------------------------------------------------

test('the mutation gate writes the run it judged where MUTATION_GATE_RECORD points, and its verdict is unchanged', async () => {
  const { main: gate } = await import('../scripts/mutation-gate.mjs');
  const root = mkdtempSync(join(tmpdir(), 'quality-numbers-gate-'));
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  writeFileSync(join(root, '.github/workflows/weekly-mutation.yml'), 'name: Weekly mutation\n');
  const run = { id: 42, html_url: 'https://github.com/example/lib/actions/runs/42', status: 'completed', conclusion: 'success', updated_at: '2026-11-25T04:30:00Z' };
  const fetchImpl = async (url) =>
    new Response(JSON.stringify(String(url).includes('/runs') ? { workflow_runs: [run] } : { default_branch: 'main' }), { status: 200 });
  const record = join(root, 'record.json');
  const code = await gate(['--repo', root, '--workflow', 'weekly-mutation.yml', '--max-age-days', '8'], {
    env: { GITHUB_REPOSITORY: 'example/lib', GITHUB_API_URL: 'https://api.example.test', GH_TOKEN: 't', MUTATION_GATE_RECORD: record },
    fetchImpl,
    now: Date.parse('2026-11-27T04:30:00Z'),
    out: () => {},
  });
  assert.equal(code, 0);
  const written = JSON.parse(readFileSync(record, 'utf8'));
  assert.equal(written.verdict, 'pass');
  assert.deepEqual(written.run, { url: run.html_url, finishedAt: run.updated_at, conclusion: 'success' });

  const unwritable = await gate(['--repo', root, '--workflow', 'weekly-mutation.yml', '--max-age-days', '8'], {
    env: { GITHUB_REPOSITORY: 'example/lib', GITHUB_API_URL: 'https://api.example.test', GH_TOKEN: 't', MUTATION_GATE_RECORD: join(root, 'no/such/dir/record.json') },
    fetchImpl,
    now: Date.parse('2026-11-27T04:30:00Z'),
    out: () => {},
  });
  assert.equal(unwritable, 0, 'a record that cannot be written never changes the verdict');
});

// -- the wiring in release.yml -----------------------------------------------------------------------

const TEXT = readFileSync(join(REPO, '.github/workflows/release.yml'), 'utf8');
const WORKFLOW = parseWorkflow(TEXT);
const VERSION = WORKFLOW.byId.version;
const RELEASE = WORKFLOW.byId.release;
const FINALIZE = WORKFLOW.byId.finalize;
const OWES_A_PUBLISH = "${{ steps.notes.outputs.is-release == 'true' && steps.promoted.outputs.live != 'true' }}";
const MEASURE = 'Measure the numbers for the quality pages';
const DIRECT = 'Publish the GitHub release + dispatch docs rebuild';
const PROMOTED = 'Publish the GitHub release + dispatch docs rebuild, once the staged version is live';
const LATE = 'Publish the GitHub release + dispatch docs rebuild, for a version promoted after its run';

const indexOf = (job, label) => {
  const at = job.steps.findIndex((step) => step.label === label);
  assert.notEqual(at, -1, `${job.id} has no step ${JSON.stringify(label)}`);
  return at;
};
const stepOf = (job, label) => job.steps[indexOf(job, label)];

test('the version job measures after every gate and before the Version PR step, and hands the result on as a job output', () => {
  const at = indexOf(VERSION, MEASURE);
  assert.ok(at > indexOf(VERSION, 'Release gate, the docs samples against the packed tarball'));
  assert.ok(at > indexOf(VERSION, 'Keep the release benchmarks'));
  assert.ok(at < indexOf(VERSION, 'Create or refresh the "Version Packages" pull request'));
  const step = stepOf(VERSION, MEASURE);
  assert.equal(step.fields.id, 'quality');
  assert.equal(step.fields.if, OWES_A_PUBLISH);
  // It cannot fail the job by construction, so it needs no `continue-on-error`, which no step uses.
  assert.equal('continue-on-error' in step.fields, false);
  assert.equal('timeout-minutes' in step.fields, false, 'a step timeout is a failure; `timeout` bounds the coverage run instead');
  assert.deepEqual(step.env, { RUN_BENCHMARKS: '${{ inputs.run-benchmarks }}' });
  assert.equal(VERSION.blocks.outputs['quality-numbers-b64'], '${{ steps.quality.outputs.quality-numbers-b64 }}');
  // The version job's bound grew by exactly the coverage run's own bound, so the gates keep theirs.
  assert.equal(VERSION.keys['timeout-minutes'], '75');
});

test('the mutation gate records the run it read for the testing page', () => {
  const step = stepOf(VERSION, 'Release gate, the latest weekly mutation result');
  assert.equal(step.env.MUTATION_GATE_RECORD, '${{ runner.temp }}/mutation-gate.json');
});

test('each release step fills the pages after the publish and just before the caller packs the docs, and a fill that fails only warns', () => {
  for (const [job, label, commit, version] of [
    [RELEASE, PROMOTED, '"$GITHUB_SHA"', '"$PROMOTED_VERSION"'],
    [RELEASE, DIRECT, '"$GITHUB_SHA"', '"$version"'],
    [FINALIZE, LATE, '"$FINALIZE_SHA"', '"$FINALIZE_VERSION"'],
  ]) {
    const step = stepOf(job, label);
    const body = step.body;
    const fill = body.indexOf('scripts/quality-numbers.mjs fill');
    const pack = body.indexOf('bash -c "$PACK_DOCS_CMD"');
    assert.ok(fill !== -1 && pack !== -1 && fill < pack, `${label}: fill comes before the pack`);
    const call = body.slice(fill, pack);
    assert.ok(call.includes('fill --repo . --docs-dir "$DOCS_DIR"'), label);
    assert.equal(step.env.DOCS_DIR, '${{ inputs.docs-dir }}', `${label}: the caller's docs directory, through env`);
    assert.ok(call.includes(`--expect-commit ${commit}`), label);
    assert.ok(call.includes(`--expect-version ${version}`), label);
    assert.match(call, /\|\| echo "::warning title=Quality pages not filled::/, `${label}: a failed fill never fails the release`);
  }
  assert.ok(indexOf(RELEASE, PROMOTED) > indexOf(RELEASE, 'Publish to npm'));
  assert.ok(indexOf(RELEASE, DIRECT) > indexOf(RELEASE, 'Publish to npm'));
  for (const label of [PROMOTED, DIRECT]) {
    assert.equal(stepOf(RELEASE, label).env.QUALITY_NUMBERS_B64, '${{ needs.version.outputs.quality-numbers-b64 }}', label);
  }
  // `finalize` runs on a later run, which measured nothing: it is handed no numbers and says so.
  assert.equal(stepOf(FINALIZE, LATE).env.QUALITY_NUMBERS_B64, undefined);
  assert.ok(stepOf(FINALIZE, LATE).body.includes('--absent "this release was cut by a later run than the one that published it, and nothing is measured for it here"'));
});

test('the measuring step runs the coverage run only where the package has one, bounded, and never fails', () => {
  const step = stepOf(VERSION, MEASURE);
  const lines = step.body.split('\n');
  const at = lines.findIndex((line) => /^ {8}run: \|$/.test(line));
  const script = `${lines.slice(at + 1).map((line) => line.slice(10)).join('\n')}\n`;
  const bash = spawnSync('sh', ['-c', 'command -v bash'], { encoding: 'utf8' }).stdout.trim();
  const run = (scripts, { pnpmExit = 0, nodeExit = 0 } = {}) => {
    const root = mkdtempSync(join(tmpdir(), 'quality-numbers-step-'));
    const bin = join(root, 'bin');
    const cwd = join(root, 'work');
    for (const dir of [bin, cwd]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'x', scripts }));
    const calls = join(root, 'calls');
    for (const [name, exit] of [['pnpm', pnpmExit], ['node', nodeExit], ['timeout', null]]) {
      const body =
        name === 'timeout'
          ? `echo "timeout $1 $2" >> '${calls}'\nshift 2\nexec "$@"\n`
          : `echo "${name} $*" >> '${calls}'\n[ "$1" = "-e" ] && exec ${process.execPath} "$@"\nexit ${exit}\n`;
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}`);
      chmodSync(join(bin, name), 0o755);
    }
    // `-e`, as Actions runs a `shell: bash` step.
    const result = spawnSync(bash, ['-e', '-c', script], { cwd, env: { PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: '/t', RUN_BENCHMARKS: 'false' }, encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, calls: readFileSync(calls, 'utf8').trim().split('\n').filter((line) => !line.startsWith('node -e')) };
  };
  const measureCall = (status) =>
    `node .cosyte-release-tooling/scripts/quality-numbers.mjs measure --repo . --coverage-run ${status} --benchmarks-on false --benchmarks /t/release-benchmarks --mutation /t/mutation-gate.json`;
  // 840 seconds, then 30 more before the kill: 14.5 minutes at most, inside the 15 the page claims.
  const bounded = ['timeout --kill-after=30 840', 'pnpm run test:coverage'];
  const ok = run({ 'test:coverage': 'vitest run --coverage' });
  assert.deepEqual({ status: ok.status, calls: ok.calls }, { status: 0, calls: [...bounded, measureCall('0')] });
  const red = run({ 'test:coverage': 'vitest run --coverage' }, { pnpmExit: 1 });
  assert.deepEqual({ status: red.status, calls: red.calls }, { status: 0, calls: [...bounded, measureCall('1')] });
  const none = run({});
  assert.deepEqual({ status: none.status, calls: none.calls }, { status: 0, calls: [measureCall('skipped')] });
  const broken = run({}, { nodeExit: 3 });
  assert.equal(broken.status, 0, 'a measure that fails only warns');
  assert.match(broken.stdout, /^::warning title=Quality numbers not measured::quality-numbers\.mjs exited 3/m);
});
