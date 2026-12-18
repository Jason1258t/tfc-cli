# cli/ — the `tfc` app (`@tfc/cli`)

## Repository context

This repository is mounted at `cli/` in the
[tfc-plans composition](https://github.com/Jason1258t/tfc-plans).
Read its [AGENTS.md](https://github.com/Jason1258t/tfc-plans/blob/main/AGENTS.md) for shared workflow and language rules.
Run dependency installation and integration checks from that composition's root, never from this package.
Commit package changes here first; after they reach this repository's `origin/main`, update the composition's gitlink.

Human docs — [cli/README.md](README.md), [docs/tfc-app.md](https://github.com/Jason1258t/tfc-plans/blob/main/docs/tfc-app.md); plan — `docs/plans/pack-cli.md`.

- Players run it as one file: `npm run tfc:dist` (`scripts/tfc-dist.mjs`) bundles `tfc.mjs` with esbuild and checks
  that only `cli/`, `@tfc/pack-server` helpers, the listed `@tfc/core` modules and `fflate` got in. A new import from
  core or pack-server — add it to that allowlist and to `buildVersion` there.
- Other packages — `@tfc/core/<module>`, `@tfc/pack-server/<module>`, `@jason1258t/mc-instance-inspector/<module>`
  (instance detection and jar mod ids, declared in `package.json`); never `../server/…` or `../scripts/…`.
  `tfc build` loads `@tfc/scripts/pack` by a path in a variable on purpose: builders
  must not get into the players' file.
- Config and agent key — `lib/config.mjs` (`~/.config/tfc/config.json`, `%APPDATA%\tfc\config.json`); scripts take it
  as `@tfc/cli/config`.
- Output and messages are Russian; the app runs on Windows, macOS and Linux — paths via `node:path`, no shell.
- Version: before a `tfc:dist` for the site bump `cli/package.json` once per release — `npm run tfc:bump -- patch|minor|major`
  (rule — docs/tfc-app.md «Версии tfc»); the build number grows by itself. `tfc:dist` refuses an unbumped release.
