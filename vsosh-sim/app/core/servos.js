'use strict';
/**
 * Сервоприводы робота. Первый — prof.servo и mounts.items.servo; второй, если он есть, —
 * prof.servo2 и mounts.items.servo2. Второй берёт паспорт первого (модель, скорость, импульсы)
 * и задаёт свои вывод и навеску (assembly).
 *
 * Навеска (assembly) задаётся в СК качалки: начало — торец вала, Z — ось вала, X — рычаг в нейтрали.
 *   model_glb       — модели: body (неподвижная часть), horn и/или grip (поворачиваются с валом);
 *   collision_boxes_mm — коробки неподвижной части;
 *   horn_mm         — диск качалки (коллайдер);
 *   grip.capsules   — жёсткий хват: отрезки-капсулы [{ a, b, diameter_mm }];
 *   start_deg       — угол вала на старте: с него начинается симуляция и по нему проверяется стартовый габарит;
 *                     без него вал стоит в нейтрали, а габарит проверяется при любом угле.
 */

/** Список сервоприводов профиля: [{ key, spec, mount, neutral, assembly }]. */
function servoUnits(prof) {
  const items = (prof.mounts && prof.mounts.items) || {};
  const out = [];
  if (prof.servo && items.servo) out.push({ key: 'servo', spec: prof.servo, mount: items.servo });
  if (prof.servo && prof.servo2 && items.servo2) out.push({ key: 'servo2', spec: { ...prof.servo, ...prof.servo2 }, mount: items.servo2 });
  return out.map((u) => {
    const assembly = u.spec.assembly || null, neutral = u.spec.neutral_deg ?? 90;
    return { ...u, neutral, assembly, start: assembly && typeof assembly.start_deg === 'number' ? assembly.start_deg : neutral };
  });
}

/** Вывод контроллера сервопривода: число или имя из файла распиновки. */
function servoPin(unit, pins) {
  const p = unit.spec.pin;
  if (typeof p === 'number') return p;
  if (typeof p === 'string' && typeof pins[p] === 'number') return pins[p];
  return unit.key === 'servo' ? pins.SERVO_PIN : undefined;
}

/** Углы, при которых проверяется стартовый габарит: угол старта или весь ход вала. */
function startAngles(unit, stepDeg = 15) {
  if (unit.assembly && typeof unit.assembly.start_deg === 'number') return [unit.assembly.start_deg];
  const [a0, a1] = unit.spec.range_deg || [0, 180];
  const out = [];
  for (let a = a0; a < a1; a += stepDeg) out.push(a);
  out.push(a1);
  return out;
}

/**
 * Коробки навесных деталей в СК робота (мм): у сервоприводов — коробки крепления, корпуса и опоры рамки
 * (assembly.collision_boxes_mm), у держателей датчиков — box_mm, записанная при посадке на направляющую.
 * и скользящие опоры (geometry.supports). Возвращает [{ id, title?, part, corners: 8 точек }]. Хваты сюда не входят: они двигаются и считаются отдельно.
 */
function attachedBoxes(profile) {
  const M = require('./geom/mounts.js');
  const out = [];
  const add = (id, mount, b) => {
    const corners = [];
    for (let c = 0; c < 8; c++) corners.push(M.toRobot(mount, [0, 1, 2].map((i) => b.center[i] + ((c >> i) & 1 ? 0.5 : -0.5) * b.size[i])));
    out.push({ id, part: b.id, corners });
  };
  for (const u of servoUnits(profile)) for (const b of (u.assembly && u.assembly.collision_boxes_mm) || []) add(u.key, u.mount, b);
  for (const [id, m] of Object.entries(profile.mounts.items)) if (!/^servo/.test(id) && m.box_mm) add(id, m, m.box_mm);
  // скользящие опоры на направляющих: коробка уже в СК робота
  for (const s of (profile.geometry && profile.geometry.supports) || []) {
    for (const b of s.boxes_mm || []) {
      const corners = [];
      for (let c = 0; c < 8; c++) corners.push([0, 1, 2].map((i) => ((c >> i) & 1 ? b.max : b.min)[i]));
      out.push({ id: 'support_' + s.id, title: s.title, part: b.id, corners });
    }
  }
  return out;
}

/** Точки навесных деталей, которые не двигаются, но выступают за шасси: входят в стартовый габарит и проекцию робота. */
function attachedPoints(profile) {
  return attachedBoxes(profile).flatMap((b) => b.corners);
}

module.exports = { servoUnits, servoPin, startAngles, attachedBoxes, attachedPoints };
