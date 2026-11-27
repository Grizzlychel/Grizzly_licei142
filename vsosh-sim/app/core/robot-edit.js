'use strict';
/**
 * Редактор робота: что в профиле можно менять и как это проверять.
 * Здесь только данные и расчёты — окно редактора и тесты берут их отсюда.
 *
 * Профиль робота — robots/<имя>.json. Редактор правит две его части:
 *   mounts.items — где стоит и куда смотрит каждый компонент (СК робота: X вперёд, Y влево, Z вверх);
 *   параметры из списка PARAMS — масса, привод, сцепление, питание.
 */

const M = require('./geom/mounts.js');
const { servoUnits, startAngles, attachedBoxes, attachedPoints } = require('./servos.js');
const S = require('./seats.js');
const { seatSet, nearestSeat, seatMount, setPost, setArm } = S;

/** Компоненты робота: подпись и что означает направление «взгляда». */
const COMPONENTS = {
  servo: { title: 'Сервопривод', look: 'рычаг или проволока в нейтрали' },
  servo2: { title: 'Сервопривод 2', look: 'рычаг в нейтрали' },
  line_L: { title: 'Датчик линии, левый', look: 'куда светит' },
  line_R: { title: 'Датчик линии, правый', look: 'куда светит' },
  ir_sharp: { title: 'Дальномер Sharp', look: 'куда измеряет' },
  ultrasonic: { title: 'Ультразвуковой дальномер', look: 'куда измеряет' },
  imu: { title: 'Датчик ориентации BNO055', look: 'ось X датчика' },
  display: { title: 'Дисплей', look: 'куда обращён экран' },
  led_1: { title: 'Светодиод 1', look: 'куда светит' },
  led_2: { title: 'Светодиод 2', look: 'куда светит' },
  post: { title: 'Опора', look: 'вдоль бруса вверх' },
  post_arm: { title: 'Перекладина Г', look: 'вдоль перекладины' },
  support_rear: { title: 'Скользящая опора, задняя', look: 'наружу от грани' },
  support_front_left: { title: 'Скользящая опора, левая передняя', look: 'наружу от грани' },
  support_front_right: { title: 'Скользящая опора, правая передняя', look: 'наружу от грани' },
};
const titleOf = (id) => (COMPONENTS[id] ? COMPONENTS[id].title : id);

/**
 * Числовые параметры робота. estimate: true — значение взято не из документации,
 * его стоит уточнить замером на настоящем роботе.
 */
const PARAMS = [
  { path: 'mass_kg', title: 'Масса робота', unit: 'кг', min: 0.1, max: 10, step: 0.01 },
  { path: 'drive.supply.battery_v', title: 'Напряжение батареи', unit: 'В', min: 5, max: 13, step: 0.1 },
  { path: 'drive.motor.no_load_rpm_12v', title: 'Обороты колеса без нагрузки при 12 В', unit: 'об/мин', min: 10, max: 1000, step: 1 },
  { path: 'drive.motor.gear_ratio', title: 'Передаточное число редуктора', unit: '', min: 1, max: 500, step: 0.1, estimate: true },
  { path: 'drive.motor.stall_torque_kgfcm_12v', title: 'Момент мотора при остановке', unit: 'кгс·см', min: 0.1, max: 50, step: 0.1, estimate: true },
  { path: 'drive.traction.mu', title: 'Трение шин о баннер', unit: '', min: 0.1, max: 1.5, step: 0.01, estimate: true },
  { path: 'drive.traction.rolling_resistance', title: 'Сопротивление качению', unit: '', min: 0, max: 0.3, step: 0.005, estimate: true },
  { path: 'servo.supply_v', title: 'Питание сервопривода', unit: 'В', min: 4.8, max: 6, step: 0.1, estimate: true },
  { path: 'sensors.line_sensors.response.white_reflectance', title: 'Отражение белого', unit: '', min: 0.3, max: 1, step: 0.01, estimate: true },
  { path: 'sensors.line_sensors.response.black_reflectance', title: 'Отражение чёрного', unit: '', min: 0, max: 0.3, step: 0.01, estimate: true },
];

const getPath = (o, path) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
function setPath(o, path, value) {
  const keys = path.split('.'); const last = keys.pop();
  const host = keys.reduce((v, k) => v[k], o);
  host[last] = value;
}

/** Привязка к сетке: 10 мм на палубе, 2,54 мм на макетной плате. */
const snap = (v, step) => (step > 0 ? Math.round(v / step) * step : v);
const r1 = (v) => Math.round(v * 10) / 10;

/** Переставить компонент. Положение перестаёт быть условным. */
function setMount(profile, id, position_mm, rotation_deg) {
  const m = profile.mounts.items[id];
  if (!m) throw new Error('нет компонента: ' + id);
  if (position_mm) m.position_mm = position_mm.map(r1);
  if (rotation_deg) m.rotation_deg = rotation_deg.map(r1);
  delete m.placeholder;
  delete m.seat;                 // поставлено вручную — больше не на посадочном месте
  return m;
}

/** Задать параметр; значение вне допустимого диапазона не принимается. */
function setParam(profile, path, value) {
  const p = PARAMS.find((q) => q.path === path);
  if (!p) throw new Error('параметр не редактируется: ' + path);
  if (!Number.isFinite(value) || value < p.min || value > p.max) {
    throw new Error(`${p.title}: допустимо от ${p.min} до ${p.max}`);
  }
  setPath(profile, path, value);
  derive(profile);
}

/** Величины, которые следуют из других: пересчитываются, а не вводятся. */
function derive(profile) {
  const d = profile.drive;
  if (d && d.encoder && d.motor) {
    d.encoder.edges_per_wheel_rev = r1(4 * d.encoder.pulses_per_motor_rev * d.motor.gear_ratio);
  }
  if (d && profile.geometry && profile.geometry.wheels) {
    const m = profile.mass_kg, L = profile.geometry.length_mm / 1000, W = profile.geometry.width_mm / 1000;
    d.inertia_kgm2 = +(m * (L * L + W * W) / 12).toFixed(5);
  }
  return profile;
}

/**
 * Проверка профиля: крепления, занятые выводы, стартовый габарит.
 * @returns {{errors:string[], warnings:string[], envelope:object|null}}
 */
function checkProfile(profile, wireSet = null) {
  const { errors, warnings } = M.validateMounts(profile.mounts.items, profile.geometry);
  const named = (list) => list.map((s) => { const id = s.split(':')[0]; return s.replace(id, titleOf(id)); });
  const out = { errors: named(errors), warnings: named(warnings), envelope: null };

  // один вывод контроллера — один компонент
  const pins = new Map();
  const use = (pin, who) => { if (pin == null) return; pins.set(pin, [...(pins.get(pin) || []), who]); };
  const s = profile.sensors || {};
  if (s.line_sensors && s.line_sensors.pins_gpio) for (const [n, p] of Object.entries(s.line_sensors.pins_gpio)) use(p, 'датчик линии ' + n);
  if (s.ir_distance) use(s.ir_distance.pin_gpio, 'дальномер Sharp');
  if (s.ultrasonic && s.ultrasonic.pins_gpio) for (const [n, p] of Object.entries(s.ultrasonic.pins_gpio)) use(p, 'ультразвук ' + n);
  for (const [id, m] of Object.entries(profile.mounts.items)) if (typeof m.pin === 'number') use(m.pin, titleOf(id));
  if (profile.controls && profile.controls.button) use(profile.controls.button.pin, 'кнопка');
  if (profile.controls && profile.controls.button2) use(profile.controls.button2.pin, 'кнопка 2');
  for (const [pin, who] of pins) if (who.length > 1) out.errors.push(`вывод GP${pin} занят дважды: ${who.join(' и ')}`);

  // навесные детали не могут занимать одно место: коробки разных компонентов (в СК робота) не пересекаются
  const boxes = attachedBoxes(profile).map((b) => ({ id: b.id, title: b.title || titleOf(b.id), host: S.hostOf(profile, b.id),
    lo: [0, 1, 2].map((k) => Math.min(...b.corners.map((p) => p[k]))), hi: [0, 1, 2].map((k) => Math.max(...b.corners.map((p) => p[k]))) }));
  const clash = new Set();
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      // деталь, надетая на опору или перекладину, обхватывает её — это не помеха
      if (a.id === b.id || a.host === b.id || b.host === a.id || clash.has(a.id + '|' + b.id)) continue;
      if ([0, 1, 2].every((k) => Math.min(a.hi[k], b.hi[k]) - Math.max(a.lo[k], b.lo[k]) > 0.5)) {
        clash.add(a.id + '|' + b.id);
        out.errors.push(`${a.title} и ${b.title} мешают друг другу — раздвиньте их`);
      }
    }
  }

  // Стартовый габарит: проекция робота с проволокой и хватами. Угол каждого вала — угол старта
  // (assembly.start_deg) или, если он не задан, любой из хода вала. Угол на старте выбирает участник,
  // поэтому ошибка — только если робот не помещается ни при каком угле; если не при всех — предупреждение.
  const lim = profile.start_size_max_mm;
  const units = servoUnits(profile);
  const hasGrip = units.some((u) => u.assembly && u.assembly.grip);
  if (lim && units.length && (wireSet || hasGrip)) {
    let worst = null, best = null, bad = 0;
    const all = [0, 0];                     // наибольшие длина и ширина по всем углам
    const fixed = attachedPoints(profile);  // крепления и держатели датчиков: от угла вала не зависят
    const each = (k, angles) => {
      if (k === units.length) {
        let min = [Infinity, Infinity], max = [-Infinity, -Infinity];
        for (const p of fixed) { min = min.map((v, j) => Math.min(v, p[j])); max = max.map((v, j) => Math.max(v, p[j])); }
        units.forEach((u, i) => {
          const e = M.envelope(profile.geometry, u.mount, i === 0 ? wireSet : null, angles[i], u.neutral,
            u.assembly && u.assembly.grip ? u.assembly.grip : null);
          min = min.map((v, j) => Math.min(v, e.min[j])); max = max.map((v, j) => Math.max(v, e.max[j]));
        });
        const size = [r1(max[0] - min[0]), r1(max[1] - min[1])];
        all[0] = Math.max(all[0], size[0]); all[1] = Math.max(all[1], size[1]);
        const over = Math.max(size[0] - lim[0], size[1] - lim[1]);
        if (!worst || over > worst.over) worst = { size, over, angles };
        if (!best || over < best.over) best = { size, over, angles };
        if (over > 0) bad++;
        return;
      }
      for (const a of startAngles(units[k])) each(k + 1, [...angles, a]);
    };
    each(0, []);
    out.envelope = { size_mm: all, limit_mm: [lim[0], lim[1]], fits: bad === 0 ? 'all' : best.over <= 0 ? 'some' : 'none',
      worst_angles: worst.angles, best_size_mm: best.size,
      at: units.every((u) => u.assembly && typeof u.assembly.start_deg === 'number') ? 'start' : 'any' };
    const deg = (list) => list.map((a) => `${r1(a)}°`).join(' и ');
    if (out.envelope.fits === 'none') {
      out.errors.push(`стартовый габарит больше допустимого ${lim[0]} × ${lim[1]} мм при любом угле вала: не меньше ${best.size[0]} × ${best.size[1]} мм`);
    } else if (out.envelope.fits === 'some') {
      const one = units.length === 1 ? `при угле ${deg(worst.angles)}` : `при углах ${deg(worst.angles)}`;
      out.warnings.push(`${one} робот не помещается в ${lim[0]} × ${lim[1]} мм (${worst.size[0]} × ${worst.size[1]}) — на старте поставьте другой угол`);
    }
  }
  return out;
}

/**
 * Поставить навеску из каталога (robots/attachments/*.json): узел сервопривода с хватом
 * и место его крепления; у двухсерводных вариантов — и второй сервопривод. Возвращает профиль.
 */
function applyAttachment(profile, item, catalog) {
  const copy = (o) => JSON.parse(JSON.stringify(o));
  if (!item || !item.servo) throw new Error('в варианте навески нет сервопривода');
  // где стояли сервоприводы: при смене хвата крепление остаётся на своём месте (если и новое ставится на направляющую)
  const was = ['servo', 'servo2'].map((k) => profile.mounts.items[k] && profile.mounts.items[k].seat
    ? [k, profile.mounts.items[k].seat, profile.mounts.items[k].position_mm.slice()] : null).filter(Boolean);
  profile.servo.assembly = copy(item.servo.assembly);
  profile.mounts.items.servo = copy(item.servo.mount);
  if (item.servo2) {
    const { mount, ...rest } = copy(item.servo2);
    profile.servo2 = rest;
    profile.mounts.items.servo2 = mount;
  } else {
    delete profile.servo2;
    delete profile.mounts.items.servo2;
  }
  profile.attachment = item.id;
  if (catalog) {
    for (const [k, seat, pos] of was) {
      const m = profile.mounts.items[k];
      if (!m || !m.seat) continue;
      const st = (seatSet(catalog, k, profile) || { seats: [] }).seats.find((q) => q.id === seat);
      if (st) seatMount(profile, k, catalog, seat, pos['xyz'.indexOf(st.slide)]);
    }
  }
  return profile;
}

module.exports = { applyAttachment, seatMount, seatSet, nearestSeat, setPost, setArm, COMPONENTS, PARAMS, titleOf, getPath, setPath, snap, setMount, setParam, checkProfile };
