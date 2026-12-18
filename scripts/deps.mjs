#!/usr/bin/env node
/**
 * Вендоринг закреплённого @tfc/pack-server — так репозиторий работает сам по себе, без композиции tfc-plans
 * (в npm-реестре пакета нет, а релиза tfc-server пока нет). @tfc/core ставится npm'ом из GitHub Release (запись
 * в package.json/package-lock.json), @jason1258t/mc-instance-inspector и fflate — из npm.
 *
 * Единственный источник пина pack-server — scripts/dep-pins.json: архив качается по HTTPS, сверяется по SHA-256
 * и распаковывается в .cache/vendor/@tfc/pack-server; для запуска из исходников (node tfc.mjs, esbuild) в
 * node_modules кладётся ссылка на вендор. Тёплый кеш работает без сети: повторный запуск ничего не перекачивает.
 * Обновление пина — явный коммит dep-pins.json (никаких плавающих веток).
 *
 *   npm run deps [-- --verify]   # --verify: только сверить кеш, хеш и вендор; без сети и без ссылки (для CI)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractTarGz } from './tar.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE = path.join(ROOT, '.cache', 'deps');
const VENDOR = path.join(ROOT, '.cache', 'vendor', '@tfc', 'pack-server');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const VERIFY = process.argv.includes('--verify');

const NPM_NAME = '@tfc/pack-server';
/** Файлы, без которых вендор программе бесполезен (сверяются в --verify) */
const REQUIRED = ['package.json', 'lib/paths.mjs', 'lib/datapacks.mjs', 'lib/schematic-nbt.mjs'];

const pins = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'dep-pins.json'), 'utf8'));

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const log = (msg) => console.log(`[deps] ${msg}`);

/** Архив пина: из кеша или с codeload.github.com; SHA-256 сверяется всегда, чужому архиву хода нет */
async function fetchArchive(pin, archive) {
  const hint =
    `Нет сети? Первый запуск «npm run deps» требует доступ к codeload.github.com; ` +
    `либо скачайте архив сами и положите его как ${path.relative(ROOT, archive)} (SHA-256: ${pin.sha256}).`;
  let res;
  try {
    res = await fetch(pin.url);
  } catch (e) {
    throw new Error(`не удалось скачать ${pin.url}: ${e.message}. ${hint}`);
  }
  if (!res.ok) throw new Error(`${pin.url}: ${res.status} — архив пина ${pin.name} не скачался. ${hint}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== pin.sha256)
    throw new Error(
      `архив ${pin.name} не совпал с пином: получен SHA-256 ${got}, в dep-pins.json ${pin.sha256} — не использую`,
    );
  return buf;
}

/** Распаковка в вендор: в архиве tfc-server нужен каталог pack-server/ */
function vendorize(pin, archive) {
  const tmp = path.join(CACHE, `extract-${pin.name}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  extractTarGz(archive, tmp);
  const entries = fs.readdirSync(tmp);
  if (entries.length !== 1) throw new Error(`в архиве пина ${pin.name} не один корень: ${entries.join(', ')}`);
  const src = path.join(tmp, entries[0], 'pack-server');
  if (!fs.existsSync(path.join(src, 'package.json')))
    throw new Error(`в архиве пина ${pin.name} нет package.json в pack-server/`);
  fs.rmSync(VENDOR, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(VENDOR), { recursive: true });
  fs.cpSync(src, VENDOR, { recursive: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  log(`${NPM_NAME} ${pin.version} → ${path.relative(ROOT, VENDOR)}`);
  return VENDOR;
}

/** Ссылка node_modules/@tfc/pack-server → вендор; идемпотентно, существующую верную не трогает */
function link(target) {
  const linkPath = path.join(NODE_MODULES, ...NPM_NAME.split('/'));
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  const want = path.resolve(target);
  const st = fs.lstatSync(linkPath, { throwIfNoEntry: false });
  if (st && !st.isSymbolicLink())
    throw new Error(
      `${path.relative(ROOT, linkPath)} занят настоящей ${st.isDirectory() ? 'папкой' : 'файлом'} — ` +
        'уберите его: сюда ставится ссылка на вендор (.cache/vendor)',
    );
  if (st) {
    const cur = path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath));
    if (fs.existsSync(cur) && fs.realpathSync(cur) === fs.realpathSync(want)) return;
    fs.rmSync(linkPath);
  }
  // Junction не требует прав администратора и работает с папками
  if (process.platform === 'win32') fs.symlinkSync(want, linkPath, 'junction');
  else fs.symlinkSync(path.relative(path.dirname(linkPath), want), linkPath, 'dir');
  log(`${path.relative(ROOT, linkPath)} → ${path.relative(ROOT, want)}`);
}

/** Вендор годен: package.json совпадает с пином, нужные программе файлы на месте */
function vendorValid(pin) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(VENDOR, 'package.json'), 'utf8'));
    return (
      pkg.name === NPM_NAME &&
      pkg.version === pin.version &&
      REQUIRED.every((rel) => fs.existsSync(path.join(VENDOR, rel)))
    );
  } catch {
    return false;
  }
}

async function main() {
  if (pins.length !== 1 || pins[0].name !== 'pack-server' || !pins[0].url || !pins[0].sha256)
    throw new Error('в dep-pins.json ожидается один пин pack-server (name, url, sha256, version)');
  const [pin] = pins;
  fs.mkdirSync(CACHE, { recursive: true });
  const archive = path.join(CACHE, `${pin.name}-${pin.sha}.tar.gz`);
  if (fs.existsSync(archive)) {
    const got = sha256(fs.readFileSync(archive));
    if (got !== pin.sha256)
      throw new Error(
        `в кеше ${path.relative(ROOT, archive)} лежит чужой архив (SHA-256 ${got}, пин ${pin.sha256}) — ` +
          'удалите файл и запустите снова',
      );
  } else {
    if (VERIFY)
      throw new Error(
        `нет архива пина ${pin.name} в кеше (${path.relative(ROOT, archive)}) — запустите «npm run deps» (нужна сеть при первом запуске)`,
      );
    log(`качаю ${pin.repo} @ ${pin.sha.slice(0, 12)}`);
    fs.writeFileSync(archive, await fetchArchive(pin, archive));
  }

  if (VERIFY) {
    if (!vendorValid(pin))
      throw new Error(`вендор неполон: нет годного ${NPM_NAME} ${pin.version} — запустите «npm run deps»`);
    const st = fs.lstatSync(path.join(NODE_MODULES, ...NPM_NAME.split('/')), { throwIfNoEntry: false });
    log(
      `пин в порядке (${NPM_NAME} ${pin.version}); ссылка node_modules: ${st?.isSymbolicLink() ? 'есть' : 'нет'} ` +
        '(для сборки из исходников запустите «npm run deps» без --verify)',
    );
    return;
  }

  if (!vendorValid(pin)) vendorize(pin, archive);
  link(VENDOR);
  log('вендор готов: node_modules/@tfc/pack-server → .cache/vendor (запуск из исходников и esbuild найдут пакет)');
}

main().catch((e) => {
  console.error(`[deps] ${e.message}`);
  process.exit(1);
});
