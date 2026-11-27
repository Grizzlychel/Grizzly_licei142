'use strict';
// Редактор робота: перестановка компонентов, параметры и проверки профиля.
// Запуск: node app/test/robot-edit-tests.js
const fs = require('fs');
const path = require('path');
const R = require('../core/robot-edit.js');

const ROOT = path.resolve(__dirname, '..', '..');
let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };
/** Скользящие опоры — на места по умолчанию (как в инструкции), чтобы проверки не зависели от того, куда их поставил пользователь. */
function withDefaultSupports(prof, cat) {
  for (const [id, seat, along] of [['support_rear', 'rear', 0], ['support_front_left', 'beam-end-left', 91], ['support_front_right', 'beam-end-right', -91]]) {
    prof.mounts.items[id] = prof.mounts.items[id] || {};
    R.seatMount(prof, id, cat, seat, along);
  }
  return prof;
}
// проверки идут на раскладке по умолчанию (app/test/buba-default.js): правки пользователя в редакторе на них не влияют
const load = () => require('./buba-default.js').loadDefaultBuba();

console.log('1. Компоненты');
{
  const p = load();
  check('у каждого крепления профиля есть подпись', Object.keys(p.mounts.items).every((id) => R.COMPONENTS[id]),
    Object.keys(p.mounts.items).filter((id) => !R.COMPONENTS[id]).join(', '));
  check('условное положение помечено в профиле (датчик ориентации)', p.mounts.items.imu.placeholder === true);
  R.setMount(p, 'imu', [90, 20, 8], [0, 0, 0]);
  check('после перестановки положение новое', JSON.stringify(p.mounts.items.imu.position_mm) === '[90,20,8]');
  check('и перестаёт быть условным', p.mounts.items.imu.placeholder === undefined);
  const model = p.mounts.items.line_L.model;
  R.setMount(p, 'line_L', [90, 20, 8], [0, -90, 0]);
  check('остальные поля крепления сохранены (модель держателя)', !!model && p.mounts.items.line_L.model === model);
  let err = ''; try { R.setMount(p, 'нет', [0, 0, 0]); } catch (e) { err = e.message; }
  check('неизвестный компонент — ошибка', /нет компонента/.test(err));
  check('сетка 10 мм', R.snap(93, 10) === 90 && R.snap(96, 10) === 100 && R.snap(-14, 10) === -10);
  check('сетка макетной платы 2,54 мм', Math.abs(R.snap(5, 2.54) - 5.08) < 1e-9);
  check('без сетки значение не меняется', R.snap(93.4, 0) === 93.4);
}

console.log('\n2. Параметры');
{
  const p = load();
  check('все параметры есть в профиле', R.PARAMS.every((q) => typeof R.getPath(p, q.path) === 'number'),
    R.PARAMS.filter((q) => typeof R.getPath(p, q.path) !== 'number').map((q) => q.path).join(', '));
  check('текущие значения в допустимых границах', R.PARAMS.every((q) => { const v = R.getPath(p, q.path); return v >= q.min && v <= q.max; }));
  R.setParam(p, 'drive.motor.gear_ratio', 60);
  check('передаточное число принято', p.drive.motor.gear_ratio === 60);
  check('фронты энкодера на оборот колеса пересчитаны', p.drive.encoder.edges_per_wheel_rev === 4 * 11 * 60);
  R.setParam(p, 'mass_kg', 0.8);
  const Lm = p.geometry.length_mm / 1000, Wm = p.geometry.width_mm / 1000;
  check('момент инерции пересчитан по массе', Math.abs(p.drive.inertia_kgm2 - 0.8 * (Lm ** 2 + Wm ** 2) / 12) < 1e-5);
  let err = ''; try { R.setParam(p, 'drive.traction.mu', 5); } catch (e) { err = e.message; }
  check('значение вне диапазона не принимается', /допустимо/.test(err) && p.drive.traction.mu === 0.8);
  err = ''; try { R.setParam(p, 'controller.cpu_mhz', 1); } catch (e) { err = e.message; }
  check('чужой параметр править нельзя', /не редактируется/.test(err));
}

console.log('\n3. Проверки профиля');
{
  const p = load();
  const c = R.checkProfile(p, null);
  check('исходный профиль без ошибок', c.errors.length === 0, c.errors.join('; '));
  check('стартовый габарит посчитан с хватом и навеской', c.envelope && c.envelope.fits === 'all'
    && c.envelope.size_mm[0] <= p.start_size_max_mm[0] && c.envelope.size_mm[1] <= p.start_size_max_mm[1], c.envelope && c.envelope.size_mm.join(' × '));
  const ph = Object.values(p.mounts.items).filter((m) => m.placeholder).length;
  check('условные положения перечислены', ph > 0 && c.warnings.filter((x) => /условное/.test(x)).length === ph, `${ph} шт.`);
  check('в сообщениях названия, а не коды', c.warnings.every((x) => !/^line_|^ir_|^imu|^servo/.test(x)));

  const q = load(); R.setMount(q, 'ultrasonic', [100, 0, -5], [0, 0, 0]);
  check('компонент ниже пола — ошибка', R.checkProfile(q, null).errors.some((x) => /ниже пола/.test(x)));

  const r = load(); r.controls.button2.pin = r.controls.button.pin;
  check('один вывод на двух компонентах — ошибка', R.checkProfile(r, null).errors.some((x) => new RegExp(`GP${r.controls.button.pin} занят дважды`).test(x)));

  // угол вала на старте выбирает участник: предупреждение, если робот помещается не при всех углах,
  // ошибка — если не помещается ни при каком
  const sm = p.mounts.items.servo, ahead = (dx) => [sm.position_mm[0] + dx, sm.position_mm[1], sm.position_mm[2]];
  const s = load(); R.setMount(s, 'servo', ahead(60), sm.rotation_deg);
  const cs = R.checkProfile(s, null);
  check('сервопривод вынесен вперёд — при части углов робот не помещается: предупреждение', cs.envelope.fits === 'some'
    && cs.errors.length === 0 && cs.warnings.some((x) => /не помещается/.test(x)), cs.envelope.size_mm.join(' × '));
  const t = load(); R.setMount(t, 'servo', ahead(100), sm.rotation_deg);
  const ct = R.checkProfile(t, null);
  check('сервопривод вынесен ещё дальше — не помещается ни при каком угле: ошибка', ct.envelope.fits === 'none'
    && ct.errors.some((x) => /стартовый габарит/.test(x)), ct.envelope.best_size_mm.join(' × '));
}

console.log('\n4. Драйверы моторов');
{
  const D = require('../core/drivers.js');
  const f = D.inIn(0.6, 0), b = D.inIn(0, 0.4);
  check('DRV8870: ШИМ на IN1 — вперёд', f.duty === 0.6 && f.sgn === 1 && f.brake === 0);
  check('DRV8870: ШИМ на IN2 — назад', b.duty === 0.4 && b.sgn === -1);
  check('DRV8870: оба входа 0 — выбег', D.inIn(0, 0).duty === 0 && D.inIn(0, 0).brake === 0);
  check('DRV8870: оба входа 1 — торможение', D.inIn(1, 1).duty === 0 && D.inIn(1, 1).brake === 1);
}

console.log('\n5. Профиль робота «БУБА»');
{
  // сохранённый профиль — как его оставил пользователь: он должен проходить проверки редактора
  const saved = require('./buba-default.js').loadSavedBuba();
  if (!saved) console.log('     справка: рабочего профиля robots/robot-buba-2627.json нет — приложение восстановит его из robots/factory при запуске');
  const cs = saved ? R.checkProfile(saved, null) : { errors: [] };
  check('сохранённый профиль проходит проверки редактора', cs.errors.length === 0, cs.errors.join('; '));
  // остальное — на раскладке по умолчанию
  const p = require('./buba-default.js').loadDefaultBuba();
  const { parsePins } = require('../core/pins.js');
  const pins = parsePins(path.resolve(ROOT, 'robots', p.controller.pinout));
  const need = ['MOTOR_L_IN1', 'MOTOR_L_IN2', 'MOTOR_R_IN1', 'MOTOR_R_IN2', 'ENC_L_A', 'ENC_L_B', 'ENC_R_A', 'ENC_R_B',
    'LINE_L', 'LINE_R', 'IR_SHARP', 'US_TRIG', 'US_ECHO', 'I2C_SDA', 'I2C_SCL', 'BTN_1', 'BTN_2', 'RGB_PIN'];
  const miss = need.filter((n) => typeof pins[n] !== 'number');
  check('в распиновке есть все выводы, нужные симулятору', miss.length === 0, miss.join(', '));
  // сверка со схемой 5.2.1G
  const sch = { MOTOR_L_IN1: 10, MOTOR_L_IN2: 11, MOTOR_R_IN1: 14, MOTOR_R_IN2: 15, ENC_L_A: 3, ENC_L_B: 2, ENC_R_A: 7, ENC_R_B: 6,
    I2C_SDA: 4, I2C_SCL: 5, BTN_1: 12, BTN_2: 13, LINE_L: 26, LINE_R: 27, IR_SHARP: 28, RGB_PIN: 22, US_TRIG: 8, US_ECHO: 9 };
  const diff = Object.entries(sch).filter(([k, v]) => pins[k] !== v).map(([k]) => k);
  check('номера выводов совпадают со схемой 5.2.1G', diff.length === 0, diff.join(', '));
  const used = Object.entries(sch).map(([, v]) => v);
  check('один вывод — одно назначение', new Set(used).size === used.length);
  check('драйвер с двумя входами на мотор', p.drive.driver.inputs === 'in_in' && p.drive.driver.current_limit_a === 1.65);
  check('кнопка: нажата — «1»', p.controls.button.active_high === true && p.controls.button.pin === pins.BTN_1);
  check('колёса и колея по шасси', p.geometry.wheels.diameter_mm === 62.8 && Math.abs(p.geometry.wheels.track_mm - 2 * p.geometry.wheels.center_y_mm) < 0.01);
  // опоры — клипсы на направляющих: по центру задней стенки и на торцах балок (паз торца — y 81…101)
  const sup = Object.fromEntries(p.geometry.supports.map((q) => [q.id, q]));
  // опоры — детали на направляющих: где они стоят — выбор пользователя; geometry.supports должна совпадать с их местами
  {
    const cat0 = JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', p.attachments), 'utf8'));
    const ids = ['support_rear', 'support_front_left', 'support_front_right'];
    const q = JSON.parse(JSON.stringify(p)); require('../core/seats.js').syncSupports(q, cat0);
    check('три скользящие опоры стоят на направляющих, их середины и коробки — по местам', p.geometry.supports.length === 3
      && ids.every((id) => p.mounts.items[id] && R.seatSet(cat0, id, p).seats.some((t) => t.id === p.mounts.items[id].seat))
      && JSON.stringify(q.geometry.supports) === JSON.stringify(p.geometry.supports));
    const d = withDefaultSupports(JSON.parse(JSON.stringify(p)), cat0);
    const sup = Object.fromEntries(d.geometry.supports.map((t) => [t.id, t]));
    check('по умолчанию — сзади по центру и на торцах балок (инструкция)', sup.rear.position_mm[1] === 0
      && sup.rear.boxes_mm.every((b) => b.min[0] < -105.25 && b.max[0] > -105.25)
      && ['front_left', 'front_right'].every((k) => sup[k].boxes_mm.every((b) => b.min[0] < 105.25 && b.max[0] > 105.25
        && Math.min(Math.abs(b.min[1]), Math.abs(b.max[1])) >= 80.5 && Math.max(Math.abs(b.min[1]), Math.abs(b.max[1])) <= 101.5)));
  }
  check('параметры редактора на месте', R.PARAMS.every((q) => typeof R.getPath(p, q.path) === 'number'));
  check('профиль проходит проверки', R.checkProfile(p, null).errors.length === 0, R.checkProfile(p, null).errors.join('; '));
  check('модель робота лежит на диске', fs.existsSync(path.resolve(ROOT, 'robots', p.model_glb.file)));
  check('сервопривод: SERVO_PIN ссылается на SERVO_1 и разобран как число', pins.SERVO_PIN === 20 && pins.BTN_START === 12);
  const asm = p.servo.assembly;
  const M0 = require('../core/geom/mounts.js');
  check('модели сервопривода и хвата лежат на диске', Object.values(asm.model_glb).every((f) => fs.existsSync(path.resolve(ROOT, 'robots', f))));
  const ce = R.checkProfile(p, null), env = ce.envelope;
  const at90 = M0.envelope(p.geometry, p.mounts.items.servo, null, 90, 90, asm.grip).size;
  check('стартовый габарит с хватом: в нейтрали робот помещается в 300 × 300', env && env.fits !== 'none' && at90[0] <= 300 && at90[1] <= 300,
    `в нейтрали ${at90[0]} × ${at90[1]} мм, наибольший ${env ? env.size_mm.join(' × ') : '—'} мм`);
  check('об углах, при которых робот не помещается, сказано предупреждением', env.fits === 'all' || ce.warnings.some((x) => /на старте поставьте другой угол/.test(x)));
  const M = require('../core/geom/mounts.js');
  // место крепления выбирает пользователь в редакторе, поэтому направление рычага сверяется с осями крепления
  const sm = p.mounts.items.servo, [fx, fy] = M.lookDir(sm), [bx, by] = asm.grip.capsules[0].b;
  const tip = (deg) => M.gripInRobot(sm, asm.grip.capsules, deg, p.servo.neutral_deg)[0].pts[1];
  const off = (deg) => [tip(deg)[0] - sm.position_mm[0], tip(deg)[1] - sm.position_mm[1]];
  const want = (ax, ay) => [ax * fx - ay * fy, ax * fy + ay * fx];          // вектор СК качалки → СК робота
  const near = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]) < 0.5;
  check('хват в нейтрали смотрит от грани, при 180° — на четверть оборота влево от неё',
    near(off(90), want(bx, by)) && near(off(180), want(-by, bx)), `конец рычага в нейтрали: ${off(90).map((v) => v.toFixed(1)).join('; ')} мм от вала`);
  check('хват выше шасси и ниже рейлингов', asm.grip.capsules.every((c) => {
    const z = p.mounts.items.servo.position_mm[2] + c.a[2]; return z - c.diameter_mm / 2 > p.geometry.body_top_mm && z + c.diameter_mm / 2 < 85; }));
}

console.log('\n6. Каталог навески «БУБА»');
{
  const p = require('./buba-default.js').loadSavedBuba() || require('./buba-default.js').loadFactoryBuba();
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'robots', p.attachments), 'utf8'));
  const it = cat.items.find((i) => i.id === p.attachment);
  // профиль хранит копию варианта из каталога: после пересборки каталога её нужно поставить заново
  // (место крепления — выбор пользователя: оно должно быть одним из посадочных мест каталога или стоять свободно)
  const seat = p.mounts.items.servo.seat;
  check('навеска в профиле совпадает с каталогом', !!it && JSON.stringify(it.servo.assembly) === JSON.stringify(p.servo.assembly)
    && (!seat || cat.seats.some((q) => q.id === seat)), `${p.attachment}, место: ${seat || 'свободно'}`
    + (it && JSON.stringify(it.servo.assembly) !== JSON.stringify(p.servo.assembly) ? ' — каталог обновлён: в редакторе робота выберите навеску заново и сохраните' : ''));
  // остальные проверки каталога — на раскладке по умолчанию (опоры и датчики как в инструкции)
  require('./buba-default.js').defaultLayout(p, cat);
  for (const i of cat.items) {
    const q = R.applyAttachment(JSON.parse(JSON.stringify(p)), i);
    const c = R.checkProfile(q, null);
    const files = [q.servo, q.servo2].filter(Boolean).flatMap((s) => Object.values((s.assembly && s.assembly.model_glb) || {}));
    check(`вариант «${i.title}»: профиль без ошибок, модели на месте`, c.errors.length === 0
      && files.every((f) => fs.existsSync(path.resolve(ROOT, 'robots', f))), c.errors.join('; '));
  }
  // посадочные места горизонтального крепления: рычаг в нейтрали смотрит от грани, корпус не выходит за ход
  const M = require('../core/geom/mounts.js');
  const g = R.applyAttachment(JSON.parse(JSON.stringify(p)), cat.items.find((i) => i.id === 'grip-g'));
  const out = { front: [1, 0], 'beam-left': [0, -1], 'beam-right': [0, 1], 'side-left': [0, 1], 'side-right': [0, -1], rear: [-1, 0],
    'beam-end-left': [1, 0], 'beam-end-right': [1, 0] };
  const box = g.servo.assembly.collision_boxes_mm.find((b) => b.id === 'mount');
  // дальномеры на время проверки мест крепления сняты с робота (держатели не мешают креплению)
  const keep = { ir_sharp: g.mounts.items.ir_sharp, ultrasonic: g.mounts.items.ultrasonic };
  delete g.mounts.items.ir_sharp; delete g.mounts.items.ultrasonic;
  // передние скользящие опоры стоят на торцах балок — на время проверки торцов их отодвинуть на бока
  const supWas = ['support_front_left', 'support_front_right'].map((id) => [id, g.mounts.items[id].seat, g.mounts.items[id].position_mm[1]]);
  R.seatMount(g, 'support_front_left', cat, 'side-left', -40); R.seatMount(g, 'support_front_right', cat, 'side-right', -40);
  for (const st of cat.seats) {
    const k = st.slide === 'x' ? 0 : 1, res = [];
    for (const along of [-1000, 1000]) {
      const m = R.seatMount(g, 'servo', cat, st.id, along);
      const d = M.lookDir(m), [ex, ey] = M.rotMatrix(m.rotation_deg);
      // корпус крепления вдоль направляющей, в СК робота
      const ends = [-1, 1].map((sg) => m.position_mm[k] + (box.center[1] + sg * box.size[1] / 2) * ey[k]);
      res.push({ ok: Math.abs(d[0] - out[st.id][0]) < 1e-6 && Math.abs(d[1] - out[st.id][1]) < 1e-6 && Math.abs(ex[2]) < 1e-9
        && m.position_mm[k] === st.range_mm[along < 0 ? 0 : 1] && m.seat === st.id, lo: Math.min(...ends), hi: Math.max(...ends) });
    }
    const c = R.checkProfile(g, null);
    check(`место «${st.title}»: рычаг от грани, сдвиг ограничен ходом`, res.every((r) => r.ok) && c.errors.length === 0,
      `корпус крепления от ${res[0].lo.toFixed(1)} до ${res[1].hi.toFixed(1)} мм по ${st.slide.toUpperCase()}; ${c.errors.join('; ')}`);
  }
  for (const [id, seat, along] of supWas) R.seatMount(g, id, cat, seat, along);
  Object.assign(g.mounts.items, keep);
  // перенос мышью по периметру: тянем крепление от правого конца передней стенки за угол — оно переходит на балку,
  // а с бока назад — на заднюю стенку; у самого угла остаётся на своей направляющей
  const route = [['front', [65, -40, 63]], ['beam-right', [80, -60, 63]], ['side-right', [-60, -130, 63]], ['rear', [-130, -40, 63]],
    ['side-left', [0, 130, 63]], ['beam-left', [70, 60, 63]]];
  const walk = route.map(([want, pt]) => [want, R.nearestSeat(cat, 'servo', pt, null)]);
  check('крепление переходит с направляющей на направляющую по всему периметру', walk.every(([want, got]) => got.seat === want),
    walk.map(([w, g]) => `${w}→${g.seat}`).join(', '));
  const sticky = R.nearestSeat(cat, 'servo', [62, -70, 63], 'front');
  check('у угла крепление не прыгает на соседнюю направляющую', sticky.seat === 'front', sticky.seat);
  const lineWalk = R.nearestSeat(cat, 'line_L', [0, 120, 8], 'front');
  check('датчик линии тоже переносится на другую направляющую', lineWalk.seat === 'side-left', lineWalk.seat);
  // крепление сдвигается вдоль всего прямого участка паза: на боку — почти от угла до угла
  const side = cat.seats.find((q) => q.id === 'side-left');
  check('вдоль бока крепление сдвигается почти на всю длину паза', side.range_mm[1] - side.range_mm[0] > 160, `ход ${side.range_mm.join('…')} мм`);
  // торцы балок: паз 20 мм — сервопривод (крюки 12 мм) и датчик линии ходят по нему, скобы 49 мм встают посередине
  const ends = ['beam-end-left', 'beam-end-right'];
  const endOf = (set, id) => set.find((q) => q.id === id);
  check('на торцы балок ставятся сервопривод, держатели дальномеров и датчик линии',
    ends.every((id) => endOf(cat.seats, id) && ['ir_sharp', 'ultrasonic', 'line', 'support'].every((k) => endOf(cat.sensor_seats[k].seats, id))));
  check('скобы шире паза торца стоят посередине (y ±91), сервопривод и датчик линии сдвигаются',
    ['ir_sharp', 'ultrasonic'].every((k) => Math.abs(endOf(cat.sensor_seats[k].seats, 'beam-end-left').range_mm[0]) === 91)
    && endOf(cat.seats, 'beam-end-left').range_mm[1] > endOf(cat.seats, 'beam-end-left').range_mm[0]
    && endOf(cat.sensor_seats.line.seats, 'beam-end-right').range_mm[1] > endOf(cat.sensor_seats.line.seats, 'beam-end-right').range_mm[0]);
  {
    const q = JSON.parse(JSON.stringify(p));
    R.seatMount(q, 'support_front_left', cat, 'side-left', 60);            // освободить торец
    R.seatMount(q, 'ir_sharp', cat, 'beam-end-left');
    const sh = q.mounts.items.ir_sharp;
    check('Sharp на торце левой балки смотрит вперёд', sh.position_mm[0] === 123.75 && sh.position_mm[1] === 91 && sh.rotation_deg[0] === 0, JSON.stringify(sh.position_mm));
    const e1 = R.checkProfile(q, null).errors.join('; ');
    R.seatMount(q, 'support_front_left', cat, 'beam-end-left');
    const e2 = R.checkProfile(q, null).errors.join('; ');
    const both = (e) => /Sharp и левая передняя скользящая опора мешают/.test(e);
    check('Sharp и скользящая опора на одном торце — «мешают друг другу»', !both(e1) && both(e2), e2.slice(0, 160));
  }
  check('держатель HC-SR04 на всех местах помещается в ход', cat.sensor_seats.ultrasonic.seats.every((q) => q.range_mm[0] <= q.range_mm[1]));
  // скользящие опоры — детали на направляющих: их можно двигать, физика и габарит берут положение из geometry.supports
  {
    const q = JSON.parse(JSON.stringify(p)), S = require('../core/seats.js');
    const before = JSON.stringify(q.geometry.supports);
    S.syncSupports(q, cat);
    check('опоры по умолчанию: по местам в mounts получаются те же середины накладок и коробки', JSON.stringify(q.geometry.supports) === before);
    const sp = cat.sensor_seats.support;
    check('опора ставится на торцы балок, бока, заднюю и переднюю стенки и внутренние грани балок',
      ['beam-end-left', 'beam-end-right', 'side-left', 'side-right', 'rear', 'front', 'beam-left', 'beam-right'].every((id) => sp.seats.some((t) => t.id === id)));
    check('на опору (высотную) скользящая опора не ставится — ей нужен пол', !R.seatSet(cat, 'support_rear', R.setPost(JSON.parse(JSON.stringify(q)), cat, 180)).seats.some((t) => /^(post|arm)/.test(t.id)));
    R.seatMount(q, 'support_rear', cat, 'rear', 40);
    const rear = q.geometry.supports.find((t) => t.id === 'rear');
    check('задняя опора едет по стенке — накладка и коробки следом', rear.position_mm[0] === -103.75 && rear.position_mm[1] === 40
      && rear.boxes_mm.every((b) => b.min[1] < 40 && b.max[1] > 40), JSON.stringify(rear.position_mm));
    const to = R.nearestSeat(cat, 'support_rear', [-60, 110, 0], 'rear', q);
    R.seatMount(q, 'support_rear', cat, to.seat, to.along);
    const side = q.geometry.supports.find((t) => t.id === 'rear');
    check('опору можно перетащить за угол на бок', to.seat === 'side-left' && side.position_mm[1] === 99.2 + 4.5, `${to.seat} ${side.position_mm}`);
    R.seatMount(q, 'support_rear', cat, 'rear', 0);
    check('после возврата на место всё как было', JSON.stringify(q.geometry.supports) === before);
    // опора и датчик на одном месте — редактор не даёт так поставить
    R.seatMount(q, 'support_rear', cat, 'side-left', q.mounts.items.ultrasonic.position_mm[0]);
    const errs = R.checkProfile(q, null).errors.join('; ');
    check('опора поверх держателя дальномера — «мешают друг другу»', /мешают/.test(errs) && /опора/i.test(errs), errs.slice(0, 160));
  }
  // держатели датчиков на тех же направляющих: дальномеры смотрят от грани, датчик линии — в пол рядом с ней
  for (const [id, key] of [['ir_sharp', 'ir_sharp'], ['ultrasonic', 'ultrasonic'], ['line_L', 'line']]) {
    const bad = [];
    for (const st of cat.sensor_seats[key].seats) {
      const m = R.seatMount(g, id, cat, st.id, 1000), d = M.lookDir(m);
      const want = key === 'line' ? [0, 0, -1] : [...out[st.id], 0];
      if (Math.hypot(d[0] - want[0], d[1] - want[1], d[2] - want[2]) > 1e-6 || m.seat !== st.id || m.model !== cat.sensor_seats[key].model) bad.push(st.id);
      if (key === 'line' && (m.position_mm[2] < 2 || m.position_mm[2] > 15)) bad.push(st.id + ': высота');
    }
    check(`держатель «${id}» встаёт на все свои места (${cat.sensor_seats[key].seats.length})`, bad.length === 0, bad.join(', '));
  }
  R.seatMount(g, 'ir_sharp', cat, 'front', 0); R.seatMount(g, 'ultrasonic', cat, 'front', 30);
  check('два держателя на одном месте — ошибка', R.checkProfile(g, null).errors.some((e) => /Sharp.*Ультразвуковой.*мешают/.test(e)));
  // держатели входят в стартовый габарит: HC-SR04 на задней стенке выступает назад до x −138,9
  R.seatMount(g, 'servo', cat, 'front', 0);
  R.seatMount(g, 'ir_sharp', cat, 'side-left', 0); R.seatMount(g, 'ultrasonic', cat, 'side-right', 0);
  const before = R.checkProfile(g, null).envelope.best_size_mm[0];
  R.seatMount(g, 'ultrasonic', cat, 'rear', 0);
  const big = R.checkProfile(g, null);
  // сзади — HC-SR04 до x −138,85, спереди — крепление сервопривода (не короче 105 мм от центра)
  check('держатели датчиков входят в стартовый габарит', big.envelope.best_size_mm[0] > before && big.envelope.best_size_mm[0] >= 138.85 + 105,
    `лучшая длина ${before} → ${big.envelope.best_size_mm[0]} мм`);
  R.seatMount(g, 'ultrasonic', cat, 'rear', 0); R.seatMount(g, 'ir_sharp', cat, 'side-left', 0);
  check('в профиле датчики стоят в держателях', ['line_L', 'line_R', 'ir_sharp', 'ultrasonic'].every((id) =>
    p.mounts.items[id].model && fs.existsSync(path.resolve(ROOT, 'robots', p.mounts.items[id].model))));
  const two = R.applyAttachment(JSON.parse(JSON.stringify(p)), cat.items.find((i) => i.id === 'grip-2g'));
  R.seatMount(two, 'servo', cat, 'front', two.mounts.items.servo2.position_mm[1] + 20);
  check('два крепления в одном месте — ошибка', R.checkProfile(two, null).errors.some((e) => /Сервопривод.*мешают/.test(e)));
  // высотные опоры: стоят на верху балки, держатели переставляются по граням бруса, перекладина Г — на грани опоры
  {
    const q = JSON.parse(JSON.stringify(p));
    R.setPost(q, cat, 180);
    const post = q.mounts.items.post, ps = R.seatSet(cat, 'post', q).seats.find((x) => x.id === 'beam-left');
    check('опора 180 мм встала на верх левой балки', post.seat === 'beam-left' && post.position_mm[2] === 44.15
      && post.position_mm[0] >= ps.range_mm[0] && post.position_mm[0] <= ps.range_mm[1] && M.lookDir(post)[2] === 1,
      JSON.stringify(post.position_mm));
    const seatsUs = R.seatSet(cat, 'ultrasonic', q).seats.map((x) => x.id);
    check('у дальномера появились места на гранях опоры', seatsUs.includes('post-a') && seatsUs.includes('post-b'), seatsUs.join(', '));
    R.seatMount(q, 'ultrasonic', cat, 'post-a', 1000);
    const us = q.mounts.items.ultrasonic;
    const top = 44.15 + cat.posts.lengths['180'].bar_mm[1];
    check('дальномер на опоре — смотрит вперёд, сдвигается по высоте до верха бруса',
      M.lookDir(us)[0] > 0.99 && Math.abs(us.position_mm[2] - (top - 24.5)) < 0.01, `${JSON.stringify(us.position_mm)}, верх бруса ${top}`);
    // на опору встаёт всё, что держится за паз: сервопривод и датчик линии — как на направляющую шасси
    const sv = R.seatSet(cat, 'servo', q).seats.map((x) => x.id), ln = R.seatSet(cat, 'line_L', q).seats.map((x) => x.id);
    check('сервопривод и датчик линии тоже встают на грани опоры', sv.includes('post-a') && sv.includes('post-b') && ln.includes('post-a'), `${sv.join(', ')} / ${ln.join(', ')}`);
    const q2 = JSON.parse(JSON.stringify(q));
    R.seatMount(q2, 'servo', cat, 'post-b', 150);
    const sm = q2.mounts.items.servo, [sx, , sz] = M.rotMatrix(sm.rotation_deg);
    // на опоре, как на шасси: рычаг в нейтрали смотрит от грани, вал — поперёк направляющей; крюки — в пазах бруса
    check('сервопривод на опоре: рычаг от грани (назад), вал поперёк бруса', sx[0] < -0.99 && Math.abs(sz[2]) < 1e-9 && sm.seat === 'post-b',
      `${JSON.stringify(sm.position_mm)} рычаг ${sx.map((v) => v.toFixed(2))} вал ${sz.map((v) => v.toFixed(2))}`);
    R.setArm(q, cat, 100);
    const arm = q.mounts.items.post_arm;
    check('перекладина Г встала на внутреннюю грань опоры у верха и смотрит к середине робота',
      arm.seat === 'post-side' && M.lookDir(arm)[1] < -0.99 && arm.position_mm[1] > 77 && arm.position_mm[1] < 80
      && arm.position_mm[2] > 200, JSON.stringify(arm.position_mm));
    R.seatMount(q, 'ultrasonic', cat, 'arm-a', -1000);
    const down = q.mounts.items.ultrasonic;
    check('дальномер на перекладине смотрит вниз', M.lookDir(down)[2] < -0.99, JSON.stringify(down.position_mm));
    const before = down.position_mm.slice();
    R.seatMount(q, 'post', cat, 'beam-left', post.position_mm[0] - 10);
    check('опора сдвинулась — перекладина и дальномер едут вместе с ней',
      Math.abs(q.mounts.items.ultrasonic.position_mm[0] - (before[0] - 10)) < 0.01 && q.mounts.items.ultrasonic.seat === 'arm-a'
      && Math.abs(q.mounts.items.ultrasonic.position_mm[1] - before[1]) < 0.01, JSON.stringify(q.mounts.items.ultrasonic.position_mm));
    // сервопривод на левой балке занимает тот же верхний паз, что переходник опоры, — это настоящая помеха
    check('сервопривод на балке и опора над ним — помеха', R.checkProfile(q, null).errors.some((e) => /Сервопривод и Опора/.test(e)));
    R.seatMount(q, 'servo', cat, 'rear', 40);
    const errs = R.checkProfile(q, null).errors;
    check('держатель на опоре и опора с перекладиной друг другу не мешают', !errs.some((e) => /Опора|Перекладина|дальномер/.test(e)), errs.join('; '));
    R.seatMount(q, 'post', cat, 'beam-right');
    check('опора переставлена на правую балку вместе со всем, что на ней', q.mounts.items.post.position_mm[1] < 0
      && q.mounts.items.post_arm.position_mm[1] < 0 && M.lookDir(q.mounts.items.post_arm)[1] > 0.99 && M.lookDir(q.mounts.items.ultrasonic)[2] < -0.99);
    R.setPost(q, cat, null);
    check('опора убрана — перекладина снята, дальномер вернулся на бок шасси', !q.mounts.items.post && !q.mounts.items.post_arm
      && q.mounts.items.ultrasonic.seat === 'side-left');
    // при смене хвата крепление остаётся на своём месте
    const k = JSON.parse(JSON.stringify(p));
    R.seatMount(k, 'servo', cat, 'rear', 10);
    R.applyAttachment(k, cat.items.find((i) => i.id === 'grip-g-left'), cat);
    check('при смене хвата сервопривод остаётся на своём месте', k.mounts.items.servo.seat === 'rear' && k.mounts.items.servo.position_mm[1] === 10);
  }
  R.setMount(g, 'servo', [50, 0, 70], [0, 0, 0]);
  check('поставлено по координатам — посадочное место снято', g.mounts.items.servo.seat === undefined);
  const gl = cat.items.find((i) => i.id === 'grip-g-left').servo.assembly.grip, gr = cat.items.find((i) => i.id === 'grip-g').servo.assembly.grip;
  const hookY = (grip) => grip.capsules.find((c) => c.id === 'hook').b[1];
  check('Г-образный хват: крюк вправо и крюк влево зеркальны', hookY(gr) < -40 && Math.abs(hookY(gl) + hookY(gr)) < 0.01,
    `конец крюка: ${hookY(gr)} и ${hookY(gl)} мм`);
}

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
