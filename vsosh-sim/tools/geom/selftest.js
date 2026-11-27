'use strict';
// Самотест геометрии: известные ответы + проверка всех файлов проекта.
// Запуск: node tools/geom/selftest.js   (из корня vsosh-sim)
const path = require('path');
const fs = require('fs');
const W = require('../../app/core/geom/wire.js');
const C = require('../../app/core/geom/cargo.js');
const M = require('../../app/core/geom/mounts.js');

const ROOT = path.resolve(__dirname, '..', '..');
const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
let fails = 0;
const near = (a, b, eps = 1e-6) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps);
function check(name, cond, info = '') {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) fails++;
}
const lim = { count_max: 2, length_min_mm: 10, length_max_mm: 600, diameter_min_mm: 1.5, diameter_max_mm: 2.5, segment_min_mm: 1 };

// 1. Кинематика проволоки — известные ответы
let w = W.buildWire({ segments: [{ length_mm: 300 }] });
check('прямая 300 мм → конец (300,0,0)', near(w.tip, [300, 0, 0]));
w = W.buildWire({ segments: [{ length_mm: 100 }, { length_mm: 50, bend_deg: 90 }] });
check('100 + изгиб 90° влево + 50 → (100,50,0)', near(w.tip, [100, 50, 0]));
w = W.buildWire({ segments: [{ length_mm: 100 }, { length_mm: 50, twist_deg: 90, bend_deg: 90 }] });
check('скручивание +90° + изгиб +90° → изгиб вверх (100,0,50)', near(w.tip, [100, 0, 50]), JSON.stringify(w.tip.map((v) => +v.toFixed(3))));
w = W.buildWire({ root: { position_mm: [10, 0, 0], yaw_deg: 90 }, segments: [{ length_mm: 20 }] });
check('корень (10,0,0), yaw 90° → конец (10,20,0)', near(w.tip, [10, 20, 0]));
w = W.buildWire({ root: { pitch_deg: 30 }, segments: [{ length_mm: 100 }] });
check('pitch 30° → конец поднят на 50 мм', near(w.tip, [100 * Math.cos(Math.PI / 6), 0, 50]));
w = W.buildWire({ segments: [{ length_mm: 100 }, { length_mm: 50, twist_deg: 90, bend_deg: -90 }] });
check('скручивание +90° + изгиб −90° → изгиб вниз (100,0,−50)', near(w.tip, [100, 0, -50]));
w = W.wireAtServoAngle({ root: { position_mm: [15, 0, 0] }, segments: [{ length_mm: 100 }] }, 180);
check('сервопривод 180° (нейтраль 90°) → проволока повёрнута на 90° влево, конец (0,115,0)', near(w.tip, [0, 115, 0]));

// 2. Ограничения
check('длина 10 мм допустима', W.validateWire({ diameter_mm: 2, segments: [{ length_mm: 10 }] }, lim).ok);
check('длина 9 мм отклоняется', !W.validateWire({ diameter_mm: 2, segments: [{ length_mm: 9 }] }, lim).ok);
check('длина 600 мм допустима', W.validateWire({ diameter_mm: 2, segments: [{ length_mm: 300 }, { length_mm: 300, bend_deg: 45 }] }, lim).ok);
check('длина 601 мм отклоняется', !W.validateWire({ diameter_mm: 2, segments: [{ length_mm: 601 }] }, lim).ok);
check('диаметр 3 мм отклоняется', !W.validateWire({ diameter_mm: 3, segments: [{ length_mm: 100 }] }, lim).ok);
const sq = { diameter_mm: 2, segments: [{ length_mm: 50 }, { length_mm: 50, bend_deg: 90 }, { length_mm: 50, bend_deg: 90 }, { length_mm: 50, bend_deg: 90 }] };
check('замкнутый квадрат — найдено самопересечение', !W.validateWire(sq, lim).ok, W.validateWire(sq, lim).errors.join('; '));
const zig = { diameter_mm: 2, segments: [{ length_mm: 50 }, { length_mm: 50, bend_deg: 90 }, { length_mm: 50, bend_deg: -90 }] };
check('зигзаг без пересечений проходит', W.validateWire(zig, lim).ok);

// 3. Груз: известные ответы
const city = { center: [0, 0], r_inner: 100 };
const pad = { center: [0, 0], length_mm: 100, width_mm: 60, angle_deg: 0 };
check('груз 100×60 закрывает прямоугольник 100×60', C.fitsCityPad({ shape: 'box', size_mm: [100, 60, 50] }, city, pad).covers);
check('груз 99×60 не закрывает', !C.fitsCityPad({ shape: 'box', size_mm: [99, 60, 50] }, city, pad).covers);
check('груз 60×100 закрывает после поворота на 90°', C.fitsCityPad({ shape: 'box', size_mm: [60, 100, 50] }, city, pad).ok);
check('груз 170×100 (полудиагональ 98,6) внутри круга r 100', C.fitsCityPad({ shape: 'box', size_mm: [170, 100, 50] }, city, pad).ok);
check('груз 180×100 (полудиагональ 102,96) выходит за круг', !C.fitsCityPad({ shape: 'box', size_mm: [180, 100, 50] }, city, pad).inside);

// 3а. Крепления в СК робота — известные ответы
const m0 = { position_mm: [10, 20, 30], rotation_deg: [0, 0, 0] };
check('крепление без поворота: точка (1,0,0) → (11,20,30)', near(M.toRobot(m0, [1, 0, 0]), [11, 20, 30]));
check('yaw 90°: датчик смотрит влево (0,1,0)', near(M.lookDir({ position_mm: [0, 0, 0], rotation_deg: [90, 0, 0] }), [0, 1, 0]));
check('pitch −90°: датчик линии смотрит вниз (0,0,−1)', near(M.lookDir({ position_mm: [0, 0, 0], rotation_deg: [0, -90, 0] }), [0, 0, -1]));
let wp = M.wireInRobot({ position_mm: [60, 0, 70], rotation_deg: [0, 0, 0] }, { root: { position_mm: [15, 8, 0] }, segments: [{ length_mm: 300 }] }, 90);
check('сервопривод (60,0,70), вал вертикален, 90°: конец проволоки (375,8,70)', near(wp[wp.length - 1], [375, 8, 70]));
wp = M.wireInRobot({ position_mm: [60, 0, 70], rotation_deg: [0, 0, 90] }, { root: { position_mm: [15, 0, 0] }, segments: [{ length_mm: 100 }] }, 180);
check('сервопривод с горизонтальным валом (roll 90°), 180°: проволока поднята вверх, конец (60,0,185)', near(wp[wp.length - 1], [60, 0, 185]), JSON.stringify(wp[wp.length - 1].map((v) => +v.toFixed(3))));
const e0 = M.envelope({ length_mm: 200, width_mm: 215, height_mm: 85 }, null, null, 90);
check('габарит корпуса без проволоки 200×215×85', near(e0.size, [200, 215, 85]));

// 4. Профиль робота «БУБА»
{
  const rp = 'robots/factory/robot-buba-2627.json';   // заводской профиль; рабочий правит пользователь
  const r = rd(rp);
  const g = r.geometry, wh = g.wheels;
  check(`${rp}: колесо Ø62,8, колея 173,8 = 2 × 86,9, шасси 210,5 × 210`,
    wh.diameter_mm === 62.8 && wh.track_mm === 173.8 && Math.abs(2 * wh.center_y_mm - wh.track_mm) < 1e-9 && g.length_mm === 210.5 && g.width_mm === 210);
  check(`${rp}: корпус в пределах стартового ${r.start_size_max_mm.join('×')}`,
    g.length_mm <= r.start_size_max_mm[0] && g.width_mm <= r.start_size_max_mm[1] && g.height_mm <= r.start_size_max_mm[2]);
  check(`${rp}: проволока 10–600 мм`, r.wire.limits.length_min_mm === 10 && r.wire.limits.length_max_mm === 600);
  if (r.wire.config) {
    const set = rd(path.join('robots', r.wire.config));
    const v = W.validateWireSet(set, r.wire.limits);
    check(`${rp}: набор проволоки ${set.id} корректен`, v.ok, v.errors.concat(...v.wires.map((x) => x.errors)).join('; '));
  } else console.log(`     справка: ${rp}: набор проволоки не задан (пресет для шасси «БУБА» — в плане)`);
  const vm = M.validateMounts(r.mounts.items, g);
  check(`${rp}: крепления заданы корректно (${Object.keys(r.mounts.items).length} шт.)`, vm.ok, vm.errors.join('; '));
  check(`${rp}: у сервопривода только внутренняя обратная связь по положению`, !r.servo.feedback || r.servo.feedback.readable_by_program === false);
  check(`${rp}: распиновка — robot_pins_buba.h, драйвер DRV8870 (два входа на мотор)`,
    /robot_pins_buba\.h$/.test(r.controller.pinout) && r.drive.driver.inputs === 'in_in');
}
{
  const own = fs.readdirSync(path.join(ROOT, 'robots')).filter((f) => f.endsWith('.json') && !f.startsWith('proverka-'));
  check('в проекте один профиль робота — «БУБА» (рабочий, если есть, и заводской)', own.every((f) => f === 'robot-buba-2627.json')
    && fs.readdirSync(path.join(ROOT, 'robots', 'factory')).join() === 'robot-buba-2627.json', own.length ? '' : 'рабочего профиля нет — приложение восстановит его из robots/factory');
}
for (const f of fs.readdirSync(path.join(ROOT, 'robots', 'wires'))) {
  const set = rd(path.join('robots', 'wires', f));
  const v = W.validateWireSet(set, lim);
  check(`шаблон ${f}`, v.ok, v.wires.map((x) => `${x.id}: ${x.length_mm} мм${x.errors.length ? ' ' + x.errors.join('; ') : ''}`).join(', '));
}
const cargo = rd('objects/cargo-presets.json');
const day2 = rd('fields/zakl-2026-day2/field.json');
for (const c of cargo.cargo) {
  check(`груз ${c.id}: параметры`, C.validateCargo(c, cargo.limits).ok, C.validateCargo(c, cargo.limits).errors.join('; '));
  if (day2.cargo_presets.includes(c.id)) {
    const r = C.checkFieldCargo(day2, c);
    check(`груз ${c.id} ${c.size_mm[0]}×${c.size_mm[1]}: «в городе» для всех 9 городов`, r.ok && r.cities.length === 9,
      r.cities.map((x) => `${x.city} R${x.max_r_mm}`).join(' '));
  }
}
const mf = C.minBoxFootprint(day2);
check('минимальное основание груза дня 2 = 161×101 мм', mf[0] === 161 && mf[1] === 101);
// граница сверху: с шагом 1 мм при пропорции основания как у прямоугольника
let maxOk = null;
for (let k = 0; k <= 60; k++) {
  const c = { id: 'probe', shape: 'box', size_mm: [161 + k, 101 + k, 50], mass_g: 100 };
  if (C.checkFieldCargo(day2, c).ok) maxOk = c.size_mm; else break;
}
console.log(`     справка: наибольшее основание (161+k)×(101+k), проходящее все 9 городов: ${maxOk.join('×')} мм`);

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
