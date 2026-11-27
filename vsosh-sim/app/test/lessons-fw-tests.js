'use strict';
// Занятия «Учебного поля» на настоящей прошивке: решения учителя (fields/uchebnoe-pole/resheniya/*.ino)
// компилируются arduino-cli, работают на эмуляторе RP2040 с физикой робота, а судья (тот же TourRunner,
// что в приложении) ставит полный балл. Так проверяется, что решения собираются и действительно проходят.
// Нужна Arduino IDE 2.x с пакетом плат Pico; для занятия 1 — библиотеки Adafruit SSD1306 и Adafruit GFX.
// Собранные прошивки кэшируются в app/test/fixtures — потом тест идёт и без arduino-cli.
// Запуск: node app/test/lessons-fw-tests.js
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { buildCached } = require('./fwcache.js');
const { PicoMachine } = require('../core/pico-machine.js');
const { RobotSim } = require('../core/robot-sim.js');
const { World } = require('../core/world.js');
const { parsePins } = require('../core/pins.js');
const { Ssd1306 } = require('../core/ssd1306.js');
const { readText } = require('../core/display-text.js');
const { TourRunner } = require('../core/judge/runner.js');
const { loadFactoryBuba } = require('./buba-default.js');

const ROOT = path.resolve(__dirname, '..', '..');
const extraArgs = (process.env.ARDUINO_EXTRA || '').split(';').filter(Boolean);
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };

const prof = loadFactoryBuba();
const pinsFile = path.resolve(ROOT, 'robots', prof.controller.pinout);
const pins = parsePins(pinsFile);
function loadLessonField(id) {
  const dir = path.join(ROOT, 'fields', id);
  const field = JSON.parse(fs.readFileSync(path.join(dir, 'field.json'), 'utf8'));
  const png = PNG.sync.read(fs.readFileSync(path.join(dir, field.texture)));
  const gray = new Uint8Array(png.width * png.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = Math.round(0.299 * png.data[j] + 0.587 * png.data[j + 1] + 0.114 * png.data[j + 2]);
  return { id, dir, field, FIELD: { width_mm: field.size_mm[0], height_mm: field.size_mm[1], gray, wPx: png.width, hPx: png.height, pxPerMm: png.width / field.size_mm[0] } };
}
const FIELDS = ['uchebnoe-pole', 'uchebnoe-pole-2'].map(loadLessonField);
const presets = JSON.parse(fs.readFileSync(path.join(ROOT, 'objects', 'cargo-presets.json'), 'utf8')).cargo;
const toScene = (field, X, Y) => ({ x: (X - field.size_mm[0] / 2) / 1000, z: (Y - field.size_mm[1] / 2) / 1000 });

async function build(file, title) {
  const text = fs.readFileSync(pinsFile, 'utf8');
  const r = await buildCached({ code: fs.readFileSync(file, 'utf8'), board: 'pico', configFile: null, extraArgs, title,
    extraFiles: { [path.basename(pinsFile)]: text, 'robot_pins.h': text } });
  if (!r.ok) { console.log(r.log.slice(-1500)); throw new Error('компиляция ' + path.relative(ROOT, file)); }
  return r;
}

/** Занятие n по решению учителя: включение, «На старт», «Старт» (SB1 на 150 мс), работа, «Финиш и оценка». */
async function lesson(L, n, seconds, seed) {
  const field = L.field, DIR = L.dir;
  const task = field.tasks.find((t) => t.n === n);
  console.log(`     занятие ${n}: сборка и прогон…`);
  const fw = await build(path.join(DIR, task.lesson.solution), `Занятие ${n}: ${task.title}`);
  const m = new PicoMachine({ cpuHz: fw.cpuHz }); m.load(fw.firmware);
  const lines = []; m.on('serial', (p, t) => lines.push(t.trim()));
  // дисплей на шине I²C, как в потоке эмуляции приложения
  const disp = new Ssd1306();
  m.addI2CDevice((pins.I2C_SDA >> 1) & 1, parseInt(prof.sensors.display.address, 16), disp);
  const world = new World(prof, field.size_mm, field);
  world.setWires(null);
  const zone = field.zones.find((z) => z.id === task.start.zone);
  const c = zone.rect ? [zone.rect[0] + zone.rect[2] / 2, zone.rect[1] + zone.rect[3] / 2] : zone.center;
  const robot = new RobotSim(m, prof, pins, L.FIELD, { ...toScene(field, c[0], c[1]), yaw: (task.start.yaw_deg || 0) * Math.PI / 180 }, world);
  Object.defineProperty(robot, 'display', { configurable: true, get: () => (disp.on ? readText(disp.pixels(), disp.w, disp.h) : []) });
  const runner = new TourRunner(robot, field, prof);
  const T = () => m.nanos / 1e9;
  m.setPin(pins.BTN_1, false);
  const run = (sec) => { const end = m.nanos + sec * 1e9; while (m.nanos < end) { m.runUntil((Math.floor(m.nanos / 1e6) + 1) * 1e6); robot.step(0.001); runner.tick(T()); } };
  run(0.5);                                           // программа загружена и ждёт SB1
  runner.configure({ day: 1, task: n, seed }, T());
  runner.draw(T(), presets[0]);
  runner.start(T());
  m.setPin(pins.BTN_1, true); run(0.15); m.setPin(pins.BTN_1, false);   // «Старт» нажимает SB1
  // работа программы: не дольше seconds; поехавший робот, простоявший 1 с, — закончил (так тест в разы быстрее)
  let moved = false, still = 0;
  for (let k = 0; k < seconds * 10; k++) {
    run(0.1);
    const going = Math.abs(robot.v) > 0.01 || Math.abs(robot.w) > 0.05;
    moved = moved || going; still = going ? 0 : still + 0.1;
    if (moved && still >= 1.0) break;
  }
  const result = runner.score(T());
  const X = robot.x * 1000 + field.size_mm[0] / 2, Y = robot.z * 1000 + field.size_mm[1] / 2;
  const miss = result.checks.filter((q) => !q.ok).map((q) => q.title);
  const lot = runner.tour.lottery && runner.tour.lottery.places && Object.values(runner.tour.lottery.places).join(', ');
  check(`занятие ${n} «${task.title}»${lot ? ' (жребий: ' + lot + ')' : ''}: решение собрано, судья ставит полный балл`, result.points === result.max_points,
    `${result.points} из ${result.max_points}${miss.length ? ' — не засчитано: ' + miss.join('; ') : ''}; робот в (${X.toFixed(0)}; ${Y.toFixed(0)}) мм`
    + (robot.display.some(Boolean) ? `; экран: ${JSON.stringify(robot.display.slice(0, 2))}` : '') + (lines.length ? `; Serial: ${lines.slice(-2).join(' | ')}` : ''));
}

/**
 * «Разбор дня 1» (fields/zakl-2026-day1): задача n на «Поле 1» со встроенным судьёй тура. Робот — в стартовую зону
 * из жеребьёвки (или зону из разметки задачи), груз «с роботом» — вплотную к корпусу, как в приложении.
 */
const S = require('../core/judge/setup.js');
async function dayOne(D, n, seconds, seed) {
  const field = D.field, task = field.tasks.find((t) => t.n === n);
  const preset = presets.find((c) => c.id === field.cargo_presets[0]);
  console.log(`     разбор дня 1, задача ${n}: сборка и прогон…`);
  const fw = await build(path.join(D.dir, task.lesson.solution), `Разбор дня 1, задача ${n}: ${task.title}`);
  const m = new PicoMachine({ cpuHz: fw.cpuHz }); m.load(fw.firmware);
  const lines = []; m.on('serial', (p, t) => lines.push(t.trim()));
  const disp = new Ssd1306();
  m.addI2CDevice((pins.I2C_SDA >> 1) & 1, parseInt(prof.sensors.display.address, 16), disp);
  const world = new World(prof, field.size_mm, field);
  world.setWires(null);
  const runner = new TourRunner({ world }, field, prof);
  runner.configure({ day: 1, task: n, seed }, 0);
  const lot = runner.draw(0, preset);
  const yaw = (task.start.yaw_deg || 0) * Math.PI / 180;
  const robot = new RobotSim(m, prof, pins, D.FIELD, { ...toScene(field, ...lot.start_point), yaw }, world);
  Object.defineProperty(robot, 'display', { configurable: true, get: () => (disp.on ? readText(disp.pixels(), disp.w, disp.h) : []) });
  runner.robot = robot;
  for (const w of lot.scene) world.addCargo(w.id, preset, w.pos, w.yaw);
  for (const id of lot.with_robot) {
    const a = S.withRobotAhead(prof.geometry, preset.size_mm);
    world.addCargo(id, preset, { x: robot.x + a * Math.cos(yaw), y: 0, z: robot.z - a * Math.sin(yaw) }, yaw);
  }
  const T = () => m.nanos / 1e9;
  m.setPin(pins.BTN_1, false);
  const run = (sec) => { const end = m.nanos + sec * 1e9; while (m.nanos < end) { m.runUntil((Math.floor(m.nanos / 1e6) + 1) * 1e6); robot.step(0.001); runner.tick(T()); } };
  run(0.5);
  runner.start(T());
  m.setPin(pins.BTN_1, true); run(0.15); m.setPin(pins.BTN_1, false);
  let moved = false, still = 0;
  for (let k = 0; k < seconds * 10; k++) {
    run(0.1);
    const going = Math.abs(robot.v) > 0.01 || Math.abs(robot.w) > 0.05;
    moved = moved || going; still = going ? 0 : still + 0.1;
    if (moved && still >= 1.0) break;
  }
  const result = runner.score(T());
  const X = robot.x * 1000 + field.size_mm[0] / 2, Y = robot.z * 1000 + field.size_mm[1] / 2;
  const miss = result.checks.filter((q) => !q.ok).map((q) => q.title + (q.detail ? ` (${q.detail})` : ''));
  check(`разбор дня 1, задача ${n} «${task.title}»${lot.lottery.cards.length ? ' (жребий: ' + lot.lottery.note + ')' : ''}: решение собрано, судья ставит полный балл`,
    result.points === result.max_points,
    `${result.points} из ${result.max_points}${miss.length ? ' — не засчитано: ' + miss.join('; ') : ''}; робот в (${X.toFixed(0)}; ${Y.toFixed(0)}) мм`
    + (robot.display.some(Boolean) ? `; экран: ${JSON.stringify(robot.display.slice(0, 1))}` : '') + (lines.length ? `; Serial: ${lines.slice(-1).join('')}` : ''));
}

(async () => {
  await World.init();
  const seconds = { 1: 2, 2: 8, 3: 20, 4: 30, 5: 25, 6: 10, 7: 15, 8: 15, 9: 30, 10: 4 };
  for (const L of FIELDS) {
    for (const t of L.field.tasks) {
      // ошибка одного занятия (не собралось, нет прошивки в кэше) не останавливает остальные: каждое — своей строкой
      const one = async (seed) => {
        try { await lesson(L, t.n, seconds[t.n] || 20, seed); } catch (e) {
          check(`занятие ${t.n} «${t.title}»`, false, e.needFixtures ? 'прошивки нет в кэше — нужна Arduino IDE (test.bat)' : e.message);
          return false;
        }
        return true;
      };
      if (t.lottery) { for (const seed of [7, 1, 2]) if (!(await one(seed))) break; }   // жребии P1, P2, P3
      else await one();
    }
  }
  // разбор дня 1: задачи 1, 2, 5 и задача 6 на трёх жребиях (поле слева внизу, слева вверху, справа)
  const D = loadLessonField('zakl-2026-day1');
  const L1 = require('../core/judge/lottery.js');
  const seedFor = (card) => { for (let s = 1; s < 500; s++) if (L1.drawDay1(6, s).cards[0] === card) return s; return 1; };
  for (const [n, sec, card] of [[1, 8], [2, 22], [5, 18], [6, 26, 1], [6, 26, 4], [6, 26, 7]]) {
    try { await dayOne(D, n, sec, card ? seedFor(card) : 1); } catch (e) {
      check(`разбор дня 1, задача ${n}`, false, e.needFixtures ? 'прошивки нет в кэше — нужна Arduino IDE (test.bat)' : e.message);
    }
  }
  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e.needFixtures ? e.message : e); process.exit(1); });
