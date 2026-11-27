'use strict';
// Проверки импорта полигона: масштаб, границы, пересчёт в баннер «1 пиксель = 1 мм».
// Прошивка и окно не нужны. Запуск: node app/test/editor-tests.js
const F = require('../core/field-import.js');
const T = require('../core/field-table.js');
const fs = require('fs');
const path = require('path');

let fails = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!ok) fails++; };

console.log('\n1. Масштаб');
{
  const s = F.scaleFromPoints([100, 100], [600, 100], 1000);
  check('500 пикселей на 1000 мм → 0,5 пикс/мм', s.px_per_mm === 0.5 && s.mm_per_px === 2);
  const d = F.scaleFromPoints([0, 0], [300, 400], 500);
  check('масштаб считается по диагонали', Math.abs(d.px_per_mm - 1) < 1e-9, `${d.distance_px} пикс`);
  check('нулевое расстояние отклоняется', F.scaleFromPoints([10, 10], [10, 10], 100) === null);
  check('нулевой размер отклоняется', F.scaleFromPoints([0, 0], [10, 0], 0) === null);
  // чертёж 1:1: 1 пункт = 25,4/72 мм, значит при рендере с коэффициентом k масштаб = k·72/25,4
  const k = 1, pxPerMm = (k * 72) / 25.4;
  check('масштаб чертежа 1:1 из размера страницы', Math.abs(pxPerMm - 2.8346) < 1e-3, pxPerMm.toFixed(4));
}

console.log('\n2. Границы и баннер');
{
  const r = F.normRect([900, 700], [100, 100]);
  check('углы в любом порядке дают один прямоугольник', r.x === 100 && r.y === 100 && r.w === 800 && r.h === 600);
  const s = { px_per_mm: 2, mm_per_px: 0.5 };
  check('размер в миллиметрах', JSON.stringify(F.rectSizeMm(r, s)) === JSON.stringify([400, 300]));
  const t = F.bannerTransform(r, s);
  check('вырез берётся из исходника как есть', t.sx === 100 && t.sy === 100 && t.sw === 800 && t.sh === 600);
  check('баннер — ровно миллиметры', t.dw === 400 && t.dh === 300);
  // реальный случай: страница 7087 × 4253 пикселей при 2,835 пикс/мм
  const real = F.bannerTransform({ x: 0, y: 0, w: 7087, h: 4253 }, { px_per_mm: 2.8346, mm_per_px: 1 / 2.8346 });
  check('поле организатора 2500 × 1500 мм', Math.abs(real.dw - 2500) <= 1 && Math.abs(real.dh - 1500) <= 1,
    `${real.dw} × ${real.dh}`);
}

console.log('\n3. Разметка и проверка');
{
  const f = F.newField('wro-2026', 'WRO 2026', [2362, 1143], 'wro.pdf');
  check('заготовка совместима с форматом полей', f.units === 'mm' && f.texture === 'field.png' && f.texture_px_per_mm === 1);
  check('зоны и задания пустые', Array.isArray(f.zones) && f.zones.length === 0 && Array.isArray(f.tasks));
  const v = F.validateField(f);
  check('поле без зон сохраняется с предупреждением', v.ok && v.warnings.length === 1, v.warnings.join('; '));
  check('имя папки проверяется', !F.validateField({ ...f, id: 'Поле 1' }).ok);
  check('название обязательно', !F.validateField({ ...f, title: '' }).ok);
  check('нулевой размер отклоняется', !F.validateField({ ...f, size_mm: [0, 100] }).ok);
  check('слишком большое поле — предупреждение', F.validateField({ ...f, size_mm: [8000, 1143] }).warnings.some((w) => /масштаб/.test(w)));
}

console.log('\n4. Стол и бортики');
{
  const plain = T.resolveTable({ size_mm: [2500, 1500] });
  check('без разметки стола стол равен полю', JSON.stringify(plain.table_mm) === JSON.stringify([2500, 1500]) && plain.walls === null);

  const r = T.resolveTable({ size_mm: [2500, 1500], table: { size_mm: [3000, 2000] }, walls: { height_mm: 100, thickness_mm: 20 } });
  check('четыре бортика по умолчанию', r.walls.parts.length === 4);
  const left = r.walls.parts.find((p) => p.id === 'left');
  check('внутренняя сторона бортика на краю стола', Math.abs(left.center[0] + 1.5 + 0.01) < 1e-9, `центр ${left.center[0]}`);
  check('бортик стоит на столе, а не в полу', Math.abs(left.center[1] - 0.05) < 1e-9);
  check('боковой бортик перекрывает углы', Math.abs(left.size[2] - (2 + 0.04)) < 1e-9);
  const three = T.resolveTable({ size_mm: [1000, 1000], walls: { height_mm: 50, sides: ['left', 'right', 'top'] } });
  check('можно оставить проём', three.walls.parts.length === 3 && !three.walls.parts.some((p) => p.id === 'bottom'));
  check('нулевая высота — бортиков нет', T.resolveTable({ size_mm: [1000, 1000], walls: { height_mm: 0 } }).walls === null);
  check('пределы перетаскивания — по столу', JSON.stringify(T.limits({ size_mm: [2500, 1500], table: { size_mm: [3000, 2000] } })) === JSON.stringify([1.5, 1]));
}

console.log('\n5. Поля на диске');
{
  const root = path.resolve(__dirname, '..', '..');
  for (const id of fs.readdirSync(path.join(root, 'fields'))) {
    const fj = path.join(root, 'fields', id, 'field.json');
    if (!fs.existsSync(fj)) continue;
    const f = JSON.parse(fs.readFileSync(fj, 'utf8'));
    const png = path.join(root, 'fields', id, f.texture || 'field.png');
    check(`${id}: баннер на месте`, fs.existsSync(png));
    check(`${id}: один пиксель равен одному миллиметру`, f.texture_px_per_mm === 1);
    const t = T.resolveTable(f);
    check(`${id}: стол не меньше поля`, t.table_mm[0] >= f.size_mm[0] && t.table_mm[1] >= f.size_mm[1],
      `${t.table_mm.join(' × ')} при поле ${f.size_mm.join(' × ')}`);
  }
}

console.log('\n6. Зоны: разметка мышью');
{
  const rect = { x: 100, y: 50, w: 2835, h: 1417.5 };          // чертёж 1000 × 500 мм при 2,835 пикс/мм
  const scale = { px_per_mm: 2.835, mm_per_px: 1 / 2.835 };
  const mm = (p) => F.srcToMm(p, rect, scale);
  check('угол поля — начало отсчёта', JSON.stringify(mm([100, 50])) === JSON.stringify([0, 0]));
  check('точка чертежа → миллиметры', JSON.stringify(mm([100 + 283.5, 50 + 567])) === JSON.stringify([100, 200]));
  const back = F.mmToSrc([100, 200], rect, scale);
  check('и обратно без потери', Math.abs(back[0] - 383.5) < 1e-6 && Math.abs(back[1] - 617) < 1e-6);

  const z1 = F.makeZone('rect', [400, 300], [100, 100], 'Z1');  // углы в любом порядке
  check('прямоугольник нормализуется', JSON.stringify(z1.rect) === JSON.stringify([100, 100, 300, 200]));
  const z2 = F.makeZone('circle', [500, 400], [500, 450], 'Z2');
  check('круг: центр и радиус', z2.r === 50 && z2.center[1] === 400);
  const z3 = F.makeZone('rect_rot', [0, 0], [161, 101], 'Z3');
  check('повёрнутый: центр в середине, угол 0',
    z3.length_mm === 161 && z3.width_mm === 101 && z3.angle_deg === 0 && z3.center[0] === 80.5);

  check('выбор мышью: внутри прямоугольника', F.zoneHit(z1, [200, 150]) && !F.zoneHit(z1, [99, 150]));
  check('выбор мышью: внутри круга', F.zoneHit(z2, [540, 400]) && !F.zoneHit(z2, [551, 400]));
  check('выбор мышью: внутри повёрнутого', F.zoneHit(z3, [80, 50]) && !F.zoneHit(z3, [80, 110]));
  const z3r = { ...z3, angle_deg: 90 };
  check('поворот на 90° меняет, что попадает внутрь', !F.zoneHit(z3r, [155, 50]) && F.zoneHit(z3r, [80.5, 120]));

  const moved = F.moveZone(z1, 50, -20);
  check('сдвиг зоны', JSON.stringify(moved.rect) === JSON.stringify([150, 80, 300, 200]));
  check('сдвиг круга', JSON.stringify(F.moveZone(z2, 10, 10).center) === JSON.stringify([510, 410]));
  check('свободный код зоны', F.nextZoneId([z1, z2, z3]) === 'Z4' && F.nextZoneId([]) === 'Z1');

  // шкала черт поля 1: от подписи 100 вверху до 10 внизу с шагом 10
  const sc = F.makeScale([1899, 100], [2250, 1000], 100, 10, 10);
  check('шкала: 10 черт', sc.marks.length === 10);
  check('шкала: крайние черты на месте', sc.marks[0].value === 100 && sc.marks[0].y === 100
    && sc.marks[9].value === 10 && sc.marks[9].y === 1000);
  check('шкала: шаг 100 мм, как в разметке поля 1', sc.marks[1].y - sc.marks[0].y === 100);
  check('шкала: горизонтальный размах', JSON.stringify(sc.x_range) === JSON.stringify([1899, 2250]));
  check('шкала не строится при нулевом шаге', F.makeScale([0, 0], [10, 10], 100, 10, 0) === null);

  // зоны редактора читает судья
  const G = require('../core/judge/geom2d.js');
  const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  check('судья понимает прямоугольник редактора', G.inside(sq(150, 150, 50), G.zoneShape(z1)));
  check('судья понимает круг редактора', G.inside(sq(480, 380, 20), G.zoneShape(z2))
    && G.crosses(sq(540, 390, 20), G.zoneShape(z2)));
  check('судья понимает повёрнутый прямоугольник', G.inside(sq(60, 40, 20), G.zoneShape(z3)));
}

console.log('\n7. Предметы полигона');
{
  const w = F.makeObject('wall', [0, 0], [300, 0], 'P1');
  check('стенка: длина по отрезку, закреплена', w.shape === 'box' && w.size_mm[0] === 300 && w.fixed && w.mass_g === 0);
  check('стенка: центр посередине отрезка', JSON.stringify(w.center) === JSON.stringify([150, 0]));
  const w45 = F.makeObject('wall', [0, 0], [100, 100], 'P2');
  check('стенка: угол по направлению отрезка', w45.angle_deg === 45);
  const b = F.makeObject('box', [100, 100], [300, 200], 'P3');
  check('куб: основание по прямоугольнику, свободен', b.size_mm[0] === 200 && b.size_mm[1] === 100 && !b.fixed);
  const c = F.makeObject('cylinder', [500, 500], [533.5, 500], 'P4');
  check('цилиндр: диаметр вдвое от радиуса', c.shape === 'cylinder' && c.size_mm[0] === 67 && !c.fixed);

  check('след стенки — повёрнутый прямоугольник', F.objectFootprint(w).kind === 'rect_outline_rotated');
  check('след цилиндра — круг', F.objectFootprint(c).r === 33.5);
  check('выбор предмета мышью', F.zoneHit(F.objectFootprint(w), [150, 5]) && !F.zoneHit(F.objectFootprint(w), [150, 40]));
  check('сдвиг предмета', JSON.stringify(F.moveZone(c, 10, -10).center) === JSON.stringify([510, 490]));
  check('код предмета отдельный от зон', F.nextZoneId([w], 'P') === 'P2');

  // поле «Кегельринг-Макро» на диске: предметы должны быть пригодны для физики
  const kg = path.resolve(__dirname, '..', '..', 'fields', 'kegelring-makro', 'field.json');
  if (fs.existsSync(kg)) {
    const f = JSON.parse(fs.readFileSync(kg, 'utf8'));
    check('кегельринг-макро: восемь кеглей', (f.objects || []).length === 8);
    const bad = (f.objects || []).filter((o) => !o.id || !o.shape || !Array.isArray(o.center)
      || !Array.isArray(o.size_mm) || o.size_mm.length !== 3 || o.size_mm.some((v) => !(v > 0)));
    check('кегельринг-макро: у всех предметов есть форма, центр и размер', bad.length === 0, bad.map((o) => o.id).join(', '));
    const out = (f.objects || []).filter((o) => o.center[0] < 0 || o.center[1] < 0
      || o.center[0] > f.size_mm[0] || o.center[1] > f.size_mm[1]);
    check('кегельринг-макро: все кегли внутри поля', out.length === 0, out.map((o) => o.id).join(', '));
  }
}

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
