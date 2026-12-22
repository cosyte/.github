// The three routes into a skipped-but-required check run, and the one of them this repository can
// build by accident.
//
// WHAT THIS IS ABOUT, said once so the cases read against it. GitHub treats `skipped` as a
// SUCCESSFUL check status. So a required context whose job did not run satisfies the ruleset that
// names it: the merge button goes green and the gate proved nothing, with no error anywhere. The
// primary source lists three causes. Two of them, a job-level condition and a step-level condition,
// were settled here in `#46` against a live run and are written down in README.md, "What a skipped
// required context does to a merge". The third, a job skipped because a job it depends on failed,
// was written down nowhere until this file arrived beside the section that now covers it.
//
// WHY A TEST AND NOT A COMMENT. Thirteen repositories call this repository's reusable workflows at
// `@main`, and a check-run context is named `<caller job id> / <inner job id>`. So the shape this
// file refuses is one nobody would notice landing: add `needs:` to a published job, and every
// caller requiring that context keeps a green button while the job behind it stops running on every
// pull request where something else failed. Prose does not stop that. `.github/workflows/self-check.yml`
// runs `node --test "test/*.test.mjs"` on every push and pull request to `main`, so an assertion
// here is a real gate and a paragraph is not.
//
// THE UNHAPPY PATHS ARE THE POINT, because the compliant tree proves almost nothing on its own. No
// job in any workflow here declares `needs:` today, so a guard that only walked the real tree would
// pass over an empty set and report compliance it never measured. Every rule below is therefore a
// pure function driven by synthetic workflows as well as by the tracked ones, and the examination
// refuses three vacuous answers of its own: no reusable workflow found at all, a workflow file that
// cannot be read, and a workflow that declares no `on:` block.
//
// THE PARSE IS LINE BASED AND DELIBERATELY DUMB, in the style of `test/self-scan.test.mjs` and
// `test/org-defaults-coverage.test.mjs`, whose readers this one follows key for key: this repository
// has no `package.json` and therefore no YAML library, on purpose, so that it needs no install step
// to stay verifiable. It is not a YAML parser and must not grow into one; `actionlint` in
// `self-check.yml` is what proves these files are valid YAML.
//
// WHERE THE ALLOWANCE STOPS. A condition that survives a failed dependency is the documented remedy
// ON A JOB THAT DECLARES ONE. On a check's own failure path it is the opposite, and
// `test/self-scan.test.mjs` and `test/org-defaults-coverage.test.mjs` refuse `always()`, `failure()`
// and `!cancelled()` there. Nothing in this file relaxes either of them, and the last section
// asserts that in both directions.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const WORKFLOWS = '.github/workflows';

const read = (relative) => readFileSync(join(REPO, relative), 'utf8');

/** The one document that owns the skipped-required-context rule. There is deliberately no second. */
const OWNER = 'README.md';

/** Its section, by heading. Everything AC-1 through AC-3 is about lives under this line. */
const OWNING_HEADING = '## What a skipped required context does to a merge';

/** This file: it grades the owner, so it quotes the owner. Pinned by name below rather than exempt. */
const GRADER = 'test/skipped-required-context.test.mjs';

/** The primary source page, which the owning section already cites for the first two routes. */
const PRIMARY_SOURCE =
  'https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks';

// ---------------------------------------------------------------------------
// The narrow reader
// ---------------------------------------------------------------------------

const indentOf = (line) => line.length - line.trimStart().length;

/** The lines of a workflow with blank and comment-only lines dropped and trailing comments stripped. */
function code(text) {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .map((line) => line.replace(/\s+#.*$/, '').trimEnd());
}

/** Does this line open the mapping key `key` at this indent? */
function isKey(line, key, indent) {
  return indentOf(line) === indent && new RegExp(`^${key}:( |$)`).test(line.trim());
}

/** The indent of the level `lines` sits at. `lines` is always a whole block, so its first line is it. */
const levelOf = (lines) => (lines.length === 0 ? 0 : indentOf(lines[0]));

/**
 * The lines nested under `key:` in this block, or null when the key is absent.
 *
 * "Absent" is a distinct answer from "empty" on purpose: `needs:` written as a flow sequence has no
 * nested lines at all, and reading that as "declares no dependency" is the false green this file is
 * about.
 */
function under(lines, key) {
  if (lines === null) return null;
  const level = levelOf(lines);
  const start = lines.findIndex((line) => isKey(line, key, level));
  if (start === -1) return null;
  const end = lines.findIndex((line, index) => index > start && indentOf(line) <= level);
  return lines.slice(start + 1, end === -1 ? lines.length : end);
}

/** The scalar written after `key:` on one line in this block, unquoted, or null. */
function scalar(lines, key) {
  if (lines === null) return null;
  const level = levelOf(lines);
  const line = lines.find((candidate) => isKey(candidate, key, level));
  if (line === undefined) return null;
  const after = line.trim().slice(key.length + 1).trim();
  if (after === '') return null;
  const quote = after[0];
  return quote === "'" || quote === '"' ? after.slice(1, -1) : after;
}

/** The mapping keys at the top level of this block, in file order. */
function keysOf(lines) {
  if (lines === null) return [];
  const level = levelOf(lines);
  return lines
    .filter((line) => indentOf(line) === level && /^[A-Za-z_][\w-]*:/.test(line.trim()))
    .map((line) => line.trim().split(':')[0]);
}

/**
 * A workflow read as configuration, or a NAMED failure.
 *
 * A file with no `on:` block is a failure and never a partial answer: nothing can say what starts
 * it, so nothing can say whether it is published to a caller, and reporting the rest of the tree as
 * clean around it is the vacuous pass AC-8 refuses.
 */
function parseWorkflow(name, text) {
  const lines = code(text);
  const triggers = under(lines, 'on');
  if (triggers === null) {
    return { name, failure: `${name} declares no \`on:\` block, so nothing here can say what starts it` };
  }
  return { name, lines, triggers, jobs: under(lines, 'jobs'), failure: null };
}

// ---------------------------------------------------------------------------
// The rule: a published job that depends on another job survives its failure
// ---------------------------------------------------------------------------

/**
 * A condition that runs the job REGARDLESS OF THE DEPENDENCY'S OUTCOME.
 *
 * `always()` is the source's own remedy, verbatim: "Use `always()` with `needs` for required checks
 * that depend on other jobs". `!cancelled()` runs on a failed dependency too, and is accepted for
 * that reason: the criterion asks for a condition that runs regardless of the dependency's outcome,
 * and this is one. `success()` and `failure()` are NOT accepted, and the asymmetry is the whole
 * point: each of them runs on exactly one outcome, so each leaves the other outcome reporting a skip
 * that reads as a pass.
 */
const SURVIVES_A_FAILED_DEPENDENCY = [/\balways\s*\(\s*\)/, /!\s*cancelled\s*\(\s*\)/];

const survives = (condition) => SURVIVES_A_FAILED_DEPENDENCY.some((pattern) => pattern.test(condition));

/** Does this job block declare a dependency on another job, in any of `needs:`'s three spellings? */
const declaresDependency = (block) => under(block, 'needs') !== null;

/**
 * Does this job reference a deployment environment, in either of `environment:`'s two spellings
 * (the scalar shorthand, and the mapping carrying `name:`/`url:`)?
 */
const holdsAnEnvironment = (block) => scalar(block, 'environment') !== null || under(block, 'environment') !== null;

/**
 * THE ONE PLACE THE REMEDY IS FORBIDDEN RATHER THAN MERELY UNNECESSARY, AND WHY THE RULE INVERTS
 * THERE INSTEAD OF TAKING AN EXEMPTION.
 *
 * `always()` works by making the dependent job RUN whatever the dependency did. On a job that
 * references a deployment environment that is not a remedy, it is the accident the environment
 * exists to prevent: `release.yml`'s `release` job publishes to npm, and it depends on `version`,
 * which is where the release-environment gate, the release-notes gate and the changelog gate all
 * live. Give it `always()` or `!cancelled()` and one of two things happens, and neither is the
 * thing the source's remedy was for.
 *
 *   Either the dependency's job outputs survive its failure, in which case the deployment runs on a
 *   commit whose verification, changelog gate or publish-floor check has just failed, and an npm
 *   publish is permanent.
 *
 *   Or they do not, in which case the condition reading them is false, the job skips exactly as it
 *   does today, and the only thing the remedy changed is that the file now LOOKS compliant.
 *
 * So for a job that holds an environment the rule asks for the opposite and asks for it in the same
 * breath: it must NOT survive a failed dependency. That is checkable, it names no file, and it
 * refuses a shape nothing refused before.
 *
 * THE RESIDUAL IS REAL AND IS WRITTEN DOWN RATHER THAN TRADED AWAY. When such a dependency fails,
 * the dependent job still concludes `skipped`, and a caller ruleset naming only that context still
 * counts it as a pass. What answers it is that the failure is loud somewhere a ruleset can see: the
 * run itself is red, and the job that failed emits its own check-run context, which fails. README.md
 * under "What a skipped required context does to a merge" owns the statement of it.
 */
const ENVIRONMENT_HELD_REASON = (condition) =>
  `declares \`needs:\` and references a deployment environment under \`if: ${condition}\`, which ` +
  'runs the deployment when the dependency fails';

/**
 * Every job in this workflow that depends on another job without surviving its failure.
 *
 * A reusable with no `jobs:` block at all is a finding rather than zero findings: it publishes a
 * `workflow_call` trigger over nothing this reader could measure.
 */
function dependencyFindings(flow) {
  if (flow.jobs === null) {
    return [{ file: flow.name, job: null, reason: 'carries a `workflow_call` trigger and no `jobs:` block' }];
  }
  const findings = [];
  for (const job of keysOf(flow.jobs)) {
    const block = under(flow.jobs, job);
    if (!declaresDependency(block)) continue;
    const condition = scalar(block, 'if');
    // A job holding an environment is asked the opposite question, above. No condition at all is
    // the safe answer there (the implicit `success()` on `needs:` skips it), so only a surviving
    // condition is a finding.
    if (holdsAnEnvironment(block)) {
      if (condition !== null && survives(condition)) {
        findings.push({
          file: flow.name,
          job,
          reason: ENVIRONMENT_HELD_REASON(condition),
          consequence: CONSEQUENCE_OF_A_DEPLOYMENT,
        });
      }
      continue;
    }
    if (condition === null) {
      findings.push({
        file: flow.name,
        job,
        reason: 'declares `needs:` and carries no single-line job-level `if:` this reader can see',
      });
      continue;
    }
    if (!survives(condition)) {
      findings.push({
        file: flow.name,
        job,
        reason: `declares \`needs:\` under \`if: ${condition}\`, which does not run when the dependency fails`,
      });
    }
  }
  return findings;
}

/** What a finding costs, and what to do about it. The default is the source's own remedy. */
const CONSEQUENCE_OF_A_SKIP =
  'A dependent job is skipped when its dependency fails, `skipped` is a successful check status, and ' +
  'the required context then reports a pass over a job that never ran. Use `always()` with `needs`.';

/** The inverted rule's, because telling a maintainer to add `always()` here would be the defect. */
const CONSEQUENCE_OF_A_DEPLOYMENT =
  'A job that references a deployment environment must NOT run when the job it depends on failed: ' +
  'that dependency is what proves the deployment is safe to make, and a deployment is not undone by ' +
  'a red run afterwards. Remove the condition that survives the failure; do not add one.';

/** A finding as a maintainer reads it: the workflow file and the job id, always both. */
const describe = (finding) =>
  `${WORKFLOWS}/${finding.file}: job \`${finding.job ?? '(none)'}\` ${finding.reason}. ` +
  (finding.consequence ?? CONSEQUENCE_OF_A_SKIP);

// ---------------------------------------------------------------------------
// The examination, which refuses to measure nothing
// ---------------------------------------------------------------------------

/**
 * Read every workflow in `dir` and sort them into reusables and named problems.
 *
 * Three answers are refusals rather than results, and each one is a file this examination did not
 * read: a file it could not open, a file with no `on:` block, and a directory holding no reusable at
 * all. An examination that read no published reusable has measured nothing.
 */
function examine(dir) {
  const names = readdirSync(dir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();
  const problems = [];
  const flows = [];
  for (const name of names) {
    let text;
    try {
      text = readFileSync(join(dir, name), 'utf8');
    } catch (error) {
      problems.push(`${name} could not be read: ${error.code ?? error.message}`);
      continue;
    }
    const flow = parseWorkflow(name, text);
    if (flow.failure !== null) {
      problems.push(flow.failure);
      continue;
    }
    flows.push(flow);
  }
  const reusables = flows.filter((flow) => keysOf(flow.triggers).includes('workflow_call'));
  return { names, flows, reusables, problems };
}

/** The whole rule, as one assertion, over whatever tree it is pointed at. */
function assertExamination(result, label) {
  assert.deepEqual(
    result.problems,
    [],
    `${label}: ${result.problems.join(' | ')}. A file this examination could not read is not a ` +
      'file it read and found clean.',
  );
  assert.ok(
    result.reusables.length > 0,
    `${label}: no workflow carries a \`workflow_call\` trigger, so this examination read no ` +
      'published reusable and measured nothing. Reporting compliance from here would be the false ' +
      'green this rule exists to end.',
  );
  assert.deepEqual(
    result.reusables.flatMap(dependencyFindings).map(describe),
    [],
    `${label}: a published job depends on another job without surviving its failure`,
  );
}

/** A throwaway `.github/workflows` holding exactly the files a case needs. */
function workflowDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'skipped-required-'));
  for (const [name, body] of Object.entries(files)) {
    if (body === null) mkdirSync(join(dir, name));
    else writeFileSync(join(dir, name), body);
  }
  return dir;
}

/** A minimal published reusable, with the jobs a case wants pasted in. */
const reusable = (jobs) => `name: probe\non:\n  workflow_call:\njobs:\n${jobs}`;

const JOB = (id, extra = '') =>
  `  ${id}:\n${extra}    runs-on: ubuntu-latest\n    steps:\n      - run: echo ${id}\n`;

// ---------------------------------------------------------------------------
// AC-1 through AC-4: the stated rules, and the single place they are stated
// ---------------------------------------------------------------------------

const README = read(OWNER);

/** The lines of one `## ` section of the owning document, heading included. */
function section(heading) {
  const lines = README.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  assert.notEqual(start, -1, `${OWNER} has no section ${JSON.stringify(heading)}`);
  const end = lines.findIndex((line, index) => index > start && /^## /.test(line));
  return lines.slice(start, end === -1 ? lines.length : end).join('\n');
}

/** The section with its wrapping removed, so a sentence is matched as it reads and not as it wraps. */
const flat = (text) => text.replace(/\s+/g, ' ');

/**
 * The three routes, each with the words that state it and the words that state its consequence.
 *
 * Stated as a table so that a route quietly dropped from the document fails here naming itself,
 * rather than leaving two of three assertions passing.
 */
const ROUTES = [
  {
    route: 'a job-level condition',
    states: /a job skipped by a conditional SATISFIES its required context/,
    consequence: /silently un-requires the gate/,
  },
  {
    route: 'a step-level condition',
    states: /Moving a gate into a step behind an `if:` un-requires it exactly as completely/,
    consequence: /the context then reports `success` rather than `skipped`/,
  },
  {
    route: 'a job it depends on failed',
    states: /a job skipped because a job it depends on failed/,
    consequence: /the dependent job is skipped and may not block merging/i,
  },
];

test('AC-1: the stated rules record all three routes into a skipped required context, with consequences', () => {
  const body = flat(section(OWNING_HEADING));
  assert.match(body, /Three routes reach that false green/, 'the section says how many routes there are');
  for (const { route, states, consequence } of ROUTES) {
    assert.match(body, states, `${OWNER} does not state the route where ${route} skips a required context`);
    assert.match(body, consequence, `${OWNER} states the ${route} route without its consequence`);
  }
});

test('AC-2: the dependency route carries the primary source\'s own consequence and its remedy', () => {
  const body = flat(section(OWNING_HEADING));
  // The consequence, in the source's own words rather than paraphrased into something weaker.
  assert.match(
    body,
    /the dependent job is skipped and may not block merging/i,
    'the consequence is not stated in the primary source\'s terms',
  );
  // The remedy, in the criterion's terms and in the source's.
  assert.match(
    body,
    /a condition that runs it regardless of (?:that|the) dependency's outcome/i,
    'the remedy is not stated as a condition that runs regardless of the dependency outcome',
  );
  assert.match(
    body,
    /Use `always\(\)` with `needs` for required checks that depend on other jobs/,
    'the source\'s own remedy is not quoted',
  );
});

/**
 * Every URL cited in a stretch of markdown, whole, with the autolink brackets and the sentence
 * punctuation after them trimmed off.
 *
 * The citation is matched as a WHOLE URL and never as a substring of the section. A substring test
 * would be satisfied by a link to a different host that merely carries this path inside it, which is
 * the ordinary shape of a phishing link and, here, a citation that sends a reader somewhere else.
 */
const urlsIn = (text) =>
  [...text.matchAll(/https?:\/\/[^\s<>)\]]+/g)].map((match) => match[0].replace(/[).,;]+$/, ''));

test('AC-3: the section cites the primary source page by URL, for all three routes at once', () => {
  const body = section(OWNING_HEADING);
  const cited = urlsIn(body);
  // Whole-URL EQUALITY, never containment. `includes` and `startsWith` are both satisfied by a URL
  // that merely carries this one inside it, on any host, which is a citation pointing somewhere
  // else. CodeQL's `js/incomplete-url-substring-sanitization` names that shape and it is right to.
  assert.ok(
    cited.some((url) => url === PRIMARY_SOURCE),
    `${OWNER}'s "${OWNING_HEADING}" cites ${cited.join(', ') || 'no URL at all'} and not ` +
      `${PRIMARY_SOURCE}, so a reader cannot reach the evidence from the rule`,
  );
  // One page for all three routes: the third route must not arrive citing something else.
  const third = body.slice(body.indexOf('### The third route'));
  assert.ok(third.length > 0, 'the third route has no subsection of its own');
  assert.deepEqual(
    urlsIn(third).filter((url) => url !== PRIMARY_SOURCE),
    [],
    'the third route cites a page the rest of the section does not',
  );
});

/** Every tracked path, NUL separated so a newline in a name cannot split one. */
function trackedFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'buffer' });
  assert.equal(result.error, undefined, `could not run git ls-files: ${result.error?.message}`);
  assert.equal(result.status, 0, `git ls-files exited ${result.status}`);
  return result.stdout
    .toString('utf8')
    .split('\0')
    .filter((path) => path.length > 0);
}

/** A file's text as prose: comment markers stripped, wrapping removed, whitespace collapsed. */
const prose = (text) =>
  text
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/^\s*(?:#+|\/{2,}|\*)\s?/, ''))
    .join(' ')
    .replace(/\s+/g, ' ');

/** Spellings that name a dependency between jobs. The backticked key is how this repository writes it. */
const DEPENDENCY = [
  /`needs:?`/,
  /\bdepends? on (?:a failed|another|the other|other) job/i,
  /\bdependent job\b/i,
  /\bthrough a dependency\b/i,
  /\bjob it depends on\b/i,
];

/** Spellings that name the consequence side: a context that did not do its work. */
const SKIPPED = [/\bskip(?:s|ped|ping)?\b/i, /\bun-?requires?\b/i, /required context/i, /block(?:s|ing) merging/i];

/** How close the two halves have to sit before a file is talking about the dependency-skip route. */
const PROXIMITY = 400;

/** Does this text refer to the route where a job is skipped because a job it depends on failed? */
function refersToDependencyRoute(text) {
  const body = prose(text);
  for (const pattern of DEPENDENCY) {
    for (const match of body.matchAll(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))) {
      const from = Math.max(0, match.index - PROXIMITY);
      const window = body.slice(from, match.index + match[0].length + PROXIMITY);
      if (SKIPPED.some((skip) => skip.test(window))) return true;
    }
  }
  return false;
}

/** A file points at the owner by naming its section, or by sending a reader to the README outright. */
const POINTER = /What a skipped required context does to a merge|see the README/i;

/** The source's own consequence sentence, which is the thing that must not be restated loose. */
const CONSEQUENCE = /dependent job is skipped and may not block merging/i;

test('AC-4: every tracked file that refers to the dependency route points at the document that owns it', () => {
  const mentions = trackedFiles()
    .filter((path) => path !== OWNER)
    .filter((path) => refersToDependencyRoute(read(path)));

  // Non-vacuity first. An empty set here would pass this test while proving nothing, and the two
  // files below really do discuss the route today.
  assert.ok(
    mentions.includes('.github/workflows/ci.yml') && mentions.includes('test/ci-docs-content.test.mjs'),
    `the scan found ${mentions.length} file(s) referring to the dependency route (${mentions.join(', ')}); ` +
      'it is meant to find at least ci.yml and ci-docs-content.test.mjs, so the detector is broken',
  );

  for (const path of mentions) {
    assert.match(
      prose(read(path)),
      POINTER,
      `${path} refers to the route where a job is skipped because a job it depends on failed, and ` +
        `does not point at ${OWNER}'s "${OWNING_HEADING}". Three routes with three statements drift ` +
        'into three different answers, which is how this repository got the first one wrong twice.',
    );
  }
});

test('AC-4: the source\'s consequence sentence is written in one place, and the set is pinned whole', () => {
  const carriers = trackedFiles().filter((path) => CONSEQUENCE.test(read(path)));
  // The grader is in the set rather than exempt from it: it asserts the owner states the sentence,
  // so it quotes the sentence, and pinning the set whole is stronger than writing an exemption a
  // later file could be routed through.
  assert.deepEqual(carriers.sort(), [OWNER, GRADER].sort());
});

// ---------------------------------------------------------------------------
// AC-5 through AC-9: the guard over what is published here
// ---------------------------------------------------------------------------

/** The reusables a calling repository names. These ARE the pipeline thirteen repositories run. */
const PUBLISHED_REUSABLES = [
  'ci.yml',
  'codeql.yml',
  'drift-check.yml',
  'gate-no-emdash-install.yml',
  'gate-no-emdash.yml',
  'gate-no-internal-refs-install.yml',
  'gate-no-internal-refs.yml',
  'nightly-fuzz.yml',
  'nightly-properties.yml',
  'pr-title.yml',
  'release.yml',
  'scorecard.yml',
  'weekly-mutation.yml',
];

/**
 * The reusables this repository calls only from INSIDE itself, and which no caller is offered.
 *
 * WHY THE DISTINCTION IS DRAWN RATHER THAN LEFT OUT. A `workflow_call` trigger is what a `uses:`
 * line resolves, so a workflow this repository calls from its own tree has to carry one, and the
 * lists in this file are about what a CALLER can name and require. Collapsing the two would either
 * report a self-measurement as part of the published interface, which is the thing
 * `scripts/reference-publish.mjs` describes to thirteen repositories, or force the measurement to be
 * written as something it is not. Each entry here is a workflow with no input, no secret, no write
 * and no checkout, called by a `self-*` workflow in this repository and by nothing else.
 *
 * `workflow-sha-probe.yml` reads `${{ job.workflow_sha }}` on a real runner and fails the run unless
 * it is a commit SHA, because that property is only ever a string until a runner evaluates it and
 * this repository once shipped an expression that evaluated to nothing at all.
 */
const SELF_CALLED_REUSABLES = ['workflow-sha-probe.yml'];

/** Every workflow offering `workflow_call`, published or not, in the order `examine` returns them. */
const EVERY_REUSABLE = [...PUBLISHED_REUSABLES, ...SELF_CALLED_REUSABLES].sort();

test('AC-5: every job in a published reusable that depends on another job survives its failure', () => {
  const result = examine(join(REPO, WORKFLOWS));
  assertExamination(result, WORKFLOWS);
  // Named, so this criterion cannot be satisfied by an examination that quietly read fewer files.
  assert.deepEqual(result.reusables.map((flow) => flow.name), EVERY_REUSABLE);
});

test('AC-5: the rule accepts exactly the conditions that run when the dependency fails', () => {
  const accepted = ['${{ always() }}', '${{ !cancelled() }}', '${{ always() && inputs.run-it }}'];
  const refused = ['${{ success() }}', '${{ failure() }}', '${{ inputs.run-it }}', "${{ github.ref == 'refs/heads/main' }}"];
  for (const condition of accepted) {
    const flow = parseWorkflow('probe.yml', reusable(`${JOB('first')}${JOB('second', `    needs: first\n    if: ${condition}\n`)}`));
    assert.deepEqual(dependencyFindings(flow), [], `${condition} was refused and it runs on a failed dependency`);
  }
  for (const condition of refused) {
    const flow = parseWorkflow('probe.yml', reusable(`${JOB('first')}${JOB('second', `    needs: first\n    if: ${condition}\n`)}`));
    assert.equal(dependencyFindings(flow).length, 1, `${condition} was accepted and it skips on a failed dependency`);
  }
});

test('AC-5: on a job that holds a deployment environment the rule inverts, and it refuses the remedy', () => {
  const held = (extra) => reusable(`${JOB('first')}${JOB('second', `    environment: release\n${extra}`)}`);

  // THE EXEMPTION, and it is the only shape it covers: `needs:` plus an environment, under a
  // condition that does NOT survive a failed dependency. `release.yml`'s publishing job is this.
  for (const condition of ["    if: ${{ needs.first.outputs.is-release == 'true' }}\n", '']) {
    const flow = parseWorkflow('probe.yml', held(`    needs: first\n${condition}`));
    assert.deepEqual(dependencyFindings(flow), [], `an environment-held job was refused under ${JSON.stringify(condition)}`);
  }

  // AND THE REFUSAL IT ADDS, which nothing refused before this rule inverted: the source's own
  // remedy, applied to a job that deploys, runs the deployment on a failed dependency.
  for (const condition of ['${{ always() }}', '${{ !cancelled() }}', "${{ always() && needs.first.outputs.go == 'y' }}"]) {
    const findings = dependencyFindings(parseWorkflow('probe.yml', held(`    needs: first\n    if: ${condition}\n`)));
    assert.equal(findings.length, 1, `${condition} on a deploying job was accepted`);
    assert.match(describe(findings[0]), /must NOT run when the job it depends on failed/);
    assert.doesNotMatch(describe(findings[0]), /Use `always\(\)` with `needs`/, 'that advice would be the defect here');
  }

  // THE INVERSION IS KEYED ON THE ENVIRONMENT AND ON NOTHING ELSE. The same job without one is
  // still refused for the reason it always was, so the exemption cannot be reached by any job that
  // is not making a deployment.
  const bare = parseWorkflow('probe.yml', reusable(`${JOB('first')}${JOB('second', "    needs: first\n    if: ${{ needs.first.outputs.is-release == 'true' }}\n")}`));
  assert.equal(dependencyFindings(bare).length, 1, 'a job with no environment still has to survive its dependency');
  assert.match(describe(dependencyFindings(bare)[0]), /Use `always\(\)` with `needs`/);

  // Both spellings of `environment:` reach it, so the flow-mapping form is not a way around the
  // refusal above.
  const mapping = parseWorkflow(
    'probe.yml',
    reusable(`${JOB('first')}${JOB('second', '    environment:\n      name: release\n    needs: first\n    if: ${{ always() }}\n')}`),
  );
  assert.equal(dependencyFindings(mapping).length, 1, 'the mapping spelling of `environment:` must reach the rule too');
});

test('AC-5: `needs:` is found in every spelling, so a flow or block sequence is not read as no dependency', () => {
  const spellings = ['    needs: first\n', '    needs: [first]\n', '    needs:\n      - first\n'];
  for (const needs of spellings) {
    const flow = parseWorkflow('probe.yml', reusable(`${JOB('first')}${JOB('second', needs)}`));
    assert.equal(
      dependencyFindings(flow).length,
      1,
      `${JSON.stringify(needs)} was read as declaring no dependency, so the guard passed over it`,
    );
  }
});

test('AC-6: a dependent job with no surviving condition fails the checks, naming the file and the job', () => {
  const dir = workflowDir({
    'probe.yml': reusable(`${JOB('first')}${JOB('second', '    needs: first\n')}`),
  });
  const result = examine(dir);
  const findings = result.reusables.flatMap(dependencyFindings);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].file, 'probe.yml');
  assert.equal(findings[0].job, 'second');
  // The message a maintainer actually reads carries both, since a file alone does not locate a job
  // in a workflow with three of them.
  const message = describe(findings[0]);
  assert.match(message, /probe\.yml/);
  assert.match(message, /`second`/);
  assert.throws(() => assertExamination(result, 'probe'), /probe\.yml/);
});

test('AC-6: the refusal reaches every reusable, not only the first one with a finding', () => {
  const dir = workflowDir({
    'one.yml': reusable(`${JOB('a')}${JOB('b', '    needs: a\n')}`),
    'two.yml': reusable(`${JOB('c')}${JOB('d', '    needs: c\n    if: ${{ success() }}\n')}`),
    'three.yml': reusable(`${JOB('e')}${JOB('f', '    needs: e\n    if: ${{ always() }}\n')}`),
  });
  const findings = examine(dir).reusables.flatMap(dependencyFindings);
  assert.deepEqual(
    findings.map((finding) => `${finding.file}:${finding.job}`),
    ['one.yml:b', 'two.yml:d'],
  );
});

test('AC-6: a job that depends on another job in a workflow with NO `workflow_call` is not this rule\'s business', () => {
  // The criterion is about what is PUBLISHED. A caller-side workflow here emits a context in this
  // repository only, where a skip is visible to the person who wrote it, and widening the rule would
  // be a change to files this spec does not own.
  const dir = workflowDir({
    'local.yml': `name: local\non:\n  push:\n    branches: [main]\njobs:\n${JOB('a')}${JOB('b', '    needs: a\n')}`,
    'published.yml': reusable(JOB('only')),
  });
  const result = examine(dir);
  assert.deepEqual(result.reusables.map((flow) => flow.name), ['published.yml']);
  assertExamination(result, 'published only');
});

test('AC-7: an examination that finds no reusable workflow fails rather than reporting compliance', () => {
  const dir = workflowDir({
    'local.yml': `name: local\non:\n  push:\n    branches: [main]\njobs:\n${JOB('a')}`,
  });
  const result = examine(dir);
  assert.deepEqual(result.problems, [], 'the file itself was readable, so the refusal must be about the empty set');
  assert.deepEqual(result.reusables, []);
  assert.throws(
    () => assertExamination(result, 'no reusable'),
    /read no published reusable and measured nothing/,
  );
});

test('AC-7: an empty workflow directory is the same refusal, not a clean tree', () => {
  assert.throws(() => assertExamination(examine(workflowDir({})), 'empty'), /measured nothing/);
});

test('AC-8: a workflow file that cannot be read fails naming it, and the rest is not reported clean', () => {
  // A directory at a workflow path: `readFileSync` refuses it, which is the shape of every read this
  // examination can lose. The compliant reusable beside it is what makes the case bite.
  const dir = workflowDir({ 'good.yml': reusable(JOB('only')), 'broken.yml': null });
  const result = examine(dir);
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /^broken\.yml could not be read/);
  assert.deepEqual(result.reusables.map((flow) => flow.name), ['good.yml']);
  assert.throws(() => assertExamination(result, 'unreadable'), /broken\.yml could not be read/);
});

test('AC-8: a workflow with no `on:` block fails naming it, and is not passed over', () => {
  const dir = workflowDir({
    'good.yml': reusable(JOB('only')),
    'headless.yml': `name: headless\njobs:\n${JOB('a')}`,
  });
  const result = examine(dir);
  assert.deepEqual(result.problems, ['headless.yml declares no `on:` block, so nothing here can say what starts it']);
  assert.throws(() => assertExamination(result, 'headless'), /headless\.yml declares no `on:` block/);
});

test('AC-8: a reusable with no `jobs:` block is a finding, not zero findings', () => {
  const flow = parseWorkflow('empty.yml', 'name: empty\non:\n  workflow_call:\n');
  assert.deepEqual(dependencyFindings(flow).map((finding) => finding.reason), [
    'carries a `workflow_call` trigger and no `jobs:` block',
  ]);
});

test('AC-9: the tree as this change leaves it passes, and every job that declares a dependency is named', () => {
  const result = examine(join(REPO, WORKFLOWS));
  assertExamination(result, WORKFLOWS);
  // The guard introduces no red on the tree, and the reason it is compliant is stated rather than
  // assumed. THE SET IS PINNED WHOLE rather than asserted empty: it was empty when this rule
  // landed, and `release.yml`'s environment split then added the first and only member, so an
  // empty-set assertion would have had to be deleted while a pinned set makes the next one visible.
  const withDependencies = [];
  for (const flow of result.flows) {
    for (const job of keysOf(flow.jobs)) {
      if (declaresDependency(under(flow.jobs, job))) withDependencies.push(`${flow.name}:${job}`);
    }
  }
  //
  // THE SECOND MEMBER, `finalize`, PASSES THROUGH THE ORDINARY RULE. It holds no environment, so it
  // carries `!cancelled()` like any other dependent job and is not skipped by a failed `version`.
  // That is safe for it rather than merely compliant: it only cuts a GitHub release for a version npm
  // already serves, and the output its condition reads is written below the protection gate, so a
  // refused gate still leaves it skipped (`test/environment-gate.test.mjs`, AC9, pins that chain).
  //
  // THE THIRD MEMBER, `self-check.yml:quality-artifacts`, IS NO CALLER'S CONTEXT. `self-check.yml` has
  // no `workflow_call`, so the rule above does not reach it: it reads the artifacts the two scheduled
  // reusables kept, and has nothing to read when either of them failed, which is already red.
  //
  // THE FOURTH, `self-check.yml:performance-artifacts`, IS NO CALLER'S CONTEXT EITHER, for the same
  // reason: it reads what `systems`' `bench-compare` kept, on a pull request.
  //
  // THE FIFTH, `self-check.yml:weekly-mutation-incremental`, IS NO CALLER'S CONTEXT EITHER: it calls
  // the weekly run a second time, after the first, so its shards restore what the first one saved.
  //
  // THE SIXTH, `weekly-mutation.yml:mutation`, PASSES THROUGH THE ORDINARY RULE: it carries
  // `!cancelled()`, so a failed shard does not skip it, and its first step fails it instead.
  //
  // THE SEVENTH, `ci.yml:verify`, PASSES THROUGH THE ORDINARY RULE: it carries `always()`, and its one
  // step fails it unless both jobs it needs succeeded (`test/verify-aggregate.test.mjs`).
  assert.deepEqual(withDependencies, [
    'ci.yml:verify',
    'release.yml:release',
    'release.yml:finalize',
    'self-check.yml:weekly-mutation-incremental',
    'self-check.yml:quality-artifacts',
    'self-check.yml:performance-artifacts',
    'weekly-mutation.yml:mutation',
  ]);
  const finalize = under(parseWorkflow('release.yml', read(join(WORKFLOWS, 'release.yml'))).jobs, 'finalize');
  assert.equal(holdsAnEnvironment(finalize), false, 'finalize must not hold an environment');
  assert.equal(survives(scalar(finalize, 'if') ?? ''), true, 'a dependent job without an environment must survive a failed dependency');

  // AND IT PASSES THROUGH THE INVERTED RULE, NOT THROUGH THE ORDINARY ONE. Said out loud because
  // the two answers are indistinguishable from a green test: this job holds a deployment
  // environment and carries a condition that does not survive a failed dependency, which is the
  // one shape the rule above exempts and the one it requires of a job that deploys.
  const release = under(parseWorkflow('release.yml', read(join(WORKFLOWS, 'release.yml'))).jobs, 'release');
  assert.equal(holdsAnEnvironment(release), true, 'the exemption is keyed on the environment, so it has to be there');
  assert.equal(survives(scalar(release, 'if') ?? ''), false, 'a publishing job must not run past a failed gate job');
});

// ---------------------------------------------------------------------------
// AC-10 and AC-11: the caller-visible surface, pinned
// ---------------------------------------------------------------------------
//
// A check-run context in a calling repository is named `<caller job id> / <inner job id>`. So
// renaming, removing or restructuring a job id in a published reusable silently detaches every
// caller ruleset entry that names it: no error anywhere, and no re-run that undoes it. Thirteen
// repositories call these at `@main`. The two assertions below are pinned WHOLE, at
// 56ce4c7504ab6bf2f7ec8ce5397afd828bda2daa, so a later rename has to be made on purpose.
//
// ONE ENTRY HAS MOVED SINCE THAT PIN, AND IT MOVED THE SAFE WAY. `release.yml` was split so the
// caller's `release` environment holds the publish path alone: `version` was ADDED and `release`,
// the id every caller's required-check configuration was written against, is unchanged and still
// belongs to the job that publishes. An added job id is a NEW context that no caller requires, so
// it detaches nothing; a renamed or removed one is what this pin exists to catch, and neither
// happened. Recorded here rather than in the diff, because the next reader of this table has to be
// able to tell an addition from a rename without going to the history.

/** Every job id of every published reusable, at the pin. */
const PUBLISHED_JOB_IDS = {
  // ADDED, NOT RENAMED: `bun` and `deno` are new contexts no caller's ruleset names, each skipped
  // unless the caller sets its input, and `verify`, `prepublish` and `actionlint` are where they were.
  //
  // ADDED, NOT RENAMED, AGAIN: `coverage-ratchet` and `mutation` are new contexts no caller's
  // ruleset names, each skipped unless the caller sets its input (and `mutation` on every event but
  // a pull request), and every id before them is where it was.
  //
  // ADDED, NOT RENAMED, A THIRD TIME: `scaling-gate` and `bench-compare` are new contexts no
  // caller's ruleset names, each skipped unless the caller sets its input (and `bench-compare` on
  // every event but a pull request), and every id before them is where it was.
  //
  // ADDED, NOT RENAMED, A FOURTH TIME: `checks` and `coverage` hold the work `verify` did, and
  // `verify` keeps its id and its matrix, so its contexts are the same strings. It now reports the
  // result of the two: `test/verify-aggregate.test.mjs` owns that.
  'ci.yml': ['checks', 'coverage', 'verify', 'prepublish', 'actionlint', 'bun', 'deno', 'coverage-ratchet', 'mutation', 'scaling-gate', 'bench-compare'],
  'codeql.yml': ['analyze'],
  'drift-check.yml': ['drift'],
  // ADDED, NOT RENAMED, and the distinction is the one this table exists to make legible. Both
  // files are new, so every id under them is a NEW context that no caller's ruleset names yet;
  // nothing above them moved. A repository adopting `gate-no-emdash.yml` reports
  // `<caller job id> / tracked-files` and `<caller job id> / messages` where its own single-job
  // gate reported one context, so its ruleset has to be edited in the same change. `messages` is
  // deliberately kept OUT of a required set: see that file's own header for the reason.
  'gate-no-emdash.yml': ['tracked-files', 'messages'],
  'gate-no-internal-refs.yml': ['public-surface'],
  // TWO FILES ADDED, AND NOT ONE ID MOVED. Each installing gate declares the job ids of the form it
  // copies, on purpose: a caller moving to one changes its `uses:` line and nothing else, and the
  // check-run context its ruleset requires is the same string before and after. These rows exist so
  // that a later edit which renames an id in the installing form, or grows a third job in it, is a
  // failure here rather than a caller's detached ruleset entry.
  'gate-no-emdash-install.yml': ['tracked-files', 'messages'],
  'gate-no-internal-refs-install.yml': ['public-surface'],
  'nightly-fuzz.yml': ['fuzz'],
  // TWO FILES ADDED, so `properties` and `mutation` are new contexts. Each runs on a schedule the
  // caller writes, never on a pull request, so no ruleset has a reason to require either.
  'nightly-properties.yml': ['properties'],
  // ADDED, NOT RENAMED: `shard` is a new context, one per matrix entry, and `mutation` still names
  // the job that holds each package's score to its floor.
  'weekly-mutation.yml': ['shard', 'mutation'],
  // ADDED, NOT RENAMED. A new file, so `conventional-commits` is a new context no caller's ruleset
  // names yet. It carries no condition and no `needs:`, so a caller may require it.
  'pr-title.yml': ['conventional-commits'],
  // ADDED, NOT RENAMED: `finalize` is a new context no caller's ruleset names, and `version` and
  // `release` are where they were. It is skipped on every run that has no promoted version owed a
  // release, which is nearly all of them, and a skipped context requires nothing of anyone.
  'release.yml': ['version', 'release', 'finalize'],
  'scorecard.yml': ['analysis'],
};

/**
 * The job ids of the reusables this repository calls only from inside itself.
 *
 * These are check-run contexts of THIS repository and of no other, so an addition here reaches
 * nobody's ruleset. They are pinned all the same: a job that vanishes from a self-called reusable is
 * a measurement that stopped being taken, and the run stays green either way.
 */
const SELF_CALLED_JOB_IDS = {
  'workflow-sha-probe.yml': ['probe'],
};

/** Every workflow offering `workflow_call` and its job ids, published or self-called. */
const REUSABLE_JOB_IDS = { ...PUBLISHED_JOB_IDS, ...SELF_CALLED_JOB_IDS };

/** Every workflow file and its job ids, at the pin: the whole context surface this repository emits. */
const EVERY_JOB_ID = {
  ...REUSABLE_JOB_IDS,
  'no-emdash.yml': ['no-emdash', 'no-emdash-messages'],
  'org-defaults-coverage.yml': ['org-defaults-coverage'],
  'publish-reference.yml': ['publish-reference'],
  // ADDED, NOT RENAMED: `systems` runs `ci.yml` against the fixture on every system and runtime.
  // ADDED, NOT RENAMED: the two scheduled reusables run against the fixture, and `quality-artifacts`
  // reads what they kept.
  // ADDED, NOT RENAMED: `performance-artifacts` reads what `systems`' `bench-compare` kept.
  // ADDED, NOT RENAMED: `weekly-mutation-incremental` calls the weekly run again, after the first,
  // and `release-gates` runs the scripts `release.yml` runs before a publish.
  'self-check.yml': ['actionlint', 'scripts', 'package-lists', 'systems', 'nightly-properties', 'weekly-mutation', 'weekly-mutation-incremental', 'weekly-mutation-one-shard', 'quality-artifacts', 'release-gates', 'performance-artifacts'],
  'self-codeql.yml': ['codeql'],
  'self-pr-title.yml': ['pr-title'],
  'self-scorecard.yml': ['scorecard'],
  'self-workflow-sha-probe.yml': ['workflow-sha'],
};

test('AC-10: every job id in every published reusable is unchanged from the pin', () => {
  const result = examine(join(REPO, WORKFLOWS));
  assert.deepEqual(result.problems, []);
  const found = {};
  for (const flow of result.reusables) found[flow.name] = keysOf(flow.jobs);
  assert.deepEqual(
    found,
    REUSABLE_JOB_IDS,
    'a job id in a reusable moved. A caller ruleset naming `<caller job>/<inner job>` is ' +
      'detached by that with no error, on thirteen repositories, and no re-run undoes it.',
  );
  // ... AND THE PUBLISHED HALF ON ITS OWN, so a caller-facing id cannot move behind the wider
  // comparison above by being traded for an entry in the self-called half. This is the assertion
  // the thirteen repositories depend on; the one above is the whole surface.
  assert.deepEqual(
    Object.fromEntries(Object.entries(found).filter(([name]) => PUBLISHED_REUSABLES.includes(name))),
    PUBLISHED_JOB_IDS,
    'a job id a calling repository can require moved, or a published reusable stopped being one',
  );
});

test('AC-11: the set of workflows offering `workflow_call` is unchanged from the pin', () => {
  const result = examine(join(REPO, WORKFLOWS));
  assert.deepEqual(
    result.reusables.map((flow) => flow.name),
    Object.keys(REUSABLE_JOB_IDS).sort(),
    'a workflow gained or lost `workflow_call`, which changes what a caller can name',
  );
  // The two halves are named in two places in this file, and they have to agree or one of them is
  // describing a tree that is not there.
  assert.deepEqual(Object.keys(REUSABLE_JOB_IDS).sort(), EVERY_REUSABLE);
  assert.deepEqual(Object.keys(SELF_CALLED_JOB_IDS).sort(), SELF_CALLED_REUSABLES.slice().sort());
  assert.deepEqual(Object.keys(PUBLISHED_JOB_IDS).sort(), PUBLISHED_REUSABLES.slice().sort());
});

test('AC-11: every check-run context this repository emits is pinned, so a new one is deliberate', () => {
  const result = examine(join(REPO, WORKFLOWS));
  assert.deepEqual(result.problems, []);
  const found = {};
  for (const flow of result.flows) found[flow.name] = keysOf(flow.jobs);
  assert.deepEqual(
    found,
    EVERY_JOB_ID,
    'a job was added, removed or renamed. Every job is a check-run context, and a context is what a ' +
      'ruleset names.',
  );
});

// ---------------------------------------------------------------------------
// AC-12: the allowance is scoped, and it relaxes nothing that already stood
// ---------------------------------------------------------------------------
//
// THE BOUNDARY, stated once. `always()` on a job that declares `needs:` keeps a dependent job
// running, which is the documented remedy for the third route. The same call on a CHECK'S OWN
// FAILURE PATH turns a real failure into a green run, which is the defect two other test files
// already refuse. Different subjects, opposite effects, one spelling. This file permits the first
// and asserts, below, that the second is still refused.

/** The constructs those two files ban, re-derived here rather than imported from a test module. */
const SUPPRESSING = [
  { what: 'a condition that survives a failed dependency', pattern: /\b(always|failure)\s*\(\s*\)/ },
  { what: 'a condition that survives a cancellation', pattern: /!\s*cancelled\s*\(\s*\)/ },
];

/** Every suppressing condition in this workflow's CODE lines, so prose saying why it is absent is safe. */
function suppressorFindings(name, text) {
  const findings = [];
  for (const line of code(text)) {
    for (const { what, pattern } of SUPPRESSING) {
      if (pattern.test(line)) findings.push(`${name} carries ${what}: ${line.trim()}`);
    }
  }
  return findings;
}

const SAME_REPO_CALL = /^\.\/\.github\/workflows\/([\w.-]+)$/;

/**
 * The paths where this repository already forbids those conditions, DERIVED rather than listed: the
 * two self-analysis callers plus whatever reusable each one's `uses:` line actually names, which is
 * how `test/self-scan.test.mjs` derives it, plus the org-defaults check's own workflow.
 */
function protectedPaths() {
  const names = new Set(['org-defaults-coverage.yml']);
  for (const caller of ['self-codeql.yml', 'self-scorecard.yml']) {
    names.add(caller);
    const flow = parseWorkflow(caller, read(join(WORKFLOWS, caller)));
    assert.equal(flow.failure, null, `${caller}: ${flow.failure}`);
    const ids = keysOf(flow.jobs);
    assert.equal(ids.length, 1, `${caller} is a thin caller and should declare exactly one job`);
    const uses = scalar(under(flow.jobs, ids[0]), 'uses');
    const match = SAME_REPO_CALL.exec(uses ?? '');
    assert.notEqual(match, null, `${caller} calls ${uses}, so the protected path cannot be derived`);
    names.add(match[1]);
  }
  return [...names].sort();
}

test('AC-12: the paths where a suppressing condition is already forbidden still carry none', () => {
  const paths = protectedPaths();
  assert.deepEqual(paths, [
    'codeql.yml',
    'org-defaults-coverage.yml',
    'scorecard.yml',
    'self-codeql.yml',
    'self-scorecard.yml',
  ]);
  for (const name of paths) {
    assert.deepEqual(
      suppressorFindings(name, read(join(WORKFLOWS, name))),
      [],
      `${name} is on a path where a check's own failure must red the run`,
    );
  }
});

test('AC-12: the allowance cannot fire on a protected path, and would not excuse the condition if it did', () => {
  const both = reusable(`${JOB('first')}${JOB('second', '    needs: first\n    if: ${{ always() }}\n')}`);
  // The dependency rule is satisfied by this shape. That is the whole of what this change permits.
  assert.deepEqual(dependencyFindings(parseWorkflow('probe.yml', both)), []);
  // The protected-path prohibition is not, and it takes no exemption for a job that declares
  // `needs:`. So the same file on a protected path is still refused, which is the boundary.
  assert.deepEqual(suppressorFindings('probe.yml', both), [
    'probe.yml carries a condition that survives a failed dependency: if: ${{ always() }}',
  ]);
  // And it cannot arise there today anyway: no job on a protected path declares a dependency.
  for (const name of protectedPaths()) {
    const flow = parseWorkflow(name, read(join(WORKFLOWS, name)));
    for (const job of keysOf(flow.jobs)) {
      assert.equal(
        declaresDependency(under(flow.jobs, job)),
        false,
        `${name}'s ${job} job declares a dependency on a path where the remedy for one is forbidden`,
      );
    }
  }
});

test('AC-12: neither existing prohibition was deleted or narrowed to make room for this one', () => {
  for (const file of ['test/self-scan.test.mjs', 'test/org-defaults-coverage.test.mjs']) {
    const text = read(file);
    const start = text.indexOf('const SUPPRESSORS = [');
    assert.notEqual(start, -1, `${file} no longer declares a SUPPRESSORS list`);
    const list = text.slice(start, text.indexOf('];', start));
    for (const spelling of [/always\|failure/, /cancelled/, /continue-on-error/]) {
      assert.match(list, spelling, `${file}'s SUPPRESSORS list no longer bans ${spelling}`);
    }
  }
});

test('AC-12: only `verify` in `ci.yml` declares a dependency, so the docs-content host stays unconditionally reachable', () => {
  // Held by `test/ci-docs-content.test.mjs` already. Asserted again here because this change is the
  // one that makes a `needs:` legal to write anywhere, and the docs-content gate lives inside
  // `checks`, which nothing can skip. `verify` reports that job and `coverage`, whatever they did.
  const flow = parseWorkflow('ci.yml', read(join(WORKFLOWS, 'ci.yml')));
  for (const job of keysOf(flow.jobs)) {
    assert.equal(declaresDependency(under(flow.jobs, job)), job === 'verify', `ci.yml's ${job} job and its dependency`);
  }
});
