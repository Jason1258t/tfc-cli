#!/usr/bin/env node
/**
 * Вендоринг закреплённых исходников @tfc/core и @tfc/pack-server — так репозиторий работает сам по себе,
 * без композиции tfc-plans (в npm-реестре этих пакетов нет).
 *
 * Единственный источник пинов — scripts/dep-pins.json: архив качается по HTTPS, сверяется по SHA-256 и
 * распаковывается в .cache/vendor/@tfc/<имя>; внешние зависимости вендоренного core ставятся npm'ом рядом
 * (.cache/vendor/node_modules). Для запуска из исходников (node tfc.mjs, esbuild) в node_modules кладутся
 * ссылки на вендор. Тёплый кеш работает без сети: повторный запуск ничего не перекачивает. Обновление пина —
 * явный коммит dep-pins.json (никаких плавающих веток).
 *
 *   npm run deps [-- --verify]   # --verify: только сверить кеш, хеши и вендор; без сети и без ссылок (для CI)
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractTarGz } from './tar.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE = path.join(ROOT, '.cache', 'deps');
const VENDOR = path.join(ROOT, '.cache', 'vendor');
// Вендоренные пакеты — в .cache/vendor/@tfc/<имя>, а не внутри node_modules: Node отказывается преобразовывать
// TypeScript под node_modules («Stripping types is currently unsupported…»), а отсюда ведутся ссылки для запуска
// из исходников. Внешние зависимости этих пакетов npm ставит рядом — в .cache/vendor/node_modules.
const VENDOR_PKGS = path.join(VENDOR, '@tfc');
const VENDOR_MODULES = path.join(VENDOR, 'node_modules');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const VERIFY = process.argv.includes('--verify');

/** npm-имя пакета по имени пина из dep-pins.json */
const NPM_NAME = { core: '@tfc/core', 'pack-server': '@tfc/pack-server' };
/** Файлы, без которых вендор программе бесполезен (сверяются в --verify) */
const REQUIRED = {
  core: ['package.json', 'src/addonVersions.ts', 'src/datapackFiles.ts', 'src/nbt.ts', 'src/schematicFile.ts'],
  'pack-server': ['package.json', 'lib/paths.mjs', 'lib/datapacks.mjs', 'lib/schematic-nbt.mjs'],
};

const pins = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'dep-pins.json'), 'utf8'));

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const log = (msg) => console.log(`[deps] ${msg}`);

/** CLI npm рядом с текущим Node: работает и на Windows, где spawn 'npm' без .cmd не находит команду */
function npm(args, opts = {}) {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const argv = fs.existsSync(cli) ? [process.execPath, cli, ...args] : ['npm', ...args];
  execFileSync(argv[0], argv.slice(1), { ...opts, stdio: opts.stdio ?? 'inherit' });
}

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

/** Распаковка в вендор: у core корнем пакета служит корень архива, у pack-server — его поддерево pack-server/ */
function vendorize(pin, archive) {
  const npmName = NPM_NAME[pin.name];
  const tmp = path.join(CACHE, `extract-${pin.name}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  extractTarGz(archive, tmp);
  const entries = fs.readdirSync(tmp);
  if (entries.length !== 1) throw new Error(`в архиве пина ${pin.name} не один корень: ${entries.join(', ')}`);
  let src = path.join(tmp, entries[0]);
  if (pin.name === 'pack-server') src = path.join(src, 'pack-server');
  if (!fs.existsSync(path.join(src, 'package.json')))
    throw new Error(
      `в архиве пина ${pin.name} нет package.json в ${pin.name === 'pack-server' ? 'pack-server/' : 'корне'}`,
    );
  const vendored = path.join(VENDOR_PKGS, npmName.split('/')[1]);
  fs.rmSync(vendored, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(vendored), { recursive: true });
  fs.cpSync(src, vendored, { recursive: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  log(`${npmName} ${pin.version} → ${path.relative(ROOT, vendored)}`);
  return vendored;
}

/** Ссылка node_modules/@tfc/<имя> → вендор; идемпотентно, существующую верную не трогает */
function link(npmName, target) {
  const linkPath = path.join(NODE_MODULES, ...npmName.split('/'));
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

const linkState = (npmName) => {
  const st = fs.lstatSync(path.join(NODE_MODULES, ...npmName.split('/')), { throwIfNoEntry: false });
  return st?.isSymbolicLink() ? 'есть' : 'нет';
};

/** Вендор годен: package.json совпадает с пином, нужные программе файлы на месте */
function vendorValid(npmName, pin) {
  const vendored = path.join(VENDOR_PKGS, npmName.split('/')[1]);
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(vendored, 'package.json'), 'utf8'));
    return (
      pkg.name === npmName &&
      pkg.version === pin.version &&
      REQUIRED[pin.name].every((rel) => fs.existsSync(path.join(vendored, rel)))
    );
  } catch {
    return false;
  }
}

async function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  const seen = new Map(); // npm-имя → { pin, archive }
  for (const pin of pins) {
    const npmName = NPM_NAME[pin.name];
    if (!npmName || seen.has(npmName))
      throw new Error(`в dep-pins.json неверный пин «${pin.name}» — знаю только: ${Object.keys(NPM_NAME).join(', ')}`);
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
    seen.set(npmName, { pin, archive });
  }

  // Внешние зависимости вендоренного core — рядом с ним в .cache/vendor: синтетический package.json с версиями
  // ровно из закреплённого архива, npm ставит их в .cache/vendor/node_modules. Пропуск — если уже стоят под тем же пином.
  const corePin = pins.find((p) => p.name === 'core');
  const marker = `${JSON.stringify({ core: corePin.sha })}\n`;
  const markerFile = path.join(VENDOR, '.tfc-deps.json');
  const filled =
    fs.existsSync(VENDOR_MODULES) &&
    fs.readdirSync(VENDOR_MODULES).filter((n) => n !== '.package-lock.json').length > 0;
  const marked = fs.existsSync(markerFile) && fs.readFileSync(markerFile, 'utf8') === marker;
  if (VERIFY) {
    if (!filled || !marked) throw new Error('внешние зависимости вендора не установлены — запустите «npm run deps»');
    for (const [npmName, { pin }] of seen)
      if (!vendorValid(npmName, pin))
        throw new Error(`вендор неполон: нет годного ${npmName} ${pin.version} — запустите «npm run deps»`);
    const links = [...seen.keys()].map((n) => `${n} — ${linkState(n)}`).join(', ');
    log(
      `пины в порядке (${pins.map((p) => `${NPM_NAME[p.name]} ${p.version}`).join(', ')}); ` +
        `ссылки node_modules: ${links} (для сборки из исходников запустите «npm run deps» без --verify)`,
    );
    return;
  }

  // npm ставит ВПЕРЕДИ распаковки: он вычищает из .cache/vendor/node_modules всё, чего нет в его package.json
  // (в том числе вендоренные @tfc/*), поэтому дерево пакета копируется после него (а до npm — временно, чтобы
  // взять из закреплённого архива список его зависимостей).
  if (!(filled && marked)) {
    const coreEntry = seen.get('@tfc/core');
    if (!vendorValid('@tfc/core', corePin)) vendorize(corePin, coreEntry.archive);
    const corePkg = JSON.parse(fs.readFileSync(path.join(VENDOR_PKGS, 'core', 'package.json'), 'utf8'));
    fs.writeFileSync(
      path.join(VENDOR, 'package.json'),
      `${JSON.stringify(
        {
          name: 'tfc-vendor',
          private: true,
          description: 'Внешние зависимости вендоренных @tfc/* — ставит scripts/deps.mjs, версии из dep-pins.json',
          dependencies: corePkg.dependencies,
        },
        null,
        2,
      )}\n`,
    );
    log('ставлю внешние зависимости вендоренного @tfc/core (npm install)');
    npm(['install', '--prefix', VENDOR, '--no-audit', '--no-fund', '--loglevel=error']);
    fs.writeFileSync(markerFile, marker);
  }

  for (const [npmName, { pin, archive }] of seen) if (!vendorValid(npmName, pin)) vendorize(pin, archive);
  for (const npmName of seen.keys()) link(npmName, path.join(VENDOR_PKGS, npmName.split('/')[1]));
  log('вендор готов: node_modules/@tfc/* → .cache/vendor (запуск из исходников и esbuild найдут пакеты)');
}

main().catch((e) => {
  console.error(`[deps] ${e.message}`);
  process.exit(1);
});
