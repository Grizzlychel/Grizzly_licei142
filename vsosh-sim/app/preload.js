'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const fieldImport = require('./core/field-import.js');
const fieldTable = require('./core/field-table.js');
const criteria = require('./core/judge/criteria.js');
const robotEdit = require('./core/robot-edit.js');
const mounts = require('./core/geom/mounts.js');
const cargo = require('./core/cargo.js');
const overlap = require('./core/overlap.js');
const journal = require('./core/journal.js');

// Грузы: проверка размеров и перевод груза в предмет полигона — одни и те же в окнах и в тестах.
// Наложение предметов на полу: куда положить груз, как робот выталкивает груз, пока физика стоит.
contextBridge.exposeInMainWorld('overlap', { mtv: overlap.mtv, overlaps: overlap.overlaps, freeSpot: overlap.freeSpot, pushOut: overlap.pushOut, slideOut: overlap.slideOut });
contextBridge.exposeInMainWorld('cargoKit', { LIMITS: cargo.LIMITS, SHAPES: cargo.SHAPES, BASE_IDS: cargo.BASE_IDS, normalize: cargo.normalize, makeObject: cargo.makeObject, nextId: cargo.nextId });

// Журнал попыток: итоги по ученикам — та же функция, что в тестах
contextBridge.exposeInMainWorld('journalKit', { summary: journal.summary, hash: journal.hash });

// Математика импорта поля и стола — одна и та же в окне и в тестах.
// Отдаём модули целиком: добавили функцию в ядре — она сразу есть в редакторе.
contextBridge.exposeInMainWorld('fieldImport', { ...fieldImport, ...fieldTable });

// Редактор робота. Через мост объекты передаются копией, поэтому функции,
// меняющие профиль, возвращают изменённый профиль обратно.
contextBridge.exposeInMainWorld('robotEdit', {
  COMPONENTS: robotEdit.COMPONENTS, PARAMS: robotEdit.PARAMS,
  titleOf: robotEdit.titleOf, getPath: robotEdit.getPath, snap: robotEdit.snap,
  setMount: (p, id, pos, rot) => { robotEdit.setMount(p, id, pos, rot); return p; },
  seatSet: robotEdit.seatSet,
  nearestSeat: robotEdit.nearestSeat,
  seatMount: (p, id, cat, seat, along) => { robotEdit.seatMount(p, id, cat, seat, along); return p; },
  setPost: (p, cat, len) => robotEdit.setPost(p, cat, len),
  setArm: (p, cat, len) => robotEdit.setArm(p, cat, len),
  setParam: (p, path, v) => { robotEdit.setParam(p, path, v); return p; },
  checkProfile: robotEdit.checkProfile,
  applyAttachment: (p, item, cat) => robotEdit.applyAttachment(p, item, cat),
  lookDir: mounts.lookDir, rotMatrix: mounts.rotMatrix,
});

// словарь проверок судьи: из него редактор собирает критерии заданий
contextBridge.exposeInMainWorld('judge', { checks: criteria.CHECK_LIST });

contextBridge.exposeInMainWorld('sim', {
  gfxOnce: process.env.VSOSH_GFX || null,
  info: () => ipcRenderer.invoke('info'),
  readJson: (rel) => ipcRenderer.invoke('read-json', rel),
  readText: (rel) => ipcRenderer.invoke('read-text', rel),
  saveText: (text, name) => ipcRenderer.invoke('save-text', { text, name }),
  robotModel: (profileFile) => ipcRenderer.invoke('robot-model', profileFile),
  cargoTypes: () => ipcRenderer.invoke('cargo-types'),
  saveCargoUser: (list) => ipcRenderer.invoke('save-cargo-user', list),
  onCargoChanged: (cb) => ipcRenderer.on('cargo-changed', () => cb()),
  compile: (code, board, profileFile, files) => ipcRenderer.invoke('compile', { code, files, board, profileFile }),
  robotPins: (profileFile) => ipcRenderer.invoke('robot-pins', profileFile),
  run: (firmware, cpuHz, inputs, id, robot) => ipcRenderer.invoke('run', { firmware, cpuHz, inputs, id, robot }),
  robot: (msg) => ipcRenderer.invoke('robot', msg),
  setPin: (pin, high) => ipcRenderer.invoke('set-pin', { pin, high }),
  speed: (v) => ipcRenderer.invoke('speed', v),
  openFieldEditor: () => ipcRenderer.invoke('field-editor'),
  pickFieldSource: () => ipcRenderer.invoke('pick-field-source'),
  saveField: (id, json, png) => ipcRenderer.invoke('save-field', { id, json, png }),
  onFieldsChanged: (fn) => ipcRenderer.on('fields-changed', () => fn()),
  onSelftestField: (fn) => ipcRenderer.on('selftest-field', () => fn()),
  openRobotEditor: () => ipcRenderer.invoke('robot-editor'),
  saveRobot: (file, json) => ipcRenderer.invoke('save-robot', { file, json }),
  onRobotsChanged: (fn) => ipcRenderer.on('robots-changed', (_e, file) => fn(file)),
  onSelftestRobot: (fn) => ipcRenderer.on('selftest-robot', () => fn()),
  stop: () => ipcRenderer.invoke('stop'),
  tour: (msg) => ipcRenderer.invoke('tour', msg),
  saveProtocol: (text, name) => ipcRenderer.invoke('save-protocol', { text, name }),
  journalAdd: (rec) => ipcRenderer.invoke('journal-add', rec),
  journalRead: () => ipcRenderer.invoke('journal-read'),
  journalCsv: () => ipcRenderer.invoke('journal-csv'),
  journalArchive: () => ipcRenderer.invoke('journal-archive'),
  serialIn: (text) => ipcRenderer.invoke('serial-in', text),
  chooseCli: (kind) => ipcRenderer.invoke('choose-cli', kind),
  cliStatus: () => ipcRenderer.invoke('cli-status'),
  installPicoCore: () => ipcRenderer.invoke('install-pico-core'),
  libList: () => ipcRenderer.invoke('lib-list'),
  libSearch: (q) => ipcRenderer.invoke('lib-search', q),
  libInstall: (name, version) => ipcRenderer.invoke('lib-install', { name, version }),
  libUninstall: (name) => ipcRenderer.invoke('lib-uninstall', name),
  onCliLog: (fn) => ipcRenderer.on('cli-log', (_e, t) => fn(t)),
  openSketch: () => ipcRenderer.invoke('open-sketch'),
  formatCode: (code, name) => ipcRenderer.invoke('format-code', { code, name }),
  saveSketch: (code, path, files) => ipcRenderer.invoke('save-sketch', { code, path, files }),
  onEmu: (fn) => ipcRenderer.on('emu', (_e, msg) => fn(msg)),
  capture: (name) => ipcRenderer.invoke('capture', name),
  selftestDone: (report) => ipcRenderer.invoke('selftest-done', report),
});
