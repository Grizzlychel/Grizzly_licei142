// Переход по коду скетча: где объявлено имя (F12, Ctrl+щелчок, Alt+F12 — подсмотреть) и где оно встречается
// (Shift+F12). Языкового сервера C++ нет, поэтому объявления ищутся по тексту всех вкладок скетча и файла
// распиновки робота: функции, переменные, #define, классы, структуры, перечисления и их значения.
// Комментарии и строки перед поиском закрываются пробелами — номера строк и столбцов не сдвигаются.

/** Текст без комментариев и строковых литералов (той же длины, переводы строк на месте). */
export function maskCode(text) {
  let out = '', i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if (c === '/' && d === '/') { while (i < n && text[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && d === '*') {
      out += '  '; i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) { out += text[i] === '\n' ? '\n' : ' '; i++; }
      if (i < n) { out += '  '; i += 2; }
      continue;
    }
    if (c === '"' || c === "'") {
      out += c; i++;
      while (i < n && text[i] !== c && text[i] !== '\n') { if (text[i] === '\\') { out += ' '; i++; } out += ' '; i++; }
      if (i < n && text[i] === c) { out += c; i++; }
      continue;
    }
    out += c; i++;
  }
  return out;
}

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'return', 'sizeof', 'else', 'do', 'case', 'new', 'delete', 'defined']);
const TYPE = String.raw`(?:(?:const|volatile|static|unsigned|signed|long|short|inline|extern|struct|class|enum)\s+)*[A-Za-z_][\w:]*(?:\s*<[^<>;{}()]*>)?`;

/** Позиция (строка и столбец с 1) по смещению в тексте. */
function posAt(text, offset) {
  let line = 1, last = -1;
  for (let i = 0; i < offset; i++) if (text.charCodeAt(i) === 10) { line++; last = i; }
  return { line, col: offset - last };
}

/**
 * Объявления в одном файле: [{ name, kind, line, col, def }]; def — с телом ({) или со значением,
 * а не только прототип. kind: function | variable | define | type | enumerator | parameter.
 */
export function declarations(text) {
  const src = maskCode(text), out = [];
  const add = (name, kind, offset, def) => {
    if (!name || KEYWORDS.has(name)) return;
    const p = posAt(src, offset);
    out.push({ name, kind, line: p.line, col: p.col, def });
  };
  let m;
  const reDefine = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)/gm;
  while ((m = reDefine.exec(src))) add(m[1], 'define', m.index + m[0].length - m[1].length, true);
  const reType = /\b(class|struct|enum(?:\s+class)?)\s+([A-Za-z_]\w*)\s*(?::[^{;]*)?([{;])/g;
  while ((m = reType.exec(src))) {
    add(m[2], 'type', m.index + m[0].indexOf(m[2], m[1].length), m[3] === '{');
    if (/^enum/.test(m[1]) && m[3] === '{') {                 // значения перечисления
      const end = src.indexOf('}', reType.lastIndex);
      const body = src.slice(reType.lastIndex, end < 0 ? undefined : end), base = reType.lastIndex;
      const reE = /([A-Za-z_]\w*)\s*(?:=[^,}]*)?(?:,|$)/g;
      let e;
      while ((e = reE.exec(body))) { if (e[0] === '') break; add(e[1], 'enumerator', base + e.index, true); }
    }
  }
  // функции: тип имя(параметры) { — определение; …) ; — прототип
  const reFn = new RegExp(String.raw`(?:^|[;{}\n])\s*(${TYPE}[\s*&]+)((?:[A-Za-z_]\w*::)?[A-Za-z_]\w*)\s*\(([^;{}()]*(?:\([^()]*\)[^;{}()]*)*)\)\s*(?:const\s*)?([{;])`, 'g');
  while ((m = reFn.exec(src))) {
    const type = m[1].trim();
    if (KEYWORDS.has(type) || /^(return|else|new|delete|case)\b/.test(type)) continue;
    // «Servo s(9);», «Adafruit_SSD1306 oled(128, 64, &Wire, -1);» — не прототип, а объект с аргументами:
    // в скобках значения (числа, &имя, выражения без типа), а не объявления параметров
    if (m[4] === ';' && m[3].trim() && m[3].split(',').some((q) => !/^\s*[A-Za-z_][\w:<>]*[\s*&]+[\s*&]*[A-Za-z_]?\w*\s*(?:\[[^\]]*\])?\s*(?:=.*)?$/.test(q) && !/^\s*(void|[A-Za-z_][\w:<>]*\s*[*&]*)\s*$/.test(q))) {
      reFn.lastIndex = m.index + 1; continue;
    }
    const full = m[2], name = full.split('::').pop();
    const at = m.index + m[0].indexOf(full) + full.length - name.length;
    add(name, 'function', at, m[4] === '{');
    if (m[4] === '{') {                                          // параметры определения — тоже объявления
      let off = m.index + m[0].indexOf('(', m[0].indexOf(full) + full.length) + 1;
      for (const part of m[3].split(',')) {
        const decl = part.replace(/=.*$/s, '');
        const q = /([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*$/.exec(decl);
        if (q && /[\w*&]\s*[*&\s]\s*[A-Za-z_]\w*\s*(?:\[[^\]]*\])?\s*$/.test(decl.trim()) && q[1] !== 'void') add(q[1], 'parameter', off + q.index, true);
        off += part.length + 1;
      }
    }
    reFn.lastIndex = m.index + m[0].length - 1;
  }
  // переменные: тип имя [= …] [, имя2 …] ;   (и в заголовке for)
  const reVar = new RegExp(String.raw`(?:^|[;{}(\n])\s*(${TYPE}[\s*&]+)([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*(=|;|,|\(|\{)`, 'g');
  while ((m = reVar.exec(src))) {
    const type = m[1].trim();
    if (KEYWORDS.has(type) || /^(return|else|new|delete|case|goto|using|typedef|template|public|private|protected)\b/.test(type)) { reVar.lastIndex = m.index + 1; continue; }
    if (/^(class|struct|enum)$/.test(type) || /\b(class|struct|enum)$/.test(type)) { reVar.lastIndex = m.index + 1; continue; }
    // после «(» объявление бывает только в заголовке for; иначе это аргументы вызова: drive(dir * pwm, …)
    if (/^\s*\(/.test(m[0]) && !/\bfor\s*$/.test(src.slice(Math.max(0, m.index - 8), m.index + m[0].indexOf('(')))) { reVar.lastIndex = m.index + 1; continue; }
    const name = m[2];
    const at = m.index + m[0].lastIndexOf(name, m[0].length - m[4].length);
    // «тип имя(» — это функция (её нашли выше) или объект с аргументами конструктора: Servo s(…); Adafruit_SSD1306 oled(…);
    if (m[4] === '(') {
      const close = src.indexOf(')', reVar.lastIndex), after = src.slice(close + 1).match(/^\s*([;{])/);
      if (!after || after[1] !== ';' || out.some((d) => d.kind === 'function' && d.name === name && d.line === posAt(src, at).line)) { reVar.lastIndex = m.index + 1; continue; }
    }
    const p0 = posAt(src, at);
    if (!out.some((d) => d.name === name && d.line === p0.line && d.col === p0.col)) add(name, 'variable', at, true);
    // «int a = 0, b = 1;» — остальные имена того же объявления (до ; на верхнем уровне скобок)
    if ((m[4] === '=' || m[4] === ',' || m[4] === '[') && !/^\s*\(/.test(m[0])) {   // не параметры функции
      let depth = 0, k = reVar.lastIndex - 1;
      const stop = src.length;
      for (; k < stop; k++) {
        const ch = src[k];
        if (ch === '(' || ch === '{' || ch === '[') depth++;
        else if (ch === ')' || ch === '}' || ch === ']') { if (depth === 0) break; depth--; }
        else if (ch === ';' && depth === 0) break;
        else if (ch === ',' && depth === 0) {
          const nm = /^\s*[*&]*\s*([A-Za-z_]\w*)/.exec(src.slice(k + 1, k + 80));
          if (nm) add(nm[1], 'variable', k + 1 + nm[0].length - nm[1].length, true);
        }
      }
    }
    reVar.lastIndex = m.index + m[0].length - 1;
  }
  return out;
}

/** Все вхождения имени целым словом (вне комментариев и строк): [{ line, col }]. */
export function occurrences(text, name) {
  const src = maskCode(text), out = [];
  const re = new RegExp(String.raw`(?<![\w])${name.replace(/[^\w]/g, '')}(?![\w])`, 'g');
  let m;
  while ((m = re.exec(src))) { const p = posAt(src, m.index); out.push(p); }
  return out;
}

/**
 * Куда вести по F12: files — [{ name, text }], from — { file, line } (откуда спрашивают; ближайшее объявление
 * выше по тому же файлу выигрывает у одноимённого в другой функции). Возвращает список мест, лучшие — первыми:
 * определения раньше прототипов, свой файл раньше чужого.
 */
export function findDefinitions(files, word, from = {}) {
  const all = [];
  for (const f of files) for (const d of declarations(f.text)) if (d.name === word) all.push({ ...d, file: f.name });
  if (!all.length) return [];
  const score = (d) => {
    let s = 0;
    if (d.def) s += 4;
    if (d.kind === 'function' || d.kind === 'define' || d.kind === 'type') s += 2;
    if (d.file === from.file) { s += 2; if (d.line <= (from.line || 0)) s += 1 + d.line / 1e5; }
    return s;
  };
  // локальные (параметры) — только из своего файла и выше по тексту
  const ok = all.filter((d) => d.kind !== 'parameter' || (d.file === from.file && d.line <= (from.line || Infinity)));
  return (ok.length ? ok : all).sort((a, b) => score(b) - score(a));
}
