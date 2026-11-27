'use strict';
// Движение робота «БУБА» без прошивки: вместо контроллера — заглушка с заданными уровнями
// на входах драйвера. Проверяется сам путь «входы DRV8870 → мотор → шасси → энкодеры».
// Запуск: node app/test/drive-tests.js
const fs = require('fs');
const path = require('path');
const { RobotSim } = require('../core/robot-sim.js');
const { parsePins } = require('../core/pins.js');

const ROOT = path.resolve(__dirname, '..', '..');
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };

const prof = require('./buba-default.js').loadDefaultBuba();   // раскладка по умолчанию: правки пользователя не влияют
const pins = parsePins(path.resolve(ROOT, 'robots', prof.controller.pinout));

const { StubMachine: Stub } = require('./stub-machine.js');

const field = { width_mm: 6000, height_mm: 6000, pxPerMm: 1, gray: new Uint8Array(1).fill(255) };
field.gray = { length: 0 };            // датчики линии здесь не проверяются
function run(cmd, seconds) {
  const m = new Stub();
  const sim = new RobotSim(m, prof, pins, { ...field, gray: new Uint8Array(6000 * 6000).fill(255) }, { x: 0, z: 0, yaw: 0 }, null);
  for (const [name, v] of Object.entries(cmd)) m.drive(pins[name], v);
  const dt = 0.001;
  for (let i = 0; i < seconds * 1000; i++) { m.advance(1e6); sim.step(dt); }
  return { sim, m };
}

const wheel = prof.geometry.wheels.diameter_mm / 1000;
const vNoLoad = prof.drive.motor.no_load_rpm_12v / 60 * Math.PI * wheel * (prof.drive.supply.battery_v / 12);

console.log('1. Прямо вперёд: IN1 обоих драйверов в «1»');
{
  const { sim, m } = run({ MOTOR_L_IN1: 1, MOTOR_R_IN1: 1 }, 3);
  check('робот едет вперёд', sim.v > 0.15 && sim.x > 0.4, `скорость ${sim.v.toFixed(3)} м/с, путь ${(sim.x * 1000).toFixed(0)} мм за 3 с`);
  check('скорость не выше холостого хода мотора', sim.v < vNoLoad * 1.02, `предел ${vNoLoad.toFixed(3)} м/с`);
  check('скорость близка к холостому ходу', sim.v > vNoLoad * 0.8);
  check('едет прямо: курс и боковой снос нулевые', Math.abs(sim.yaw) < 1e-6 && Math.abs(sim.z) < 1e-6);
  const edges = (m.edges[pins.ENC_L_A] || 0) + (m.edges[pins.ENC_L_B] || 0);
  const expect = sim.x / (Math.PI * wheel) * prof.drive.encoder.edges_per_wheel_rev;
  check('энкодер насчитал путь', Math.abs(edges - expect) / expect < 0.02, `фронтов ${edges}, по пути ${expect.toFixed(0)}`);
}

console.log('\n2. Назад: IN2 в «1»');
{
  const { sim } = run({ MOTOR_L_IN2: 1, MOTOR_R_IN2: 1 }, 2);
  check('робот едет назад', sim.v < -0.15 && sim.x < -0.2, `скорость ${sim.v.toFixed(3)} м/с`);
}

console.log('\n3. Разворот на месте: левый назад, правый вперёд');
{
  const { sim } = run({ MOTOR_L_IN2: 1, MOTOR_R_IN1: 1 }, 2);
  check('робот вращается влево', sim.w > 1, `угловая скорость ${sim.w.toFixed(2)} рад/с`);
  check('центр почти на месте', Math.hypot(sim.x, sim.z) < 0.02, `смещение ${(Math.hypot(sim.x, sim.z) * 1000).toFixed(1)} мм`);
}

console.log('\n4. Выбег и торможение');
{
  const stopDistance = (brake) => {
    const m = new Stub();
    const sim = new RobotSim(m, prof, pins, { ...field, gray: new Uint8Array(6000 * 6000).fill(255) }, { x: 0, z: 0, yaw: 0 }, null);
    m.drive(pins.MOTOR_L_IN1, 1); m.drive(pins.MOTOR_R_IN1, 1);
    for (let i = 0; i < 2000; i++) { m.advance(1e6); sim.step(0.001); }
    const x0 = sim.x;
    if (brake) { m.drive(pins.MOTOR_L_IN2, 1); m.drive(pins.MOTOR_R_IN2, 1); }      // оба входа 1
    else { m.drive(pins.MOTOR_L_IN1, 0); m.drive(pins.MOTOR_R_IN1, 0); }            // оба входа 0
    for (let i = 0; i < 3000; i++) { m.advance(1e6); sim.step(0.001); }
    return { d: sim.x - x0, v: sim.v };
  };
  const coast = stopDistance(false), brake = stopDistance(true);
  check('на выбеге робот останавливается', Math.abs(coast.v) < 1e-3, `путь ${(coast.d * 1000).toFixed(0)} мм`);
  check('при торможении останавливается', Math.abs(brake.v) < 1e-3, `путь ${(brake.d * 1000).toFixed(0)} мм`);
  check('тормозной путь короче выбега', brake.d < coast.d * 0.8, `${(brake.d * 1000).toFixed(0)} против ${(coast.d * 1000).toFixed(0)} мм`);
}

console.log('\n5. Езда по линии двумя датчиками (П-регулятор), ШИМ как у analogWrite');
{
  const { PNG } = require('pngjs');
  const fj = JSON.parse(fs.readFileSync(path.join(ROOT, 'fields', 'zakl-2026-day1', 'field.json'), 'utf8'));
  const png = PNG.sync.read(fs.readFileSync(path.join(ROOT, 'fields', 'zakl-2026-day1', fj.texture)));
  const gray = new Uint8Array(png.width * png.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = Math.round(0.299 * png.data[j] + 0.587 * png.data[j + 1] + 0.114 * png.data[j + 2]);
  const F1 = { width_mm: fj.size_mm[0], height_mm: fj.size_mm[1], gray, wPx: png.width, hPx: png.height, pxPerMm: png.width / fj.size_mm[0] };
  // горизонталь поля дня 1 (Y = 615–644 мм), старт со смещением 12 мм и курсом 4°
  const m = new Stub();
  const sim = new RobotSim(m, prof, pins, F1, { x: (520 - 1250) / 1000, z: (641.5 - 750) / 1000, yaw: 4 * Math.PI / 180 }, null);
  const motor = (a, b, v) => { v = Math.max(-255, Math.min(255, v)); if (v >= 0) { m.analogWrite(a, v); m.analogWrite(b, 0); } else { m.analogWrite(a, 0); m.analogWrite(b, -v); } };
  let maxDev = 0, late = 0;
  for (let ms = 0; ms < 6000; ms++) {
    if (ms >= 200 && ms % 2 === 0) {
      const u = Math.trunc(0.18 * (m.analogRead(pins.LINE_L) - m.analogRead(pins.LINE_R)));
      motor(pins.MOTOR_L_IN1, pins.MOTOR_L_IN2, 150 - u); motor(pins.MOTOR_R_IN1, pins.MOTOR_R_IN2, 150 + u);
    }
    m.advance(1e6); sim.step(0.001);
    const dev = Math.abs(sim.z * 1000 + 750 - 629.5);
    maxDev = Math.max(maxDev, dev); if (ms > 1500) late = Math.max(late, dev);
  }
  const X = sim.x * 1000 + 1250;
  check('робот не теряет линию (отклонение центра < 30 мм)', maxDev < 30, `макс. ${maxDev.toFixed(1)} мм`);
  check('после 1,5 с держится на линии (< 8 мм) и проходит перекрёстки', late < 8 && X > 1450, `${late.toFixed(1)} мм, доехал до X = ${X.toFixed(0)} мм`);
}

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
