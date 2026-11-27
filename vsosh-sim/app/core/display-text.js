'use strict';
/**
 * Чтение текста с экрана робота — так судья видит, что вывела программа участника.
 *
 * Распознаётся шрифт, которым по умолчанию пишут Adafruit_SSD1306 / Adafruit_GFX: классический 5 × 8
 * (glcdfont.c), размеры setTextSize 1…4, шаг знака 6 точек на размер. Знак засчитывается, только если его
 * клетка 5 × 8 совпала с образцом точка в точку; рамки, полоски и картинки рядом с текстом не мешают,
 * пока не залезают в клетку знака. Другие шрифты (U8g2, свои таблицы) не распознаются — такие знаки
 * остаются не прочитанными, о чём судья сообщает в протоколе как о несовпадении строки.
 *
 * Номер строки — по сетке шрифта размера 1: строка n занимает точки 8(n−1)…8n−1 по высоте (верх знака
 * округляется до ближайшей восьмёрки). Текст крупного размера относится к строке, где у него верх.
 * Пробелы между словами восстанавливаются по промежуткам: один пробел — шаг знака.
 */
const { GLCD5X7 } = require('./fonts/glcd5x7');

const W = 5, H = 8;
// Печатные знаки ASCII без пробела; остальное в таблице — псевдографика CP437, в ответах не встречается
const CODES = [];
for (let c = 33; c < 127; c++) CODES.push(c);

/** Совпадает ли клетка знака code размера s в точке (x0, y0) с картинкой. */
function matches(px, w, h, code, s, x0, y0) {
  for (let c = 0; c < W; c++) {
    const col = GLCD5X7[code * W + c];
    for (let r = 0; r < H; r++) {
      const want = (col >> r) & 1;
      for (let dy = 0; dy < s; dy++) {
        const y = y0 + r * s + dy;
        if (y < 0 || y >= h) { if (want) return false; continue; }
        for (let dx = 0; dx < s; dx++) {
          const x = x0 + c * s + dx;
          if (x < 0 || x >= w) { if (want) return false; continue; }
          if (px[y * w + x] !== want) return false;
        }
      }
    }
  }
  return true;
}

/** Сколько светящихся точек у знака (для выбора более «полного» совпадения). */
const INK = CODES.reduce((acc, c) => {
  let n = 0;
  for (let i = 0; i < W; i++) for (let v = GLCD5X7[c * W + i]; v; v >>= 1) n += v & 1;
  acc[c] = n; return acc;
}, {});
// Образец знака как число из пяти байтов-столбцов — для быстрого поиска по выборке с картинки
const KEY = new Map();
for (const c of CODES) {
  let k = 0;
  for (let i = 0; i < W; i++) k = k * 256 + GLCD5X7[c * W + i];
  if (!KEY.has(k)) KEY.set(k, c);
}

/** Байт столбца x полосы размера s с верхом y0: точки берутся через s (по одной из каждого блока). */
function colByte(px, w, h, s, x, y0) {
  if (x < 0 || x >= w) return 0;
  let b = 0;
  for (let r = 0; r < H; r++) {
    const y = y0 + r * s;
    if (y >= 0 && y < h && px[y * w + x]) b |= 1 << r;
  }
  return b;
}

/** Пусто ли поле шириной s слева или справа от клетки — у текста между знаками всегда промежуток. */
function clear(px, w, h, s, x0, y0) {
  for (let x = x0; x < x0 + s; x++) {
    if (x < 0 || x >= w) continue;
    for (let y = Math.max(0, y0); y < Math.min(h, y0 + H * s); y++) if (px[y * w + x]) return false;
  }
  return true;
}

/**
 * Прочитать одну полосу текста размера s с верхом y0. Возвращает найденные знаки
 * [{ x, code }] — x левого края клетки.
 */
function readRow(px, w, h, s, y0, ink) {
  const out = [];
  let x = 0;
  while (x < w) {
    // ближайший столбец с непрочитанной точкой в пределах полосы
    let lit = false;
    for (let y = Math.max(0, y0); y < Math.min(h, y0 + H * s) && !lit; y++) lit = ink[y * w + x] === 1;
    if (!lit) { x++; continue; }
    let best = null;
    for (let c = 0; c < W && !best; c++) {        // точка x может быть c-м столбцом знака
      const x0 = x - c * s;
      if (out.length && x0 < out[out.length - 1].x + W * s) break;       // клетки знаков не накладываются
      let k = 0;
      for (let i = 0; i < W; i++) k = k * 256 + colByte(px, w, h, s, x0 + i * s, y0);
      const code = KEY.get(k);
      if (code !== undefined && matches(px, w, h, code, s, x0, y0)
          && clear(px, w, h, s, x0 - s, y0) && clear(px, w, h, s, x0 + W * s, y0)) best = { x: x0, code };
    }
    if (best) { out.push(best); x = best.x + W * s; } else x++;
  }
  return out;
}

/** Склеить знаки полосы в строку с пробелами по промежуткам. */
function joinRow(chars, s) {
  let text = '';
  for (let i = 0; i < chars.length; i++) {
    if (i) {
      const gap = Math.round((chars[i].x - chars[i - 1].x) / (6 * s)) - 1;
      text += ' '.repeat(Math.max(0, gap));
    }
    text += String.fromCharCode(chars[i].code);
  }
  return text;
}

/**
 * Текст на экране. px — по байту на точку (1 — светится), w × h.
 * Возвращает массив строк по сетке размера 1 (для 64 точек — 8 строк, пустые — '').
 */
function readText(px, w = 128, h = 64) {
  let img = px;
  // инверсия (0xA7) или светлый фон — читаем тёмные знаки на светлом
  let litCount = 0;
  for (let i = 0; i < px.length; i++) litCount += px[i];
  if (litCount > px.length / 2) { img = new Uint8Array(px.length); for (let i = 0; i < px.length; i++) img[i] = px[i] ? 0 : 1; }

  const ink = Uint8Array.from(img);            // ещё не объяснённые точки
  const pieces = [];                           // { line, x, s, text }
  for (let guard = 0; guard < h * 2; guard++) {
    let y0 = -1;
    for (let i = 0; i < ink.length; i++) if (ink[i]) { y0 = Math.floor(i / w); break; }
    if (y0 < 0) break;
    let best = null;
    for (let s = 1; s <= 4; s++) {
      for (let top = y0 - H * s + 1; top <= y0; top++) {
        const chars = readRow(img, w, h, s, top, ink);
        if (!chars.length) continue;
        const score = chars.reduce((a, c) => a + INK[c.code] * s * s, 0);
        if (!best || score > best.score) best = { s, top, chars, score };
      }
    }
    if (!best) { ink.fill(0, y0 * w, (y0 + 1) * w); continue; }   // не текст — строку картинки пропускаем
    // объяснённые клетки больше не рассматриваем
    for (const c of best.chars) {
      for (let y = Math.max(0, best.top); y < Math.min(h, best.top + H * best.s); y++)
        for (let x = Math.max(0, c.x); x < Math.min(w, c.x + W * best.s); x++) ink[y * w + x] = 0;
    }
    // знаки одной полосы могут стоять далеко друг от друга — режем на куски по большим промежуткам нет нужды:
    // судья сравнивает строку целиком, пробелы между кусками восстанавливаются по шагу знака
    pieces.push({ line: Math.max(0, Math.round(best.top / 8)), x: best.chars[0].x, s: best.s, chars: best.chars });
  }

  const lines = Array.from({ length: Math.ceil(h / 8) }, () => []);
  for (const p of pieces) if (p.line < lines.length) lines[p.line].push(p);
  return lines.map((ps) => {
    ps.sort((a, b) => a.x - b.x);
    let text = '', endX = null, step = 6;
    for (const p of ps) {
      if (endX !== null) text += ' '.repeat(Math.max(0, Math.round((p.x - endX) / step)));
      text += joinRow(p.chars, p.s);
      step = 6 * p.s;
      endX = p.chars[p.chars.length - 1].x + step;
    }
    return text;
  });
}

module.exports = { readText };
