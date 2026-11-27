'use strict';
/**
 * Модель гнущейся проволоки для симулятора ВсОШ.
 *
 * Проволока — ломаная из прямых участков (segments). Перед каждым участком,
 * кроме первого, проволоку можно:
 *   twist_deg — повернуть вокруг её текущей оси (меняет плоскость следующего изгиба);
 *   bend_deg  — согнуть в текущей плоскости изгиба. При нулевом скручивании
 *               плоскость горизонтальная: + влево, − вправо. После twist_deg = +90
 *               плоскость вертикальная: + вверх, − вниз (проверено в selftest.js).
 *
 * bend_radius_mm — радиус изгиба по оси проволоки (у проволоки целиком или у отдельного участка).
 *               0 — острый угол (по умолчанию). При радиусе > 0 изгиб строится дугой, а length_mm —
 *               длина прямой части после дуги; длина дуги входит в общую длину проволоки.
 * tip         — насадка на конце (необязательно): { diameter_mm, length_mm, title } — цилиндр со
 *               скруглёнными концами, продолжающий последний участок. Насадка — не проволока:
 *               ограничения на диаметр и длину проволоки к ней не применяются.
 *
 * Локальная система координат корня проволоки (точка крепления на качалке):
 *   ось X — вдоль первого участка, ось Z — ось изгиба (нормаль плоскости изгиба).
 * Положение корня на качалке задаётся в root: position_mm, yaw_deg, pitch_deg, roll_deg.
 *
 * Модуль без зависимостей: подключается и в Electron, и в Node (CommonJS).
 */

const DEG = Math.PI / 180;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(dot(a, a));

/** Поворот вектора v вокруг единичной оси k на угол ang (формула Родрига). */
function rotate(v, k, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

/** Начальная тройка векторов корня по yaw (вокруг Z), pitch (вокруг Y), roll (вокруг X). */
function rootFrame(root = {}) {
  let t = [1, 0, 0], n = [0, 0, 1];
  const roll = (root.roll_deg || 0) * DEG, pitch = (root.pitch_deg || 0) * DEG, yaw = (root.yaw_deg || 0) * DEG;
  // порядок: roll → pitch → yaw (внешние оси)
  n = rotate(n, [1, 0, 0], roll);
  t = rotate(t, [0, 1, 0], -pitch); n = rotate(n, [0, 1, 0], -pitch); // pitch>0 — конец вверх
  t = rotate(t, [0, 0, 1], yaw);    n = rotate(n, [0, 0, 1], yaw);
  return { t, n };
}

/**
 * Строит точки проволоки.
 * @returns {{points:number[][], length_mm:number, tip:number[], tip_dir:number[]}}
 */
function buildWire(def) {
  const root = def.root || {};
  let p = (root.position_mm || [0, 0, 0]).slice();
  let { t, n } = rootFrame(root);
  const points = [p.slice()], s_mm = [0];
  let length = 0;
  (def.segments || []).forEach((s, i) => {
    if (i > 0) {
      if (s.twist_deg) n = rotate(n, t, s.twist_deg * DEG);
      if (s.bend_deg) {
        const r = s.bend_radius_mm ?? def.bend_radius_mm ?? 0, ang = s.bend_deg * DEG;
        if (r > 0) {
          // дуга радиуса r: шаг не больше 15°, точки лежат на оси проволоки
          const k = Math.max(2, Math.ceil(Math.abs(s.bend_deg) / 15)), da = ang / k;
          const chord = 2 * r * Math.sin(Math.abs(da) / 2);
          for (let j = 0; j < k; j++) {
            p = add(p, mul(rotate(t, n, da / 2), chord));
            t = rotate(t, n, da);
            length += r * Math.abs(da);
            points.push(p.slice()); s_mm.push(length);
          }
        } else t = rotate(t, n, ang);
      }
    }
    p = add(p, mul(t, s.length_mm));
    length += s.length_mm;
    points.push(p.slice()); s_mm.push(length);
  });
  const res = { points, s_mm, length_mm: +length.toFixed(3), tip: p, tip_dir: t };
  if (def.tip && def.tip.length_mm > 0) res.tip_end = add(p, mul(t, def.tip.length_mm));
  return res;
}

/** Минимальное расстояние между отрезками [p1,q1] и [p2,q2] в 3D. */
function segDist(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) return norm(r);
  if (a <= 1e-12) { s = 0; t = Math.min(Math.max(f / e, 0), 1); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) { t = 0; s = Math.min(Math.max(-c / a, 0), 1); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-12 ? Math.min(Math.max((b * f - c * e) / den, 0), 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(Math.max(-c / a, 0), 1); }
      else if (t > 1) { t = 1; s = Math.min(Math.max((b - c) / a, 0), 1); }
    }
  }
  return norm(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

/**
 * Проверка проволоки по ограничениям профиля робота (robot.wire.limits).
 * @returns {{ok:boolean, errors:string[], warnings:string[], length_mm:number}}
 */
function validateWire(def, limits) {
  const errors = [], warnings = [];
  const segs = def.segments || [];
  if (!segs.length) errors.push('нет ни одного участка');
  segs.forEach((s, i) => {
    if (!(s.length_mm > 0)) errors.push(`участок ${i + 1}: длина должна быть > 0`);
    else if (limits.segment_min_mm && s.length_mm < limits.segment_min_mm)
      errors.push(`участок ${i + 1}: ${s.length_mm} мм короче минимального ${limits.segment_min_mm} мм`);
    if (i === 0 && (s.bend_deg || s.twist_deg)) warnings.push('изгиб/скручивание первого участка игнорируются — используйте root');
    if (Math.abs(s.bend_deg || 0) > 180) errors.push(`участок ${i + 1}: изгиб больше 180°`);
  });
  const w = buildWire(def);
  if (w.length_mm < limits.length_min_mm || w.length_mm > limits.length_max_mm)
    errors.push(`общая длина ${w.length_mm} мм вне диапазона ${limits.length_min_mm}–${limits.length_max_mm} мм`);
  const d = def.diameter_mm;
  if (!(d >= limits.diameter_min_mm && d <= limits.diameter_max_mm))
    errors.push(`диаметр ${d} мм вне диапазона ${limits.diameter_min_mm}–${limits.diameter_max_mm} мм`);
  // самопересечение: несмежные участки ближе диаметра проволоки
  const P = w.points, S = w.s_mm;
  const rMax = Math.max(def.bend_radius_mm || 0, ...segs.map((s) => s.bend_radius_mm || 0));
  const near = rMax > 0 ? Math.PI * rMax + d : 0;  // соседние точки одной дуги не считаются пересечением
  for (let i = 0; i < P.length - 1; i++)
    for (let j = i + 2; j < P.length - 1; j++) {
      if (S[j] - S[i + 1] < near) continue;
      const dist = segDist(P[i], P[i + 1], P[j], P[j + 1]);
      if (dist < d) errors.push(`отрезки ${i + 1} и ${j + 1} пересекаются (зазор ${dist.toFixed(2)} мм < Ø${d} мм)`);
    }
  return { ok: errors.length === 0, errors, warnings, length_mm: w.length_mm };
}

/** Проверка набора проволок (файл robots/wires/*.json). */
function validateWireSet(set, limits) {
  const res = { ok: true, errors: [], wires: [] };
  const wires = set.wires || [];
  if (wires.length > limits.count_max) { res.ok = false; res.errors.push(`проволок ${wires.length}, допустимо не более ${limits.count_max}`); }
  for (const w of wires) {
    const r = validateWire(w, limits);
    res.wires.push({ id: w.id, ...r });
    if (!r.ok) res.ok = false;
  }
  return res;
}

/** Поворот всей проволоки вместе с качалкой: угол сервопривода вокруг оси Z корня качалки. */
function wireAtServoAngle(def, servoDeg, neutralDeg = 90) {
  const w = buildWire(def);
  const k = [0, 0, 1], a = (servoDeg - neutralDeg) * DEG;
  const r = { ...w, points: w.points.map((p) => rotate(p, k, a)), tip: rotate(w.tip, k, a), tip_dir: rotate(w.tip_dir, k, a) };
  if (w.tip_end) r.tip_end = rotate(w.tip_end, k, a);
  return r;
}

module.exports = { buildWire, validateWire, validateWireSet, wireAtServoAngle, rotate };
