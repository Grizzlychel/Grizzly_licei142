'use strict';
/**
 * Кэш собранных прошивок для тестов.
 *
 * Зачем: проверки робота и ядра компилируют скетчи настоящим arduino-cli из Arduino IDE.
 * Там, где его нет (например, в рабочем контейнере помощника), тесты падали ещё до первой
 * проверки. Теперь прошивка собирается один раз на машине с Arduino IDE и кладётся в
 * app/test/fixtures/; дальше тесты берут готовый файл и идут где угодно.
 *
 * Ключ кэша — SHA-256 от платы, текста скетча и приложенных файлов (robot_pins_buba.h и robot_pins.h).
 * Любая правка скетча или распиновки даёт новый ключ, так что устаревшую прошивку
 * подсунуть нельзя: при изменении исходника кэш просто промахивается и собирается заново.
 *
 * Переменные окружения:
 *   VSOSH_FIXTURES=off   — не читать и не писать кэш (всегда компилировать);
 *   VSOSH_FIXTURES=write — перезаписать кэш, даже если он есть (после правки скетчей);
 *   ARDUINO_CLI, ARDUINO_EXTRA — как раньше, передаются в компилятор.
 *
 * Запуск напрямую: node app/test/fwcache.js — список того, что лежит в кэше.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { compile } = require('../core/compiler.js');

const DIR = path.join(__dirname, 'fixtures');
const INDEX = path.join(DIR, 'index.json');
const MODE = (process.env.VSOSH_FIXTURES || '').toLowerCase();

function keyOf(board, code, extraFiles) {
  const h = crypto.createHash('sha256');
  h.update('board=' + board + '\n');
  h.update(code);
  for (const name of Object.keys(extraFiles || {}).sort()) h.update('\n--- ' + name + ' ---\n' + extraFiles[name]);
  return h.digest('hex').slice(0, 16);
}

function readIndex() {
  try { return JSON.parse(fs.readFileSync(INDEX, 'utf8')); } catch { return { fixtures: {} }; }
}

function writeIndex(ix) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(INDEX, JSON.stringify(ix, null, 1) + '\n');
}

/** Короткое описание скетча — чтобы в индексе было видно, что это за прошивка. */
function titleOf(code) {
  const lines = code.split('\n').map((s) => s.trim()).filter(Boolean);
  const comment = lines.find((s) => s.startsWith('//') && s.length > 4);
  if (comment) return comment.replace(/^\/\/\s*/, '').slice(0, 90);
  const body = lines.filter((s) => !s.startsWith('#') && !/^void (setup|loop)\(\)/.test(s) && s !== '{' && s !== '}');
  return (body.slice(0, 3).join(' ') || lines[0] || '').slice(0, 90);
}

/**
 * Собрать прошивку с кэшем.
 * @param o { code, board, extraFiles, cli, configFile, extraArgs, title }
 * @returns { ok, firmware: Buffer, cpuHz, cached, key }
 */
async function buildCached(o) {
  const key = keyOf(o.board, o.code, o.extraFiles);
  const bin = path.join(DIR, key + '.bin');
  const meta = path.join(DIR, key + '.json');
  const ix = readIndex();

  if (MODE !== 'off' && MODE !== 'write' && fs.existsSync(bin) && fs.existsSync(meta)) {
    const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
    return { ok: true, firmware: fs.readFileSync(bin), cpuHz: m.cpuHz, cached: true, key };
  }

  const r = await compile({ ...o, cli: o.cli || process.env.ARDUINO_CLI });
  if (!r.ok) {
    if (MODE !== 'off' && (r.needCli || r.needCore)) {
      const err = new Error(
        'Прошивка не собрана и её нет в кэше.\n' +
        `  скетч: ${o.title || titleOf(o.code)}\n` +
        `  ключ:  ${key}\n` +
        '  Соберите кэш на компьютере с Arduino IDE 2.x: запустите test.bat в корне проекта,\n' +
        '  затем положите папку app/test/fixtures в репозиторий — после этого тесты пойдут везде.');
      err.needFixtures = true;
      throw err;
    }
    return r;
  }

  if (MODE !== 'off') {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(bin, r.firmware);
    fs.writeFileSync(meta, JSON.stringify({ board: o.board, cpuHz: r.cpuHz, bytes: r.firmware.length }, null, 1) + '\n');
    ix.fixtures[key] = {
      board: o.board, title: o.title || titleOf(o.code), bytes: r.firmware.length,
      built: new Date().toISOString().slice(0, 10),
    };
    writeIndex(ix);
  }
  return { ok: true, firmware: r.firmware, cpuHz: r.cpuHz, cached: false, key };
}

/** Текст скетча проверки: firmware/pico/tests/<имя>/<имя>.ino (одна копия — и для теста, и для Arduino IDE). */
const SKETCHES = path.resolve(__dirname, '..', '..', 'firmware', 'pico', 'tests');
function sketch(name) { return fs.readFileSync(path.join(SKETCHES, name, name + '.ino'), 'utf8'); }

module.exports = { buildCached, sketch, SKETCHES, DIR };

if (require.main === module) {
  const ix = readIndex();
  const keys = Object.keys(ix.fixtures || {});
  if (!keys.length) { console.log('Кэш прошивок пуст. Соберите его: test.bat на компьютере с Arduino IDE 2.x.'); process.exit(0); }
  let total = 0;
  for (const k of keys) {
    const f = ix.fixtures[k]; total += f.bytes;
    const have = fs.existsSync(path.join(DIR, k + '.bin')) ? ' ' : ' (файла нет!)';
    console.log(`${k}  ${String(f.bytes).padStart(7)} Б  ${f.board}  ${f.built}${have} ${f.title}`);
  }
  console.log(`\nвсего ${keys.length} прошивок, ${(total / 1024).toFixed(0)} КБ`);
}
