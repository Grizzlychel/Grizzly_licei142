'use strict';
/**
 * Разметка поля «Кегельринг-Макро» по чертежу организатора.
 * Баннер ввезён редактором из PDF (2006 × 2006 мм); положения кеглей и стартовый квадрат
 * не выдуманы, а измерены по жёлтым меткам самого чертежа.
 *
 * Регламент «Кегельринг: для продолжающих», версия 1.1 от 20.11.2019:
 * ринг — белый круг Ø1,5 м, чёрная ограничительная линия 50 мм, кегля Ø70 × 120 мм
 * массой не более 50 г; на ринге 8 белых кеглей на двух расстояниях от линии,
 * расстановка по жеребьёвке; робот ставится в центр, на очистку ринга 60 с;
 * размер робота не более 200 × 200 мм.
 *
 * Запуск: node tools/fields/kegelring-makro.js   (перезаписывает fields/kegelring-makro/field.json)
 */
const fs = require('fs');
const path = require('path');
const { PNG } = (() => {
  for (const p of ['pngjs', '../../app/node_modules/pngjs', '../../app-win/resources/app/node_modules/pngjs']) {
    try { return require(p); } catch { /* ищем дальше */ }
  }
  throw new Error('не найдена библиотека pngjs (она в зависимостях приложения)');
})();

const ROOT = path.resolve(__dirname, '..', '..');
const DIR = path.join(ROOT, 'fields', 'kegelring-makro');
const KEG_D = 70, KEG_H = 120, KEG_MASS_G = 50;

const png = PNG.sync.read(fs.readFileSync(path.join(DIR, 'field.png')));
const W = png.width, H = png.height;
const at = (x, y) => { const i = (y * W + x) << 2; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
const isBlack = (c) => c[0] < 60 && c[1] < 60 && c[2] < 60;
const isMark = (c) => c[0] > 200 && c[1] > 170 && c[2] < 110;      // жёлтые метки чертежа

/** Чёрные участки вдоль строки или столбца — по ним находим кольцо. */
function runs(fixed, horizontal) {
  const out = []; let s = null;
  const n = horizontal ? W : H;
  for (let i = 0; i < n; i++) {
    const black = isBlack(horizontal ? at(i, fixed) : at(fixed, i));
    if (black && s === null) s = i;
    if (!black && s !== null) { out.push([s, i - 1]); s = null; }
  }
  return out;
}

/** Связные пятна одного цвета: центр и размер каждого. */
function blobs(test, minPixels) {
  const seen = new Uint8Array(W * H), out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (seen[y * W + x] || !test(at(x, y))) continue;
    const stack = [[x, y]]; seen[y * W + x] = 1;
    let n = 0, sx = 0, sy = 0, minx = W, maxx = 0;
    while (stack.length) {
      const [a, b] = stack.pop(); n++; sx += a; sy += b;
      if (a < minx) minx = a; if (a > maxx) maxx = a;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = a + dx, v = b + dy;
        if (u >= 0 && v >= 0 && u < W && v < H && !seen[v * W + u] && test(at(u, v))) { seen[v * W + u] = 1; stack.push([u, v]); }
      }
    }
    if (n >= minPixels) out.push({ n, c: [+(sx / n).toFixed(1), +(sy / n).toFixed(1)], w: maxx - minx + 1 });
  }
  return out;
}

const hz = runs(H >> 1, true), vt = runs(Math.round((runs(H >> 1, true)[0][0] + runs(H >> 1, true)[1][1]) / 2), false);
if (hz.length !== 2 || vt.length !== 2) throw new Error('на баннере не нашлось чёрное кольцо');
const cx = +((hz[0][0] + hz[1][1]) / 2).toFixed(1), cy = +((vt[0][0] + vt[1][1]) / 2).toFixed(1);
const rOuter = +((hz[1][1] - hz[0][0] + 1) / 2).toFixed(1);
const rInner = +((hz[1][0] - hz[0][1] - 1) / 2).toFixed(1);

const marks = blobs(isMark, 200);
const start = marks.find((m) => m.w > 150);                 // центральный квадрат — стартовая зона
const kegs = marks.filter((m) => m !== start)
  .map((m) => ({ ...m, r: Math.hypot(m.c[0] - cx, m.c[1] - cy) }))
  .sort((a, b) => b.r - a.r || Math.atan2(a.c[1] - cy, a.c[0] - cx) - Math.atan2(b.c[1] - cy, b.c[0] - cx));
const outer = kegs.filter((k) => k.r > (rInner + 100) / 2);  // ближний к линии ряд

const zones = [
  { id: 'RING', label: 'ринг', kind: 'circle', center: [cx, cy], r: rInner },
  { id: 'BORDER', label: 'ограничительная линия', kind: 'circle', center: [cx, cy], r: rOuter },
];
if (start) zones.push({ id: 'START', label: 'старт', kind: 'rect',
  rect: [+(start.c[0] - start.w / 2).toFixed(1), +(start.c[1] - start.w / 2).toFixed(1), start.w, start.w] });
kegs.forEach((k, i) => zones.push({ id: 'POS' + (i + 1), label: (i < outer.length ? 'наружный' : 'внутренний') + ' ряд',
  kind: 'circle', center: k.c, r: KEG_D / 2 }));

// по умолчанию кегли стоят в наружном ряду: это одна из разрешённых расстановок,
// жеребьёвку расстановки сделает редактор заданий
const objects = outer.slice(0, 8).map((k, i) => ({
  id: 'K' + (i + 1), shape: 'cylinder', center: k.c, size_mm: [KEG_D, KEG_D, KEG_H],
  angle_deg: 0, fixed: false, mass_g: KEG_MASS_G, friction: 0.4, color: '#ffffff',
}));

// задание с критериями: судья считает по разметке, без программирования
const score = objects.map((o, i) => ({
  points: 1, check: 'object_outside_zone', args: { zone: 'RING', object: o.id },
  text: `кегля ${i + 1} вытолкнута за ограничительную линию`,
}));
score.push({ points: 1, check: 'robot_crosses_zone', args: { zone: 'RING' },
  text: 'робот не покинул ринг целиком' });
const tasks = [{
  n: 1, title: 'Вытолкнуть кегли', time_limit_s: 60,
  text: 'Робот стоит в центре ринга. За 60 секунд вытолкнуть все кегли за ограничительную линию, '
    + 'не выехав за неё целиком.',
  start: { zone: 'START' },
  // расстановка по жребию: восемь кеглей на восемь из отмеченных положений
  lottery: { objects: objects.map((o) => o.id), positions: kegs.map((k, i) => 'POS' + (i + 1)) },
  score,
}];

const f = JSON.parse(fs.readFileSync(path.join(DIR, 'field.json'), 'utf8'));
Object.assign(f, {
  title: 'Кегельринг-Макро',
  short_title: 'Кегельринг-Макро',
  line_width_mm: 50,
  description: `Робот выталкивает из ринга 8 белых кеглей. Белый круг Ø${Math.round(rInner * 2)} мм, `
    + `ограничительная линия 50 мм, кегли Ø${KEG_D} × ${KEG_H} мм. Отмечено ${kegs.length} положений `
    + 'в двух рядах: расстановку определяет жеребьёвка.',
  zones, objects, tasks,
  tour: { judge: 'criteria' },
  generator: 'tools/fields/kegelring-makro.js',
  rules: {
    time_limit_s: 60, kegs: 8, keg_d_mm: KEG_D, keg_h_mm: KEG_H, keg_mass_g_max: KEG_MASS_G,
    robot_max_mm: [200, 200], start: 'строго в центр ринга',
    lottery: 'расстановка кеглей по двум рядам определяется жеребьёвкой',
    source: 'Регламент «Кегельринг: для продолжающих», версия 1.1 от 20.11.2019',
  },
  open_questions: ['Масса кегли в регламенте задана верхней границей: 50 г — оценка'],
});
fs.writeFileSync(path.join(DIR, 'field.json'), JSON.stringify(f, null, 1) + '\n');
console.log(`Кегельринг-Макро: центр (${cx}, ${cy}), белый круг Ø${Math.round(rInner * 2)} мм, `
  + `линия ${Math.round(rOuter - rInner)} мм, положений кеглей ${kegs.length} (наружных ${outer.length}), кеглей ${objects.length}`);
