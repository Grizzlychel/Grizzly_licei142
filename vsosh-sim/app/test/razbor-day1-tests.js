'use strict';
// «Разбор дня 1»: задачи 1, 2, 5, 6 «Поля 1» (ЗЭ ВсОШ 2026) проходятся решениями учителя, встроенный судья тура
// ставит полный балл. Решение здесь — та же логика, что в fields/zakl-2026-day1/resheniya/*.ino, но на JS поверх
// заглушки контроллера (как в lessons-tests.js). Задача 6 — на всех восьми жребиях. Прошивка не нужна.
// Запуск: node app/test/razbor-day1-tests.js
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { RobotSim } = require('../core/robot-sim.js');
const { World } = require('../core/world.js');
const { parsePins } = require('../core/pins.js');
const { TourRunner } = require('../core/judge/runner.js');
const S = require('../core/judge/setup.js');
const L = require('../core/judge/lottery.js');
const { StubMachine } = require('./stub-machine.js');
const { loadFactoryBuba } = require('./buba-default.js');

const ROOT = path.resolve(__dirname, '..', '..');
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };

const prof = loadFactoryBuba();
const pins = parsePins(path.resolve(ROOT, 'robots', prof.controller.pinout));
const DIR = path.join(ROOT, 'fields', 'zakl-2026-day1');
const field = JSON.parse(fs.readFileSync(path.join(DIR, 'field.json'), 'utf8'));
const png = PNG.sync.read(fs.readFileSync(path.join(DIR, field.texture)));
const gray = new Uint8Array(png.width * png.height);
for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = Math.round(0.299 * png.data[j] + 0.587 * png.data[j + 1] + 0.114 * png.data[j + 2]);
const FIELD = { width_mm: field.size_mm[0], height_mm: field.size_mm[1], gray, wPx: png.width, hPx: png.height, pxPerMm: png.width / field.size_mm[0] };
const preset = JSON.parse(fs.readFileSync(path.join(ROOT, 'objects', 'cargo-presets.json'), 'utf8')).cargo.find((c) => c.id === field.cargo_presets[0]);
const toScene = (X, Y) => ({ x: (X - field.size_mm[0] / 2) / 1000, z: (Y - field.size_mm[1] / 2) / 1000 });

// ---- «программа ученика»: те же приёмы, что в решениях ----
const COUNTS_PER_MM = (2 * 11 * prof.drive.motor.gear_ratio) / (Math.PI * prof.geometry.wheels.diameter_mm);
const TURN_90 = Math.PI * 173.8 / 4;
function io(m) {
  const motor = (a, b, v) => { v = Math.max(-255, Math.min(255, Math.round(v))); if (v >= 0) { m.analogWrite(a, v); m.analogWrite(b, 0); } else { m.analogWrite(a, 0); m.analogWrite(b, -v); } };
  return {
    drive: (l, r) => { motor(pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, l); motor(pins.MOTOR_R_IN1, pins.MOTOR_R_IN2, r); },
    brake: () => { for (const p of [pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, pins.MOTOR_R_IN1, pins.MOTOR_R_IN2]) m.analogWrite(p, 255); },
    stop: () => { for (const p of [pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, pins.MOTOR_R_IN1, pins.MOTOR_R_IN2]) m.analogWrite(p, 0); },
    counts: () => (m.edges[pins.ENC_L_A] || 0),
  };
}
function* program(steps) { for (const s of steps) { const st = {}; while (!s(st)) yield; } }
const move = (o, mm, speed, sign = [1, 1]) => (st) => {
  if (st.c0 === undefined) { st.c0 = o.counts(); o.drive(sign[0] * speed, sign[1] * speed); }
  const left = mm * COUNTS_PER_MM - (o.counts() - st.c0);
  if (left <= 0) { o.brake(); return true; }
  if (left < 60 * COUNTS_PER_MM) o.drive(sign[0] * Math.max(90, speed * 0.6), sign[1] * Math.max(90, speed * 0.6));
  return false;
};
const halt = (o, ms = 300) => (st) => { st.t = (st.t || 0) + 1; o.brake(); if (st.t >= ms) { o.stop(); return true; } return false; };
const fwd = (o, mm, sp) => [move(o, mm, sp), halt(o)];
const back = (o, mm, sp) => [move(o, mm, sp, [-1, -1]), halt(o)];
const left = (o, deg) => [move(o, TURN_90 * deg / 90, 120, [-1, 1]), halt(o)];
const right = (o, deg) => [move(o, TURN_90 * deg / 90, 120, [1, -1]), halt(o)];

/** Поиск груза на ходу (scan() в решении 6): вперёд mm, середина участка, где дальномер видит ближе 1000 мм. */
const scan = (o, robot, mm, speed, out) => (st) => {
  if (st.c0 === undefined) { st.c0 = o.counts(); st.first = -1; st.last = -1; st.k = 0; o.drive(speed, speed); }
  const done = o.counts() - st.c0;
  if (done >= mm * COUNTS_PER_MM) { o.brake(); out.mid = st.first < 0 ? -1 : (st.first + st.last) / 2; return true; }
  if (++st.k % 6 === 0) {                        // замер раз в ~6 мс, как usMm() + delay(5)
    const d = robot.ultrasonicDistance();
    if (d !== null && d * 1000 < 1000) { const at = done / COUNTS_PER_MM; if (st.first < 0) st.first = at; st.last = at; }
  }
  return false;
};
const UP_Y = [1050, 840, 630, 420];
const nearest = (y, nums) => nums[UP_Y.reduce((b, v, i) => (Math.abs(y - v) < Math.abs(y - UP_Y[b]) ? i : b), 0)];

const SOLUTIONS = {
  1: (o) => [...fwd(o, 486, 140), ...back(o, 100, 140)],
  2: (o) => [...fwd(o, 1050, 170), ...left(o, 180), ...fwd(o, 1050, 170)],
  5: (o) => [...fwd(o, 400, 170), ...right(o, 90), ...fwd(o, 600, 170), ...right(o, 90), ...fwd(o, 400, 170)],
  6: (o, robot) => {
    const up = {}, down = {}, skip = (step) => (st) => o.done || step(st);   // нашли слева — дальше не едем
    return [scan(o, robot, 1100, 150, up), halt(o),
      () => { if (up.mid >= 0) { o.show([String(nearest(1275 - up.mid, [1, 2, 3, 4]))]); o.done = true; } return true; },
      ...left(o, 180).map(skip), skip(scan(o, robot, 1100, 150, down)), skip(halt(o)),
      () => { if (!o.done && down.mid >= 0) o.show([String(nearest(175 + down.mid, [8, 7, 6, 5]))]); return true; }];
  },
};

/** Попытка как на туре: жеребьёвка, робот в стартовой зоне, груз с роботом — вплотную, «Старт», программа, оценка. */
function attempt(n, seed, seconds) {
  const task = field.tasks.find((t) => t.n === n);
  const m = new StubMachine();
  const world = new World(prof, field.size_mm, field);
  world.setWires(null);
  const runner = new TourRunner({ world }, field, prof);   // робот подставляется ниже: draw() его не трогает
  runner.configure({ day: 1, task: n, seed }, 0);
  const lot = runner.draw(0, preset);
  const yaw = (task.start.yaw_deg || 0) * Math.PI / 180;
  const robot = new RobotSim(m, prof, pins, FIELD, { ...toScene(...lot.start_point), yaw }, world);
  robot.display = [];
  runner.robot = robot;
  for (const w of lot.scene) world.addCargo(w.id, preset, w.pos, w.yaw);
  for (const id of lot.with_robot) {
    const a = S.withRobotAhead(prof.geometry, preset.size_mm);
    world.addCargo(id, preset, { x: robot.x + a * Math.cos(yaw), y: 0, z: robot.z - a * Math.sin(yaw) }, yaw);
  }
  const T = () => m.nanos / 1e9;
  runner.start(T());
  const o = io(m);
  o.show = (lines) => { robot.display = lines; };
  const gen = program(SOLUTIONS[n](o, robot));
  for (let ms = 0; ms < seconds * 1000; ms++) { gen.next(); m.advance(1e6); robot.step(0.001); runner.tick(T()); }
  const r = runner.score(T());
  const X = robot.x * 1000 + field.size_mm[0] / 2, Y = robot.z * 1000 + field.size_mm[1] / 2;
  return { r, lot, X, Y, robot, world };
}
const info = (a) => `${a.r.points} из ${a.r.max_points}` + (a.r.checks.some((c) => !c.ok) ? ' — не засчитано: ' + a.r.checks.filter((c) => !c.ok).map((c) => c.title + (c.detail ? ` (${c.detail})` : '')).join('; ') : '')
  + `; робот в (${a.X.toFixed(0)}; ${a.Y.toFixed(0)}) мм`;

(async () => {
  await World.init();

  console.log('0. Разметка: задачи с разбором');
  const withLesson = field.tasks.filter((t) => t.lesson);
  check('разбор у задач 1, 2, 5, 6; остальные задачи дня 1 — без изменений', withLesson.map((t) => t.n).join() === '1,2,5,6' && field.tasks.length === 8);
  check('поле остаётся полем тура (встроенный судья, не занятия)', field.tour && field.tour.day === 1 && !field.tour.lessons && field.tour.judge !== 'criteria');
  for (const t of withLesson) {
    const files = [t.lesson.sketch, t.lesson.solution].map((x) => path.join(DIR, x));
    check(`задача ${t.n}: три подсказки, заготовка и решение на месте, решение подключает robot_pins.h`,
      t.lesson.hints.length === 3 && files.every((f) => fs.existsSync(f)) && /#include\s+"robot_pins\.h"/.test(fs.readFileSync(files[1], 'utf8')));
  }
  const gen = require('../../tools/fields/razbor-day1.js');
  check('скетчи совпадают с генератором tools/fields/razbor-day1.js', Object.keys(gen.TASKS).every((n) => fs.readFileSync(path.join(DIR, 'resheniya', `zadacha-${n}.ino`), 'utf8').includes(gen.TASKS[n].lesson.sol)));

  console.log('\n1. Груз с роботом стоит вплотную, а не в корпусе (задача 1)');
  {
    const a = attempt(1, 1, 0.3);
    const c0 = a.world.cargoState()[0];
    const dx = Math.hypot(c0.p[0] - a.robot.x, c0.p[2] - a.robot.z) * 1000;
    const want = S.withRobotAhead(prof.geometry, preset.size_mm) * 1000;
    check('за 0,3 с до старта программы груз не выбит из-под робота', Math.abs(dx - want) < 3, `центр груза в ${dx.toFixed(1)} мм от центра робота, поставлен в ${want.toFixed(1)}`);
  }

  console.log('\n2. Задачи на полный балл');
  for (const [n, sec] of [[1, 8], [2, 22], [5, 18]]) {
    const a = attempt(n, 1, sec);
    check(`задача ${n} «${field.tasks.find((t) => t.n === n).title}»`, a.r.points === a.r.max_points, info(a));
  }
  const seeds = {};
  for (let s = 1; s < 500 && Object.keys(seeds).length < 8; s++) { const c = L.drawDay1(6, s).cards[0]; if (!seeds[c]) seeds[c] = s; }
  for (let card = 1; card <= 8; card++) {
    const a = attempt(6, seeds[card], 26);
    check(`задача 6 «Найти груз и показать номер поля», груз в поле №${card}`, a.r.points === a.r.max_points && a.robot.display[0] === String(card),
      info(a) + `; экран: «${a.robot.display[0] || ''}»`);
  }

  console.log('\n3. Неверные решения не проходят');
  {
    SOLUTIONS[91] = (o) => [...fwd(o, 300, 140), ...back(o, 100, 140)];          // недотолкал: груз не на черте 50
    SOLUTIONS[92] = (o) => [...fwd(o, 850, 170), ...left(o, 180), ...fwd(o, 850, 170)];   // не целиком за чертой 70
    const t91 = (() => { const S1 = SOLUTIONS[1]; SOLUTIONS[1] = SOLUTIONS[91]; const a = attempt(1, 1, 8); SOLUTIONS[1] = S1; return a; })();
    const t92 = (() => { const S2 = SOLUTIONS[2]; SOLUTIONS[2] = SOLUTIONS[92]; const a = attempt(2, 1, 20); SOLUTIONS[2] = S2; return a; })();
    check('задача 1: груз недотолкан — балла нет', t91.r.points < t91.r.max_points, info(t91));
    check('задача 2: робот не целиком за чертой 70 — балла нет', t92.r.points < t92.r.max_points, info(t92));
  }

  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
