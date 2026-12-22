# tfc-cli — the `tfc` app (`@tfc/cli`)

This repository is self-contained: build, checks and packaging run from a plain clone, without the
[tfc-plans](https://github.com/Jason1258t/tfc-plans) composition. Human docs — [README.md](README.md),
[docs/tfc-app.md](https://github.com/Jason1258t/tfc-plans/blob/main/docs/tfc-app.md); plan —
`docs/plans/pack-cli.md`.

## Setup and commands

```bash
npm ci            # @tfc/core and @tfc/pack-server (GitHub Release archives), inspector, fflate and dev tooling
npm run deps      # verify installed pinned packages and exports
npm run build     # deps + dist: esbuild bundle + Node SEA binaries + tfc.tgz into dist-tfc/
npm run check     # syntax, prettier, pin verification, control build, smoke, npm pack --dry-run
npm run bump -- patch|minor|major   # release version in package.json (no git tag)
npm run tfc -- <command>            # run from sources (Node 24+)
```

Never commit `node_modules/`, `.cache/` or `dist-tfc/`.

## Other packages

- `@tfc/core/<module>` — common formats and pure functions from the GitHub Release tarball pinned in `package.json`
  and `package-lock.json` (same release archive the site composition uses).
- `@tfc/pack-server/<module>` — direct dependency on the same immutable GitHub Release archive installed in the
  composition. Never `../server/…` or `../scripts/…`.
- `@jason1258t/mc-instance-inspector/<module>` — instance detection and jar mod ids from npm (declared in
  `package.json`).
- `tfc build` loads `@tfc/scripts/pack` by a path in a variable on purpose: builders must not get into the players'
  file. `tfc render` loads `@tfc/scripts/mcp/render` from `TFC_SCRIPTS_DIR` (the root of the separately installed `@tfc/scripts` package).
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
(`tfc.mjs`, `lib/`), the @tfc/core modules it imports, the installed `@tfc/pack-server` modules, the inspector
modules, their shared deps (`@jason1258t/mc-structure-tools`, the `mc-resources` ZIP-reader) and `fflate`. Anything
else (site scripts, other packages) fails the build. A new import from core or pack-server — extend the allowlist
deliberately.

## Dependency pins

`@tfc/core` and `@tfc/pack-server` are immutable GitHub Release tarballs installed by npm. URLs are pinned in
`package.json`; npm records and verifies their integrity via `package-lock.json`. `npm run deps` verifies
installed versions, paths and required exports; it never creates symlinks or downloads a second archive.

## Release and consumers

A release is a GitHub Release in this repository tagged `<version>` (see the shared release rules): player
artifacts (four OS zips, `tfc.tgz`, installers, `version.json`, `SHA256SUMS`) plus the npm package tarball
`tfc-cli-<version>.tgz` used by consumers. The site composition `tfc-plans` installs the pinned tarball; it does not
mount a `cli/` submodule. CI here is standalone — consumer checks run in the consumer's own CI. Agents' shared
workflow rules: [tfc-plans AGENTS.md](https://github.com/Jason1258t/tfc-plans/blob/main/AGENTS.md).
