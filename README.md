<a href="https://cosyte.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://cosyte.com/tile/cosyte-lockup-tile-on-dark-1200x300.png">
    <img alt="The Cosyte logo on its own white ground: the icon beside the word Cosyte." src="https://cosyte.com/tile/cosyte-lockup-tile-on-light-1200x300.png">
  </picture>
</a>

# cosyte/.github

> The reusable GitHub Actions workflows our `@cosyte/*` libraries call, and the organization's shared community files.

[![CI](https://img.shields.io/github/actions/workflow/status/cosyte/.github/self-check.yml?branch=main&label=CI)](https://github.com/cosyte/.github/actions/workflows/self-check.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/cosyte/.github/blob/main/LICENSE)

Org-wide reusable GitHub Actions workflows for the `@cosyte/*` suite. Each repo's own workflow is a
thin caller, so the pipeline is defined once here. All actions are pinned to commit SHAs.

> This repository is **public**, and must stay that way: a public repository cannot call a reusable
> workflow from a private one.

---

## Contents

- [Why this exists](#why-this-exists)
- [Status](#status)
- [Run the checks](#run-the-checks)
- [Layout](#layout)
- [Documentation](#documentation)
- [Reusable workflows](#reusable-workflows)
- [Calling them](#calling-them)
- [The published reference, and what `@main` costs a caller](#the-published-reference-and-what-main-costs-a-caller)
- [Every system and runtime](#every-system-and-runtime)
- [The testing standard's jobs](#the-testing-standards-jobs)
- [The performance standard's jobs](#the-performance-standards-jobs)
- [The docs-content gate](#the-docs-content-gate)
- [The release environment gate](#the-release-environment-gate)
- [What a skipped required context does to a merge](#what-a-skipped-required-context-does-to-a-merge)
- [Who authors the "Version Packages" PR](#who-authors-the-version-packages-pr)
- [The two pre-publish layers](#the-two-pre-publish-layers)
- [The release gates](#the-release-gates)
- [Direct publishing, and staging on request](#direct-publishing-and-staging-on-request)
- [Why the tag comes before the publish](#why-the-tag-comes-before-the-publish)
- [The post-publish install gate](#the-post-publish-install-gate)
- [Release notes](#release-notes)
- [The org defaults coverage check](#the-org-defaults-coverage-check)
- [What the account inherits, and the two things it cannot](#what-the-account-inherits-and-the-two-things-it-cannot)
- [The pull request title check](#the-pull-request-title-check)
- [The em-dash gate](#the-em-dash-gate)
- [Security](#security)
- [Contributing](#contributing)
- [License](#license)

---

## Why this exists

Every `@cosyte/*` library runs the same CI and the same release path. Defined once here as reusable
workflows, they leave each library one thin caller per workflow, with every gate from the same
source. The `scripts/` those workflows
run live here too, proved by the tests in `test/`.

This is also our organization's `.github` repository, so GitHub serves its community health files
(`CONTRIBUTING.md`, `SECURITY.md`, `SUPPORT.md`, `CODE_OF_CONDUCT.md`, the issue and pull request
templates) in every repository without its own, and `profile/README.md` is the organization's public
profile.

## Status

This repository ships no package: there is no `package.json`, no lockfile, and no changeset. What a
caller adopts is a published reference, `workflows-YYYY-MM-DD-<first 12 of the commit>`, which a
push to `main` mints when a reusable workflow or anything under `scripts/` has moved. Its release
notes say what a caller adopting it has to act on, and [CHANGELOG.md](CHANGELOG.md) records what each
reference changed. A caller on `@main` instead gets every merge on its next run. See
[Calling them](#calling-them) and
[The published reference](#the-published-reference-and-what-main-costs-a-caller).

## Run the checks

There is nothing to build or install. Use Node.js 22 or later; the tests use only `node:test` and
`node:assert`. Run these from the repository root, in this order, before you push. CI runs the same
checks.

1. `actionlint` 1.7.12, with `shellcheck` on `PATH`.
2. `node --test "test/*.test.mjs"`
3. `node scripts/check-no-emdash.mjs`
4. `node test/package-lists.mjs`, which needs the network: it checks the package lists in
   `SECURITY.md`, `CONTRIBUTING.md`, and `profile/README.md` against the catalog in the latest
   `@cosyte/script-utils` on npm.

The em dash gate also reads the pull request title, body, and commit messages: pipe each through
`node scripts/check-no-emdash.mjs --stdin <label>` before you open one.

## Layout

- [`.github/workflows/`](.github/workflows): the reusable workflows a caller names (the table under
  [Reusable workflows](#reusable-workflows)), and the workflows that run on this repository itself,
  such as `self-check.yml`.
- [`.github/actions/`](.github/actions): the composite actions those workflows run, which a
  repository's own workflow can name too ([The actionlint install](#the-actionlint-install)).
- [`scripts/`](scripts): the Node.js scripts those workflows run.
- [`test/`](test): the `node:test` suites for the scripts and the workflows, with
  `test/workflow-reader.mjs`, the reader the `release.yml` tests share, and
  `test/package-lists.mjs`.
- [`profile/README.md`](profile/README.md): the organization's public profile.
- The community health files: [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md),
  [`SUPPORT.md`](SUPPORT.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and the templates in
  [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE) and
  [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md).
- [`GOVERNANCE.md`](GOVERNANCE.md): who decides in the `@cosyte/*` repositories, and how.
- [`CHANGELOG.md`](CHANGELOG.md): what each `workflows-*` reference changed for a caller.

## Documentation

The sections below are the reference for a caller: what each reusable workflow does, how to call
it, and what each gate refuses. The API reference and guides for every `@cosyte/*` library live at
[docs.cosyte.com](https://docs.cosyte.com).

## Reusable workflows

| Workflow | Purpose |
|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | typecheck · lint(`--max-warnings=0`) · format:check · [PHI scan] · [docs-content] · test · coverage (gating) · build · `attw` · dual ESM/CJS smoke · actionlint · **the two pre-publish layers** · [the test suite under Bun] · [under Deno] · [the coverage ratchet] · [mutation of a pull request's changed files], on every system the caller lists ([Every system and runtime](#every-system-and-runtime), [The testing standard's jobs](#the-testing-standards-jobs)). Everything before those reads the working tree, where the monorepo's own resolution is in scope; the pre-publish layers ask the consumer's question **before** anything is published, which is the only place it can be prevented |
| [`release.yml`](.github/workflows/release.yml) | **three jobs.** `version` (no environment): **the release environment gate** → derive the release notes → verify → the pre-publish gates → **tag the version commit, once the gates pass and before anything is published** → open or refresh the "Version Packages" PR, with **no publish command and no npm credential**. `release` (`environment: release`, `needs: version`, runs only on a version commit): **the publish-path floor gate** → npm publish **through npm trusted publishing (OIDC), with no npm token**, and with provenance, **directly by default**, or **staged** for a maintainer to promote when the caller sets `publish-mode: staged` and the package already exists → docs artifacts → GitHub release **with derived notes** → `repository_dispatch` to `cosyte/docs` → **post-publish install gate**. On the staged arm the release and the dispatch wait, in the same run, for a maintainer to promote the version (`promotion-window-minutes`, default 120). `finalize` (no environment, `contents: write` only): on a later run, the GitHub release and the dispatch for a version published without its release (a staged version **promoted after its own run stopped waiting**, or a direct publish whose release step never finished), at the tag on the commit that released it, with no npm credential. **Each package's trusted-publisher entry on npmjs.com names the package's own repository and `release.yml`, the caller, never `cosyte/.github`**, because npm validates the calling workflow ([How a release authenticates to npm](#how-a-release-authenticates-to-npm)). **The pre-publish gates** run in `version`, before anything can publish: the latest weekly mutation result (read, never re-run), and, once a caller turns them on, its benchmarks with the scaling gate, the package checks on the packed tarball, and its docs samples against the installed tarball; each GitHub release also carries a CycloneDX SBOM ([The release gates](#the-release-gates)). The environment gate runs first in the **un-gated** job, so it runs on every path, and refuses the run before any caller tree is checked out unless the caller's `release` environment really carries a required reviewer and a default-branch-only deployment policy. **One approval per release, on the half that cannot be undone**, rather than one per merge. The floor gate then reads which arm the caller asked for and resolves which tool will perform *this* caller's publish, refusing before anything is packed in the job that publishes if that tool cannot be identified or cannot make the OIDC exchange, and printing the tool and its version; on the staged arm it also refuses if that tool is below staging's floor or if the registry will not say whether the package exists. By default a release is **live when its run ends**, with nobody asked to promote it. With `publish-mode: staged`, a version of an existing package is **staged rather than published**, so a maintainer inspects the exact tarball and approves it with 2FA before any consumer can resolve it; an unapproved stage leaves the live registry unchanged. On failure, uploads the redacted npm debug log as a run artifact. The docs dispatch **warns rather than failing the run**, because it happens after the publish is permanent and the artifact itself is fine. The install gate is the one post-publish check that **can** fail the run, because a positive finding means the artifact is not fine |
| [`nightly-fuzz.yml`](.github/workflows/nightly-fuzz.yml) | run the fuzz target; malformed bytes must never crash/hang/OOM |
| [`nightly-properties.yml`](.github/workflows/nightly-properties.yml) | **one job**, `properties`: the caller's test suite with `COSYTE_PROPERTY_RUNS=10000`, and the replay seed of every property that fails kept in the job summary and the `property-run` artifact ([The testing standard's jobs](#the-testing-standards-jobs)) |
| [`weekly-mutation.yml`](.github/workflows/weekly-mutation.yml) | **two jobs.** `shard`: the full mutation run, **split across `shard-count` parallel jobs** (default 8), each restoring and saving its share's StrykerJS incremental results through the Actions cache, so a later run retests only what changed. `mutation`: the shards merged into one report per package, then each package's mutation score against its floor in `quality-floor.json`, in the job summary. A score below its floor, or a shard that failed, is red. It never commits; raising a floor is a pull request ([The sharded weekly run](#the-sharded-weekly-run)) |
| [`drift-check.yml`](.github/workflows/drift-check.yml) | fail when a repo diverges from `config/drift-manifest.json` |
| [`gate-no-emdash.yml`](.github/workflows/gate-no-emdash.yml) | **two jobs.** `tracked-files` runs the caller's em-dash scan over what is committed; `messages` collects the pull request title, the body and every commit message in `base..head` into one file and feeds it to the caller's scanner on stdin. It carries **no pattern, no allow-list and no verdict of its own**: it prepares the tree, runs the command the caller names, and the command's exit status is the job. `tracked-files` is the requirable half. `messages` **must never be a required context**, because Dependabot composes a body out of upstream release notes |
| [`gate-no-internal-refs.yml`](.github/workflows/gate-no-internal-refs.yml) | **one job**, `public-surface`, running the caller's public-surface scan over the tree. Same boundary: no pattern, no allow-list, no verdict, exit status decides. It deliberately does **not** scan the text a contributor writes around a change, because an internal identifier belongs in a description of the work |
| [`gate-no-emdash-install.yml`](.github/workflows/gate-no-emdash-install.yml) | `gate-no-emdash.yml` with one step added to each job: the caller's dependencies, installed from the caller's committed lockfile, before the scan runs. Same `tracked-files` and `messages` job ids, same two inputs, same defaults, so the check-run contexts and the ruleset entries naming them do not move |
| [`gate-no-internal-refs-install.yml`](.github/workflows/gate-no-internal-refs-install.yml) | `gate-no-internal-refs.yml` with the same one step added: install from the committed lockfile, then scan. Same `public-surface` job id, same input, same default |
| [`pr-title.yml`](.github/workflows/pr-title.yml) | **one job**, `conventional-commits`: the pull request title must follow Conventional Commits, `<type>(<scope>)!: <description>` with the scope required and `!` optional. Unlike the gates above, **the rule lives here**, because a title rule is the same in every repository; it takes no input, checks nothing out and runs no action. See [The pull request title check](#the-pull-request-title-check) |

## Calling them

**Name a published reference, not `@main`.** `@main` is a branch, and a branch delivers every later
change to your pipeline on **this** repository's clock rather than yours: the next merge here changes
your CI and your release, reviewed by nobody in your repository. A published reference names one
commit and never names another, so nothing reaches you until you edit your own `uses:` line.

Pick the newest from <https://github.com/cosyte/.github/releases> and paste it in place of the
placeholder below. Each release's notes say what a caller adopting it has to act on. See
"[The published reference](#the-published-reference-and-what-main-costs-a-caller)" for how they are
produced and what they do not promise.

```yaml
# <parser>/.github/workflows/ci.yml
name: CI
on:
  push: { branches: [main] }
  pull_request: { branches: [main] }
jobs:
  ci:
    # Copy a real one from the releases page; this placeholder resolves to nothing.
    uses: cosyte/.github/.github/workflows/ci.yml@workflows-YYYY-MM-DD-COMMIT
    with:
      run-phi-scan: true # parsers that handle PHI / raw bytes
      check-docs-content: true # repos that publish docs-content/; see below
```

```yaml
# <parser>/.github/workflows/release.yml
name: Release
on:
  push: { branches: [main] }
jobs:
  release:
    # Copy a real one from the releases page; this placeholder resolves to nothing.
    uses: cosyte/.github/.github/workflows/release.yml@workflows-YYYY-MM-DD-COMMIT
    with:
      package-name: "@cosyte/hl7"
      # publish-mode: staged # optional; the default, direct, is live when the run ends. See below
      # node-version: "24" # optional, 24 or later; empty keeps version on 22, release and finalize on 24
      # The pre-publish gates; see "The release gates". The mutation gate is on, and skips a caller
      # with no weekly-mutation.yml; the other three are off until set.
      # mutation-max-age-days: 8 # the oldest a green weekly mutation run may be
      # run-benchmarks: true # test:perf, then each bench suite with cosyte-bench
      # run-package-checks: true # the two pre-publish layers on the packed tarball
      # run-tarball-samples: true # the docs samples against the installed tarball
    # npm authenticates by trusted publishing (OIDC), so there is no npm token to pass. The package's
    # trusted-publisher entry on npmjs.com names THIS repository and `release.yml` (this file),
    # never cosyte/.github. See "How a release authenticates to npm".
    secrets: inherit # RELEASE_PR_TOKEN + DOCS_REPO_DISPATCH_TOKEN
    permissions: # actions: read is a PREREQUISITE, see below
      actions: read
      contents: write
      id-token: write # npm trusted publishing and provenance: npm needs it here AND in release.yml
      pull-requests: write
```

```yaml
# <repo>/.github/workflows/no-emdash.yml
name: Em-dash gate
on:
  push: { branches: [main] }
  pull_request:
    branches: [main]
    # `edited` is load-bearing wherever the repo squash-merges: the title and body ARE the commit
    # message that lands. A reusable workflow cannot declare its own triggers, so this is yours.
    types: [opened, synchronize, reopened, edited]
# No `concurrency:` block, because of `edited`: a push and an edit can arrive together (Dependabot
# does both), and a group cancels one of the two runs, even a queued one under
# `cancel-in-progress: false`. A cancelled run in the newer check suite counts as a failing
# required context and blocks the merge until someone re-runs it. Each run takes seconds.
jobs:
  no-emdash:
    permissions:
      contents: read
    # Copy a real one from the releases page; this placeholder resolves to nothing.
    uses: cosyte/.github/.github/workflows/gate-no-emdash.yml@workflows-YYYY-MM-DD-COMMIT
    # Both inputs default to the commands above, so a caller that names them this way passes none:
    # with:
    #   files-command: pnpm check:no-emdash
    #   messages-command: pnpm check:no-emdash --stdin
    # `node-version` defaults to "22". A package whose `engines.node` starts above that, with
    # `engine-strict`, passes its floor, since pnpm refuses to run on a lower line:
    #   node-version: "24"
```

That caller reports two check-run contexts, `no-emdash / tracked-files` and `no-emdash / messages`,
where a repository with its own single-job gate reported one. **Require `tracked-files` and do not
require `messages`**: a body composed out of somebody else's release notes must not block a merge.
Adopting this is a ruleset edit as well as a workflow edit, and an entry naming the old context is
not carried across by anything.

```yaml
# <repo>/.github/workflows/no-internal-refs.yml
name: Public-surface gate
on:
  push: { branches: [main] }
  # No `edited` type: nothing in this gate reads the text of a pull request, so retitling one
  # cannot change its result.
  pull_request: { branches: [main] }
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
jobs:
  no-internal-refs:
    permissions:
      contents: read
    # Copy a real one from the releases page; this placeholder resolves to nothing.
    uses: cosyte/.github/.github/workflows/gate-no-internal-refs.yml@workflows-YYYY-MM-DD-COMMIT
    # `command` defaults to `pnpm check:no-internal-refs`, so a caller that names it that way
    # passes no inputs at all. `node-version` defaults to "22"; a package that needs a later line
    # passes it (`node-version: "24"`), as the em-dash gate's caller does.
```

Its one context is `no-internal-refs / public-surface`.

```yaml
# <repo>/.github/workflows/pr-title.yml
name: PR title
on:
  pull_request:
    branches: [main]
    # `edited` is load-bearing: a title changed after the last push is the title that lands.
    types: [opened, synchronize, reopened, edited]
# No `concurrency:` block, for the reason given in the em-dash caller above.
jobs:
  pr-title:
    permissions:
      contents: read
    # Copy a real one from the releases page; this placeholder resolves to nothing.
    uses: cosyte/.github/.github/workflows/pr-title.yml@workflows-YYYY-MM-DD-COMMIT
```

Its one context is `pr-title / conventional-commits`, and it is safe to require. Trigger it on
`pull_request` only: on an event with no pull request it fails, by design, rather than passing over
nothing.

### When the caller's scan command resolves an installed package

Both gates above hand the caller's command a checked-out tree with pnpm and Node prepared and **no
`node_modules`**. That is right for a gate that is a dependency-free shell script, and fatal for a
scan command that resolves an installed package. Measured on hl7 pull request 137 (run 35646788336,
job 106489082374): five steps, no install, and the scan exited 1 naming
`Cannot find package '@cosyte/script-utils'`. Failing closed is the gate working correctly. The
missing install is the defect.

So each gate ships in two forms, and a caller picks one **in its `uses:` line alone**:

```yaml
# <repo>/.github/workflows/no-internal-refs.yml, where the scan resolves an installed package
name: Public-surface gate
on:
  push: { branches: [main] }
  pull_request: { branches: [main] }
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
jobs:
  no-internal-refs:
    permissions:
      contents: read
    # Copy a real one from the releases page; this placeholder resolves to nothing.
    uses: cosyte/.github/.github/workflows/gate-no-internal-refs-install.yml@workflows-YYYY-MM-DD-COMMIT
    # No `with:`, no `run:` and no `steps:`. The install is in the file, not in the call.
```

The em-dash gate's installing form is named the same way, and covers both of its jobs:

```yaml
    uses: cosyte/.github/.github/workflows/gate-no-emdash-install.yml@workflows-YYYY-MM-DD-COMMIT
```

Each installing form runs `pnpm install --frozen-lockfile` after the checkout and before the scan, in
every job it has. Everything else is the file it copies:

- **The check-run contexts do not change.** `no-internal-refs / public-surface`,
  `no-emdash / tracked-files` and `no-emdash / messages` are the same strings before and after, so
  moving between the two forms is a `uses:` line and **not** a ruleset edit.
- **The inputs and their defaults do not change**, and none is required, so a caller passes no
  `with:` key. A job that calls a reusable workflow may carry no `steps:` or `run:` of its own, and
  it needs none here.
- **A failed install reds the job without running the scan.** There is no `continue-on-error`, no
  `|| true` and no condition on any step in either file, so nothing runs after a step that failed. A
  tree with no lockfile, a lockfile that does not match the manifest and an unreachable registry are
  all the same answer: a red gate, and no scan reported as passed.

**Which caller takes which.** `hl7` is the one caller measured to need the installing form, on the
pull request above. Every other caller keeps the non-installing form and pays for no install it does
not need, until its own adoption item measures otherwise. Adopting one is a `uses:` line in the
caller's own repository, reviewed there and moved on that repository's clock; nothing here moves a
caller.

GitHub allows three kinds of ref here: "the `{ref}` can be a SHA, a release tag, or a branch name",
and "Using the commit SHA is the safest option for stability and security"
([reusing workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows)).
A published reference is the release-tag form. A SHA is safer still and is always available, at the
cost of a name nobody can read; either one is a reference that does not move, which is the property
that matters.

## The actionlint install

[`.github/actions/actionlint-install`](.github/actions/actionlint-install/action.yml) is the one
install of actionlint here. `ci.yml`'s `actionlint` job and `self-check.yml`'s `actionlint` job both
run it. It installs rhysd/actionlint's own release binary at one pinned version, checked against a
pinned SHA-256 before it is unpacked, restores the release tarball from the calling repository's
Actions cache and downloads it only when the cache holds no matching copy, retries a download five
times, and fails when shellcheck is missing, since actionlint skips its shell checks without it. It
takes no input, and leaves the binary at `${RUNNER_TEMP}/actionlint`, which its `path` output names.

A repository that runs actionlint in its own workflow, rather than through `ci.yml`, names the action
at the same published reference as its other `uses:` lines:

```yaml
    steps:
      - uses: actions/checkout@<full SHA> # vX.Y.Z
        with:
          persist-credentials: false
      - uses: cosyte/.github/.github/actions/actionlint-install@<full SHA> # workflows-YYYY-MM-DD-<sha12>
      - run: '"${RUNNER_TEMP}/actionlint" -color'
```

`ci.yml` cannot name the action with a local `./` path, because in a reusable workflow that path
names the caller's tree, and a `uses:` line cannot hold an expression. So its `actionlint` job checks
this repository out at `job.workflow_sha` into `.cosyte-ci-tooling`, as `prepublish` does, and runs
the action from there: a caller runs the action as of the reference it resolved.
`test/actionlint-pinned.test.mjs` holds both jobs to the action and runs the install step against a
fake download.

## The published reference, and what `@main` costs a caller

A caller that names `@main` takes every push to `main` here into a pipeline that nobody in its
repository reviewed, until it moves its own `uses:` line. This repository cannot move a caller:
GitHub's "Require actions to be pinned to a full-length commit SHA" policy says in the same breath
that "Reusable workflows can still be referenced by tag", so the one switch that would force it
exempts exactly what this repository publishes. What this repository can do is offer
something to move to, and that is what
[`.github/workflows/publish-reference.yml`](.github/workflows/publish-reference.yml) and
[`scripts/reference-publish.mjs`](scripts/reference-publish.mjs) do, proved by
[`test/reference-publish.test.mjs`](test/reference-publish.test.mjs).

**One reference per default-branch state, named after the commit it carries.** On a push to `main`,
the script compares this commit against the most recently published reference and publishes
`workflows-YYYY-MM-DD-<first 12 of the commit>` when anything a caller resolves has moved. That name
is a pure function of the commit, so there is no such thing as the same name at a different commit,
and there is deliberately **no `v1`-style major alias**: a moved reference is worse than a branch
because it looks immutable. The release body is the note, and it says what a caller adopting this
reference has to act on.

**What "a change a caller must act on" means, exactly.** For any of the reusables: a
`workflow_call` input added without a default or made required, an input removed, a default changed,
any change to the set of `secrets`, any change to the permissions the caller must grant (at the
workflow level or on any job), or any job added, removed or renamed, because a job id is the
check-run context a caller's ruleset may require. Everything else is reported in a second list and
demanded of nobody: an input added **with** a default breaks no caller, which is how
`check-docs-content` reached every caller without touching one of them.

**What moves the reference is wider than what the note demands.** The state a caller resolves is the
reusable workflow files (`REUSABLE_WORKFLOWS` in `scripts/reference-publish.mjs`) **plus everything
under `scripts/`**, because `ci.yml` fetches `docs-content-check.mjs` and `prepublish-check.mjs` at
`job.workflow_sha` and `release.yml` runs five more: a caller pinned to a reference runs those
scripts as of that commit. **Everything under `.github/actions/`** is state too: `ci.yml` checks the
composite actions out at the same commit, and a workflow in another repository names one at a
reference ([The actionlint install](#the-actionlint-install)). So a script fix mints a reference
(otherwise no caller could ever adopt it) whose note truthfully says there is nothing to act on. A README edit or a test change mints
nothing.

### It refuses rather than publishing something it cannot stand behind

There is no `continue-on-error` and no `|| true` on any step, the same rule the em-dash gate states,
and every refusal below is a red run on this repository that publishes nothing:

- **A name that already exists.** Never deleted, never force-updated, never pointed at another
  commit. Someone decides by hand what that existing reference is.
- **An interface it cannot read.** Node ships no YAML parser and this repository has no
  `package.json` to add one to, so `reference-publish.mjs` carries a narrow reader that recognizes
  the shapes the reusable workflow files use and refuses, naming the workflow and the line, on
  anything else. That asymmetry is the design: a reader that refuses on an unfamiliar shape cannot
  silently miss a caller-affecting change, and a permissive one can. That includes anything indented
  under a value
  that already ended on its own line: a plain scalar wrapped onto a second line is legal YAML that a
  line-oriented reader would truncate to its first line, which would turn a changed input `default:`
  or a changed job `name:` into a note reporting that nothing changed. **If you add a shape it does
  not know, widen the reader and pin the new shape as a test; do not loosen it.**
- **An earlier reference it cannot read**, because the comparison the note owes a caller cannot be
  made against it.
- **A note it cannot compose.** Neither the note nor the reference is published: a reference without
  its note is one nobody can adopt safely. The tag and its note are created by **one**
  `gh release create` call for that reason, rather than a tag first and a note second.
- **A shallow checkout, or a release on GitHub whose tag is not in the checkout.** Reading "no tags"
  as "nothing has ever been published" would mint a second name for a state that already has one.
- **A publish whose outcome it cannot read back**, including a tag that turns out to name a different
  commit. Nothing is reported as published, and nothing is deleted to make room for a retry.
- **A denied permission**, named as `contents: write` rather than reported as a generic failure.

### The platform's half, which is a human's click

Enabling **Settings, "Releases", `Enable release immutability`** on this repository makes GitHub
enforce what the script already refuses to do: "Once an immutable release is published, its
associated Git tag is locked to a specific commit, cannot be changed, and cannot be deleted while the
release exists"
([immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)).
Note that "immutability will only apply to future releases"
([preventing changes to your releases](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/establish-provenance-and-integrity/preventing-changes-to-your-releases)),
so it is worth turning on before the reference stream is long rather than after.

**Nothing here depends on that setting.** That a reusable-workflow reference AT such a tag is
therefore immutable is a composition of two documented facts rather than a documented guarantee, and
it is written down as one. The safety property is enforced in this repository's own code, by the
refusals above, and holds whether or not the setting is on. A green run does not mean it is on: the
only way to know is to look at the setting.

### What this does not do

It does not move a single caller. Each caller's `uses:` line lives in that caller's repository, and
this repository has no way to edit it and no policy that can force it. Until each one moves, the
`@main` fan-out is exactly what it was, and this is an offer rather than an enforcement.

## Every system and runtime

`ci.yml`'s `verify` checks cover every entry of the `os` input, and two opt-in jobs run the caller's
test script under Bun and under Deno. A caller that passes nothing gets `verify` on `ubuntu-latest`,
and `bun` and `deno` skipped.

```yaml
jobs:
  ci:
    uses: cosyte/.github/.github/workflows/ci.yml@workflows-YYYY-MM-DD-COMMIT
    with:
      os: '["ubuntu-latest", "windows-latest", "macos-latest"]'
      run-bun: true # adds the `ci / bun` check
      run-deno: true # adds the `ci / deno` check
```

| Input | Default | What it does |
|---|---|---|
| `os` | `'["ubuntu-latest"]'` | the systems `verify` covers, one leg per system and Node line |
| `run-bun` | `false` | the `bun` job: install with pnpm from the lockfile, then `bun --bun run test` |
| `bun-version` | `"1.4.4"` | the Bun the `bun` job installs |
| `run-deno` | `false` | the `deno` job: install with pnpm from the lockfile, take `node` off PATH, then `deno task test` |
| `deno-version` | `"2.9.8"` | the Deno the `deno` job installs |
| `working-directory` | `"."` | where `checks`, `coverage`, `bun`, `deno`, `coverage-ratchet`, `mutation`, `scaling-gate` and `bench-compare` find `package.json`; `prepublish` and `actionlint` ignore it |

Both runtime jobs run on `ubuntu-latest` only, so each is one stable check context. A skipped job
satisfies a required context, so require `ci / bun` or `ci / deno` only while its input is on
([What a skipped required context does to a merge](#what-a-skipped-required-context-does-to-a-merge)).

### What `verify` waits for

Two jobs do the work, side by side, on every system and Node line: `checks` (typecheck, lint, format,
the PHI scan, the docs-content gate, `test`, build, `attw` and the ESM and CJS smoke) and `coverage`
(`test:coverage`). `verify` then reports both, on one check per leg, so its names
(`<caller job> / verify (<node>, <os>)`) are the ones a ruleset already requires, and a caller adds
nothing for `checks` or `coverage`.

- **`verify` is green only when both jobs succeeded on every leg.** It runs whatever they did
  (`always()`), and a leg that failed, was canceled, ran out of time or was skipped turns it red.
- **One red leg turns every `verify` check red**, because GitHub gives a job that `needs:` a matrix one
  result for the whole of it. The red `checks` or `coverage` job names the leg. "Re-run failed jobs"
  runs that leg and `verify` again, not the green legs.
- **Each leg is three jobs instead of one.** `verify` itself takes a few seconds, always on
  `ubuntu-latest`.

### How each runtime is made to run the suite

Both jobs run the caller's own `test` script, so a library opts in without writing a second one.
What decides the runtime is how the script's `node` is started, and we measured it with a test that
throws `process.versions` from inside a vitest worker:

- `bun run test` starts a `#!/usr/bin/env node` bin (vitest, tsx, a `cosyte-process` verb) with
  Node. `bun --bun run test` starts it with Bun, so the job uses `--bun`.
- `deno task test` starts a package bin with Deno, but a script's literal `node` with the real Node
  whenever one is on PATH, and with Deno only when none is. So the `deno` step replaces each PATH
  entry that holds a `node` with a directory of links to everything else in it, and refuses to run
  the suite while any `node` is still reachable. On `ubuntu-latest` that is two entries: the Node
  `setup-node` installed and `/usr/local/bin`.

Installing stays with pnpm and the committed lockfile in both jobs, so the suite runs against the
exact dependency tree `checks` tested.

### The proof: `self-check.yml` runs `ci.yml` itself on every system

This repository is not a package, so its `systems` job runs `ci.yml` against
[`test/fixtures/ci-caller/`](test/fixtures/ci-caller), with `os` set to all three systems, every
default Node line, and both runtime jobs on. Every script of the fixture fails on the hazard it
stands for, and `test/ci-caller-fixture.test.mjs` shows each one failing:

| Script | Fails when |
|---|---|
| `format:check` | any file holds a carriage return, which is what a CRLF checkout on Windows produces |
| `lint` | the dash checker callers run (`cosyte-no-emdash`) does not pass the fixture's text, or does not find a planted em dash |
| `phi-scan` | the PHI scanner callers run (`cosyte-phi-scan`) does not pass the fixture, or does not find a planted, synthetic SSN shape |
| `test` | the system is not the one `RUNNER_OS` names, or the source module does not load; it prints the runtime |
| `build`, `attw` | `dist/` is not written, or an export target has no file, before the shared ESM and CJS smoke step loads it |

So a green `systems` run shows, on each system: every shared step of `checks` and `coverage` (checkout, pnpm,
`setup-node` and its cache, the docs-content delivery and checker, the install, each script started
through the system's default shell, the ESM and CJS smoke step), and the real dash and PHI checkers
from `@cosyte/script-utils` passing clean input and finding planted input.

What it found, on 2026-11-10:

- **macOS cannot run the dash checker.** `cosyte-no-emdash` needs GNU grep's `-P`, and the macOS
  runner's BSD grep has none: the checker refuses every input with "the scanner cannot match a known
  em dash", which is it failing closed, as it must. The fixture's `lint` requires that refusal on
  macOS and turns red the day the checker passes there, so the expectation cannot outlive the fix.
  Callers run the dash checker in the `gate-no-emdash` workflows, which run on `ubuntu-latest`, so
  no caller's `checks` job is affected unless its own `lint` runs the checker.
- **Windows checks out CRLF unless told otherwise, so `checks` and `coverage` tell it.** With the fixture's eol
  left unspecified (its own `.gitattributes` says `* text=auto !eol`), `actions/checkout` on
  `windows-latest` (image windows-2025-vs2026, git 2.56.0.windows.4) wrote all eleven of its files
  with CRLF line endings, and `format:check` failed on each one on Node 22, 24 and 26, while the
  `ubuntu-latest` and `macos-latest` legs of the same run checked them out LF. So the
  first step of both jobs, before the checkout, sets `core.autocrlf false` and `core.eol lf` on every system:
  with it, the same legs check the same files out LF and pass. A file whose eol a repository's
  `.gitattributes` sets keeps that setting, since an eol attribute overrides both. That is also
  why the first runs here saw LF: this repository's root `.gitattributes` says
  `* text=auto eol=lf`, which fixed the fixture to LF on every checkout and hid the runner's own
  behavior, and why the fixture now unsets it. A caller whose `.gitattributes` already says
  `eol=lf` was never affected; one without it gets LF from the step.
- **The docs-content checker checked nothing on Windows.** Its entry guard compared paths, and on a
  Windows runner the path it read from its own URL was `/D:/a/_temp/docs-content-check.mjs`, which
  matched nothing, so `main` never ran and the step exited 0. The Windows legs gave it away by
  printing no "Checked N file(s)" line. The guard now compares file URLs
  (`test/docs-content-entry.test.mjs` asks it the Windows question with Node's win32 rules), and the
  Windows legs print the summary. No caller was affected: none runs `verify` on Windows yet.
- **The PHI scanner and the dash checker run on Windows**, where the dash checker starts `bash` and
  finds Git's.

What it cannot show: that a caller's own tools work on another system. The fixture's scripts are
small stand-ins for vitest, eslint, prettier, tsup, attw and a repository's own PHI scanner. A
caller learns that the first time its own `os` list runs on its own tree. Likewise the runtime jobs
prove that the suite is started under Bun or Deno, not that a caller's suite passes there: on
2026-11-10, `hl7`'s suite (4,114 tests) passed under Deno 2.9.8 and failed one test under Bun 1.4.4:
a test whose premise is that a file copied outside the package cannot resolve an installed
dependency, which under Bun it can.

## The testing standard's jobs

The testing standard (cosyte/config,
[decision 0004](https://github.com/cosyte/config/blob/main/documentation/decisions/0004-the-testing-standard.md))
holds each package's coverage and mutation score to a floor file, `quality-floor.json`, that only
rises, and holds a pull request's own code to 100. Four jobs here run it. Each is off until a caller
opts in, so a caller that changes nothing sees two new skipped checks, `ci / coverage-ratchet` and
`ci / mutation`, and nothing else.

| Where | Job | When | What it runs |
|---|---|---|---|
| `ci.yml`, `run-coverage-ratchet: true` | `coverage-ratchet` | every event | `pnpm test:coverage`, then `cosyte-ratchet check --skip mutation`, with `--base origin/<base branch>` on a pull request |
| `ci.yml`, `run-mutation: true` | `mutation` | a pull request | `cosyte-mutate changed --base origin/<base branch>`, then `cosyte-ratchet check --skip coverage --base origin/<base branch>` |
| `nightly-properties.yml` | `properties` | the caller's schedule | the caller's `test-cmd` (default `pnpm test`) with `COSYTE_PROPERTY_RUNS` set to `property-runs` (default `10000`) |
| `weekly-mutation.yml` | `shard` (one per shard), then `mutation` | the caller's schedule | on each shard, the caller's `mutate-cmd` (default `pnpm exec cosyte-mutate full`) over its share of the files; then the shards merged, and `cosyte-ratchet check --skip coverage` |

The tools are released from cosyte/config: `cosyte-ratchet` in `@cosyte/script-utils` and
`cosyte-mutate` in `@cosyte/vitest-config`. A library adopts the standard in its own
repository (decision 0004, "How a repository adopts it"): it adds both packages and StrykerJS to its
devDependencies, adds a `stryker.config.mjs`, runs a full mutation run, writes `quality-floor.json`
with `cosyte-ratchet raise`, and then opts in here:

```yaml
# <parser>/.github/workflows/ci.yml
jobs:
  ci:
    uses: cosyte/.github/.github/workflows/ci.yml@workflows-YYYY-MM-DD-COMMIT
    with:
      run-coverage-ratchet: true # adds the `ci / coverage-ratchet` check
      run-mutation: true # adds the `ci / mutation` check, on pull requests
```

```yaml
# <parser>/.github/workflows/nightly-properties.yml
on:
  schedule: [{ cron: "17 6 * * *" }]
  workflow_dispatch: {}
jobs:
  properties:
    uses: cosyte/.github/.github/workflows/nightly-properties.yml@workflows-YYYY-MM-DD-COMMIT
```

```yaml
# <parser>/.github/workflows/weekly-mutation.yml
on:
  # Twice a week, so each shard's cache entry is read before GitHub evicts it (7 days unread).
  schedule: [{ cron: "43 4 * * 0" }, { cron: "43 4 * * 3" }]
  workflow_dispatch: {}
jobs:
  mutation:
    uses: cosyte/.github/.github/workflows/weekly-mutation.yml@workflows-YYYY-MM-DD-COMMIT
    # with:
    #   shard-count: 8 # the default; 1 to 16 parallel jobs
```

**`ci / mutation` is meant to become a required check.** Once a library has turned `run-mutation`
on and its changed-files runs pass, its ruleset should require `ci / mutation`, so no pull request
merges with a surviving mutant in the code it changed. It is skipped on every event but a pull
request, which is the one event a ruleset gates. Which contexts a library requires is set in its own
ruleset, not here.

How they run:

- **Beside `verify`, never after it.** Neither `ci.yml` job has a `needs:`, so a pull request waits
  for the slowest of the three, not their sum. Both run on `ubuntu-latest` at the first entry of
  `node-versions`, so a floor is judged on one system and one Node line.
- **With the whole history.** Both check out with `fetch-depth: 0`, because both diff against the
  merge base of the base branch and HEAD, and a shallow clone has none.
- **On the run's page.** Each judging step writes the ratchet's report to the job summary, including
  the list of inline exceptions in the changed code that the pull request has to carry. The `ci.yml`
  `mutation` job keeps `reports/mutation/` as the `mutation-changed` artifact, and the weekly run as
  `mutation-report`.
- **The nightly seeds.** The property runners print `Replay exactly: COSYTE_PROPERTY_SEED=<seed>
  COSYTE_PROPERTY_PATH=<path>` on a failure. The nightly job strips colour codes from the log, keeps
  each printed pair once with the test and the property that printed it, writes them to the summary
  and to `seeds.txt`, and keeps the log and `seeds.txt` as the `property-run` artifact for 30 days. A
  depth that is not a whole number of cases is refused before the suite starts.
- **Sharded and incremental.** See [The sharded weekly run](#the-sharded-weekly-run).
- **Never a commit.** The weekly run has `contents: read` and keeps no credential. A score below its
  floor turns it red; a score above it changes nothing. Raising a floor is a pull request a person or
  an agent opens after `cosyte-ratchet raise --skip coverage`.
- **A skipped job satisfies a required context.** Require `ci / coverage-ratchet` or `ci / mutation`
  only while its input is on. `ci / mutation` is skipped on every event but a pull request, which is
  the one event a ruleset gates.

What we proved here, and what we could not. `test/testing-standard-jobs.test.mjs` runs every shell
script these jobs add against a stub `pnpm`: the arguments each hands the tools, the base ref, the
summary, the seed recording, and that every failure reaches the job's exit status.
`self-check.yml`'s `systems` job turns both `ci.yml` jobs on, its `nightly-properties` and
`weekly-mutation` jobs run the two reusables (the weekly one on two shards), its
`weekly-mutation-incremental` job runs the weekly one again after the first, and its
`weekly-mutation-one-shard` job runs it on one shard with a tool that does not shard, all against
`test/fixtures/ci-caller/`. `quality-artifacts` checks what the scheduled runs kept: the merged
report, a note from each shard, that each shard of the first weekly run started from results an
earlier run of the workflow saved, that each shard of the second started from the first's, and that
the one-shard run read the tool's `mutation.json` as its report. Because the real tools are not on npm,
the fixture links `test/fixtures/quality-stubs/`: stand-ins for `cosyte-mutate` and
`cosyte-ratchet` that accept only the command lines the real tools accept, refuse `raise`, check that
the base ref has a merge base and that each report the real tool would read is on disk, and judge
nothing. So a green run proves the wiring (the history, the order of the steps, the directory, the
summary, the artifacts), not the tools. Three things a caller learns only by adopting: whether the
real tools pass its tree on a hosted runner, whether a changed-files mutation run fits the 15 minute
budget for a pull request (a large changed file is mutated whole), and whether a full mutation score
is steady enough week to week for an exact comparison (decision 0004 measured it moving 0.36
points between two runs of unchanged code, and leaves a tolerance to the owner).

### The sharded weekly run

A full mutation run of a large library takes hours: hl7's first full run counted 11,422 mutants,
estimated at 45 minutes to 3.5 hours on 16 cores, so roughly 3 to 14 hours on one 4-core hosted
runner, past what one job may take. So `weekly-mutation.yml` splits it.

- **Shards.** The `shard` job is a matrix of 1 to `shard-count` (default 8, at most 16). Each shard
  runs the caller's `mutate-cmd` with `COSYTE_MUTATE_SHARD=<k>/<n>` and
  `COSYTE_MUTATE_INCREMENTAL_FILE=reports/mutation/incremental.json` set; `cosyte-mutate full`
  mutates only its share of the files the StrykerJS config names and writes
  `reports/mutation/shard-<k>-of-<n>.json` in each package it ran in. Variables, not arguments, so
  they reach every `cosyte-mutate` a caller's command starts, in a repository with several packages
  too. Each shard's job is bounded at 340 minutes, inside GitHub's 6 hour limit, and every shard runs
  to its end when another fails (`fail-fast: false`).
- **The tool is checked first.** With more than one shard, each shard runs `mutate-cmd` as written
  right after the install, once, with `COSYTE_MUTATE_SHARD` naming a shard no file can be in (`n` is
  2^33, past every 32-bit hash the tool shards by). A tool that reads the variable writes an empty
  shard report and stops within seconds; the check then deletes it. The check fails, saying that
  sharding needs `@cosyte/vitest-config` 0.1.5 or later, when the command wrote a `mutation.json`
  (it ran everything), when it is still running after 180 seconds (it is stopped), when it exits
  non-zero, or when it wrote no shard report. So a tool whose help names the variable but which
  ignores it is caught here, not after hours of mutating, and a compound `mutate-cmd` (`a && b`) is
  run whole, every part with the variable set, never with a full mutation in any part. Without the
  check, a tool that does not shard would run the whole suite on every shard, hours each, before
  failing.
- **One shard needs no sharding tool.** With `shard-count: 1` nothing is checked, and when the tool
  writes `mutation.json` instead of `shard-1-of-1.json`, that report, written by this run, is the
  report of shard 1 of 1. So a small library adopts the weekly run with any `cosyte-mutate`, as a full
  run each time, since a tool that does not shard keeps no incremental results.
- **The cache.** Before its run each shard restores the newest cache entry for its own shard of the
  same count (key prefix `cosyte-mutation-v1-<working-directory>-<count>-<shard>-`), and after it
  saves its incremental files under a key unique to the run, even when its command failed. A shard
  cancelled at its 340 minute limit saves nothing: GitHub cancels the job, and the save step does not
  run in a cancelled job, so the next run starts from the newest entry an earlier run saved. A scheduled
  run is on the default branch, so its entries are the default branch's latest results, and a run on
  another branch reads its own branch's entries first and the default branch's after. StrykerJS then
  retests only the mutants whose code or tests changed. Each shard says in its summary whether it
  started from earlier results. Changing `shard-count` starts every shard from nothing once.
- **The merge.** The `mutation` job runs after every shard, even a failed one, and fails at once if
  any shard did not succeed; a skipped job would satisfy a required context. It then joins each
  package's shard reports into its `reports/mutation/mutation.json` with
  `scripts/mutation-shards.mjs` (checked out at the workflow's own commit), refusing a package that
  is missing a shard or a file that two shards reported, and runs `cosyte-ratchet check --skip
  coverage` exactly as the unsharded run did: red below a floor, never a commit. The merged report,
  the ratchet's report and the shard notes are the `mutation-report` artifact.

**What the real tool needs.** `cosyte-mutate` reads both variables from `@cosyte/vitest-config`
0.1.5, and 0.1.6 is the first version of it on npm since 0.1.4. In 0.1.4 it does not read them: it
runs everything and writes `mutation.json`, so with more than one shard each shard fails its check
within 180 seconds, and with `shard-count: 1` the run works as a full run. The workflow side is
proved against the stand-in in
`test/fixtures/quality-stubs/`, which plays both releases. A library runs more than one shard on
0.1.6 or later.

## The performance standard's jobs

The performance standard (cosyte/config,
[decision 0005](https://github.com/cosyte/config/blob/main/documentation/decisions/0005-the-performance-standard.md))
has two instruments, and `ci.yml` runs each in its own job. Both are off until a caller opts in, so
a caller that changes nothing sees two new skipped checks, `ci / scaling-gate` and
`ci / bench-compare`, and nothing else.

| Input | Default | Job | When | What it runs |
|---|---|---|---|---|
| `run-scaling-gate` | `false` | `scaling-gate` | every event | `pnpm test:perf`: the caller's non-instrumented run of the scaling gate from `@cosyte/test-utils/perf` and its self-check. Red when it fails |
| `run-bench-compare` | `false` | `bench-compare` | a pull request | builds the head and, in a worktree, the base, then `cosyte-bench compare` from `@cosyte/bench` for each suite. **Never red** |
| `bench-suites` | `""` | `bench-compare` | | the suites to compare, separated by spaces or new lines, relative to `working-directory`; empty runs every `bench/*.bench.mjs` and `bench/*.bench.ts` |
| `bench-target` | `"dist/index.mjs"` | `bench-compare` | | the built entry timed on each side, relative to `working-directory` |

A library adopts the standard in its own repository (decision 0005, "How a repository adopts it"):
it adds `@cosyte/test-utils` and a `test:perf` script with its own non-instrumented Vitest config,
adds `@cosyte/bench` and a suite under `bench/`, and opts in here:

```yaml
# <parser>/.github/workflows/ci.yml
jobs:
  ci:
    uses: cosyte/.github/.github/workflows/ci.yml@workflows-YYYY-MM-DD-COMMIT
    with:
      run-scaling-gate: true # adds the `ci / scaling-gate` check
      run-bench-compare: true # adds the `ci / bench-compare` check, on pull requests, never red
```

How they run:

- **Beside `verify`, never after it.** Neither job has a `needs:`. Both run on `ubuntu-latest` at
  the first entry of `node-versions`: one stable check context each, on the runner class the
  standard's calibration was taken on.
- **The scaling gate is the required one.** `scaling-gate` ends with `pnpm test:perf`'s exit
  status, so a caller may require `ci / scaling-gate` while its input is on. It has a 15 minute
  bound.
- **The comparison is advisory, and the step makes sure of it.** `bench-compare` runs as one step
  that ends 0 whatever happens. `cosyte-bench compare` runs 12 rounds; in each, every case runs once
  on the base build and once on the head build, each in a fresh process, back to back, so the
  runner's noise lands on both sides. A `regression` verdict (exit 1) becomes a warning on the run's
  page, a case it could not measure (exit 2) a notice, and a base that does not install or build, a
  named suite that is not a file, or a run with no suite ends the step with a note in the summary.
  The comparisons share a 600 second budget: a suite that starts after it is spent is reported and
  skipped, and one still running when it ends is stopped and reported. The job's own bound, 20
  minutes, is for an install or a build that hangs.
- **On the run's page and in an artifact.** Each suite's Markdown goes in the job summary. Its
  results document, in the `results-v1` shape `@cosyte/bench` writes and checked with
  `cosyte-bench check`, goes in the `bench-comparison` artifact with the Markdown, for 30 days, so a
  later results repository can keep it. The documents are named after the suite path, with `/` as
  `-`: `bench/parse.bench.mjs` is `bench-parse.json`.
- **The suite is the head's.** `cosyte-bench compare` hands one suite file both builds, so the
  suites are read from the pull request's tree. A suite that measures something the base does not
  have yet cannot time the base, and the comparison says it could not measure that case.
- **Never require `ci / bench-compare`.** It is green whatever it measured, and decision 0005 makes
  it a required check on a runner class only once an A/A calibration of the caller's own suite there
  shows false alarms, and comparisons with a skipped case, each under 1% with 95% confidence. When
  that is met, failing on a regression is a change to this job that every caller would act on.
- **A skipped job satisfies a required context.** Require `ci / scaling-gate` only while its input
  is on. `ci / bench-compare` is skipped on every event but a pull request.

What we proved here, and what we could not. `test/performance-jobs.test.mjs` runs the comparison's
script against a real git repository and a stub `pnpm`: the base it checks out, the builds it makes,
the arguments it hands `cosyte-bench`, the summary, the kept files, and that a regression, a skip, a
crash, an unbuilt base, a missing suite and a spent budget each end the step 0. `self-check.yml`'s
`systems` job turns both jobs on against `test/fixtures/ci-caller/` with the real tools from npm:
the fixture's `test:perf` runs the scaling gate and its self-check on a synthetic line splitter, and
`bench/greeting.bench.mjs` is timed on the pull request's base and head. `performance-artifacts`
then requires the kept document to be a `results-v1` comparison with at least one case. What a
caller learns only by adopting: whether its own fixtures clear the scaling gate's
`MIN_PHASE_MS` on a hosted runner, how long its own suite's comparison takes (decision 0005 measured
about two minutes for six cases), and its own suite's false alarm rate, which is the calibration.

### Budgets and the floor: no job runs `cosyte-bench gate` yet

`@cosyte/bench` also judges a reading against a package's budgets (`bench/budgets.json`) and its
floor (`bench/floor.json`) with `cosyte-bench gate`. **No job in `ci.yml`, or in any other workflow
here, runs it**, and none will until a package has written its first budgets. Until then the
scaling gate is the only performance check here that can fail a caller's build, and nothing fails
one for being slower or larger than a budget, because no budget exists to fail it against.

It is not wired ahead of a caller for three reasons, each of which a first caller's files settle:

- **The reading must be taken in the job that judges it.** `gate` trusts a reading's own record that
  it ran on a GitHub-hosted runner only when the same job took it, so the job runs `cosyte-bench run`
  on the caller's build first, and how long that takes depends on the caller's suite.
- **`gate` judges one reading at a time**, and a budget rule that matches no case in that reading
  cannot be judged (exit 2). How a package with several suites lays out its budgets is the
  package's choice to make, and the job follows it.
- **A floor is compared with the base branch's floor** (`--base-floor`, or `--no-base-floor` for a
  package's first one), so the job reads the base's `bench/floor.json` as well as the head's.

When a package writes its first budgets from measured numbers, the job that runs `gate` is added
here behind an input that is off by default, like `run-scaling-gate`, so a caller without budgets
sees one more skipped check and nothing else. A package may write its first budgets and tighten
them without waiting on anyone; loosening one is the owner's call.

## The docs-content gate

**`check-docs-content` is OFF by default, and no caller changes behavior until it opts in by
name.** Every caller tracks `@main` and picks up an edit to this workflow on its next run, so a
default of `false` is the whole of what keeps a new gate from redding every caller on the day it
merges.

**The hole it closes.** A repo that publishes `docs-content/` can merge and release content that
breaks `docs.cosyte.com`, because nothing between the author and the published site resolves the
links in that content. `x12` did exactly that: its own pull request checks were green, because no
check had an opinion about `docs-content/` at all, and the `cosyte/docs` build was red for **eight
consecutive days** on a broken link `x12`'s docs-content introduced. With the input on, that link
reds the pull request that introduces it instead.

```yaml
jobs:
  ci:
    uses: cosyte/.github/.github/workflows/ci.yml@workflows-YYYY-MM-DD-COMMIT
    with:
      run-phi-scan: true
      check-docs-content: true # requires docs-content/sidebars.json
```

**Opting in REQUIRES `docs-content/sidebars.json`, by that exact name.** It is the only source of
document ids this gate has, so a tree without it fails (`B3`) rather than passing over a check it
could not run. That is a requirement of THIS GATE and not Docusaurus's default: `sidebars.js` and
`sidebars.ts` are JavaScript, and reading them means executing caller code, which this does not do.
**A repo shipping only `sidebars.ts` must not set the input.** `intro.md` is NOT required and its
absence is no finding at all: `release.yml` asserts nothing about docs-content filenames, and a repo
using Docusaurus's `index.md` convention builds fine.

**Where it runs, and why there.** Two steps inside the `checks` job, which has no job-level `if:` and
no `needs:`, and whose result every `verify` check reports ([What `verify` waits
for](#what-verify-waits-for)). Both halves of that matter and both are measured rather than assumed:
a job nothing waits for would emit a new status check context, and this repository cannot edit any
caller's branch protection to require it, so a failure there would leave a caller's required set
green; and a job skipped by a conditional **satisfies** its required context (see
"What a skipped required context does to a merge" below), so hanging the gate off the input-guarded
`prepublish` or `actionlint` would report success having never run. The checker is fetched into
`$RUNNER_TEMP`, **outside `$GITHUB_WORKSPACE`**, at `job.workflow_sha`: `actions/checkout`
refuses a path outside the workspace, and a second tree inside it would be visible to `pnpm lint`,
`pnpm format:check` and `pnpm phi-scan`, whose scanner walks from the repository root. The gate
creates, modifies and deletes nothing anywhere under the caller's workspace.

### How the checker reaches a caller's runner, and what an unresolvable ref does

**It is fetched, not checked out, and the ref is `job.workflow_sha`.** One unauthenticated
`curl` of
`https://raw.githubusercontent.com/cosyte/.github/<ref>/scripts/docs-content-check.mjs` into
`$RUNNER_TEMP`, before `pnpm install`, needing no secret and no permission beyond the
`contents: read` this workflow already declares and this repository being public. `job.workflow_sha`
is **the commit SHA of the workflow file that defines the current job**, which inside a reusable
workflow is this file rather than the caller's, so the checker that runs is the one belonging to the
version of `ci.yml` the caller resolved. The `prepublish` job's tooling checkout of
`cosyte/.github` reads the same property, so both places a caller reaches this repository's code
resolve one way.

**This did not work for the first caller that opted in, and the failure was silent about why.**
The step shipped reading `github.job_workflow_sha`, which is not a property of the `github` context:
that context carries `workflow_sha` and `workflow_ref`, which describe the CALLER's workflow file,
and the identity of the file defining a called job lives on the `job` context. An unknown property
is not an expression error, it is the empty string, so the URL collapsed to
`.../cosyte/.github//scripts/docs-content-check.mjs` and the job died on
`curl: (22) The requested URL returned error: 404` **before the checker started**, on both matrix
legs and again on a re-run. Nothing about `docs-content/` was decided: not a pass, not a finding.
The same empty value in the `prepublish` checkout was invisible, because an empty `ref:` is not an
error for `actions/checkout`, it resolves the default branch.

**So the step now says which ref it used, every time, and refuses to be quiet about a bad
delivery.** The ref and the URL are printed before the fetch. If the expression is empty the step
prints `job.workflow_sha was empty, falling back to main` and proceeds on the provider's default
branch, which is what the `prepublish` checkout had been silently doing all along: substituting a
ref is allowed, substituting one without saying so is not. Every other way a delivery can fail (a
non-2xx status, a network error, a zero-length file, a file that is not the checker) **reds the
job** with a line naming the ref it used and the location it tried, so a bare `curl: (22)` is never
the whole explanation. There is no `|| true`, no `continue-on-error` and no trailing `exit 0` on
either step. Once the checker is on disk the job's docs-content outcome is the checker's own exit
status and nothing else. The controls are in `test/ci-docs-content-delivery.test.mjs`, which runs
the step's own script against a stubbed `curl`, one case per failure mode.

### The same expression was in `release.yml` four more times, and there it was silent

**`ci.yml` was the half that failed loudly, and it was not the half with the widest blast radius.**
`release.yml` checked `cosyte/.github` out at `${{ github.job_workflow_sha }}` at **four** sites:
twice in the `version` job and twice in the `release` job, because `actions/checkout` at the
workspace root clears that directory, so the tooling has to be fetched again after the caller's tree
lands. An empty `ref:` is not an error for `actions/checkout`; it resolves the provider's default
branch. So the release environment gate, the release-notes gate, the changelog gate and the publish
floor were all running from whatever `main` held mid-run, on every caller, on a path that
runs every day, while the prose directly above each checkout said they came from the commit of this
workflow file. Nothing was ever red. All four now read `${{ job.workflow_sha }}`, which is the one
property the contexts reference defines for a called job, and the same one the docs-content delivery
reads.

**Each of the four is announced before it happens.** A step immediately above each checkout prints
`release tooling: ref <sha>, from cosyte/.github`, and when the property is empty it prints
`release tooling: job.workflow_sha was empty, falling back to the cosyte/.github default branch`
first. The fallback is not a swallowed failure and not new behavior: it is exactly what the empty
value has been producing here all along, said out loud, and the run proceeds on that default branch
rather than refusing. `job.workflow_sha` is documented as unavailable on GitHub Enterprise Server,
which is the platform case that line has to stay legible for. `test/workflow-sha.test.mjs` asserts
the ref and the announcement at every one of the four, refuses the old expression on every
executable line of every file under `.github/workflows/`, and pins the job ids of both published
workflows, because a job id is the check-run context a caller's ruleset names.

### A probe that asks a runner, because no test here can answer this

**Every offline assertion about `job.workflow_sha` compares strings.** An expression is text until
GitHub evaluates it, and an unknown context property is not an error, it is the empty string. A full
green suite in this repository is exactly what was true while `github.job_workflow_sha` was shipping
that empty string to a caller. So `.github/workflows/workflow-sha-probe.yml` reads the property on a
GitHub-hosted runner, prints what it got, and **fails the run** unless it is a 40 character lowercase
hexadecimal commit SHA: the empty string fails, the literal `main` fails, a short SHA fails.
`.github/workflows/self-workflow-sha-probe.yml` is the thin caller that starts it, wired the way
`self-codeql.yml` is: `uses: ./.github/workflows/workflow-sha-probe.yml`, the same-repository form
with no `@ref`, which GitHub resolves from the commit under test, so a pull request is probed with
the definition that pull request itself proposes. It runs on every pull request and every push to
the default branch, from a job with no condition, no dependency and no matrix, because a skipped job
and a matrix of zero jobs both report as a **satisfied** context.

**What it does not prove**, stated so it is not read as more: it says nothing about what a CALLING
repository sees. Each caller lives in its own repository and this one has no route to
them. What it proves is that the property resolves to a real commit for a job defined by a reusable
workflow of this repository, which is the fact that was assumed and wrong.

**It is a `workflow_call` workflow and it is not one a caller names.** The trigger is there because
that is the only kind of file a `uses:` line resolves; it takes no input, is handed no secret, checks
nothing out and asks for `contents: read`. The published reference tracks the reusables a caller
names plus everything under `scripts/` and `.github/actions/`, and this file is in none of them, so changing it mints
nothing and demands nothing of anybody. `test/workflow-sha-probe.test.mjs` asserts that wiring
offline and runs the probe's own script against every answer a runner could give it.

### What it blocks on

Every finding is printed with the path from the repository root, the 1-based line where there is
one, the raw target or id, and what was looked for. It never stops at the first.

| | Blocks on |
|---|---|
| **B1** | a package-internal LINK target that resolves to no REGULAR FILE under `docs-content/`, through any of the five spellings `<t>`, `<t>.md`, `<t>.mdx`, `<t>/index.md`, `<t>/index.mdx`. A bare directory named `<t>` resolves nothing: the list already spells `<t>/index.md`, and letting the directory itself resolve would pass the exact class this gate exists to catch |
| **B2** | a document id `sidebars.json` names that equals no id the tree DECLARES, or an `{"type": "autogenerated"}` `dirName` naming no directory. A file's id is its path without the extension, with a frontmatter `id` replacing the last segment. A `dirName` that climbs out of `docs-content/` (`".."`) names no directory under it, so it is a B2 and it covers nothing: reading it as the root would excuse the whole tree from the zero-ids finding |
| **B3** | `docs-content/sidebars.json` absent, unparseable, not a JSON object at its top level, or collecting zero ids over files no `autogenerated` entry covers; any sidebar shape or item malformation; a frontmatter block opened and never closed, or an `id` opening a block scalar (`|`, `>`) or a flow collection (`[`, `{`) |
| **B4** | the input is `true` and there is no `docs-content/` at the repository root. A gate that silently no-ops is not a gate |
| **B5** | a package-internal IMAGE destination with no regular file at exactly that path. No build step invents an extension for an asset, and a directory sitting there is not a resolution |
| **B6** | any entry under `docs-content/` that cannot be READ: an unreadable file, a directory the walk cannot list, a dangling symlink. Reported wherever it sits, whether or not anything references it, and the walk continues over everything it can read |

Resolution is compared **case-sensitively against a listing of the tree**, never through a
filesystem lookup, so `./Troubleshooting` does not resolve `troubleshooting.md` on a macOS or
Windows runner while failing on Linux. The `os` matrix axis is caller-supplied and the site builds
case-sensitively; a gate reaching two verdicts for one tree would be worse than none.

### Reported, never failed

Printed with the same detail, failing nothing: **same-page anchors**, **external URLs**,
**site-absolute paths** and **cross-package relative links** that escape the `docs-content/` root;
a sidebar `"type"` this gate does not enumerate; a symlink cycle; **orphans**, meaning files no
sidebar entry references and no `autogenerated` entry covers; and an **unchecked id**, meaning one
that no readable document declares while a file that would not read could be declaring it, since a
frontmatter `id` replaces the last path segment and that file's frontmatter went unread. That run is
red already, on the unreadable file's own B6. The four link classes are excluded
deliberately: `cosyte/docs` rewrites cross-package relative links at mount time, so site-absolute
and version-mounted paths are owned there, external URLs are covered by that repo's scheduled link
check, and Docusaurus treats a broken anchor as a warning. Unlinked is not broken, but the orphan
count is the only visibility anyone has into content the site will not show.

### What it does NOT claim, stated so nobody reads more into a green run

**Residuals inside the check.** Raw HTML and JSX attributes (`<a href=...>`, `<img src=...>`), HTML
comments and MDX expressions are not targets, so a broken one there is invisible. A tag is skipped
whole, attribute values included; a `<!-- ... -->` comment and a `{/* ... */}` expression are skipped
whole even when they run across blank lines, because neither renders anything. That last one is
applied to `.md` as well as `.mdx`, which is the wider of the two readings: a repository configuring
Docusaurus with `format: 'mdx'` gets MDX in both, and the cost of the reading is a residual this
gate already accepts rather than a false red on a page nobody can see. The skip refuses to guess,
so prose is never swallowed: `a<b and [see](./x)>c` is not a tag, an unbalanced `{` is literal text,
and a tag inside a code span is code. A destination inside an **image's alt text**
(`![see [here](./missing)](./logo.svg)`) is not checked either: the alt renders as plain text, so
that destination is never live in the page, while the image's own destination is checked as any
other. Nested brackets otherwise follow CommonMark, which is not a residual but is worth saying:
`[![Logo](./logo.svg)](./intro)`, the clickable-badge shape, has BOTH destinations checked, and
where a link is nested in link text (`[a [b](./b) c](./intro)`) the INNER one is the link, so the
outer text is literal and its destination is not a target. **Duplicate declared ids are not even
reported**: two files declaring one id is an error Docusaurus raises and this gate does not detect.
A frontmatter `id:` written twice takes the first; a `sidebars.json` key written twice takes the
last, which is `JSON.parse`. And rule 1 URL-decodes every target, so a file whose NAME literally
contains a percent escape (`guide%20name.md`) linked as `./guide%20name.md` decodes to
`guide name.md` and reds.

**A construct may wrap across a line break, and one that does is still checked.** A paragraph is
read as a paragraph, not as a row of lines, so `[x12 envelope\nreference](./gone)` is one link and a
code span opened on one line and closed on the next is one span. Hard-wrapped prose is the house
style of every markdown file in this org, so a line-by-line scan would leave a large share of every
corpus silently outside the gate. Block boundaries are still boundaries: two list items, two
paragraphs and a heading beside its neighbor are never joined. An unclosed code fence inside a list
item ends with that item rather than running to end of file, so a malformed sample in one bullet
cannot hide every link after it; an unclosed fence at the top level does run to end of file, which
is what CommonMark says it is. A BLOCK QUOTE is a container in exactly the same way: an unclosed
fence inside one ends where the QUOTE ends, so a forgotten closer under a `>` cannot hide the prose
below it either, and a `>` carrying nothing ends the quoted paragraph as a blank line ends any
other. Where containers nest, the TIGHTER one wins and both sentences hold at once: a fence opened
in a list item that is itself inside a quote ends with that ITEM, so the bullet, the paragraph or
the heading below it is prose again and the links in it are checked.

**Three paths to a broken site this gate cannot stand in front of**, each owned elsewhere: a direct
or administrative push to `main`; a release cut from a commit no gated pull request produced (the
input goes on the CI workflow, deliberately not on `release.yml`); and the merge race, where one
pull request deletes a document while another links to it and both are green against their own
heads.

**And three facts that live on the caller's side, not here.** Whether the failing context is
REQUIRED is branch protection, which is per-caller settings this repository can neither read nor
write; whether a caller's workflow even triggers on a given pull request depends on that caller's
own `on:` block, which may carry `paths:` filters (this workflow never filters on the diff); and
whether an adopting repository's content passes is a question about that repository's tree, which
nothing here reads. The red and green controls are fixture trees in
`test/docs-content-check.test.mjs`.

**The out-of-scope promise for code covers every container a document can put code in.** A code span
between backticks, a fenced block under any info string and a four-space indented block are all
code at the TOP LEVEL, inside a LIST ITEM, inside a BLOCK QUOTE and inside a `:::tip` admonition
alike, at every nesting depth those containers reach, and nothing inside any of them is ever a
target. A quote's `>` markers come off the line (one per nesting level, `> >` included) BEFORE the
fence and the four-space indent are measured, and the column after them is the column both are
measured from, so a quoted sample is read exactly as the same sample is at the top level. What that
buys is an ordinary piece of technical writing:

```markdown
> **Note**, from the runtime docs:
>
> ~~~ts runnable
> const out = handlers[0](event);
> ~~~
```

which yields no target at all rather than a `B1` for `event` over a page the site renders exactly as
its author intended. The promise is bounded in the direction that matters: a quote is a container,
not a hole, so a broken link in quoted PROSE is still a `B1` on the line the link opens on, a
wrapped one included, and an unclosed fence inside a quote ends where the quote ends, or with the
quoted list item that holds it if that comes first, rather than swallowing the rest of the file.

### One correction, because an org-side artifact gets it backwards

**This repository is PUBLIC, and until 2026-09-03 it carried no `LICENSE` file.** Both halves were
true at once, and an org-side card about this repository, since deleted with the generator that
wrote it, inferred from the second that this repo should be treated as "private/internal". That
inference is wrong, and adding the license does not make it right, it only removes the input: a
repository can be public and unlicensed, and
`gh repo view cosyte/.github --json visibility,isPrivate,licenseInfo` returned
`{"isPrivate":false,"licenseInfo":null,"visibility":"PUBLIC"}` on 2026-08-22. It matters here
because the delivery step fetches this file from `raw.githubusercontent.com` with **no credential**,
which only works because the repository is public. Visibility is read from GitHub, never inferred
from a missing license; this paragraph is the record. The license itself is
["What the account inherits, and the two things it cannot"](#what-the-account-inherits-and-the-two-things-it-cannot)
below.

## The release environment gate

**Nothing reaches npm from a `@cosyte/*` repository until a required reviewer of that repository's
`release` environment, an approved maintainer account, approves the run, and this is where that
stops being a claim.** A patch release may be approved by an automated session working under that
account. `release.yml` puts its **publishing** job in
`environment: release`, and until 2026-08-23 a comment above that key asserted every caller had
configured that environment with a required reviewer and a main-only deployment branch policy.
**Nothing read a caller's actual configuration.**

### Which job the environment holds, and why it is not all of them

**Until 2026-08-25 this workflow was one job, and that one job did two unrelated things**: it either
opened or refreshed the "Version Packages" pull request, or it published to npm. A GitHub
environment attaches to a **job**, never to a step, so putting one on that job asked a human to
approve **every merge to a caller's default branch**, including the overwhelming majority that would
never touch a registry.

**The measured result was not extra safety. It was that nothing released at all**: the approval
request that would have *opened* a Version PR was itself unapproved, so the queue of unshipped
changesets grew while every approval anyone was asked for bought nothing. GitHub also fails a job
that is not approved within 30 days, so those requests did not merely wait, they expired.

So the job is split on the one line that matters, which is **reversibility**:

| job | environment | what it does | what it is handed |
|---|---|---|---|
| `version` | **none** | the protection gate, the caller checkout, the release-notes derivation, `Verify`, the changelog gate, the pre-publish gates, **the `v<version>` tag on the version commit** (see "Why the tag comes before the publish", below), and `changesets/action` with **no publish command at all** | `RELEASE_PR_TOKEN` (or its `GITHUB_TOKEN` fallback) |
| `release` | **`release`** | `needs: version`, `if:` the version job's `is-release` output. The publish-path floor gate, the npm publish (staged or direct), the GitHub release, the docs dispatch, the post-publish install gate | the same PR token, **plus `id-token: write`**, which npm trusted publishing exchanges for a short-lived publish token; no npm token exists |
| `finalize` | **none** | `needs: version`, only when the version is **already live on npm** with no GitHub release, and its tag is on its version commit. The GitHub release, at that tag, and the docs dispatch for a staged version promoted after its own run stopped waiting, or a direct publish whose release step never finished (see "When a maintainer promotes it", below) | `GITHUB_TOKEN` at `contents: write` and `DOCS_REPO_DISPATCH_TOKEN`; **no `id-token: write`, nothing that can publish** |

**Merging the Version PR is the release decision; the environment approval is that same decision
confirmed on the runner about to make it permanent.** One approval per release, on the irreversible
half, instead of one per merge on both halves. Nothing is skipped and no approval is traded away.

**The job id `release` is load-bearing and did not change.** A caller's check context for a reusable
workflow is `<caller job id> / <called job id>`, so every caller's required-check configuration names
`release`. Renaming the publishing job would leave those contexts reporting nothing at all, which is
the failure mode that leaves a pull request **pending and unmergeable by anyone** (see "What a
skipped required context does to a merge", below). On a run that only opens a Version PR the
`release` job is skipped by its job-level `if:`, which the same measurement shows concludes `skipped`
and **satisfies** a required context.

**A refused gate lands on `version`, not on `release`.** The gate refuses by failing a step of
`version`; the **run** concludes failure, and `release` never starts because it `needs: version`, so
the `release` context concludes `skipped` on that run too. The refusal itself is not softened by
this: the run fails, no Version PR is opened and the registry is never reached. What changed with the
split is only which context carries it. Before the split there was one job and one context, so the
question could not arise; after it, `version` is the context that runs on **every** path and the one
a refusal shows up on, and it is therefore the context to require if a caller requires one for this
workflow.

**The gate does not move into the publish job**, and that is the whole reason the split is safe. It
stays in `version`, unconditional, so it runs on every path this workflow has. A gate that only ran
on the publish arm would stop proving anything on the arm that runs every day, and it would stop
**silently**: a job or step skipped by a conditional concludes `skipped`, which a required context
counts as success. The gate needs `actions: read` and an API call, not membership of the environment
it reads; the **publish** is the thing that has to be inside it.

**The release notes cross the job boundary rather than being re-derived.** `$RUNNER_TEMP` is
per-job, and re-deriving in the publish job would run after the approval, against the tree as it
stood when a human said yes, so the bytes published would not be the bytes the gate proved before
anyone was asked. The `version` job therefore derives the body **once**,
base64-encodes it into a job output, and the `release` job decodes it back to the same path before
the two `assert` calls that bracket the publish. Base64 rather than a multi-line output because the
body is human-written markdown and the transport must not be able to eat a trailing newline or be
terminated early by a line of the body itself.

**The publish-path floor gate stays in `release`, which is the opposite answer to the protection
gate's and for the opposite reason.** `publish-floor.mjs` asks which tool will perform *this*
caller's publish, which arm the caller asked for (`publish-mode`, `direct` by default), and on the
staged arm whether that tool clears staging's floor and whether the package exists on the registry
at all; the step conditions in `release` read its answer as
`steps.publish-floor.outputs.mode`. A step output does not cross a job boundary, and the tool it
measures is the one on the runner that publishes, so the step belongs in the job that publishes,
ahead of that job's `pnpm install` and `Verify` ladder. It carries no `if:` of its own: the
predicate it used to run on, `is-release`, is now this job's own condition, so a step condition
would be a tautology in front of the step that decides the publish arm. The protection gate goes the
other way because what it proves has to be proved on **every** path, including the ones that never
reach `release`.

**One caller-side residual, and it is the only one this split creates: `RELEASE_PR_TOKEN` must not
be an environment secret.** An environment secret is scoped to jobs that reference that environment.
Before the split the single job referenced `release`, so a `RELEASE_PR_TOKEN` stored there resolved;
the Version PR is now opened from `version`, which references no environment on purpose, so a token
stored that way reads **empty** in the job that needs it and this workflow falls back to
`GITHUB_TOKEN`, which is the zero-checks trap described under "Who authors the 'Version Packages'
PR" below. It degrades rather than breaking, and it announces itself: the "Version PR will land with
zero checks" warning fires exactly as it would for a caller that never set the token, so the log is
the diagnosis. The fix is caller-side and takes no change to this file: **store `RELEASE_PR_TOKEN`
as a repository or organization secret**. npm takes no secret at all, from either placement, because
the publish authenticates by OIDC; `DOCS_REPO_DISPATCH_TOKEN` is covered under "When a maintainer
promotes it", below.

The failure that hides in is quiet in the worst way: a `release` environment carrying **no protection
rules** produces a run that looks identical to a genuinely gated one. Same environment badge on the
job, same green steps, no approval prompt, and nothing anywhere saying there was never anything to
approve. Whether such an environment was created by a maintainer and left unprotected, or came into
being on first reference, is not a distinction any run can draw: the payload is the same either way.
So this pipeline does not draw it, and neither does the refusal.

`scripts/environment-gate.mjs` now runs as the **first thing the `version` job does**, on every run
of this workflow, and reads the calling repository's own environment configuration. It exits
non-zero, before any caller tree is on disk and long before anything is packed, unless that
environment carries **both**:

| rule | what passes | what refuses |
|---|---|---|
| at least one required reviewer | a `required_reviewers` protection rule with a non-empty reviewer list | the rule absent, its list empty, or no protection rules at all |
| a deployment branch policy limited to the default branch | a **custom** policy with exactly **one** branch pattern, equal to the literal `default_branch`, with no wildcard character | no policy (all branches), protected-branches-only, a wildcard that merely matches (`main*`), more than one pattern, or any tag pattern |

The refusal names the calling repository and the **specific** rule that is not there, never a generic
denial: a caller with a reviewer and no branch policy is told about the branch policy and not about
the reviewer it already has.

**Protected-branches-only is refused deliberately, not accepted as a near miss.** The set of protected
branches is caller state this workflow cannot enumerate or bound from the environment payload, and
GitHub's own documentation is explicit that "if no branch protection rules are defined for any branch
in the repository, then all branches can deploy". Accepting it would be accepting an unproven claim,
which is the exact failure this gate closes.

**Unreadable protection is not proof of protection.** A permission denial, a rate limit, a 5xx, a
transport fault, a body that does not parse, and a paginated list that cannot be walked to the end all
**fail the run**, naming the repository and the reason. None of them is reported as an unprotected or
absent environment: a permission error that sends a maintainer to inspect a correctly configured
environment has cost them the actual diagnosis.

**The behavior does not depend on the caller's visibility.** Required reviewers on a private
repository need an Enterprise plan, this org is on Enterprise, and so the rule, the outcome and the
refusal wording are identical for a public and a private caller. There is no exemption clause and no
second wording, and `test/environment-gate.test.mjs` proves it by flipping one caller between the two
and comparing the bytes.

### The caller-side grant, and it is a prerequisite

The gate reads with the automatic `GITHUB_TOKEN`. A reusable workflow's `github` context is always the
caller's and that token's permissions are limited to the repository containing the workflow, so this
is a repository reading **its own** environments, not a cross-repository read. The permission it needs
is **`actions: read`**, which is what `release.yml` declares.

> **Grant `actions: read` in each caller's calling job BEFORE adopting a version of `release.yml` that
> requests it.** "The `GITHUB_TOKEN` permissions passed from the caller workflow can be only
> downgraded (not elevated) by the called workflow." A calling job that pins a `permissions:` block
> without `actions` is granting `actions: none`, and a request for `actions: read` against that is an
> **elevation**: GitHub rejects the whole workflow at **startup**, before any job or step runs, for
> every caller in that state at once. The gate's own refusal for a token that lacks the grant is
> self-explaining and prints the exact block to add, but it can only print it in a run that started.
> The two failure modes are different and only one of them tells you what to do.

Each job's declaration in `release.yml` is **complete**, and that word is load-bearing rather than
descriptive: "if you specify the access for any of these permissions, all of those that are not
specified are set to `none`", so a block whose only key was `actions: read` would not add a
permission, it would strip `contents` off the job and 403 the very next checkout, on a **fully
compliant** caller, with none of the fail-closed refusal above. A job block replaces the workflow
one rather than adding to it, so each job names every key it needs. `version` is
`contents: write` + `pull-requests: write` + `actions: read`; `release` is those three plus
`id-token: write`; `finalize` is `contents: write` alone. **`id-token` is deliberately absent from
`version`**: it is the npm credential now, exchanged by trusted publishing for a publish token, as
well as what signs provenance; both are publish-time concerns, that job cannot publish, and a token
that can mint a publish has no business existing on a runner nobody approved.
`test/environment-gate.test.mjs` pins each job's set whole, in both directions.

What the file **requests** of a caller is those blocks together: for each key, the strongest any job
asks for, which is the four keys of the caller block above. `test/install-check.test.mjs` pins that
set whole, and no caller grants anything new. The **workflow-level** block is `contents: read` and
nothing else. No job reads it, because every job declares its own; what it governs is a job added
later without a block, which then runs read-only instead of silently holding every write. That is
also what OpenSSF Scorecard's Token-Permissions check asks of every workflow.

The default branch itself is in **neither** environment payload, though four of the refusal wordings
name it. It comes from `GET /repos/{owner}/{repo}`, which sits under `Metadata: read`: not a
`permissions:` key at all, always granted, and therefore nothing a caller can withhold by accident.
`github.event.repository.default_branch` is the fallback, for an event whose payload carries no
`repository` object. An empty default branch is never **compared**: with both sources empty the run
fails as unreadable rather than refusing a compliant caller and blaming its branch policy for it.

### What it does not establish

- **That the reviewer is a second person.** It proves a reviewer is *required*. With one credential in
  this org there is no second-party review to have, and this does not pretend there is.
- **That a caller stays compliant.** It reads the configuration of the run in front of it. A rule
  removed after a passing run is caught by the next run and not before.
- **Anything about how the publish authenticates** once the gate is proven. That is trusted
  publishing, under [How a release authenticates to npm](#how-a-release-authenticates-to-npm).

## What a skipped required context does to a merge

**Settled 2026-08-07 against a primary source and a live run, in `#46`, because it had been guessed
at twice in opposite directions and one of the guesses was shipped as prose in this file.**

**The answer: a job skipped by a conditional SATISFIES its required context. It does not block a
merge.** So putting a required job behind a job-level `if:` does not strand a pull request. It
**silently un-requires the gate**, leaving the ruleset still naming a context that now proves
nothing. That is the false-green direction, and it is quiet. The loud direction, a pull request
stranded forever, has a different cause and is a different row of the same table: a context that is
**never reported at all**.

**Three routes reach that false green, and this section is the only place any of them is written
down here.** A required context is skipped by a **job-level** condition, or its work is skipped by a
**step-level** condition, or the job is skipped **because a job it depends on failed**. The first
two are settled below against the live run; the third is "The third route: a job skipped because a
job it depends on failed", further down, and it is the one this repository now refuses to build.

### The primary source

GitHub, *Troubleshooting required status checks*,
<https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks>.
Under "Required check needs to succeed against the latest commit SHA", verbatim:

> Successful check statuses are `success`, `skipped`, and `neutral`.

And under "Handling skipped but required checks", all three rows of that table, verbatim:

| Cause | Result | How to fix or check |
| --- | --- | --- |
| A workflow is skipped by path filtering, branch filtering, or a commit message | Associated checks stay in a "Pending" state and block merging | Avoid requiring workflows that can be skipped. |
| A job is skipped by a conditional | The job reports "Success" | ... |
| A job depends on a failed job | The dependent job is skipped and may not block merging | Use `always()` with `needs` for required checks that depend on other jobs. |

### The live run

`#46` on this repository, head `5381b69`, run `31208484929`. Three shapes were built as a temporary
probe workflow, measured on one real pull request, and the probe was then deleted from the branch, so
what merged carries this section and no workflow. Each context was added to ruleset `19990161` in
turn, pinned to `integration_id: 15368` like every other, and the ruleset was restored afterwards and
verified identical to its pre-measurement snapshot.

| Shape | Check-run `conclusion` | Required during the measurement | Pull request |
| --- | --- | --- | --- |
| A `workflow_call` job behind a job-level `if:` on a false boolean input | `skipped` | yes | `MERGEABLE`, `mergeable_state: clean` |
| A plain job behind a job-level `if:` that evaluates false | `skipped` | yes | `MERGEABLE`, `mergeable_state: clean` |
| A job that RUNS with every step behind an `if:` that evaluates false | `success` | yes | `MERGEABLE`, `mergeable_state: clean` |
| **Negative control:** a required context nothing emits | no check run at all | yes | `BLOCKED`, `mergeable_state: blocked` |

**The negative control is what makes the other three rows mean anything**, and it is the reason this
was worth a live run rather than a reading. `mergeable_state` reports `clean` for a great many
reasons, so a single green measurement proves only that the field was green. Requiring a context
nothing emits flipped the identical pull request to `blocked` and removing it flipped it back, which
establishes that the field is tracking required-check satisfaction here and not something else.

**One precision the documentation glosses and a reader will otherwise get wrong.** The conclusion
string on a conditionally skipped job is literally `skipped`, not `success`. "The job reports
Success" describes how the merge treats it, not what the API returns. Both are visible at once in the
rollup: `conclusion: SKIPPED`, `isRequired: true`, and `statusCheckRollup.state: SUCCESS`.

### Which shape `ci.yml` produces, and what that means for a caller

`ci.yml`'s `actionlint` job carries `if: ${{ inputs.run-actionlint }}`. That is a **job-level**
condition inside a `workflow_call` workflow, which is row one above, measured on the identical **job**
shape rather than reasoned across from row two. The context is still emitted, still named
`<caller job id> / <inner job id>` the way `ci / actionlint` is, and still satisfies.

**One axis of row one was not varied, stated rather than glossed:** the probe called its reusable
workflow **locally** (`uses: ./.github/workflows/probe-reusable.yml`) while every real caller calls it
**remotely** (`cosyte/.github/.github/workflows/ci.yml@main`). Nothing in the finding rests on that
axis, and row two reaches the same conclusion through a plain job with no reusable workflow at all,
so the word to use is "the identical job shape" and not "identical".

**So a caller setting `run-actionlint: false` does not strand its pull requests. It removes the gate
while its ruleset still lists the context, and nothing anywhere says so.** A maintainer reading a
green merge button gets no signal that a required check stopped checking.

**A required job gates all of its steps, and that cuts the same way, only more quietly.** Moving a
gate into a step behind an `if:` un-requires it exactly as completely, and the context then reports
`success` rather than `skipped`, so it is invisible to anyone auditing conclusions. The rule that
follows from the whole table is one sentence: **a context that does not do its work on every pull
request cannot gate every pull request**, whether the skip is at the job level or the step level.

### The third route: a job skipped because a job it depends on failed

**The two routes above are reached by a condition somebody wrote. This one is reached by a
dependency, and nothing in this repository produced it when the rest of this section was settled.**
A job that declares `needs:` on another job does not run when that job fails. The consequence, in
the primary source's own words, is that **the dependent job is skipped and may not block merging**:
the conclusion is `skipped`, `skipped` is a successful check status, and so a required context is
satisfied by a job that never ran. That is the same false green as the conditional route, reached
without anyone writing a condition at all, and it arrives at exactly the moment the pipeline was
supposed to be loudest, on a pull request where something already failed.

**The remedy is the source's own, and this repository takes it as a rule.** A required job in a
reusable workflow published here that depends on another job carries a condition that runs it
regardless of that dependency's outcome. GitHub states it as "Use `always()` with `needs` for
required checks that depend on other jobs", so `if: ${{ always() }}` on the dependent job is the
shape to write. The job then runs, reaches a real conclusion against whatever the dependency left
behind, and the context reports something rather than being satisfied by a skip.

**It is enforced, not only written.** `test/skipped-required-context.test.mjs` holds the rule over
every workflow carrying a `workflow_call` trigger, and names the file and the job id when one
appears without the condition. That check also refuses an examination that found no reusable
workflow at all, and refuses a workflow file it cannot read or that declares no `on:` block, because
either of those measures nothing while reporting the rest of the tree clean.

**One job here declares `needs:` and holds an environment, and the remedy is forbidden on it rather
than merely unnecessary.**
`release.yml`'s `release` job depends on `version`, and it is the job that publishes to npm behind
the caller's `release` environment. `always()` there would do one of two things and neither is the
thing the source's remedy is for. Either the dependency's job outputs survive its failure, in which
case the publish runs on a commit whose release-environment gate, release-notes gate, changelog gate,
verification or publish-floor check has just failed, and **an npm publish is permanent**. Or they do
not, in which case the condition reading them is false, the job skips exactly as it does now, and the
only thing that changed is that the file **looks** compliant. So for a job that references a
deployment environment the rule asks for the opposite, in the same breath and by the same check: it
must **not** survive a failed dependency, and `always()` or `!cancelled()` on such a job is a
finding that nothing refused before. That is keyed on the `environment:` key and on nothing else, so
no job that is not making a deployment can reach it.

**The other job that declares `needs:` takes the ordinary rule, and is safe on it.** `release.yml`'s
`finalize` job depends on `version` too, holds no environment, and so carries `!cancelled()`. It
only creates the GitHub release and the docs dispatch for a version npm already serves, and its
condition also reads `finalize`, an output the version job writes **below** its protection gate. So a
refused gate still leaves it skipped, while a failure later in `version` (a red `Verify` on the
default branch, say) does not hold back the release of a version that is already permanent.
`test/environment-gate.test.mjs` pins that chain link by link.

**The residual that leaves, stated rather than traded away.** When `version` fails, `release` still
concludes `skipped`, and a caller ruleset naming only `<caller job>/release` still counts that as a
pass. What answers it is that the failure is loud where a ruleset can see it: the run itself is red,
and `version` emits its own check-run context, which **fails**. `version` is therefore the context to
require for this workflow, as "Which job the environment holds" says above.

**Where this rule stops, which matters because the same word means the opposite one line over.** A
condition that survives a failed dependency belongs on a job that declares a dependency **and makes
no deployment**. On a check's OWN failure path it does the reverse: `always()`, `failure()` and
`!cancelled()` there turn a real failure into a green run, which is why `test/self-scan.test.mjs`
refuses all three anywhere on this repository's self-analysis path and
`test/org-defaults-coverage.test.mjs` refuses them on the org-defaults check's path. Both
prohibitions stand unchanged. The rule above permits such a condition on one thing only, a job that
declares `needs:` and holds no environment, and nothing here relaxes a gate that already exists.

### What deliberately does not follow here

- **`ci.yml`'s behavior is unchanged.** The settled fact may well argue for taking the input away,
  or for callers requiring something unskippable instead, but that is a policy change that reaches
  every caller at once. It belongs to its
  own change with its own census, not to the investigation that measured it. The only edit made to
  `ci.yml` here is a comment at the input naming the consequence.
- **No context list and no count is written by this change.** Nothing in a repository can observe its
  own ruleset, so any list goes stale the next time a workflow grows a job, silently and with nothing
  to catch it. That is stated as what this change does rather than as a property of the repository.
  **The older count this measurement disproved lived in `test/install-check.test.mjs`. It was named
  here and left alone for its own change; that change has since landed, and it DELETED the claim
  rather than correcting it.** Deleting is the remedy to reach for every time, because a corrected
  count is still a count and rots on the same clock. Derive the live answer instead, either folded,
  which accounts for an org-level ruleset by construction:

  ```bash
  gh api repos/cosyte/<repo>/rules/branches/main \
    --jq '.[] | select(.type=="required_status_checks")
                | .parameters.required_status_checks[].context'
  ```

  or per ruleset, where `includes_parents` defaults to true and is worth passing anyway so a reader
  can see it was accounted for:

  ```bash
  gh api 'repos/cosyte/<repo>/rulesets?includes_parents=true' --jq '.[].id'
  gh api repos/cosyte/<repo>/rulesets/<id> \
    --jq '.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks'
  ```

- **No gate was built.** There is nothing here for one to check. `ci.yml`'s condition is deliberate,
  and the thing that would need guarding is each caller's ruleset, which no code in a repository can
  see. A CI job that reads the ruleset over the API is specifically **not** the answer until someone
  answers the flakiness question first: the anonymous rate limit is 60 requests per hour and it is
  charged per shared runner IP, so such a gate trades a false green for a flaky red on a required
  context, which is worse.

## Who authors the "Version Packages" PR

**`GITHUB_TOKEN` cannot, and the failure is silent.** GitHub does not start workflow runs for events
produced by `GITHUB_TOKEN`. That is deliberate anti-recursion. The consequence for Changesets is that
the "Version Packages" PR arrives with **zero checks**, and a required status check that never
reports is **pending, not failing**, so with `bypass_actors: []` on the rulesets nobody can merge it,
an admin included. It looks like a slow queue. It is a permanent block.

**Measured, not predicted, read 2026-07-29:** `cosyte/ccda#61` ("Version Packages", head branch
`changeset-release/main`, author `app/github-actions`) reports **0 check runs** and
`mergeStateStatus: BLOCKED` against 4 required contexts. Do not cite `cosyte/hl7#63` for this. It is
the PR the trap was found on, but a human then pushed `edcf4128 chore: run CI on the version PR` to
it, which is the manual escape, so it now reads MERGED with 8 green checks and refutes on sight the
thing it was cited for.

**The control**, which is what makes this the token rather than the repo or the ruleset:
`cosyte/dicom#23` is authored by `app/dependabot`, a **bot**, in a repo governed by the **same three
rulesets** as `ccda`, and it has 8 checks and reports `CLEAN`. Repo class and ruleset held constant,
actor varied, outcome flipped.

The trap predates the rulesets added on 2026-07-27/28; those widened it, taking `hl7` from 3 required
contexts to 5.

**The fix is `RELEASE_PR_TOKEN`**, a credential that is not `GITHUB_TOKEN`. Two things are needed,
and doing only the first buys a fix that decays after one changeset:

1. **the `GITHUB_TOKEN` env var on `changesets/action`**, which is what it opens the PR with. The
   action reads `process.env.GITHUB_TOKEN || core.getInput("github-token")`, so **the env wins**:
   adding a `github-token:` input while leaving the env in place is a silent no-op.
2. **`persist-credentials: false` on the caller checkout.** The version commit is pushed by
   `git push`, not through the API. Left at its default, `actions/checkout` persists an Authorization
   extraheader into the local git config and git sends it preemptively, so the `~/.netrc` that
   `changesets/action` writes with our token is never consulted and the push stays `GITHUB_TOKEN`.
   That push is what produces the `synchronize` event on every later update to the PR.

**Why not simply hand the PAT to `actions/checkout`?** It also works, and it was the first draft. It
puts an org-scoped credential into `.git/config` at step one, where it sits for the whole job. What
the netrc route buys is specific and worth naming exactly: the PAT is **absent during
`pnpm install --frozen-lockfile`**, which is where third-party dependency lifecycle scripts run (no
caller sets `ignore-scripts`), and absent during the `Verify` ladder after it. That is the window
that matters most, because it is the only one whose contents this org does not write.

### What it does not narrow

**▶ THIS SECTION IS THE OWNER OF THAT INVENTORY. There is deliberately no second copy.** It stood in
three places at once (here, the `release.yml` header, and a comment in `scripts/install-check.mjs`),
owned by none of them, and a correction landed in one copy while the other two stayed confidently
wrong. Both of those now carry a pointer to this section and state only what is enforced at their own
site. **A documented exposure with no owner is how this one got understated twice.** Put the next
residual here.

Measured rather than assumed, because an earlier draft of this section
claimed the PAT arrived "after all third-party code has run" and that is **false**. From the
`changesets/action` step onward, **and until the removal step described below, which since 2026-08-05
is the very next step**, the token is on disk in `~/.netrc` (written unconditionally, before
the arm switch; until 2026-10-19 the raw npm token sat beside it in `~/.npmrc`, which the action writes
only when handed one, and nothing hands it one now), and it is
injected as `GITHUB_TOKEN` into the environment of `pnpm run version` and
`pnpm run release`. Neither caller *script* reads it, but the process subtree does not stop there:
`release` is `changeset publish`, which spawns `pnpm publish` (every caller declares
`packageManager: pnpm@10`) without `--ignore-scripts`, which runs each caller's `prepublishOnly`
(`clean && typecheck && lint && test && build && attw`, plus `gen:all` in `dicom`). **The whole
verify ladder therefore runs a second time inside that step with the PAT in the environment.** It is
visible in the real `hl7` 0.0.3 publish (run `30354998951`, 2026-07-28): the `Verify` step took ~53s,
and the interval inside `changesets/action` between "is being published" and "packages published
successfully" took ~55s, which is not a 50 kB tarball upload.

**The post-publish install gate used to run in that same window, and it runs the WIDEST CLASS OF CODE
in this job.** It performs an `npm install` of the just-published package, whose transitive
dependencies are **range-resolved at probe time rather than lockfile-pinned**, where everything above
runs out of a lockfile the caller committed. It passes **`--ignore-scripts`** (decided
2026-08-04), so it adds no third-party *lifecycle* execution to the list above. Since 2026-08-05 it no
longer runs in the credential window either: both files above are deleted from disk before it (see
below), and its entry probe's child gets an environment built from nothing. **What it still runs is
unchanged, and that is the part worth keeping in view.**

**But `--ignore-scripts` governs only the install, and the gate has a second half.**
`probeEntryPoints` loads the package by name, which **executes the module-init code of everything on
its import graph, in-process**. Measured against the live registry, probing `@cosyte/ncpdp@0.0.10`:
the **ESM** probe executes **8 third-party packages across 39 module files** (`fast-xml-parser` plus
its own `@nodable/entities`, `fast-xml-builder`, `is-unsafe`, `path-expression-matcher`, `strnum`,
`xml-naming`, and `anynum` transitively); the **CJS** probe executes **1**, because ESM evaluates the
whole static import graph eagerly while `require` is lazy. `@cosyte/ccda@0.0.10` executes
`@xmldom/xmldom`.

**All eight are reached through `^` ranges, not one of them.** `ncpdp` declares
`fast-xml-parser: "^5.10.1"`; that package declares its six at `^`; and `strnum` reaches `anynum` at
`^1.0.1`. So every one of them is third-party code **resolved at probe time**, which is the very
criterion this section uses to call the gate's tree wider than anything else in the job. An earlier
draft said "one of them a `^` range", which was literally true and misleading by implication, in the
one passage whose whole subject is range-resolution.

So what the flag bought is a real narrowing, from *every package in the tree as a shell command* to
*every package on the import graph as module-init code*. **It is not a closure.** What that
module-init code can *reach* while it runs is a separate question from whether it runs at all, and
that half was closed on **2026-08-05**, in two independent pieces:

- **The probe child's environment is built from nothing.** `probeChildEnv` in
  `scripts/install-check.mjs` hands it an **allow-list** (`PATH`, `TMPDIR`, locale, `TZ`, the TLS and
  proxy variables, the Windows ones node's own crypto and dns paths read) and nothing else, so the
  whole `npm_config_*` namespace, `NODE_OPTIONS`, `GITHUB_*` and every credential-shaped variable are
  absent rather than blanked. **An allow-list here is not a
  contradiction of the deny-list under [Clean means anonymous, not merely empty](#clean-means-anonymous-not-merely-empty)**,
  where the thing defended against has a
  namespace (`npm_config_*`) and denying the namespace defends against the mechanism. A secret has no
  namespace, so a list of known token names would not cover the next secret a caller adds. `HOME` and
  `USERPROFILE` are moved into the clean room, which takes `~/.netrc` and `~/.npmrc` off the child's
  `~` path, and `os.homedir()` follows both. **A test proves it through the real spawn**, on both the
  ESM and CJS arms, with a sentinel named `A_SECRET_ADDED_TO_A_CALLER_AFTER_THIS_TEST_WAS_WRITTEN` as
  the negative control: the scrub has to hold for a variable no list in this repo has ever seen.

  **Which variable was actually reachable is worth stating exactly, because the first draft of this
  bullet named three that were not.** `NODE_AUTH_TOKEN`, `NPM_TOKEN` and `RELEASE_PR_TOKEN` were set
  on the `changesets/action` **step** (only the last of them still is), `release.yml` declares no
  job-level or workflow-level `env`, and step `env` does not persist, so none of the three was ever in
  the probe child's inherited environment. What **is** in every step is
  `ACTIONS_ID_TOKEN_REQUEST_TOKEN` and its URL, present because the job requests `id-token: write` for
  npm trusted publishing and provenance, and those exchange for a signed OIDC token naming the repo,
  which npm exchanges in turn for a token that can publish the package (see the end of this section).
  The other reason this is a guard rather than hygiene is one line of YAML away: a caller's secret
  becomes job-wide the moment someone hoists an `env:` block to share it between two steps.
- **Both credential files are deleted from disk** by the `Drop the release credentials from disk`
  step, placed immediately after `changesets/action` rather than at the end of the job: `~/.netrc`,
  and `~/.npmrc`, which the action writes with a **raw npm token in plaintext** on the publish arm
  only when it is handed one. Nothing hands it one since the publish moved to trusted publishing, so
  the npmrc is expected to be absent and is swept anyway. Neither has a consumer past that step: the
  netrc's only reader is the action's own `git push`, and the publish authenticated through an OIDC
  exchange held in that process's memory. It **warns rather than fails** if a
  removal does not take, on the same axis the docs dispatch turns on: npm has published permanently by
  then, and a red run neither removes the credential nor makes the artifact less correct.

**Neither half reaches inside the `changesets/action` step itself, and that is now the widest window
in this job.** The verify ladder that `prepublishOnly` re-runs there, and any lifecycle script in the
caller's own lockfile-pinned tree, still execute with the token in the environment and both files on
disk. That is unchanged and is not something this repo can fix from here: the action writes them
itself, before its arm switch.

**What no environment scrub can do, stated so it is not mistaken for isolation.** It narrows what
third-party code is *handed*. An absolute path is still an absolute path, `os.userInfo().homedir`
reads the passwd entry and ignores `HOME`, and the caller's checkout is still on disk. What covers a
file at a known absolute path is deleting it, which is why the removal step is the other half of this
rather than a duplicate of it. **What neither covers**, and it is the one credential that is genuinely
in the probe's job environment: `ACTIONS_ID_TOKEN_REQUEST_TOKEN` is still reachable by every other
step in the job, because `id-token: write` is how the publish authenticates. And the removal step is a
best effort with a `::warning` branch, so "everything past it runs with these gone" is the expected
case, not a guarantee the log will not contradict.

**▶ Since 2026-10-19 that request token is a publish credential, and it is the widest residual in the
`release` job.** Trusted publishing replaced the npm token with an OIDC exchange, and npm accepts the
exchange from any step that can request the job's OIDC token, not only from the publish step. So the
caller's `pnpm install --frozen-lockfile` (lifecycle scripts from its lockfile-pinned tree), its
`Verify` ladder, the verify ladder `prepublishOnly` re-runs inside `changesets/action`, and the
caller's `pack:docs` can each mint a token that publishes or stages that one package, for as long as
the job runs. The npm token used to be handed to the publish step alone, and to `~/.npmrc` from that
step until the removal step; the request token is in every step from the first. What bounds it:

- the minted token is scoped to the one package and short-lived, and nothing can mint one outside
  this job, after it, or from any other repository or workflow file than the entry names;
- the job starts only after the caller's `release` environment approval, and the version job, which
  no human approves, holds no `id-token: write`;
- a stage-only entry, the default for entries made after 2026-09-03, means a minted token can only
  stage, and a staged version still needs a maintainer's 2FA to go live. The default direct arm needs
  the entry to allow publishing, which gives that up; `publish-mode: staged` keeps it;
- each publish carries provenance naming this workflow run.

**Not done, and recorded for whoever takes it:** a step-level `env:` that blanks
`ACTIONS_ID_TOKEN_REQUEST_TOKEN` and its URL on the steps that need neither (`pnpm install`,
`Verify`, the release and install-gate steps) would narrow this to the publish step. The comment in
`scripts/install-check.mjs` says a step-level entry overrides the runner's value; that was not
measured on a run here, and an unmeasured narrowing reported as a control is the failure this
section exists to prevent. The other shape, packing in a job without the permission and publishing
the tarball from one with it, changes how `changeset publish` runs and is a larger change.

**The cost is named rather than waved off, and it cuts both ways.** A real consumer's install *does*
run lifecycle scripts, so (1) the probe **cannot catch** a package whose `postinstall` fails for a
consumer, and (2) more dangerously, `--ignore-scripts` is not merely "skip a hook": `node-gyp rebuild`
is npm's **default `install` script** for anything carrying a `binding.gyp`, so a native dependency is
left **unbuilt** and a `postinstall` that generates files the entry point imports is left unrun. The
install still exits 0, `probeEntryPoints` then fails to load the package, and the verdict becomes
`uninstallable`, which **exits 1 on a release that is fine for consumers**. Given this gate's history
of accidentally redding correct releases, that direction is the one to watch.

**Two more effects on the install tree, since this passage claims to say what the flag changes.**
`optionalDependencies` are no longer **pruned**: npm normally drops an optional dependency whose
install fails, and with the flag its script cannot fail, so it stays. The probe tree is therefore a
**superset** of the consumer tree (`@cosyte/cli@0.0.3` declares eight optional dependencies). And
`prepare` is suppressed for a **transitive** git or hosted dependency, leaving it unbuilt: that is the
same false-red class as `node-gyp` but is **not** gated on `binding.gyp`, so the measurement below
does not cover it. A *direct* git specifier is already refused by `isRegistrySpecifier`; a transitive
one is not. **`bin` linking is not affected** (verified: after an `--ignore-scripts` install of
`cli@0.0.3`, every `node_modules/.bin` entry exists), and `probeEntryPoints` stats the bin target
rather than the link in any case.

**The residuals are empty today, measured rather than assumed:** none of the twelve published
`@cosyte/*` packages declares an install lifecycle script, and every installable tree was walked
(`hl7`/`mllp`/`x12`/`astm`/`dicom`/`terminology`/`deid` 1 package each, `ccda` 2, `ncpdp` 9, and the
widest in the org, `@cosyte/cli` at **111**) with **zero** `preinstall`/`install`/`postinstall` and
**zero** `binding.gyp` anywhere. One nuance for whoever re-runs this and thinks it contradicts:
five packages in `cli`'s tree do declare `prepare` (`content-type`, `eventsource`,
`express-rate-limit`, `ip-address`, `path-to-regexp`), and `prepare` does **not** run for
registry-tarball installs, so the claim stands.
**If a native dependency ever enters any of these trees, this flag becomes a source of red releases and
must be re-decided first.**

On the publish arm the PAT buys nothing at all, since `createGithubReleases: false` leaves the
action's octokit unused there. **Handing it to the `version` job alone is not done**, even though
that is the job whose whole purpose is the Version PR: the action picks its arm from **its own**
reading of the pending changesets, not from the job it is in, so a changeset landing on main between
the two jobs puts the publish job on the version arm. A publish job without the token would then open
a Version PR authored by `GITHUB_TOKEN`, which is the exact trap this credential exists to close. The
exposure is accepted and written down rather than traded for that risk. **What the split did remove
is the other credential**: the npm one, which is now an OIDC exchange that only the environment-held
job holds `id-token: write` to make.

**If the netrc fallback does not apply**, the push fails loudly and the run goes red with npm
untouched, because the publish arm does not push at all (`createGithubReleases: false` means the
action never pushes a tag; the version job's tag step makes it, through the API). The failure mode is a Version PR
that does not get opened, which is strictly better than one that opens and cannot be merged.

**Scope it narrowly.** All this job asks is: push a branch, open or update one pull request. As a
fine-grained PAT that is `Contents: read+write`, `Pull requests: read+write`, `Metadata: read`, on the
caller repos and nothing else. It does **not** need `Workflows: write`: the action commits with
`git add .`, and what `pnpm run version` changes is `package.json`, `CHANGELOG.md`, `.changeset/`,
and the `VERSION` constant `scripts/sync-version.mjs` rewrites in `src/index.ts` (`src/version.ts` in
`dicom`), none of which is under `.github/workflows/`. A classic PAT with `repo` is far wider
than what is needed here. **Do not reuse `DOCS_REPO_DISPATCH_TOKEN`**, which needs write on
`cosyte/docs` alone: one token serving both purposes is over-scoped for each of them.

**What does not change:** `setupGitUser` still hardcodes the version commit's git author to
`github-actions[bot]` whichever token is in play. Only the PR's author changes, to the token's owner.

**Unset, the workflow warns rather than fails.** The secret is optional and falls back to
`GITHUB_TOKEN`, which is exactly the old behavior, trap included. Failing closed would take every
caller's release pipeline down to protect against a state those repos are already in. The fallback is
announced in the run log, because a fix that silently is not applied is worse than no fix.

## The two pre-publish layers

**A gate that fires after an irreversible act cannot gate.** The install gate below is real and it
catches real defects, but it runs after `changeset publish`, so by the time it speaks the version is
on the registry and permanent. It can report; it cannot prevent. These two run in
`ci.yml`, on every pull request, before anything is published. They live in
[`scripts/prepublish-check.mjs`](scripts/prepublish-check.mjs), unit-tested with no network and no
npm in [`test/prepublish-check.test.mjs`](test/prepublish-check.test.mjs).

| Layer | Input | Default | What it does |
|---|---|---|---|
| **1: manifest** | `run-prepublish-manifest-lint` | **on** | Offline, no npm, no network. `dependencies` / `peerDependencies` / `optionalDependencies` must carry only specifiers a registry can resolve |
| **2: pack** | `run-prepublish-install` | **on** | `npm pack` the tree, install **that tarball** into a clean anonymous directory, load what it declares |

**Layer 1 is on by default because it was measured, not because it feels safe.** Run against all
thirteen callers on 2026-08-05 it produced **zero findings**, `transform` and `synth` included. The
`file:vendor/*.tgz` specifiers that survive in seven repos are all in `devDependencies`, which no
consumer ever installs and which the lint deliberately does not read. It is also the layer that would
have refused `@cosyte/cli@0.0.1`: that tree carried those specifiers in `dependencies` and
`optionalDependencies` at the moment it published, and every other gate read that same tree and passed
it.

**Layer 2 was off by default until 2026-08-05, because turning it on for thirteen repos is a policy
call, not a build.** The mechanism shipped finished and measured, and the flip was held for the call
rather than for more work. It was made on 2026-08-05 and **layer 2 is now on by default.**

The measurement that flip rests on, stated as the dated measurement it is: run against all thirteen
callers on **2026-08-05**, with the default allowance, against the live registry: **11 `pass`, 2
`blocked-peer` (`transform`, `synth`), 0 red.** Both `blocked-peer` results warn and exit 0, so the
flip reds nobody that day. It is not a standing guarantee: the registry is not ours, and a package
that resolves today can stop resolving tomorrow. Re-measure before quoting it forward.

**Nothing to adopt.** As of the flip no caller passes `run-prepublish-install`, and none passes
`expect-unpublished-deps` either, so every caller picks up layer 2 and the default allowance from
here with no change on its side. `transform` and `synth` included: `@cosyte/fhir` is the only
registry-absent dependency **name** either of them carries, and the default allowance already names
it. That is the whole of what the allowance has to cover for them, which is not the same claim as
nothing else being wrong with them. See `blocked-peer` below.

**The default allowance is empty since 2026-11-08.** `@cosyte/fhir` is on the registry now, so the
`@cosyte/fhir=blocked` default went stale as designed and every caller's gate printed a notice
saying so. The default names nothing, and a caller that does not pass the input needs no change.

A caller that cannot pay the cost (layer 2 is a full install per run and touches the network on
every pull request) opts **out**:

```yaml
jobs:
  ci:
    uses: cosyte/.github/.github/workflows/ci.yml@workflows-YYYY-MM-DD-COMMIT
    with:
      run-phi-scan: true
      run-prepublish-install: false # opt out of layer 2
```

Read what `blocked-peer` does and does not establish before treating those two as explained: it is
**less than "fully explained"**, and the gap is set out under [The verdicts](#the-verdicts) below.

### The declared allowance, and why its entries carry a kind

`expect-unpublished-deps` is the same input `release.yml` takes, in the same grammar. A repo names its
known-unpublished consumer dependencies and the gate asserts **exactly that set**: a named absence is
the expected state and warns, an absence nobody named still fails. Without it, layer 2 red
`transform` and `synth` for `@cosyte/fhir` until that package published, which
nobody could fix from those repos, and a permanently red gate is one people learn to ignore, which is the same failure as a step that
never runs. With an open-ended one you get a mute, which is worse than no gate because it reads as a
gate.

**`@cosyte/assets` and `@cosyte/docs` are `E404` on the registry exactly like `@cosyte/fhir` was, and
they are `private: true` on purpose.** A deliberate absence and an unexplained block must not share
words, so an entry carries a kind:

| Entry | Meaning | Excuses an install failure? |
|---|---|---|
| `name=blocked` | absent for a reason outside this repo's control, and **expected to clear**. `@cosyte/fhir` was one until it published; none is named by default now | **yes**, and it is self-clearing |
| `name=private` | absent **by design**, `private: true`, never going to clear | **no, anywhere.** A published package whose dependency will never exist is a permanent defect wearing the same 404 as a temporary one |
| `name` | untagged: the spelling `release.yml` shipped with in `#31` | **yes**, read as `blocked`, and reported as untagged in the step summary so it can be tightened |

**The two gates strip `=blocked` and only `=blocked`, and that asymmetry is load-bearing.**
`install-check.mjs` cannot fail closed on a typo (a red there misreports a permanent release), so
instead an unrecognized or `private` tag stays **attached** to the name, matches no dependency, and
excuses nothing. The first version stripped every tag, which is behavior-identical for `blocked` and
quietly taught the **post-publish** gate to excuse `private`: measured against the same facts,
`@cosyte/assets=private` gave `uninstallable` before and `blocked-peer` after. `install-check.mjs`
only ever observes packages that published, which is the one place `private` must never excuse
anything.

A **malformed** entry fails, unlike every other failure mode here, which is about the package. This
one is about the thing that *excuses* failures. An unknown kind, an empty name, and **one name
written twice with different kinds** all count: the argument for failing on a typo is that a typo
silently *narrowing* the allowance would be invisible, and de-duplicating on the name alone would
silently *widen* it instead, keeping whichever kind was written first.

### The verdicts

| Verdict | Layer | Exit | When |
|---|---|---|---|
| `pass` | both | 0 | nothing found |
| `not-published` | both | 0 | the manifest declares `private: true`, so there is no consumer install to simulate. Said out loud rather than reported as a pass over something never examined |
| `non-registry-specifier` | both | **1** | a consumer-facing specifier a registry cannot resolve. Deterministic, offline, **never excusable by the allowance** |
| `malformed-allowance` | both | **1** | `expect-unpublished-deps` does not parse |
| `not-built` | 2 | **1** | a declared entry point is absent from the **working tree**. This workflow's mistake, not the package's |
| `not-packed` | 2 | **1** | present on disk and **absent from the tarball**: `files` or `.npmignore` drops something the manifest declares |
| `tooling-in-tarball` | 2 | **1** | the tarball contains this gate's own checkout, so the measurement is contaminated |
| `blocked-peer` | 2 | 0 | uninstallable, and every dependency name the registry does not serve is declared `blocked`. **Not the same as "fully explained"**. See below |
| `inconclusive` | 2 | 0 | the install failed and the registry gave **no usable answer** for a dependency |
| `undeclared-absent-dependency` | 2 | **1** | an absent dependency the allowance does not account for |
| `uninstallable` | 2 | **1** | the install failed with every declared dependency present, or it installed and its entry points do not load |

**`blocked-peer` establishes less than "fully explained", and the gap is `PRE-EXISTING`: the
post-publish gate makes the same claim in the same words.** What is actually established is that every
dependency *name* the registry will not serve is declared. npm short-circuits: measured live, a
package carrying `"@cosyte/hl7": "^99.0.0"` (a range that will never resolve, permanently
uninstallable for every consumer) **plus** a declared blocked peer settles `blocked-peer` and exits
0, because npm gives up on the `@cosyte/fhir` 404 and never reports the second defect. A declared
absence therefore masks any other install failure behind it. Not fixed here: closing it means
installing with the blocked names excised, which is a different probe from the one a consumer runs.

**`not-built` and `not-packed` are two verdicts on purpose.** From the tarball alone, "you forgot to
build" and "your `files` field drops `dist`" are the same absence; from the tarball *and* the working
tree they are distinguishable, and only the second is a defect in the package. Collapsing them would
report a mistake in this workflow's step ordering as a packaging bug in every caller.

### It fails closed, which is the opposite of the gate below

`install-check.mjs` fails **open** on everything ambiguous and on any crash, because a red there
misreports a release that already happened and cannot be withdrawn. **The axis flips here.** Nothing
irreversible has happened, a red pull-request check costs a re-run, and a pre-publish gate that
swallowed its own crash would be a gate that is not there. So an unexpected throw exits non-zero.

**What does not flip is the treatment of a registry that will not answer.** A 503 on a dependency
packument is not evidence about this package, and reading it as one produces a check that reds on
weather. That stays three-valued and warns, exactly as it does post-publish.

### Two things measured while building it, both of which would have been red pull requests

- **`npm pack --json` does not guarantee that stdout is only JSON.** At `--loglevel error` in this
  org's own trees it emitted `[ERROR], Was not able to set git hooks. Error: ... EACCES ...` ahead of
  the document. `--ignore-scripts` does not stop `prepare`, and `prepare` runs on pack. "Slice from
  the first bracket" is the obvious fix and it is **wrong**: that prefix line starts with `[`. The
  parser scans every bracket, extracts a **balanced, string-aware** span rather than slicing to the
  end of the buffer, and takes the first document that names a tarball, so noise after the document
  and a prefix with no trailing newline are both survivable. This gate fails closed, so a parse
  failure here is a red pull request on a good package.
- **Layer 1 is stricter than reality for one shape, and it is default-ON, so it is stated here rather
  than left to be discovered.** It refuses `workspace:` and `catalog:`, which pnpm **rewrites to a
  real range at pack time**, so a working tree carrying one is not necessarily a defect the way a
  published manifest carrying one is. **A caller that is a pnpm workspace gets a false red.** Fix it
  when that happens, by reading the packed manifest rather than the working-tree one. Do not soften
  the rule, which is what makes it deterministic.
- **The layers run in their own job, not as steps in `checks`.** They need a checkout of this repo for
  the script, `actions/checkout` refuses a path outside `GITHUB_WORKSPACE`, and a second tree inside
  the caller's workspace is visible to `pnpm lint`, `pnpm format:check` and `pnpm phi-scan`.
  **`ccda`'s PHI scanner walks from the repo root.** Putting it in `checks` would have one gate
  seeding files inside another gate's scan roots. Belt and braces: layer 2 refuses a tarball that
  contains the tooling checkout (`tooling-in-tarball`) rather than trusting every caller's `files`
  field to keep it out.

## The release gates

`release.yml` runs four gates before anything can publish, and attaches an SBOM to every GitHub
release. **No full mutation run happens anywhere in `release.yml`**: one takes hours, so the release
reads the latest weekly result instead.

The gates are steps of the `version` job, after its `Verify` ladder, and run only on the run that owes
a publish. A gate that refuses fails `version`, and `release` `needs:` it and never opts back in after
a failure, so the refusal stops the publish before anyone is asked to approve it; `version` holds no
`id-token: write`, so nothing a gate runs can publish. A refused gate leaves the tag the version job
made, as a red `Verify` does: re-run the run's failed jobs once the cause is gone.

| Gate | Input | On by default | Skips, saying so by name, when |
|---|---|---|---|
| The latest weekly mutation result | `mutation-workflow` (default `weekly-mutation.yml`), `mutation-max-age-days` (default 8) | yes | the caller has no `.github/workflows/<mutation-workflow>` |
| The benchmarks and the scaling gate | `run-benchmarks`, with `bench-suites` and `bench-target` | no | `run-benchmarks` is off |
| The package checks on the packed tarball | `run-package-checks` (reads `expect-unpublished-deps`) | no | `run-package-checks` is off |
| The docs samples against the packed tarball | `run-tarball-samples`, with `docs-dir` (default `docs-content`) | no | `run-tarball-samples` is off, or the docs directory or its samples are absent |

- **Mutation** (`scripts/mutation-gate.mjs`). Reads, through the GitHub API with the automatic
  token at `actions: read` (which the `version` job already holds), the latest completed run of the
  caller's weekly mutation workflow on its default branch. It refuses when that run did not succeed
  or finished more than `mutation-max-age-days` ago, and when the workflow has no completed run on
  the default branch. It re-runs nothing. Whether the caller has the workflow is read from the
  checkout being released, not the API, so a token that cannot read workflows fails closed instead
  of reading as "no workflow". A result it cannot read fails closed.
- **Benchmarks.** Runs the caller's `test:perf` (the scaling gate from `@cosyte/test-utils/perf`),
  which must pass, then each bench suite (`bench-suites`, or every `bench/*.bench.mjs` and
  `bench/*.bench.ts`) with `cosyte-bench run --target <bench-target>` against the build, and checks
  each results file with `cosyte-bench check`. A suite that cannot measure fails; with no suite the
  scaling gate runs alone. The results are the `release-benchmarks` artifact. Turned on with no
  `test:perf` script, it fails and says so.
- **Package checks.** The two pre-publish layers `ci.yml`'s `prepublish` job runs, on the commit being
  released: the manifest names only specifiers a registry can resolve; then `npm pack`, every file
  the manifest declares (each `exports` target included) is in the tarball, it installs into a clean
  directory, and every entry point loads by name. That the types resolve for every `exports` entry
  is `pnpm attw` in `Verify`, which every caller runs on a packed tarball already.
- **Docs samples** (`scripts/tarball-samples.mjs`). Packs the tree with `npm pack`, installs that one
  tarball into a clean directory that resolves nothing else, and runs every TypeScript and JavaScript
  sample on the pages under `docs-dir` (the generated `api/` folder left out) there, importing the
  package by its published name. A `// =>` line is an assertion, a `throws` sample must throw, and a
  `no-run <reason>` sample is listed and not run. TypeScript runs with Node's type stripping and is not
  type-checked here; the library's own sample suite type-checks it. npm leaves out a peer that
  `peerDependenciesMeta` marks optional, so each one is installed in the same `npm install` as the
  tarball, by its `peerDependencies` range and with the same flags and registry; a range a registry
  cannot resolve refuses the input. A sample that imports anything else the manifest does not name
  still fails.
- **The SBOM** (`scripts/sbom.mjs`). A CycloneDX 1.5 JSON file, `sbom.cdx.json`, naming the package
  and every package in its installed production tree, with versions, purls and declared licenses.
  The `release` job writes it before the publish, so an SBOM that cannot be written stops the
  release, and `finalize` writes it from the release commit; `github-release.mjs` attaches it in the
  call that creates the release, since an immutable release takes no asset later. The same tree gives
  the same bytes, so a re-run finds the attached one the same. It is on for every caller.
- **Provenance.** Unchanged: the publish step asks npm for provenance on a public caller, and the
  `release` job holds `id-token: write`.

## The quality pages' current numbers

A library's docs carry two quality pages, `docs-content/testing-and-quality.md` and
`docs-content/performance.md`, and each ends in a `## Current numbers` section that holds only a
placeholder in the repository: a number typed on a page describes the code it was measured on, and
every later change leaves it describing older code. `release.yml` fills both sections at release,
from what that release's own run measured, in the checkout it packs the docs from, so the
`docs-content.tar.gz` attached to the GitHub release carries the numbers. Nothing is committed, and
nothing published to npm changes: the fill runs after the publish.

It is [`scripts/quality-numbers.mjs`](scripts/quality-numbers.mjs), in two halves:

- **`measure`**, the `version` job's step "Measure the numbers for the quality pages", after the four
  gates and on the same runs. It runs the caller's `test:coverage` once, where the package has that
  script, ended inside 15 minutes by `timeout` (840 seconds, then a kill 30 seconds later), and reads the coverage totals it leaves in
  `coverage/coverage-summary.json`; the floors in `quality-floor.json`; the weekly mutation run the
  mutation gate read (the gate writes it to `MUTATION_GATE_RECORD`); and the readings the benchmarks
  gate wrote, when `run-benchmarks` is on. It renders both sections there and hands them on as the
  `quality-numbers-b64` job output, as the release notes cross the job boundary.
- **`fill`**, in each step that cuts a GitHub release, just before the caller's `pack-docs-cmd`. It
  writes each section into its page under `docs-dir` (default `docs-content`), and only into a
  section that still holds the placeholder.

What each page says:

| Page | Holds | Left with its placeholder, saying why in the log, when |
|---|---|---|
| Testing and quality | coverage by lines, branches, functions and statements, with each floor beside it; the mutation floor and the weekly run the release read | no numbers reached the job, or they were measured at another commit or for another version |
| Performance | each bench suite's reading: per call, throughput, p50, p95 and p99, allocations and peak heap per case, what it could not measure, and the cold import | the same, or `run-benchmarks` is off, or no bench suite ran |

Every number carries the commit, the date, the run, the method and the machine it came from. A number
this run did not measure is left out and its reason written in its place: coverage when the package
has no `test:coverage` or the run failed, the mutation score always, since no mutation run is part of
a release (the page gives the floor and the weekly run instead). A floor is written as a floor.
`finalize` cuts a release in a later run than the one that published the version, measures nothing
and carries nothing over, so its pages keep their placeholders.

**Neither half can fail a release.** No step uses `continue-on-error`; instead every command that can
fail is caught. The coverage run's exit status is recorded, not raised; a failed `measure` or `fill`
prints a warning; a page or a `docs-content/` that is not there is named in the log and passed over.
A caller whose own `pack-docs-cmd` fills a section still finds the placeholder on any page this left
alone; where both fill one, this one has written it first.

## Direct publishing, and staging on request

**A version is permanent the instant it is published.** npm's own policy is that registry data is
immutable and that `package@version`, once used, can never be used again, an unpublish included. Every
gate above this line exists because of that sentence, and all of them run *before* the tarball
exists.

**By default, every release publishes directly and is live when its run ends.** The `release` job
hands `changesets/action` the caller's own `pnpm run release`, the version reaches the registry with
provenance, and the GitHub release, the docs dispatch and the post-publish install gate follow in the
same run. Nobody is asked to promote anything: merging the Version PR, confirmed by the caller's
`release` environment, is the decision to release. The arm is the `publish-mode` input, and a caller
that passes nothing gets `direct`:

| `publish-mode` | A package already on npm | A package never published |
|---|---|---|
| `direct` (the default) | published directly, live when the run ends | published directly |
| `staged` | **staged** for a maintainer to promote with 2FA (below) | published directly, with a warning: npm cannot stage a brand-new package |
| anything else, the empty string included | refused before anything is packed | refused before anything is packed |

On the direct arm, [`scripts/publish-floor.mjs`](scripts/publish-floor.mjs) still identifies the tool
that will publish and reads its version, and refuses if it cannot. It owes no staging floor and does
not ask the registry anything, because neither would change the arm. It does owe the
trusted-publishing floor below, on both arms, because that is how every publish authenticates.

### How a release authenticates to npm

**Through npm trusted publishing (OIDC), on both arms, with no npm token anywhere.** The `release`
job holds `id-token: write`. The tool that talks to the registry asks GitHub for the job's OIDC token,
exchanges it at npm for a short-lived token that can publish or stage that one package, and keeps it
in memory. Nothing in `release.yml` declares, reads or hands on an npm secret, and the publish step
gets no `~/.npmrc`: `changesets/action` writes one only when it is handed a token. Read on 2026-10-19
at [Trusted publishing for npm packages](https://docs.npmjs.com/trusted-publishers) unless another
source is named:

- **The tool has to be able to make the exchange.** "Trusted publishing requires npm CLI version
  11.5.1 or later and Node version 22.14.0 or higher." The floor gate checks the tool that will make
  it, on both arms, before anything is packed, and prints that tool and its version:

  | The caller's publish tool | Who makes the exchange | Floor that binds |
  |---|---|---|
  | pnpm 11 and later | pnpm, natively | **pnpm 11.0.0** |
  | pnpm 10 and earlier | the npm CLI, by delegation | **npm 11.5.1 and Node 22.14.0** |
  | npm | the npm CLI | **npm 11.5.1 and Node 22.14.0** |

  pnpm 10.0.0 and 10.34.5 have no OIDC code of their own, and neither needs
  any: `pnpm publish` packs the tarball and then runs `npm publish --ignore-scripts <tarball>` with its
  whole environment ([`publish.ts` at v10.34.5](https://github.com/pnpm/pnpm/blob/v10.34.5/releasing/plugin-commands-publishing/src/publish.ts#L278),
  [at v10.0.0](https://github.com/pnpm/pnpm/blob/v10.0.0/releasing/plugin-commands-publishing/src/publish.ts#L246)),
  and npm 11.5.1 makes the exchange for a tarball as for a directory
  ([`publish.js` at v11.5.1](https://github.com/npm/cli/blob/v11.5.1/lib/commands/publish.js#L141)).
  The `release` job runs Node 24, whose bundled npm (11.16.0 and later from Node 24.18.0) clears that
  floor. `npm stage publish` makes the same call
  ([at v11.15.0](https://github.com/npm/cli/blob/v11.15.0/lib/commands/publish.js#L145)), and so do
  pnpm 11's native publish and `pnpm stage publish`
  ([v11.0.0](https://github.com/pnpm/pnpm/blob/v11.0.0/releasing/commands/src/publish/publishPackedPkg.ts#L115),
  [v11.3.0](https://github.com/pnpm/pnpm/blob/v11.3.0/releasing/commands/src/publish/publishPackedPkg.ts#L195)).
  Those sources were read on 2026-10-19 too.
- **npm checks the calling workflow, so the entry names the caller.** For a reusable workflow,
  "validation checks the calling workflow's name instead of the workflow that actually contains the
  publish command", and "The `id-token: write` permission must also be given to both parent and child
  workflows". Every caller's calling job already grants it. **Each package's trusted-publisher entry
  names the package's own repository and `release.yml`, never `cosyte/.github`.**
- **Provenance is automatic.** npm generates it "by default" after an exchange from a public
  repository. The publish step's `NPM_CONFIG_PROVENANCE` says the same out loud, and says false for a
  private caller.
- **GitHub-hosted runners only.** "Trusted publishing currently supports only cloud-hosted runners."
  Every job here runs on `ubuntu-latest`.

**The owner's one-time steps, on npmjs.com, with 2FA.** Nothing here can do them, and nothing here
should:

1. For each package, add a GitHub Actions trusted publisher in its settings: organization `cosyte`,
   the package's own repository (`hl7` for `@cosyte/hl7`), workflow filename `release.yml`. The
   environment name is optional; `release` is the environment of the job that publishes, if npm
   should check that too.
2. **Allow direct publishing on the entry** while the caller takes the default direct arm. An entry
   created after 2026-09-03 is "automatically set to allow `npm stage publish`", and only that. A
   caller with `publish-mode: staged` does not need the switch.
3. **Release within 48 hours of creating the entry.** An unused entry will "expire 48 hours after
   creation and can no longer authorize publishing", and its first successful publish validates it
   for good ([GitHub changelog, 2026-10-02](https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire/)).
   Recreating one starts a new window.
4. Delete the caller's old `NPM_TOKEN` secret, and revoke the token on npmjs.com, once that package
   has published through its entry. `release.yml` no longer reads it.

A release of a package with no entry, an expired entry, or a stage-only entry on the direct arm fails
at the publish step with npm's own refusal, after the floor gate and the verify ladder, and nothing is
published.

### Why there is no token any more

npm: "The ability to publish new package versions directly with a granular access token will be
removed in January 2027" ([About access tokens](https://docs.npmjs.com/about-access-tokens)), and
"You should move automated publishing to trusted publishing (OIDC) or staged publishing"
([GitHub changelog, 2026-07-31](https://github.blog/changelog/2026-07-31-restricting-npm-bypass-2fa-granular-access-tokens/)).
Until 2026-10-19 this workflow published with an `NPM_TOKEN` secret: a granular token with "Bypass
2FA" set and a 90-day cap, written to `~/.npmrc` in plaintext by the publish step. Trusted publishing
removes that long-lived credential. **What it moves rather than removes is under
[What it does not narrow](#what-it-does-not-narrow)**: the job's OIDC request token can mint a publish
token from any step of the `release` job.

### Staging, on request

With `publish-mode: staged`, a version of a package that **already exists on the registry** is
submitted to npm's staging area instead of being promoted to it. Staging adds the one thing none of
the gates above could: a reversible moment *after* the tarball exists. The version is uploaded, it is
inspectable, and **no consumer can resolve it**: `npm view <package> versions` does not list it and an
ordinary install will not find it. It becomes real only when a maintainer approves it, by hand, with
2FA: "You will be prompted for 2FA verification whether you approve the package in the CLI or on
npmjs.com" ([Staged publishing](https://docs.npmjs.com/staged-publishing), last edited 2026-09-29,
read 2026-10-08). And it is chosen per publish command: "Instead of publishing directly with `npm
publish`, you can submit packages to a staging area with `npm stage publish`" (same page), which is
what lets this workflow choose it per caller. The rest of this section, down to the post-publish
install gate, is about that arm.

### What staging changes for a maintainer

Where a direct release run ends with "published", a staged one ends with a job summary saying a
version is staged and waiting, and then **waits with you**: its `release` job stays in progress for
up to `promotion-window-minutes` (default 120) while it watches the registry, so that a promotion in the
same sitting gets its GitHub release and docs rebuild from the same run. That is the wait, not a hang.
**Nothing chases you** either way: an unapproved stage is not a pending task somewhere, it is simply a
version that never happened. Walk away and the live registry keeps exactly the versions it already
had, and the run ends green saying so.

```bash
pnpm stage list @cosyte/hl7          # find it (the run prints its stage id when the tool prints one)
pnpm stage view <stage-id>           # what the registry would serve
pnpm stage download <stage-id>       # the exact bytes, to open locally
pnpm stage approve <stage-id>        # promote it. Prompts for 2FA
```

Substitute `npm` for `pnpm` if your repository publishes through the npm CLI; the run's own output
names which one it used. The npmjs.com **Staged Packages** tab does the same four things.

**CI never approves and never rejects, and that is the design rather than a gap.** npm prompts for
2FA "whether you approve the package in the CLI or on npmjs.com", and this pipeline has no second
factor. Staging is the part a machine may do; deciding is the part it may not. `release.yml` has no
step that promotes or discards a staged version, and `test/staged-publish.test.mjs` asserts that by
running the real script against a fake tool and reading back every argument vector it was handed.

### A first publish is still a one-way door, and the run says so

npm: the package "**already exists** on the npm registry - you cannot stage a brand-new package". So
a package that has never published takes the direct path unchanged and the run raises a **warning**
naming the reason. That is not a degradation to work around; it is the one release of each package
that genuinely cannot be reviewed this way, and it is worth knowing which one it was.

If the registry will not say **whether** the package exists, the run **fails**. Guessing "never
published" there takes the direct arm and burns a version number permanently; guessing the other way
costs a re-run.

### There is no single floor, and a caller below its own one now reds

[`scripts/publish-floor.mjs`](scripts/publish-floor.mjs) resolves which tool will perform *this*
caller's publish and compares **that** tool against **its** floor, before anything is packed:

| The caller's publish tool | Who actually publishes | Floor that binds |
|---|---|---|
| pnpm 11 and later | pnpm, natively | **pnpm 11.3.0** (`pnpm stage`, added in v11.3.0) |
| pnpm 10 and earlier | the npm CLI, by delegation | **npm 11.15.0 and Node 22.14.0** |
| npm | the npm CLI | **npm 11.15.0 and Node 22.14.0** |

**The obvious implementation is wrong and this is why the table exists.** Asserting `npm --version
>= 11.15.0` and stopping reasons from a call chain that no longer exists: since pnpm 11, `pnpm
publish` is implemented natively and does not delegate to the npm CLI, so on a pnpm-11 caller the npm
bundled with Node governs nothing about the publish. Node 22 bundles npm 10.9.8, which clears neither
npm floor, so that implementation would red every pnpm-11 release in this org for a binary that is
not on their publish path. `test/publish-floor.test.mjs` carries that defect as a named test.

**If a staged release run fails with "the publish path is below its staged-publishing floor", the fix
is in your repository, not this one.** The direct arm owes no staging floor; it owes the lower
trusted-publishing floor under [How a release authenticates to npm](#how-a-release-authenticates-to-npm).
The refusal names the version it found and the floor it needs.
The `release` job itself runs on Node 24, whose bundled npm (11.16.0 and later from Node 24.18.0) clears
the npm floor, so a pnpm-10 caller normally meets it without a change.
Either raise your `packageManager` pin to pnpm 11.3.0 or later, which is a one-line change and needs
nothing else, or move to a Node whose bundled npm is 11.15.0 or later. Nothing here can make that
change for you and nothing here should: a reusable workflow that edited its callers' toolchains would
be a worse problem than the one it solved.

**Every unknown is a refusal.** A tool nobody can name, a tool whose version will not parse, a
registry that answers 503: each fails the run before anything is packed rather than assuming a floor
is met. That is the opposite of the post-publish install gate below, and the difference is the clock.
Here nothing irreversible has happened and a red costs a re-run.

### What a staged run does NOT do

`staged-publish.mjs` never prints the `New tag:` marker `changesets/action` scans stdout for, and the
three steps that key off `steps.changesets.outputs.published` additionally carry an explicit
`mode != 'staged'`. So while a staged version is unpromoted it gets **no GitHub release**, **no docs
rebuild dispatch**, and is **not fed to the post-publish install gate**. Announcing a release for a
version nobody can install would be a lie on a public surface, and the install gate would spend its
whole 540s budget proving an absence that is expected.

### When a maintainer promotes it

**The tag, the GitHub release and the docs dispatch follow the promotion, whenever it comes, with
nobody doing them by hand.** Nothing a maintainer does on npmjs.com reaches back into this pipeline,
so the pipeline asks the public registry itself, anonymously, from two places
([`scripts/promotion.mjs`](scripts/promotion.mjs)):

- **In the run that staged it.** After the "STAGED, not published" report, the `release` job polls
  the registry every 30 seconds for up to `promotion-window-minutes` (default **120**, clamped to
  0..240). If the version appears, the run cuts the same GitHub release the direct arm cuts: the same
  asserted notes, the same pack-docs assets, at the `v<version>` tag the version job made on the run's
  commit, and the same dispatch to `cosyte/docs`. If it does not, the run still ends **green**, and its
  summary and a warning say plainly that the version is **staged, not live**, with no release or
  dispatch yet.
- **In any later run.** A version promoted after the window is, from the next push to the default
  branch, tagged on its version commit, live by npm, and without a GitHub release. The version job
  sees that before anything else happens: there is nothing left to publish, so `is-release` is
  `false`, the environment-held `release` job never starts and nobody is asked to approve a stage npm
  would refuse. The `finalize` job then checks out **the commit that released the version**, derives
  the notes there with the same gate, builds the assets there, and creates the release at the tag on
  that commit, with `--verify-tag` and no target. It holds no environment and no npm credential, because the irreversible act already
  happened when the maintainer promoted the version with 2FA. When nothing is owed, it is simply
  skipped.

All three release-creating sites run one script,
[`scripts/github-release.mjs`](scripts/github-release.mjs), and the two that follow a promotion ask
the registry once more immediately before they write anything, so **no release is ever created for a
version the registry does not serve**. Nothing on either path promotes, approves, discards or
publishes.

**A re-run is safe against an immutable release.** With release immutability on, GitHub refuses to
modify or delete an asset of a published release, though its title and notes stay editable
([immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)).
So when the release already exists, the script edits its body and compares each asset it built with
the one the release carries, and never passes `--clobber`:

- **the same content is left as it is**, including a tarball packed at another time from the same
  files, whose bytes differ only in the timestamps `tar -czf` and gzip record;
- **different content fails the run**, naming the first path that differs, because the attached asset
  cannot be replaced and a release whose docs differ from its own commit's is a defect to look at;
- **only an asset the release does not carry yet is uploaded**, and an immutable release refuses that
  too, with a message that says so.

`test/github-release.test.mjs` packs real tarballs twice to prove the comparison, and runs a re-run
end to end against a fake `gh` that serves the attached assets.

**Which version, and why only that one.** The candidate is the version the default branch's
`package.json` declares, when the notes gate already calls it a pending release. That is the one
version this pipeline would otherwise try to publish from that commit, so it is exactly the version
whose `release` job has to be withheld once npm serves it. npm's `latest` dist-tag was the
alternative and is not used: it can name a version this repository's history never released, and it
says nothing about which commit to tag.

**Store `DOCS_REPO_DISPATCH_TOKEN` as a repository or organization secret.** `finalize` references no
environment, so a token stored only on the `release` environment reads empty there, and the dispatch
then takes its loud "Docs rebuild not triggered" branch instead of telling `cosyte/docs`.

**And there is no fallback.** If staging fails for any reason the run fails with the registry
untouched. A direct publish is permanent, and a failed staging is not evidence that publishing is
what was wanted. That is the one hazard this feature could add and it is the reason the script has a
single argument vector it is able to build.

### Known limits, stated rather than discovered

- **A re-run of the version commit's run stages an unpromoted version again.** The version is
  tagged before the stage, and later pushes never publish it, because only the version commit's own
  run does: they report it as staged and waiting, or never published, with the command that re-runs
  that run. Re-running it while the version is unpromoted stages it a second time. Re-staging is
  harmless (nothing reaches the live registry either time) but you may find two stage entries for one
  version. Approve one. Once one is approved, the next push finalizes it.
- **Only the version `package.json` declares is finalized.** A version promoted late **and**
  overtaken by a newer version commit before any run caught up is no longer that version, so nothing
  here finalizes it. That needs two releases in flight at once, and it is left to a human rather than
  guessed at.
- **A dist-tag other than `latest` is not carried through.** `changeset publish` derives `--tag` from
  prerelease state; the staged path does not, and stages at the default. No caller of this workflow
  uses prereleases today. Fix it here if one starts to.

## Why the tag comes before the publish

**What stranded `@cosyte/transform@0.1.4`, twice, on 2026-11-08.** The version commit merged, its run
published `0.1.4` to npm, and the release step then asked for the GitHub release with
`gh release create v0.1.4 --target <version commit>`, which also makes the tag. A pull request that
changed two workflow files had merged to `main` in the four minutes between. GitHub refused the call
with `HTTP 403: Resource not accessible by integration`. The next run's `finalize` job made the same
call and got the same 403, and every later run would have: the version was on npm, and no run could
tag it or release it. The tag and the release were made by hand. Two lines in those logs read like
the cause and are not: "No release notes arrived from the version job" and "Checked out ..., but the
release commit is ..." are the steps' own scripts, echoed by the runner, and both checks passed.

**The rule, measured on 2026-11-08** in a scratch repository with release immutability on, with a
`GITHUB_TOKEN` holding `contents: write`, after one commit that changed a workflow file:

| what the token asked for | answer |
|---|---|
| a new tag through `POST git/refs`, at the commit before that change | 403 |
| a new tag at an older commit whose workflow files equal the default branch's | 201 |
| a new tag through `POST releases` with `target_commitish` (`gh release create --target`) | 403 |
| a release at an **existing** tag on that commit, `target_commitish` sent | 403 |
| a release at that existing tag, no `target_commitish` (`gh release create --verify-tag`), with an asset | 201: published, immutable, the asset attached |
| the title and body of that release, edited | 200 |
| a draft created before the change, published after it | 200, and published as an immutable release named `untagged-...` with **no tag** |

So it is not the age of the commit: it is that its `.github/workflows/` differ from the default
branch's. A `GITHUB_TOKEN` needs the `workflows` permission to make a ref there, and no
`permissions:` key can grant it. Once a workflow change lands on the default branch after a version
commit, nothing holding that token can tag the version commit, ever.

**What the pipeline does now** ([`scripts/release-tag.mjs`](scripts/release-tag.mjs)):

1. **The `version` job tags the version commit once `Verify` and the pre-publish gates have
   passed**, before the approval and the publish. `is-release` is withheld unless `v<version>` is on
   that commit when the step ends. A version npm already serves has nothing left to gate, so its tag
   for `finalize` is made straight after the notes gate, before `pnpm install`, and `finalize` is
   withheld the same way.
2. **Every GitHub release is created at that existing tag**, direct, promoted and `finalize` alike,
   with `--verify-tag` and no `--target`, after `github-release.mjs` reads through the API that the
   tag points at the commit the run released. GitHub allows that whatever the default branch has
   become since.
3. **Only the version commit's own run publishes.** A run on a later commit used to publish a version
   whose own run had stopped short, from its own tree, so the tarball could carry commits the notes
   never described and npm's provenance named a commit the version was not cut from. The notes gate
   now withholds the publish on any other commit, and the `promoted` step reports what is owed, with
   the command that re-runs the version commit's run.
4. **If GitHub refuses the tag anyway**, because a workflow change merged while `Verify` and the
   gates ran, nothing is published. The `version` job ends red, after the Version PR step, naming the
   workflow files that changed and the one command that makes the tag with a maintainer's own
   credentials.

**What the tag means now.** It marks the version commit of a release in progress, and it can exist
before npm serves the version. The notes gate looks past it on the tagged version commit itself, so
a re-run after a failed publish can still publish; on every other commit it reads as it always did,
not this run's to publish. Whether a tagged version shipped is asked of its GitHub release, which is
one request on an ordinary push, and, when that is missing, of the registry.

**When a run says "Release not tagged".** Run the command it prints,
`gh api repos/<owner>/<repo>/git/refs -f ref=refs/tags/v<version> -f sha=<version commit>`, with your
own `gh` login, which carries the `workflow` scope, then `gh run rerun <run id> --failed`. The re-run finds the
tag on the version commit and publishes, or finalizes, from there. If the tag points at another
commit, the run says so and changes nothing: delete or move that tag by hand first.

**A release the old pipeline stranded** (on npm, no tag, no release) ends the same way: a later run's
version job reports the refused tag and the command, and after it a re-run's `finalize` creates the
release at the tag.

**Why the tag waits for the gates.** Until 2026-11-29 the tag step ran straight after the notes
gate, seconds after the merge. That kept the window for a refused tag as small as it could be, and
it left a `v<version>` tag behind every time a gate then refused: `@cosyte/x12` 0.1.18 stopped in
`Verify` and `@cosyte/synth` 0.1.15 in the docs samples gate, each tagged and never published. The
pipeline never deletes or moves a `v<version>` tag, and the owner decides whether one goes, so each
stayed, and the next release took the next version. Moving the tag after the publish would undo the
fix above, so it moved only as far as the end of the gates. The two failures it trades between:

| | tag straight after the notes gate | tag after the pre-publish gates |
|---|---|---|
| a gate refuses | a tag stays on a version never published | no tag; re-run, or revert the version commit and propose the version again |
| a workflow change merges first | refused only if it lands in the seconds before the tag | refused if it lands while `Verify` and the gates run, minutes |
| GitHub refuses the tag | nothing published, red run, the command to make the tag | the same |

A refused tag is a red run and one command that makes a tag; a stale tag needs the owner to remove
it, or stays for good. So the tag is made after the gates.

**What it costs, stated.** A tag can still exist for a version that never ships, when the run stops
after the tag: a release whose approval is rejected, whose publish job stops before npm (its own
`Verify`, the publish-path floor, a registry refusal), or whose version commit also carried a pending
changeset (Changesets then takes its version arm and opens the next Version PR instead of
publishing). Until the version `package.json` declares moves on, each later run reports it as owed
its publish, with the command that re-runs the version commit's run and the one that deletes the
tag. And a version whose own run cannot be re-run any more (GitHub keeps re-runs for 30 days) is
released as the next version, through a new changeset, rather than from a later commit.

`test/release-tag.test.mjs` reproduces both failures against a fake GitHub that enforces exactly the
measured rule, reading each commit's workflow tree out of a real git repository, and drives the real
scripts and the real `release.yml` expressions through it. The old calls are refused once `main`
moves. With the fix, `main` moving between the version job and the release, or between the release
and a later run's `finalize`, still ends with the release at the tag on the version commit, and
`main` moving before the tag can be made publishes nothing and says what to run.

## The post-publish install gate

**Nothing in this pipeline had ever installed what it published.** Every other gate reads the working
tree or a locally packed tarball, where the monorepo's own resolution is in scope and every sibling is
a directory on disk. None of them asks the question a consumer asks: take the name and the version,
from the registry, in a directory that knows nothing, and install.

A manifest can be valid locally and meaningless remotely, and this org has shipped that three times:

| Package | What the registry serves | What a consumer gets |
|---|---|---|
| `@cosyte/cli` `0.0.1` and `0.0.2` | four `file:vendor/*.tgz` dependencies plus six more in `optionalDependencies` | `ENOENT` on `node_modules/@cosyte/cli/vendor/cosyte-fhir-0.0.0.tgz`. Both versions are permanent and stay broken forever |
| `@cosyte/transform` `0.0.5` | a required peer on `@cosyte/fhir` | `E404`, because `@cosyte/fhir` was not on the registry then |
| `@cosyte/synth` `0.0.6` | the same peer, marked **optional** in `peerDependenciesMeta` | `ERESOLVE`. An optional peer whose packument 404s still fails the tree. **Optionality is not protection** |

[`scripts/install-check.mjs`](scripts/install-check.mjs) closes it, unit-tested in
[`test/install-check.test.mjs`](test/install-check.test.mjs) with no network and no npm, against
fixtures transcribed from the live registry. Run it by hand against anything published:

```bash
node scripts/install-check.mjs --package @cosyte/hl7 --version 0.0.7
node scripts/install-check.mjs --package @cosyte/cli --version 0.0.1 --expect-unpublished-deps "@cosyte/fhir"
```

### Clean means anonymous, not merely empty

The probe directory sits under `RUNNER_TEMP`, which is not a parent of the workspace, so npm's upward
walk finds no sibling `node_modules`. It gets its own `package.json` so the walk stops there, its own
cache so nothing is served warm, and **empty user and global npmrc files** so the install is exactly
what an anonymous outsider gets. That last one is not cosmetic: `setup-node` wrote an `_authToken`
into the job's npmrc while the publish used a token, any npmrc can carry one, and installing with it
would mask a package accidentally published private.

**The whole `npm_config_*` namespace is stripped from the inherited environment, in both cases.** An
earlier version set only the lowercase `npm_config_userconfig`, and `actions/setup-node` exports the
**uppercase** `NPM_CONFIG_USERCONFIG` job-wide, which **wins in both insertion orders** (measured on
npm 10.9.8). So the probe was loading the job's authenticated npmrc while claiming to be anonymous. It
was benign only by accident of a second line blanking `NODE_AUTH_TOKEN`, and that accident was one
edit away from arming: the `setup-node` comment in `release.yml` then told a future maintainer to set
`NODE_AUTH_TOKEN` at job level if a `scope:` input was ever added. The publish has since moved to
trusted publishing and that step writes no npmrc, but the next job npmrc is one input away. Stripping
the namespace rather than
overriding the two names known to matter is the difference between defending against a list and
defending against the mechanism.

**That environment is the *install* child's, and only its.** The entry probe's child gets a different
and stricter one, `probeChildEnv`, because with `--ignore-scripts` the install runs npm and nothing
else while the probe runs third-party module-init code. Why that one is an allow-list where this one
is a namespace deny is in [What it does not narrow](#what-it-does-not-narrow), which owns it.

Two npm behaviors that each cost a measurement, recorded so they are not rediscovered:

- Pointing `NPM_CONFIG_USERCONFIG` and `NPM_CONFIG_GLOBALCONFIG` at the **same file** makes npm abort
  with `double-loading config ... as "global", previously loaded as "user"`. They must be two files.
- **`npm install` has no stable failure exit code.** `@cosyte/cli@0.0.1` exits **254** where
  `transform` and `synth` exit **1**. Only zero versus non-zero is load-bearing anywhere in the script.

### The verdicts

| Verdict | Exit | When |
|---|---|---|
| `pass` | 0 | installed from the registry into a clean anonymous directory, and everything it declares loads |
| `non-registry-specifier` | **1** | the manifest **the registry serves** carries a specifier that cannot resolve from a registry. Deterministic, offline, no retry, and **never excusable by the allowance** |
| `uninstallable` | **1** | a clean install failed, the budget is spent, the registry **answered** for every dependency declared, and the allowance still does not explain it; or it installed and its declared entry points do not load |
| `blocked-peer` | 0 | uninstallable, and **fully** explained by dependencies declared in `expect-unpublished-deps` |
| `not-propagated` | 0 | the registry never served the version within the budget |
| `inconclusive` | 0 | the install failed and the registry gave **no usable answer** for a dependency, so the failure cannot be attributed |
| `deadline-exceeded` | 0 | the gate ran out of its own time budget before settling a verdict, so nothing is asserted either way |

The specifier lint is evaluated **first and independently of the install**, and that ordering is the
point rather than a detail. `@cosyte/cli@0.0.1` has both `file:` specifiers **and** a genuinely blocked
`@cosyte/fhir`. Classified after the install, the allowance would have excused a package that is broken
for a completely different and permanent reason.

### Why it can fail the run, when the docs dispatch one line above cannot

The dispatch was deliberately changed to warn, "because by then npm has published permanently and the
release exists, so a red conclusion misreports the artifact and invites a re-run of a job that already
published". That reasoning is right and **it does not reach this gate**:

1. **A failed dispatch meant the artifact was fine** and only a notification was missing. A positive
   finding here means the artifact **itself** is defective: published, permanent, uninstallable. A red
   conclusion is then the most accurate statement available about that release, not a misreport of it.
   The two cases sit on opposite sides of the single axis the precedent turns on.
2. **The dispatch has a backstop and this has none.** `cosyte/docs` rebuilds on any push to its main
   and re-reads every package's latest release, so one later rebuild covers every missed dispatch.
   Nothing anywhere re-checks installability. `@cosyte/cli@0.0.1` was found by a human doing an
   unrelated README sweep days later, and `0.0.2` shipped carrying the identical defect in between.
3. **"Invites a re-run" does not carry the same cost here.** `changeset publish` queries npm and skips
   a version already on the registry, so a re-run cannot double-publish, **unconditionally**. A second
   mechanism usually also applies, that a re-run's version job finds the version live on npm and
   withholds the publish job, but it is **not** unconditional: a registry that does not answer reads
   as not live, and the run goes on to a publish that `changeset publish` then declines. The property
   holds once always, and twice in the ordinary case.

**The sticky-issue route was the preferred design and is not available.** Opening an issue needs
`issues: write`, and a called workflow's token can only be equal to or more restrictive than the
caller's. No caller grants it, so requesting it would be an escalation and GitHub rejects the whole
workflow at startup, one second, no jobs, no logs, for **every caller at once**. The menu is
therefore exactly {warn, fail}, and a warning on a green run notifies nobody. `release.yml` already
writes that residual down for the dispatch and accepts it there **only** because a backstop exists.

That mechanism is the same one behind [the caller-side `actions: read`
grant](#the-caller-side-grant-and-it-is-a-prerequisite) the release-environment gate needs. The
difference is not technical, it is that somebody decided to pay for one and not the other:
`actions: read` is a **read** that proves the reviewer gate standing in front of a permanent publish,
and the grant is a one-line change in each calling job. `issues: write` is a write that buys a
notifier. Adding a fourth key to `release.yml`'s `permissions:` block is that same decision again,
and `test/install-check.test.mjs` pins the set whole so it cannot be made by accident.

### Fail-closed on proof, fail-open on ambiguity

This runs in the shared pipeline for every package that calls it, so a bug in it must not be able
to red a correct release. It exits non-zero only on a **positive determination**. A network fault, a
5xx, a rate limit, a malformed response, an npm crash, a timed-out install, and any unexpected throw
anywhere in the script all warn and exit 0.

### The gate owns its own clock, and that is not the step's timeout

`timeout-minutes` on the step is a **failure**: GitHub kills the step and the run goes red. The gate's
own deadline is a **warning**: it stops, says it ran out of time, and exits 0. If the step's timeout
were the only bound, a slow or erroring registry would red a correct, permanent release *through the
very bound added to protect it*.

That is not hypothetical. Measured against a dependency packument returning 503, a **single**
`npm install` took **211 seconds**, because npm retries a 5xx internally before giving up; eight
attempts of that is roughly thirty minutes. So the gate carries `--deadline-ms` (default 540s), and an
attempt is only **started** if its whole install could still finish inside it. Checking merely that the
deadline had not yet passed would let a 180s install begin one second before it and overrun.

**Every registry fetch is bounded too, because `globalThis.fetch` is not.** Node's fetch has no
default request timeout; measured in this gate against a socket that accepts and never answers, a
single unbounded fetch stalls **300.8 seconds**. Since the deadline is only checked *between*
attempts, one attempt holding several stalled fetches could run past the step's `timeout-minutes`
without the guard ever getting a turn. Requests now carry `AbortSignal.timeout` (30s default), and the
dependency sweep, whose length is set by the package rather than by this file (`@cosyte/cli` declares
ten), checks the deadline on each iteration and calls anything it did not reach **unknown**, never
present.

Against a black-hole registry (accepts, never answers) at the **shipped defaults**, the gate exits **0**
with `not-propagated` after **345s**, which is `8 x (30s fetch + 15s wait) - 15s`. An earlier draft of
this paragraph claimed "about two seconds", which was measured at non-default flags and was wrong by two
orders of magnitude at the defaults it was printed next to. The safety property is the same either way,
which is exactly why the number went unchecked: **state the flags with the measurement, or do not state
the measurement.**

The layering: fetch 30s, install 180s, gate deadline 540s, step `timeout-minutes: 15`.

**Write the worst case down before you change any of those numbers.** The deadline admits an attempt
while elapsed is at most 360s, and an admitted attempt then costs at most 3 fetches (90s) plus the
install (180s) plus two entry probes (120s), so **750s against the 900s step bound**. That is a 150s
margin, and **the entry probes run after the deadline check and are never re-checked against it**, so a
third probe or any raised inner bound spends it. Reaching the step's `timeout-minutes` is a killed step,
which is a red run on a publish that already happened: the outermost bound is a backstop that should
never fire. A killed install is
fed back into the retry ladder as an ordinary failure, never as a verdict, and the deadline yields
`deadline-exceeded`, which asserts nothing about the package either way. The one thing the deadline
does **not** launder is a `non-registry-specifier` finding: that lint is offline and complete however
little time was left, so a permanently broken publish still fails.

### The retry wraps the whole attempt, not just our own name

npm's registry is eventually consistent, so an install fired immediately after a publish can 404 a
package that is genuinely there. The naive fix is to poll until our own version resolves, then install
once. That is not enough here, because **this org publishes in waves**: ten packages landed
near-simultaneously on 2026-08-02, and in a wave a package's sibling may have been published seconds
ago and be just as unpropagated. Retrying only on our own name would read a propagating sibling as a
permanently missing dependency and red a correct release.

So the retry wraps the entire attempt, and **every failure the allowance has not already settled spends
the whole budget** before a verdict is taken. Only a failure the allowance fully explains skips it,
because the allowance is a statement that the absence is standing rather than transient.

> **This was wrong in the first implementation and a refuter caught it.** The retry fired *only* when
> an absent dependency was undeclared, so an install failure with **nothing** missing returned
> `uninstallable` on attempt one with the budget untouched. "Nothing missing" is **vacuously true for
> the six packages that declare no consumer dependencies at all**, so for them ordinary propagation lag
> went straight to a red on a permanent release.

What distinguishes "not propagated yet" from "genuinely uninstallable" is not a message, it is **which
oracle is still failing at the end**. The oracles are plain registry HTTP, not `npm view`: a packument
`GET`, a version-manifest `GET`, and a `HEAD` on `dist.tarball`. **All three are asked, and the
packument is not redundant with the version document.** They are separate objects with independent
propagation, and the packument is the one npm resolves a version from, so there is a real window in
which the version document and the tarball are live and the packument still tops out at the previous
version. Believing the version document alone declared a correct release uninstallable.

### There is no safe boolean for "does this dependency exist"

Asking the registry whether a dependency is published has **three** answers, not two, and collapsing
them is what turns a gate into a flake. On a 503:

- reading it as **present** eliminates the explanation for the install failure, so the verdict silently
  becomes "the defect is in this package's own tree", which is a **red**;
- reading it as **absent** invents an excuse the registry never gave.

So the answer is `present` / `absent` / `unknown`, and an unanswered dependency yields `inconclusive`,
which reports and exits 0. **A failure the gate cannot EXPLAIN must not be a failure it CONDEMNS.**

**One known residual, stated rather than left to be discovered.** `classify` tests `unknown` *before*
`missing`, so a single unanswered dependency downgrades a verdict even when the gate already holds
positive proof that a *different*, undeclared dependency is absent. That is a real loss of strength, and
it is deliberately not fixed here: it is only reachable once the sweep has blown the 540s deadline, and a
healthy full ladder measures 2 to 107 seconds. Dependencies already found absent are preserved rather
than erased, and `non-registry-specifier` is unaffected, because attempt 1 is never deadline-checked so
the offline lint always gets one bounded shot.

### The allowance is a dated exception, not a setting

`expect-unpublished-deps` exists so that a package whose dependency npm refuses, for a reason nobody
can fix from that repo, does not red on it. A permanently red gate is one people learn to ignore,
which is the same failure as a step that never runs.

It is an **exact** allowance, not a mute: any absent dependency **not** named in it still fails, so a
new unpublished dependency is still caught. And it is self-clearing. The moment a named package
publishes, nothing is absent, the installs simply pass, and the gate reports the entry as **stale** in
the step summary so it gets deleted.

That is what happened to the only entry it ever had by default. `expect-unpublished-deps` defaulted to
`@cosyte/fhir` so that `transform` and `synth` did not red while npm refused that package.
`@cosyte/fhir` is on the registry now, the entry went stale, and the default has
been empty since 2026-11-08.

## Release notes

`release.yml` derives every GitHub release body from **the changesets that release consumed**. Each
changeset is a human-written summary of one change, they are what drove the version bump, and the
"Version Packages" commit deletes them, so the workflow recovers them from that commit's diff (hence
`fetch-depth: 0`).

The derivation lives in [`scripts/release-notes.mjs`](scripts/release-notes.mjs), not in the YAML,
because this workflow runs in 8+ public repos behind a protected environment and is awkward to
iterate on there. It has no dependencies (`node:test` only) and is unit-tested in
[`test/release-notes.test.mjs`](test/release-notes.test.mjs) against the real 15 changesets
`cosyte/hl7` consumed for `v0.0.2`, asserted **byte for byte** against the body live on that release.

### What a release body says

A release note lists what changed **for the reader**. The title is the tag and nothing else, there is
no preamble and no count, and the artifacts are not explained in terms of our own docs pipeline:

```markdown
### What changed

- Add streaming / incremental parse: `parseStream`.
- Add `profiles.visage`, the sixth built-in vendor profile: Visage 7 imaging/PACS.

Full detail for each change is in [`CHANGELOG.md`](https://github.com/cosyte/hl7/blob/main/CHANGELOG.md).

### Install

```bash
npm install @cosyte/hl7@0.0.2
```

**npm:** https://www.npmjs.com/package/@cosyte/hl7/v/0.0.2
```

A change a consumer of the published package cannot observe is **dropped**, not reworded: CI gates,
repo scanners, `sync-version`, CodeQL/Scorecard, dev-dependency-only advisories, trademark notices,
README and docs status-line corrections. When *every* change in a version is internal, the body says
exactly that rather than padding: `Internal tooling and CI only. No change to the published package
surface.`

**The drop is decided on the bullet's LEADING CLAUSE, not on the whole sentence.** It used to read the
whole sentence, so one internal clause condemned the entry it sat in however consumer-facing the rest
of it was. Measured on `@cosyte/dicom` on 2026-07-29: `Correct 174 SOP Class UID names and close two
holes in the dictionary regen gate` was dropped *whole*, so a version that genuinely corrected 174 SOP
Class UID names would have published three bullets for five changesets and never mentioned the
correction. A consumer-visible correction vanishing from a release body is the same class of harm as a
mangled sentence: the page is well-formed and wrong.

The principle, so this is not curve-fitting: **a release bullet is about its leading clause.** The
subject of a sentence sits in its head and later clauses coordinate with or elaborate on it, so
internal-tooling language in the *head* means the change is internal tooling and the bullet goes,
while the same language in a later clause means a consumer-observable change carrying internal
detail. All six live drops in the org separate on that reading, in both directions.

- **The boundary set is narrow and measured**: `;` and `:` when whitespace follows, plus the
  coordinating `and`. **A bare comma is deliberately not a boundary**: three live `@cosyte/deid`
  changesets open `Repository CI configuration only, with no runtime impact: …`, where that comma
  introduces a prepositional phrase and not a clause, and reading it as a boundary republishes three
  entries that say of themselves that nothing changed for a reader.
- **A code span and a parenthetical are masked when *locating* the boundary, never when reading it.**
  The clause is sliced out of the original text, or `` `scripts/sync-version.mjs` `` would be hidden
  inside its own backticks and an internal-only entry would be kept.
- **A match that *starts* in the leading clause condemns the entry, however far past the boundary it
  runs.** Testing the leading clause as a standalone string instead would systematically defeat the
  two rules whose match spans a conjunction, `\brelocat(?:e|ed|ing) .*tests?\b` and
  `\bworkflow\b.*\bred since\b`: `Relocate the fixtures and the tests into one place` has a neutral
  head half, so neither half matches alone and a wholly internal entry would publish. No pending
  changeset in the org hits that today, which is why it is closed here rather than left for the
  release that would have published it.
- **The direction of error, stated because it is the unfavorable one.** This can only ever turn a
  drop into a keep, and that is a **subset** argument rather than a claim about regexes: the old rule
  dropped on any match anywhere, this one drops on any match *starting* before the boundary, and the
  second set of matches is contained in the first. So it holds for any pattern the word list ever
  grows, with no dependency on that list staying free of anchors or lookarounds. The cost of being
  wrong is an internal-only bullet on a public page, never a lost consumer-facing one. That is why it
  shipped on a before/after count over every pending changeset in the org rather than on the argument:
  **exactly two bullets flip, org-wide** (`dicom` 3 → 4 kept, `cli` 9 → 10), and both are the defect
  above. Nothing that publishes today stops.
- **`assert`'s independent half moves with it, and has to.** `findViolations` reads the same rule,
  because if the two halves disagree the renderer keeps a bullet `assert` refuses, which is a release
  nobody can cut. The cost is that `assert`'s re-read of finished bytes is relaxed in the same step, so
  a body written by some *other* path can now carry an internal clause after its leading one.
  `release.yml` only ever asserts the file `prepare` itself wrote.
- **It does not cut the internal clause out and publish the rest.** That is the mid-sentence cut this
  pipeline exists to refuse, and the measured headline joins its clauses with a bare `and`, which
  `isSafeCut` correctly declines. The remedy for a mixed changeset remains: **reword the changeset, do
  not grow the gate.**

### The gate

**The pipeline refuses to publish a release whose body is not fit for a public surface.** Documentation
governs whoever reads it; a gate governs everyone. The run **fails and names the offending line**:

| Refusal | Fires on |
|---|---|
| Nothing to say | empty body, whitespace, a bare title, or an `Automated release of <tag>` stub |
| No record of what shipped | a version bump that consumed no changesets |
| An undescribed change | a consumed changeset with an empty summary |
| Internal project identifier | `HL7-U`, `CCDA-P7`, `MLLP-8.1`, `DOCS-CONTENT-P4`, `README-ORG-SWEEP` |
| Phase or slice language | `Phase W`, `Phase 5b`, `roadmap Phase K`, `(thirteenth slice)` |
| ADR reference | `ADR 0018` |
| Em dash | `U+2014`, inherited from changesets written before that ban |
| Unobservable change | a bullet describing something no consumer can see |
| A sentence built around the identifier | removing it would leave prose that does not parse |
| An opening sentence too long for a bullet | over 400 characters, where the alternative is cutting it. **No replacement sentence is offered**, see below |
| A bullet that was cut short | a one-letter stump, or an over-length entry, in the finished bytes |
| Mangled prose | doubled or orphaned clause punctuation, an emptied parenthetical |
| An unclassifiable commit | no readable `package.json` at `HEAD`, or a version that appears in no commit |
| Wrong release | a body that disagrees with the version or package that reached npm |

**Every refusal above bar the last fires before npm is reached**, and structurally rather than by
arrangement: the body is derived in the `version` job, which is handed no publish command at all, and
the `release` job that is handed one starts only when that derivation succeeded and then proves the
arrived bytes fit before `changesets/action` runs. A run that cannot say what it is shipping cannot
publish. Only "wrong release" can fire afterwards, because the version it reconciles against is what
Changesets reported publishing and does not exist any sooner.

The renderer **translates** first (an internal identifier never reaches a release body) and the gate
then proves the translation worked. Translation is never silent: every rewrite and every dropped
change is printed to the run log.

**What the gate does and does not cover.** It enforces the *known* banned set, and it shares the
project-prefix list with the translator, so it cannot catch an identifier from a program prefix
nobody has added to that list yet. No rule could: the only way to spot one from its shape alone is a
`WORD-N` pattern, which is exactly what destroys `SCH-11`, `PID-3`, `MSH-2`, `NM1-03`, and `ICD-10`.
What the gate *does* buy is that a rule cannot be quietly bypassed downstream, because it re-reads
the finished bytes. **Starting a new program means adding its prefix to `PROJECT_PREFIXES`**; that
is the maintenance cost of keying on prefixes instead of shapes, and it is the cheaper mistake.

Three traps the implementation handles deliberately, each of which caused a real leak on 2026-07-27:

- **Prefix keying, never the `WORD-N` shape.** `MLLP-10` is ours; `SCH-11`, `PID-3`, `MSH-2`,
  `NM1-03` are HL7 and X12 segment-field references and are exactly the reference material a
  consumer needs.
- **Decapitation.** Stripping an identifier from the front leaves a fragment, and
  `(thirteenth slice): builder emits X` is worse than the original. The head is repaired afterwards.
  A dangling **tail** (removing `phase log` leaves `..., not a`) is a **refusal**, not a repair:
  walking back off loose words is how a translator starts editing meaning, and the same walk-back
  turns `the emitter does not` into `the emitter does`, which is well-formed prose no gate can catch
  and the opposite of the truth. The run stops and asks for a sentence that survives, which costs
  one changeset edit before anything is published.
- **Case sensitivity.** `FHIR-bridge` and `docs-content/` are legitimate content that a
  case-insensitive rule would flag.

**In running prose the cut is only ever taken where the sentence survives it, and this is the
load-bearing rule.** Removing a phrase from the middle of a clause leaves prose that does not parse:
`no longer carries phase language, item identifiers or ADR numbers` became
`no longer carries, item identifiers or ADR numbers`, and **nothing downstream could see it**,
because a mangled sentence carries no banned bytes for a byte-level rule to find. A gate reads
bytes, not grammar. So a span is removed only when the text on both sides of it is the same kind of
thing (nothing, a clause separator, or a plain word), and never when it is glued to its neighbor by
a hyphen or a slash (`The MLLP-1-driven reconnect` is one word). A separator on exactly one side
means the rest of that clause stays behind, and the run **refuses**, naming the changeset. Leaving
the identifier in place is deliberate: it keeps something in the bytes for the gate to catch.

**Inside a parenthetical the same test drops rather than refuses.** Parentheticals are split on
commas and cleaned segment by segment, so a segment that cannot be cleaned safely is dropped whole,
which is what this file already did with a segment that cleaned down to nothing. A parenthetical is
by construction removable; a clause in a sentence is not. Segment edges are told to read as the
separators they are, or the segment view calls a cut safe that the whole sentence would not.

**And a sentence is never shortened.** An over-long opening sentence used to be cut at the nearest
word boundary and nothing was said, which published `...a medication naming two different drugs with
o.` to one release and, in the same body, cut a three-part finding down to two and appended a full
stop so it read as a complete claim the author never made. A headline is now the author's first
sentence entire, or the run refuses and asks for a shorter one. **How many live bodies still carry
that cut is measured by [`scripts/release-diff.mjs`](scripts/release-diff.mjs)**, below; correcting
them is separate work and is not done here.

**What this costs, measured 2026-07-28** on the 242 changeset files, deduplicated by name, recovered
from every commit touching `.changeset/*.md` in the 13 repos that carry them. **214 changesets pass
untouched, 24 are asked to shorten a first sentence, 3 to rewrite one, 1 was already refused.**

`assert` re-reads finished bytes for the shapes a cut leaves behind, and **on the 17 live release
bodies it now finds none, while the differ finds 9 cut bullets.** That gap is deliberate and is the
honest limit of a byte rule. Every rule wide enough to catch `...reads MSA-2 whole to match, and
\`reescape\` emits a li.` also refuses `Pass an unknown Z-segment through as is.`, `...the more broken
the document was.`, `...recorded as A, B, AB, or O.` and `...quantity the builder emits to mL.`, all
of which are complete sentences and one of which a real release consumed. **Refusing a correct
sentence blocks a publish on a lie, so the byte rules stay narrow and the guarantee lives where it
can be kept: the renderer no longer cuts a sentence at all.** A body this pipeline produces cannot be
truncated; a body it merely inspects can be, and a byte rule will not tell you which.

A fourth, specific to this suite: `slice` is our word for a unit of work, but it is **also** real
clinical vocabulary. A DICOM study has a slice thickness, a slice location, and a Number of Slices,
so only the unambiguously-internal determiner forms are rewritten.

### Consequences worth knowing

- **Every change needs a changeset with a real summary.** `pnpm changeset` with a blank description
  now stops a release rather than producing an empty bullet.
- **The notes are derived exactly once, in the `version` job**, and the `release` job publishes those
  same bytes, carried across the job boundary as a base64 job output because `$RUNNER_TEMP` is
  per-job. The ordinary failure therefore costs nothing: npm is untouched, nobody has been asked to
  approve anything, and the fix is to amend the changeset and re-run. Deriving a second time in the
  publish job would publish bytes nobody proved before the approval, so it never derives its own.
- **npm is downstream of the gate.** `prepare` is the permission to publish, not a report on it: its
  `is-release` output is what `release.yml` conditions the whole environment-held `release` job on,
  so a run that could not derive a fit release body never starts the job that can reach the registry.
  The body is proved a second time, from the finished bytes, in that job, in the step before the
  publish. Until 2026-07-28 the order was publish first and check second, with an error afterwards
  saying npm had the package and the gate had not run. **A published version is permanent, so that
  was a correction, not a gate.**
- **The one check that still follows the publish is the reconciliation**, which compares the body
  against the version Changesets reported publishing. That version does not exist any earlier. A
  disagreement there still leaves the package on npm with no GitHub release, and that remains the
  intended trade: a loud red beats a silent green carrying a meaningless release. Recovery is to
  create the release by hand, since re-running finds nothing left to publish.
- **The "Version Packages" PR body tells you to publish by hand. Do not.** `changesets/action` writes
  that sentence whenever it is opening the PR without a publish command set, and the `version` job
  never sets one. Merging the PR is still what releases; the publish then runs in the separate
  `release` job, behind the protected `release` environment. The wording is left wrong on purpose:
  the only way to correct it is to re-derive "are there pending changesets" ourselves, and a
  predicate that disagrees with the action's own by one empty changeset file would hand a publish
  command to the arm that actually publishes.
- **A commit the gate cannot classify is a red run, not a quiet skip.** "No release pending" is
  benign on exactly three readings, and the script distinguishes them by a `code` rather than by
  prose: `already-released` (`v<version>` is tagged and this commit is not the tagged version commit,
  which is every ordinary push to main between releases), `never-versioned` (see below), and
  `version-reverted` (see below). If `package.json` is
  unreadable at `HEAD`, or the version at `HEAD` appears in no commit (a shallow checkout, so mind
  `fetch-depth: 0`), the run stops there rather than letting the publish step decide on its own.

### The bullet cap was raised from 200 to 400 on 2026-08-02

**A decision about how much a release bullet is allowed to say, not a workaround for one failing
run.** `MAX_HEADLINE_CHARS` in `scripts/release-notes.mjs` is now **400**.

What it was decided on: **`@cosyte/dicom` `0.0.7` was refused by the 200 cap on 2026-08-02, after its
"Version Packages" PR had already merged**, which wedges the repo rather than merely annoying it. By
the time `prepare` runs the changeset has been consumed by the version commit, so recovery is the
revert dance the refusal message spells out. **Two** of that release's changesets were over the cap,
at **229** and **218** characters, though the run only ever named the first (see the open defect
below). The 229 opened *"PHI: an element whose on-wire VR is not one of the 34 PS3.5 §6.2 defines was
kept verbatim by `deidentify()`, carrying a source `(0010,0020)` Patient ID into de-identified output
next to `(0012,0062) PatientIdentityRemoved = YES`"*. That is a PHI leak, and what makes it sharp is
the juxtaposition: the output asserts the identity was removed while carrying it. **Cutting it to 200
forced real facts out of the opening sentence**, and the opening sentence is the only part that
becomes a bullet.

**`@cosyte/astm` `0.0.9` was wedged the same day and is NOT evidence for this raise**, which is worth
stating because the two get told as one story. Its opening sentence was 220 raw characters, but the
cap is measured on the **translated** headline, which was **185**, comfortably under even the old
cap. What refused astm was the internal-identifier rule: `ASTM-UNKNOWN-RECORD-REMERGE` sat mid-clause
in *"Close the two findings `ASTM-UNKNOWN-RECORD-REMERGE` measured, pinned and deliberately did not
fix"*, where lifting it out leaves a sentence that does not parse. **The raise does not change astm's
outcome by one byte**, and the rule that refused it is untouched here on purpose.

**What the raise did not change.** Over-cap is still a **refusal**, not a trim: nothing is shortened
on the author's behalf, for the reasons in the section below. And the rule that an internal
identifier may not be load-bearing in the opening sentence is **untouched** by this call. That rule
is what actually refused `astm` above; it is a question about meaning, not about length, and the two
do not move together.

**The number lives in exactly one place** and every message, gate half and test derives from it:
`MAX_HEADLINE_CHARS` is read by the refusal in `collectHeadlines` (which computes the overage from
it) and by `findViolations` in `assert`, so the two halves cannot drift apart. The boundary is pinned
from both sides in `test/release-notes.test.mjs`: 400 characters ship entire, 401 are refused with
the arithmetic asserted literally, so moving the constant without moving the test goes red.

**Known open defect, filed not fixed:** `collectHeadlines` throws on the **first** refusal, so a run
with several bad changesets names one and hides the rest. Both wedged releases hit it: `dicom`'s run
named the 229 and never reached the changeset at **218**, and `astm`'s second changeset failed a
check its run never got to. Neither actually paid a second recovery round, because both were fixed by
running the pipeline locally instead of resubmitting and reading CI one refusal at a time. **That is
the cost, and it is a cost even when nobody pays it twice:** the tool is only safe to use if you know
not to trust it to tell you everything that is wrong. Collecting all refusals and reporting them
together is a real improvement and a behavior change in its own right, so it is not folded into the
cap raise.

### The over-cap refusal offers no replacement sentence, on purpose

**It used to offer one, and the one it offered was the sentence it had just refused.** Measured on
`dicom` (253 characters), `ccda` (213) and `fhir` (241) on 2026-07-29: the refusal ended *"open the
changeset with a sentence that fits … : `<sentence>`"*, and `<sentence>` was character for character
the over-cap sentence being rejected. A reader who adopted it verbatim failed the next attempt
identically. **A wrong suggestion in an error message is worse than no suggestion**, because it is
confidently misleading at exactly the moment someone is trusting the tool.

**And a correct one cannot be derived here.** Choosing what to leave out of a sentence is a judgment
about which facts matter, which is precisely the judgment this gate refuses to make on an author's
behalf, and a mechanical cut is what published `…two different drugs with o.` to a real release. So the
message now states the constraint (the measured length, the cap, the overage), quotes the sentence
**labeled as refused**, reports the translated form when translation changed it because that is the
form measured, and says plainly that no shortened version is offered and why. The refusal itself is
unchanged: still red, still before npm.

### A phase phrase at the end of a sentence is cut whole, not decapitated

**`@cosyte/synth` `v0.0.1` published "Release hardening: the final."** `PHASE_TALK` matches `roadmap
phase`, and in *"…release hardening: the final roadmap phase"* that is the **head noun of "the final
roadmap phase"**. (The published title used an em dash where the colon stands here, which this
repository no longer spells. `test/release-notes.test.mjs` asserts on the real form, built from its
codepoint, and `toHeadline` returns the same headline for both.) `isSafeCut` allows it because a cut at the end of a sentence has nothing on its
right to break, so the determiner run is left standing with nothing to govern. `DANGLING_TAIL` cannot
see it and **must not be grown to**: `final` is a content word, and that list may only ever hold words
that cannot change a sentence's meaning. `@cosyte/deid` wrote the same shape and would have published
"Release hardening, the final."

`PHASE_TALK` now names the phrase (`the <sequence adjective> roadmap phase`, **anchored to the end
of the sentence**), beside the `the \w+ and final phase` alternative that was already there for the
same reason. It publishes **"Release hardening."**, which is letter for letter what `x12` `v0.0.1`,
`ncpdp` `v0.0.1` and `astm` `v0.0.1` already publish for the same change, and what a human wrote by
hand when correcting `synth`'s body. **The modifier slot is a word list, not `\w+`**: `final`,
`last`, `next`, `first`, `current`, `remaining`, `penultimate`, every one a word that orders our own
work and can never be the *object* of a verb. A wildcard there reproduces the object deletion below
one word narrower: it turns "Regenerate and re-publish the dictionary roadmap phase" into
"Regenerate and re-publish". Across the corpus the slot is filled by `final` 5 times across the 464 changeset bodies (3 of the 406
opening sentences, 2 of them tail-anchored) and by nothing else; the older sibling still wildcards its own slot, which is pre-existing and its own work.

**The anchor is load-bearing:** a determiner run is only stranded when no noun follows it. Unanchored, the same alternative rewrites "Complete the final roadmap phase and ship
the parser" to "Complete and ship the parser", which is well-formed and missing the object the author
gave the verb. Mid-sentence the plain `roadmap phase` alternative still matches, so phase language is
detected exactly where it was before; only the wider cut is confined to the tail.

**Cost, measured on 406 opening sentences.** Every commit touching `.changeset/*.md` in the 15 repos
that carry them yields 464 distinct changeset blobs, which dedupe to 406 distinct (repo, opening
sentence) pairs. State the dedupe with the number, because the blob count is a different denominator.
**2 bullets change, both are the defect, and no changeset moves between publishing and being
refused.** Nothing else in the corpus moves.

### A general version of that rule was built and WITHDRAWN. Do not rebuild it

The general form is: widen any **tail** cut leftwards over "a determiner plus up to two lowercase
modifiers", so a cut takes the noun phrase rather than its head. It fixes both bullets above, moves
nothing else in the 406-changeset corpus, and is still **wrong**, because what it *can* reach is not
bounded by what the corpus happens to contain. It

- deletes the object of *"Regenerate and re-publish the DICOM dictionary roadmap phase"*, publishing
  *"Regenerate and re-publish"*;
- reads the **relative pronoun** in *"Add the check that catches phase 5b"* as a determiner and
  publishes *"Add the check"*, a claim the author never made. `that <lowercase word>` occurs in 32 of
  those 406 opening sentences, so the shape is native to this register;
- shortens a headline enough to flip the **length refusal into a publish** (the cap was 200 when this
  was measured and is 400 now; the failure mode is the same at any cap);
- takes the `a` from *"…as a capability doc, not a phase log"*, leaving *"…not"*, which
  `DANGLING_TAIL` is **forbidden** to catch, converting a visible refusal into a silent publish.

Every one of those turns a visible break into well-formed prose that is not what the author wrote,
which is this file's worst failure mode. **A named shape cannot delete a word the author chose: it
matches only the words it names**, which is why the alternative that replaced it names both the
phrase and the words allowed in its one variable slot. That is the general lesson, and it is why the
list above is a list.

One interaction is worth stating rather than leaving to be rediscovered: because the phrase is now
cut whole, a headline in the narrow band that was **just** over the cap can come in under it and
publish where it used to be refused. That is the cap behaving as specified: it is **measured on the
translated headline**, and the translated headline is the author's sentence minus phase language. No
changeset in the corpus sat in that band when it was measured, against the 200-character cap then in
force; the cap is 400 from 2026-08-02 and the band moved with it.

**A carried hole, stated rather than closed.** A tail cut can still destroy a negation's complement.
*"Ship the emitter now, not the next roadmap phase"* → *"…not"*, and nothing sees it, because
`DANGLING_TAIL` may not hold `not`. This is **pre-existing**: the base leaves *"…not the next"* on the
same input, equally uncaught. There is no live instance. Closing it needs its own evidence.

### Two gates proposed for the `synth` fragments, both REFUTED by the corpus

`synth` `v0.0.1` published **seven** bullets that read as fragments, and the standing diagnosis was
that the translator had cut away the subject and the verb. **Re-derived from the real release, it had
not: exactly one of the seven is the renderer's doing** (the one above). The other six are the
author's own words with a label removed. *"Phase 1 (SYNTH-1): the generator core"* has no verb
anywhere in it to lose. Two gates follow from the wrong diagnosis, and both are refused here:

- **"Refuse a bullet with no finite verb."** A release bullet is very often a noun phrase on this
  suite, and it publishes correctly. Verified live on the published pages: `Release hardening.`
  (`x12`, `ncpdp` and `astm` v0.0.1; `synth`'s own bullet was rewritten by hand and no longer reads
  this way), `Spec-clean Part 10 serializer.`, `Source/vendor profile
  system.`, `Safety-critical domain helpers.`, `VR value decode + dataset navigation.`,
  `Pre-publication docs polish.` (`dicom` v0.0.1), `The first working parser.`, `The clinical
  reconciliation triad.` (`ccda` v0.0.1) and `RxNorm drug relationship graph.` (`terminology`
  v0.0.1). The rule refuses every one of them.
- **"Refuse the `Phase N (ID):` headline shape at authoring time."** Under the reading that catches
  the `synth` bullets (*translation removes a run at index 0, and the remainder then opens on one of
  `, ; : . / -` or an em dash*), it fires on **133 of 406 opening sentences, across 13 repos**, and
  nearly all of them publish correctly: `Builder emits a Family History section.`, `835 Healthcare
  Claim Payment/Advice (ERA), TR3 005010X221A1.`, `Metadata-level de-identification (PS3.15 Annex
  E).` A gate that refuses a third of everything is one nobody can satisfy. **State the reading with
  the number**: looser ones ("the headline starts with `Phase`") measure 117 to 168 and are a
  different claim.

**The remedy for a terse bullet is the standing one: reword the changeset, not grow the gate.** Do not
re-propose either rule without new evidence.

### A version that moved backwards is a recovery, not a release

**Recovering a stranded version commit means reverting it, and a revert moves the version DOWN and
consumes no changesets**: it *restores* them, by construction, since the commit it undoes is the one
that deleted them. The gate read that as a pending lower-version release with nothing to derive from
and refused in `prepare`, which runs *before* `changesets/action` with no `continue-on-error`. So no
Version PR ever opened and **every later push to `main` failed identically**.

`@cosyte/fhir` was held there on 2026-07-29, and there was **no fix available inside `fhir`**: any
commit that lowers a version consumes no changesets. `ccda` and `dicom` survived a byte-identical
recovery only because they carry tags from real publishes and hit the `already-released`
short-circuit; `fhir` has **zero tags, local and remote**, because an npm name-similarity rejection
has kept it unpublished. `never-versioned` does not cover it either, because `0.0.4` **is** a real
prior version.

**The signal is the direction of the move, read at the commit that introduced `HEAD`'s version and
nowhere else.** A version never moves backwards and a published version is
permanent, so a version this repository's own history has already moved *past* is not one it is
releasing; it is one it has returned to. The release that follows a recovery is the **fresh Version
PR**, which bumps back up, consumes the reworded changesets, and goes through this gate whole.

**It cannot be wrong in the dangerous direction, and that does not rest on the detector being
accurate.** A `version-reverted` verdict **grants nothing**: it sets `is-release=false`, which is
precisely what *withholds* the environment-held `release` job. There is no path from this
verdict to npm, so the worst a false positive can do is decline to publish, which a fresh Version PR
then undoes.

**And it does not weaken the fail-closed property next to it.** A **forward** bump that consumed no
changesets still fails, loudly, exactly as before: that refusal is what catches a version commit whose
changesets went missing, and a forward move is not a downward one. The test is strictly "lower", and
the comparison answers *"cannot order"*, which is not "lower", for anything that is not a plain
dotted numeric version, so an unorderable pair falls through to that same hard failure.

| Rejected alternative | Why |
|---|---|
| tag `v0.0.3` on the unpublished version, to force `already-released` | **rejected, and not implemented.** The tag is this pipeline's proxy for "npm has this version". Creating one for a version npm does not have makes the proxy assert a falsehood, and trades away a deliberately fail-closed property to route around a bug in the classifier. (Since 2026-11-08 the tag is made before the publish, so it is no longer that proxy; see "Why the tag comes before the publish". This still could not work: the tag is looked past on the tagged version commit, and no other commit publishes.) |
| require that the commit **restored** changesets | rejected as a *precondition*, kept as reported **evidence**. Real evidence, but depending on that file shape makes the unblocking fragile (reword in the same commit, or drop one, and `fhir` stays blocked), and it buys no safety: every extra conjunct only narrows a verdict that already grants nothing. |
| compare against the **highest** version anywhere in history | refuted by counter-example. One botched bump to `1.0.0`, reverted, would classify every subsequent genuine `0.0.x` release as superseded, forever and silently: the permanent deadlock this change removes, rebuilt. The comparison is **local** to the version commit for that reason. |
| also require `consumed.length === 0` | considered and deliberately **widened**. A downward move that *did* consume changesets is not a release either, and today it derives notes and publishes a version lower than one the repository has already carried, which is forbidden outright. Declining is strictly safer. The two shapes are told apart in the logged `reason` rather than one being hidden. |

**The log does not claim "recovery" on a commit that restored nothing.** The reported evidence is
whether the commit *restored* changesets, and the paragraph that says "this is a recovery, and a
reverted version commit consumes no changesets by construction" is printed only when it did. Printing
it anyway would override the line that had just correctly said the commit is not revert-shaped, which
is the same defect as offering back a refused sentence: confidently misleading at the moment someone is
trusting the tool. It is keyed on what was **restored** and not on what was consumed, so a downward
commit that both restores and consumes changesets still reads as a recovery. Computing `consumed` here
to sharpen a log line would grow the branch for prose, and every one of these paths is
`is-release=false` regardless.

### A repo that has never released

**A first release has no previous version and no consumed changeset, so there is nothing here for
the gate to derive from.** That is not a release whose notes are missing; it is a repo with no
release in it yet, and `prepare` now classifies it as `never-versioned` and exits 0 having derived
nothing and set `is-release=false`.

**Why it had to change.** Measured against `origin/main` on 2026-07-29: `cli`, `deid` and `synth`
are at `0.0.0` with no tags and have never published, and every one of their release runs failed
here. The refusal closed the loop on itself. The gate refused in `prepare`, so `changesets/action`
never ran, so no "Version Packages" PR was ever opened, so the version never left `0.0.0`, so the
next run refused for the same reason. The version could not advance past the check that was waiting
for it to advance.

`transform` was a fourth and is now at `0.0.1`, which is worth stating precisely rather than
quietly dropping. It escaped hours before this landed, by merging a "Version Packages" PR opened on
2026-07-22, *before* the notes gate was made fail-closed. That route requires a PR that already
exists, so it is not a fix and it did not generalize: `cli` and `synth` have no Version PR at all,
and no run of theirs could open one.

**The test is a property of the history and of nothing else:** no commit reachable from `HEAD` has
ever carried a `package.json` version other than the one at `HEAD`. The three alternatives were each
rejected for being wrong in the dangerous direction, which is letting a package that HAS released
skip the gate:

| Rejected test | How it goes wrong |
|---|---|
| the version is `0.0.0` | a magic value, neither necessary nor sufficient. A scaffold may start anywhere, and `0.0.0` is publishable. |
| no `v*` tag exists | a tag is one `git push --delete` from gone, and a deleted tag makes a released repo look unreleased. |
| the registry 404s | needs a network call this gate does not otherwise make. **Measured refutation: `@cosyte/fhir` is 404 on npm and has real version bumps with derivable notes**, so this test would have exempted it. |
| `findVersionCommit` hit the first commit | what the old error already reported, and too narrow: false whenever `package.json` arrived in the second commit, where the same repo instead refused with "consumed no changesets". One deadlock, two error messages. |

**It cannot be wrong in the dangerous direction, and that does not rest on the test being accurate.**
A `never-versioned` verdict grants nothing: it sets `is-release=false`, which is precisely what
*withholds* the environment-held `release` job. The worst a false positive can do is
decline to publish. There is no path from this verdict to npm, and the gate is never *passed* here,
only deferred.

**The first release still goes through the gate whole.** The run that classifies `never-versioned`
is the run that opens the Version PR; merging it produces a version commit with a real previous
version and real consumed changesets, and *that* run derives notes and is checked in full. Nothing
is skipped, it is deferred by one commit, to the commit that has something to say. A package that
has been versioned does not re-enter this state without a history rewrite, and if it ever did the
verdict would still withhold the publish job rather than start it.

**A shallow checkout is not read as never-versioned.** Its oldest commit has no parent and reads as
a root commit, so the question is unanswerable rather than answered `false`; `hasPriorVersion`
returns `null` and the run goes red pointing at `fetch-depth: 0`. Answering `false` there would turn
a misconfigured checkout into a green run that published nothing.

### Auditing the releases that predate the gate

The gate above stops a new truncation. It does nothing about the ones already published, and those
bodies are permanent. [`scripts/release-diff.mjs`](scripts/release-diff.mjs) is what says how many
there are: for one published release it diffs **the body live on the release page** against **the
changesets the tagged version commit consumed**, and classifies every bullet.

```bash
node scripts/release-diff.mjs sweep --repo ../hl7 --package @cosyte/hl7
node scripts/release-diff.mjs classify --repo ../ccda --package @cosyte/ccda --tag v0.0.2 --json
```

| Verdict | Means |
|---|---|
| `untouched` | the bullet is the changeset's own words, unchanged |
| `deliberately-short` | the same, and short because the author wrote it short |
| `identifier-removed` | it differs only by spans the translator removes on purpose. **Not a truncation** |
| `truncated` | the author's sentence carries on past the bullet, in prose no rule explains |
| `rewritten` | the bullet says something the changeset does not, so it was edited by hand |
| `unmatched` | no consumed changeset aligns with the bullet |

**Telling `identifier-removed` from `truncated` is the entire job.** A bullet with its trailing
`(CCDA-P7)` removed *is* a proper prefix of its changeset sentence while being a complete sentence,
so a prefix comparison calls it cut; that is why one earlier count read 25. A cut that landed on a
clean word boundary is well-formed prose, so a scan over the bytes alone cannot see it at all; that
is why another read 6. The differ asks what the missing text *is*, using
`release-notes.mjs`'s own `TRANSLATION_RULES`, rather than how much of it there is.

**Measured 2026-07-28, across all 17 published releases of the 8 published packages, 149 bullets:
9 are genuinely truncated, in 6 releases across 5 packages.**

| Package | Release | Cut bullets |
|---|---|---|
| `@cosyte/hl7` | `v0.0.1` | 1 |
| `@cosyte/mllp` | `v0.0.1` | 3 |
| `@cosyte/x12` | `v0.0.1` | 1 |
| `@cosyte/ccda` | `v0.0.1` | 1 |
| `@cosyte/ccda` | `v0.0.2` | 2 |
| `@cosyte/astm` | `v0.0.1` | 1 |

The other 140: 117 `identifier-removed`, 15 `untouched`, 6 `rewritten`, 2 `deliberately-short`, none
unmatched. The 6 `rewritten` are exactly the 6 bodies corrected by hand on 2026-07-28, which is a
useful check on the method: it recovers a known set it was not told about.

**What it can still miss**, stated because a count is only worth what its limits are. A `rewritten`
bullet is not graded for truncation: once a person has edited the page there is no derivation left
to compare against, and guessing would be worse than declining. A bullet that ends on a sentence end
is read as complete even when the changeset carries on: a cut that landed exactly on a full stop is
invisible, and no rule can separate it from an author who stopped there. Words missing from the **middle** of a
bullet are checked the same way as the tail but never make it a truncation, since nothing came off
the end; unaccounted interior spans are printed under their own heading (there are none across the
149). And the pairing is by content, so a body whose bullets share most of their wording could in
principle pair one against the wrong changeset; none did here, and `--json` prints the pairing.

**It is a classifier, not a regenerator, and that limit is the finding underneath it.** Running
`release-notes.mjs prepare` against the historical version commits **refuses on six of them**, because
their source changesets' opening sentences are themselves over the cap, which is exactly why they
were cut. That count was measured against the **200-character cap then in force**; the cap was raised
to 400 on 2026-08-02 and the sweep has not been re-run, so read "six" as the number then and expect a
smaller one now. The limit it illustrates does not move with the cap. These bodies cannot be
regenerated mechanically: each needs a person to
write a shorter sentence that keeps the meaning. So the tool quotes the missing tail and stops, and
there is no command that emits a replacement body. `sweep` exits 1 when anything is cut, which makes
it a check you can run; **nothing in this repo's workflows runs it**, on purpose, because a red build
over a permanent published page is a nag, not a gate.

### An item identifier whose prefix nobody registered

`PROJECT_PREFIXES` is a list of names, and the rule above it strips an identifier only when its first
word is on that list. That works for `X12-75` and `MLLP-10`, which are named after a repo. It does
nothing for an item named after its **defect**: `REFUSAL-MESSAGE-PHI-ECHO`,
`CHANGELOG-PREAMBLE-FUTURE-TENSE`, `PHI-SCAN-RENAME-BLIND-AT-PRECOMMIT`. Every cross-repo item of
that kind mints a first word nobody has ever seen before, so registering them one at a time is a
deny-list, and a deny-list buys exactly one evasion per entry.

**Measured on `@cosyte/x12`, 2026-08-06: `(REFUSAL-MESSAGE-PHI-ECHO)` reached the published release
body, while `X12-*` identifiers in adjacent bullets were stripped correctly, and the gate passed it
by design.**

`UNREGISTERED_ID` reads the shape instead:

> three or more hyphen-joined runs, every run two or more **letters**, no digit anywhere.

That is not the `WORD-N` shape the header of `release-notes.mjs` rules out. `WORD-N` is ruled out
because `SCH-11`, `PID-3`, `MSH-2`, `NM1-03` and `ICD-10` **are** that shape; a digit is what every
segment-field reference has and what no item identifier has, so the two sets are disjoint.

#### It is a DETECTOR ONLY, and that is the whole design

It is in `CONTENT_RULES` and deliberately **not** in `TRANSLATION_RULES`, so it never cuts. The
`(REFUSAL-MESSAGE-PHI-ECHO)` case is now a **hard red at `prepare`**, before npm, with the sentence
quoted; the author rewrites the changeset. There is no position from which a false positive can edit
anything.

**This was the second thing tried, and the first one shipping would have been a serious defect.** A
translating version was built. It cut only where a boundary rule said the sentence survived (head,
tail, whole clause between separators, whole parenthetical) and refused the word-to-word cut. It
measured **clean over every changeset these repos have ever had**: 634 blobs, 64 distinct shape
matches, all 64 item identifiers, and the boundary restriction costing zero. It was refuted anyway,
by constructed input, because **the permitted cuts are exactly where a false positive does its
damage.** Run end to end through the real `prepare` on a real version commit, each of these published
with **exit 0** and no violation reported:

| changeset opening sentence | what the translating version published |
|---|---|
| `Map OBX to observation ONE-TO-ONE.` | `Map OBX to observation.` |
| `The 837 writer is now ALL-OR-NOTHING.` | `The 837 writer is now.` |
| `The reader is now correct END-TO-END.` | `The reader is now correct.` |
| `Round-trip the dataset BYTE-FOR-BYTE.` | `Round-trip the dataset.` |
| `YYYY-MM-DD is now the only accepted date form.` | `Is now the only accepted date form.` |
| `Emit the birthDate (YYYY-MM-DD).` | `Emit the birthDate.` |
| `Fix the header, YYYY-MM-DD, and the timezone handling.` | `Fix the header, and the timezone handling.` |

The first is the sharpest: **the cardinality was the claim**, and the published bullet then asserts
something else as fact on a permanent page. None of these is exotic. `YYYY-MM-DD` is the FHIR `date`
primitive's own form, and ALL-CAPS emphasis is how this org's own markdown is written. **The corpus
contained none of them**, which is the entire lesson, and the same one this repo learned when a
general tail-cut rule was built, measured clean, and withdrawn anyway: *what a rule can reach is not
bounded by what the corpus happens to contain.*

**So the rule may read a shape but may not edit prose on one.** A **name** may be translated, because
the gate knows the token is internal bookkeeping. A **shape** may only be refused, because the gate
merely suspects it. Of the two failure modes only one is recoverable: a refusal costs one changeset
edit before anything is published; a wrong cut is a permanent page saying something the author did
not write, in well-formed prose no gate can see.

#### What detect-only costs

Measured over the same 634 blobs:

| | |
|---|---|
| headlines it rewrites | **0**, and structurally so. It is not in `TRANSLATION_RULES` and cannot rewrite one |
| blobs it newly refuses | **8 of 634**, which are **4 distinct releases** (`mllp`, `ncpdp`, `fhir`, `cli`): a changeset is re-blobbed each time it is edited, so blobs are not the unit anyone pays in |
| of the changesets pending today | **1** (`fhir`), which carries two identifiers in a trailing parenthetical and would put both on a public page |

**And a refusal is not one price.** While the changeset is still **pending** it is one reworded
sentence. At **release** time it is not: `prepare` runs on the version commit, so the "Version
Packages" PR has already merged and consumed the changeset, and the price is the `RECOVERY` procedure
(recover the text from `<version-commit>^`, revert the version commit, reword, let Changesets open a
fresh PR). That is the same ordering trap the release-bullet cap has, it has been paid for real, and
it is why the pending-changeset lint filed below is the thing that actually closes this. The refusal
message now carries `RECOVERY`, which it did not when this rule first shipped: every other content
rule had a translation counterpart that refused earlier, and this is the first that does not.

A trailing `(ITEM-ID)` is this org's own habit, so expect refusals rather than none, and expect them
to name the sentence. **Do not re-propose translating this** without an argument that answers the
seven inputs above by name.

**`PRE-EXISTING`, recorded here because this change makes `RECOVERY` print more often and nobody
should read it as new.** `RECOVERY`'s own text opens *"Nothing has been published"*, and that is a
claim about the **`v<version>` tag proxy**, not about the registry. On a version that published but
was never tagged, both that clause and the instruction to revert the version commit would be wrong,
because a published version never moves backwards. It is on `main` at
`scripts/release-notes.mjs`'s `RECOVERY` constant and was already printed unconditionally from two
other call sites before this change. **Not fixed here**: it is a claim about the tag-versus-registry
proxy that the `already-released` verdict also rests on, and it wants its own item.

**A pre-existing collision the measurement surfaced and does not fix:** `HL7-V2`, `X12-005010`,
`NCPDP-SCRIPT` and `DICOM-RT` are already eaten by the **registered** rule, because each opens with a
registered prefix, and `NCPDP-SCRIPT` is a real standard's real name. `PRE-EXISTING`, disclosed in a
test rather than folded into the disjointness claim.

**A silent drift closed alongside it.** `sanitizeInternalDetailed`'s parenthetical branch restated
three of the translation rules by hand, so it was structurally one edit from being wrong, silently
and in the worst direction. It is now derived from `TRANSLATION_RULES`.

#### Not closed here, and filed rather than half-built

A refusal lands **late**: `prepare` runs on the version commit, so it arrives after the "Version
Packages" PR merged and consumed the changeset, which is the expensive recovery under RECOVERY.
Closing that means a lint over the pending `.changeset/*.md` running in `ci.yml`, on the pull request
that introduces the changeset, where the fix is free. That is a new job in every caller and
wants its own census and its own commit; it would also subsume the standing "assert every changeset
against the cap before merging a Version PR" procedure.


### The changelog must carry a section for the version being released

`scripts/changelog-check.mjs`, run by `release.yml` on the publish arm, **before**
`changesets/action`.

**Changesets swallows a failed changelog write with `console.warn`.** `changeset version` does three
things: bumps `package.json`, consumes the changesets, and writes the release section into
`CHANGELOG.md`. Only the third is allowed to fail quietly. When the changelog generator throws (a
declared Prettier config that cannot be resolved is the case that was reproduced) Changesets catches
it, warns, and completes successfully. **The version is bumped, the changesets are gone, and no
changelog is written at all.**

The Version PR then looks ordinary and merges. The publish runs. `@cosyte/<pkg>@<version>` reaches
the registry with a `CHANGELOG.md` inside its own tarball that does not mention `<version>`. Nothing
above catches it: `format:check` reads valid markdown, and `release-notes.mjs` composes the release
body from `.changeset/*.md` and **never opens `CHANGELOG.md`**. The run reports `success`. A
published version is permanent.

**This is the only step in the pipeline that opens `CHANGELOG.md`**, and it asserts the one fact
none of the others assert.

**It runs before `changesets/action`**, which is what makes it a gate rather than a report: npm is
untouched, so the cost of being wrong is a re-run. It takes the version from the notes gate rather
than re-deriving it, so the two cannot disagree.

#### It decides from the caller's own config, never from a list of repo names

| `.changeset/config.json` | verdict | what it means |
|---|---|---|
| `"changelog": false` | `not-applicable`, exit 0 | the generator is off, `CHANGELOG.md` is hand-maintained, `changeset version` writes no version section **by design** |
| anything else, key absent included | `pass` / `missing-section` | the generator is on, so `## <version>` must be there |
| unreadable or unparseable | `unreadable-config`, exit 1 | fail closed |

Repos move from off to on **one at a time**, so a list of names kept here would be wrong the day
after it shipped, and wrong in the dangerous direction: a repo that has just turned the generator on
is exactly the repo this gate should now be covering. An **absent** `changelog` key reads as **on**,
because that is Changesets' own default; reading it as off would exempt precisely the repo that
configured nothing.

`not-applicable` is **not a claim that the changelog is correct.** It is a claim that this gate does
not govern it, and it says so where it prints.

#### The heading is compared as a whole line, at column 0

Both halves are load-bearing and both come from a measured trap.

**Whole**, because `## 0.0.1` is a **substring** of `## 0.0.10`. An `includes` or `indexOf` over the
heading passes on a repo's first release and reds on its tenth, and four callers are already at or
past `0.0.10`.

**At column 0**, because a changeset summary can quote a version heading, and `getReleaseLine`
indents every continuation line of a summary by two spaces. So nothing inside a release section
starts at column 0, which makes column 0 a sound test for "the generator wrote this" and makes a
trimmed comparison an unsound one. A gate satisfied by an author quoting the string it looks for is
not a gate.

#### Blast radius, measured 2026-08-06

**Zero of thirteen callers go red.** Seven have the generator on (`hl7`, `mllp`, `ccda`, `ncpdp`,
`transform`, `deid`, `synth`) and six off. Twelve are already tagged at their current version, so
`is-release` is `false` and the step is skipped entirely; the thirteenth, `fhir`, is `is-release ==
true` and has the generator **off**, so it reports `not-applicable` and exits 0. **That is a dated
measurement, not a standing guarantee**: it is re-derived by running the script against each
caller's tree at its `package.json` version.

The residual worth naming: for a repo that has just turned the generator on, **the first release
after the flip is the first one this gate governs**, and its version section is written by the very
`changeset version` call this gate exists to check. That is the intended coverage, not a gap.

## The org defaults coverage check

**The default issue templates promise a label, and until this check nothing had ever read one.**
This repository's `.github/ISSUE_TEMPLATE/bug_report.yml` sets `labels: ["bug"]` and
`feature_request.yml` sets `labels: ["enhancement"]`, and GitHub renders both into every repository
this account owns that has no issue templates of its own. GitHub's own requirement, verbatim from
[Creating a default community health file](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file):

> If an issue template sets a label, that label must be created in your `.github` repository and any
> repositories where the template will be used.

A repository that never created `bug` renders the form perfectly and files the issue **unlabeled**.
The run is green, the contributor sees nothing wrong, and nobody learns of it. Before this,
"the defaults cover every repository" was an assumption with no measurement behind it.

[`scripts/org-defaults-coverage.mjs`](scripts/org-defaults-coverage.mjs) measures it,
[`.github/workflows/org-defaults-coverage.yml`](.github/workflows/org-defaults-coverage.yml) runs it
weekly and on every pull request, and
[`test/org-defaults-coverage.test.mjs`](test/org-defaults-coverage.test.mjs) proves it still bites.
Run it locally with `node scripts/org-defaults-coverage.mjs --repository cosyte/.github`; there is no
`pnpm` script because this repository has no `package.json`, which is also why the check is Node
builtins only.

### What it measures

| | |
|---|---|
| **the obligation** | the labels the tracked default issue templates declare, read off the files rather than restated |
| **the population** | every repository the run's owning account owns, listed to exhaustion, with the account's own repository count as the proof that the listing is all of it |
| **who owes what** | each repository classified `default-in-effect`, `overridden` or `unreadable`, and for each obligated one, whether it holds every declared label |
| **the report** | on the completed run's job summary: every repository with its state, every declared label, and per label every repository missing it |

**The override is per folder and all or nothing**, which is what makes the classification a single
read rather than per-file arithmetic: "if a repository defines valid issue templates or issue
template configuration in its own `.github/ISSUE_TEMPLATE` folder, none of the contents of the
default `.github/ISSUE_TEMPLATE` folder will be used." One file in that folder switches off every
default template and the default `config.yml` together, and a repository in that state owes no
label. Any other supported community-health file a repository defines suppresses the default **of
its own type**, which the report says and which changes no label obligation. A legacy
`ISSUE_TEMPLATE.md` is reported and does **not** waive the labels: the clause names the folder.

**Each type is looked for only where GitHub reads it from.** The documented order of precedence
(`.github`, then the root, then `docs`) is introduced as being "for supported files that can be
stored in more than one location", and three types cannot be: issue templates and their `config.yml`
must be in `.github/ISSUE_TEMPLATE`, discussion category forms in `.github/DISCUSSION_TEMPLATE`, and
`FUNDING.yml` in `.github`. So an `ISSUE_TEMPLATE` folder at a repository's **root** overrides
nothing, is not reported as overriding anything, and the default still renders there and the label is
still owed. The alternative would put one row saying `default-in-effect` beside another saying the
default is not in effect, and the only way to silence that red would be to create a label nothing
would ever apply.

**This repository is inside the population, not outside it.** The clause above names it first, so
`cosyte/.github` is classified `default-in-effect` like any repository the templates reach and is
required to hold `bug` and `enhancement` itself. Its own `ISSUE_TEMPLATE` folder is the defaults'
folder rather than an override of them.

**The account is derived from the run**, never written down in the source, so the same check under a
different owner measures that owner.

### It refuses rather than reporting a number it cannot stand behind

Partial coverage reported as full is the exact defect this closes, so every one of these **fails the
run** naming what could not be read, and none is ever reported as coverage:

- **a listing that cannot be shown to be the whole population.** Pagination not walked to the end, or
  the account's own record reporting more repositories than the listing returned. It names the
  shortfall and reports **no** coverage over the subset it did read.
- **an empty listing.** Full coverage over an empty population is a statement about nothing.
- **any read that did not answer**: permission denied, rate limited, any other non-success status, a
  transport fault, or a body that does not parse. The repository is classified neither covered nor
  overridden, and the refusal names the repository and the read.
- **a default template it cannot parse**, or one declaring labels in a form that is not a list of
  strings. This repository ships no YAML parser, so the reader recognizes the shapes an issue form
  uses and refuses on anything else, naming the file. Reading an unparseable template as "declares no
  labels" would leave a real obligation unmeasured while the run went green. **If you add a shape it
  does not know, widen the reader and pin the new shape as a test; do not loosen it.**
- **a `labels` key spelled in a form the reader does not read**, quoted (`"labels":`), spaced
  (`labels :`), cased differently, or written as YAML's explicit key. The empty list is what the
  reader answers for a template that declares nothing, and "declares nothing" is the answer that
  turns into a green run over an unmeasured obligation, so it has to be earned rather than fallen
  into. CRLF and lone-CR line breaks and a byte order mark opening the file are **read**, not
  refused: YAML says those spell the same declaration.
- **a near miss.** A label differing from a declared one only by letter case or surrounding
  whitespace is reported as a near miss naming both spellings and does **not** satisfy the
  obligation.

**No declared label at all is reported as no obligation to measure**, and said in those words, rather
than as every repository being covered.

### What the credential can and cannot see

The check runs with the **workflow's automatic `GITHUB_TOKEN` and no other credential**. It adds no
secret, no third-party package and no write of any kind: every read is a GET, and the job grants
`contents: read` and `issues: read` and nothing else.

**That token's permissions are limited to the repository that contains the workflow**, so what it
enumerates of the account's *other* repositories is what any anonymous reader sees: the **public**
ones. `GET /orgs/{account}` returns `public_repos` to anyone and returns `owned_private_repos` only
to a credential the account shows it to. So when the account record carries no private count, the
population this check proves complete is the account's public repositories, and **the report says
exactly that** rather than leaving a reader to assume otherwise. A private repository this credential
cannot see is outside the measurement. Run the same check with a credential that can see them and the
private count appears, the listing is held to it, and a listing that falls short fails.

### What it does not prove

- **Not triage.** It proves each declared label **exists** where a default template can apply it. It
  proves nothing about whether the label is applied well, watched, or means anything to anyone.
- **Not that the label stays.** It reads the state in front of it. A label deleted after a passing
  run is caught by the next run and not before, which is why the schedule is the load-bearing trigger
  rather than a backstop for the pull-request one: the state being measured lives in other
  repositories and changes with no commit here.
- **Nothing about any caller's pipeline.** This check is a same-repository workflow and is
  deliberately not `on: workflow_call`. The repositories calling this repository's reusables are
  untouched by it, and the test file asserts that no reusable workflow published here
  runs it.

## What the account inherits, and the two things it cannot

**Two documents this account owes a newcomer cannot be delivered the way the other four are, and
until 2026-09-03 that was an assumption nobody had read the page for.** The measurement, taken
against a copy of
[Creating a default community health file](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file)
fetched 2026-09-03:

| | |
|---|---|
| **the supported set, verbatim from its table** | *CODE_OF_CONDUCT.md*, *CONTRIBUTING.md*, discussion category forms, *FUNDING.yml*, issue and pull request templates with their *config.yml*, *SECURITY.md*, *SUPPORT.md* |
| **a governance file** | absent from that table. The string `governance` occurs zero times on the page |
| **a license** | ruled out in the page's own words: "You cannot create a default license file. License files must be added to individual repositories so the file will be included when a project is cloned, packaged, or downloaded." |

**So the answer to "who decides, and how" travels in the contributing guide.**
[`CONTRIBUTING.md`](CONTRIBUTING.md) is served account-wide, and the governance answer is written
inline in it under "Who decides, and how", so a reader who only ever sees that one file still gets
it; [`GOVERNANCE.md`](GOVERNANCE.md) holds the long version for whoever follows the link. That long
version is reached by a link and is never served: it is not a supported type, so it appears in no
repository but this one. Putting the answer only in `GOVERNANCE.md` and linking to it would have
shipped the reach without the answer, which is the shape of the claim this section exists to refuse.

**And the license is this repository's own.** [`LICENSE`](LICENSE) is MIT, copyright Cosyte LLC,
and it covers `cosyte/.github` and nothing else. Every other `@cosyte/*` repository states its terms
in its own tree or states none; this file cannot supply them, and the contributing guide now says so
rather than leaving "the same terms as the repository you're contributing to" pointing at nothing.

**The limit, stated rather than papered over: a repository with its own `CONTRIBUTING.md` gets none
of this.** The override is per type, so its guide replaces this one whole and takes the inline
governance answer with it. A caller of the workflows is not a repository covered, and the coverage
check above is the thing that measures which are, per type, rather than assuming.

**Every pointer in a defaulted file here is a full URL, not a relative path.** A rendered default is
read from a page belonging to the repository it renders in, and the source documents no resolution
for a relative link in that position, in either direction. An absolute URL is correct under both
readings and a relative one is correct under at most one, so the defaulted files carry absolute
URLs and [`test/governance-surface.test.mjs`](test/governance-surface.test.mjs) fails the run on a
relative link in any of them, the defaulted issue templates and their `config.yml` included, where
the pointer is a `url:` field rather than a link.

**That test also holds the rest of this section, and a negation counts where it attaches.** It reads
every tracked markdown document and fails naming the one that asserts account-wide reach for a
governance file or for the license, and it fails if `LICENSE` and the contributing guide's
`## Licensing` section stop agreeing. The assertion it hunts is ordinarily written with a negative
in it, because the mechanism it borrows is "a repository with no file of its own gets this
account's", so a check that skipped every sentence carrying `no` would skip the ordinary spellings
of the claim along with it: that is a green run over prose nothing read. A denial therefore has to
sit beside the assertion, inside the same clause, to cover it. Correct prose that puts one a few
words the wrong side of that line reads as a claim and reds this repository's own run, which is the
cheap direction to be wrong in: one edit here, against a promise nobody out there can see is false.

## The pull request title check

[`pr-title.yml`](.github/workflows/pr-title.yml) holds a pull request's title to Conventional
Commits, because a squash merge makes the title the commit that lands:

```text
<type>(<scope>)!: <description>
```

- **Type:** `feat`, `fix`, `docs`, `chore`, `ci`, `build`, `refactor`, `test`, `perf`, `revert`, or
  `style`, in lower case.
- **Scope:** required, in parentheses. Lower-case letters, digits, `.`, `_`, `/` and `-`, starting with a letter or a
  digit.
- **`!`:** optional, after the scope, for a breaking change.
- **Description:** one space after the colon, then anything that does not start with a space.

So `fix(parser): keep the escape sequence in OBX-5` passes, and `Version Packages`,
`Revert "feat: x"`, `Feat: x` and `fix: keep the escape sequence` (no scope) do not. [`test/pr-title.test.mjs`](test/pr-title.test.mjs) runs the
workflow's own step against those titles and more.

**The rule lives in the workflow, not in the caller.** The em-dash and public-surface gates run a
command the caller names, because what they scan is the caller's own tree. A title rule is the same
in every repository, so it is one bash step here, with no input, no checkout and no action.

**The titles our own automation writes pass it.** `release.yml` titles the "Version Packages" pull
request and its commit `chore(release): version packages`, since the changesets default,
`Version Packages`, would fail. This repository's Dependabot config sets the `chore` prefix with
`include: scope`, so its titles read `chore(deps): bump ...`. A caller whose Dependabot config sets
no prefix gets whatever Dependabot infers from the repository's history, which is a guess and not a
rule, so it sets the same two lines before it requires the check.

**It fails on an event with no pull request, rather than passing.** A job skipped by a condition
satisfies a required context
([What a skipped required context does to a merge](#what-a-skipped-required-context-does-to-a-merge)),
so the job carries none, and a `push` or `merge_group` run reds with a message saying to call it
from `pull_request`.

## The em-dash gate

Cosyte never uses the em dash. Not in a file, not in a commit message,
not in a pull-request title or body. [`scripts/check-no-emdash.mjs`](scripts/check-no-emdash.mjs)
enforces it, [`.github/workflows/no-emdash.yml`](.github/workflows/no-emdash.yml) runs it, and
[`test/check-no-emdash.test.mjs`](test/check-no-emdash.test.mjs) proves it still bites. Run it
locally with `node scripts/check-no-emdash.mjs`; there is no `pnpm` script because this repository
has no `package.json`, which is also why the gate is Node builtins only.

**It refuses the en dash too** (owner decision, 2026-11-07), in the same seven spellings as the em
dash. Write a range with "to". One en dash is exempt, by its exact place: the frozen hl7 v0.0.2
changeset fixture quotes a spec section range, and the gate refuses a run that does not find it
there, so the exemption cannot outlive its subject.

**It landed with its sweep, in one commit.** 98 literal occurrences across 19 of the 45 tracked
files, plus 5 JavaScript escapes, rewritten in the same change. A gate landing before its sweep reds
`main` on arrival; a sweep landing before its gate grows the character back on the next session.

**The sweep changed comments and human-readable strings only, and that restriction is specific to
this repository.** A caller at `@main` runs the YAML as it stands, so a mistake in it reds every
such caller at once, and a required job gates all of its steps, so renaming a job id detaches any
ruleset entry naming it without error. Every workflow and `dependabot.yml` was verified to parse to a
byte-identical tree before and after: no job id, step, condition, `run:` body, `uses:` ref or input or
output name moved. **Keep that discipline when you fix a red here.**

**One trap measured during that sweep, because it is the exact shape a careless fix takes.** A colon
is the usual replacement for an em dash, and an unquoted YAML plain scalar cannot contain one
followed by a space. Rewriting an issue-form `label:` value that way produces a file that no longer
parses, on a surface every repository in the org inherits without asking. Inside a block scalar (`|`)
a colon is fine. Use a comma when you are not sure.

### Two jobs, and only one of them may ever be required

`no-emdash` scans tracked files and tracked filenames. Nothing outside this repository can put an em
dash into one, so it is safe to require and it should be required.

`no-emdash-messages` scans the pull-request title, body and commit range, which is the half no local
pre-commit hook can see: a new file is untracked so a scan of the index misses it, and nothing local
sees a PR body at all. **It must never be a required context.** Dependabot composes a PR body by
pasting the dependency's upstream release notes into it, em dashes included, and `dependabot.yml`
keeps a standing weekly `github-actions` schedule here, so such a pull request arrives on someone
else's clock indefinitely. (Stated as the configuration rather than as a count of open pull
requests, which goes stale between sessions.) Requiring it would block a dependency bump on prose
nobody here wrote.
Nor is an actor `if:` a fix, and **the reason stated here until 2026-08-07 was the wrong way round**.
It does not leave the check pending. A job skipped by a conditional satisfies its required context
(measured in `#46`, see "What a skipped required context does to a merge" above), so requiring this
one behind `if: github.actor != 'dependabot[bot]'` would produce a gate that quietly stops gating on
exactly the pull requests the condition names, while the ruleset goes on listing it as required.
That is worse than not requiring it, because nothing distinguishes it from a gate that ran.

Making `no-emdash` required has a precondition rather than a date: a context may not be required
before its workflow has completed on `main`, or every PR sits pending and unmergeable with nothing
saying why. Read the context name off a live check run, never off a workflow's `name:`. The current
state is derivable rather than quotable:

```bash
gh api repos/cosyte/.github/rulesets/19990161 \
  --jq '.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks'
```

### Nothing is exempt, and that is a strengthening

Sibling copies of this gate partition the tree into "scanned" and "declared binary", because they
track vendored `.tgz` archives where a DEFLATE stream can hold the three bytes by coincidence. This
repository tracks no binary and keeps no changelog archive, so there is no partition and no skip
path: every tracked file is read in full, `scanned` always equals `git ls-files`, and a `binary`
attribute is refused rather than honored.

That matters because a refuter defeated the sibling's partition twice with a one-line path exclusion:
first by accounting the skipped paths into the declared-binary bucket so the arithmetic balanced,
then, once that was closed, by routing the identical exclusion through the scanned bucket, leaving
every asserted field byte-identical to an honest run. With no skip path there is no bucket to route
anything into, and the test suite recomputes the total bytes read **independently**, from
`git ls-files` plus `statSync`, because an in-script invariant is satisfied by the same edit that
breaks it. Both mutations are pinned as test cases rather than described.

**The bound, named rather than chased:** the gate and its tests are both files a mutator is editing,
so a mutation that ACCOUNTS for a file without reading it still passes with the suite green: the
cheapest one takes each path's `statSync` size, adds it to both totals, and skips the read, so every
number reconciles. No assertion inside a repository closes that class, only raises its cost. It is
now a block that measures a file in order to avoid opening it, which is visibly incoherent in
review. That is the stopping point, and the reason not to add a fourth rung chasing it.

### Known limits

- It matches U+2014 as UTF-8, plus the percent-encoding, the three HTML character references, and
  both JavaScript escapes. An em dash in some other charset (a CP1252 `0x97` fixture, a UTF-16
  document) scans clean. There is none today.
- The PCRE source spelling of the codepoint is deliberately **not** banned. It is how a PCRE-based
  scanner names this codepoint, and `test/fixtures/hl7-v0.0.2/changeset/emdash-ci-gate.md` carries
  one inside a code span: that fixture is a real captured changeset and its bytes are the input a
  release-notes test asserts on.
- `scripts/release-notes.mjs` and `scripts/release-diff.mjs` build their dash constants with
  `String.fromCodePoint` rather than a JavaScript escape. Those constants are operative, since the
  release-notes gate refuses a release body containing an em dash and has to be able to name the
  character. Assembling it keeps the ban total without exempting the one file that enforces it. **Do
  not answer a red here by adding an exclusion; assemble the spelling instead.**

The rule these enforce is our writing standard: no em dash and no en dash anywhere, and a sentence
that seems to need one is rewritten.

## Security

Report a vulnerability privately, as the [security policy](SECURITY.md) describes, never in a public
issue.

### PHI and safety

This repository is public, and a merge is live at once. Synthetic data only: real patient data never
enters a file, a fixture, a log, or an issue. `ci.yml` runs a caller's own PHI scanner
(`pnpm phi-scan`) only when the caller sets `run-phi-scan: true`; the scanner is the caller's, not
this repository's.

## Contributing

The organization's [contributing guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md)
apply here, and [GOVERNANCE.md](GOVERNANCE.md) says who decides. Bug reports go to the
[issue tracker](https://github.com/cosyte/.github/issues), and questions and ideas to
[Discussions](https://github.com/cosyte/.github/discussions), as [SUPPORT.md](SUPPORT.md) says.
Read [Run the checks](#run-the-checks) before you open a pull request, and title it in Conventional
Commits form with a scope, as [The pull request title check](#the-pull-request-title-check)
describes.

## License

MIT, Copyright (c) 2026 Cosyte LLC. See [LICENSE](LICENSE).

---

_Built by [Cosyte](https://cosyte.com)._
