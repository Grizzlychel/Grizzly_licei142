'use strict';
/**
 * Типы грузов: встроенные (objects/cargo-presets.json — грузы заданий, их правит только разработка)
 * и свои (objects/cargo-user.json — создаются в окне «Грузы» симулятора, правит учитель).
 *
 * Груз: { id, title, shape: 'box'|'cylinder', size_mm: [длина|диаметр, ширина|диаметр, высота], mass_g, friction,
 *         face_colors: { top, bottom, sides } }. У цилиндра ширина равна диаметру.
 * Груз можно положить на поле как предмет полигона (field.objects): makeObject переводит одно в другое.
 */
const fs = require('fs');
const path = require('path');

const LIMITS = { size_min_mm: 10, size_max_mm: 400, mass_min_g: 1, mass_max_g: 2000, friction_min: 0.05, friction_max: 1.5 };
const SHAPES = { box: 'куб (брусок)', cylinder: 'цилиндр' };
const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Два основных груза — «Куб» и «Цилиндр»: есть всегда, их можно настроить (размер, цвет, форма), но нельзя удалить.
 * Настройки учителя хранятся в objects/cargo-user.json под теми же кодами.
 */
const BASE = [
  { id: 'kub', title: 'Куб', shape: 'box', size_mm: [100, 100, 100], mass_g: 150, friction: 0.5, face_colors: { top: '#ffffff', bottom: '#ffffff', sides: '#ffffff' } },
  { id: 'cilindr', title: 'Цилиндр', shape: 'cylinder', size_mm: [70, 70, 120], mass_g: 150, friction: 0.5, face_colors: { top: '#ffffff', bottom: '#ffffff', sides: '#ffffff' } },
];
const BASE_IDS = BASE.map((c) => c.id);

/** Проверка и приведение груза: { ok, errors, cargo } — cargo уже с правильными числами и цветами. */
function normalize(c, limits = LIMITS) {
  const e = [];
  const L = { ...LIMITS, ...limits };
  const out = { ...c };
  out.id = String(c.id || '').trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(out.id)) e.push('код груза: латиница, цифры, «-» и «_», до 40 знаков');
  out.title = String(c.title || out.id).trim() || out.id;
  out.shape = c.shape === 'cylinder' ? 'cylinder' : 'box';
  const s = (c.size_mm || []).map(Number);
  if (s.length !== 3 || s.some((v) => !Number.isFinite(v))) e.push('размер: три числа, мм');
  else {
    if (out.shape === 'cylinder') s[1] = s[0];
    if (s.some((v) => v < L.size_min_mm || v > L.size_max_mm)) e.push(`размер: от ${L.size_min_mm} до ${L.size_max_mm} мм`);
  }
  out.size_mm = s;
  out.mass_g = Number(c.mass_g);
  if (!(out.mass_g >= L.mass_min_g && out.mass_g <= L.mass_max_g)) e.push(`масса: от ${L.mass_min_g} до ${L.mass_max_g} г`);
  out.friction = c.friction === undefined ? 0.5 : Number(c.friction);
  if (!(out.friction >= L.friction_min && out.friction <= L.friction_max)) e.push(`трение: от ${L.friction_min} до ${L.friction_max}`);
  const fc = c.face_colors || {};
  const base = HEX.test(c.color || '') ? c.color : (HEX.test(fc.sides || '') ? fc.sides : '#ffffff');
  out.face_colors = { top: HEX.test(fc.top || '') ? fc.top : base, bottom: HEX.test(fc.bottom || '') ? fc.bottom : base, sides: base };
  delete out.color;
  return { ok: e.length === 0, errors: e, cargo: out };
}

/**
 * Все типы грузов одним списком:
 *  — грузы заданий (objects/cargo-presets.json) — tour: true, их берут туры; в списке «Груз +» не показываются;
 *  — «Куб» и «Цилиндр» — base: true, user: true (настраиваются, не удаляются);
 *  — свои грузы учителя — user: true.
 * Повтор кода — свой груз заменяет груз задания.
 */
function loadCargoTypes(root) {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'objects', f), 'utf8')); } catch { return null; } };
  const base = read('cargo-presets.json') || { cargo: [] };
  const user = read('cargo-user.json') || { cargo: [] };
  const list = base.cargo.map((c) => ({ ...c, tour: true }));
  const own = [];
  for (const c of user.cargo || []) {
    const n = normalize(c, base.limits);
    if (!n.ok || own.some((q) => q.id === n.cargo.id)) continue;
    own.push(n.cargo);
  }
  // основные грузы — первыми, в своём порядке; без записи в файле — заводские размеры
  const mine = BASE.map((b) => ({ ...JSON.parse(JSON.stringify(b)), ...(own.find((q) => q.id === b.id) || {}), base: true, user: true }))
    .concat(own.filter((q) => !BASE_IDS.includes(q.id)).map((q) => ({ ...q, user: true })));
  for (const c of mine) {
    const i = list.findIndex((q) => q.id === c.id);
    if (i >= 0) list.splice(i, 1);
  }
  return { limits: { ...LIMITS, ...(base.limits || {}) }, cargo: mine.concat(list) };
}

/** Записать свои грузы: проверяется каждый; ошибка — исключение с понятным текстом. */
function saveUserCargo(root, list) {
  const out = [];
  for (const c of list) {
    const n = normalize(c);
    if (!n.ok) throw new Error(`груз «${c.title || c.id}»: ${n.errors.join('; ')}`);
    if (out.some((q) => q.id === n.cargo.id)) throw new Error(`код груза «${n.cargo.id}» повторяется`);
    const { user, base, tour, ...clean } = n.cargo;
    out.push(clean);
  }
  const json = { units: 'mm, g', description: 'Свои грузы: создаются в окне «Грузы» симулятора (кнопка ✎ рядом с «Груз +»).', cargo: out };
  fs.writeFileSync(path.join(root, 'objects', 'cargo-user.json'), JSON.stringify(json, null, 1) + '\n');
  return out.length;
}

/** Груз → предмет полигона (field.objects) с центром center [X, Y] мм и кодом id. */
function makeObject(cargo, center, id) {
  return {
    id, shape: cargo.shape === 'cylinder' ? 'cylinder' : 'box', center: center.map((v) => Math.round(v * 10) / 10),
    size_mm: cargo.size_mm.slice(), angle_deg: 0, fixed: false, mass_g: cargo.mass_g,
    friction: cargo.friction ?? 0.5, color: (cargo.face_colors && cargo.face_colors.sides) || '#ffffff', cargo: cargo.id,
  };
}

/** Свободный код с префиксом: CUBE1, CUBE2… */
function nextId(list, prefix) {
  let k = 1; while (list.some((q) => q.id === prefix + k)) k++;
  return prefix + k;
}

module.exports = { LIMITS, SHAPES, BASE, BASE_IDS, normalize, loadCargoTypes, saveUserCargo, makeObject, nextId };
