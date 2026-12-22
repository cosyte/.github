# Security policy

<!-- catalog:roster:start: test/package-lists.mjs checks this list against the package catalog. -->

This policy covers our 14 open-source libraries and Pathways:

- one library for each of 8 standards: `@cosyte/hl7`, `@cosyte/mllp`, `@cosyte/fhir`,
  `@cosyte/ccda`, `@cosyte/x12`, `@cosyte/ncpdp`, `@cosyte/astm`, and `@cosyte/dicom`;
- 6 libraries built on them: `@cosyte/terminology`, `@cosyte/transform`, `@cosyte/deid`,
  `@cosyte/synth`, `@cosyte/dates`, and `@cosyte/cli`;
- each library on its current release line: synth on the 0.1 line, astm, transform, and dates on
  the 0.3 line, and the others on the 0.2 line;
- [Pathways](https://github.com/cosyte/pathways), our integration engine, released on the 0.0 line
  and still in development;
- the shared build, lint, and test tooling they use, in
  [cosyte/config](https://github.com/cosyte/config) and
  [cosyte/.github](https://github.com/cosyte/.github).

<!-- catalog:roster:end -->

## Reporting a vulnerability

Report security issues **privately**. Do not open a public issue, and do not include real patient
data in a report. Either of these routes reaches us:

- **GitHub private vulnerability reporting** on the affected repository: open its **Security** tab
  and choose **Report a vulnerability**, or go straight to
  `https://github.com/cosyte/<repository>/security/advisories/new`.
- **Email** to [security@cosyte.com](mailto:security@cosyte.com), with `SECURITY` in the subject
  line.

Tell us the package and version (for Pathways run from source, the commit), what you found, and the smallest input
that reproduces it. Use **synthetic data only**, never real PHI (see below).

We aim to acknowledge a report within **5 business days**, and we keep you posted as we confirm,
fix, and release. We credit you in the advisory unless you would rather stay anonymous.

## Supported versions

<!-- catalog:lines:start: test/package-lists.mjs checks these lines against the package catalog. -->

- **The 14 libraries:** each library's current release line is supported: `@cosyte/synth` on
  the 0.1 line, `@cosyte/astm`, `@cosyte/transform`, and `@cosyte/dates` on the 0.3 line, and the
  others on the 0.2 line. We release each fix as a new version on a library's current line, so
  upgrade to its latest release to get it. Earlier lines, the 0.0.x releases included, are not
  supported and get no fixes.
- **Pathways:** released on the 0.0 line. We release each fix as a new version on that line, so
  upgrade to the latest release to get it.

<!-- catalog:lines:end -->

## What is in scope

The libraries parse, build, validate, and transform healthcare data in your own process. The risk
surface we care about most:

- Inputs that cause a crash, hang, unbounded memory use, or pathological backtracking. A malformed
  message should produce a typed error, never take down the process.
- Output that misrepresents the input in a way that could cause a downstream system to mishandle a
  record.
- `@cosyte/deid` output that keeps a value its de-identification policy says it removes.
- Any path that writes received data somewhere it should not, or leaks it into an error message or
  a log.
- In Pathways, which runs as a service: a way to reach a message or an endpoint without the
  credentials its configuration requires, a way to read messages stored encrypted at rest without
  the key, or PHI in a log, an error, or the health endpoint.

`@cosyte/ccda` requires `@xmldom/xmldom` and `@cosyte/dates` requires `temporal-polyfill` at
runtime. `@cosyte/cli` declares `@modelcontextprotocol/sdk` as an optional dependency and loads it
only when its MCP server starts. Some libraries declare `fast-check` as an optional peer dependency,
which npm does not install unless you do. No library requires any other package outside `@cosyte`,
so the third-party surface is small by design.

## A note on PHI

The libraries and Pathways are built to handle Protected Health Information, but a bug in them
never needs real PHI to reproduce it. Every report, fixture, and example must use synthetic
identifiers: fabricated names, MRNs, and dates. If you believe an issue can only be shown with real
data, say so in your private report and we will work out a safe way to confirm it. Never paste PHI
into an issue, a pull request, or an email.

## A note on compliance

We make no compliance claim about our software. The libraries are code that runs in your own
process and acts on the data you pass it; only `@cosyte/mllp` sends data over a network, to the
hosts you configure. Pathways receives, stores, and delivers messages as its configuration directs.
Whether a system built with them meets its legal obligations depends on how that system is built,
configured, and run, and that responsibility stays with the system's owner.
