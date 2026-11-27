'use strict';
/**
 * Настраиваемые крепления компонентов на роботе (сервопривод, датчики, светодиоды).
 *
 * Система координат робота (СК робота):
 *   начало — центр робота «БУБА», спроецированный на пол;
 *   X — вперёд (передняя стенка шасси; ось колёс проходит через центр);
 *   Y — влево; Z — вверх.
 *
 * Крепление: position_mm [x, y, z] — точка крепления в СК робота;
 *            rotation_deg [yaw, pitch, roll] — ориентация собственной СК компонента:
 *              собственная ось X компонента — «куда смотрит» датчик / направление качалки
 *              сервопривода в нейтрали; собственная ось Z — ось вала сервопривода;
 *              yaw — поворот вокруг Z робота (+ влево), pitch — наклон оси X вверх (+) / вниз (−),
 *              roll — поворот вокруг собственной оси X.
 */

const W = require('./wire.js');
const DEG = Math.PI / 180;

/** Матрица поворота 3×3 (столбцы — оси компонента в СК робота). Порядок: roll → pitch → yaw. */
function rotMatrix(rot = [0, 0, 0]) {
  const [yaw, pitch, roll] = rot.map((v) => (v || 0) * DEG);
  const ax = (v) => W.rotate(W.rotate(W.rotate(v, [1, 0, 0], roll), [0, 1, 0], -pitch), [0, 0, 1], yaw);
  return [ax([1, 0, 0]), ax([0, 1, 0]), ax([0, 0, 1])];
}

/** Точка из СК компонента в СК робота. */
function toRobot(mount, pLocal) {
  const [ex, ey, ez] = rotMatrix(mount.rotation_deg);
  const p = mount.position_mm;
  return [0, 1, 2].map((i) => p[i] + ex[i] * pLocal[0] + ey[i] * pLocal[1] + ez[i] * pLocal[2]);
}

/** Направление «взгляда» датчика (ось X компонента) в СК робота. */
function lookDir(mount) { return rotMatrix(mount.rotation_deg)[0]; }

/**
 * Точки проволоки в СК робота при заданном угле сервопривода.
 * wireDef задан в СК качалки (см. wire.js); servoMount — крепление сервопривода.
 */
function wireInRobot(servoMount, wireDef, servoDeg, neutralDeg = 90) {
  const w = W.wireAtServoAngle(wireDef, servoDeg, neutralDeg);
  return w.points.map((p) => toRobot(servoMount, p));
}

/**
 * Жёсткий хват на валу сервопривода (servo.assembly.grip.capsules: [{ a, b, diameter_mm }] в СК качалки)
 * при заданном угле: отрезки-капсулы в СК робота.
 */
function gripInRobot(servoMount, caps, servoDeg, neutralDeg = 90) {
  const a = (servoDeg - neutralDeg) * DEG, k = [0, 0, 1];
  return (caps || []).map((c) => ({ r: c.diameter_mm / 2,
    pts: [c.a, c.b].map((p) => toRobot(servoMount, W.rotate(p, k, a))) }));
}
/** Вершины выпуклой оболочки хвата (assembly.grip.hull_mm) в СК робота при заданном угле. */
function gripHullInRobot(servoMount, hull, servoDeg, neutralDeg = 90) {
  const a = (servoDeg - neutralDeg) * DEG, k = [0, 0, 1];
  return (hull || []).map((p) => toRobot(servoMount, W.rotate(p, k, a)));
}
/** Проверка набора креплений. */
function validateMounts(mounts, geometry) {
  const errors = [], warnings = [];
  const halfL = geometry.length_mm / 2, halfW = geometry.width_mm / 2;
  for (const [id, m] of Object.entries(mounts)) {
    if (!Array.isArray(m.position_mm) || m.position_mm.length !== 3 || m.position_mm.some((v) => typeof v !== 'number' || !isFinite(v)))
      { errors.push(`${id}: position_mm должен быть [x, y, z] в мм`); continue; }
    if (!Array.isArray(m.rotation_deg) || m.rotation_deg.length !== 3 || m.rotation_deg.some((v) => typeof v !== 'number' || !isFinite(v)))
      { errors.push(`${id}: rotation_deg должен быть [yaw, pitch, roll] в градусах`); continue; }
    const [x, y, z] = m.position_mm;
    if (z < 0) errors.push(`${id}: точка крепления ниже пола (z = ${z})`);
    if (Math.abs(x) > halfL + 50 || Math.abs(y) > halfW + 50)
      warnings.push(`${id}: точка крепления дальше 50 мм от корпуса (${x}, ${y})`);
    if (m.placeholder) warnings.push(`${id}: положение условное — задайте по своему роботу`);
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Габарит робота с проволокой и хватом при заданном угле сервопривода (для проверки стартового размера).
 * Корпус — прямоугольник length × width по центру робота, высота height от пола.
 */
function envelope(geometry, servoMount, wireSet, servoDeg, neutralDeg = 90, grip = null) {
  const g = geometry;
  let min = [-g.length_mm / 2, -g.width_mm / 2, 0], max = [g.length_mm / 2, g.width_mm / 2, g.height_mm];
  // хват: точная выпуклая оболочка, если она есть, иначе капсулы (grip — объект хвата или массив капсул)
  const caps = Array.isArray(grip) ? grip : grip && !grip.hull_mm ? grip.capsules : null;
  for (const c of gripInRobot(servoMount, caps, servoDeg, neutralDeg)) {
    for (const p of c.pts) { min = min.map((v, i) => Math.min(v, p[i] - c.r)); max = max.map((v, i) => Math.max(v, p[i] + c.r)); }
  }
  for (const p of gripHullInRobot(servoMount, grip && !Array.isArray(grip) ? grip.hull_mm : null, servoDeg, neutralDeg)) {
    min = min.map((v, i) => Math.min(v, p[i])); max = max.map((v, i) => Math.max(v, p[i]));
  }
  for (const w of (wireSet && wireSet.wires) || []) {
    for (const p of wireInRobot(servoMount, w, servoDeg, neutralDeg)) {
      min = min.map((v, i) => Math.min(v, p[i])); max = max.map((v, i) => Math.max(v, p[i]));
    }
    // насадка на конце проволоки: ось + радиус (оценка габарита сверху)
    const ws = W.wireAtServoAngle(w, servoDeg, neutralDeg);
    if (ws.tip_end) {
      const r = (w.tip.diameter_mm || 0) / 2;
      for (const q of [ws.tip, ws.tip_end]) {
        const p = toRobot(servoMount, q);
        min = min.map((v, i) => Math.min(v, p[i] - r)); max = max.map((v, i) => Math.max(v, p[i] + r));
      }
    }
  }
  return { min, max, size: max.map((v, i) => +(v - min[i]).toFixed(1)) };
}

module.exports = { rotMatrix, toRobot, lookDir, wireInRobot, gripInRobot, gripHullInRobot, validateMounts, envelope };
