'use strict';
/**
 * Настраиваемые грузы и проверка их размеров по геометрии полигона.
 *
 * Груз: shape "box" | "cylinder"; size_mm [длина, ширина, высота] (для цилиндра [d, d, h]);
 * mass_g; friction; face_colors { top, bottom, sides }.
 *
 * Правило дня 2 ЗЭ 2026 (prob_2.pdf, «Груз находится в городе»): проекция груза
 * полностью внутри жёлтого круга и полностью закрывает зелёный прямоугольник.
 * fitsCityPad() проверяет, существует ли такое положение при установке груза
 * по центру прямоугольника и вдоль его осей (так груз ставят при жеребьёвке).
 */

const DEG = Math.PI / 180;

function validateCargo(c, limits = {}) {
  const errors = [];
  if (!['box', 'cylinder'].includes(c.shape)) errors.push(`${c.id}: неизвестная форма ${c.shape}`);
  if (!Array.isArray(c.size_mm) || c.size_mm.length !== 3 || c.size_mm.some((v) => !(v > 0)))
    errors.push(`${c.id}: size_mm должен содержать три положительных размера`);
  if (!(c.mass_g > 0)) errors.push(`${c.id}: масса должна быть > 0`);
  const lim = limits;
  if (lim.size_max_mm && c.size_mm && c.size_mm.some((v) => v > lim.size_max_mm)) errors.push(`${c.id}: размер больше ${lim.size_max_mm} мм`);
  if (lim.mass_max_g && c.mass_g > lim.mass_max_g) errors.push(`${c.id}: масса больше ${lim.mass_max_g} г`);
  if (c.shape === 'cylinder' && c.size_mm && c.size_mm[0] !== c.size_mm[1]) errors.push(`${c.id}: у цилиндра первые два размера — диаметр, они должны совпадать`);
  return { ok: errors.length === 0, errors };
}

/** Углы прямоугольника (центр, длина вдоль angle, ширина поперёк). */
function rectCorners(center, len, wid, angleDeg) {
  const a = angleDeg * DEG, ux = [Math.cos(a), Math.sin(a)], uy = [-Math.sin(a), Math.cos(a)];
  const out = [];
  for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5])
    out.push([center[0] + ux[0] * len * sx + uy[0] * wid * sy, center[1] + ux[1] * len * sx + uy[1] * wid * sy]);
  return out;
}

/**
 * Проверка «груз в городе» для одного города.
 * Груз ставится центром в центр прямоугольника; перебираются обе ориентации (0° и 90°).
 * @returns {{ok, covers, inside, orientation, max_r_mm, r_limit_mm}}
 */
function fitsCityPad(cargo, city, pad) {
  const rLimit = city.r_inner; // внутренняя граница жёлтой линии — консервативно
  const variants = [];
  const footprint = cargo.shape === 'cylinder' ? [cargo.size_mm[0], cargo.size_mm[0]] : [cargo.size_mm[0], cargo.size_mm[1]];
  for (const rot of [0, 90]) {
    const [L, W] = rot === 0 ? footprint : [footprint[1], footprint[0]];
    let covers, maxR;
    if (cargo.shape === 'cylinder') {
      // круг диаметра D закрывает прямоугольник, если D >= его диагонали
      const D = footprint[0];
      covers = D >= Math.hypot(pad.length_mm, pad.width_mm);
      maxR = Math.hypot(pad.center[0] - city.center[0], pad.center[1] - city.center[1]) + D / 2;
    } else {
      covers = L >= pad.length_mm && W >= pad.width_mm;
      maxR = Math.max(...rectCorners(pad.center, L, W, pad.angle_deg).map((p) => Math.hypot(p[0] - city.center[0], p[1] - city.center[1])));
    }
    variants.push({ orientation: rot, covers, inside: maxR <= rLimit, max_r_mm: +maxR.toFixed(1) });
    if (cargo.shape === 'cylinder') break;
  }
  const best = variants.find((v) => v.covers && v.inside) || variants[0];
  return { ok: best.covers && best.inside, ...best, r_limit_mm: rLimit };
}

/** Проверка груза по всем парам CITYn/PADn поля. */
function checkFieldCargo(field, cargo) {
  const zones = Object.fromEntries((field.zones || []).map((z) => [z.id, z]));
  const out = [];
  for (const id of Object.keys(zones)) {
    const m = /^CITY(\d+)$/.exec(id);
    if (!m || !zones['PAD' + m[1]]) continue;
    out.push({ city: id, ...fitsCityPad(cargo, zones[id], zones['PAD' + m[1]]) });
  }
  return { ok: out.every((r) => r.ok), cities: out };
}

/** Минимальный размер основания коробки, закрывающей все прямоугольники поля. */
function minBoxFootprint(field) {
  const pads = (field.zones || []).filter((z) => /^PAD\d+$/.test(z.id));
  return [Math.max(...pads.map((p) => p.length_mm)), Math.max(...pads.map((p) => p.width_mm))];
}

module.exports = { validateCargo, fitsCityPad, checkFieldCargo, minBoxFootprint };
