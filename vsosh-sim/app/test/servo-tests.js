'use strict';
// Сервоприводы без прошивки: импульсы на выводе задаёт заглушка контроллера.
// Проверяются ход вала, упор проволоки и хвата в пол и в груз, толкание груза хватом, два сервопривода.
// Запуск: node app/test/servo-tests.js
const fs = require('fs');
const path = require('path');
const { RobotSim } = require('../core/robot-sim.js');
const { World } = require('../core/world.js');
const { parsePins } = require('../core/pins.js');
const { servoUnits } = require('../core/servos.js');
const { StubMachine, whiteField } = require('./stub-machine.js');

const ROOT = path.resolve(__dirname, '..', '..');
const R = require('../core/robot-edit.js');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };
const usFor = (deg) => 500 + deg / 180 * 2000;            // attach(pin, 500, 2500)
const FIELD = whiteField();
const presets = rd('objects/cargo-presets.json').cargo;

function setup(prof, opts = {}) {
  const pins = parsePins(path.resolve(ROOT, 'robots', (prof.controller && prof.controller.pinout) || '../firmware/pico/robot_pins_buba.h'));
  const m = new StubMachine();
  const world = new World(prof, [3000, 2000]);
  world.setWires(opts.wires || null);
  (opts.cargo || []).forEach((c, i) => world.addCargo('c' + i, c.preset, c.pos, c.yaw || 0));
  const robot = new RobotSim(m, prof, pins, FIELD, opts.pose || { x: 0, z: 0, yaw: 0 }, world);
  const run = (sec) => { for (let i = 0; i < sec * 1000; i++) { m.advance(1e6); robot.step(0.001); } };
  return { m, robot, world, pins, run };
}

(async () => {
  await World.init();

  console.log('1. Эталонная схема: две прямые проволоки по 300 мм (как в части Б тестов робота)');
  {
    const prof = require('./buba-default.js').loadDefaultBuba();
    delete prof.servo.assembly;                       // голый вал, без хвата: на нём только проволоки
    prof.mounts.items.servo.position_mm = [60, 0, 70]; prof.mounts.items.servo.rotation_deg = [0, 0, 90];
    const wires = rd('robots/wires/two-straight-300.json');
    // упор в пол: write(60) останавливает вал на угле касания
    let s = setup(prof, { wires });
    s.m.servo(s.pins.SERVO_PIN, usFor(90)); s.run(0.5); s.m.servo(s.pins.SERVO_PIN, usFor(60)); s.run(1.0);
    const exp = 90 - Math.asin((70 - 8 - 1) / 315) * 180 / Math.PI;
    check('проволока упирается в пол, вал стоит на угле касания', s.robot.servo.stalled === 'floor' && Math.abs(s.robot.servo.angle - exp) < 0.5,
      `угол ${s.robot.servo.angle.toFixed(2)}° (расчёт ${exp.toFixed(2)}°)`);
    // упор в груз сверху
    const box = presets.find((c) => c.id === 'cargo-day1');
    s = setup(prof, { wires, cargo: [{ preset: box, pos: { x: 0.30, z: 0 } }] });
    s.m.servo(s.pins.SERVO_PIN, usFor(90)); s.run(0.5); s.m.servo(s.pins.SERVO_PIN, usFor(60)); s.run(1.0);
    const c = s.world.cargoState()[0];
    check('проволока давит на груз сверху — вал стоит, груз на месте', s.robot.servo.stalled === 'press' && Math.abs(c.p[0] - 0.3) < 0.005,
      `упор «${s.robot.servo.stalled}», угол ${s.robot.servo.angle.toFixed(1)}°, груз x ${(c.p[0] * 1000).toFixed(1)} мм`);
  }

  // навеска ставится из каталога: где крепление стоит в сохранённом профиле, решает пользователь в редакторе
  const saved = require('./buba-default.js').loadDefaultBuba();   // раскладка по умолчанию: правки пользователя не влияют
  const buba = R.applyAttachment(saved, rd('robots/' + saved.attachments).items.find((i) => i.id === 'grip-g'));
  console.log('\n2. «БУБА» с Г-образным хватом');
  {
    const s = setup(buba);
    const pin = s.pins.SERVO_PIN;
    check('сервопривод на GP20 (SERVO_1 по схеме 5.2.1G)', pin === 20);
    s.m.servo(pin, usFor(90)); s.run(0.3);
    const t0 = s.m.nanos; let t30 = null;
    s.m.servo(pin, usFor(30));
    for (let i = 0; i < 1000 && t30 === null; i++) { s.m.advance(1e6); s.robot.step(0.001); if (Math.abs(s.robot.servo.angle - 30) < 0.01) t30 = s.m.nanos; }
    const sp = buba.servo.speed_s_per_60deg, v = buba.servo.supply_v;
    const expS = (sp['4.8V'] + (sp['6V'] - sp['4.8V']) * (v - 4.8) / 1.2) * 60 / 60;
    check('поворот на 60° за паспортное время', t30 !== null && Math.abs((t30 - t0) / 1e9 - expS) < 0.03,
      `${t30 === null ? '—' : ((t30 - t0) / 1e9).toFixed(3)} с, по паспорту ${expS.toFixed(3)} с`);
    s.m.servo(pin, usFor(0)); s.run(0.5);
    check('хват свободно проходит весь ход: нет упора в пол', s.robot.servo.angle < 0.01 && !s.robot.servo.stalled);
    const tip = s.world._unitPoints(s.robot.x, s.robot.z, s.robot.yaw, 0, s.robot.servo.angle, buba.mounts.items.servo, 90)[0].pts[1];
    // конец рычага b = (bx, by) в СК качалки; при 0° поворот на −90° вокруг вертикального вала: (bx, by) → (by, −bx)
    const sm = buba.mounts.items.servo, b = buba.servo.assembly.grip.capsules[0].b;
    check('при 0° рычаг смотрит вправо (−Y робота)', Math.abs(tip.x * 1000 - (sm.position_mm[0] + b[1])) < 0.5 && Math.abs(-tip.z * 1000 - (sm.position_mm[1] - b[0])) < 0.5,
      `конец рычага (${(tip.x * 1000).toFixed(1)}; ${(-tip.z * 1000).toFixed(1)}) мм`);
  }
  {
    // кегля справа от рычага: поворот 90° → 0° сбивает её вбок
    const keg = presets.find((c) => c.id === 'keglya');
    const sm = buba.mounts.items.servo;
    const at = { x: (sm.position_mm[0] + 70) / 1000, z: -(sm.position_mm[1] - 45) / 1000 };
    const s = setup(buba, { cargo: [{ preset: keg, pos: at }] });
    s.m.servo(s.pins.SERVO_PIN, usFor(90)); s.run(0.3);
    const c0 = s.world.cargoState()[0];
    s.m.servo(s.pins.SERVO_PIN, usFor(0)); s.run(1.0);
    const c1 = s.world.cargoState()[0];
    const moved = Math.hypot(c1.p[0] - c0.p[0], c1.p[2] - c0.p[2]) * 1000;
    check('рычаг хвата сбивает кеглю', moved > 30, `кегля сдвинута на ${moved.toFixed(0)} мм`);
    check('хват толкает кеглю вбок, а не давит её в пол', !s.robot.servo.stalled);
  }

  console.log('\n3. Два сервопривода');
  {
    const prof = JSON.parse(JSON.stringify(buba));
    prof.servo2 = { pin: 'SERVO_2', assembly: JSON.parse(JSON.stringify(buba.servo.assembly)) };
    prof.mounts.items.servo2 = { position_mm: [-60, 0, 65.5], rotation_deg: [180, 0, 0] };
    const units = servoUnits(prof);
    check('в профиле два сервопривода', units.length === 2 && units[1].spec.model === buba.servo.model);
    const s = setup(prof);
    check('второй сервопривод на GP21 (SERVO_2)', s.pins.SERVO_2 === 21 && s.robot.servos[1].meter.pin === 21);
    s.m.servo(20, usFor(150)); s.m.servo(21, usFor(30)); s.run(1.2);
    const [a1, a2] = s.robot.servoAngles();
    check('углы задаются независимо', Math.abs(a1 - 150) < 0.01 && Math.abs(a2 - 30) < 0.01, `${a1.toFixed(1)}° и ${a2.toFixed(1)}°`);
    const pts = s.world.wireScenePoints(s.robot.x, s.robot.z, s.robot.yaw, s.robot.servoAngles());
    check('судья видит оба хвата целиком (выпуклые оболочки)', pts.filter((w) => w.hull).length === 2);
    const far = Math.max(...pts.filter((w) => w.fixed).flatMap((w) => w.pts.map((q) => Math.hypot(q.x - s.robot.x, q.z - s.robot.z))));
    check('в проекцию робота входят держатели датчиков на боках', far > 0.135, `до ${(far * 1000).toFixed(1)} мм от центра`);
    const st = s.robot.state();
    check('телеметрия передаёт оба угла', st.servos.length === 2 && Math.abs(st.servos[1].angle - 30) < 0.01 && Math.abs(st.servo - 150) < 0.01);
    s.m.servo(21, null); s.run(0.3);
    check('без импульсов второй держит угол', Math.abs(s.robot.servoAngles()[1] - 30) < 0.01);
  }

  console.log('\n4. Два двойных Г-образных хвата из каталога: захват и перенос бруска');
  {
    const cat = rd('robots/attachments/buba.json');
    const prof = R.applyAttachment(JSON.parse(JSON.stringify(buba)), cat.items.find((i) => i.id === 'grip-2g'));
    // Крюки тянут груз выше центра тяжести: шершавый или резко сдёрнутый брусок опрокидывается (как настоящий).
    // Поэтому здесь брусок скользкий, а разгон плавный — моторы от 5 В. Нижние крюки — на высоте 66…72 мм:
    // груз ниже них хват не возьмёт.
    prof.drive.supply.battery_v = 5;
    const cube = { id: 'bar50', size_mm: [50, 50, 80], mass_g: 80, friction: 0.05, shape: 'box' };
    // брусок перед роботом посередине между валами хватов (хваты стоят у балок, валы — не симметрично
    // относительно оси робота); передняя грань на 5 мм ближе внутренней стороны крюков
    const hook = prof.servo.assembly.grip.capsules.find((c) => c.id === 'hook1');
    const barX = (prof.mounts.items.servo.position_mm[0] + hook.a[0] - hook.diameter_mm / 2 - 5 - cube.size_mm[0] / 2) / 1000;
    const barY = (prof.mounts.items.servo.position_mm[1] + prof.mounts.items.servo2.position_mm[1]) / 2 / 1000;
    const s = setup(prof, { cargo: [{ preset: cube, pos: { x: barX, z: -barY } }] });
    const [a1, a2] = s.robot.servoAngles();
    check('на старте хваты раскрыты: углы старта из каталога', a1 === 135 && a2 === 45, `${a1}° и ${a2}°`);
    // закрыть: левый 135 → 96, правый 45 → 84 — крюки встают перед бруском с зазором 2 мм между собой
    // (в нейтрали крюки заходят друг на друга)
    s.m.servo(20, usFor(96)); s.m.servo(21, usFor(84)); s.run(1.0);
    const c0 = s.world.cargoState()[0], x0 = s.robot.x;
    check('хваты сомкнулись вокруг бруска, не сдвинув его', Math.hypot(c0.p[0] - barX, c0.p[2] + barY) < 0.002,
      `брусок в (${(c0.p[0] * 1000).toFixed(1)}; ${(-c0.p[2] * 1000).toFixed(1)}) мм`);
    // назад: оба мотора — IN2 в «1»; крюки тянут кубик за собой
    s.m.drive(s.pins.MOTOR_L_IN2, 1); s.m.drive(s.pins.MOTOR_R_IN2, 1); s.run(1.0);
    s.m.drive(s.pins.MOTOR_L_IN2, 0); s.m.drive(s.pins.MOTOR_R_IN2, 0); s.run(0.5);
    const c1 = s.world.cargoState()[0], dr = (s.robot.x - x0) * 1000, dc = (c1.p[0] - c0.p[0]) * 1000;
    const up = Math.abs(1 - 2 * (c1.q[0] ** 2 + c1.q[2] ** 2));    // косинус наклона бруска
    check('робот едет назад и тянет брусок крюками', dr < -100 && Math.abs(dc - dr) < 20 && up > 0.95,
      `робот ${dr.toFixed(0)} мм, брусок ${dc.toFixed(0)} мм, наклон ${(Math.acos(Math.min(1, up)) * 180 / Math.PI).toFixed(0)}°`);
  }

  console.log('\n5. П-образная рамка: опускается вперёд и встаёт на пол');
  {
    const cat = rd('robots/attachments/buba.json');
    const prof = R.applyAttachment(JSON.parse(JSON.stringify(buba)), cat.items.find((i) => i.id === 'frame-p'));
    const s = setup(prof);
    check('на старте рамка поднята (0°)', s.robot.servo.angle === 0);
    const top = () => Math.max(...s.world.wireScenePoints(s.robot.x, s.robot.z, s.robot.yaw, s.robot.servoAngles()).flatMap((w) => w.pts.map((p) => p.y)));
    check('поднятая рамка — выше 160 мм', top() > 0.160, `${(top() * 1000).toFixed(0)} мм`);
    s.m.servo(20, usFor(90)); s.run(1.0);
    const front = Math.max(...s.world.wireScenePoints(s.robot.x, s.robot.z, s.robot.yaw, s.robot.servoAngles()).flatMap((w) => w.pts.map((p) => p.x)));
    check('при 90° рамка горизонтально вперёд', Math.abs(s.robot.servo.angle - 90) < 0.01 && front > 0.150, `перед рамки ${(front * 1000).toFixed(0)} мм`);
    s.m.servo(20, usFor(160)); s.run(1.0);
    const low = Math.min(...s.world._unitPoints(s.robot.x, s.robot.z, s.robot.yaw, 0, s.robot.servo.angle, prof.mounts.items.servo, 90).flatMap((w) => w.pts.map((p) => p.y - w.r)));
    check('рамка встаёт на пол: вал останавливается до 160°', s.robot.servo.stalled === 'floor' && s.robot.servo.angle > 110 && s.robot.servo.angle < 125 && low > -0.001,
      `угол ${s.robot.servo.angle.toFixed(1)}°, нижняя точка ${(low * 1000).toFixed(1)} мм`);
  }

  console.log('\n6. Дальномер на перекладине Г смотрит вниз и меряет расстояние до пола');
  {
    const cat = rd('robots/attachments/buba.json');
    const prof = JSON.parse(JSON.stringify(buba));
    R.seatMount(prof, 'servo', cat, 'front', 0);
    R.setPost(prof, cat, 180); R.setArm(prof, cat, 100);
    R.seatMount(prof, 'ultrasonic', cat, 'arm-a', 0);
    const h = prof.mounts.items.ultrasonic.position_mm[2];
    const s = setup(prof);
    s.run(0.05);                                   // сцена готова к запросам лучей после первого шага физики
    const d = s.robot.ultrasonicDistance();
    check('HC-SR04 вниз: расстояние до пола равно высоте датчика', d !== null && Math.abs(d * 1000 - h) < 1, `${d === null ? 'нет эха' : (d * 1000).toFixed(1)} мм при высоте ${h} мм`);
    R.seatMount(prof, 'ultrasonic', cat, 'side-left', 0);
    const s2 = setup(prof);
    s2.run(0.05);
    check('HC-SR04 вбок над пустым полем — эха нет (пол под скользящим углом не отражает)', s2.robot.ultrasonicDistance() === null);
  }

  console.log('\n7. Держатель датчика на боку задевает груз');
  {
    const cat = rd('robots/attachments/buba.json');
    const prof = JSON.parse(JSON.stringify(buba));
    R.seatMount(prof, 'servo', cat, 'front', 0);
    R.seatMount(prof, 'ultrasonic', cat, 'side-left', 20);                 // HC-SR04 выступает влево до y 138,8
    const cube = { id: 'c40', size_mm: [40, 40, 60], mass_g: 60, friction: 0.3, shape: 'box' };
    // кубик левее шасси (ближняя грань — y 108 при боке шасси 105), но на пути держателя
    const push = (p) => {
      const s = setup(p, { cargo: [{ preset: cube, pos: { x: 0.20, z: -0.128 } }] });
      s.run(0.2);
      const c0 = s.world.cargoState()[0];
      s.m.drive(s.pins.MOTOR_L_IN1, 1); s.m.drive(s.pins.MOTOR_R_IN1, 1); s.run(1.5);
      s.m.drive(s.pins.MOTOR_L_IN1, 0); s.m.drive(s.pins.MOTOR_R_IN1, 0); s.run(0.3);
      return (s.world.cargoState()[0].p[0] - c0.p[0]) * 1000;
    };
    const moved = push(prof);
    R.seatMount(prof, 'ultrasonic', cat, 'side-right', 20);
    const free = push(prof);
    check('робот едет вперёд — держатель HC-SR04 толкает кубик, а без него шасси проходит мимо', moved > 30 && Math.abs(free) < 2,
      `с держателем кубик сдвинулся на ${moved.toFixed(0)} мм, без него — на ${free.toFixed(0)} мм`);
  }

  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
