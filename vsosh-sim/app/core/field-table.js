'use strict';
/**
 * Стол полигона и бортики.
 *
 * У разных соревнований полигон устроен по-разному: где-то баннер лежит прямо на полу,
 * где-то — на столе с бортиками, и стол бывает больше баннера. В разметке поля это
 * задаётся двумя необязательными полями:
 *
 *   "table": { "size_mm": [3000, 2500] }    — размер стола; по умолчанию равен баннеру
 *   "walls": { "height_mm": 100, "thickness_mm": 20, "sides": ["left","right","top","bottom"] }
 *
 * Баннер лежит по центру стола. Бортики стоят по краю стола, внутренней стороной заподлицо
 * с его краем, поэтому робот упирается ровно в границу стола.
 *
 * Модуль без зависимостей: одни и те же числа берут и физика, и сцена, и редактор.
 */

const SIDES = ['left', 'right', 'top', 'bottom'];

/**
 * @param field разметка поля
 * @returns {{banner_mm, table_mm, walls: {height_mm, thickness_mm, parts: [...]}|null}}
 *   parts — бортики в СК сцены (метры): { id, center: [x,y,z], size: [w,h,d] }
 */
function resolveTable(field) {
  const banner = (field.size_mm || [0, 0]).map(Number);
  const table = (field.table && Array.isArray(field.table.size_mm) ? field.table.size_mm : banner).map(Number);
  const w = field.walls;
  if (!w || !(w.height_mm > 0)) return { banner_mm: banner, table_mm: table, walls: null };

  const th = (w.thickness_mm > 0 ? w.thickness_mm : 20) / 1000;
  const h = w.height_mm / 1000;
  const W = table[0] / 1000, H = table[1] / 1000;
  const sides = Array.isArray(w.sides) && w.sides.length ? w.sides.filter((s) => SIDES.includes(s)) : SIDES;
  const parts = [];
  // внутренняя сторона бортика совпадает с краем стола, сам бортик стоит снаружи
  if (sides.includes('left')) parts.push({ id: 'left', center: [-W / 2 - th / 2, h / 2, 0], size: [th, h, H + 2 * th] });
  if (sides.includes('right')) parts.push({ id: 'right', center: [W / 2 + th / 2, h / 2, 0], size: [th, h, H + 2 * th] });
  if (sides.includes('top')) parts.push({ id: 'top', center: [0, h / 2, -H / 2 - th / 2], size: [W, h, th] });
  if (sides.includes('bottom')) parts.push({ id: 'bottom', center: [0, h / 2, H / 2 + th / 2], size: [W, h, th] });
  return { banner_mm: banner, table_mm: table, walls: { height_mm: w.height_mm, thickness_mm: w.thickness_mm || 20, parts } };
}

/** Границы, за которые нельзя вытащить робота мышью (метры, полуразмеры). */
function limits(field) {
  const t = resolveTable(field);
  return [t.table_mm[0] / 2000, t.table_mm[1] / 2000];
}

module.exports = { resolveTable, limits };
