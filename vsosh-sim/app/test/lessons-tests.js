'use strict';
// Занятия «Учебного поля»: каждое проходится и судья ставит полный балл.
// Решение ученика здесь — та же логика, что в fields/uchebnoe-pole/resheniya/*.ino, но на JS поверх заглушки
// контроллера (ШИМ как analogWrite, АЦП как analogRead, энкодеры — фронты канала A). Робот — заводской
// профиль «БУБЫ», судья — тот же TourRunner, что в приложении. Прошивка и arduino-cli не нужны.
// Запуск: node app/test/lessons-tests.js
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { RobotSim } = require('../core/robot-sim.js');
const { World } = require('../core/world.js');
const { parsePins } = require('../core/pins.js');
const { TourRunner } = require('../core/judge/runner.js');
const { CHECKS, TaskRun } = require('../core/judge/criteria.js');
const { StubMachine } = require('./stub-machine.js');
const { loadFactoryBuba } = require('./buba-default.js');

const ROOT = path.resolve(__dirname, '..', '..');
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };

const prof = loadFactoryBuba();
const pins = parsePins(path.resolve(ROOT, 'robots', prof.controller.pinout));
function loadLessonField(id) {
  const dir = path.join(ROOT, 'fields', id);
  const field = JSON.parse(fs.readFileSync(path.join(dir, 'field.json'), 'utf8'));
  const png = PNG.sync.read(fs.readFileSync(path.join(dir, field.texture)));
  const gray = new Uint8Array(png.width * png.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = Math.round(0.299 * png.data[j] + 0.587 * png.data[j + 1] + 0.114 * png.data[j + 2]);
  return { id, dir, field, png, gray, FIELD: { width_mm: field.size_mm[0], height_mm: field.size_mm[1], gray, wPx: png.width, hPx: png.height, pxPerMm: png.width / field.size_mm[0] } };
}
const F1 = loadLessonField('uchebnoe-pole'), F2 = loadLessonField('uchebnoe-pole-2');
// для занятий 1–6 (поле 1) — прежние имена
const { field, png, gray, FIELD } = F1;
const presets = JSON.parse(fs.readFileSync(path.join(ROOT, 'objects', 'cargo-presets.json'), 'utf8')).cargo;
const toSceneOf = (f, X, Y) => ({ x: (X - f.size_mm[0] / 2) / 1000, z: (Y - f.size_mm[1] / 2) / 1000 });

// ---- «программа ученика»: те же приёмы, что в решениях ----
const COUNTS_PER_MM = (2 * 11 * prof.drive.motor.gear_ratio) / (Math.PI * prof.geometry.wheels.diameter_mm);
function io(m) {
  const motor = (a, b, v) => { v = Math.max(-255, Math.min(255, Math.round(v))); if (v >= 0) { m.analogWrite(a, v); m.analogWrite(b, 0); } else { m.analogWrite(a, 0); m.analogWrite(b, -v); } };
  return {
    drive: (l, r) => { motor(pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, l); motor(pins.MOTOR_R_IN1, pins.MOTOR_R_IN2, r); },
    brake: () => { for (const p of [pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, pins.MOTOR_R_IN1, pins.MOTOR_R_IN2]) m.analogWrite(p, 255); },
    stop: () => { for (const p of [pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, pins.MOTOR_R_IN1, pins.MOTOR_R_IN2]) m.analogWrite(p, 0); },
    counts: () => (m.edges[pins.ENC_L_A] || 0),       // оба фронта канала A левого колеса (модуль пути)
    read: (p) => m.analogRead(p),
  };
}
/** Сценарий как последовательность шагов-генераторов: каждый шаг крутится, пока не вернёт true. */
function* program(steps) { for (const s of steps) { const st = {}; while (!s(st)) yield; } }
const wait = (ms) => (st) => { st.t = (st.t || 0) + 1; return st.t >= ms; };
const move = (o, mm, speed, sign = [1, 1]) => (st) => {
  if (st.c0 === undefined) { st.c0 = o.counts(); o.drive(sign[0] * speed, sign[1] * speed); }
  const done = o.counts() - st.c0;
  const left = mm * COUNTS_PER_MM - done;
  if (left <= 0) { o.brake(); return true; }
  if (left < 60 * COUNTS_PER_MM) o.drive(sign[0] * Math.max(90, speed * 0.6), sign[1] * Math.max(90, speed * 0.6));   // перед остановкой — медленнее
  return false;
};
const halt = (o, ms = 300) => (st) => { st.t = (st.t || 0) + 1; o.brake(); if (st.t >= ms) { o.stop(); return true; } return false; };

/** Прогон занятия n: робот на старте, жеребьёвка, старт, программа, оценка. */
async function lesson(n, makeSteps, seconds, opts = {}) {
  const L = n >= 7 ? F2 : F1, field = L.field;
  const task = field.tasks.find((t) => t.n === n);
  const m = new StubMachine();
  const world = new World(prof, field.size_mm, field);
  world.setWires(null);
  const zone = field.zones.find((z) => z.id === task.start.zone);
  const c = zone.rect ? [zone.rect[0] + zone.rect[2] / 2, zone.rect[1] + zone.rect[3] / 2] : zone.center;
  const robot = new RobotSim(m, prof, pins, L.FIELD, { ...toSceneOf(field, c[0], c[1]), yaw: (task.start.yaw_deg || 0) * Math.PI / 180 }, world);
  robot.display = [];
  const servo = (deg) => m.servo(pins.SERVO_PIN, 500 + deg / 180 * 2000);   // Servo: attach(SERVO_PIN, 500, 2500)
  const runner = new TourRunner(robot, field, prof);
  const T = () => m.nanos / 1e9;
  runner.configure({ day: 1, task: n, seed: opts.seed }, T());
  const lot = runner.draw(T(), presets[0]);
  const st0 = runner.start(T());
  const o = io(m);
  o.servo = servo; o.show = (lines) => { robot.display = lines; };     // «экран»: что программа напечатала
  o.us = () => robot.ultrasonicDistance();                                // HC-SR04: расстояние, м (или null)
  const gen = program(makeSteps(o, robot));
  for (let ms = 0; ms < seconds * 1000; ms++) {
    gen.next();
    m.advance(1e6); robot.step(0.001); runner.tick(T());
  }
  const st = { result: runner.score(T()) };        // «Финиш и оценка»: идущая попытка завершается и оценивается
  return { st, robot, world, lot, st0 };
}
const pts = (r) => `${r.st.result.points} из ${r.st.result.max_points}` + (r.st.result.checks.some((c) => !c.ok) ? ': не засчитано — ' + r.st.result.checks.filter((c) => !c.ok).map((c) => c.title).join('; ') : '');

(async () => {
  await World.init();

  console.log('0. Разметка полей и занятий');
  check('занятия 1–6 на «Учебном поле», 7–10 на «Учебном поле 2»', F1.field.tasks.map((t) => t.n).join() === '1,2,3,4,5,6'
    && F2.field.tasks.map((t) => t.n).join() === '7,8,9,10');
  for (const L of [F1, F2]) {
    const f = L.field;
    check(`${L.id}: баннер 1 пиксель = 1 мм, поле занятий`, L.png.width === f.size_mm[0] && L.png.height === f.size_mm[1] && f.tour.lessons === true);
    for (const t of f.tasks) {
      const files = [t.lesson.sketch, t.lesson.solution].map((x) => path.join(L.dir, x));
      const zones = t.score.map((q) => q.args.zone).concat(t.start.zone, (t.lottery && t.lottery.positions) || []).filter(Boolean);
      const objs = t.score.map((q) => q.args.object).concat((t.lottery && t.lottery.objects) || []).filter(Boolean);
      check(`занятие ${t.n}: подсказки, заготовка и решение на месте, зоны, предметы и проверки из словаря`,
        t.lesson.hints.length >= 2 && files.every((x) => fs.existsSync(x))
        && zones.every((z) => f.zones.some((q) => q.id === z)) && objs.every((o) => (f.objects || []).some((q) => q.id === o))
        && t.score.every((q) => CHECKS[q.check]),
        files.filter((x) => !fs.existsSync(x)).map((x) => path.relative(ROOT, x)).join(', '));
      const ino = fs.existsSync(files[1]) ? fs.readFileSync(files[1], 'utf8') : '';
      check(`занятие ${t.n}: решение подключает robot_pins.h`, /#include\s+"robot_pins\.h"/.test(ino));
    }
    const g = (X, Y) => L.gray[Math.round(Y) * L.png.width + Math.round(X)];
    check(`${L.id}: зоны светлые — датчик линии видит их как белое (яркость > 200)`, f.zones.filter((z) => z.rect && !/^P\d/.test(z.id))
      .every((z) => g(z.rect[0] + 40, z.rect[1] + 40) > 200));
  }

  console.log('\n1. Привет, экран (дисплей — снимок для судьи)');
  {
    const t = field.tasks[0];
    const run = new TaskRun(field, t);
    const zone = field.zones.find((z) => z.id === 'START1').rect;
    const poly = [[zone[0] + 60, zone[1] + 60], [zone[0] + 290, zone[1] + 60], [zone[0] + 290, zone[1] + 290], [zone[0] + 60, zone[1] + 290]];
    const ok = run.result({ robot: { poly, yaw_deg: 0 }, cargo: [], objects: [], moving: false, display: ['HELLO', ''] });
    const bad = run.result({ robot: { poly, yaw_deg: 0 }, cargo: [], objects: [], moving: false, display: ['', 'HELLO'] });
    check('HELLO в первой строке — полный балл', ok.score === ok.max, `${ok.score} из ${ok.max}`);
    check('HELLO во второй строке — балл за экран не даётся', bad.score === 1);
  }

  console.log('\n2. Вперёд до финиша');
  {
    const r = await lesson(2, (o) => [wait(200), move(o, 725, 160), halt(o)], 8);
    check('полный балл', r.st.result.points === r.st.result.max_points, pts(r));
    const short = await lesson(2, (o) => [wait(200), move(o, 400, 160), halt(o)], 8);
    check('не доехал — балла за финиш нет', short.st.result.points === 1, pts(short));
  }

  console.log('\n3. Туда и обратно');
  {
    const r = await lesson(3, (o) => [wait(200), move(o, 720, 160), halt(o), move(o, 273, 120, [-1, 1]), halt(o), move(o, 720, 160), halt(o)], 20);
    check('полный балл', r.st.result.points === r.st.result.max_points, pts(r) + `, курс ${(r.robot.yaw * 180 / Math.PI).toFixed(1)}°`);
  }

  console.log('\n4. По линии');
  {
    const follow = (o) => (st) => {
      st.ms = (st.ms || 0) + 1;
      if (st.ms % 2) return false;
      const l = o.read(pins.LINE_L), r = o.read(pins.LINE_R);
      st.white = l < 300 && r < 300 ? (st.white || 0) + 2 : 0;
      if (st.white >= 60) { o.brake(); return true; }            // линия кончилась
      const u = Math.trunc(0.18 * (l - r)); o.drive(150 - u, 150 + u);
      return false;
    };
    const r = await lesson(4, (o) => [wait(200), follow(o), halt(o)], 30);
    const [X, Y] = [r.robot.x * 1000 + field.size_mm[0] / 2, r.robot.z * 1000 + field.size_mm[1] / 2];
    check('полный балл', r.st.result.points === r.st.result.max_points, pts(r) + `, робот в (${X.toFixed(0)}; ${Y.toFixed(0)}) мм`);
  }

  console.log('\n5. Стоп у стенки (Sharp на переду робота)');
  {
    const approach = (o) => (st) => {
      st.ms = (st.ms || 0) + 1;
      if (st.ms === 1) o.drive(150, 150);
      if (st.ms % 40) return false;                                // новое значение Sharp — раз в 38 мс
      const v = o.read(pins.IR_SHARP);
      st.avg = st.avg === undefined ? v : st.avg * 0.5 + v * 0.5;
      if (st.avg > 330) o.drive(100, 100);                         // ближе 25 см — медленнее
      if (st.avg > 600) { o.brake(); return true; }                // около 12 см
      return false;
    };
    const r = await lesson(5, (o) => [wait(200), approach(o), halt(o)], 25);
    const X = r.robot.x * 1000 + field.size_mm[0] / 2;
    check('полный балл', r.st.result.points === r.st.result.max_points, pts(r) + `, центр робота на X = ${X.toFixed(0)} мм`);
  }

  console.log('\n6. Вытолкни кубик');
  {
    const r = await lesson(6, (o) => [wait(200), move(o, 320, 150), halt(o)], 10);
    const far = await lesson(6, (o) => [wait(200), move(o, 700, 150), halt(o)], 10);
    check('уехал из ринга целиком — балла за ринг нет', far.st.result.points === 2, pts(far));
    const cube = r.world.objectState().find((q) => q.id === 'CUBE');
    check('полный балл', r.st.result.points === r.st.result.max_points, pts(r) + `, кубик на X = ${(cube.p[0] * 1000 + field.size_mm[0] / 2).toFixed(0)} мм`);
  }

  // ---------- «Учебное поле 2» ----------
  const until = (o, speed, stopIf) => (st) => { if (!st.go) { o.drive(speed, speed); st.go = true; } if (stopIf(st)) { o.brake(); return true; } return false; };
  const after = (fn) => (st) => { fn(); return true; };

  console.log('\n7. Сосчитай черты');
  {
    const cnt = { n: 0, black: false };
    const countMove = (o) => { const mv = move(o, 1625, 160); return (st) => {
      const v = o.read(pins.LINE_L);
      if (!cnt.black && v > 600) { cnt.black = true; cnt.n++; } else if (cnt.black && v < 300) cnt.black = false;
      return mv(st); }; };
    const r = await lesson(7, (o) => [wait(200), countMove(o), halt(o), after(() => o.show([String(cnt.n), '']))], 15);
    check('полный балл, насчитано черт: ' + cnt.n, r.st.result.points === r.st.result.max_points, pts(r));
  }

  console.log('\n8. Кубик в гараж');
  {
    const r = await lesson(8, (o) => [wait(200), move(o, 970, 140), halt(o)], 15);
    const c = r.world.objectState().find((q) => q.id === 'CUBE8');
    check('полный балл', r.st.result.points === r.st.result.max_points, pts(r) + `, кубик в (${(c.p[0] * 1000 + 1500).toFixed(0)}; ${(c.p[2] * 1000 + 800).toFixed(0)}) мм`);
  }

  console.log('\n9. Найди кубик (все три места жребия)');
  {
    const seen = new Set();
    for (let seed = 1; seed < 200 && seen.size < 3; seed++) {
      const place = require('../core/judge/lottery.js').drawMarkup(F2.field.tasks.find((t) => t.n === 9), seed).places.CUBE9;
      if (seen.has(place)) continue;
      seen.add(place);
      const r = await lesson(9, (o) => [wait(200), until(o, 150, () => { const d = o.us(); return d !== null && d < 0.25; }), halt(o),
        move(o, 137, 120, [-1, 1]), halt(o), move(o, 300, 150), halt(o)], 30, { seed });
      check(`кубик на месте ${place}: полный балл`, r.st.result.points === r.st.result.max_points, pts(r));
    }
  }

  console.log('\n10. Сбей кеглю хватом');
  {
    const r = await lesson(10, (o) => [after(() => o.servo(90)), wait(300), move(o, 130, 120), halt(o), after(() => o.servo(180)), wait(800)], 6);
    const k = r.world.objectState().find((q) => q.id === 'KEG');
    check('полный балл', r.st.result.points === r.st.result.max_points, pts(r) + `, угол хвата ${r.robot.servo.angle.toFixed(0)}°${r.robot.servo.stalled ? ' упор ' + r.robot.servo.stalled : ''}, кегля в (${(k.p[0] * 1000 + 1500).toFixed(0)}; ${(k.p[2] * 1000 + 800).toFixed(0)}) мм`);
    const r0 = await lesson(10, (o) => [after(() => o.servo(90)), wait(300), move(o, 130, 120), halt(o), wait(800)], 6);
    check('без взмаха хватом кегля остаётся в кружке', r0.st.result.points === 1, pts(r0));
  }

  // Имена, которые библиотеки объявляют макросами: переменная с таким именем не собирается
  // (так было с занятием 7: const int BLACK — а Adafruit_SSD1306.h объявляет BLACK и WHITE)
  console.log('\nИмена в скетчах занятий не совпадают с макросами библиотек');
  {
    const MACROS = { 'Adafruit_SSD1306.h': ['BLACK', 'WHITE', 'INVERSE'], 'Arduino.h': ['HIGH', 'LOW', 'INPUT', 'OUTPUT', 'PI', 'DEC', 'HEX', 'BIN', 'CHANGE', 'RISING', 'FALLING'] };
    const bad = [];
    for (const f of ['uchebnoe-pole', 'uchebnoe-pole-2', 'zakl-2026-day1']) for (const sub of ['resheniya', 'zagotovki']) {
      const dir = path.join(ROOT, 'fields', f, sub);
      for (const n of fs.readdirSync(dir).filter((x) => x.endsWith('.ino'))) {
        const code = fs.readFileSync(path.join(dir, n), 'utf8').replace(/\/\/.*$/gm, '');
        for (const [lib, names] of Object.entries(MACROS)) {
          if (lib !== 'Arduino.h' && !code.includes(lib)) continue;
          for (const nm of names) if (new RegExp(`\\b(?:int|long|float|bool|byte|char|uint\\w*|const\\s+\\w+)\\s+(?:[\\w\\s=,]*,\\s*)?${nm}\\b`).test(code)) bad.push(`${f}/${sub}/${n}: ${nm}`);
        }
      }
    }
    check('нет переменных BLACK, WHITE, HIGH… (их объявляют библиотеки)', bad.length === 0, bad.join('; '));
  }

  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
