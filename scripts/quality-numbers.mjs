#!/usr/bin/env node
// @ts-check
//
// THE "Current numbers" SECTIONS OF A LIBRARY'S TWO QUALITY PAGES, FILLED AT RELEASE FROM WHAT THAT
// RELEASE'S OWN RUN MEASURED. In the repository each section holds only the shared placeholder (the
// docs-content check refuses anything else), because a number typed on a page describes the code it
// was measured on and every later change leaves it describing older code. The release fills them in
// the checkout it packs the docs from, so the docs archive attached to the GitHub release carries the
// numbers, and nothing is committed.
//
//   node quality-numbers.mjs measure --repo . --coverage-run <exit status | skipped>
//       --benchmarks-on <true | false> --benchmarks <dir> --mutation <file>
//   QUALITY_NUMBERS_B64=... node quality-numbers.mjs fill --repo . [--docs-dir docs-content]
//       [--expect-commit <sha>] [--expect-version <version>] [--absent <reason>]
//
// `measure` runs in the `version` job, after the pre-publish gates. It reads what that job measured:
// the coverage summary `pnpm run test:coverage` left (the step runs it just before), the floors in
// `quality-floor.json`, the weekly mutation run the mutation gate read (the gate's record), and the
// readings the benchmarks gate wrote. It renders each page's section there and writes the two, with
// the commit and the version they describe, as one base64 step output, `quality-numbers-b64`, which
// the job hands on as a job output: `RUNNER_TEMP` does not cross a job boundary, and the release
// notes cross it the same way. The payload is held under `MAX_PAYLOAD_BYTES`, because a step's
// environment variable is bounded by the kernel; a performance section past it is dropped, with the
// reason, rather than cut.
//
// `fill` runs in the job that cuts the GitHub release, just before the caller's pack-docs command,
// reads the payload from `QUALITY_NUMBERS_B64`, and writes each section into
// `<docs-dir>/testing-and-quality.md` and `<docs-dir>/performance.md`.
//
// THE RULES IT KEEPS.
//   - A number on a page is one this run measured, or it is left out and the reason is written in
//     its place. A floor is written as a floor: a limit the package set, read at the same commit,
//     never presented as a measurement.
//   - Every measured number carries its method, its machine and its date, and the commit and the
//     run it came from.
//   - A page with nothing measured for it keeps its placeholder, and the log says why: the testing
//     page when no numbers reached the job, the performance page when no benchmark reading did. A
//     caller's own fill (one that runs inside its pack-docs command) then still finds the placeholder.
//   - A section holding anything but the placeholder is left exactly as it is.
//   - Numbers measured at another commit, or for another version, are not carried over.
//   - Neither command can fail a release. Each exits 0 whatever it finds; only a command line it
//     cannot use exits 2, and the workflow turns that into a warning.
//
// Node built-ins only.

import { appendFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/** The heading of the section the release fills. */
export const NUMBERS_HEADING = '## Current numbers';

/** What the section holds in the repository, word for word, however its lines wrap. */
export const PLACEHOLDER =
  'The numbers for this section are measured on `main` at each release and filled in when the release is built. They are never typed by hand.';

/** The two pages, by file name, with the words the log uses for each. */
export const PAGES = Object.freeze([
  { file: 'testing-and-quality.md', name: 'testing and quality' },
  { file: 'performance.md', name: 'performance' },
]);

/** The coverage measures, in the order a page lists them. */
const MEASURES = Object.freeze(['lines', 'branches', 'functions', 'statements']);

const COVERAGE_COMMAND = 'pnpm run test:coverage';

/** A heading that ends the section: one or two `#`, as the docs site reads it. */
const SECTION_END = /^ {0,3}#{1,2}(?:[ \t]|$)/;

const KIB = 1024;
const MIB = 1024 * 1024;

/**
 * The largest payload, in base64 bytes, `measure` hands on. A step's environment variable is one
 * string, and Linux refuses any single string over 128 KiB at exec, which would fail the release
 * step that reads it; 96 KiB leaves room.
 */
export const MAX_PAYLOAD_BYTES = 96 * KIB;

// -- small readers --------------------------------------------------------------------------------

/** A finite number, or null. */
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A non-empty string, or null. */
const str = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** A JSON file's value, or undefined when it is absent or unreadable. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/** A link target a page may carry: https, with nothing in it that could end a Markdown link. */
const safeUrl = (value) => (typeof value === 'string' && /^https:\/\/[\w.-]+(?:\/[\w.~%-]+)*\/?$/.test(value) ? value : null);

/** The first line of an error, for a log. */
const why = (error) => String(error instanceof Error ? error.message : error).split('\n')[0];

// -- measure ---------------------------------------------------------------------------------------

/** The coverage totals `json-summary` wrote, or why there are none. */
function readCoverage(repo, coverageRun) {
  if (coverageRun === 'skipped') return { status: 'not-measured', reason: 'package.json has no test:coverage script' };
  // 124 is what `timeout` exits with when it stops the run at its bound, and 137 when it has to kill
  // it after the grace period; the workflow sets both so the run ends inside 15 minutes.
  if (coverageRun === '124' || coverageRun === '137') return { status: 'not-measured', reason: `the coverage run (\`${COVERAGE_COMMAND}\`) did not finish inside its 15 minute bound` };
  if (coverageRun !== '0') return { status: 'not-measured', reason: `the coverage run (\`${COVERAGE_COMMAND}\`) exited with status ${coverageRun}` };
  const file = path.join(repo, 'coverage', 'coverage-summary.json');
  if (!existsSync(file)) return { status: 'not-measured', reason: 'the coverage run left no coverage/coverage-summary.json' };
  const total = readJson(file)?.total;
  /** @type {Record<string, { covered: number, total: number }>} */
  const totals = {};
  for (const measure of MEASURES) {
    const covered = num(total?.[measure]?.covered);
    const count = num(total?.[measure]?.total);
    if (covered === null || count === null || covered < 0 || count < covered) {
      return { status: 'not-measured', reason: 'coverage/coverage-summary.json holds no total this can read' };
    }
    totals[measure] = { covered, total: count };
  }
  return { status: 'measured', command: COVERAGE_COMMAND, totals };
}

/** The package's floors from `quality-floor.json`, or why there are none. */
function readFloors(repo) {
  const file = path.join(repo, 'quality-floor.json');
  if (!existsSync(file)) return { status: 'not-read', reason: 'the package has no quality-floor.json' };
  const entry = readJson(file)?.packages?.['.'];
  if (entry === undefined || entry === null || typeof entry !== 'object') {
    return { status: 'not-read', reason: 'quality-floor.json holds no floor for the package at the repository root' };
  }
  /** @type {Record<string, number> | null} */
  let coverage = {};
  for (const measure of MEASURES) {
    const value = num(entry.coverage?.[measure]);
    if (value === null) {
      coverage = null;
      break;
    }
    coverage[measure] = value;
  }
  return { status: 'read', coverage, mutation: num(entry.mutation) };
}

/** The weekly mutation run the gate read, from its record, or why there is none. */
function readMutation(record) {
  const value = record === undefined ? undefined : readJson(record);
  if (value === undefined) return { status: 'not-measured', reason: 'the mutation gate left no record of the run it read' };
  if (value.verdict === 'pass') {
    const url = str(value.run?.url);
    const finishedAt = str(value.run?.finishedAt);
    const conclusion = str(value.run?.conclusion);
    if (url !== null && /^https:\/\//.test(url) && finishedAt !== null && conclusion !== null) {
      return { status: 'read', run: { url, finishedAt, conclusion } };
    }
    return { status: 'not-measured', reason: 'the mutation gate passed, and its record names no run this can read' };
  }
  return { status: 'not-measured', reason: str(value.message) ?? `the mutation gate's verdict was ${JSON.stringify(value.verdict ?? null)}` };
}

/** Every `.json` file directly in `dir`, sorted. */
function jsonFiles(dir) {
  if (dir === undefined || !existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
}

/**
 * The readings the benchmarks gate wrote, or why there are none. The documents themselves are kept
 * in `docs`, which `measure` renders and does not record.
 */
function readBenchmarks(benchmarksOn, dir, docs) {
  if (benchmarksOn !== 'true') return { status: 'not-measured', reason: 'run-benchmarks is off, so no benchmark ran in this release run' };
  const readings = [];
  const unreadable = [];
  for (const name of jsonFiles(dir)) {
    const doc = readJson(path.join(/** @type {string} */ (dir), name));
    if (doc === undefined || doc === null || typeof doc !== 'object') {
      unreadable.push(name);
      continue;
    }
    if (doc.kind !== 'reading') continue;
    docs.push(doc);
    readings.push(name);
  }
  if (readings.length === 0) {
    const reason =
      unreadable.length === 0
        ? 'the benchmarks gate ran no bench suite, so only the scaling gate ran, and it yields no number'
        : `no results file the benchmarks gate wrote could be read (${unreadable.join(', ')})`;
    return { status: 'not-measured', reason };
  }
  // This runs only after every gate passed, and the benchmarks gate fails the job when `test:perf`
  // fails, so a reading here means the scaling gate passed in this run.
  return { status: 'measured', scalingGate: 'passed', readings, unreadable };
}

/** Where the measuring job ran, from the runner's environment and the machine itself. */
function machineOf(env, io) {
  let cpus = [];
  try {
    cpus = (io.cpus ?? os.cpus)();
  } catch {
    cpus = [];
  }
  return {
    environment: str(env.RUNNER_ENVIRONMENT),
    os: str(env.RUNNER_OS),
    arch: str(env.RUNNER_ARCH),
    image: str(env.ImageOS),
    imageVersion: str(env.ImageVersion),
    cpu: str(cpus[0]?.model),
    logicalCpus: cpus.length > 0 ? cpus.length : null,
    node: io.nodeVersion ?? process.version,
  };
}

/** The run's page, when the environment names one. */
function runUrl(env) {
  const server = str(env.GITHUB_SERVER_URL);
  const repository = str(env.GITHUB_REPOSITORY);
  const id = str(env.GITHUB_RUN_ID);
  if (server === null || !/^https:\/\/[\w.-]+$/.test(server)) return null;
  if (repository === null || !/^[\w.-]+\/[\w.-]+$/.test(repository)) return null;
  if (id === null || !/^\d+$/.test(id)) return null;
  return `${server}/${repository}/actions/runs/${id}`;
}

/**
 * Everything this run measured for the two pages, and the reading documents behind the numbers.
 *
 * @param {{ repo: string, coverageRun: string, benchmarksOn: string, benchmarks?: string, mutation?: string }} options
 * @param {{ env?: Record<string, string | undefined>, now?: number, cpus?: () => any[], nodeVersion?: string }} [io]
 * @returns {{ numbers: any, readings: any[] }}
 */
export function measure(options, io = {}) {
  const env = io.env ?? process.env;
  const manifest = readJson(path.join(options.repo, 'package.json'));
  const name = str(manifest?.name);
  const version = str(manifest?.version);
  const commit = str(env.GITHUB_SHA);
  /** @type {any[]} */
  const readings = [];
  const numbers = {
    schema: 1,
    package: name !== null && version !== null ? { name, version } : null,
    commit: commit !== null && /^[0-9a-f]{40}$/.test(commit) ? commit : null,
    measuredAt: new Date(io.now ?? Date.now()).toISOString(),
    run: runUrl(env),
    machine: machineOf(env, io),
    coverage: readCoverage(options.repo, options.coverageRun),
    floors: readFloors(options.repo),
    mutation: readMutation(options.mutation),
    benchmarks: readBenchmarks(options.benchmarksOn, options.benchmarks, readings),
  };
  return { numbers, readings };
}

// -- rendering -------------------------------------------------------------------------------------

/**
 * Text made safe for a Markdown table cell or a line of MDX prose: every line break folded to a
 * space, so none ends a table row or starts a line MDX reads as an import, then a backslash, then a
 * pipe, a brace and an angle bracket, so none ends a cell or opens an expression or a tag.
 *
 * @param {string} text
 */
export function cell(text) {
  return String(text)
    .replace(/\r?\n|\r/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/[|{}<>]/g, (c) => `\\${c}`);
}

/** Text in code font, with any backtick in it made a quote so it cannot close the span. */
const code = (text) => `\`${String(text).replace(/`/g, "'")}\``;

/** A count with thousands separators. */
const count = (n) => Math.round(n).toLocaleString('en-US');

/** A floor as the floor file writes it, as a percentage. */
const floorPct = (n) => `${n}%`;

/** Bytes, in B, KiB or MiB. */
export function formatBytes(bytes) {
  if (bytes >= MIB) return `${(bytes / MIB).toFixed(2)} MiB`;
  if (bytes >= KIB) return `${(bytes / KIB).toFixed(1)} KiB`;
  return `${Math.round(bytes)} B`;
}

/** Milliseconds, in us, ms or s. */
export function formatMs(ms) {
  if (ms < 1) return `${(ms * 1000).toFixed(2)} us`;
  if (ms < 1000) return `${ms.toFixed(3)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/** An ISO date (`2026-11-07`) from an ISO timestamp, or null. */
const dateOf = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);

/** The opening sentence both pages share: what was released, where, when. */
function provenance(numbers) {
  const version = numbers.package?.version;
  const what = version ? `Measured for version ${cell(version)}` : 'Measured';
  const at = numbers.commit ? ` at commit ${code(numbers.commit.slice(0, 7))}` : '';
  const on = dateOf(numbers.measuredAt) ? ` on ${dateOf(numbers.measuredAt)}` : '';
  const url = safeUrl(numbers.run);
  const run = url ? `[the release run](${url})` : 'the release run';
  return `${what}${at}${on}, in ${run} that published it`;
}

/** The machine the measuring job ran on, as far as it is known. */
function machineText(machine) {
  const m = machine ?? {};
  const parts = [];
  const platform = [m.os, m.arch].filter(Boolean).join(' ');
  if (platform) parts.push(cell(platform));
  if (m.image) parts.push(`image ${cell([m.image, m.imageVersion].filter(Boolean).join(' '))}`);
  if (m.cpu) parts.push(m.logicalCpus ? `${cell(m.cpu)} with ${m.logicalCpus} logical CPUs` : cell(m.cpu));
  else if (m.logicalCpus) parts.push(`${m.logicalCpus} logical CPUs`);
  if (m.node) parts.push(`Node.js ${cell(m.node)}`);
  if (parts.length === 0) return '';
  const where = m.environment === 'github-hosted' ? 'a GitHub-hosted runner' : m.environment === 'self-hosted' ? 'a self-hosted runner' : null;
  return where === null ? `on ${parts.join(', ')}` : `on ${where}: ${parts.join(', ')}`;
}

/** The floors as one clause, or null. */
function floorsClause(coverage) {
  const items = MEASURES.map((measure) => `${measure} ${floorPct(coverage[measure])}`);
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/**
 * The body of the testing and quality page's section.
 *
 * @param {any} numbers What `measure` wrote.
 */
export function renderTesting(numbers) {
  const out = [];
  const machine = machineText(numbers.machine);
  out.push(`${provenance(numbers)}${machine ? `, ${machine}` : ''}.`, '');

  out.push('### Coverage', '');
  const floors = numbers.floors?.status === 'read' ? numbers.floors : null;
  if (numbers.coverage?.status === 'measured') {
    const floorWords = floors?.coverage
      ? " The floor is the lowest coverage the package's checks accept, read from `quality-floor.json` at the same commit."
      : ` No coverage floor was read: ${cell(numbers.floors?.reason ?? 'quality-floor.json names none')}.`;
    out.push(
      `The package's own test suite with v8 coverage over \`src/\`, run once in the release run by ${code(numbers.coverage.command)}.${floorWords}`,
      '',
      '| Measure | Covered | Total | Coverage | Floor |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const measure of MEASURES) {
      const { covered, total } = numbers.coverage.totals[measure];
      const pct = total === 0 ? 'nothing to count' : `${((covered / total) * 100).toFixed(2)}%`;
      const floor = floors?.coverage ? floorPct(floors.coverage[measure]) : 'none read';
      out.push(`| ${measure[0].toUpperCase()}${measure.slice(1)} | ${count(covered)} | ${count(total)} | ${pct} | ${floor} |`);
    }
  } else {
    const floorWords = floors?.coverage ? ` The floor in \`quality-floor.json\` at this commit is ${floorsClause(floors.coverage)}.` : '';
    out.push(`Not measured for this release: ${cell(numbers.coverage?.reason ?? 'no coverage was recorded')}.${floorWords}`);
  }
  out.push('');

  out.push('### Mutation score', '');
  const mutationFloor = floors?.mutation !== null && floors?.mutation !== undefined ? ` The floor in \`quality-floor.json\` at this commit is ${floorPct(floors.mutation)}.` : '';
  if (numbers.mutation?.status === 'read') {
    const run = numbers.mutation.run;
    const finished = dateOf(run.finishedAt);
    const url = safeUrl(run.url);
    const link = url ? `[the latest weekly mutation run](${url})` : 'the latest weekly mutation run';
    out.push(
      'No mutation run is part of a release: a full run takes hours, so it runs on a schedule instead, and the weekly run fails when the score falls below its floor.' +
        `${mutationFloor} Before it published, the release read ${link}, which ${finished ? `finished on ${finished} and ` : ''}concluded ${cell(run.conclusion)}.`,
    );
  } else {
    out.push(`Not measured for this release: ${cell(numbers.mutation?.reason ?? 'no mutation result was recorded')}.${mutationFloor}`);
  }
  return `${out.join('\n')}\n`;
}

/** Why a part of a case was not measured, as a cell. */
const notMeasured = (reason) => `not measured: ${reason}`;

/** The row cells of one case of a reading. */
function caseCells(c) {
  const bytes = num(c.bytesPerPass);
  const inputs = num(c.inputsPerPass);
  const perInput = bytes === null || inputs === null || inputs <= 0 ? null : bytes / inputs;
  const input = perInput === null ? 'no byte count' : formatBytes(perInput);
  let perCall;
  let throughput;
  if (c.throughput?.status === 'measured' && num(c.throughput.medianMsPerOp) !== null) {
    perCall = formatMs(c.throughput.medianMsPerOp);
    const bps = num(c.throughput.bytesPerSecond);
    const ops = num(c.throughput.opsPerSecond);
    throughput = bps !== null ? `${(bps / MIB).toFixed(2)} MiB/s` : ops !== null ? `${ops.toFixed(0)} calls/s` : notMeasured('no rate recorded');
  } else {
    perCall = throughput = notMeasured(str(c.throughput?.reason) ?? 'not recorded');
  }
  const pct = (ns) => (num(ns) === null ? notMeasured('too few calls') : formatMs(ns / 1e6));
  let p50;
  let p95;
  let p99;
  if (c.latency === null || c.latency === undefined) {
    p50 = p95 = p99 = notMeasured('not asked for');
  } else if (c.latency.status === 'skipped') {
    p50 = num(c.latency.p50Ns) === null ? notMeasured('below the timer resolution') : `under the timer: ${formatMs(c.latency.p50Ns / 1e6)}`;
    p95 = p99 = notMeasured('below the timer resolution');
  } else {
    p50 = pct(c.latency.p50Ns);
    p95 = pct(c.latency.p95Ns);
    p99 = pct(c.latency.p99Ns);
  }
  const allocated =
    c.allocations === null || c.allocations === undefined
      ? notMeasured('not asked for')
      : c.allocations.status === 'measured' && num(c.allocations.heapBytesPerOp) !== null
        ? formatBytes(c.allocations.heapBytesPerOp)
        : notMeasured(str(c.allocations.reason) ?? 'not recorded');
  const peak =
    c.peak === null || c.peak === undefined
      ? notMeasured('not asked for')
      : c.peak.status === 'measured' && num(c.peak.peakHeapBytes) !== null
        ? formatBytes(c.peak.peakHeapBytes)
        : notMeasured(str(c.peak.reason) ?? 'not recorded');
  return [input, perCall, throughput, p50, p95, p99, allocated, peak];
}

/** One reading, as its heading, its provenance, its table, what it could not measure and its import. */
function renderReading(doc) {
  const out = [];
  const env = doc.environment ?? {};
  const runner = env.runner ?? {};
  out.push(`### ${cell(str(doc.suite?.name) ?? 'Benchmarks')}`, '');
  const where = [];
  if (runner.class) where.push(cell(runner.class));
  if (runner.imageOS) where.push(`image ${cell([runner.imageOS, runner.imageVersion].filter(Boolean).join(' '))}`);
  const host = runner.environment === 'github-hosted' ? 'a GitHub-hosted runner' : runner.environment === 'self-hosted' ? 'a self-hosted runner' : 'a machine';
  const cpu = str(env.cpuModel) ? `${cell(env.cpuModel)}${num(env.logicalCpus) ? ` with ${env.logicalCpus} logical CPUs` : ''}` : num(env.logicalCpus) ? `${env.logicalCpus} logical CPUs` : null;
  const parts = [`${host}${where.length > 0 ? ` (${where.join(', ')})` : ''}`];
  if (cpu) parts.push(cpu);
  if (str(env.node)) parts.push(`Node.js ${cell(env.node)}`);
  const suiteFile = str(doc.suite?.file);
  const target = str(doc.subject?.target);
  const tool = str(doc.tool?.version) ? `\`@cosyte/bench\` ${cell(doc.tool.version)}` : '`@cosyte/bench`';
  const date = dateOf(doc.createdAt);
  const processes = num(doc.reading?.processes);
  out.push(
    `${suiteFile ? code(suiteFile) : 'The suite'}${target ? ` against ${code(target)}` : ''}, by ${tool}${date ? ` on ${date}` : ''}:` +
      `${processes ? ` ${processes} fresh processes for each case,` : ''} on ${parts.join(', ')}.`,
    '',
  );
  const cases = Array.isArray(doc.reading?.cases) ? doc.reading.cases : [];
  if (cases.length > 0) {
    out.push(
      '| Benchmark | Size | Input | Per call | Throughput | p50 | p95 | p99 | Allocated per call | Peak heap |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const c of cases) {
      out.push(`| ${cell(str(c.benchmark) ?? '')} | ${cell(str(c.size) ?? '')} | ${caseCells(c).map(cell).join(' | ')} |`);
    }
    out.push('');
  }
  for (const failure of Array.isArray(doc.reading?.failures) ? doc.reading.failures : []) {
    const which = failure.benchmark ? `${failure.benchmark}${failure.size ? ` at ${failure.size}` : ''}` : 'the empty-call floor';
    out.push(`Not measured in this reading: ${cell(which)} (${cell(str(failure.phase) ?? 'unknown phase')}): ${cell(str(failure.message) ?? 'no reason recorded')}.`, '');
  }
  const cost = doc.reading?.importCost;
  if (cost && num(cost.medianMs) !== null) {
    const above = num(cost.emptyMedianMs) === null ? '' : `, ${formatMs(Math.max(0, cost.medianMs - cost.emptyMedianMs))} above an empty module`;
    const files = Array.isArray(cost.files) ? `, loading ${cost.files.length} files` : '';
    const size = num(cost.totalBytes) === null ? '' : ` of ${formatBytes(cost.totalBytes)}`;
    const gzip = num(cost.totalGzipBytes) === null ? '' : ` (${formatBytes(cost.totalGzipBytes)} gzipped)`;
    out.push(`Cold import of ${target ? code(target) : 'the entry'}: a median of ${formatMs(cost.medianMs)}${above}${files}${size}${gzip}.`, '');
  }
  return out;
}

/**
 * The body of the performance page's section.
 *
 * @param {any} numbers What `measure` wrote.
 * @param {any[]} readings The reading documents it kept.
 */
export function renderPerformance(numbers, readings) {
  const out = [
    `${provenance(numbers)}. Each reading below was taken in that run by \`@cosyte/bench\` (\`cosyte-bench run\`) against the built entry, in fresh Node.js processes, after the scaling gate (\`pnpm test:perf\`) passed. A reading is one run on one machine, not a bound.`,
    '',
  ];
  for (const doc of readings) out.push(...renderReading(doc));
  for (const name of numbers.benchmarks?.unreadable ?? []) out.push(`A results file was not read, ${code(name)}: it is not JSON this can read.`, '');
  while (out.at(-1) === '') out.pop();
  return `${out.join('\n')}\n`;
}

// -- fill ------------------------------------------------------------------------------------------

/**
 * The page with its "Current numbers" section replaced by `body`. Refuses a page with no such
 * section, and a section that holds anything but the placeholder, so nothing typed is lost and a
 * filled page is never filled twice.
 *
 * @param {string} page
 * @param {string} body
 */
export function fillPage(page, body) {
  const lines = page.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === NUMBERS_HEADING);
  if (start === -1) throw new Error(`the page has no "${NUMBERS_HEADING}" section`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (SECTION_END.test(lines[i])) {
      end = i;
      break;
    }
  }
  const held = lines.slice(start + 1, end).join(' ').replace(/\s+/g, ' ').trim();
  if (held !== PLACEHOLDER) throw new Error(`its "${NUMBERS_HEADING}" section holds something other than the placeholder`);
  const tail = lines.slice(end);
  const rest = tail.length > 0 && !(tail.length === 1 && tail[0] === '') ? ['', ...tail] : [''];
  return [...lines.slice(0, start + 1), '', body.trimEnd(), ...rest].join('\n');
}

/**
 * What `measure` hands on: each page's section body, or why there is none, with the commit and the
 * version the numbers describe. A payload over `MAX_PAYLOAD_BYTES` drops the performance section,
 * then the testing one, saying why, so what is handed on is always whole.
 *
 * @param {any} numbers
 * @param {any[]} readings
 * @returns {{ payload: any, encoded: string }}
 */
export function payloadOf(numbers, readings) {
  const pages = {
    'testing-and-quality.md': { body: renderTesting(numbers) },
    'performance.md':
      numbers.benchmarks?.status === 'measured' && readings.length > 0
        ? { body: renderPerformance(numbers, readings) }
        : { reason: numbers.benchmarks?.reason ?? 'no benchmark reading was recorded' },
  };
  const payload = { schema: 1, commit: numbers.commit, version: numbers.package?.version ?? null, pages };
  const encode = () => Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  let encoded = encode();
  for (const file of ['performance.md', 'testing-and-quality.md']) {
    if (encoded.length <= MAX_PAYLOAD_BYTES) break;
    const size = Math.ceil(Buffer.byteLength(pages[file].body ?? '', 'utf8') / KIB);
    pages[file] = { reason: `its section rendered to ${size} KiB, more than this release hands between its jobs` };
    encoded = encode();
  }
  return { payload, encoded };
}

/** The payload `measure` handed on, decoded, or undefined when there is none this can read. */
export function decodePayload(encoded) {
  if (typeof encoded !== 'string' || encoded.trim() === '') return undefined;
  try {
    const payload = JSON.parse(Buffer.from(encoded.trim(), 'base64').toString('utf8'));
    return payload?.schema === 1 && payload.pages && typeof payload.pages === 'object' ? payload : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Fill both pages under `<repo>/<docsDir>` from `payload`. Returns one line per page saying what it
 * did.
 *
 * @param {{ repo: string, payload: any, docsDir: string, expectCommit?: string, expectVersion?: string, absent?: string }} options
 */
export function fill(options) {
  const said = [];
  const { payload } = options;
  let missing = null;
  if (payload === undefined) {
    missing = options.absent ?? 'no numbers measured in this run reached this job';
  } else if (options.expectCommit && payload.commit !== options.expectCommit) {
    missing = `the numbers were measured at commit ${String(payload.commit ?? 'unknown').slice(0, 7)}, not at ${options.expectCommit.slice(0, 7)}, the commit being released`;
  } else if (options.expectVersion && payload.version !== options.expectVersion) {
    missing = `the numbers were measured for version ${payload.version ?? 'unknown'}, not for ${options.expectVersion}, the version being released`;
  }
  for (const { file, name } of PAGES) {
    const shown = `${options.docsDir}/${file}`;
    const where = path.join(options.repo, options.docsDir, file);
    // Read once, and the same read decides whether the page exists, so nothing can change between a
    // check and the use of what it checked.
    let text;
    try {
      text = readFileSync(where, 'utf8');
    } catch (error) {
      said.push(error?.code === 'ENOENT' ? `no ${shown}, so there is no ${name} page to fill` : `left ${shown} as it is: ${why(error)}`);
      continue;
    }
    if (missing !== null) {
      said.push(`left the placeholder in ${shown}: ${missing}`);
      continue;
    }
    const page = payload.pages[file];
    if (typeof page?.body !== 'string' || page.body.trim() === '') {
      said.push(`left the placeholder in ${shown}: ${str(page?.reason) ?? 'nothing was measured for it'}`);
      continue;
    }
    try {
      writeFileSync(where, fillPage(text, page.body));
      said.push(`filled ${shown} from this run's measurements`);
    } catch (error) {
      said.push(`left ${shown} as it is: ${why(error)}`);
    }
  }
  return said;
}

// -- the command line ------------------------------------------------------------------------------

const FLAGS = {
  measure: ['--repo', '--coverage-run', '--benchmarks-on', '--benchmarks', '--mutation'],
  fill: ['--repo', '--docs-dir', '--expect-commit', '--expect-version', '--absent'],
};

/** `--flag value` pairs, each flag at most once, from the command's own list. */
function parseFlags(command, argv) {
  /** @type {Record<string, string>} */
  const flags = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!FLAGS[command].includes(flag)) throw new Error(`unknown argument ${JSON.stringify(flag)}`);
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag in flags) throw new Error(`${flag} is given twice`);
    flags[flag] = value;
  }
  return flags;
}

/**
 * Run a command. Returns the exit code: 0 whatever was or was not measured or filled, 2 for a
 * command line this cannot use.
 *
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, now?: number, cpus?: () => any[], nodeVersion?: string, out?: (s: string) => void }} [io]
 * @returns {Promise<number>}
 */
export async function main(argv, io = {}) {
  const env = io.env ?? process.env;
  const out = io.out ?? ((s) => process.stdout.write(s));
  const [command, ...rest] = argv;
  if (command !== 'measure' && command !== 'fill') {
    out('usage: quality-numbers.mjs measure|fill [--flag value ...]\n');
    return 2;
  }
  let flags;
  try {
    flags = parseFlags(command, rest);
    const needed = command === 'measure' ? ['--repo', '--coverage-run', '--benchmarks-on'] : ['--repo'];
    for (const flag of needed) if (!(flag in flags)) throw new Error(`${flag} is required`);
    if (command === 'measure' && !/^(?:skipped|\d+)$/.test(flags['--coverage-run'])) {
      throw new Error(`--coverage-run is an exit status or "skipped", not ${JSON.stringify(flags['--coverage-run'])}`);
    }
  } catch (error) {
    out(`quality numbers: ${why(error)}\n`);
    return 2;
  }
  const summary = (lines) => {
    if (!env.GITHUB_STEP_SUMMARY) return;
    try {
      appendFileSync(env.GITHUB_STEP_SUMMARY, `### Quality pages\n\n${lines.map((line) => `- ${line}`).join('\n')}\n\n`);
    } catch {
      // A summary that cannot be written changes nothing the release does.
    }
  };
  if (command === 'measure') {
    try {
      const { numbers, readings } = measure(
        {
          repo: path.resolve(flags['--repo']),
          coverageRun: flags['--coverage-run'],
          benchmarksOn: flags['--benchmarks-on'],
          benchmarks: flags['--benchmarks'],
          mutation: flags['--mutation'],
        },
        io,
      );
      const lines = [
        `coverage: ${numbers.coverage.status === 'measured' ? 'measured' : `not measured, ${numbers.coverage.reason}`}`,
        `mutation: ${numbers.mutation.status === 'read' ? `the gate read ${numbers.mutation.run.url}` : `not measured, ${numbers.mutation.reason}`}`,
        `benchmarks: ${numbers.benchmarks.status === 'measured' ? `${numbers.benchmarks.readings.length} reading(s) kept` : `not measured, ${numbers.benchmarks.reason}`}`,
      ];
      const { payload, encoded } = payloadOf(numbers, readings);
      for (const [file, page] of Object.entries(payload.pages)) {
        lines.push(`${file}: ${typeof page.body === 'string' ? 'section rendered' : `keeps its placeholder, ${page.reason}`}`);
      }
      if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `quality-numbers-b64=${encoded}\n`);
      for (const line of lines) out(`quality numbers: ${line}\n`);
      summary(lines);
    } catch (error) {
      out(`::warning title=Quality numbers not measured::${why(error)}. The quality pages keep their placeholder for this release.\n`);
    }
    return 0;
  }
  try {
    const lines = fill({
      repo: path.resolve(flags['--repo']),
      payload: decodePayload(env.QUALITY_NUMBERS_B64),
      docsDir: flags['--docs-dir'] ?? 'docs-content',
      expectCommit: flags['--expect-commit'] || undefined,
      expectVersion: flags['--expect-version'] || undefined,
      absent: flags['--absent'] || undefined,
    });
    for (const line of lines) out(`quality numbers: ${line}\n`);
    summary(lines);
  } catch (error) {
    out(`::warning title=Quality pages not filled::${why(error)}. The pages keep their placeholder for this release.\n`);
  }
  return 0;
}

const isEntryPoint = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntryPoint) {
  main(process.argv.slice(2)).then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error) => {
      process.stdout.write(`::warning title=Quality pages not filled::${why(error)}\n`);
      process.exitCode = 0;
    },
  );
}
