'use strict';
// Тесты физики робота «БУБА»: прошивка на PicoMachine + RobotSim, без окна.
// Каждый сценарий сверяется с эталоном без прошивки — той же программой на JS поверх заглушки контроллера.
// Запуск: node test/robot-tests.js   (нужен arduino-cli с ядром rp2040; ARDUINO_EXTRA — доп. аргументы через «;»)
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { buildCached, sketch } = require('./fwcache.js');
const { PicoMachine } = require('../core/pico-machine.js');
const { RobotSim, Motor } = require('../core/robot-sim.js');
const { parsePins } = require('../core/pins.js');

const { StubMachine } = require('./stub-machine.js');

const ROOT = path.resolve(__dirname, '..', '..');
const prof = require('./buba-default.js').loadDefaultBuba();   // раскладка по умолчанию: правки пользователя не влияют
const pinsFile = path.resolve(ROOT, 'robots', prof.controller.pinout);      // firmware/pico/robot_pins_buba.h
const pins = parsePins(pinsFile);
const extraArgs = (process.env.ARDUINO_EXTRA || '').split(';').filter(Boolean);
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };

function field(id) {
  const fj = JSON.parse(fs.readFileSync(path.join(ROOT, 'fields', id, 'field.json'), 'utf8'));
  const png = PNG.sync.read(fs.readFileSync(path.join(ROOT, 'fields', id, fj.texture)));
  const gray = new Uint8Array(png.width * png.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = Math.round(0.299 * png.data[j] + 0.587 * png.data[j + 1] + 0.114 * png.data[j + 2]);
  return { width_mm: fj.size_mm[0], height_mm: fj.size_mm[1], gray, wPx: png.width, hPx: png.height, pxPerMm: png.width / fj.size_mm[0] };
}
const F1 = field('zakl-2026-day1');
const toScene = (X, Y) => ({ x: (X - 1250) / 1000, z: (Y - 750) / 1000 });
const toField = (x, z) => [x * 1000 + 1250, z * 1000 + 750];
const WHEEL = prof.geometry.wheels.diameter_mm, AXLE = prof.geometry.wheels.axle_x_mm / 1000;

async function build(code) {
  const text = fs.readFileSync(pinsFile, 'utf8');
  const r = await buildCached({ code, board: 'pico', configFile: null, extraArgs,
    extraFiles: { [path.basename(pinsFile)]: text, 'robot_pins.h': text } });
  if (!r.ok) { console.log(r.log.slice(-1500)); throw new Error('компиляция'); }
  return r;
}
function machine(fw, pose) {
  const m = new PicoMachine({ cpuHz: fw.cpuHz }); m.load(fw.firmware);
  const lines = []; m.on('serial', (p, t) => lines.push(t.trim()));
  const robot = new RobotSim(m, prof, pins, F1, pose);
  const run = (sec, each) => { const end = m.nanos + sec * 1e9; while (m.nanos < end) { m.runUntil((Math.floor(m.nanos / 1e6) + 1) * 1e6); robot.step(0.001); if (each) each(); } };
  return { m, robot, lines, run };
}
/** Эталон без прошивки: та же программа, написанная на JS, управляет выводами заглушки (как analogWrite / analogRead). */
function reference(pose, sec, program, each) {
  const m = new StubMachine(), robot = new RobotSim(m, prof, pins, F1, pose, null);
  const motor = (a, b, v) => { v = Math.max(-255, Math.min(255, v)); if (v >= 0) { m.analogWrite(a, v); m.analogWrite(b, 0); } else { m.analogWrite(a, 0); m.analogWrite(b, -v); } };
  const io = { motors: (l, r) => { motor(pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, l); motor(pins.MOTOR_R_IN1, pins.MOTOR_R_IN2, r); }, read: (p) => m.analogRead(p) };
  for (let ms = 0; ms < sec * 1000; ms++) { program(ms, io); m.advance(1e6); robot.step(0.001); if (each) each(robot); }
  return robot;
}

// Драйвер DRV8870: вперёд — ШИМ на IN1 и 0 на IN2, назад — наоборот


(async () => {
  // 0. Модель мотора на известных точках паспорта (12 В без драйвера)
  const mot = new Motor(prof.drive.motor, { drop_v: { at_0A: 0, per_A: 0 } }, { battery_v: 12 });
  const st = mot.eval(1, 1, 0), nl = mot.eval(1, 1, prof.drive.motor.no_load_rpm_12v * 2 * Math.PI / 60);
  check(`мотор, 12 В: без нагрузки ${prof.drive.motor.no_load_rpm_12v} об/мин — момент 0`, Math.abs(nl.M) < 1e-9, `I = ${nl.I.toFixed(3)} А`);
  check('мотор, 12 В: при остановке наибольший момент и ток', st.M > 0 && st.I > nl.I, `${(st.M / 0.0980665).toFixed(2)} кгс·см, ${st.I.toFixed(3)} А`);

  // 1. Прямо, ШИМ 255, 2 с
  const fwA = await build(sketch('a1_pryamo'));
  let s = machine(fwA, { ...toScene(600, 1300), yaw: 0 });
  let vmax = 0;
  s.run(3.0, () => { vmax = Math.max(vmax, s.robot.v); });
  const [X1, Y1] = toField(s.robot.x, s.robot.z);
  const dist = X1 - 600;
  let vRef = 0;
  const ref1 = reference({ ...toScene(600, 1300), yaw: 0 }, 3.0, (ms, io) => { if (ms === 200) io.motors(255, 255); if (ms === 2200) io.motors(0, 0); }, (r) => { vRef = Math.max(vRef, r.v); });
  const distRef = toField(ref1.x, ref1.z)[0] - 600;
  const st1 = s.robot.state();
  const encLine = s.lines.find((l) => l.startsWith('ENC')) || '';
  const [eL, eR] = encLine.split(' ').slice(1).map(Number);
  const perRev = prof.drive.encoder.edges_per_wheel_rev / 2;   // программа считает оба фронта канала A
  const wheelTurnsL = st1.wheelAng.L / (2 * Math.PI);
  console.log(`     скорость ${vmax.toFixed(3)} м/с (эталон ${vRef.toFixed(3)}), путь ${dist.toFixed(1)} мм (эталон ${distRef.toFixed(1)}), отклонение ${(Y1 - 1300).toFixed(2)} мм, курс ${(s.robot.yaw * 180 / Math.PI).toFixed(3)}°`);
  check('езда прямо: робот не уводит в сторону (< 1 мм, < 0,1°)', Math.abs(Y1 - 1300) < 1 && Math.abs(s.robot.yaw) < 0.1 * Math.PI / 180);
  check('езда прямо: скорость и путь как у эталона без прошивки (± 3 %)', Math.abs(vmax - vRef) / vRef < 0.03 && Math.abs(dist - distRef) / distRef < 0.03,
    `${vmax.toFixed(3)} против ${vRef.toFixed(3)} м/с`);
  check('энкодеры: программа насчитала столько, сколько повернулись колёса (± 2)', Math.abs(eL - wheelTurnsL * perRev) <= 2 && Math.abs(eR - wheelTurnsL * perRev) <= 2,
    `программа ${eL} / ${eR}, модель ${(wheelTurnsL * perRev).toFixed(1)} (${wheelTurnsL.toFixed(3)} об.)`);
  check('энкодеры: путь по энкодеру = путь по полю (± 1 %)', Math.abs(eL / perRev * Math.PI * WHEEL - dist) / dist < 0.01, `${(eL / perRev * Math.PI * WHEEL).toFixed(1)} мм против ${dist.toFixed(1)} мм`);

  // 2. Разворот на месте: середина оси колёс стоит
  const fwT = await build(sketch('a2_razvorot'));
  s = machine(fwT, { ...toScene(1250, 1250), yaw: 0 });
  const axle = () => [s.robot.x + Math.cos(s.robot.yaw) * AXLE, s.robot.z - Math.sin(s.robot.yaw) * AXLE];
  const a0 = axle(); let maxDrift = 0;
  s.run(2.0, () => { const a = axle(); maxDrift = Math.max(maxDrift, Math.hypot(a[0] - a0[0], a[1] - a0[1]) * 1000); });
  const turned = s.robot.yaw * 180 / Math.PI;
  const turnedRef = reference({ ...toScene(1250, 1250), yaw: 0 }, 2.0, (ms, io) => { if (ms === 200) io.motors(-180, 180); if (ms === 1700) io.motors(0, 0); }).yaw * 180 / Math.PI;
  check('разворот на месте: поворот влево (против часовой сверху), как у эталона (± 3 %)', turned > 30 && Math.abs(turned - turnedRef) / turnedRef < 0.03, `${turned.toFixed(1)}° (эталон ${turnedRef.toFixed(1)}°)`);
  check('разворот на месте: середина оси колёс неподвижна (< 0,5 мм)', maxDrift < 0.5, `${maxDrift.toFixed(3)} мм`);

  // 3. Назад — счёт энкодеров отрицательный
  const fwB = await build(sketch('a3_nazad'));
  s = machine(fwB, { ...toScene(1250, 1250), yaw: 0 });
  s.run(1.5);
  const eb = (s.lines.find((l) => l.startsWith('ENC')) || 'ENC 0 0').split(' ').slice(1).map(Number);
  check('назад: энкодеры считают вниз, робот едет назад', eb[0] < 0 && eb[1] < 0 && s.robot.x < toScene(1250, 0).x, `${eb.join(' / ')}`);

  // 4. Езда по линии 30 мм с перекрёстками (поле ЗЭ 2026, день 1, горизонталь Y = 615–644 мм)
  const fwLine = await build(sketch('a4_liniya'));
  const start = { ...toScene(520, 629.5 + 12), yaw: 4 * Math.PI / 180 };   // смещение 12 мм и курс 4°
  s = machine(fwLine, start);
  let maxDev = 0, devLate = 0, t = 0;
  s.run(6.0, () => {
    t += 0.001;
    const [, Y] = toField(s.robot.x, s.robot.z);
    const dev = Math.abs(Y - 629.5);
    maxDev = Math.max(maxDev, dev);
    if (t > 1.5) devLate = Math.max(devLate, dev);
  });
  const [Xe] = toField(s.robot.x, s.robot.z);
  const refLine = reference(start, 6.0, (ms, io) => {
    if (ms < 200 || ms % 2) return;
    const u = Math.trunc(0.18 * (io.read(pins.LINE_L) - io.read(pins.LINE_R))); io.motors(150 - u, 150 + u);
  });
  const XeRef = toField(refLine.x, refLine.z)[0];
  check('по линии: робот не теряет линию (отклонение центра < 30 мм)', maxDev < 30, `макс. ${maxDev.toFixed(1)} мм`);
  check('по линии: после 1,5 с держится на линии (< 8 мм), проходит перекрёстки', devLate < 8 && Xe > 1450, `${devLate.toFixed(1)} мм, доехал до X = ${Xe.toFixed(0)} мм (эталон ${XeRef.toFixed(0)})`);
  check('по линии: путь как у эталона без прошивки (± 5 %)', Math.abs(Xe - XeRef) / (XeRef - 520) < 0.05);

  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e.needFixtures ? e.message : e); process.exit(1); });
