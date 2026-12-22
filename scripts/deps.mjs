#!/usr/bin/env node
/** Проверка автономной установки закреплённых пакетов. npm ci проверяет integrity архивов из lockfile. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const manifest = read(path.join(ROOT, 'package.json'));
const lock = read(path.join(ROOT, 'package-lock.json'));
const dependencies = {
  '@tfc/core': { repo: 'tfc-core', archive: 'tfc-core', modules: ['addonVersions', 'datapackFiles', 'nbt'] },
  '@tfc/pack-server': {
    repo: 'tfc-server',
    archive: 'tfc-pack-server',
    modules: ['paths', 'datapacks', 'schematic-nbt'],
  },
};

for (const [name, { repo, archive, modules }] of Object.entries(dependencies)) {
  const url = manifest.dependencies[name];
  const entry = lock.packages[`node_modules/${name}`];
  const dir = path.join(ROOT, 'node_modules', ...name.split('/'));
  const pkg = read(path.join(dir, 'package.json'));
  if (
    url !== `https://github.com/Jason1258t/${repo}/releases/download/v${pkg.version}/${archive}-${pkg.version}.tgz` ||
    pkg.name !== name ||
    entry?.resolved !== url ||
    entry.version !== pkg.version ||
    !entry.integrity?.startsWith('sha512-') ||
    fs.lstatSync(dir).isSymbolicLink()
  ) {
    throw new Error(`${name}: ожидается установленная версия из закреплённого GitHub Release; запустите npm ci`);
  }
  for (const module of modules) await import(`${name}/${module}`);
  console.log(`[deps] ${name} ${pkg.version}: пин и экспорты в порядке`);
}
