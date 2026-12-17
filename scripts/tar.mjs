/**
 * Распаковка .tar.gz на чистом Node (zlib + разбор ustar/pax): внешний `tar` не нужен ни на одной ОС.
 * Достаточно для архивов GitHub (codeload) и дистрибутивов nodejs.org: файлы, папки, pax- и GNU-длинные имена.
 * Ссылки и специальные файлы не встречаются в этих архивах — при появлении пропускаются.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const octal = (buf) => {
  if (buf[0] & 0x80) {
    // base-256 (GNU, большие значения)
    let v = 0;
    for (const b of buf.subarray(1)) v = v * 256 + b;
    return v;
  }
  const s = buf.toString().replace(/\0.*$/, '').trim();
  return s ? parseInt(s, 8) : 0;
};

/** Записи pax-заголовка: «длина ключ=значение\n» подряд */
function paxRecords(data) {
  const recs = {};
  let off = 0;
  while (off < data.length) {
    const sp = data.indexOf(32, off);
    if (sp < 0) break;
    const len = Number(data.slice(off, sp).toString());
    const rec = data.slice(off + sp + 1, off + len - 1).toString(); // без завершающего \n
    const eq = rec.indexOf('=');
    if (eq > 0) recs[rec.slice(0, eq)] = rec.slice(eq + 1);
    off += len;
  }
  return recs;
}

/** Путь внутри dest без выхода за его пределы ('..' и абсолютные пути из архива — ошибка) */
function safeJoin(dest, name) {
  const file = path.resolve(dest, name.replace(/^\/+/, '').replaceAll('\\', '/'));
  if (file !== dest && !file.startsWith(dest + path.sep))
    throw new Error(`архив пытается выйти из папки назначения: ${name}`);
  return file;
}

/**
 * Распаковать archive (tar.gz) в папку dest; папка создаётся, имеющиеся файлы перезаписываются.
 * pick — необязательный фильтр по полному имени элемента: извлекаются только отобранные файлы и папки.
 */
export function extractTarGz(archive, dest, pick = null) {
  const raw = zlib.gunzipSync(fs.readFileSync(archive));
  dest = path.resolve(dest);
  fs.mkdirSync(dest, { recursive: true });
  let off = 0;
  let pax = null; // накопленные записи pax/GNU-заголовков для следующего элемента
  while (off + 512 <= raw.length) {
    const block = raw.subarray(off, off + 512);
    if (block.every((b) => b === 0)) break; // конец архива (два нулевых блока)
    off += 512;
    let size = octal(block.subarray(124, 136));
    const dataEnd = off + size;
    const data = raw.subarray(off, dataEnd);
    off += Math.ceil(size / 512) * 512;
    let name = block.subarray(0, 100).toString().replace(/\0.*$/, '');
    const prefix = block.subarray(345, 500).toString().replace(/\0.*$/, '');
    if (prefix && block.subarray(257, 263).toString().startsWith('ustar')) name = `${prefix}/${name}`;
    const type = String.fromCharCode(block[156]) || '0';
    if (type === 'x' || type === 'X') {
      pax = { ...pax, ...paxRecords(data) };
      continue;
    }
    if (type === 'g') continue; // глобальные pax-записи программе не нужны
    if (type === 'L') {
      pax = { ...pax, path: data.toString().replace(/\0.*$/, '') }; // GNU-длинное имя
      continue;
    }
    if (pax?.path) name = pax.path;
    if (pax?.size != null) size = Number(pax.size);
    if (pick && !pick(name)) {
      pax = null;
      continue;
    }
    if (type === '0' || type === '\0' || type === '7' || type === '5') {
      const isDir = type === '5' || name.endsWith('/');
      const file = safeJoin(dest, name);
      if (isDir) fs.mkdirSync(file, { recursive: true });
      else {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, data);
        try {
          fs.chmodSync(file, octal(block.subarray(100, 108)) & 0o777);
        } catch {} // на Windows chmod ограничен — не важно
      }
    } // ссылки (1, 2) и прочее в этих архивах не встречаются — пропускаем
    pax = null;
  }
}
