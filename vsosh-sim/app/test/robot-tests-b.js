'use strict';
// Тесты части Б для «БУБЫ»: Sharp, HC-SR04, сервопривод, датчик линии TCRT5000, толкание груза — с прошивкой.
// Запуск: node test/robot-tests-b.js   (ARDUINO_EXTRA — доп. аргументы arduino-cli через «;»)
const fs = require('fs');
const path = require('path');
const { buildCached, sketch } = require('./fwcache.js');
const { PicoMachine } = require('../core/pico-machine.js');
const { RobotSim } = require('../core/robot-sim.js');
const { World } = require('../core/world.js');
const { parsePins } = require('../core/pins.js');

const ROOT = path.resolve(__dirname, '..', '..');
const prof = require('./buba-default.js').loadDefaultBuba();   // раскладка по умолчанию: правки пользователя не влияют
const cargoPresets = JSON.parse(fs.readFileSync(path.join(ROOT, 'objects/cargo-presets.json'), 'utf8')).cargo;
const pinsFile = path.resolve(ROOT, 'robots', prof.controller.pinout);      // firmware/pico/robot_pins_buba.h
const pins = parsePins(pinsFile);
const extraArgs = (process.env.ARDUINO_EXTRA || '').split(';').filter(Boolean);
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };
const WHITE = { width_mm: 2500, height_mm: 1500, gray: new Uint8Array(2500 * 1500).fill(255), wPx: 2500, hPx: 1500, pxPerMm: 1 };

async function build(code) {
  const text = fs.readFileSync(pinsFile, 'utf8');
  const r = await buildCached({ code, board: 'pico', configFile: null, extraArgs,
    extraFiles: { [path.basename(pinsFile)]: text, 'robot_pins.h': text } });
  if (!r.ok) { console.log(r.log.slice(-1500)); throw new Error('компиляция'); }
  return r;
}
function setup(fw, pose, cargo = [], field = WHITE, opts = {}) {
  const m = new PicoMachine({ cpuHz: fw.cpuHz }); m.load(fw.firmware);
  const lines = []; m.on('serial', (p, t) => lines.push(t.trim()));
  const P = opts.prof || prof;
  const world = new World(P, [2500, 1500]);
  world.setWires(opts.wires || null);
  cargo.forEach((c, i) => world.addCargo('c' + i, c.preset, c.pos, c.yaw || 0));
  const robot = new RobotSim(m, P, pins, field, pose, world);
  const run = (sec, each) => { const end = m.nanos + sec * 1e9; while (m.nanos < end) { m.runUntil((Math.floor(m.nanos / 1e6) + 1) * 1e6); robot.step(0.001); if (each) each(); } };
  return { m, robot, lines, run, world };
}
const box = cargoPresets.find((c) => c.id === 'cargo-day1');          // 166 × 106 × 60 мм, 100 г
const square = { ...box, size_mm: [106, 106, 60] };                      // квадратное основание: грань к датчику при любом повороте
const lastNum = (lines, tag) => { const l = lines.filter((x) => x.startsWith(tag)).pop(); return l ? Number(l.split(' ')[1]) : NaN; };

(async () => {
  await World.init();
  // Луч датчика в СК сцены (робот в начале координат, курс 0): груз ставится на его оси на расстоянии L от датчика.
  // По умолчанию Sharp — на правом боку и смотрит вправо, HC-SR04 — на левом боку и смотрит влево.
  const probe = new RobotSim(new (require('./stub-machine.js').StubMachine)(), prof, pins, WHITE, { x: 0, z: 0, yaw: 0 }, null);
  const raySharp = probe._mountRay(prof.mounts.items.ir_sharp), rayUs = probe._mountRay(prof.mounts.items.ultrasonic);
  const half = square.size_mm[0] / 2000;
  const onRay = (ray, L, side = 0) => ({ x: ray.p.x + ray.d.x * (L + half) - ray.d.z * side, z: ray.p.z + ray.d.z * (L + half) + ray.d.x * side });

  // 1. Sharp: ADC 10 бит (по умолчанию Arduino-Pico), 3,3 В
  const fwS = await build(sketch('b1_sharp'));
  const k = 1.9 / (1 / 10 - 1 / 80), b = 0.4 - k / 80;
  for (const Lcm of [30, 60, 15]) {
    const s = setup(fwS, { x: 0, z: 0, yaw: 0 }, [{ preset: square, pos: onRay(raySharp, Lcm / 100) }]);
    s.run(0.6);
    const exp = (k / Lcm + b) / 3.3 * 1023, got = lastNum(s.lines, 'IR');
    check(`Sharp: ${Lcm} см → ${(k / Lcm + b).toFixed(3)} В по даташиту`, Math.abs(got - exp) <= 3, `analogRead = ${got}, ожидалось ${exp.toFixed(1)}`);
  }
  { // ближе пика (неоднозначность): 3 см даёт меньше, чем 5 см
    const v3 = setup(fwS, { x: 0, z: 0, yaw: 0 }, [{ preset: square, pos: onRay(raySharp, 0.03) }]); v3.run(0.6);
    const v5 = setup(fwS, { x: 0, z: 0, yaw: 0 }, [{ preset: square, pos: onRay(raySharp, 0.05) }]); v5.run(0.6);
    const a3 = lastNum(v3.lines, 'IR'), a5 = lastNum(v5.lines, 'IR');
    check('Sharp: ближе 5 см сигнал снова падает (неоднозначность, как на роботе)', a3 < a5 && Math.abs(a5 - 3.1 / 3.3 * 1023) <= 3, `3 см: ${a3}, 5 см: ${a5}`);
  }

  // 2. HC-SR04: pulseIn по эху
  const fwU = await build(sketch('b2_hcsr04'));
  {
    const s = setup(fwU, { x: 0, z: 0, yaw: 0 }, [{ preset: square, pos: onRay(rayUs, 0.20) }]); s.run(0.5);
    const got = lastNum(s.lines, 'US'), exp = 2 * 0.20 / 343 * 1e6;
    check('HC-SR04: 20 см → эхо 1166 мкс (343 м/с)', Math.abs(got - exp) <= 5, `pulseIn = ${got} мкс, ${(got / 58).toFixed(1)} см по формуле мкс/58`);
    const s2 = setup(fwU, { x: 0, z: 0, yaw: 0 }); s2.run(0.5);
    const g2 = lastNum(s2.lines, 'US');
    check('HC-SR04: нет препятствия → эхо 38 мс', Math.abs(g2 - 38000) <= 50, `pulseIn = ${g2} мкс`);
    // конус 15°: узкий груз, смещённый вбок на 20 мм на дистанции 40 см, всё равно виден
    const narrow = { ...box, size_mm: [40, 40, 60] };
    const pos = { x: rayUs.p.x + rayUs.d.x * 0.42 - rayUs.d.z * 0.02, z: rayUs.p.z + rayUs.d.z * 0.42 + rayUs.d.x * 0.02 };
    const s3 = setup(fwU, { x: 0, z: 0, yaw: 0 }, [{ preset: narrow, pos }]); s3.run(0.5);
    const g3 = lastNum(s3.lines, 'US');
    check('HC-SR04: конус 15° — узкий груз сбоку от оси виден', g3 > 2000 && g3 < 2600, `pulseIn = ${g3} мкс`);
  }

  // 3. Сервопривод: угол по длительности импульса, скорость по паспорту
  const fwV = await build(sketch('b3_servo'));
  {
    const s = setup(fwV, { x: 0, z: 0, yaw: 0 });              // хват из профиля проходит весь ход без упора
    const at = (t) => { s.run(t - s.m.nanos / 1e9); return s.robot.servo.angle; };
    const a1 = at(0.95), a2 = at(1.95), a3 = at(2.95), a4 = at(3.95);
    check('сервопривод, attach(пин): write(0) → 45°, write(180) → 135° (по умолчанию 1000–2000 мкс)', Math.abs(a1 - 45) < 1 && Math.abs(a2 - 135) < 1, `${a1.toFixed(1)}° и ${a2.toFixed(1)}°`);
    check('сервопривод, attach(пин, 500, 2500): write(0) → 0°, write(180) → 180°', Math.abs(a3) < 1 && Math.abs(a4 - 180) < 1, `${a3.toFixed(1)}° и ${a4.toFixed(1)}°`);
    // скорость по паспорту при питании из профиля: 180 → 90
    const sp = prof.servo.speed_s_per_60deg, v = prof.servo.supply_v;
    const tExp = 1.5 * (sp['4.8V'] + (sp['6V'] - sp['4.8V']) * Math.max(0, Math.min(1, (v - 4.8) / 1.2)));
    let t90 = null, t0 = null;   // от момента, когда сервопривод получил новый импульс (цель сменилась), до 90°
    s.run(0.8, () => { if (t0 === null && s.robot.servo.target < 179) t0 = s.m.nanos; if (t0 !== null && t90 === null && Math.abs(s.robot.servo.angle - 90) < 0.05) t90 = (s.m.nanos - t0) / 1e9; });
    check(`сервопривод ${prof.servo.model}: поворот на 90° при ${v} В занимает ≈ ${tExp.toFixed(2)} с по паспорту`, t90 !== null && Math.abs(t90 - tExp) < 0.03, `${t90 && t90.toFixed(3)} с`);
  }

  // 4. Датчик линии TCRT5000: белое и чёрное при высоте крепления
  const fwL = await build(sketch('b4_datchik_linii'));
  {
    const BLACK = { ...WHITE, gray: new Uint8Array(2500 * 1500).fill(0) };
    const sw = setup(fwL, { x: 0, z: 0, yaw: 0 }); sw.run(0.4);
    const sb = setup(fwL, { x: 0, z: 0, yaw: 0 }, [], BLACK); sb.run(0.4);
    const w = lastNum(sw.lines, 'L'), bk = lastNum(sb.lines, 'L');
    const h = prof.mounts.items.line_L.position_mm[2];
    check(`датчик линии на высоте ${h} мм: белое — насыщение ≈ 0,3 В, чёрное ≈ 3,1 В`, Math.abs(w - 0.3 / 3.3 * 1023) <= 3 && bk > 0.9 * 1023 && bk < 1000, `белое ${w}, чёрное ${bk} (из 1023)`);
  }

  // 5. Толкание груза: груз 100 г в 150 мм перед шасси, ШИМ 150 на IN1 обоих драйверов 1,5 с
  const fwP = await build(sketch('b5_tolkanie'));
  {
    const front = prof.geometry.length_mm / 2000, bh = box.size_mm[0] / 2000;
    const x0 = front + 0.15 + bh;
    const s = setup(fwP, { x: 0, z: 0, yaw: 0 }, [{ preset: box, pos: { x: x0, z: 0 } }]);
    s.run(2.2);
    const c = s.world.cargoState()[0];
    check('груз: робот толкает его вперёд, груз не проходит сквозь робота', c.p[0] - x0 > 0.08 && c.p[0] - bh > s.robot.x + front - 0.005,
      `груз сдвинут на ${((c.p[0] - x0) * 1000).toFixed(0)} мм, зазор до переда шасси ${((c.p[0] - bh - s.robot.x - front) * 1000).toFixed(1)} мм, высота центра ${(c.p[1] * 1000).toFixed(1)} мм`);
  }

  // 6–7: упор проволоки — на эталонной схеме: голый вал (без хвата) на (60, 0, 70) мм поперёк робота,
  // две прямые проволоки по 300 мм вперёд (в нейтрали горизонтальны) — угол касания пола считается вручную.
  const profRef = JSON.parse(JSON.stringify(prof));
  delete profRef.servo.assembly;
  profRef.mounts.items.servo.position_mm = [60, 0, 70]; profRef.mounts.items.servo.rotation_deg = [0, 0, 90];
  const wiresRef = JSON.parse(fs.readFileSync(path.join(ROOT, 'robots/wires/two-straight-300.json'), 'utf8'));
  // 6. Упор проволоки в пол: write(60) останавливает вал на угле касания (≈ 78,8°)
  const fwF = await build(sketch('b6_upor'));
  {
    const s = setup(fwF, { x: 0, z: 0, yaw: 0 }, [], WHITE, { prof: profRef, wires: wiresRef }); s.run(1.5);
    const exp = 90 - Math.asin((70 - 8 - 1) / 315) * 180 / Math.PI;
    const minY = Math.min(...s.world.wireScenePoints(s.robot.x, s.robot.z, s.robot.yaw, s.robot.servo.angle, profRef.mounts.items.servo, 90)
      .filter((w) => !w.fixed).flatMap((w) => w.pts.map((p) => p.y)));   // только проволока: скользящие опоры «БУБЫ» и так стоят на полу
    check('сервопривод: проволока упирается в пол и вал останавливается (момент ограничен)', s.robot.servo.stalled === 'floor' && Math.abs(s.robot.servo.angle - exp) < 0.6 && minY >= 0.001 - 1e-6,
      `угол ${s.robot.servo.angle.toFixed(2)}° (расчёт ${exp.toFixed(2)}°), нижняя точка проволоки ${(minY * 1000).toFixed(2)} мм`);
  }
  // 7. Проволока давит на груз сверху — вал стоит, груз не выбрасывает
  {
    const s = setup(fwF, { x: 0, z: 0, yaw: 0 }, [{ preset: box, pos: { x: 0.30, z: 0 } }], WHITE, { prof: profRef, wires: wiresRef }); s.run(1.5);
    const c = s.world.cargoState()[0];
    check('сервопривод: проволока давит на груз сверху — вал стоит, груз на месте', s.robot.servo.stalled === 'press' && Math.abs(c.p[0] - 0.30) < 0.01 && Math.abs(c.p[1] - 0.030) < 0.002,
      `упор «${s.robot.servo.stalled}», угол ${s.robot.servo.angle.toFixed(1)}°, груз x ${(c.p[0] * 1000).toFixed(1)} мм, высота центра ${(c.p[1] * 1000).toFixed(1)} мм`);
  }

  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e.needFixtures ? e.message : e); process.exit(1); });
