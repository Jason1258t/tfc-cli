#!/usr/bin/env node
/**
 * Одна команда проверок репозитория — npm run check:
 *
 *   1. синтаксис (node --check) — tfc.mjs, lib/*.mjs, scripts/*.mjs;
 *   2. формат (prettier --check) — программа, скрипты, манифест и конфиг форматирования;
 *   3. пины зависимостей (npm run deps -- --verify) — кеш и вендор сверены с dep-pins.json;
 *   4. контрольная сборка текущей платформы (npm run build без выкладки) — allowlist дистрибутива;
 *   5. смоук собранного файла: `node tfc.mjs version` печатает версию;
 *   6. npm pack --dry-run — манифест npm-пакета валиден, состав разумный.
 *
 * Шаг 4 запускает полный deps без --verify перед сборкой: npm ci стирает node_modules вместе со ссылками
 * на вендор, а сборке они нужны (см. scripts/deps.mjs).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = path.join(ROOT, 'node_modules', '.bin');
const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const npmBin = fs.existsSync(npmCli) ? [process.execPath, npmCli] : ['npm'];

let failed = false;
const step = (title, fn) => {
  process.stdout.write(`[check] ${title} … `);
  try {
    fn();
    console.log('ок');
  } catch (e) {
    failed = true;
    console.log(`ОШИБКА\n${e.output ?? e.message}`);
  }
};

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opts });

const list = (dir, ext) =>
  fs
    .readdirSync(path.join(ROOT, dir))
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => path.join(dir, f));

const targets = {
  'win-x64': 'win-x64',
  'macos-arm64': 'macos-arm64',
  'macos-x64': 'macos-x64',
  'linux-x64': 'linux-x64',
};
const currentTarget =
  targets[
    process.platform === 'darwin' ? (process.arch === 'arm64' ? 'macos-arm64' : 'macos-x64') : `${process.platform}-x64`
  ];

// 1. Синтаксис
step('node --check', () => {
  const files = ['tfc.mjs', ...list('lib', '.mjs'), ...list('scripts', '.mjs')];
  for (const f of files) run(process.execPath, ['--check', f]);
});

// 2. Формат (README.md включён: проверено, что проходит без переформатирования)
step('prettier --check', () => {
  run(
    path.join(BIN, 'prettier'),
    [
      '--check',
      'tfc.mjs',
      ...list('lib', '.mjs'),
      ...list('scripts', '.mjs'),
      'scripts/dep-pins.json',
      '.prettierrc',
      'package.json',
      'README.md',
    ],
    { stdio: 'pipe' },
  );
});

// 3. Пины: кеш и вендор соответствуют dep-pins.json (без сети и ссылок)
step('deps --verify', () => run(process.execPath, ['scripts/deps.mjs', '--verify'], { stdio: 'pipe' }));

// 4. Контрольная сборка текущей платформы во временную папку .cache (нужны ссылки на вендор)
step(`сборка ${currentTarget ?? '—'}`, () => {
  if (!currentTarget) throw new Error('платформа без сборочной цели — контрольная сборка пропущена');
  // npm ci стирает ссылку на вендор вместе с node_modules — восстановим её перед сборкой (идемпотентно)
  if (!fs.existsSync(path.join(ROOT, 'node_modules', '@tfc', 'pack-server')))
    run(process.execPath, ['scripts/deps.mjs'], { stdio: 'pipe' });
  const out = path.join(ROOT, '.cache', 'check-dist');
  fs.rmSync(out, { recursive: true, force: true });
  run(process.execPath, ['scripts/tfc-dist.mjs', '--only', currentTarget, '--out', out], { stdio: 'pipe' });
});

// 5. Смоук: собранный esm-файл отвечает на version
step('смоук version', () => {
  if (!currentTarget) throw new Error('нет контрольной сборки — смоук пропущен');
  const bundle = path.join(ROOT, '.cache', 'tfc-dist', 'npm', 'tfc.mjs');
  if (!fs.existsSync(bundle)) throw new Error('нет собранного файла .cache/tfc-dist/npm/tfc.mjs');
  const out = run(process.execPath, [bundle, 'version'], { stdio: 'pipe' });
  const { version: release } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (!out.includes(release)) throw new Error(`в выводе нет версии ${release}:\n${out.trim()}`);
});

// 6. Манифест пакета: состав разумный — программа, lib и установщики; служебных папок нет
step('npm pack --dry-run', () => {
  const [info] = JSON.parse(run(npmBin[0], [...npmBin.slice(1), 'pack', '--dry-run', '--json'], { stdio: 'pipe' }));
  const paths = info.files.map((f) => f.path);
  const need = ['tfc.mjs', 'lib/version.mjs', 'install/install.sh', 'install/install.ps1', 'README.md'];
  const missing = need.filter((f) => !paths.includes(f));
  if (missing.length) throw new Error(`в пакете нет: ${missing.join(', ')}`);
  const extra = paths.filter((p) => /^(scripts|\.github|\.cache|node_modules|dist-tfc)\//.test(p) || p === 'AGENTS.md');
  if (extra.length) throw new Error(`в пакете лишнее: ${extra.join(', ')}`);
  console.log(`${info.filename}: ${info.files.length} файлов, ${(info.size / 1024).toFixed(0)} кБ`);
});

if (failed) {
  console.error('[check] есть ошибки — см. выше');
  process.exit(1);
}
console.log('[check] все проверки прошли');
