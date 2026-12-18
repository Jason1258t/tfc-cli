# cli/ — the `tfc` app (`@tfc/cli`)

This repository is self-contained: build, checks and packaging run from a plain clone, without the
[tfc-plans](https://github.com/Jason1258t/tfc-plans) composition. Human docs — [README.md](README.md),
[docs/tfc-app.md](https://github.com/Jason1258t/tfc-plans/blob/main/docs/tfc-app.md); plan —
`docs/plans/pack-cli.md`.

## Setup and commands

```bash
npm ci            # @tfc/core (GitHub Release archive), inspector, fflate and dev tooling; @tfc/pack-server is an optional peer
npm run deps      # vendor pinned @tfc/pack-server into .cache/ + symlink into node_modules (network only on first run)
npm run build     # deps + dist: esbuild bundle + Node SEA binaries + tfc.tgz into dist-tfc/
npm run check     # syntax, prettier, pin verification, control build, smoke, npm pack --dry-run
npm run bump -- patch|minor|major   # release version in package.json (no git tag)
npm run tfc -- <command>            # run from sources (Node 24+)
```

Never commit `node_modules/`, `.cache/` or `dist-tfc/`.

## Other packages

- `@tfc/core/<module>` — common formats and pure functions from the GitHub Release tarball pinned in `package.json`
  and `package-lock.json` (same release archive the site composition uses).
- `@tfc/pack-server/<module>` — optional peerDependency in the composition; standalone it is vendored from the pinned
  source archive (`scripts/dep-pins.json`). Never `../server/…` or `../scripts/…`.
- `@jason1258t/mc-instance-inspector/<module>` — instance detection and jar mod ids from npm (declared in
  `package.json`).
- `tfc build` loads `@tfc/scripts/pack` by a path in a variable on purpose: builders must not get into the players'
  file. `tfc render` loads `@tfc/scripts/mcp/render` from `TFC_SCRIPTS_DIR` (a separate `tfc-scripts` checkout).
- Config and agent key — `lib/config.mjs` (`~/.config/tfc/config.json`, `%APPDATA%\tfc\config.json`); scripts take it
  as `@tfc/cli/config`.
- Output and messages are Russian; the app runs on Windows, macOS and Linux — paths via `node:path`, no shell.

## Versioning

`release` lives in `package.json` (`npm run bump`); the build number and the commit label are derived by
`scripts/tfc-dist.mjs`. Before a player-facing release, bump once — rule: docs/tfc-app.md «Версии tfc».
`scripts/tfc-dist.mjs` only _warns_ when the published site version is ahead: standalone builds never update the
site and never write `public/`.

## Distribution allowlist

`scripts/tfc-dist.mjs` bundles `tfc.mjs` and enforces an allowlist on esbuild's metafile: the program itself
(`tfc.mjs`, `lib/`), the @tfc/core modules it imports, the vendored `@tfc/pack-server` modules, the inspector
modules, their shared deps (`@jason1258t/mc-structure-tools`, the `mc-resources` ZIP-reader) and `fflate`. Anything
else (site scripts, other packages) fails the build. A new import from core or pack-server — extend the allowlist
deliberately.

## Dependency pins

`@tfc/core` is a GitHub Release tarball (`https://github.com/Jason1258t/tfc-core/releases/download/v0.1.0/…`),
installed by npm with its integrity recorded in `package-lock.json`; do not put it in `scripts/dep-pins.json`.
`@tfc/pack-server` is not on npm: `scripts/dep-pins.json` is the single source of its pin (repo, commit sha,
sha256), and `npm run deps` downloads, verifies and vendors it into `.cache/vendor/@tfc/pack-server`. Updating a
pin = an explicit commit; `npm ci` wipes the `node_modules` symlink — `npm run deps` (or `check`/`build`, which run
it) recreates it.

## Release and composition

A release is a GitHub Release in this repository tagged `<version>` (see the shared release rules): player
artifacts (four OS zips, `tfc.tgz`, installers, `version.json`, `SHA256SUMS`) plus the npm package tarball
`tfc-cli-<version>.tgz` used by consumers. The site composition `tfc-plans` still mounts this package as the `cli/`
submodule until its consumers switch to the pinned release (tracked as #898); its integration CI is
`component.yml` in `.github/workflows/ci.yml`. Agents' shared workflow rules:
[tfc-plans AGENTS.md](https://github.com/Jason1258t/tfc-plans/blob/main/AGENTS.md).
