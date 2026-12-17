# cli/ — the `tfc` app (`@tfc/cli`)

This repository is self-contained: build, checks and packaging run from a plain clone, without the
[tfc-plans](https://github.com/Jason1258t/tfc-plans) composition. Human docs — [README.md](README.md),
[docs/tfc-app.md](https://github.com/Jason1258t/tfc-plans/blob/main/docs/tfc-app.md); plan —
`docs/plans/pack-cli.md`.

## Setup and commands

```bash
npm ci            # dev tooling (esbuild, postject, prettier); @tfc/* are optional peers, not installed
npm run deps      # vendor pinned sources into .cache/ + symlink into node_modules (network only on first run)
npm run build     # deps + dist: esbuild bundle + Node SEA binaries + tfc.tgz into dist-tfc/
npm run check     # syntax, prettier, pin verification, control build, smoke, npm pack --dry-run
npm run bump -- patch|minor|major   # release version in package.json (no git tag)
npm run tfc -- <command>            # run from sources (Node 24+: .ts in vendored @tfc/core needs strip-types)
```

Never commit `node_modules/`, `.cache/` or `dist-tfc/`.

## Versioning

`release` lives in `package.json` (`npm run bump`); the build number and the commit label are derived by
`scripts/tfc-dist.mjs`. Before a player-facing release, bump once — rule: docs/tfc-app.md «Версии tfc».
`scripts/tfc-dist.mjs` only _warns_ when the published site version is ahead: standalone builds never update the
site.

## Distribution allowlist

`scripts/tfc-dist.mjs` bundles `tfc.mjs` and enforces an allowlist on esbuild's metafile: the program itself
(`tfc.mjs`, `lib/`), the vendored `@tfc/core` / `@tfc/pack-server` modules it imports, their shared dep
`@jason1258t/mc-structure-tools`, and `fflate`. Anything else (site scripts, other packages) fails the build. A
new import from `@tfc/*` — extend the allowlist deliberately.

## Dependency pins

`@tfc/core` and `@tfc/pack-server` are not on npm. They are vendored from archives pinned in
`scripts/dep-pins.json` (repo, commit sha, sha256 — the single source of truth). Updating a pin = an explicit
commit of that file; `npm run deps` re-downloads and re-verifies. `npm ci` wipes the `node_modules` symlinks —
`npm run deps` (or `check`/`build`, which run it) recreates them.

## Composition

The package is also mounted as the `cli/` submodule of tfc-plans; its integration CI is
`component.yml` (kept in `.github/workflows/ci.yml`). The site build for players is produced by the composition
before host publication (#897); when the composition bumps the cli gitlink it regenerates its root lockfile
(this package's manifest uses optional peerDependencies for `@tfc/*`). Agents' shared workflow rules:
[tfc-plans AGENTS.md](https://github.com/Jason1258t/tfc-plans/blob/main/AGENTS.md).
