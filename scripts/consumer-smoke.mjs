#!/usr/bin/env node
/** Проверка установки архива CLI в пустой проект: никаких checkout, peer или vendor. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tfc-cli-consumer-'));
const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const npmBin = fs.existsSync(npmCli) ? [process.execPath, npmCli] : ['npm'];
const npm = (args, cwd) => execFileSync(npmBin[0], [...npmBin.slice(1), ...args], { cwd, encoding: 'utf8' });
try {
  const [pack] = JSON.parse(npm(['pack', '--json', '--pack-destination', dir], ROOT));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"tfc-cli-consumer","private":true}\n');
  npm(['install', '--no-fund', '--no-audit', path.join(dir, pack.filename)], dir);
  const installed = path.join(dir, 'node_modules', '@tfc', 'cli');
  const cli = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'));
  assert.equal(cli.version, pack.version);
  const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
  for (const dep of ['@tfc/core', '@tfc/pack-server']) {
    const entries = Object.entries(lock.packages).filter(
      ([key]) => key.endsWith(`/node_modules/${dep}`) || key === `node_modules/${dep}`,
    );
    assert.equal(entries.length, 1, `${dep}: duplicate installation`);
    assert.equal(entries[0][1].resolved, cli.dependencies[dep]);
  }
  const result = execFileSync(process.execPath, [path.join(installed, 'tfc.mjs'), 'version'], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.ok(result.includes('tfc из исходников'), result);
  console.log(`CLI ${cli.version} installed from ${pack.filename}, version and pinned dependencies OK`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
