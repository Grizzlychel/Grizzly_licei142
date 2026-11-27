'use strict';
// Главный процесс симулятора: окно, компиляция через arduino-cli, поток эмуляции.
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');
const { parsePins } = require('./core/pins.js');
const { formatCode } = require('./core/formatter.js');
const { libList, libSearch, libInstall, libUninstall } = require('./core/compiler.js');
const { compile, SKETCH_FILE, findArduinoCli, ideConfigFile, scanRegistry, cliInIdeFolder, picoCoreStatus, installPicoCore } = require('./core/compiler.js');

const { pathToFileURL } = require('url');

// Корень проекта vsosh-sim (там robots/, fields/, models/). Ищем: VSOSH_ROOT,
// папку над исходниками приложения, затем вверх от .exe (собранная версия лежит в vsosh-sim\app-win).
function findRoot() {
  const ok = (d) => d && fs.existsSync(path.join(d, 'robots')) && fs.existsSync(path.join(d, 'fields'));
  if (ok(process.env.VSOSH_ROOT)) return process.env.VSOSH_ROOT;
  for (let d of [path.resolve(__dirname, '..'), path.dirname(process.execPath)]) {
    for (let i = 0; i < 5 && d; i++) { if (ok(d)) return d; const up = path.dirname(d); if (up === d) break; d = up; }
  }
  return null;
}
const ROOT = findRoot();
// Название и значок программы: «Grizzly».
// app.setName не трогаем: от имени зависит папка настроек, иначе пропал бы путь к Arduino IDE.
const APP_TITLE = 'Grizzly';
const APP_ICON = path.join(__dirname, 'assets', 'grizzly-icon.png');

// Рабочий профиль робота правит редактор (robots/robot-buba-2627.json). Заводская копия лежит в robots/factory/:
// если рабочего профиля нет (например, папку заменили архивом без него), он восстанавливается из заводского.
const ROBOT_FILE = 'robot-buba-2627.json';
function ensureRobotProfile() {
  if (!ROOT) return null;
  const work = path.join(ROOT, 'robots', ROBOT_FILE), factory = path.join(ROOT, 'robots', 'factory', ROBOT_FILE);
  try {
    if (!fs.existsSync(work) && fs.existsSync(factory)) { fs.copyFileSync(factory, work); return 'восстановлен из robots/factory'; }
  } catch (e) { return 'не удалось восстановить профиль робота: ' + e.message; }
  return null;
}
const PROFILE_NOTE = ensureRobotProfile();
const SELFTEST = process.env.VSOSH_SELFTEST || '';   // '1' — полная самопроверка, 'nocli' — проверка окна настроек
let win = null, worker = null, runId = null, fieldWin = null;

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
function loadSettings() { try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch { return {}; } }
function saveSettings(s) { fs.mkdirSync(path.dirname(settingsPath()), { recursive: true }); fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); }

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 900, title: APP_TITLE, icon: APP_ICON,
    // backgroundThrottling: false — свёрнутое окно не замедляет таймеры, эмуляция идёт ровно
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (SELFTEST) win.webContents.on('console-message', (_e, lvl, msg, line, src) => console.log(`[окно] ${msg} (${src}:${line})`));
}

function startWorker() {
  if (worker) worker.terminate();
  worker = new Worker(path.join(__dirname, 'core', 'emulator-worker.js'));
  const id = runId;   // номер запуска: интерфейс отбрасывает сообщения прежних запусков
  worker.on('message', (msg) => { if (win && !win.isDestroyed()) win.webContents.send('emu', { ...msg, runId: id }); });
  // ошибка потока эмуляции — с номером запуска, иначе интерфейс отбросит её как чужую
  worker.on('error', (e) => { if (win && !win.isDestroyed()) win.webContents.send('emu', { type: 'error', message: 'Ошибка эмуляции: ' + e.message, fatal: true, runId: id }); });
}

ipcMain.handle('info', async () => {
  const s = loadSettings();
  await scanRegistry();
  if (!ROOT) return { error: 'Не найдена папка проекта vsosh-sim (в ней должны быть robots и fields). Распакуйте app-win внутрь vsosh-sim.' };
  return {
    root: ROOT,
    rootUrl: pathToFileURL(ROOT).href + '/',
    arduinoCli: findArduinoCli(s.arduinoCli),
    configFile: ideConfigFile(),
    // Поля: hidden не показываются (данные остаются на месте), поле с default идёт первым —
    // приложение открывает именно его, иначе первым окажется случайное по алфавиту.
    fields: listFields(),
    robots: (ensureRobotProfile(), fs.readdirSync(path.join(ROOT, 'robots')).filter((f) => f.endsWith('.json') && !f.startsWith('proverka-'))),
    profileNote: PROFILE_NOTE,
    selftest: SELFTEST,
    // ввоз чертежа без окна: VSOSH_IMPORT="папка|название" вместе с VSOSH_SELFTEST=field
    importField: process.env.VSOSH_IMPORT || '',
  };
});

// Список полей для окна: сначала основное (default), затем остальные по алфавиту.
function listFields() {
  const dir = path.join(ROOT, 'fields');
  const ok = [];
  for (const d of fs.readdirSync(dir)) {
    const f = path.join(dir, d, 'field.json');
    if (!fs.existsSync(f)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!j.hidden) ok.push({ id: d, def: !!j.default });
    } catch { /* битую разметку пропускаем */ }
  }
  ok.sort((a, b) => (b.def - a.def) || a.id.localeCompare(b.id));
  return ok.map((x) => x.id);
}

ipcMain.handle('read-json', (_e, rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
ipcMain.handle('read-text', (_e, rel) => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { return null; } });
ipcMain.handle('save-text', async (_e, { text, name }) => {
  const r = await dialog.showSaveDialog(win, { title: 'Сохранить', defaultPath: name || 'log.txt',
    filters: [{ name: 'Текст', extensions: ['txt'] }, { name: 'CSV', extensions: ['csv'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, text, 'utf8');
  return r.filePath;
});

// Геометрия для отрисовки: точки проволоки (в СК качалки, мм), базис крепления сервопривода, грузы
const GW = require('./core/geom/wire.js');
const GM = require('./core/geom/mounts.js');
const { servoUnits } = require('./core/servos.js');
const CARGO = require('./core/cargo.js');
ipcMain.handle('robot-model', (_e, profileFile) => {
  const prof = JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', profileFile), 'utf8'));
  const wireSet = prof.wire && prof.wire.config ? JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', prof.wire.config), 'utf8')) : { wires: [] };
  const wires = wireSet.wires.map((w) => {
    const b = GW.buildWire(w);
    return { id: w.id, diameter_mm: w.diameter_mm, points: b.points,
      tip: b.tip_end ? { a: b.tip, b: b.tip_end, diameter_mm: w.tip.diameter_mm, title: w.tip.title || '' } : null };
  });
  // сервоприводы для сцены: крепление, базис качалки, навеска
  const servos = servoUnits(prof).map((u) => ({ key: u.key, position_mm: u.mount.position_mm, basis: GM.rotMatrix(u.mount.rotation_deg),
    neutral: u.neutral, start: u.start, assembly: u.assembly, body_mm: u.spec.body_mm }));
  // датчики с моделью держателя (СК датчика: X — куда смотрит); дисплей и сервоприводы строятся отдельно
  const holders = Object.entries(prof.mounts.items).filter(([id, m]) => m.model && id !== 'display' && !/^servo/.test(id))
    .map(([id, m]) => ({ id, model: m.model, position_mm: m.position_mm, basis: GM.rotMatrix(m.rotation_deg) }));
  const cargo = CARGO.loadCargoTypes(ROOT).cargo;   // встроенные и свои грузы
  return { wires, wireSetId: wireSet.id, servos, holders, cargo };
});

// Типы грузов: встроенные (objects/cargo-presets.json) и свои (objects/cargo-user.json)
ipcMain.handle('cargo-types', () => CARGO.loadCargoTypes(ROOT));
ipcMain.handle('save-cargo-user', (_e, list) => {
  try {
    const n = CARGO.saveUserCargo(ROOT, list);
    for (const w of [win, fieldWin]) if (w && !w.isDestroyed()) w.webContents.send('cargo-changed');
    return { ok: true, count: n };
  } catch (e) { return { ok: false, error: e.message }; }
});

/** Файл распиновки робота: путь записан в профиле (controller.pinout), по умолчанию — «БУБА». */
function pinsFile(profile) {
  const rel = profile && profile.controller && profile.controller.pinout;
  return rel ? path.resolve(ROOT, 'robots', rel) : path.join(ROOT, 'firmware', 'pico', 'robot_pins_buba.h');
}
const readProfile = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', path.basename(String(file))), 'utf8'));

ipcMain.handle('compile', async (_e, { code, files, board, profileFile }) => {
  const s = loadSettings();
  const extraArgs = (process.env.ARDUINO_EXTRA || '').split(';').filter(Boolean);
  const t0 = Date.now();
  // Файл распиновки выбранного робота кладётся рядом со скетчем под своим именем
  // и под общим именем robot_pins.h — так скетч пишется с #include "robot_pins.h".
  const extraFiles = {};
  {
    const pf = pinsFile(profileFile ? readProfile(profileFile) : null);
    const text = fs.readFileSync(pf, 'utf8');
    extraFiles[path.basename(pf)] = text; extraFiles['robot_pins.h'] = text;
  }
  const r = await compile({ code, files, board, cli: s.arduinoCli, extraArgs, extraFiles });
  return { ok: r.ok, needCli: !!r.needCli, needCore: !!r.needCore, log: r.log, seconds: (Date.now() - t0) / 1000, size: r.firmware ? r.firmware.length : 0, firmware: r.firmware, cpuHz: r.cpuHz };
});

// Модель робота для потока эмуляции: профиль, выводы из файла распиновки, текстура поля
function robotPayload(r) {
  if (!r) return null;
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', r.profileFile), 'utf8'));
  const field = JSON.parse(fs.readFileSync(path.join(ROOT, 'fields', r.fieldId, 'field.json'), 'utf8'));
  const pins = parsePins(pinsFile(profile));
  const wireSet = profile.wire && profile.wire.config ? JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', profile.wire.config), 'utf8')) : null;
  return { profile, pins, pose: r.pose, held: !!r.held, wireSet, cargo: r.cargo || [], field,
    fieldTexture: path.join(ROOT, 'fields', r.fieldId, field.texture), fieldSizeMm: field.size_mm };
}
ipcMain.handle('run', (_e, { firmware, cpuHz, inputs, id, robot }) => {
  runId = id;
  startWorker();
  let rp = null;
  try { rp = robotPayload(robot); } catch (e) { win.webContents.send('emu', { type: 'error', message: 'Модель робота: ' + e.message, runId: id }); }
  worker.postMessage({ type: 'load', firmware, cpuHz, inputs, robot: rp });
  return true;
});
ipcMain.handle('robot', (_e, msg) => {   // teleport / hold / set-field
  if (!worker) return false;
  if (msg.type === 'set-field') {
    const field = JSON.parse(fs.readFileSync(path.join(ROOT, 'fields', msg.fieldId, 'field.json'), 'utf8'));
    msg = { ...msg, field, fieldTexture: path.join(ROOT, 'fields', msg.fieldId, field.texture), fieldSizeMm: field.size_mm };
  }
  worker.postMessage(msg); return true;
});
ipcMain.handle('tour', (_e, msg) => { if (worker) worker.postMessage({ type: 'tour', ...msg }); return !!worker; });
// Журнал попыток учеников: journal/zhurnal.jsonl в папке проекта
const JOURNAL = require('./core/journal.js');
ipcMain.handle('journal-add', (_e, rec) => { try { return { ok: true, rec: JOURNAL.append(ROOT, rec) }; } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle('journal-read', () => JOURNAL.read(ROOT));
ipcMain.handle('journal-csv', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Журнал попыток — в таблицу', defaultPath: 'zhurnal-popytok.csv',
    filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, JOURNAL.toCsv(JOURNAL.read(ROOT)), 'utf8');
  return r.filePath;
});
// «Начать заново»: журнал не стирается, а откладывается в архив рядом (zhurnal-ГГГГММДД-ЧЧММ.jsonl)
ipcMain.handle('journal-archive', async () => {
  const f = path.join(ROOT, JOURNAL.DIR, JOURNAL.FILE);
  if (!fs.existsSync(f)) return null;
  const a = await dialog.showMessageBox(win, { type: 'question', buttons: ['Отложить в архив', 'Отмена'], defaultId: 1, cancelId: 1,
    title: 'Журнал попыток', message: 'Начать журнал заново?', detail: 'Текущие попытки не удаляются: файл переименовывается и остаётся в папке journal.' });
  if (a.response !== 0) return null;
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  const name = `zhurnal-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.jsonl`;
  fs.renameSync(f, path.join(ROOT, JOURNAL.DIR, name));
  return name;
});
ipcMain.handle('save-protocol', async (_e, { text, name }) => {
  const r = await dialog.showSaveDialog(win, { title: 'Сохранить протокол попытки', defaultPath: name || 'protokol.md',
    filters: [{ name: 'Markdown', extensions: ['md'] }, { name: 'Текст', extensions: ['txt'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, text, 'utf8');
  return r.filePath;
});
ipcMain.handle('stop', () => { if (worker) { worker.terminate(); worker = null; } runId = null; return true; });
// ---- Редактор поля: отдельное окно ----
function openFieldEditor() {
  if (fieldWin && !fieldWin.isDestroyed()) { fieldWin.focus(); return; }
  fieldWin = new BrowserWindow({
    width: 1280, height: 820, title: 'Grizzly — Редактор поля', icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  fieldWin.setMenuBarVisibility(false);
  fieldWin.loadFile(path.join(__dirname, 'editor-field', 'index.html'));
  if (SELFTEST) fieldWin.webContents.on('console-message', (_e, lvl, msg, line, src) => console.log(`[редактор] ${msg} (${src}:${line})`));
  if (SELFTEST === 'field') fieldWin.webContents.on('did-finish-load', () => setTimeout(() => fieldWin.webContents.send('selftest-field'), 300));
  fieldWin.on('closed', () => { fieldWin = null; });
}
ipcMain.handle('field-editor', () => { if (SELFTEST) console.log('[main] открываю редактор поля'); openFieldEditor(); return true; });

// ---- Редактор робота: отдельное окно ----
let robotWin = null;
function openRobotEditor() {
  if (robotWin && !robotWin.isDestroyed()) { robotWin.focus(); return; }
  robotWin = new BrowserWindow({
    width: 1280, height: 820, title: 'Grizzly — Редактор робота', icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  robotWin.setMenuBarVisibility(false);
  robotWin.loadFile(path.join(__dirname, 'editor-robot', 'index.html'));
  if (SELFTEST) robotWin.webContents.on('console-message', (_e, lvl, msg, line, src) => console.log(`[робот] ${msg} (${src}:${line})`));
  if (SELFTEST === 'robot') robotWin.webContents.on('did-finish-load', () => setTimeout(() => robotWin.webContents.send('selftest-robot'), 300));
  robotWin.on('closed', () => { robotWin = null; });
}
ipcMain.handle('robot-pins', (_e, profileFile) => {
  const pf = pinsFile(readProfile(profileFile));
  return { name: path.basename(pf), text: fs.readFileSync(pf, 'utf8') };
});
ipcMain.handle('robot-editor', () => { openRobotEditor(); return true; });

// Профиль робота пишется только в robots/ и только в уже существующий файл профиля.
ipcMain.handle('save-robot', (_e, { file, json }) => {
  const name = path.basename(String(file));
  if (!name.endsWith('.json') || !fs.existsSync(path.join(ROOT, 'robots', name))) throw new Error('нет такого профиля: ' + name);
  // самопроверка не трогает настоящий профиль
  const target = SELFTEST ? 'proverka-' + name : name;
  fs.writeFileSync(path.join(ROOT, 'robots', target), JSON.stringify(json, null, 2) + '\n');
  if (win && !win.isDestroyed()) win.webContents.send('robots-changed', name);
  return target;
});

ipcMain.handle('pick-field-source', async (e) => {
  if (process.env.VSOSH_SELFTEST_SRC) {                 // самопроверка: файл задан заранее, без диалога
    const f = process.env.VSOSH_SELFTEST_SRC;
    return { path: f, name: path.basename(f), ext: path.extname(f).toLowerCase().slice(1), bytes: fs.readFileSync(f) };
  }
  const owner = BrowserWindow.fromWebContents(e.sender) || win;
  const r = await dialog.showOpenDialog(owner, { title: 'Чертёж полигона',
    filters: [{ name: 'Чертёж', extensions: ['pdf', 'png', 'jpg', 'jpeg'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  const file = r.filePaths[0];
  return { path: file, name: path.basename(file), ext: path.extname(file).toLowerCase().slice(1),
    bytes: fs.readFileSync(file) };
});

ipcMain.handle('save-field', (_e, { id, json, png }) => {
  const dir = path.join(ROOT, 'fields', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'field.png'), Buffer.from(String(png).split(',')[1], 'base64'));
  fs.writeFileSync(path.join(dir, 'field.json'), JSON.stringify(json, null, 1) + '\n');
  if (win && !win.isDestroyed()) win.webContents.send('fields-changed');
  return dir;
});

ipcMain.handle('speed', (_e, speed) => { if (worker) worker.postMessage({ type: 'speed', speed }); return !!worker; });
ipcMain.handle('set-pin', (_e, { pin, high }) => { if (worker) worker.postMessage({ type: 'set-pin', pin, high }); return true; });
ipcMain.handle('serial-in', (_e, text) => { if (worker) worker.postMessage({ type: 'serial-in', text }); return true; });

// ---- Настройки: arduino-cli и пакет плат Pico ----
ipcMain.handle('cli-status', async () => {
  const s = loadSettings();
  await scanRegistry();
  const cli = findArduinoCli(s.arduinoCli);
  const core = cli ? await picoCoreStatus({ cli }) : null;
  return { cli, configFile: ideConfigFile(), core };
});
ipcMain.handle('choose-cli', async (_e, kind) => {
  const r = kind === 'folder'
    ? await dialog.showOpenDialog(win, { title: 'Укажите папку Arduino IDE 2.x', properties: ['openDirectory'] })
    : await dialog.showOpenDialog(win, { title: 'Укажите arduino-cli', properties: ['openFile'], filters: [{ name: 'arduino-cli', extensions: process.platform === 'win32' ? ['exe'] : ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return { cancelled: true };
  const chosen = r.filePaths[0];
  const cli = kind === 'folder' ? cliInIdeFolder(chosen) : chosen;
  if (!cli) return { error: 'В этой папке нет arduino-cli. Нужна папка установки Arduino IDE 2.x (в ней есть файл «Arduino IDE.exe»).' };
  const s = loadSettings(); s.arduinoCli = cli; saveSettings(s);
  return { cli };
});
// Библиотеки Arduino: тот же arduino-cli и та же папка, что у Arduino IDE (установленное видно и там, и здесь)
const cliOpts = () => ({ cli: findArduinoCli(loadSettings().arduinoCli) });
const cliLog = (text) => win && win.webContents.send('cli-log', text);
ipcMain.handle('lib-list', () => libList(cliOpts()));
ipcMain.handle('lib-search', (_e, q) => libSearch(cliOpts(), q, cliLog));
ipcMain.handle('lib-install', (_e, { name, version }) => libInstall(cliOpts(), name, version, cliLog));
ipcMain.handle('lib-uninstall', (_e, name) => libUninstall(cliOpts(), name, cliLog));
ipcMain.handle('install-pico-core', async () => {
  const s = loadSettings();
  const send = (text) => win && win.webContents.send('cli-log', text);
  send('Установка пакета плат Raspberry Pi Pico/RP2040 (Earle F. Philhower)…\n');
  const r = await installPicoCore({ cli: findArduinoCli(s.arduinoCli) }, send);
  send(r.ok ? '\nГотово.\n' : '\nНе удалось установить пакет плат.\n');
  return r.ok;
});

// Скетч — как в Arduino IDE: основной .ino и вкладки рядом с ним в той же папке (.h, .hpp, .c, .cpp, другие .ino).
// Файлы распиновки робота (robot_pins*.h) симулятор кладёт сам при компиляции — вкладками они не открываются.
const isTabFile = (name, main) => SKETCH_FILE.test(name) && name !== main && !/^robot_pins/i.test(name);
ipcMain.handle('format-code', (_e, { code, name }) => formatCode(code, name));   // автоформат (clang-format)
ipcMain.handle('open-sketch', async () => {
  const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Скетч Arduino', extensions: ['ino', 'cpp', 'txt'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  const main = r.filePaths[0], dir = path.dirname(main), base = path.basename(main);
  const files = /\.ino$/i.test(base) ? fs.readdirSync(dir).filter((n) => isTabFile(n, base) && fs.statSync(path.join(dir, n)).isFile())
    .sort().map((n) => ({ name: n, code: fs.readFileSync(path.join(dir, n), 'utf8') })) : [];
  return { path: main, code: fs.readFileSync(main, 'utf8'), files };
});
ipcMain.handle('save-sketch', async (_e, { code, path: p, files }) => {
  let target = p;
  if (!target) {
    const r = await dialog.showSaveDialog(win, { filters: [{ name: 'Скетч Arduino', extensions: ['ino'] }] });
    if (r.canceled) return null; target = r.filePath;
  }
  fs.writeFileSync(target, code);
  for (const f of files || []) if (isTabFile(f.name, path.basename(target))) fs.writeFileSync(path.join(path.dirname(target), f.name), f.code);
  return target;
});

ipcMain.handle('capture', async (e, name) => {
  const out = process.env.VSOSH_SELFTEST_OUT || path.join(ROOT, 'docs', 'verification');
  fs.mkdirSync(out, { recursive: true });
  const w = BrowserWindow.fromWebContents(e.sender) || win;    // снимок того окна, которое просит
  // перекрытое окно отдаёт последний отрисованный кадр, поэтому выводим его вперёд
  w.show(); w.focus();
  await new Promise((r) => setTimeout(r, 200));
  fs.writeFileSync(path.join(out, name + '.png'), (await w.webContents.capturePage()).toPNG());
  return true;
});

// Самопроверка (VSOSH_SELFTEST=1): снимок окна и отчёт после запуска примера
ipcMain.handle('selftest-done', async (_e, report) => {
  const img = await win.webContents.capturePage();
  const out = process.env.VSOSH_SELFTEST_OUT || path.join(ROOT, 'docs', 'verification');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'app_selftest.png'), img.toPNG());
  fs.writeFileSync(path.join(out, 'app_selftest.json'), JSON.stringify(report, null, 2));
  app.quit();
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (worker) worker.terminate(); app.quit(); });
