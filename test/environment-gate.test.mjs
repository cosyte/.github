// Tests for scripts/environment-gate.mjs, the gate that refuses a release when the calling
// repository's `release` environment is not a proven reviewer gate, and for the `release.yml` wiring
// that makes it one.
//
// WHAT THESE TESTS ARE FOR, said once so the individual cases read against it. The defect is not
// "an environment is misconfigured". It is that a `release` environment carrying NO protection rules
// produces a run INDISTINGUISHABLE from a genuinely gated one: same environment badge on the job,
// same green steps, no approval prompt, and nothing anywhere saying there was never anything to
// approve. Every arm below is really asking one question: does this pipeline still refuse when the
// only thing standing between an unreviewed change and a permanent npm publish is a comment?
//
// THE API IS A REAL SOCKET, NOT AN INJECTED FUNCTION. Each case stands up a `node:http` server and
// runs the REAL entry point as a REAL child process against it, so the argument parsing, the
// `fetch`, the classification and THE PROCESS EXIT STATUS are all in the measurement. A unit test of
// the predicate alone proves none of them, and the exit status is the whole mechanism by which a
// refusal reaches a caller as a failure.
//
// AND THE STUB RECORDS EVERY REQUEST IT IS SENT. Two properties are asserted from that log rather
// than from reading the source: the gate only ever issues GETs (it verifies and refuses, it never
// configures a caller's environment and never cancels a run), and the list reads are walked to
// exhaustion rather than sampled.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  branchPolicyFailure,
  evaluateEnvironment,
  hasRequiredReviewer,
  NO_PROTECTION_AT_ALL,
  normalizeRepository,
  permissionText,
  ruleKind,
  unreadableText,
} from '../scripts/environment-gate.mjs';
import {
  allSteps,
  conditionsOf,
  decomment,
  dependsOn,
  effectivePermissions,
  NPM_SECRET_REF,
  optsBackInAfterFailure,
  parseWorkflow,
  readWorkflow,
  STATUS_CHECK_FUNCTION,
  STEP_CONDITION_LINE,
  workflowEnv,
  workflowPermissions,
  workflowPreamble,
} from './workflow-reader.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, '../scripts/environment-gate.mjs');
const WORKFLOW = resolve(HERE, '../.github/workflows/release.yml');
const run = promisify(execFile);

const CALLER = 'cosyte/hl7';

// ── Payload fixtures, shaped after the two documented responses ─────────────────────────────────

const REVIEWER_RULE = {
  id: 1,
  node_id: 'MDQ6R2F0ZTE=',
  type: 'required_reviewers',
  reviewers: [{ type: 'User', reviewer: { login: 'noah', id: 1 } }],
};
/** The rule GitHub adds alongside a branch policy. It is not a reviewer and must not read as one. */
const BRANCH_POLICY_RULE = { id: 3, node_id: 'MDQ6R2F0ZTM=', type: 'branch_policy' };
const WAIT_TIMER_RULE = { id: 2, node_id: 'MDQ6R2F0ZTI=', type: 'wait_timer', wait_timer: 5 };

const CUSTOM_POLICY = { protected_branches: false, custom_branch_policies: true };
const PROTECTED_BRANCHES_POLICY = { protected_branches: true, custom_branch_policies: false };

/** The `Get an environment` payload, with only the fields this gate reads varying. */
function environmentPayload({ rules = [], policy = null, name = 'release' } = {}) {
  return {
    id: 161088068,
    node_id: 'MDExOkVudmlyb25tZW50MQ==',
    name,
    url: `https://api.github.com/repos/${CALLER}/environments/${name}`,
    html_url: `https://github.com/${CALLER}/settings/environments/1/edit`,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    protection_rules: rules,
    deployment_branch_policy: policy,
  };
}

const COMPLIANT = environmentPayload({ rules: [REVIEWER_RULE, BRANCH_POLICY_RULE], policy: CUSTOM_POLICY });
const MAIN_ONLY = [{ id: 361471, node_id: 'MDE2OkdhdGVCcmFuY2hQb2xpY3kzNjE0NzE=', name: 'main', type: 'branch' }];

/** A `release` environment that exists and protects nothing. AC4's first input. */
const NO_PROTECTION = environmentPayload({ rules: [], policy: null });

const REVIEWER_WORDING = 'required reviewer: none configured on environment `release`';
const ALL_BRANCHES_WORDING = 'deployment branch policy: all branches';

// ── The stub API ────────────────────────────────────────────────────────────────────────────────

/**
 * A stand-in for the REST API over a real socket.
 *
 * `pageCap` exists because pagination is the point of two of the cases below: a server that answers
 * with fewer items than `per_page` asked for, while reporting the true `total_count`, is the shape
 * that catches a walk which stops after one page.
 */
async function startApi({
  repository = CALLER,
  environmentName = 'release',
  defaultBranch = 'main',
  visibility = 'public',
  environment = null,
  environments = null,
  branchPolicies = [],
  pageCap = 100,
  neverConverge = false,
  status = {},
  rawBody = {},
} = {}) {
  /** @type {{method: string, path: string, search: string}[]} */
  const requests = [];

  const paged = (items, key, search) => {
    const perPage = Math.min(Number(search.get('per_page') || 30), pageCap);
    const page = Number(search.get('page') || 1);
    const slice = neverConverge ? items.slice(0, perPage) : items.slice((page - 1) * perPage, page * perPage);
    return { status: 200, body: { total_count: neverConverge ? items.length + 10_000 : items.length, [key]: slice } };
  };

  const routes = (pathname, search) => {
    if (pathname === `/repos/${repository}`) {
      if (status.repo) return { status: status.repo, body: { message: 'nope' } };
      if (rawBody.repo !== undefined) return { status: 200, raw: rawBody.repo };
      return {
        status: 200,
        body: {
          full_name: repository,
          private: visibility === 'private',
          visibility,
          ...(defaultBranch === null ? {} : { default_branch: defaultBranch }),
        },
      };
    }
    if (pathname === `/repos/${repository}/environments`) {
      if (status.environments) return { status: status.environments, body: { message: 'nope' } };
      if (environments === null) return { status: 500, body: { message: 'the list read was not expected here' } };
      return paged(environments, 'environments', search);
    }
    if (pathname === `/repos/${repository}/environments/${environmentName}`) {
      if (status.environment) return { status: status.environment, body: { message: 'nope' } };
      if (rawBody.environment !== undefined) return { status: 200, raw: rawBody.environment };
      if (environment === null) return { status: 404, body: { message: 'Not Found' } };
      return { status: 200, body: environment };
    }
    if (pathname === `/repos/${repository}/environments/${environmentName}/deployment-branch-policies`) {
      if (status.branchPolicies) return { status: status.branchPolicies, body: { message: 'nope' } };
      return paged(branchPolicies, 'branch_policies', search);
    }
    return undefined;
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    requests.push({ method: req.method ?? '', path: url.pathname, search: url.search });
    const answer = routes(url.pathname, url.searchParams) ?? { status: 404, body: { message: 'Not Found' } };
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(answer.raw !== undefined ? answer.raw : JSON.stringify(answer.body ?? null));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  return { base, requests, close: () => new Promise((done) => server.close(() => done(undefined))) };
}

/** Run the CLI exactly as release.yml does, and return { code, stdout, stderr } separately. */
async function runGate({ repository = CALLER, api, environment = 'release', env = {} } = {}) {
  const args = [SCRIPT, '--repository', repository, '--environment', environment];
  if (api) args.push('--api', api);
  const childEnv = {
    ...process.env,
    // Never inherit the surrounding run's own GitHub identity: these tests must depend on nothing
    // but what they pass in, and a real token must never be sent to a socket a test opened.
    GH_TOKEN: 'ghs_test_token_not_a_credential',
    GITHUB_TOKEN: '',
    GITHUB_REPOSITORY: '',
    GITHUB_API_URL: '',
    DEFAULT_BRANCH_HINT: '',
    ...env,
  };
  try {
    const { stdout, stderr } = await run(process.execPath, args, { encoding: 'utf8', env: childEnv });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

/** Stand up the stub, drive the real CLI against it, tear the stub down. */
async function gateAgainst(stubOptions, gateOptions = {}) {
  const api = await startApi(stubOptions);
  try {
    const result = await runGate({ api: api.base, ...gateOptions });
    return { ...result, requests: api.requests };
  } finally {
    await api.close();
  }
}

// ── The passing arm ─────────────────────────────────────────────────────────────────────────────

test('a required reviewer plus a default-branch-only policy passes, and the run continues', async () => {
  const { code, stdout, requests } = await gateAgainst({ environment: COMPLIANT, branchPolicies: MAIN_ONLY });
  assert.equal(code, 0, 'a compliant caller must not be refused');
  assert.match(stdout, /verdict: protected/);
  assert.match(stdout, /requires at least one reviewer/);
  assert.doesNotMatch(stdout, /::error/);

  // IT VERIFIES AND REFUSES. IT NEVER CONFIGURES. Bringing a non-compliant caller into compliance is
  // a change in that caller's own repository, and a gate that could write the rule it checks is not
  // a gate. Asserted from the request log rather than from reading the source.
  assert.deepEqual([...new Set(requests.map((r) => r.method))], ['GET']);
});

test('the passing rule is the LITERAL default branch, whatever that repository calls it', async () => {
  // The default branch is in neither environment payload, so a gate that hardcoded `main` would
  // refuse every caller that does not use it. This one reads it, so `develop` passes on its own terms.
  const { code, stdout } = await gateAgainst({
    defaultBranch: 'develop',
    environment: COMPLIANT,
    branchPolicies: [{ id: 1, name: 'develop', type: 'branch' }],
  });
  assert.equal(code, 0);
  assert.match(stdout, /default branch `develop`/);
});

// ── AC4: no protection at all is ONE case with ONE wording ──────────────────────────────────────

test('a `release` environment returned with an EMPTY protection set refuses, naming both rules', async () => {
  const { code, stdout } = await gateAgainst({ environment: NO_PROTECTION });
  assert.equal(code, 1, 'an environment that protects nothing must not publish');
  assert.match(stdout, /verdict: unprotected/);
  assert.ok(stdout.includes(REVIEWER_WORDING), stdout);
  assert.ok(stdout.includes(ALL_BRANCHES_WORDING), stdout);
  assert.ok(stdout.includes(CALLER), 'the refusal must name the calling repository');
  assert.match(stdout, /NOTHING HAS BEEN PACKED AND NOTHING HAS BEEN PUBLISHED/);
  assert.match(stdout, /::error title=The caller's release environment is not a proven reviewer gate::/);
});

// WHAT THE GATE PROVES IS A REQUIRED REVIEWER, NOT WHO OR WHAT APPROVES. An approved maintainer
// account approves the `release` environment, and a patch release may be approved by an automated
// session working under it, so no verdict calls the gate a human one.
test('no verdict or refusal calls the environment a human gate: it is a reviewer gate', async () => {
  const passed = await gateAgainst({ environment: COMPLIANT, branchPolicies: MAIN_ONLY });
  const refused = await gateAgainst({ environment: NO_PROTECTION });
  const texts = [
    passed.stdout,
    refused.stdout,
    permissionText(CALLER, 'release', 'HTTP 403'),
    unreadableText(CALLER, 'release', 'HTTP 502'),
  ];
  for (const text of texts) {
    assert.doesNotMatch(text, /human/i, text);
    assert.match(text, /reviewer gate/, text);
  }
});

// THE POINT OF AC4, AND THE ONE ASSERTION THAT CANNOT BE MADE BY READING EITHER CASE ALONE. An
// environment created automatically on first reference and one a maintainer created and left
// unprotected produce an IDENTICAL payload, so no run can separate them. The two INPUTS that can
// present "no protection at all" therefore have to produce one refusal, byte for byte: a second
// wording would invite a reader to believe the run could tell which case it was in.
test('a successfully-read environment list with no `release` refuses with the SAME text, byte for byte', async () => {
  const empty = await gateAgainst({ environment: NO_PROTECTION });
  const absent = await gateAgainst({
    environment: null, // the single read 404s
    environments: [
      environmentPayload({ name: 'staging', rules: [REVIEWER_RULE] }),
      environmentPayload({ name: 'preview' }),
      environmentPayload({ name: 'docs' }),
    ],
  });

  assert.equal(absent.code, 1);
  assert.equal(absent.code, empty.code);
  assert.equal(absent.stdout, empty.stdout, 'AC4: one case, one wording, and no way to tell them apart');

  // And the list read really did happen, so the 404 was disambiguated rather than assumed.
  assert.ok(absent.requests.some((r) => r.path === `/repos/${CALLER}/environments`));
  // No wording anywhere distinguishes them, including the words a careless message would reach for.
  assert.doesNotMatch(absent.stdout, /auto-?creat/i);
  assert.doesNotMatch(absent.stdout, /not configured yet|does not exist/i);
});

test('an environment carrying only a wait timer is an environment carrying no reviewer', async () => {
  const { code, stdout } = await gateAgainst({
    environment: environmentPayload({ rules: [WAIT_TIMER_RULE], policy: CUSTOM_POLICY }),
    branchPolicies: MAIN_ONLY,
  });
  assert.equal(code, 1, 'a delay is not a human');
  assert.ok(stdout.includes(REVIEWER_WORDING));
});

test('a required-reviewers rule with an EMPTY reviewer list is no reviewer at all', async () => {
  const { code, stdout } = await gateAgainst({
    environment: environmentPayload({ rules: [{ ...REVIEWER_RULE, reviewers: [] }], policy: CUSTOM_POLICY }),
    branchPolicies: MAIN_ONLY,
  });
  assert.equal(code, 1);
  assert.ok(stdout.includes(REVIEWER_WORDING));
});

// ── AC5: only the rule actually missing is named ────────────────────────────────────────────────

test('AC5: a reviewer with no branch policy names the branch policy and NOT the reviewer', async () => {
  const { code, stdout } = await gateAgainst({
    environment: environmentPayload({ rules: [REVIEWER_RULE], policy: null }),
  });
  assert.equal(code, 1);
  assert.ok(stdout.includes(ALL_BRANCHES_WORDING), stdout);
  assert.ok(!stdout.includes(REVIEWER_WORDING), 'a rule that IS satisfied must not be reported as missing');
});

test('AC5: a default-branch-only policy with no reviewer names the reviewer and NOT the policy', async () => {
  const { code, stdout } = await gateAgainst({
    environment: environmentPayload({ rules: [BRANCH_POLICY_RULE], policy: CUSTOM_POLICY }),
    branchPolicies: MAIN_ONLY,
  });
  assert.equal(code, 1);
  assert.ok(stdout.includes(REVIEWER_WORDING), stdout);
  assert.ok(!stdout.includes('deployment branch policy:'), 'the branch policy is satisfied and must not be named');
});

// ── One fixture per refusing row of the branch-policy table ─────────────────────────────────────

const BRANCH_POLICY_ROWS = [
  {
    row: 'no policy object at all (all branches deploy)',
    policy: null,
    policies: [],
    wording: 'deployment branch policy: all branches',
  },
  {
    row: 'protected-branches-only',
    policy: PROTECTED_BRANCHES_POLICY,
    policies: [],
    wording: 'deployment branch policy: protected branches, not the default branch `main`',
  },
  {
    row: 'custom, one pattern, a wildcard that merely matches',
    policy: CUSTOM_POLICY,
    policies: [{ id: 1, name: 'main*', type: 'branch' }],
    wording: 'deployment branch policy: pattern `main*` is not the literal default branch `main`',
  },
  {
    row: 'custom, more than one branch pattern',
    policy: CUSTOM_POLICY,
    policies: [
      { id: 1, name: 'main', type: 'branch' },
      { id: 2, name: 'release/*', type: 'branch' },
    ],
    wording: 'deployment branch policy: patterns `main, release/*` exceed the default branch `main`',
  },
  {
    row: 'custom, contains a tag pattern',
    policy: CUSTOM_POLICY,
    policies: [
      { id: 1, name: 'main', type: 'branch' },
      { id: 2, name: 'v1', type: 'tag' },
    ],
    wording: 'deployment branch policy: tag pattern `v1` present',
  },
];

for (const { row, policy, policies, wording } of BRANCH_POLICY_ROWS) {
  test(`branch policy row refuses and is named exactly: ${row}`, async () => {
    const { code, stdout } = await gateAgainst({
      environment: environmentPayload({ rules: [REVIEWER_RULE], policy }),
      branchPolicies: policies,
    });
    assert.equal(code, 1, `${row} must refuse`);
    assert.ok(stdout.includes(wording), `${row}\nexpected: ${wording}\ngot:\n${stdout}`);
    // The reviewer is present in every one of these, so naming it would be the AC5 defect.
    assert.ok(!stdout.includes(REVIEWER_WORDING), row);
    // And exactly one branch-policy wording, never two.
    assert.equal(stdout.split('deployment branch policy:').length - 1, 1, row);
  });
}

// PROTECTED-BRANCHES-ONLY IS REFUSED DELIBERATELY, not accepted as a near miss. The set of protected
// branches is caller state this workflow cannot enumerate or bound from the environment payload, and
// "If no branch protection rules are defined for any branch in the repository, then all branches can
// deploy" -- so accepting it would be accepting an unproven claim, which is the exact failure this
// phase closes.
test('protected-branches-only is a refusal and says which branch it wanted instead', async () => {
  const { code, stdout } = await gateAgainst({
    defaultBranch: 'trunk',
    environment: environmentPayload({ rules: [REVIEWER_RULE], policy: PROTECTED_BRANCHES_POLICY }),
  });
  assert.equal(code, 1);
  assert.ok(stdout.includes('deployment branch policy: protected branches, not the default branch `trunk`'), stdout);
});

// ── AC2 and AC9: the unreadable paths ───────────────────────────────────────────────────────────

for (const refusedStatus of [401, 403]) {
  test(`a ${refusedStatus} on the environment read is a PERMISSION refusal that names the grant`, async () => {
    const { code, stdout } = await gateAgainst({ status: { environment: refusedStatus } });
    assert.equal(code, 1, 'unreadable protection is not proof of protection');
    assert.match(stdout, /verdict: unreadable-permission/);
    assert.ok(stdout.includes(CALLER), 'AC2: the refusal must name the repository');
    assert.ok(stdout.includes(`HTTP ${refusedStatus}`), 'AC2: and why it could not read them');

    // AC9's first half: the permission AND the place it is granted.
    assert.ok(stdout.includes('`actions: read`'), stdout);
    assert.ok(stdout.includes('calling job'), stdout);
    assert.match(stdout, /jobs:\n {6}release:\n {8}permissions:\n {10}actions: read/);

    // AC9's second half, and it is the half a helpful-sounding message gets wrong: this run
    // established NOTHING about that environment, so it must not report it as unprotected, as
    // absent, or as short of a protection rule. A maintainer sent to inspect a correctly configured
    // environment by a permission error loses the actual diagnosis.
    for (const forbidden of [/unprotected/i, /absent/i, /missing a protection rule/i, /none configured/i]) {
      assert.doesNotMatch(stdout, forbidden, `a permission refusal must not say ${forbidden}`);
    }
    assert.ok(!stdout.includes('deployment branch policy:'), 'nor may it report a branch-policy finding');
  });
}

test('a permission refusal on the LIST read is classified the same way, not as an absent environment', async () => {
  // The single read 404s and the list read is then refused. That combination must NOT be read as
  // "there is no `release`": a 404 is ambiguous between absent and not-permitted, and the list is
  // exactly the read that would have disambiguated it.
  const { code, stdout } = await gateAgainst({ environment: null, status: { environments: 403 } });
  assert.equal(code, 1);
  assert.match(stdout, /verdict: unreadable-permission/);
  assert.ok(!stdout.includes(REVIEWER_WORDING), 'an unreadable list is not an unprotected environment');
});

const OTHER_UNREADABLE = [
  { label: 'a 500', options: { status: { environment: 500 } }, reason: 'HTTP 500' },
  { label: 'a rate limit', options: { status: { environment: 429 } }, reason: 'HTTP 429' },
  { label: 'a 502', options: { status: { environment: 502 } }, reason: 'HTTP 502' },
  {
    label: 'a body that does not parse',
    options: { rawBody: { environment: '<html>upstream error</html>' } },
    reason: 'does not parse as JSON',
  },
];

for (const { label, options, reason } of OTHER_UNREADABLE) {
  test(`${label} fails the run as unreadable, naming the repository and the reason`, async () => {
    const { code, stdout } = await gateAgainst(options);
    assert.equal(code, 1);
    assert.match(stdout, /verdict: unreadable\n/);
    assert.ok(stdout.includes(CALLER), 'AC2: the repository');
    assert.ok(stdout.includes(reason), `AC2: and why. got:\n${stdout}`);
    // It is NOT the "no protection configured" case and must not borrow its wording.
    assert.ok(!stdout.includes(REVIEWER_WORDING), label);
    assert.ok(!stdout.includes(ALL_BRANCHES_WORDING), label);
    // Nor is it the permission case: nothing here is fixed by granting `actions: read`.
    assert.doesNotMatch(stdout, /verdict: unreadable-permission/);
  });
}

test('a transport failure is unreadable too, and it refuses rather than warning', async () => {
  const api = await startApi({ environment: COMPLIANT, branchPolicies: MAIN_ONLY });
  const base = api.base;
  await api.close(); // nothing is listening now
  const { code, stdout } = await runGate({ api: base });
  assert.equal(code, 1, 'a gate that cannot read anything must not pass the run');
  assert.match(stdout, /verdict: unreadable\n/);
  assert.match(stdout, /could not be reached/);
  assert.ok(stdout.includes(CALLER));
});

// ── AC8: one caller, both visibilities, one rule and one wording ────────────────────────────────
//
// AC8 is counterfactual and about ONE repository hypothetically flipped, never two real callers:
// AC2 and AC3 oblige every refusal to name its own repository, so a byte comparison across two
// DIFFERENT callers could only be greened by dropping that name, which violates both. The comparison
// is therefore modulo the repository identifier, and both halves of that are asserted here.

test('AC8: one caller flipped between private and public refuses identically, byte for byte', async () => {
  const config = { environment: environmentPayload({ rules: [REVIEWER_RULE], policy: null }) };
  const asPublic = await gateAgainst({ ...config, visibility: 'public' });
  const asPrivate = await gateAgainst({ ...config, visibility: 'private' });

  assert.equal(asPrivate.code, asPublic.code, 'the same rule reaches the same outcome');
  assert.equal(asPrivate.code, 1);
  assert.equal(asPrivate.stdout, asPublic.stdout, 'and emits the same refusal text');
  // No plan-availability clause and no private-caller clause anywhere in it.
  assert.doesNotMatch(asPrivate.stdout, /private|public|Enterprise|plan/i);
});

test('AC8: and the same caller flipped between visibilities PASSES identically when compliant', async () => {
  const config = { environment: COMPLIANT, branchPolicies: MAIN_ONLY };
  const asPublic = await gateAgainst({ ...config, visibility: 'public' });
  const asPrivate = await gateAgainst({ ...config, visibility: 'private' });
  assert.equal(asPublic.code, 0);
  assert.equal(asPrivate.code, 0);
  assert.equal(asPrivate.stdout, asPublic.stdout);
});

test('the comparison is modulo the repository identifier, and that identifier is really in there', async () => {
  // If the two texts were equal WITHOUT normalizing, the refusal would not be naming its repository,
  // which AC2 and AC3 both require. So this asserts the normalization is doing work.
  const config = { environment: environmentPayload({ rules: [REVIEWER_RULE], policy: null }) };
  const hl7 = await gateAgainst({ ...config, repository: 'cosyte/hl7' }, { repository: 'cosyte/hl7' });
  const dicom = await gateAgainst({ ...config, repository: 'cosyte/dicom' }, { repository: 'cosyte/dicom' });

  assert.notEqual(dicom.stdout, hl7.stdout, 'two different callers must not produce identical text');
  assert.equal(
    normalizeRepository(dicom.stdout, 'cosyte/dicom'),
    normalizeRepository(hl7.stdout, 'cosyte/hl7'),
    'and the only difference must be the identifier each one is obliged to name',
  );
});

// ── Pagination: "not in the list" is only true of an EXHAUSTIVE read ────────────────────────────

test('a caller with more than thirty environments is not refused for a `release` on a later page', async () => {
  // The list endpoint defaults to `per_page` 30. A walk that reads one page and stops would report
  // this caller as having no `release` at all and refuse a fully compliant repository.
  const many = [];
  for (let i = 0; i < 240; i += 1) many.push(environmentPayload({ name: `preview-${i}` }));
  many.push(COMPLIANT);
  for (let i = 0; i < 9; i += 1) many.push(environmentPayload({ name: `late-${i}` }));

  const { code, stdout, requests } = await gateAgainst({
    environment: null, // force the disambiguating list read
    environments: many,
    branchPolicies: MAIN_ONLY,
  });
  assert.equal(code, 0, `a compliant caller with ${many.length} environments must pass:\n${stdout}`);
  const pages = requests.filter((r) => r.path === `/repos/${CALLER}/environments`);
  assert.ok(pages.length > 1, 'the list must actually have been walked, not sampled');
  assert.ok(
    pages.every((r) => r.search.includes('per_page=100')),
    'and walked at the documented maximum page size',
  );
});

test('the walk honours total_count even when the server hands back a shorter page than asked for', async () => {
  const many = [];
  for (let i = 0; i < 40; i += 1) many.push(environmentPayload({ name: `preview-${i}` }));
  many.push(COMPLIANT);
  const { code } = await gateAgainst({
    environment: null,
    environments: many,
    branchPolicies: MAIN_ONLY,
    pageCap: 30,
  });
  assert.equal(code, 0);
});

// THE FALSE-GREEN DIRECTION, AND IT IS THE WORSE ONE. The branch-policy list paginates too. A walk
// that read one page of it would see `main` alone, conclude "exactly one pattern, and it is the
// default branch", and PASS a caller whose policy also admits `release/*`.
test('the branch-policy walk is exhaustive too, so a second pattern on page two still refuses', async () => {
  const { code, stdout } = await gateAgainst({
    environment: COMPLIANT,
    branchPolicies: [
      { id: 1, name: 'main', type: 'branch' },
      { id: 2, name: 'release/*', type: 'branch' },
    ],
    pageCap: 1,
  });
  assert.equal(code, 1, 'a second admitted pattern must not be invisible');
  assert.ok(stdout.includes('deployment branch policy: patterns `main, release/*` exceed the default branch `main`'), stdout);
});

test('a list walk that cannot be completed is UNREADABLE, never an absent environment', async () => {
  const { code, stdout } = await gateAgainst({
    environment: null,
    environments: [environmentPayload({ name: 'staging' })],
    neverConverge: true,
  });
  assert.equal(code, 1);
  assert.match(stdout, /verdict: unreadable\n/);
  assert.match(stdout, /refusing to treat a truncated list as a complete one/);
  assert.ok(!stdout.includes(REVIEWER_WORDING), 'a truncated read must not be reported as no protection');
});

// ── Where `default_branch` comes from, and what happens when it cannot be had ───────────────────

test('the default branch is read from the repository endpoint, on the same clock as the policy', async () => {
  const { code, requests } = await gateAgainst({
    defaultBranch: 'trunk',
    environment: COMPLIANT,
    branchPolicies: [{ id: 1, name: 'trunk', type: 'branch' }],
    // A STALE hint, of exactly the kind a renamed default branch leaves in an event payload. The
    // API value wins, so a compliant caller is not refused on the strength of it.
    env: {},
  }, { env: { DEFAULT_BRANCH_HINT: 'main' } });
  assert.equal(code, 0, 'the live value must win over the event payload');
  assert.ok(requests.some((r) => r.path === `/repos/${CALLER}`));
});

test('the `github` context value is the fallback when the repository read does not answer', async () => {
  const { code, stdout } = await gateAgainst(
    { status: { repo: 500 }, environment: COMPLIANT, branchPolicies: MAIN_ONLY },
    { env: { DEFAULT_BRANCH_HINT: 'main' } },
  );
  assert.equal(code, 0, `the fallback must keep a compliant caller passing:\n${stdout}`);
});

test('with NO default branch from either source the run fails as unreadable, never on the branch policy', async () => {
  // The failure this arm exists to prevent is a comparison against an empty string, which would
  // refuse a fully compliant caller and blame its branch policy for it.
  const { code, stdout } = await gateAgainst({ defaultBranch: null, environment: COMPLIANT, branchPolicies: MAIN_ONLY });
  assert.equal(code, 1);
  assert.match(stdout, /verdict: unreadable\n/);
  assert.match(stdout, /default branch of cosyte\/hl7 could not be determined/);
  assert.ok(!stdout.includes('deployment branch policy:'), 'this is not a finding about the branch policy');
  assert.ok(!stdout.includes('``'), 'and nothing may be compared against an empty branch name');
});

// ── The terminal outcome is a FAILED step, and nothing more inventive ───────────────────────────

test('every refusal is an ordinary non-zero exit: nothing is cancelled and nothing is written', async () => {
  // AC6's "terminal outcome" is the job failing and the run concluding in failure. Cancelling the
  // run from here would make the packing and publishing jobs conclude `cancelled`, which is not the
  // FAILED conclusion AC7 requires, and `skipped`, `neutral` and `success` are all read as passing.
  // So the whole mechanism is the exit status, and these are the only exit statuses there are.
  const refusals = [
    await gateAgainst({ environment: NO_PROTECTION }),
    await gateAgainst({ status: { environment: 403 } }),
    await gateAgainst({ status: { environment: 500 } }),
  ];
  for (const refusal of refusals) {
    assert.equal(refusal.code, 1);
    assert.deepEqual([...new Set(refusal.requests.map((r) => r.method))], ['GET']);
  }

  const source = readFileSync(SCRIPT, 'utf8');
  assert.doesNotMatch(source, /\/actions\/runs\/[^\s]*\/cancel|gh run cancel|process\.kill/, 'the gate must not cancel a run');
  assert.doesNotMatch(source, /method:\s*'(POST|PUT|PATCH|DELETE)'/, 'and must not write to any caller');
});

test('bad usage is exit 2, distinct from a check that failed', async () => {
  const missing = await runGate({ repository: 'not-a-repository-slug' });
  assert.equal(missing.code, 2);
  const bad = await runGate({ repository: CALLER, api: undefined, env: {} });
  assert.notEqual(bad.code, 2, 'a real read failure is a refusal, not a usage error');
});

// ── The predicates, read directly ───────────────────────────────────────────────────────────────

test('the reviewer predicate reads the rule, its list, and nothing else', () => {
  assert.equal(hasRequiredReviewer(environmentPayload({ rules: [REVIEWER_RULE] })), true);
  assert.equal(hasRequiredReviewer(environmentPayload({ rules: [] })), false);
  assert.equal(hasRequiredReviewer(environmentPayload({ rules: [WAIT_TIMER_RULE, BRANCH_POLICY_RULE] })), false);
  assert.equal(hasRequiredReviewer(environmentPayload({ rules: [{ ...REVIEWER_RULE, reviewers: [] }] })), false);
  assert.equal(hasRequiredReviewer(environmentPayload({ rules: [{ type: 'required_reviewers' }] })), false);
  assert.equal(hasRequiredReviewer(NO_PROTECTION_AT_ALL), false);
  assert.equal(hasRequiredReviewer({}), false, 'a payload with no rules array is not a reviewer');
});

test('the rule discriminator is spelling-tolerant in the positive direction only', () => {
  assert.equal(ruleKind('required_reviewers'), 'requiredreviewers');
  assert.equal(ruleKind('requiredReviewers'), 'requiredreviewers');
  assert.equal(ruleKind('required-reviewers'), 'requiredreviewers');
  assert.equal(ruleKind('wait_timer'), 'waittimer');
  assert.equal(ruleKind(undefined), '');
});

test('the branch-policy predicate decides every tabulated row from the two payloads', () => {
  const withPolicy = (policy) => environmentPayload({ policy });
  assert.equal(branchPolicyFailure(withPolicy(CUSTOM_POLICY), [{ name: 'main', type: 'branch' }], 'main'), null);
  assert.equal(branchPolicyFailure(withPolicy(null), [], 'main'), ALL_BRANCHES_WORDING);
  assert.equal(
    branchPolicyFailure(withPolicy({ protected_branches: false, custom_branch_policies: false }), [], 'main'),
    ALL_BRANCHES_WORDING,
    'an object restricting nothing restricts nothing',
  );
  assert.equal(
    branchPolicyFailure(withPolicy(PROTECTED_BRANCHES_POLICY), [], 'main'),
    'deployment branch policy: protected branches, not the default branch `main`',
  );
  assert.equal(
    branchPolicyFailure(withPolicy(CUSTOM_POLICY), [{ name: 'main*', type: 'branch' }], 'main'),
    'deployment branch policy: pattern `main*` is not the literal default branch `main`',
  );
  assert.equal(
    branchPolicyFailure(withPolicy(CUSTOM_POLICY), [], 'main'),
    'deployment branch policy: no branch pattern configured, not the literal default branch `main`',
    'custom policies switched on with nothing in them is not "limited to the default branch" either',
  );
  // A pattern that MERELY MATCHES the default branch is not the default branch. `main*` also admits
  // `main-hotfix`, and admitting a branch nobody named is the whole failure this rule closes.
  for (const pattern of ['main*', 'ma?n', 'main[0-9]', '*', 'release/*']) {
    assert.notEqual(branchPolicyFailure(withPolicy(CUSTOM_POLICY), [{ name: pattern, type: 'branch' }], 'main'), null, pattern);
  }
});

test('the two rules are reported independently, so a satisfied one is never named', () => {
  const both = evaluateEnvironment({ environment: NO_PROTECTION_AT_ALL, branchPolicies: [], defaultBranch: 'main' });
  assert.deepEqual(both, [REVIEWER_WORDING, ALL_BRANCHES_WORDING]);

  const reviewerOnly = evaluateEnvironment({
    environment: environmentPayload({ rules: [REVIEWER_RULE], policy: null }),
    branchPolicies: [],
    defaultBranch: 'main',
  });
  assert.deepEqual(reviewerOnly, [ALL_BRANCHES_WORDING]);

  const compliant = evaluateEnvironment({
    environment: COMPLIANT,
    branchPolicies: [{ name: 'main', type: 'branch' }],
    defaultBranch: 'main',
  });
  assert.deepEqual(compliant, []);
});

// ── THE WIRING: asserted by parsing release.yml into JOBS, and then into each job's steps ───────
//
// This needs no release, no caller and no network, so it runs on every push to main. A gate that
// exists and is reached too late is not a gate, and nothing else in this repository would say so.
//
// WHY THIS PARSES INTO JOBS RATHER THAN SCANNING THE FILE. `release.yml` used to be one job, and
// these assertions used to work by byte offset in the whole file: slice from the literal
// `\n  release:`, count occurrences, compare `String.indexOf` positions. That reads a two-job
// workflow as one long file, and every ordering claim it makes is then an accident of which job the
// author happened to write first. The properties below are per-job facts (which job holds the
// environment, which job is handed the npm credential, what precedes the gate INSIDE its own job)
// plus one cross-job fact (`needs:`), and they are asserted as such.
//
// AND THE READER ITSELF LIVES IN `test/workflow-reader.mjs`, imported at the top of this file. It is
// the SAME reader `test/release-notes.test.mjs` and `test/install-check.test.mjs` use, which it was
// not: it was three near-identical copies, and a spelling closed in one of them stayed open in the
// other two, four separate times. One reader is the only arrangement in which "every suite refuses
// this construct" is a fact rather than a hope, and its subset and its refusals are documented
// there rather than restated here.

/**
 * Refuse a `secrets[...]` index whose key is not a literal this check can read.
 *
 * THE LAST WAY OUT OF `NPM_SECRET_REF`, AND IT IS CLOSED BY FAILING RATHER THAN BY MATCHING. The two
 * forms above are the two ways an expression NAMES a secret, and enumerating them is a closure only
 * for keys written as literals. `secrets[format('NPM{0}', '_TOKEN')]` and `secrets[env.WHICH]` name
 * a secret too, and which one they name is not decidable from this file, so no pattern over the text
 * can ever answer it. Adding a cleverer pattern is the move that has already been made twice here.
 *
 * So an unresolvable index is REFUSED instead of read, which is this repository's existing answer to
 * exactly this shape: the gate itself refuses protection it cannot read rather than treating
 * unreadable protection as protection (AC5), and the workflow parser fails explicitly rather than
 * asserting over a list it could not build (AC12). An absence claim that cannot resolve its subject
 * has to fail CLOSED, because the alternative is reporting "no credential here" about an expression
 * nobody read.
 *
 * It costs nothing today and it is not a ban on dynamic secrets in general: the delivered workflow
 * indexes `secrets` nowhere at all, and this runs only where the npm credential must not be, which is
 * the preamble and the un-approved job. A future step that genuinely needs a computed secret in
 * `version` writes the literal, or states its case here.
 */
function assertNoUnresolvableSecretIndex(text, where) {
  // Case insensitive for the same reason `NPM_SECRET_REF` is: context names are case insensitive to
  // Actions, so `SECRETS[...]` indexes the same context and a sweep anchored on one casing walks
  // past it.
  for (const match of String(text).matchAll(/secrets\s*\[[^\]]*\]?/gi)) {
    assert.match(
      match[0],
      /^secrets\s*\[\s*['"][^'"]*['"]\s*\]$/i,
      `${where} reads \`secrets\` through an index nothing here can resolve (\`${match[0].trim()}\`), so it cannot be shown not to name the npm write credential`,
    );
  }
}

const isCheckout = (step) => /uses: actions\/checkout@/.test(step.body);
const isToolingCheckout = (step) => isCheckout(step) && step.with.repository === 'cosyte/.github';
const isGate = (step) => /environment-gate\.mjs/.test(step.body);

/** The one expression that names the commit of the workflow file defining a CALLED job. */
const TOOLING_REF_EXPRESSION = '${{ job.workflow_sha }}';

/**
 * The script the ref announcement runs, PINNED WHOLE rather than pattern matched.
 *
 * `parseStep` folds a `run: |` body onto one line with single spaces, so this constant IS the
 * step's whole program and equality with it is a closure rather than a sample. That is the point:
 * the allowance below lets a step precede the protection gate, and an allowance keyed on a name, a
 * label or a substring would let that step grow a `curl`, a `git clone` or a credential later while
 * still satisfying the assertion that admitted it. Nothing can be added to this step without
 * changing this string, and changing it is a decision made here, in the file that guards the gate.
 */
const REF_ANNOUNCEMENT_SCRIPT = [
  'set -euo pipefail',
  'ref="${TOOLING_SHA}"',
  'if [ -z "${ref}" ]; then',
  'echo "release tooling: job.workflow_sha was empty, falling back to the cosyte/.github default branch" >&2',
  'ref="(the cosyte/.github default branch)"',
  'fi',
  'echo "release tooling: ref ${ref}, from cosyte/.github"',
].join(' ');

/**
 * THE SECOND THING ALLOWED TO PRECEDE THE GATE: the step that says WHICH COMMIT the tooling
 * checkout beside it is about to resolve.
 *
 * It exists because the four `cosyte/.github` checkouts in this file shipped reading
 * `${{ github.job_workflow_sha }}`, which is not a property of the `github` context and evaluates
 * to `''`, and an empty `ref:` is not an error for `actions/checkout`: it resolves the provider's
 * default branch. So the gate scripts came from a commit nobody named, on every caller, and the
 * run said nothing. Naming the commit before the checkout is what ends that, and it has to be
 * before the checkout, which in this job means before the gate.
 *
 * WHAT MAKES IT SAFE THERE IS THAT IT DOES NOTHING. It runs no action, takes no input, reads one
 * variable and writes only to the log, so it takes nothing on the strength of a human gate nobody
 * has checked yet: it is the sentence the checkout below it has always been missing, not a step.
 * Each clause below is load-bearing, and together they close the step rather than describe it.
 */
const isRefAnnouncement = (step) =>
  step.fields.uses === undefined &&
  Object.keys(step.with).length === 0 &&
  Object.keys(step.env).length === 1 &&
  step.env.TOOLING_SHA === TOOLING_REF_EXPRESSION &&
  step.fields.run === REF_ANNOUNCEMENT_SCRIPT;

/**
 * The four things that must never precede the gate, kept as an over-approximation on purpose: a step
 * that merely COULD publish counts as publishing. `changesets/action` is the whole publish mechanism
 * whether or not the invocation in front of us supplies a publish command, so every appearance of it
 * is treated as one.
 */
const CATEGORIES = {
  'checks out a caller tree': (step) => isCheckout(step) && !isToolingCheckout(step),
  // UNDER TRUSTED PUBLISHING THE STEP THAT PUBLISHES IS THE STEP THAT AUTHENTICATES: it exchanges
  // the job's OIDC token at npm for a publish token, with no token or token file anywhere. The three
  // older spellings stay, because any of them reappearing is a credential this file stopped holding.
  'authenticates to the registry': (step) =>
    step.with.publish !== undefined ||
    step.with['registry-url'] !== undefined ||
    step.env.NODE_AUTH_TOKEN !== undefined ||
    step.env.NPM_TOKEN !== undefined,
  packs: (step) => /PACK_DOCS_CMD|pack:docs|npm pack|pnpm pack/.test(step.body),
  publishes: (step) => /uses: changesets\/action@/.test(step.body) || /pnpm run release/.test(step.body),
};

/** Can this step actually reach the registry, as opposed to merely being able to in another wiring? */
const reachesRegistry = (step) =>
  step.with.publish !== undefined ||
  step.with['registry-url'] !== undefined ||
  step.env.NPM_TOKEN !== undefined ||
  step.env.NODE_AUTH_TOKEN !== undefined ||
  /pnpm run release|changeset publish|npm publish|pnpm publish/.test(step.body);

test('AC12: the parser still understands release.yml, or every assertion below is vacuous', () => {
  const workflow = parseWorkflow(readWorkflow(WORKFLOW, readFileSync));

  // THE TOPOLOGY ITSELF IS THE CANARY NOW. Three jobs is the shape every assertion in this file was
  // written against: the un-gated version-PR job, the environment-held publish job, and `finalize`,
  // which cuts the GitHub release for a staged version promoted after its own run stopped watching
  // and can publish nothing (AC2, AC6 and AC9 below say why, each from its own side). Any other
  // shape is one nobody has reasoned about here, so it is a change that has to come here first.
  assert.deepEqual(
    workflow.jobs.map((job) => job.id),
    ['version', 'release', 'finalize'],
    'release.yml is three jobs: the un-gated version-PR job, the environment-held publish job, and the un-gated finalize job',
  );
  for (const job of workflow.jobs) {
    assert.ok(job.steps.length >= 6, `job \`${job.id}\` parsed to ${job.steps.length} steps`);
    for (const step of job.steps) {
      assert.ok(
        step.fields.name !== undefined || step.fields.uses !== undefined || step.fields.run !== undefined,
        `${step.label} parsed as neither a name, a uses nor a run`,
      );
    }
  }
  assert.ok(allSteps(workflow).length >= 24, 'the jobs together should carry the full step list');

  // AND THE PARSER REFUSES RATHER THAN RETURNING NOTHING. A parser that answers "no jobs" or "no
  // steps" turns every assertion above into a tautology, so the failure mode is proved here rather
  // than assumed: each of these is a real way release.yml could be edited into illegibility.
  assert.throws(() => parseWorkflow('name: Release\non:\n  workflow_call:\n'), /no top-level `jobs:` key/);
  assert.throws(() => parseWorkflow('jobs:\n'), /declares `jobs:` but no job under it/);
  assert.throws(() => parseWorkflow('jobs:\n  release:\n    steps:\n'), /parsed to zero steps/);
  assert.throws(
    () => parseWorkflow('jobs:\n  release:\n    steps:\n      - with:\n          foo: bar\n'),
    /has neither a name, a uses nor a run/,
  );
  assert.throws(() => parseWorkflow('jobs:\n    release:\n'), /sits under `jobs:` but inside no job/);

  // AND IT REFUSES INSIDE A STEP, which is where it used to fail OPEN one line at a time. A step-key
  // line the reader cannot parse was silently discarded, so `        if : ${{ ... }}` - valid YAML, a
  // real condition, typechecked by actionlint - left `fields.if` undefined and every assertion above
  // that a step "runs unconditionally" passed over a conditional step. Vacuity does not only arrive
  // as an empty list; a field that answers `undefined` about a key that is there is the same failure
  // at field granularity, and AC12's subject is both.
  const step = (body) => `jobs:\n  release:\n    steps:\n      - name: x\n${body}`;
  assert.throws(() => parseWorkflow(step("        if : ${{ always() }}\n")), /unreadable line in step 0 of job `release`/);
  assert.throws(() => parseWorkflow(step('        "if": ${{ always() }}\n')), /unreadable line in step 0 of job `release`/);
  assert.throws(
    () => parseWorkflow(step('        with:\n          publish : pnpm run release\n')),
    /unreadable line in step 0 of job `release`, inside `with:`/,
  );
  assert.throws(
    () => parseWorkflow(step('        env: { NODE_AUTH_TOKEN: x }\n')),
    /unreadable line in step 0 of job `release`, a `env:` this parser cannot read/,
  );
  assert.throws(() => parseWorkflow(step('    outputs:\n')), /unreadable line in step 0 of job `release`, shallower/);
  assert.throws(
    () => parseWorkflow(step('        with:\n          - dist-artifacts/a\n')),
    /a sequence item inside `with:` under no key it can belong to/,
  );
  assert.throws(
    () => parseWorkflow(step('        with:\n          path: dist\n          - dist-artifacts/a\n')),
    /a sequence item inside `with:` under no key it can belong to/,
  );

  // AND AT JOB LEVEL, where the same silent-skip lived one scope up and is the wider hole of the
  // two: a job key reaches every step of the job at once. A `env:` written as a one-line flow
  // mapping used to be stored as an ordinary key value with no block created at all, so a read of
  // `job.blocks.env` answered "no variables here" about a job holding the npm write credential.
  assert.throws(
    () => parseWorkflow('jobs:\n  version:\n    env: {\n    steps:\n      - run: x\n'),
    /unreadable line in job `version`, a `env:` this parser cannot read/,
  );
  // ... and an ALIAS is refused for the reason above it and one further: `*defaults` is inside the
  // subset this reader models (it is a job key with a value) and still cannot be resolved to a
  // single value, because its referent is an anchor somewhere else in the document that nothing here
  // follows. Choosing one is not available, so the answer is a refusal naming the job and the key.
  assert.throws(
    () => parseWorkflow('jobs:\n  version:\n    env: *defaults\n    steps:\n      - run: x\n'),
    /`env:` in job `version` is a YAML alias or anchor whose referent this reader does not resolve/,
  );
  assert.throws(
    () => parseWorkflow('jobs:\n  version:\n    <<: *defaults\n    steps:\n      - run: x\n'),
    /`<<:` in job `version` is a merge key whose referent this reader does not resolve/,
  );
  assert.throws(
    () => parseWorkflow('jobs:\n  version:\n    if: a\n    if: b\n    steps:\n      - run: x\n'),
    /duplicate key `if` in job `version`, which cannot be resolved to a single value/,
  );
  assert.throws(
    () => parseWorkflow('jobs:\n  version:\n    outputs:\n    steps:\n      - run: x\n'),
    /`outputs:` in job `version` opens a mapping with nothing in it/,
  );
  assert.throws(
    () => parseWorkflow("jobs:\n  version:\n    if: >-\n      ${{ github.event_name == 'push' }}\n    steps:\n      - run: x\n"),
    /`if:` in job `version` opens a `>-` block scalar this reader does not fold/,
  );

  // AND IT READS WHAT IT CAN READ, which is the other half of a fail-closed contract and the half
  // that is easy to lose. A reader that refuses everything it has not seen before is not strict, it
  // is broken: the next maintainer meets a parse failure that names no real defect and the cheapest
  // way out of it is to loosen the refusal that matters. These four are legal YAML with a real
  // meaning, and each is READ rather than refused.
  const seq = parseWorkflow(
    'jobs:\n  release:\n    steps:\n      - name: x\n        with:\n          path:\n          - a\n          - b\n',
  );
  assert.equal(seq.byId.release.steps[0].with.path, '\n- a\n- b', 'a sequence at its parent key indent is a value');
  const nested = parseWorkflow(
    'jobs:\n  release:\n    steps:\n      - name: x\n        with:\n          path:\n            - a\n',
  );
  assert.equal(
    nested.byId.release.steps[0].with.path,
    '- a',
    'the indented sequence spelling is read too, and it is read as its ITEM rather than as the empty string',
  );
  const flow = parseWorkflow('jobs:\n  version:\n    env: { A: b, C: "d" }\n    steps:\n      - run: x\n');
  assert.deepEqual(flow.byId.version.blocks.env, { A: 'b', C: 'd' }, 'a job-level flow mapping is a job-level env');
  const folded = parseWorkflow(
    'jobs:\n  release:\n    steps:\n      - name: x\n        if: >-\n          ${{ always() }}\n        run: y\n',
  );
  assert.equal(
    folded.byId.release.steps[0].fields.if,
    '${{ always() }}',
    'a condition whose value is on the next line is that step\'s condition, not the string ">-"',
  );
  assert.match(conditionsOf(folded.byId.release.steps[0]), /always\(/, 'and AC9 can see it');
  const bare = parseWorkflow(
    'jobs:\n  release:\n    steps:\n      - name: x\n        if:\n          ${{ failure() }}\n        run: y\n',
  );
  assert.equal(bare.byId.release.steps[0].fields.if, '${{ failure() }}', 'a bare `if:` reads its value below too');
  assert.match(conditionsOf(bare.byId.release.steps[0]), /failure\(/);

  // AND THE TEXT BACKSTOP RECOGNISES WHAT IT CLAIMS TO. `assert.doesNotMatch` over a step that never
  // carried a condition passes whether or not its pattern is any good, which is how the spaced
  // spelling survived in the first place: the pattern that replaced `origin/main`'s guard REQUIRED
  // the quotes, and nothing ever asked it what it matched. It is asked here, in both directions.
  for (const spelling of [
    '        if: ${{ always() }}',
    '        if : ${{ always() }}',
    '        "if": ${{ always() }}',
    "        'if' : ${{ always() }}",
  ]) {
    assert.match(spelling, STEP_CONDITION_LINE, `${JSON.stringify(spelling)} is a real condition`);
  }
  for (const near of [
    '        if-no-files-found: ignore',
    '          if [ -z "$NOTES" ]; then',
    '        name: publish if: ready',
  ]) {
    assert.doesNotMatch(near, STEP_CONDITION_LINE, `${JSON.stringify(near)} is not a step condition`);
  }
});

// ── The reader's own contract, proved against text held HERE rather than read from disk ─────────
//
// The battery above proves the shapes the reader refuses. These three prove the shapes it must
// never REPORT: a value that is really an indicator, a construct inside the subset that cannot be
// resolved to one value, and a subject it could not open at all. Each is a way for a suite to pass
// while asserting nothing, and each is a way this repository has already been bitten, so each turns
// this suite red on its own if a later edit restores silent-skip behaviour.

test('a key is never handed back holding a block indicator, or an empty string, as if that were its value', () => {
  // The delivered workflow first, exhaustively: every value this reader returns, at every scope it
  // returns one, either carries content or belongs to a key that opened a mapping the reader read.
  // An assertion elsewhere that believes `">-"` or `""` is a condition is the failure this closes,
  // and a table over the real file is the only version of it that cannot go stale.
  const workflow = parseWorkflow(readWorkflow(WORKFLOW, readFileSync));
  // Spelled out here rather than imported, so this table states independently what "not a value"
  // looks like: `|` or `>`, then the chomping and indentation indicators IN EITHER ORDER, then an
  // optional comment. All three are `c-b-block-header` to YAML, and a table that knew only the first
  // would pass a key still holding `|2-` or `| # note`, which is the shape it exists to refuse.
  const indicator = /^(?:[|>][+-]?\d*[+-]?(?:[ \t]*#.*)?)?$/;
  for (const job of workflow.jobs) {
    for (const [key, value] of Object.entries(job.keys)) {
      if (job.opened.has(key)) {
        assert.ok(
          Object.keys(job.blocks[key]).length > 0,
          `job \`${job.id}\`'s \`${key}:\` opened a mapping and the mapping is empty`,
        );
        continue;
      }
      assert.doesNotMatch(value, indicator, `job \`${job.id}\`'s \`${key}:\` reads back as ${JSON.stringify(value)}`);
    }
    for (const step of job.steps) {
      for (const [key, value] of Object.entries(step.fields)) {
        if (step.opened.has(key)) continue;
        assert.doesNotMatch(
          value,
          indicator,
          `"${step.label}"'s \`${key}:\` reads back as ${JSON.stringify(value)}, which is not its content`,
        );
      }
      for (const scope of ['with', 'env']) {
        for (const [key, value] of Object.entries(step[scope])) {
          assert.doesNotMatch(
            value,
            indicator,
            `"${step.label}"'s \`${key}:\` inside \`${scope}:\` reads back as ${JSON.stringify(value)}`,
          );
        }
      }
    }
  }

  // ... and the same claim where it BITES, which the delivered file cannot show because it writes
  // none of these. Each of the four is the value GitHub Actions would use, and each used to come
  // back as the two characters that introduced it.
  const step = (body) => parseWorkflow(`jobs:\n  release:\n    steps:\n      - name: x\n${body}`).byId.release.steps[0];
  assert.equal(step('        if: >-\n          ${{ always() }}\n        run: y\n').fields.if, '${{ always() }}');
  assert.equal(step('        if: |\n          ${{ always() }}\n        run: y\n').fields.if, '${{ always() }}');
  assert.equal(step('        if:\n          ${{ failure() }}\n        run: y\n').fields.if, '${{ failure() }}');
  assert.equal(
    step('        with:\n          publish: >-\n            pnpm run release\n').with.publish,
    'pnpm run release',
    'a withheld publish command written folded is that command, not the string ">-"',
  );
  assert.equal(
    step('        run: |\n          echo one\n          echo two\n').fields.run,
    'echo one echo two',
    'a `run:` body is the script, not the literal-block indicator that opened it',
  );
  // ... and a wrapped PLAIN scalar is folded too, which is the case with no indicator to notice.
  assert.equal(
    step('        with:\n          publish: pnpm run\n            release\n').with.publish,
    'pnpm run release',
    'a plain scalar wrapped onto a second line is one value, not the first line of one',
  );
  // ... while a key that promises a value below it and has none is refused rather than answered.
  assert.throws(
    () => step('        if:\n        run: y\n'),
    /`if:` in step 0 of job `release` is empty and nothing below it supplies a value/,
  );
  assert.throws(
    () => step('        run: |\n'),
    /`run:` in step 0 of job `release` opens a `\|` block scalar with no body/,
  );

  // ▶ AND THE PERMISSIONS READ IS WALKED TOO, because it is a reader by the same definition as the
  //   rest of this module and it answers the one ABSENCE claim in this file that a truncated read
  //   turns into a grant. Every value it returns for the delivered workflow first, at both scopes.
  for (const job of workflow.jobs) {
    for (const [key, value] of Object.entries(effectivePermissions(readWorkflow(WORKFLOW, readFileSync), job))) {
      assert.doesNotMatch(
        value,
        indicator,
        `job \`${job.id}\`'s effective \`${key}:\` reads back as ${JSON.stringify(value)}`,
      );
    }
  }
  // ... and where it bites, which the delivered file cannot show because it writes neither shape.
  const perms = (preamble) => {
    const text = `${preamble}jobs:\n  version:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`;
    return effectivePermissions(text, parseWorkflow(text).byId.version);
  };
  assert.throws(
    () => perms('permissions:\n  contents: >-\n    write\n  actions: read\n'),
    /`contents:` inside the workflow-level `permissions:` in force on job `version` cannot be resolved/,
    'a folded permission value must refuse, not read back as the ">-" that introduced it',
  );
  assert.throws(
    () => perms('permissions:\n  contents:\n    write\n  actions: read\n'),
    /`contents:` inside the workflow-level `permissions:` in force on job `version` cannot be resolved/,
    'a permission whose value lives below the key must refuse, not read back as the empty string',
  );
});

/**
 * The permissions read, given the refusal property the rest of this module has.
 *
 * WHY IT IS ITS OWN BATTERY RATHER THAN A LINE IN THE ONE ABOVE. This reader answers an ABSENCE
 * claim - the pinned map further down this file says `id-token: write` is deliberately NOT in force
 * on the un-approved job - and an absence claim fails in the opposite direction from everything
 * else here: a read that stops early does not report an unreadable line, it reports FEWER
 * PERMISSIONS THAN ARE GRANTED, and the pin it is handed then matches exactly. A blank line inside
 * the block is enough, and a blank line inside a block mapping is legal YAML.
 *
 * So each class is asserted twice over: the construct refuses NAMING THE JOB, and the legal
 * neighbour of that construct is READ. The second half is not decoration. Thirteen repositories pin
 * this workflow at `@main`, and a permissions reader that refused a blank line, or a regrouped
 * block, would turn a harmless edit into thirteen red releases - which is the failure this
 * repository is most likely to make while fixing the one above.
 */
test('the permissions in force on a job are read whole, or refused naming the job - never truncated', () => {
  const jobs = 'jobs:\n  version:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n';
  const perms = (preamble) => {
    const text = `${preamble}${jobs}`;
    return effectivePermissions(text, parseWorkflow(text).byId.version);
  };
  const GRANTED = { contents: 'write', 'pull-requests': 'write', actions: 'read', 'id-token': 'write' };

  // ── READ, and read WHOLE. Each of these is legal YAML that grants four permissions, and each used
  //    to come back holding three, with the fourth - the publish-signing token - reported absent.
  assert.deepEqual(
    perms('permissions:\n  contents: write\n  pull-requests: write\n  actions: read\n  id-token: write\n'),
    GRANTED,
    'the ordinary block is read',
  );
  assert.deepEqual(
    perms('permissions:\n  contents: write\n  pull-requests: write\n  actions: read\n\n  id-token: write\n\n'),
    GRANTED,
    'a BLANK LINE inside the block is legal YAML that means nothing: it must not end the read',
  );
  assert.deepEqual(
    perms('permissions:\n  contents: write # tags\n  pull-requests: write\n  actions: read\n  id-token: write # provenance\n'),
    GRANTED,
    'trailing comments are stripped from the values, not treated as the end of the block',
  );
  assert.deepEqual(
    perms('permissions:\n  contents: write\n  pull-requests: write\n  actions: read\n\njobs-ish: no\n'),
    { contents: 'write', 'pull-requests': 'write', actions: 'read' },
    'a key at column 0 is what closes the block, and it closes it without refusing',
  );
  assert.equal(perms(''), null, 'a workflow with no `permissions:` key at all has none in force, and says so');

  // ── REFUSED, naming the job, rather than reported absent. `[\w-]+` is the subset; every spelling
  //    below is outside it and legal to Actions, so `break` turned each into "no more permissions".
  assert.throws(
    () => perms('permissions:\n  contents: write\n  "id-token": write\n'),
    /unreadable line inside the workflow-level `permissions:` in force on job `version`: "  \\"id-token\\": write"/,
    'a quoted key is a key this reader cannot read, not the end of the block',
  );
  assert.throws(
    () => perms('permissions:\n  contents: write\n   id-token: write\n'),
    /unreadable line inside the workflow-level `permissions:` in force on job `version`/,
    'a child at three spaces is outside the declared subset and refuses rather than truncating',
  );
  assert.throws(
    () => perms('permissions:\n  contents: write\n  contents: read\n'),
    /duplicate key `contents` inside the workflow-level `permissions:` in force on job `version`/,
  );
  assert.throws(
    () => perms('permissions:\n  contents: *defaults\n'),
    /`contents:` inside the workflow-level `permissions:` in force on job `version` cannot be resolved/,
  );
  assert.throws(
    () => perms('permissions:\n  <<: *defaults\n  contents: write\n'),
    /`<<:` inside the workflow-level `permissions:` in force on job `version` is a merge key/,
  );

  // ── AND A `permissions:` KEY THAT IS NOT A BLOCK IS NOT AN ABSENT ONE, at either scope. Both of
  //    these say something specific about what the job may do, and both used to be answered by
  //    handing back some other job's permissions or none at all.
  assert.throws(
    () => perms('permissions: read-all\n'),
    /the workflow-level `permissions:` in force on job `version` is "permissions: read-all" rather than a block/,
  );
  const jobLevel = (spelling) => {
    const text = `permissions:\n  contents: write\njobs:\n  version:\n    permissions: ${spelling}\n    steps:\n      - run: x\n`;
    return effectivePermissions(text, parseWorkflow(text).byId.version);
  };
  assert.throws(
    () => jobLevel('read-all'),
    /`permissions:` in job `version` is "read-all" rather than a block this reader reads/,
    "a job's own `permissions: read-all` must never fall through to the workflow's block",
  );
  assert.throws(() => jobLevel('{}'), /`permissions:` in job `version` is "\{\}" rather than a block this reader reads/);
  // ... while the job block this workflow actually writes still wins over the workflow's, which is
  //     the behaviour every assertion below depends on.
  const own =
    'permissions:\n  contents: write\n  id-token: write\njobs:\n  version:\n' +
    '    permissions:\n      contents: read\n    steps:\n      - run: x\n';
  assert.deepEqual(effectivePermissions(own, parseWorkflow(own).byId.version), { contents: 'read' });

  // ── AND THE COLUMN-0 BLOCK IS ITS OWN QUESTION, WITH ITS OWN READ. On the workflow above, and on
  //    the delivered one, EVERY job declares a block, so `effectivePermissions` can only ever answer
  //    about a job and the column-0 block is read by nobody. That block is what a job whose own block
  //    is deleted inherits, and the subset rule checks it against the caller grant like every job, so
  //    `workflowPermissions` reads it directly: the same subset and the same refusals, naming the
  //    block rather than a job.
  assert.deepEqual(workflowPermissions(own), { contents: 'write', 'id-token': 'write' });
  assert.equal(workflowPermissions(jobs), null, 'a workflow with no column-0 block has none, and says so');
  assert.throws(
    () => workflowPermissions('permissions:\n  contents: write\n  "id-token": write\n'),
    /unreadable line inside the workflow-level `permissions:` block: "  \\"id-token\\": write"/,
    'the direct read refuses everything the job-relative read refuses',
  );
  assert.throws(
    () => workflowPermissions('permissions: read-all\n'),
    /the workflow-level `permissions:` block is "permissions: read-all" rather than a block/,
  );
});

/**
 * Every spelling of `c-b-block-header` that opens a literal or folded block scalar.
 *
 * `|` is the one a reader writes down from the file in front of it. The other three are the same
 * node to YAML: the indicators come in EITHER ORDER, and a comment may follow them.
 *
 *     c-b-block-header ::= ( ( c-indentation-indicator c-chomping-indicator )
 *                          | ( c-chomping-indicator c-indentation-indicator ) ) s-b-comment
 */
const BLOCK_HEADERS = ['|', '| # write the npmrc', '|2-', '|-2', '>- # folded, with a comment'];

test('a block scalar is opened by its WHOLE header, so a `#`-first line in its body is content under every spelling', () => {
  // WHY A HEADER SPELLING DECIDES WHETHER A CREDENTIAL IS VISIBLE AT ALL. Inside a block scalar YAML
  // has no comments: a line whose first non-blank character is `#` is content, Actions interpolates
  // `${{ }}` in it, and the runner's shell receives it. The stripper therefore has to know a block
  // was opened before it can leave the body alone - and a header it does not recognise is a block it
  // does not know exists, so the body is comment-stripped and the credential line is DELETED out of
  // the un-approved job before any sweep in any suite reads the file. Not misparsed: gone.
  //
  // So the header is tested as the production and not as the example. Each spelling below is the
  // same literal block to a YAML processor, and each is asserted twice: once through `decomment`,
  // which is where the deletion happened, and once through the parsed step body, which is what every
  // credential sweep in the three suites actually matches against.
  const hashLineStep = (header) =>
    '      - name: Warm the registry cache\n' +
    '        shell: bash\n' +
    `        run: ${header}\n` +
    '          umask 077\n' +
    '          cat > "$HOME/.npmrc" <<EOF\n' +
    '          # ${{ secrets.NPM_TOKEN }}\n' +
    '          EOF\n';

  for (const header of BLOCK_HEADERS) {
    const text = `jobs:\n  version:\n    steps:\n${hashLineStep(header)}`;
    assert.match(
      decomment(text).join('\n'),
      NPM_SECRET_REF,
      `under \`run: ${header}\` the \`#\`-first line is content the runner receives, and the stripper deleted it`,
    );
    const parsed = parseWorkflow(text).byId.version.steps[0];
    assert.match(
      parsed.body,
      NPM_SECRET_REF,
      `and the parsed step body under \`run: ${header}\`, which every credential sweep reads, must carry it`,
    );
    // ... and the key still holds its BODY rather than the header that introduced it, which is the
    // same claim AC2 makes for the one spelling the reader started with.
    assert.doesNotMatch(
      parsed.fields.run,
      /^[|>]/,
      `and \`run:\` under \`${header}\` reads back as its script, not as the header`,
    );
    // ... and the whole chain bites: this is the un-approved job, so the suite's own step sweep must
    // refuse it rather than report a job with no credential in it.
    assert.throws(
      () => assertNoStepNpmCredential(parseWorkflow(text).byId.version),
      /"Warm the registry cache" reads the npm secret in the un-approved job/,
      `the step sweep must refuse the credential under \`run: ${header}\``,
    );
  }

  // ▶ AND THE OTHER HALF, which is the one a widened header pattern can lose. A `#` line that is a
  //   REAL comment is still removed, at every scope one can sit at, or thirteen callers pinned at
  //   `@main` go red on a legal edit to this workflow. This is the bound AC12 puts on the paragraph
  //   above, asserted here rather than only in a mutation battery.
  const commentsEverywhere =
    '# ${{ secrets.NPM_TOKEN }} above the document\n' +
    'jobs:\n' +
    '  # ${{ secrets.NPM_TOKEN }} between jobs\n' +
    '  version:\n' +
    '    # ${{ secrets.NPM_TOKEN }} among the job keys\n' +
    '    steps:\n' +
    '      # ${{ secrets.NPM_TOKEN }} among the steps\n' +
    '      - name: Innocent\n' +
    '        # ${{ secrets.NPM_TOKEN }} among the step keys\n' +
    '        run: echo ok\n';
  assert.doesNotMatch(
    decomment(commentsEverywhere).join('\n'),
    NPM_SECRET_REF,
    'a comment outside every block scalar is a comment at every scope, and widening the header must not change that',
  );
  assert.doesNotThrow(() => assertNoStepNpmCredential(parseWorkflow(commentsEverywhere).byId.version));
  // ... and a `#` line indented under a key that opened NO block scalar is still a comment: the
  // header, not the indentation, is what makes a body.
  assert.doesNotMatch(
    decomment(
      'jobs:\n  version:\n    steps:\n      - name: Innocent\n        with:\n' +
        '          # ${{ secrets.NPM_TOKEN }}\n          publish: pnpm run release\n',
    ).join('\n'),
    NPM_SECRET_REF,
    'an indented comment under an ordinary mapping key is not block-scalar content',
  );

  // ▶ AND ONE SCOPE UP. `workflowEnv` and `workflowPreamble` read the file through the same stripper,
  //   so a workflow-level variable whose header carried a comment used to lose its body the same way,
  //   and the ambient sweep AC6 depends on reported a preamble with no credential in it.
  const helperInWorkflow =
    'env:\n' +
    '  RELEASE_HELPER: | # the npmrc this job writes\n' +
    '    # ${{ secrets.NPM_TOKEN }}\n' +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "the credential is above me, on a line that looks like a comment"\n';
  assert.match(
    workflowPreamble(helperInWorkflow),
    NPM_SECRET_REF,
    'the preamble backstop must see a block-scalar body opened by a commented header',
  );
  assert.match(
    workflowEnv(helperInWorkflow).vars.RELEASE_HELPER,
    NPM_SECRET_REF,
    'and the parsed variable is its folded body, not the header that opened it',
  );
  assert.throws(
    () => assertNoAmbientNpmCredential(helperInWorkflow, parseWorkflow(helperInWorkflow).byId.version),
    /the npm secret/,
  );
  // ... and a workflow-level `env:` that opens a block scalar instead of a mapping is REFUSED, not
  // read as a mapping with nothing in it, which is an absence claim about a block that has a body.
  assert.throws(
    () =>
      workflowEnv(
        'env: | # not a mapping\n  # ${{ secrets.NPM_TOKEN }}\njobs:\n  version:\n    steps:\n      - run: x\n',
      ),
    /the workflow-level `env:` opens a `\| # not a mapping` block scalar this reader does not fold/,
  );

  // ▶ AND AT JOB SCOPE THE SAME HEADERS REFUSE, where AC2 permits a refusal instead of a fold and
  //   nothing needs the folded value. A job key left holding `|2-` is legible and wrong.
  for (const header of BLOCK_HEADERS) {
    assert.throws(
      () => parseWorkflow(`jobs:\n  version:\n    if: ${header}\n      \${{ always() }}\n    steps:\n      - run: x\n`),
      /`if:` in job `version` opens a `.*` block scalar this reader does not fold/,
      `a job key opening \`${header}\` must refuse rather than read back as the header`,
    );
  }
});

test('the npm write credential is recognised however the SECRET NAME is cased, because Actions does not care', () => {
  // GitHub secret names and context names are case insensitive, so `${{ secrets.npm_token }}` reads
  // the same credential, in the same steps, as `${{ secrets.NPM_TOKEN }}`. A sweep anchored on one
  // casing reports "no credential here" about a job holding it, which is the failure mode every
  // sweep in this file exists to refuse, arriving through the NAME rather than through the syntax.
  for (const spelling of [
    '${{ secrets.npm_token }}',
    '${{ Secrets.Npm_Token }}',
    "${{ secrets['npm_token'] }}",
    '${{ SECRETS.NPM_TOKEN }}',
  ]) {
    assert.match(spelling, NPM_SECRET_REF, `${spelling} names the npm write credential and must be recognised`);
  }
  // ... and the declaration in `workflow_call` still does not match, in either casing: it NAMES the
  // secret, and naming is not reading. That is the one thing widening the pattern could have broken,
  // because the preamble sweep runs straight over the declaration on every run.
  for (const innocent of ['  npm_token:\n    required: true', '  NPM_TOKEN:\n    required: true']) {
    assert.doesNotMatch(innocent, NPM_SECRET_REF, `${innocent} names the secret without reading it`);
  }
  assert.doesNotMatch(workflowPreamble(readWorkflow(WORKFLOW, readFileSync)), NPM_SECRET_REF);
  // ... and it is WIRED: the lower-case spelling in the un-approved job is refused by the same step
  // sweep that refuses the upper-case one, rather than passing as an unrecognised string.
  const lowerCaseInStep =
    'jobs:\n  version:\n    steps:\n      - name: Warm the registry cache\n        run: |\n' +
    '          echo "//registry.npmjs.org/:_authToken=${{ secrets.npm_token }}" >> "$HOME/.npmrc"\n';
  assert.throws(
    () => assertNoStepNpmCredential(parseWorkflow(lowerCaseInStep).byId.version),
    /"Warm the registry cache" reads the npm secret in the un-approved job/,
  );
});

/**
 * The suites that read `release.yml` through this repository's ONE reader.
 *
 * Not a list to keep in step by hand: the test below discovers the readers and checks the list
 * against them, so the list going stale is a failing test rather than a silent hole.
 */
const CONVERGED_ON_THE_SHARED_READER = [
  'actionlint-config.test.mjs',
  'environment-gate.test.mjs',
  'install-check.test.mjs',
  // Reads the two changesets steps' `title:` and `commit:` through the shared reader.
  'pr-title.test.mjs',
  'promotion.test.mjs',
  'release-notes.test.mjs',
  // Evaluates the version, release and finalize jobs' conditions and outputs, read through the
  // shared reader, over what the real scripts wrote while `main` moved under a release.
  'release-tag.test.mjs',
  // Reads each job's setup-node and the version job's `node-version` check through the shared
  // reader, and runs that check's own script.
  'release-node-version.test.mjs',
  // Reads the version job's pre-publish gates, the SBOM steps and the new inputs through the shared
  // reader, and runs each gate's own script.
  'release-gates.test.mjs',
  // Reads the step that measures the quality pages' numbers, the job output that carries them and
  // the fill in each release step through the shared reader, and runs the measuring step's script.
  'quality-numbers.test.mjs',
  'trusted-publishing.test.mjs',
  'workflow-sha.test.mjs',
];

/**
 * The suites that read `release.yml` with a reader of their own, RECORDED rather than converged.
 *
 * Each of these answers a question about its own script's wiring - which step runs the changelog
 * gate, where the floor gate sits in the step list, which jobs a `needs:` edge joins - and each does
 * it with a text slice of the file. They are named here because a list of three that is really a
 * list of seven is the arrangement every finding in this file came out of.
 *
 * WHY NAMING THEM IS THE ANSWER AND CONVERTING THEM IS NOT. The property at stake is that a
 * construct outside the modelled subset cannot be hidden by moving it into the scope only the
 * weakest reader owns. That property does not need every reader to be strict: it needs ONE reader
 * that refuses, reading the SAME file, in the SAME run. The three above parse `release.yml` on every
 * push, and a construct the shared reader cannot read throws there, so the run is red however
 * permissively anything else read the file. What a private reader can still do is answer a question
 * about ITS OWN script too loosely - a weaker claim, in a suite whose subject is that script.
 *
 * So the boundary is recorded and asserted instead of being crossed. The set below is exact: a new
 * suite that starts reading the workflow lands in neither list and fails this test, which is the
 * decision being forced rather than skipped.
 */
const READS_IT_WITH_ITS_OWN_READER = [
  'changelog-check.test.mjs',
  'publish-floor.test.mjs',
  // Reads it through `scripts/reference-publish.mjs`'s interface reader, because the question is
  // what that script's release note would tell a caller about the workflow-level permissions block.
  'reference-publish.test.mjs',
  'skipped-required-context.test.mjs',
  'staged-publish.test.mjs',
];

/**
 * The suites that name `release.yml`, or read it as prose, and ask nothing about its composition.
 *
 * `caller-reference-docs` checks the `@main` paragraph every reusable workflow documents;
 * `prepublish-check` compares a fixture and names the spelling this workflow ships;
 * `self-scan` mentions it in a comment about which paths a suppression rule covers;
 * `gate-install-before-scan` names it in the list of reusables that are NOT gates, which is the
 * reason that suite enumerates its four subjects instead of sweeping the workflow directory. None of
 * them asks which job holds the environment, which step precedes the gate, or what a condition says,
 * so none of them can answer such a question loosely.
 */
const NAMES_IT_WITHOUT_ASKING_ABOUT_ITS_COMPOSITION = [
  'caller-reference-docs.test.mjs',
  'gate-install-before-scan.test.mjs',
  'prepublish-check.test.mjs',
  // Names the workflow in its header comment, as the place the SBOM it tests is attached.
  'sbom.test.mjs',
  'self-scan.test.mjs',
];

test('AC10: every suite that reads release.yml is either on the shared reader or recorded as not being', () => {
  const suites = readdirSync(HERE)
    .filter((name) => name.endsWith('.test.mjs'))
    .filter((name) => /release\.yml/.test(readFileSync(join(HERE, name), 'utf8')));

  assert.deepEqual(
    suites.slice().sort(),
    [
      ...CONVERGED_ON_THE_SHARED_READER,
      ...READS_IT_WITH_ITS_OWN_READER,
      ...NAMES_IT_WITHOUT_ASKING_ABOUT_ITS_COMPOSITION,
    ].sort(),
    'a suite that reads `release.yml` appears in none of the three lists: converge it onto ' +
      '`test/workflow-reader.mjs`, or record it in the list that describes what it does, with the reason',
  );
  assert.ok(suites.length > 0, 'the discovery found no readers at all, so this test is measuring nothing');

  // ... and "converged" is checked rather than claimed: each of the three imports the shared reader,
  // so the refusals it declares are theirs by construction and not by a promise in a comment.
  for (const name of CONVERGED_ON_THE_SHARED_READER) {
    assert.match(
      readFileSync(join(HERE, name), 'utf8'),
      /from ['"]\.\/workflow-reader\.mjs['"]/,
      `${name} is listed as converged and does not import the shared reader`,
    );
  }
  // ... and the delivered workflow really does go through that reader on this run, which is what
  // makes the recorded group above safe: a construct it refuses reds the run before any private
  // reader gets an answer out of it.
  assert.ok(parseWorkflow(readWorkflow(WORKFLOW, readFileSync)).jobs.length >= 2);
});

test('a construct inside the subset that cannot be resolved to ONE value is refused, naming the job and the key', () => {
  const step = (body) => () => parseWorkflow(`jobs:\n  release:\n    steps:\n      - name: x\n${body}`);

  // A KEY WRITTEN TWICE IS NOT A KEY WITH A VALUE. Last-one-wins is what a naive reader does and it
  // is not what a reviewer reading the file does, so the two disagree about what the workflow says
  // and the disagreement is silent. Refused at all four scopes that can carry a mapping.
  assert.throws(
    step('        if: ${{ always() }}\n        if: ${{ failure() }}\n        run: y\n'),
    /duplicate key `if` in step 0 of job `release`, which cannot be resolved to a single value/,
  );
  assert.throws(
    step('        with:\n          publish: a\n          publish: b\n'),
    /duplicate key `publish` in step 0 of job `release`, inside `with:`, which cannot be resolved to a single value/,
  );
  assert.throws(
    step('        env:\n          NPM_TOKEN: a\n          NPM_TOKEN: b\n'),
    /duplicate key `NPM_TOKEN` in step 0 of job `release`, inside `env:`, which cannot be resolved to a single value/,
  );
  assert.throws(
    () => parseWorkflow('jobs:\n  version:\n    permissions:\n      contents: read\n      contents: write\n    steps:\n      - run: x\n'),
    /duplicate key `contents` inside `permissions:` of job `version`, which cannot be resolved to a single value/,
  );

  // AN ALIAS AND A MERGE KEY NAME A NODE SOMEWHERE ELSE IN THE DOCUMENT, and this reader does not
  // follow anchors. Reading `*defaults` as the literal five characters would report "the value of
  // this key is `*defaults`" about a key whose value is whatever the anchor holds, which is the
  // exact shape of every finding this file exists to close: an answer, confidently wrong.
  assert.throws(
    step('        if: *always\n        run: y\n'),
    /`if:` in step 0 of job `release` is a YAML alias or anchor whose referent this reader does not resolve/,
  );
  assert.throws(
    step('        with:\n          publish: *cmd\n'),
    /`publish:` in step 0 of job `release` is a YAML alias or anchor whose referent this reader does not resolve/,
  );
  assert.throws(
    step('        <<: *defaults\n        run: y\n'),
    /`<<:` in step 0 of job `release` is a merge key whose referent this reader does not resolve/,
  );
  // ... and the ANCHOR spelling refuses too, which is the same node written from the other end.
  assert.throws(
    step('        if: &here ${{ always() }}\n        run: y\n'),
    /`if:` in step 0 of job `release` is a YAML alias or anchor/,
  );
  // ... while an ordinary expression that merely CONTAINS a star or an ampersand is read, because
  // the refusal is about a node reference and not about a character.
  assert.equal(
    parseWorkflow(
      "jobs:\n  release:\n    steps:\n      - name: x\n        if: ${{ a && b }}\n        run: echo 2*3\n",
    ).byId.release.steps[0].fields.if,
    '${{ a && b }}',
  );
});

test('a workflow this suite cannot OPEN fails naming the path, rather than reading as an empty workflow', async () => {
  const { chmodSync, mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  // THE ABSENCE OF A SUBJECT IS NOT THE ABSENCE OF A DEFECT. `readFileSync` throwing is only useful
  // if nothing catches it into a default: a suite that reads its workflow lazily, or wraps the read
  // to "handle" a missing file, asserts over `''` and passes every absence check it has. All three
  // ways the file can be unopenable are the same answer here, and all three name the path.
  const dir = mkdtempSync(join(tmpdir(), 'workflow-unreadable-'));
  const absent = join(dir, 'no-such-release.yml');
  assert.throws(() => readWorkflow(absent, readFileSync), new RegExp(`cannot read the workflow at ${absent}`));
  assert.throws(() => readWorkflow(absent, readFileSync), /ENOENT/);

  const asDirectory = join(dir, 'release.yml');
  mkdirSync(asDirectory);
  assert.throws(() => readWorkflow(asDirectory, readFileSync), new RegExp(`cannot read the workflow at ${asDirectory}`));
  assert.throws(() => readWorkflow(asDirectory, readFileSync), /EISDIR/);

  // ... and PERMISSION-REFUSED, the third case the sentence above names and the one nothing asserted.
  // Twice over, because the halves prove different things and one of them is not always available. An
  // injected reader that raises `EACCES` proves this helper wraps that error and names the path the
  // way it does for the other two, on any filesystem and for any user; a real mode-000 file proves an
  // actual refusal by the OS arrives here as the same answer. The second half is skipped for uid 0,
  // for whom mode bits refuse nothing: the file would simply open, and the red would be a statement
  // about the account running the suite rather than about this repository.
  const refused = join(dir, 'refused.yml');
  writeFileSync(refused, 'name: Release\n');
  assert.throws(
    () =>
      readWorkflow(refused, () => {
        const denied = new Error(`EACCES: permission denied, open '${refused}'`);
        denied.code = 'EACCES';
        throw denied;
      }),
    new RegExp(`cannot read the workflow at ${refused}: EACCES`),
  );
  if (process.getuid?.() !== 0) {
    chmodSync(refused, 0o000);
    assert.throws(() => readWorkflow(refused, readFileSync), new RegExp(`cannot read the workflow at ${refused}`));
    assert.throws(() => readWorkflow(refused, readFileSync), /EACCES/);
    chmodSync(refused, 0o600);
  }

  // ... and an EMPTY file, which opens cleanly and is the case a raw read cannot tell from a real
  // one. `parseWorkflow('')` would refuse it too; this refuses it one layer earlier, where the
  // message can still name the path instead of naming a missing `jobs:` key.
  const empty = join(dir, 'empty.yml');
  writeFileSync(empty, '   \n\n');
  assert.throws(() => readWorkflow(empty, readFileSync), new RegExp(`the workflow at ${empty} is empty`));

  // NOT VACUOUS: the same helper reads the delivered file, and this suite's own assertions go
  // through it.
  assert.match(readWorkflow(WORKFLOW, readFileSync), /^name: Release/m);
});

test('AC1: the "Version Packages" job references no deployment environment and cannot publish', () => {
  const workflow = parseWorkflow(readWorkflow(WORKFLOW, readFileSync));
  const version = workflow.byId.version;
  assert.ok(version, 'release.yml must keep a job that opens the Version PR without an approval');

  // NO ENVIRONMENT AND NO CONDITION. An environment here would put the Version PR itself behind an
  // approval, which is the defect this split exists to remove: a run that opens no Version PR
  // publishes nothing, and asking a human to approve it bought nothing and expired in 30 days.
  assert.equal(version.keys.environment, undefined, 'the version job must reference no environment');
  assert.equal(version.keys.if, undefined, 'the version job runs on every path, so it carries no condition');
  assert.equal(version.keys.needs, undefined, 'nothing may run ahead of the job that holds the gate');

  // It is the job that runs changesets/action's version arm, and the step is unconditional: a repo
  // that has never released lands on `is-release=false` and STILL needs this step to run, or the
  // version never moves off its scaffold value and the deadlock is permanent.
  const action = version.steps.filter((step) => /uses: changesets\/action@/.test(step.body));
  assert.equal(action.length, 1, 'exactly one changesets/action step in the version job');
  assert.equal(action[0].fields.if, undefined, 'the version-PR step must run unconditionally');
  assert.doesNotMatch(
    action[0].body,
    STEP_CONDITION_LINE,
    'the version-PR step must run unconditionally in every spelling of the key: `if:`, `if :`, `"if":`',
  );
  assert.equal(action[0].with.version, 'pnpm run version');

  // AND IT IS HANDED NO PUBLISH COMMAND AT ALL. Not an expression that evaluates to the empty
  // string: no `publish:` key. `changesets/action` runs the publish command itself, so the absence
  // of the input is the absence of the capability, and there is no condition left to get wrong.
  assert.equal(
    action[0].with.publish,
    undefined,
    'the version job must not declare a publish input in any form, not even a withheld one',
  );

  // AND THE NEAR END OF THE DISCRIMINATOR CHAIN IS PINNED WHOLE, THE WAY THE FAR END IS. The split
  // turned one hop into two: the gate's own answer, `steps.notes.outputs.is-release`, is republished
  // here as `jobs.version.outputs.is-release`, and only then read by the environment-held job's `if:`.
  // That `if:` is pinned whole below and in test/release-notes.test.mjs, but a pin on the reader says
  // nothing about the value it reads. With this line unpinned, `is-release: 'true'` - one edit, in a
  // block no test looked at - starts the environment-held job on EVERY push to a caller's default
  // branch: every merge enters an approval wait, every merge puts NPM_TOKEN on a runner, and the
  // 30-day expiry clock is back on requests that buy nothing. That is the approval-per-merge defect
  // this split exists to remove, restored under thirteen callers at once, with both suites green.
  // Deleting the line instead fails the other way and just as silently: `needs.version.outputs.
  // is-release` then reads empty forever and `release` never starts again. So the value is pinned to
  // the gate's own output and nothing else, and its absence is a failure rather than a default.
  //
  // TWO CONJUNCTS ARE ADDED TO IT, AND THEY ARE PINNED WHOLE WITH IT, because the only edits they
  // permit are ones that withhold. A version the notes gate calls pending but npm already serves (a
  // stage promoted after its run stopped watching) has nothing left to publish, so `promoted.live`
  // takes it out; an empty `live`, which is what every fault in that step leaves, changes nothing.
  // And a version whose `v<version>` is not on its version commit is not published at all, because
  // once the default branch's workflow files move on no GITHUB_TOKEN can tag it, and a version on npm
  // that can never be tagged can never be released (transform 0.1.4, 2026-11-08). That term reads
  // `== 'true'`, so a tag step that was skipped, refused or faulted withholds. Every term is ANDed
  // to the notes gate's own `== 'true'`, so no value of either can start the environment-held job
  // on a run the notes gate did not call a release.
  assert.ok(version.blocks.outputs, 'the version job must declare the outputs the publish job reads');
  assert.equal(
    version.blocks.outputs['is-release'],
    "${{ steps.notes.outputs.is-release == 'true' && steps.promoted.outputs.live != 'true' && steps.tag.outputs.ready == 'true' }}",
    'the discriminator the publish job is gated on must be the notes gate\'s own answer, narrowed only by "already live" and "not tagged"',
  );
});

test('AC2 and AC10: every step that can reach the registry is in the job named `release`, which holds the environment', () => {
  const workflow = parseWorkflow(readWorkflow(WORKFLOW, readFileSync));
  const release = workflow.byId.release;

  // THE JOB ID IS THE CHECK CONTEXT. A caller's context for a reusable workflow is
  // `<caller job id> / <called job id>`, so every caller's required-check configuration names
  // `release`. Renaming this job leaves those contexts reporting nothing at all, and a required
  // context that never reports leaves a pull request pending and unmergeable by anyone.
  assert.ok(release, 'the environment-held publishing job must keep the identifier `release`');
  assert.equal(release.keys.environment, 'release', 'the publish job must sit in the caller\'s release environment');
  assert.equal(release.keys.needs, 'version');

  // THE WHOLE EXPRESSION, NOT A SUBSTRING OF IT. After the split this one line is the only thing
  // keeping the caller's `release` environment off the every-merge path, so it is pinned the way its
  // predecessor was. Merely requiring the condition to APPEAR somewhere passes on
  // `... == 'true' || true`, which contains every character a substring match looks for and starts
  // the environment-held job on every push to a caller's default branch: that is the
  // approval-per-merge defect this split exists to remove, restored under thirteen callers at once,
  // with the suites green. The pre-split suite pinned the `publish:` input whole for exactly this
  // reason and said so; the decision moved to this line, so the whole-expression pin moves with it.
  // There is no edit to this line that should be anything other than deliberate.
  assert.equal(
    release.keys.if,
    "${{ needs.version.outputs.is-release == 'true' }}",
    'the publish job\'s condition is pinned whole: no extra disjunct, no negation, no second term',
  );

  const reaching = allSteps(workflow).filter(reachesRegistry);
  assert.ok(reaching.length >= 2, 'no step reaches the registry, so this assertion proves nothing');
  for (const step of reaching) {
    assert.equal(
      workflow.byId[step.job].keys.environment,
      'release',
      `"${step.label}" can reach the registry and must run in the environment-held job, not \`${step.job}\``,
    );
  }
  // And the environment is on exactly one job: an environment on the version job would restore the
  // approval-per-merge this change removes.
  assert.deepEqual(
    workflow.jobs.filter((job) => job.keys.environment !== undefined).map((job) => job.id),
    ['release'],
  );
});

test('AC3: the protection gate runs unconditionally, on every path, ahead of everything', () => {
  const text = readWorkflow(WORKFLOW, readFileSync);
  const workflow = parseWorkflow(text);

  const gates = allSteps(workflow).filter(isGate);
  assert.equal(gates.length, 1, 'exactly one step runs the environment gate');
  const gate = gates[0];
  assert.match(gate.body, /node \.cosyte-release-tooling\/scripts\/environment-gate\.mjs --environment release/);

  // NOTHING ABOVE IT, AT EITHER LEVEL. A step-level `if:` skips the gate; a job-level `if:` skips
  // the job that holds it, and a skipped job concludes `skipped`, which a required context counts as
  // SUCCESS. Both are the same failure and it is silent, which is why both are pinned.
  const gateJob = workflow.byId[gate.job];
  assert.equal(gate.fields.if, undefined, 'a gate behind a step condition is a gate that can be skipped');
  assert.doesNotMatch(
    gate.body,
    STEP_CONDITION_LINE,
    'a gate behind a step condition is a gate that can be skipped, in every spelling of the key',
  );
  assert.equal(gateJob.keys.if, undefined, 'a gate in a conditional job is a gate that can be skipped');
  assert.equal(gateJob.keys.environment, undefined, 'the gate runs on every path, so its job waits on no approval');

  // What is allowed to precede it INSIDE ITS OWN JOB is this repo's own script arriving, and the
  // step that says which commit it is arriving from. A caller tree, a package manager or a registry
  // credential ahead of the gate would each be a step taken on the strength of a human gate nobody
  // had checked; the announcement is pinned to its whole program above, so it can never become one.
  for (const step of gateJob.steps.slice(0, gate.index)) {
    assert.ok(
      isToolingCheckout(step) || isRefAnnouncement(step),
      `"${step.label}" runs before the gate and is neither the tooling checkout nor its ref announcement`,
    );
  }
  // ... and the allowance is not a hole a rewritten step can walk through: the same predicate over
  // a step that has grown a fetch, an input or a second variable refuses it. A widening that cannot
  // fail is the shape this whole file exists to refuse.
  const announcements = gateJob.steps.slice(0, gate.index).filter(isRefAnnouncement);
  assert.equal(announcements.length, 1, 'exactly one announcement precedes the gate, and it is real');
  const grown = { ...announcements[0], fields: { ...announcements[0].fields, run: `${REF_ANNOUNCEMENT_SCRIPT} curl x` } };
  assert.equal(isRefAnnouncement(grown), false, 'a step that has grown a command past the announcement is refused');
  const withInput = { ...announcements[0], with: { repository: 'cosyte/.github' } };
  assert.equal(isRefAnnouncement(withInput), false, 'a step that has grown an input is refused');
  const withSecret = { ...announcements[0], env: { ...announcements[0].env, NPM_TOKEN: 'x' } };
  assert.equal(isRefAnnouncement(withSecret), false, 'a step that has grown a second variable is refused');

  // And ACROSS JOBS: every step in any job that checks out a caller tree, authenticates to a
  // registry, packs or publishes is either below the gate in the gate's own job, or in a job that
  // `needs:` the gate's job. A job added without a `needs:` would fail here rather than quietly
  // running unguarded. `needs:` alone means "cannot start until that job SUCCEEDED" only for a job
  // with no status function in its condition; `finalize` has one, and AC9 pins the output that
  // keeps it from starting after a refused gate.
  for (const [label, matches] of Object.entries(CATEGORIES)) {
    const found = allSteps(workflow).filter(matches);
    assert.ok(found.length > 0, `no step ${label}, so this assertion proves nothing`);
    for (const step of found) {
      if (step.job === gate.job) {
        assert.ok(step.index > gate.index, `"${step.label}" ${label} and must run AFTER the protection gate`);
      } else {
        assert.ok(
          dependsOn(workflow, step.job, gate.job),
          `"${step.label}" ${label} in job \`${step.job}\`, which does not need the job holding the gate`,
        );
      }
    }
  }
});

/**
 * The npm write credential must not be reachable from the AMBIENT environment of a job: neither the
 * job's own `env:` block nor the workflow-level `env:` block above `jobs:`.
 *
 * Both reach every step of the job without appearing in any of them, so both are exactly AC6's "in
 * that job's environment", and both are spellings a step-by-step sweep cannot see. The workflow-level
 * one is the wider hole of the two, because it is written once, outside either job, and lands in the
 * un-approved one for free; before the split it sat inside the single job the environment held, and
 * the split is what turned it into a window on a write credential nobody approved.
 *
 * GITHUB MERGES THESE TWO, which is why both are read rather than "the job's if it has one, else the
 * workflow's" the way `effectivePermissions` reads `permissions:`. Split out of the test below so
 * each scope can be shown to bite: the delivered file has neither block, and an absence assertion
 * over two empty maps proves nothing on its own.
 *
 * FOUR LAYERS, AND THE JOB SCOPE NOW HAS THE SAME FOUR THE WORKFLOW SCOPE HAS. The parsed maps name
 * the variable in the failure message; the raw `env:` text catches a value the line reader cannot
 * resolve; and the PREAMBLE sweep - every line of the scope above the thing it contains, `jobs:` for
 * the workflow and `steps:` for a job - catches a key nobody here anticipated. The job scope used to
 * stop at the first of those and read one spelling of `env:` at that, so a one-line flow mapping
 * reached every step of the un-approved job with all three suites green. Symmetry between the two
 * scopes is not tidiness here: it is the property that stops one of them being a spelling behind.
 */
function assertNoAmbientNpmCredential(text, job) {
  const workflow = workflowEnv(text);
  const scopes = [
    ['the workflow-level env:, above `jobs:`', workflow.vars],
    ['its own job-level env:', job.blocks.env ?? {}],
  ];
  for (const [where, vars] of scopes) {
    for (const [name, value] of Object.entries(vars)) {
      assert.ok(
        name !== 'NPM_TOKEN' && name !== 'NODE_AUTH_TOKEN',
        `job \`${job.id}\` hands ${name} to every step it has, through ${where}`,
      );
      assert.doesNotMatch(
        value,
        NPM_SECRET_REF,
        `job \`${job.id}\`'s \`${name}\`, set in ${where}, reads the npm secret in the un-approved job`,
      );
      assertNoUnresolvableSecretIndex(value, `job \`${job.id}\`'s \`${name}\`, set in ${where},`);
    }
  }
  // AND THE BLOCK AS TEXT, so a value the line parser above cannot read is swept rather than
  // skipped: `FOO: >-` on one line and `${{ secrets.NPM_TOKEN }}` on the next parses to `>-` and
  // passes both checks above while reaching every step of both jobs.
  assert.doesNotMatch(
    workflow.raw,
    NPM_SECRET_REF,
    'the workflow-level env: block reads the npm secret, so every step of every job can read it',
  );
  // ... and the JOB's own env: as text, for the same reason at the scope below it.
  assert.doesNotMatch(
    job.raw.env ?? '',
    NPM_SECRET_REF,
    `job \`${job.id}\`'s own env: reads the npm secret, so every step it has can read it`,
  );
  assertNoUnresolvableSecretIndex(job.raw.env ?? '', `job \`${job.id}\`'s own env:`);
  // AND THE JOB'S WHOLE PREAMBLE AS TEXT - every line of it above `steps:` - which is to this scope
  // exactly what the workflow-preamble sweep below is to the one above it, and it is here for the
  // same reason. Every check up to this line has to RECOGNISE a key before it can read a value, so
  // each is closed only for the keys someone thought of: `env:` is the one that hands a credential
  // to every step at once, but it is not the only one that can (`container:` and `services:` carry
  // `credentials:`, and a key that postdates this file carries whatever it carries). This asserts
  // the npm write credential is not named in this job's own keys AT ALL, under any key, in any
  // syntax. Safe to assert flatly because it runs only for the job the credential must never reach:
  // the delivered `version` job names it nowhere, and `release`, which legitimately holds it, is
  // never passed to this function.
  assert.doesNotMatch(
    job.preamble.join('\n'),
    NPM_SECRET_REF,
    `job \`${job.id}\` names the npm secret in its own keys, above \`steps:\`, where a key that carries it hands it to every step`,
  );
  assertNoUnresolvableSecretIndex(job.preamble.join('\n'), `job \`${job.id}\`'s own keys`);
  // AND THE WHOLE PREAMBLE AS TEXT, which is the backstop that closes the spelling game rather than
  // adding one more spelling to it. Every check above this line has to RECOGNISE the key before it
  // can read the value, so each of them is only ever closed for the spellings someone thought of.
  // This one asserts that the npm write credential is not named above `jobs:` at all, in any syntax,
  // under any key: a multi-line flow mapping, an anchor, a form of `env:` that postdates this file.
  // Safe to assert flatly because the delivered preamble names it nowhere - the `workflow_call`
  // declaration spells it `NPM_TOKEN:`, without the `secrets` context an expression needs to READ
  // it in either of the two forms `NPM_SECRET_REF` knows.
  assert.doesNotMatch(
    workflowPreamble(text),
    NPM_SECRET_REF,
    'the npm secret is read above `jobs:`, where the only thing that can consume it hands it to every job',
  );
  // ... and the preamble may not reach `secrets` through an index that cannot be resolved to a name,
  // which is the one remaining way to name the credential without spelling it.
  assertNoUnresolvableSecretIndex(workflowPreamble(text), 'the workflow preamble');
}

/**
 * The npm write credential must not be reachable from any STEP of a job: not as a variable it sets,
 * not as a registry credential file it asks `setup-node` to write, and not as an expression its own
 * body reads.
 *
 * Extracted from the test below so it can be shown to BITE, the way the ambient check above is.
 * `assert.doesNotMatch` over a delivered file that has never carried the credential passes whether
 * or not the pattern it matches with is any good, and "the pattern was not good enough" is exactly
 * how the index spelling stayed reachable through five earlier proofs.
 */
function assertNoStepNpmCredential(job, where = 'the un-approved job') {
  for (const step of job.steps) {
    assert.equal(step.env.NPM_TOKEN, undefined, `"${step.label}" hands NPM_TOKEN to ${where}`);
    assert.equal(step.env.NODE_AUTH_TOKEN, undefined, `"${step.label}" hands NODE_AUTH_TOKEN to ${where}`);
    // `registry-url` is what makes setup-node write `_authToken=${NODE_AUTH_TOKEN}` into an npmrc
    // and point NPM_CONFIG_USERCONFIG at it. A registry credential FILE in a job no human approved
    // is the same defect as the variable, one indirection out.
    assert.equal(
      step.with['registry-url'],
      undefined,
      `"${step.label}" writes a registry credential file in ${where}`,
    );
    // The step's RAW text, so a value under a name nothing here knows is still refused, in either
    // form an expression can name the secret.
    assert.doesNotMatch(step.body, NPM_SECRET_REF, `"${step.label}" reads the npm secret in ${where}`);
    assertNoUnresolvableSecretIndex(step.body, `"${step.label}"`);
  }
}

test('AC6: the npm publish credential never reaches the un-gated job', () => {
  const text = readWorkflow(WORKFLOW, readFileSync);
  const workflow = parseWorkflow(text);
  const version = workflow.byId.version;

  // THE AMBIENT `env:` BLOCKS FIRST, both of them, because they are the spellings that reach every
  // step at once while appearing in none of them.
  assertNoAmbientNpmCredential(text, version);
  // ... and neither check is vacuous. The delivered file declares no `env:` at either level, so each
  // scope is proved to bite against a synthetic workflow with the credential planted in it, in the
  // spirit of AC12's `assert.throws` battery. JOB level first:
  const plantedInJob =
    'jobs:\n' +
    '  version:\n' +
    '    env:\n' +
    "      NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}\n" +
    '    steps:\n' +
    '      - run: echo "no step of mine names it, and all of them can read it"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(plantedInJob, parseWorkflow(plantedInJob).byId.version),
    /hands NODE_AUTH_TOKEN to every step it has, through its own job-level env:/,
  );
  // ... and the SAME SCOPE IN THE OTHER TWO SPELLINGS, which is where this check was a spelling
  // behind the workflow-level one. A one-line flow mapping is what Actions does with the block
  // above, written differently; it created no block at all here, so the read came back empty about
  // a job that hands the npm write credential to every step it has.
  const flowInJob =
    'jobs:\n' +
    '  version:\n' +
    '    env: { NODE_AUTH_TOKEN: "${{ secrets.NPM_TOKEN }}" }\n' +
    '    steps:\n' +
    '      - run: echo "one line, no block, and every step of this job holds the token"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(flowInJob, parseWorkflow(flowInJob).byId.version),
    /hands NODE_AUTH_TOKEN to every step it has, through its own job-level env:/,
  );
  // ... under a name none of the name checks know, so it is the VALUE that has to be read:
  const flowInJobInnocentName =
    'jobs:\n' +
    '  version:\n' +
    '    env: { RELEASE_HELPER: "${{ secrets.NPM_TOKEN }}" }\n' +
    '    steps:\n' +
    '      - run: echo "the name says nothing and the value says everything"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(flowInJobInnocentName, parseWorkflow(flowInJobInnocentName).byId.version),
    /`RELEASE_HELPER`, set in its own job-level env:.*reads the npm secret/,
  );
  // ... and in a flow mapping whose PAIRS this reader cannot split, which is what the raw sweep of
  // the job's own `env:` text exists for, exactly as at workflow level. A quoted key inside the
  // braces defeats the pair reader completely - it comes back with no variables at all - and the
  // text it came back empty about still hands the credential to every step of the job.
  const unsplittableInJob =
    'jobs:\n' +
    '  version:\n' +
    '    env: { "NODE_AUTH_TOKEN": "${{ secrets.NPM_TOKEN }}" }\n' +
    '    steps:\n' +
    '      - run: echo "no pair reader here splits this, and Actions does"\n';
  assert.deepEqual(
    parseWorkflow(unsplittableInJob).byId.version.blocks.env,
    {},
    'the quoted key inside the braces is meant to defeat the PARSED read - if it stops doing so, re-derive this proof',
  );
  assert.throws(
    () => assertNoAmbientNpmCredential(unsplittableInJob, parseWorkflow(unsplittableInJob).byId.version),
    /job `version`'s own env: reads the npm secret/,
  );
  // ... and finally UNDER A KEY THAT IS NOT `env:` AT ALL, which is what the job-preamble sweep is
  // for and why the job scope needed one. `container:` carries `credentials:`, and a job key that
  // postdates this file carries whatever it carries; no enumeration of keys closes that, and a text
  // sweep of the job's own lines does.
  const underAnotherJobKey =
    'jobs:\n' +
    '  version:\n' +
    '    container:\n' +
    '      image: node:22\n' +
    '    steps:\n' +
    '      - run: echo "not an env: anywhere, and the credential is on this runner"\n';
  assertNoAmbientNpmCredential(underAnotherJobKey, parseWorkflow(underAnotherJobKey).byId.version);
  const credentialUnderAnotherJobKey = underAnotherJobKey.replace(
    '      image: node:22\n',
    '      image: node:22\n      password: ${{ secrets.NPM_TOKEN }}\n',
  );
  assert.throws(
    () =>
      assertNoAmbientNpmCredential(
        credentialUnderAnotherJobKey,
        parseWorkflow(credentialUnderAnotherJobKey).byId.version,
      ),
    /job `version` names the npm secret in its own keys, above `steps:`/,
  );
  // ... including through an index nothing here can resolve, refused rather than read, the way the
  // workflow preamble's is.
  const computedIndexInJob =
    'jobs:\n' +
    '  version:\n' +
    "    env: { RELEASE_HELPER: \"${{ secrets[format('NPM{0}', '_TOKEN')] }}\" }\n" +
    '    steps:\n' +
    '      - run: echo "assembled at run time, unreadable here"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(computedIndexInJob, parseWorkflow(computedIndexInJob).byId.version),
    /reads `secrets` through an index nothing here can resolve/,
  );
  // ... and WORKFLOW level, one line above `jobs:`, which is the spelling that lands in a job
  // without being written in it. Nothing inside either job changes, which is exactly the problem.
  const plantedInWorkflow =
    'env:\n' +
    "  NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}\n" +
    '\n' +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "neither job names it, and every step of both can read it"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(plantedInWorkflow, parseWorkflow(plantedInWorkflow).byId.version),
    /hands NODE_AUTH_TOKEN to every step it has, through the workflow-level env:/,
  );
  // ... including under a name AC6 does not know, carried by a value that lives on the line BELOW
  // the key. A reader that stops at the colon comes back holding `">-"` and reports a variable set
  // to two punctuation characters; this one folds the line below in, so the NAMED check fires and
  // the failure message says which variable it is.
  const foldedInWorkflow =
    'env:\n' +
    '  RELEASE_HELPER: >-\n' +
    "    ${{ secrets.NPM_TOKEN }}\n" +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "the name is innocent and the value is not"\n';
  assert.equal(
    workflowEnv(foldedInWorkflow).vars.RELEASE_HELPER,
    '${{ secrets.NPM_TOKEN }}',
    'a folded value is the value it folds to, never the indicator that introduced it',
  );
  assert.throws(
    () => assertNoAmbientNpmCredential(foldedInWorkflow, parseWorkflow(foldedInWorkflow).byId.version),
    /`RELEASE_HELPER`, set in the workflow-level env:.*reads the npm secret/,
  );
  // ... and the RAW sweep of that block is what covers the case no pair reader can split, which is
  // the layer under all of them. A quoted key inside the block defeats the `^ {2}(\w+):` read
  // completely - it comes back with no variables at all - and the text it came back empty about
  // still hands the credential to every step of every job.
  const quotedKeyInWorkflow =
    'env:\n' +
    '  "RELEASE_HELPER": ${{ secrets.NPM_TOKEN }}\n' +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "no pair reader here splits this, and Actions does"\n';
  assert.deepEqual(
    workflowEnv(quotedKeyInWorkflow).vars,
    {},
    'the quoted key is meant to defeat the PARSED read - if it stops doing so, re-derive this proof',
  );
  assert.throws(
    () => assertNoAmbientNpmCredential(quotedKeyInWorkflow, parseWorkflow(quotedKeyInWorkflow).byId.version),
    /the workflow-level env: block reads the npm secret/,
  );
  // ... and under each of the OTHER TWO SPELLINGS OF THE KEY that Actions accepts. Neither changes
  // what the file does; both change what a reader looking for `^env:$` can see, which is the whole
  // point of writing it that way. The one-line flow mapping:
  const flowInWorkflow =
    'env: { NODE_AUTH_TOKEN: "${{ secrets.NPM_TOKEN }}" }\n' +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "one line, and every step of both jobs can read it"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(flowInWorkflow, parseWorkflow(flowInWorkflow).byId.version),
    /hands NODE_AUTH_TOKEN to every step it has, through the workflow-level env:/,
  );
  // ... and the quoted key, which is the dodge the gate probe's M12 writes against `if:`:
  const quotedInWorkflow =
    '"env":\n' +
    "  NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}\n" +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "two quote marks, and the reader looking for ^env:$ goes blind"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(quotedInWorkflow, parseWorkflow(quotedInWorkflow).byId.version),
    /hands NODE_AUTH_TOKEN to every step it has, through the workflow-level env:/,
  );
  // ... and finally a spelling NONE of the readers above understands, to prove the preamble backstop
  // is what stops this being an endless list. A flow mapping broken over three lines parses to no
  // pairs and has no indented body, so every name-based and value-based check comes back clean.
  const unparseableInWorkflow =
    'env: {\n' +
    "  NODE_AUTH_TOKEN: '${{ secrets.NPM_TOKEN }}'\n" +
    '}\n' +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "no reader here understands this, and Actions does"\n';
  assert.deepEqual(
    workflowEnv(unparseableInWorkflow).vars,
    {},
    'the multi-line flow mapping is meant to defeat the PARSED reads - if it stops doing so, re-derive this proof',
  );
  assert.throws(
    () => assertNoAmbientNpmCredential(unparseableInWorkflow, parseWorkflow(unparseableInWorkflow).byId.version),
    /the npm secret is read above `jobs:`/,
  );

  // ▶ AND THE OTHER AXIS ENTIRELY: not how the KEY that carries the credential is spelled, which is
  //   what every proof above varies, but how the CREDENTIAL ITSELF is named. Each of those sweeps
  //   ends in a text match, and a text match written against one spelling of the reference is closed
  //   for that one and open for the rest. GitHub expressions name a context member two ways, `.` and
  //   `[...]`, so `secrets['NPM_TOKEN']` is `secrets.NPM_TOKEN` under another name, reaches the same
  //   steps, and shares no substring with it. `NPM_SECRET_REF` is where both live; here is the proof
  //   that it knows each one, and the proof that it does NOT fire on the `workflow_call` declaration
  //   further down this file, which NAMES the secret without reading it and which the preamble sweep
  //   passes straight over.
  for (const spelling of [
    '${{ secrets.NPM_TOKEN }}',
    '${{secrets.NPM_TOKEN}}',
    "${{ secrets['NPM_TOKEN'] }}",
    '${{ secrets["NPM_TOKEN"] }}',
    "${{ secrets[ 'NPM_TOKEN' ] }}",
  ]) {
    assert.match(spelling, NPM_SECRET_REF, `${spelling} names the npm write credential and must be recognised`);
  }
  for (const innocent of [
    '  NPM_TOKEN:\n    required: true',
    '${{ secrets.GITHUB_TOKEN }}',
    "${{ secrets.RELEASE_PR_TOKEN || secrets.GITHUB_TOKEN }}",
    '${{ secrets.DOCS_REPO_DISPATCH_TOKEN }}',
  ]) {
    assert.doesNotMatch(innocent, NPM_SECRET_REF, `${innocent} does not read the npm write credential`);
  }
  // ... and it is WIRED, not merely correct in isolation. A constant proved by a table and used
  // nowhere would pass this test and guard nothing, so both ambient scopes are re-planted with the
  // index spelling, under an innocent variable name so the name checks cannot be what refuses them.
  // The name check already covers `NPM_TOKEN`/`NODE_AUTH_TOKEN` whatever the value says; an innocent
  // name is the case where the VALUE has to be read, which is where the spelling matters at all.
  const indexInWorkflow =
    'env:\n' +
    "  RELEASE_HELPER: ${{ secrets['NPM_TOKEN'] }}\n" +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "no dot anywhere, and every step of both jobs holds the npm token"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(indexInWorkflow, parseWorkflow(indexInWorkflow).byId.version),
    /`RELEASE_HELPER`, set in the workflow-level env:.*reads the npm secret/,
  );
  const indexInJob =
    'jobs:\n' +
    '  version:\n' +
    '    env:\n' +
    '      RELEASE_HELPER: ${{ secrets["NPM_TOKEN"] }}\n' +
    '    steps:\n' +
    '      - run: echo "the other quote, the other scope, the same credential"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(indexInJob, parseWorkflow(indexInJob).byId.version),
    /`RELEASE_HELPER`, set in its own job-level env:.*reads the npm secret/,
  );
  // ... including in a spelling of the KEY that defeats the parsed reads AND a spelling of the
  // REFERENCE that defeated the sweeps, together, which is the case both closures have to hold at
  // once for either to be worth anything.
  const bothAxesAtOnce =
    'env: {\n' +
    "  RELEASE_HELPER: ${{ secrets['NPM_TOKEN'] }}\n" +
    '}\n' +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "unreadable key, unswept reference, and Actions resolves it fine"\n';
  assert.deepEqual(
    workflowEnv(bothAxesAtOnce).vars,
    {},
    'the multi-line flow mapping is meant to defeat the PARSED reads - if it stops doing so, re-derive this proof',
  );
  assert.throws(
    () => assertNoAmbientNpmCredential(bothAxesAtOnce, parseWorkflow(bothAxesAtOnce).byId.version),
    /the npm secret is read above `jobs:`/,
  );
  // ... and the key that is not a literal at all, which no enumeration of spellings can ever reach
  // and which is therefore refused rather than read. `format('NPM{0}', '_TOKEN')` evaluates to
  // `NPM_TOKEN` at run time and to nothing at all here.
  const computedIndex =
    'env:\n' +
    "  RELEASE_HELPER: ${{ secrets[format('NPM{0}', '_TOKEN')] }}\n" +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "the name is assembled at run time, so no pattern here can read it"\n';
  assert.throws(
    () => assertNoAmbientNpmCredential(computedIndex, parseWorkflow(computedIndex).byId.version),
    /reads `secrets` through an index nothing here can resolve/,
  );
  // ... while a RESOLVABLE index of some other secret is left alone, because the refusal is about
  // what cannot be read, not about the bracket.
  const innocentIndex =
    'env:\n' +
    "  GH: ${{ secrets['GITHUB_TOKEN'] }}\n" +
    'jobs:\n' +
    '  version:\n' +
    '    steps:\n' +
    '      - run: echo "an index this check can resolve, naming a secret AC6 is not about"\n';
  assertNoAmbientNpmCredential(innocentIndex, parseWorkflow(innocentIndex).byId.version);

  assertNoStepNpmCredential(version);

  // `finalize` IS SWEPT THE SAME WAY, AT BOTH SCOPES, BECAUSE IT IS THE OTHER JOB NO HUMAN APPROVES.
  // It runs on a later push for a version npm already serves, with no environment, and it installs
  // and builds the caller's tree, so third-party lifecycle scripts run in it. The npm write credential
  // has no business there and nothing in it needs one: it cuts a GitHub release and dispatches docs.
  const finalize = workflow.byId.finalize;
  assert.ok(finalize, 'release.yml must keep the finalize job this sweep is about');
  assertNoAmbientNpmCredential(text, finalize);
  assertNoStepNpmCredential(finalize);
  // ... and that sweep is not vacuous either, in EITHER of the two forms an expression can name the
  // secret. The dot form is the one the delivered file uses in `release` and the one every earlier
  // proof was written against; the index form is the one that reaches the same secret while
  // containing no `secrets.NPM_TOKEN` substring at all. Both are planted BELOW the gate on purpose,
  // where AC3's step-order rule cannot be what refuses them, so it is this sweep that has to.
  for (const spelling of ["${{ secrets.NPM_TOKEN }}", "${{ secrets['NPM_TOKEN'] }}"]) {
    const plantedInStep =
      'jobs:\n' +
      '  version:\n' +
      '    steps:\n' +
      '      - run: echo "no env: anywhere, and the token still lands in a file on this runner"\n' +
      '      - name: Warm the registry\n' +
      `        run: echo "//registry.npmjs.org/:_authToken=${spelling}" > ~/.npmrc\n`;
    assert.throws(
      () => assertNoStepNpmCredential(parseWorkflow(plantedInStep).byId.version),
      /"Warm the registry" reads the npm secret in the un-approved job/,
      `the per-step sweep must refuse ${spelling}`,
    );
  }

  // THE ENVIRONMENT-HELD JOB IS SWEPT TOO NOW, BECAUSE NO npm TOKEN EXISTS FOR IT TO HOLD. Every
  // publish authenticates through npm trusted publishing: the publishing tool exchanges the job's
  // OIDC token at npm, so `id-token: write` is the npm credential and nothing else is. The sweeps
  // above hold for `release` as they do for the two jobs no human approves.
  const release = workflow.byId.release;
  assertNoAmbientNpmCredential(text, release);
  assertNoStepNpmCredential(release, 'the environment-held job, which publishes through trusted publishing');

  // NOT VACUOUS: the publish still happens, in exactly one step, in the job the environment holds,
  // and that job, and no other, holds the permission the OIDC exchange needs.
  const publisher = release.steps.filter((step) => step.with.publish !== undefined);
  assert.equal(publisher.length, 1, 'exactly one step publishes');
  assert.equal(release.keys.environment, 'release');
  assert.equal(effectivePermissions(text, release)['id-token'], 'write', 'the publishing job makes the OIDC exchange');
  for (const job of [version, finalize]) {
    assert.equal(
      effectivePermissions(text, job)['id-token'],
      undefined,
      `job \`${job.id}\` holds id-token: write, which is now a publish credential, on a runner no human approved`,
    );
  }
  // The publish command itself, pinned WHOLE rather than matched, because this is the string the
  // OIDC exchange is spent on. Two arms, both non-empty: the staged one when `publish-floor`
  // reported that the package already exists on the registry, and the direct one otherwise. There
  // is no third arm and no empty arm; withholding is the job-level `if:`, pinned in AC2/AC10.
  assert.equal(
    publisher[0].with.publish,
    "${{ steps.publish-floor.outputs.mode == 'staged' && format('node .cosyte-release-tooling/scripts/" +
      "staged-publish.mjs stage --package {0}', inputs.package-name) || 'pnpm run release' }}",
  );
});

test('AC9: no packing, registry authentication or publishing is reachable past a failed gate', () => {
  const workflow = parseWorkflow(readWorkflow(WORKFLOW, readFileSync));

  // A failed step fails its job and skips every step below it, UNLESS that step opts back in by
  // naming a status-check function. That is the mechanism and it is what is classified on: ANY of
  // `always()`, `failure()`, `cancelled()` or `success()` in a condition removes the implicit
  // `success()` Actions would otherwise add, so the set of steps carrying one is pinned by name, PER
  // JOB, and none of them may pack, authenticate or publish.
  //
  // `success(` IS IN THE SET AND WAS NOT. Three spellings were enumerated here and `!success()` was
  // the fourth, which is the same opt-in with a negation in front of it: a packing step carrying it
  // ran in the un-approved job, after the gate had refused, with all three suites green. Enumerating
  // negations is the game that produced that hole, so the classification is on the FUNCTION now, not
  // on the shape of the expression around it. A step conditioned on a plain `success()` joins the
  // set too and simply has to be listed, which costs a line and cannot be wrong in the open
  // direction.
  const expected = {
    version: ['Drop the release credentials from disk'],
    release: [
      'Drop the release credentials from disk',
      'Report the staged version for a maintainer',
      'The published package must be installable from the registry',
      'Collect the npm debug log',
      'Upload the npm debug log',
    ],
    finalize: [],
  };
  // The set is derived from the condition a step SPELLS, not only from the one the parser read, so a
  // step opting back in through `if :` or `"if":` joins the set and has to be accounted for here
  // like any other. The parser refuses those spellings outright now; `conditionsOf` is what keeps
  // this list honest if that ever stops being true.
  for (const job of workflow.jobs) {
    const optsBackIn = job.steps.filter(optsBackInAfterFailure);
    assert.deepEqual(
      optsBackIn.map((step) => step.label),
      expected[job.id],
      `a new step in \`${job.id}\` that runs after a failure has to be considered against AC9 rather than added quietly`,
    );
    for (const step of optsBackIn) {
      for (const [label, matches] of Object.entries(CATEGORIES)) {
        if (label === 'checks out a caller tree') continue;
        assert.equal(matches(step), false, `"${step.label}" ${label} and runs after a failure`);
      }
    }
  }

  // And each one that runs on `!cancelled()` is additionally conditioned on a step output that
  // CANNOT hold in a run this gate refused, because the step that would have set it never ran. Both
  // live in the environment-held job, which `needs:` the job the gate is in, so a refused gate
  // means that job never starts at all and neither output is ever written.
  //
  //   the install gate   `changesets/action` never ran, so `published` is empty, not `true`.
  //   the stage report   `publish-floor` runs in the same job, below the gate by job order, so
  //                      `mode` is empty, not `staged`. It also runs no tool: `staged-publish.mjs
  //                      report` reads a file and prints.
  const publishing = workflow.byId.release.steps;
  const installGate = publishing.find(
    (step) => step.label === 'The published package must be installable from the registry',
  );
  assert.match(installGate.fields.if, /steps\.changesets\.outputs\.published == 'true'/);
  const stageReport = publishing.find((step) => step.label === 'Report the staged version for a maintainer');
  assert.match(stageReport.fields.if, /steps\.publish-floor\.outputs\.mode == 'staged'/);

  // THE FLOOR GATE IS BELOW THE PROTECTION GATE ACROSS THE JOB BOUNDARY, which is what the split
  // turned this assertion into: a step index cannot compare two jobs. It is IN the environment-held
  // job (its `mode` is a STEP output, and a step output does not cross a job boundary, so the three
  // conditions that read it have to be its job-mates) and it is in NO other job, and that job
  // `needs:` the one carrying the protection gate. AC3's own test owns the `needs:` half; this
  // pins the placement the reasoning rests on.
  assert.equal(
    publishing.filter((step) => /publish-floor\.mjs/.test(step.body)).length,
    1,
    'the floor gate belongs to the job that publishes, whose runner is the one it measures',
  );
  assert.equal(
    workflow.byId.version.steps.filter((step) => /publish-floor\.mjs/.test(step.body)).length,
    0,
    'a floor gate in the un-gated job would leave `steps.publish-floor.outputs.mode` empty in the job that reads it',
  );
  assert.equal(workflow.byId.release.keys.needs, 'version');
  assert.match(stageReport.body, /staged-publish\.mjs report/, 'it reports; it does not stage or publish');

  // THE SAME QUESTION ONE SCOPE UP, BECAUSE A JOB CAN OPT BACK IN TOO. `finalize` carries
  // `!cancelled()` at JOB level, which `test/skipped-required-context.test.mjs` requires of a job
  // with `needs:` and no environment (README.md, "What a skipped required context does to a merge"),
  // and which starts it after the version job FAILED. It checks
  // out a caller tree and packs, so the step classification above does not reach it: its steps carry
  // no status function, and they run whenever the job does. What keeps it off a refused gate is the
  // output its condition reads, and that is pinned link by link, the way the stage report's is:
  //
  //   its condition requires `needs.version.outputs.finalize == 'true'`;
  //   that output is the version job's `steps.promoted.outputs.finalize`, ANDed with the tag step's
  //   `ready`, and nothing else;
  //   the steps that write them sit BELOW the gate in the gate's own job and do not opt back in,
  //   so a gate that refused means those steps never ran and the output is `false`, not `true`.
  const survivingJobs = workflow.jobs.filter((job) => STATUS_CHECK_FUNCTION.test(job.keys.if ?? ''));
  assert.deepEqual(
    survivingJobs.map((job) => job.id),
    ['finalize'],
    'a job that starts after its dependency failed has to be considered against AC9 rather than added quietly',
  );
  const finalize = workflow.byId.finalize;
  assert.equal(finalize.keys.needs, 'version');
  assert.equal(finalize.keys.environment, undefined, 'finalize must not hold the release environment');
  assert.match(finalize.keys.if, /needs\.version\.outputs\.finalize == 'true'/);
  assert.match(finalize.keys.if, /needs\.version\.outputs\.is-release != 'true'/);
  assert.equal(
    workflow.byId.version.blocks.outputs.finalize,
    "${{ steps.promoted.outputs.finalize == 'true' && steps.tag-finalize.outputs.ready == 'true' }}",
  );
  const versionSteps = workflow.byId.version.steps;
  const gateStep = versionSteps.find(isGate);
  for (const id of ['promoted', 'tag-finalize', 'tag']) {
    const writer = versionSteps.find((step) => step.fields.id === id);
    assert.ok(writer && gateStep, `the ${id} step and the gate must both be in the version job`);
    assert.ok(writer.index > gateStep.index, `the ${id} step, which \`finalize\` reads, must run below the protection gate`);
    assert.equal(optsBackInAfterFailure(writer), false, `and the ${id} step must not itself run after a failure`);
  }

  // AND THE CLASSIFIER IS ASKED WHAT IT MATCHES, IN BOTH DIRECTIONS. `assert.deepEqual` over the
  // list above passes whether or not the predicate that built it is any good, which is exactly how
  // `!success()` stayed out of the set: nothing ever put a step carrying one in front of it. It is
  // put in front of it here, against workflow text held in this test rather than read from disk, so
  // a later edit that narrows the predicate back to three spellings turns this suite red on its own.
  const conditioned = (spelling) =>
    parseWorkflow(
      'jobs:\n  version:\n    steps:\n      - name: Pack the docs early\n' +
        `        if: ${spelling}\n` +
        '        run: pnpm pack:docs\n',
    ).byId.version.steps[0];
  for (const spelling of [
    '${{ always() }}',
    '${{ failure() }}',
    '${{ !cancelled() }}',
    '${{ !success() }}',
    "${{ success() || github.event_name == 'push' }}",
    '${{ always () }}',
  ]) {
    assert.ok(
      optsBackInAfterFailure(conditioned(spelling)),
      `${spelling} names a status-check function, so the step runs after a failure and has to be accounted for`,
    );
  }
  for (const ordinary of ["${{ github.event_name == 'push' }}", "${{ steps.notes.outputs.is-release == 'true' }}"]) {
    assert.equal(
      optsBackInAfterFailure(conditioned(ordinary)),
      false,
      `${ordinary} names no status-check function, so the step is skipped after a failure like any other`,
    );
  }
  // ... and it reads the condition WHEREVER its value lives, which is the other half: a folded
  // `if: >-` used to leave the reader holding `">-"`, and a step whose `always()` was one line down
  // never joined the set it had to be accounted for in.
  const foldedOptIn = parseWorkflow(
    'jobs:\n  version:\n    steps:\n      - name: Pack the docs early\n' +
      '        if: >-\n          ${{ !success() }}\n        run: pnpm pack:docs\n',
  ).byId.version.steps[0];
  assert.ok(optsBackInAfterFailure(foldedOptIn), 'a condition on the line below the key is still that condition');

  // CONTINUE-ON-ERROR IS THE OTHER WAY PAST A FAILED GATE, and it is not a condition at all, so
  // nothing above this line can see it. At STEP scope it lets the gate run, print its refusal and
  // NOT fail the run, so the Version PR opens and `release` starts on a caller whose `release`
  // environment protects nothing. At JOB scope it does the same one level up: the job holding the
  // gate cannot fail, so `needs:` is satisfied and the publish job starts anyway. Both are legal
  // YAML, both are one line, and both left every suite green.
  //
  // Asserted over EVERY step of BOTH jobs rather than over the gate alone. A tolerated failure
  // anywhere in the gate's job breaks the same chain: `needs: version` is satisfied by a job that
  // concluded `success` because a step inside it was allowed to fail. The delivered workflow uses
  // the key nowhere, so the flat absence claim costs nothing and a first use has to be argued here.
  for (const job of workflow.jobs) {
    assert.equal(
      job.keys['continue-on-error'],
      undefined,
      `job \`${job.id}\` cannot fail, so nothing inside it can stop the run, gate included`,
    );
    for (const step of job.steps) {
      assert.equal(
        step.fields['continue-on-error'],
        undefined,
        `"${step.label}" in \`${job.id}\` is allowed to fail without failing the run, which is what a gate must not be`,
      );
    }
  }
  // ... and neither claim is vacuous, in either scope.
  const tolerantStep = parseWorkflow(
    'jobs:\n  version:\n    steps:\n      - name: The gate\n        continue-on-error: true\n        run: node gate.mjs\n',
  ).byId.version;
  assert.equal(tolerantStep.steps[0].fields['continue-on-error'], 'true', 'the reader must SEE the key at step scope');
  const tolerantJob = parseWorkflow(
    'jobs:\n  version:\n    continue-on-error: true\n    steps:\n      - name: The gate\n        run: node gate.mjs\n',
  ).byId.version;
  assert.equal(tolerantJob.keys['continue-on-error'], 'true', 'the reader must SEE the key at job scope');
});

/**
 * THE TOKEN EVERY CALLER GRANTS ITS CALLING JOB, as the caller block at the top of release.yml writes
 * it out and README.md asks of each caller. It is written here rather than read off release.yml's
 * column-0 block, because that block is `contents: read`: every job declares its own, so the
 * workflow-level one is the default only for a job that declares none. `install-check.test.mjs`
 * pins what the jobs ask for together to exactly this set.
 */
const CALLER_GRANT = Object.freeze({
  contents: 'write',
  'id-token': 'write',
  'pull-requests': 'write',
  actions: 'read',
});

/**
 * Every permission that asks a caller for more than it grants: on each job's permissions in force,
 * and on the column-0 block, which is what a job without its own block inherits. A called workflow's
 * token can only be narrowed, so each finding is a workflow that fails at startup, before any job
 * runs, on every caller at once.
 */
function beyondTheCallerGrant(text, granted = CALLER_GRANT) {
  const strength = { none: 0, read: 1, write: 2 };
  const findings = [];
  const check = (where, permissions) => {
    for (const [key, value] of Object.entries(permissions ?? {})) {
      const allowed = granted[key];
      if (allowed === undefined || strength[value] === undefined || strength[value] > strength[allowed]) {
        findings.push(`${where} asks for \`${key}: ${value}\` beyond the caller grant \`${key}: ${allowed ?? 'none'}\``);
      }
    }
  };
  check('the column-0 block', workflowPermissions(text));
  for (const job of parseWorkflow(text).jobs) check(`job \`${job.id}\``, effectivePermissions(text, job));
  return findings;
}

test('AC3 and AC10: every job names `contents`, the gated pair name `actions: read`, and no job asks a caller for more', () => {
  const text = readWorkflow(WORKFLOW, readFileSync);
  const workflow = parseWorkflow(text);

  // THE LITERAL ONE-KEY READING, KILLED BY A MANDATED TEST RATHER THAN BY A CALLER'S FIRST RELEASE.
  // "If you specify the access for any of these permissions, all of those that are not specified are
  // set to `none`", so a block whose only key is `actions: read` does not ADD a permission: it strips
  // `contents` off that job, and `actions/checkout` 403s on the very next step, on a FULLY COMPLIANT
  // caller, with none of the fail-closed refusal this gate exists to produce. Every job is checked,
  // not just the one with the gate in it.
  //
  // AND NO JOB MAY ASK FOR MORE THAN EVERY CALLER GRANTS, and neither may the column-0 block. A
  // called workflow's token can only be narrowed, so a job requesting a key, or a strength, its
  // caller does not grant is an ELEVATION that GitHub refuses at startup, before any job runs and
  // for every caller at once. `install-check.test.mjs` pins what the jobs ask for together to the
  // four keys the callers grant; this pins every job inside that set.
  for (const job of workflow.jobs) {
    const permissions = effectivePermissions(text, job);
    assert.ok(permissions, `job \`${job.id}\` must have permissions in force`);
    assert.ok(
      permissions.contents === 'read' || permissions.contents === 'write',
      `\`contents\` must be named in \`${job.id}\` and must grant read, got ${JSON.stringify(permissions.contents)}`,
    );
  }
  assert.deepEqual(beyondTheCallerGrant(text), []);
  // ... and the subset rule bites, on a real job and on both axes: a key the callers do not grant,
  // and a key they grant at a weaker strength than the job asks for.
  const extraKey = text.replace(
    '      contents: write # create the v<version> tag and the GitHub release\n',
    () => '      contents: write # create the v<version> tag and the GitHub release\n      issues: write\n',
  );
  assert.notEqual(extraKey, text, 'the mutation must land on the finalize job, or this proves nothing');
  assert.deepEqual(beyondTheCallerGrant(extraKey).map((finding) => finding.split(' asks')[0]), ['job `finalize`']);
  const withoutActions = beyondTheCallerGrant(text, { ...CALLER_GRANT, actions: 'none' });
  assert.deepEqual(
    withoutActions.map((finding) => finding.split(' asks')[0]),
    ['job `version`', 'job `release`'],
    'a caller that grants `actions: none` must be found short by the two jobs that read the environment',
  );
  assert.ok(withoutActions.every((finding) => /`actions: read`/.test(finding)));

  // THE COLUMN-0 BLOCK IS READ-ONLY, PINNED WHOLE. No job reads it, because every job declares its
  // own; what it governs is a job added later without a block, which then runs with `contents: read`
  // rather than silently holding every write. A write there is also what OpenSSF Scorecard's
  // Token-Permissions check scores as the worst case for the whole repository.
  assert.deepEqual(workflowPermissions(text), { contents: 'read' });
  // ... and the subset rule reaches it as well, so a widened default is an elevation it names.
  const widened = text.replace('\npermissions:\n  contents: read\n', () => '\npermissions:\n  contents: read\n  issues: write\n');
  assert.notEqual(widened, text, 'the mutation must land on the column-0 block');
  assert.deepEqual(widened.split('\npermissions:\n').length, 2, 'the column-0 block must be the only one at column 0');
  assert.deepEqual(beyondTheCallerGrant(widened).map((finding) => finding.split(' asks')[0]), ['the column-0 block']);
  // `actions: read` is the gate's read of the caller's environment protection, in `version`, and is
  // kept on `release` so a caller grants one shape for both. `finalize` reads no environment.
  for (const id of ['version', 'release']) {
    assert.equal(effectivePermissions(text, workflow.byId[id]).actions, 'read', `job \`${id}\` needs \`actions: read\``);
  }

  // Pinned whole, in both directions. `contents` stays at `write` in both: the version job pushes
  // the changeset-release branch, the release job creates tags and a GitHub release. `id-token` is
  // npm provenance and is deliberately ABSENT from the version job, which cannot publish: a
  // publish-signing token on a runner no human approved is a permission nobody asked for.
  assert.deepEqual(effectivePermissions(text, workflow.byId.version), {
    contents: 'write',
    'pull-requests': 'write',
    actions: 'read',
  });
  assert.deepEqual(effectivePermissions(text, workflow.byId.release), {
    contents: 'write',
    'id-token': 'write',
    'pull-requests': 'write',
    actions: 'read',
  });
  // `finalize` creates a tag and a GitHub release and nothing else, so `contents: write` is all it
  // holds. No `id-token`, because it signs nothing and publishes nothing; no `pull-requests`, because
  // it runs no `changesets/action`; no `actions`, because it reads no environment.
  assert.deepEqual(effectivePermissions(text, workflow.byId.finalize), { contents: 'write' });
});

test('the gate is handed the credential and the default-branch fallback the script expects', () => {
  const workflow = parseWorkflow(readWorkflow(WORKFLOW, readFileSync));
  const gate = allSteps(workflow).find(isGate);
  // The AUTOMATIC token, handed over under the name this file already uses for it. `GITHUB_TOKEN` in
  // release.yml means the credential `changesets/action` opens the Version PR with, which is
  // `RELEASE_PR_TOKEN` where a caller has one: an org-scoped PAT, which is not what should be reading
  // a caller's environments and is not scoped to the calling repository the way this read needs.
  assert.equal(gate.env.GH_TOKEN, '${{ secrets.GITHUB_TOKEN }}');
  assert.equal(gate.env.GITHUB_TOKEN, undefined, 'the gate must not claim the version-PR credential');
  assert.equal(gate.env.DEFAULT_BRANCH_HINT, '${{ github.event.repository.default_branch }}');
});

// ── AC11: the contract with thirteen repositories that pin `@main` ──────────────────────────────
//
// `workflow_call` inputs and secrets are the only thing a caller writes down about this workflow. A
// new REQUIRED input or secret breaks all thirteen on merge, with no adoption step and no rollback
// window, so the whole contract is pinned rather than sampled: anything added has to be optional and
// carry a default, and this assertion is where that is enforced.

/** The `on.workflow_call` inputs and secrets, each as its own map of declared keys. */
function parseCallContract(text) {
  const lines = decomment(text);
  const at = lines.findIndex((line) => /^ {2}workflow_call:\s*$/.test(line));
  if (at < 0) throw new Error('parse failure: release.yml no longer declares `on.workflow_call`');
  const body = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() === '') continue;
    if (/^ {0,2}\S/.test(line)) break;
    body.push(line);
  }
  const section = (name) => {
    const start = body.findIndex((line) => new RegExp(`^ {4}${name}:\\s*$`).test(line));
    if (start < 0) throw new Error(`parse failure: \`on.workflow_call.${name}\` is no longer declared`);
    /** @type {Record<string, Record<string, string>>} */
    const out = {};
    let current = null;
    for (const line of body.slice(start + 1)) {
      const entry = /^ {6}([\w-]+):\s*$/.exec(line);
      if (entry) {
        current = {};
        out[entry[1]] = current;
        continue;
      }
      const kv = /^ {8}([\w-]+):\s?(.*)$/.exec(line);
      if (kv && current) {
        current[kv[1]] = kv[2].trim();
        continue;
      }
      if (/^ {0,4}\S/.test(line)) break;
    }
    if (Object.keys(out).length === 0) throw new Error(`parse failure: \`${name}\` parsed to zero entries`);
    return out;
  };
  return { inputs: section('inputs'), secrets: section('secrets') };
}

test('AC11: no caller has to change anything, so every input and secret is the one it already had', () => {
  const { inputs, secrets } = parseCallContract(readWorkflow(WORKFLOW, readFileSync));

  // `promotion-window-minutes`, `publish-mode` and `node-version` are the inputs added since, and the
  // loop below is what admits them: optional, with a default, so no caller has to pass any.
  // `publish-mode`'s default is the arm every caller gets, and it is `direct`: a release is live when
  // its run ends. `node-version`'s is empty, which keeps every job on the Node line it ran on before.
  // The pre-publish gates' eight follow, each optional with a default: the mutation gate reads the
  // weekly result and skips a caller without the workflow, and the other three are off by default
  // (`test/release-gates.test.mjs` pins each one).
  assert.deepEqual(Object.keys(inputs), [
    'package-name',
    'dispatch-docs',
    'pack-docs-cmd',
    'expect-unpublished-deps',
    'promotion-window-minutes',
    'publish-mode',
    'node-version',
    'mutation-workflow',
    'mutation-max-age-days',
    'run-benchmarks',
    'bench-suites',
    'bench-target',
    'run-package-checks',
    'run-tarball-samples',
    'docs-dir',
  ]);
  assert.equal(inputs['promotion-window-minutes'].type, 'number');
  assert.equal(inputs['promotion-window-minutes'].default, '120');
  assert.equal(inputs['publish-mode'].type, 'string');
  assert.equal(inputs['publish-mode'].default, '"direct"');
  assert.equal(inputs['node-version'].type, 'string');
  assert.equal(inputs['node-version'].default, '""');
  // `NPM_TOKEN` IS GONE, AND REMOVING A DECLARED SECRET ASKS NOTHING OF A CALLER THAT PASSES
  // `secrets: inherit`, which names none. Every publish authenticates through npm trusted publishing.
  assert.deepEqual(Object.keys(secrets), ['DOCS_REPO_DISPATCH_TOKEN', 'RELEASE_PR_TOKEN']);

  // Exactly one required input and no required secret. The rule for anything new is in the loop
  // below rather than in this list.
  assert.equal(inputs['package-name'].required, 'true');
  assert.equal(secrets.DOCS_REPO_DISPATCH_TOKEN.required, 'false');
  assert.equal(secrets.RELEASE_PR_TOKEN.required, 'false');

  for (const [name, declared] of Object.entries(inputs)) {
    if (name === 'package-name') continue;
    assert.equal(declared.required, undefined, `input \`${name}\` must not be required: thirteen callers pin @main`);
    assert.ok(declared.default !== undefined, `input \`${name}\` must carry a default`);
  }
  for (const [name, declared] of Object.entries(secrets)) {
    assert.equal(declared.required, 'false', `secret \`${name}\` must be optional: thirteen callers pin @main`);
  }
});

// The caller-side precondition is the one thing about this change that cannot be enforced from this
// repository, so the least it can do is be written down where a maintainer adopting this file reads
// it. A file that requests a permission its callers have not granted, and does not say so, spends
// its first release explaining itself in a startup error instead.
test('release.yml documents the caller-side `actions: read` grant it now depends on', () => {
  const workflow = readWorkflow(WORKFLOW, readFileSync);
  assert.match(workflow, /THE CALLER-SIDE PRECONDITION/);
  assert.match(workflow, /#\s+permissions:.*\n#\s+actions: read/);
  assert.match(workflow, /only be downgraded \(not elevated\)|ELEVATION/);
});
