'use strict';
// Раскладка «БУБЫ» по умолчанию для проверок: профиль пользователь правит в редакторе робота, а проверки
// не должны зависеть от того, куда он переставил датчики и опоры. Здесь — места из инструкции организаторов:
// скользящие опоры сзади по центру и на торцах балок, датчики линии под передней стенкой (y ±9 мм),
// HC-SR04 на левом боку, Sharp на правом боку (оба смотрят наружу); сервопривод с Г-образным хватом
// (крюк вправо) — на внутренней грани левой балки.
const fs = require('fs');
const path = require('path');
const R = require('../core/robot-edit.js');

const ROOT = path.resolve(__dirname, '..', '..');
const LAYOUT = [
  ['support_rear', 'rear', 0], ['support_front_left', 'beam-end-left', 91], ['support_front_right', 'beam-end-right', -91],
  ['line_L', 'front', 9], ['line_R', 'front', -9], ['ultrasonic', 'side-left', 18], ['ir_sharp', 'side-right', 18],
];

/** Профиль с раскладкой по умолчанию (prof меняется на месте и возвращается). */
function defaultLayout(prof, cat) {
  cat = cat || JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', prof.attachments), 'utf8'));
  R.applyAttachment(prof, cat.items.find((i) => i.id === 'grip-g'));
  R.seatMount(prof, 'servo', cat, 'beam-left', 66.5);
  for (const [id, seat, along] of LAYOUT) {
    if (!prof.mounts.items[id]) continue;
    R.seatMount(prof, id, cat, seat, along);
  }
  return prof;
}
/** Заводской профиль «БУБЫ» (robots/factory) — тот, что идёт с проектом; рабочий профиль правит пользователь. */
const FACTORY = path.join(ROOT, 'robots', 'factory', 'robot-buba-2627.json');
const WORK = path.join(ROOT, 'robots', 'robot-buba-2627.json');
function loadFactoryBuba() { return JSON.parse(fs.readFileSync(FACTORY, 'utf8')); }
/** Рабочий профиль пользователя или null, если его нет (приложение восстановит его из заводского при запуске). */
function loadSavedBuba() { return fs.existsSync(WORK) ? JSON.parse(fs.readFileSync(WORK, 'utf8')) : null; }
/** Заводской профиль «БУБЫ» в раскладке по умолчанию. */
function loadDefaultBuba() { return defaultLayout(loadFactoryBuba()); }

module.exports = { defaultLayout, loadDefaultBuba, loadFactoryBuba, loadSavedBuba, LAYOUT, FACTORY, WORK };
