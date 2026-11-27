'use strict';
/**
 * Компиляция скетчей через arduino-cli.
 *
 * На Windows используется arduino-cli, встроенный в Arduino IDE 2.x
 * (<папка IDE>\resources\app\lib\backend\resources\arduino-cli.exe), с файлом настроек IDE
 * (%USERPROFILE%\.arduinoIDE\arduino-cli.yaml) — те же ядра и библиотеки, что в IDE.
 * Путь можно задать явно в настройках симулятора (settings.arduinoCli).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');

const PICO_INDEX_URL = 'https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json';

const BOARDS = {
  pico: { fqbn: 'rp2040:rp2040:rpipico:freq=200', ext: '.ino.bin', cpuHz: 200e6 },
};

const IDE_REL = path.join('resources', 'app', 'lib', 'backend', 'resources', process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli');

/** Путь к arduino-cli внутри папки Arduino IDE 2.x (или сама папка, если в ней лежит arduino-cli). */
function cliInIdeFolder(dir) {
  for (const p of [path.join(dir, IDE_REL), path.join(dir, process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli')]) {
    try { if (fs.statSync(p).isFile()) return p; } catch {}
  }
  return null;
}

let registryRoots = [];
/** Windows: папки установки Arduino IDE из реестра (Uninstall, InstallLocation). */
function scanRegistry() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const keys = [
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  ];
  const one = (key) => new Promise((res) => {
    execFile('reg', ['query', key, '/s'], { windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, out) => {
      if (err || !out) return res([]);
      const found = [];
      for (const block of out.split(/\r?\n\r?\n/)) {
        if (!/DisplayName\s+REG_\w+\s+Arduino IDE/i.test(block)) continue;
        const loc = /InstallLocation\s+REG_\w+\s+(.+)/i.exec(block);
        const icon = /DisplayIcon\s+REG_\w+\s+(.+)/i.exec(block);
        if (loc) found.push(loc[1].trim().replace(/^"|"$/g, ''));
        if (icon) found.push(path.dirname(icon[1].trim().replace(/^"|"$/g, '').replace(/,\d+$/, '')));
      }
      res(found);
    });
  });
  return Promise.all(keys.map(one)).then((a) => (registryRoots = [...new Set(a.flat())]));
}

function candidates() {
  const out = [];
  if (process.platform === 'win32') {
    const roots = [
      ...registryRoots,
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Arduino IDE'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'arduino-ide'),
      process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Arduino IDE'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Arduino IDE'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'arduino-ide'),
    ].filter(Boolean);
    for (const r of roots) out.push(path.join(r, IDE_REL));
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    out.push(path.join(dir, process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli'));
  }
  return out;
}

function findArduinoCli(explicit) {
  if (explicit) { const p = fs.existsSync(explicit) && fs.statSync(explicit).isDirectory() ? cliInIdeFolder(explicit) : explicit; if (p && fs.existsSync(p)) return p; }
  return candidates().find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

function ideConfigFile() {
  const p = path.join(os.homedir(), '.arduinoIDE', 'arduino-cli.yaml');
  return fs.existsSync(p) ? p : null;
}

/**
 * Скомпилировать скетч.
 * @param {object} o { code, board: 'pico', files?: { имя: текст } — вкладки скетча, cli?, configFile?, extraArgs?: string[], workDir? }
 * @returns {Promise<{ok, log, firmware?: Buffer, file?: string, sizeText?: string}>}
 */
/** Имя файла вкладки скетча: латиница, цифры, «_», «-», «.»; расширение .ino, .h, .hpp, .c, .cpp. */
const SKETCH_FILE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*\.(ino|h|hpp|c|cpp)$/;

function compile(o) {
  const board = BOARDS[o.board];
  if (!board) return Promise.resolve({ ok: false, log: `неизвестная плата ${o.board}` });
  const cli = findArduinoCli(o.cli);
  if (!cli) return Promise.resolve({ ok: false, needCli: true, log: 'arduino-cli не найден. Нажмите «Настройки» и укажите папку Arduino IDE 2.x (или файл arduino-cli.exe).\nОбычно он лежит в <папка Arduino IDE>\\resources\\app\\lib\\backend\\resources\\arduino-cli.exe.' });
  const work = o.workDir || fs.mkdtempSync(path.join(os.tmpdir(), 'vsosh-sim-'));
  const sketchDir = path.join(work, 'sketch');
  const outDir = path.join(work, 'build');
  fs.mkdirSync(sketchDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(sketchDir, 'sketch.ino'), o.code);
  // вкладки скетча (.h, .cpp, другие .ino) — рядом с основным файлом, как в папке скетча Arduino IDE;
  // служебные файлы (распиновка робота) кладутся последними и вкладку с тем же именем перекрывают
  for (const [name, text] of Object.entries(o.files || {})) {
    if (!SKETCH_FILE.test(name) || name === 'sketch.ino') continue;
    fs.writeFileSync(path.join(sketchDir, name), text);
  }
  for (const [name, text] of Object.entries(o.extraFiles || {})) fs.writeFileSync(path.join(sketchDir, name), text);
  const args = ['compile', '--fqbn', board.fqbn, '--output-dir', outDir];
  const cfg = o.configFile === undefined ? ideConfigFile() : o.configFile;
  if (cfg) args.unshift('--config-file', cfg);
  args.push(...(o.extraArgs || []), sketchDir);
  return new Promise((resolve) => {
    let log = '';
    const p = spawn(cli, args, { env: o.env || process.env });
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    p.on('error', (e) => resolve({ ok: false, log: log + '\n' + e.message }));
    p.on('close', (code) => {
      const file = path.join(outDir, 'sketch' + board.ext);
      if (code === 0 && fs.existsSync(file)) resolve({ ok: true, log, file, firmware: fs.readFileSync(file), cpuHz: board.cpuHz });
      else {
        const needCore = /platform not installed|Platform '?rp2040:rp2040'? not found|не установлен/i.test(log);
        resolve({ ok: false, needCore, log: (log || `arduino-cli завершился с кодом ${code}`) + (needCore ? '\n\nНе установлен пакет плат Raspberry Pi Pico/RP2040. Нажмите «Настройки» → «Установить пакет плат Pico».' : '') });
      }
    });
  });
}

/** Запустить arduino-cli с аргументами (настройки IDE подставляются автоматически); onLog — построчный вывод. */
function runCli(o, args, onLog) {
  const cli = findArduinoCli(o.cli);
  if (!cli) return Promise.resolve({ ok: false, out: 'arduino-cli не найден' });
  const cfg = o.configFile === undefined ? ideConfigFile() : o.configFile;
  const full = (cfg ? ['--config-file', cfg] : []).concat(args);
  return new Promise((resolve) => {
    let out = '';
    const p = spawn(cli, full, { env: o.env || process.env, windowsHide: true });
    const on = (d) => { out += d; if (onLog) onLog(String(d)); };
    p.stdout.on('data', on); p.stderr.on('data', on);
    p.on('error', (e) => resolve({ ok: false, out: out + e.message }));
    p.on('close', (code) => resolve({ ok: code === 0, out }));
  });
}

/** Установлен ли пакет плат rp2040:rp2040 и какой версии. */
async function picoCoreStatus(o = {}) {
  const r = await runCli(o, ['core', 'list', '--format', 'json']);
  if (!r.ok) return { ok: false, installed: false, out: r.out };
  try {
    const j = JSON.parse(r.out);
    const list = Array.isArray(j) ? j : (j.platforms || []);
    const p = list.find((x) => (x.id || (x.metadata && x.metadata.id)) === 'rp2040:rp2040');
    return { ok: true, installed: !!p, version: p ? (p.installed || p.installed_version || '') : null };
  } catch (e) { return { ok: false, installed: false, out: r.out }; }
}

/** Установить пакет плат Raspberry Pi Pico/RP2040 (Earle F. Philhower) — как в «Менеджере плат» IDE. */
async function installPicoCore(o = {}, onLog) {
  const url = ['--additional-urls', PICO_INDEX_URL];
  const a = await runCli(o, ['core', 'update-index', ...url], onLog);
  if (!a.ok) return a;
  return runCli(o, ['core', 'install', 'rp2040:rp2040', ...url], onLog);
}

// ---------- Библиотеки — как «Менеджер библиотек» Arduino IDE, тем же arduino-cli и в ту же папку ----------
// Форматы JSON у arduino-cli разных версий отличаются (0.3x и 1.x), поэтому разбор терпит оба.

/** Список установленных: [{ name, version, sentence, author, location }]. */
function parseLibList(out) {
  const j = JSON.parse(out || '[]');
  const arr = Array.isArray(j) ? j : (j.installed_libraries || []);
  return arr.map((x) => x.library || x).filter((l) => l && l.name).map((l) => ({
    name: l.name, version: l.version || '', sentence: l.sentence || '', author: l.author || '',
    location: l.location || '', builtIn: /platform|builtin|ide/i.test(l.location || ''),
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Результаты поиска: [{ name, version, sentence, author, versions }] — версии от новой к старой. */
function parseLibSearch(out) {
  const j = JSON.parse(out || '{}');
  const arr = Array.isArray(j) ? j : (j.libraries || []);
  const cmp = (a, b) => {
    const pa = String(a).split(/[.-]/).map((v) => parseInt(v, 10) || 0), pb = String(b).split(/[.-]/).map((v) => parseInt(v, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
    return 0;
  };
  return arr.filter((l) => l && l.name).map((l) => {
    const rel = l.releases || {};
    const versions = [...new Set([...(Array.isArray(rel) ? rel.map((r) => r.version) : Object.keys(rel)), ...(l.available_versions || [])])].filter(Boolean).sort(cmp);
    const latest = l.latest || (versions[0] && !Array.isArray(rel) ? rel[versions[0]] : null) || {};
    return { name: l.name, version: latest.version || l.latest_version || versions[0] || '', sentence: latest.sentence || l.sentence || '',
      author: latest.author || l.author || '', versions };
  });
}

/** Имя библиотеки для командной строки: латиница, цифры, пробел и . _ - ( ) + — без кавычек и управляющих знаков. */
const LIB_NAME = /^[A-Za-z0-9 ._()+-]{1,80}$/;
const LIB_VERSION = /^[0-9A-Za-z.+-]{1,30}$/;

async function libList(o = {}) {
  const r = await runCli(o, ['lib', 'list', '--format', 'json']);
  if (!r.ok) return { ok: false, out: r.out };
  try { return { ok: true, libs: parseLibList(r.out) }; } catch (e) { return { ok: false, out: r.out }; }
}
async function libSearch(o = {}, query, onLog) {
  const q = String(query || '').trim();
  if (!q || q.length > 60 || /["'`\n\r]/.test(q)) return { ok: false, out: 'пустой или недопустимый запрос' };
  await runCli(o, ['lib', 'update-index'], onLog);          // без сети — останется прежний список
  const r = await runCli(o, ['lib', 'search', q, '--format', 'json']);
  if (!r.ok) return { ok: false, out: r.out };
  try { return { ok: true, libs: parseLibSearch(r.out).slice(0, 60) }; } catch (e) { return { ok: false, out: r.out }; }
}
function libInstall(o = {}, name, version, onLog) {
  if (!LIB_NAME.test(name || '') || (version && !LIB_VERSION.test(version))) return Promise.resolve({ ok: false, out: 'недопустимое имя или версия' });
  return runCli(o, ['lib', 'install', version ? `${name}@${version}` : name], onLog);
}
function libUninstall(o = {}, name, onLog) {
  if (!LIB_NAME.test(name || '')) return Promise.resolve({ ok: false, out: 'недопустимое имя' });
  return runCli(o, ['lib', 'uninstall', name], onLog);
}

module.exports = { parseLibList, parseLibSearch, libList, libSearch, libInstall, libUninstall, SKETCH_FILE, compile, findArduinoCli, ideConfigFile, scanRegistry, cliInIdeFolder, picoCoreStatus, installPicoCore };
