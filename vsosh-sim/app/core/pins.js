'use strict';
// Номера выводов из файла распиновки (firmware/pico/robot_pins_*.h) — единый источник для симулятора.
// Понимает числа (18, 0x3C) и ссылки на уже заданные имена (#define SERVO_PIN SERVO_1).
const fs = require('fs');
function parsePins(file) {
  const out = {}, alias = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*#define\s+([A-Z0-9_]+)\s+(0x[0-9a-fA-F]+|\d+|[A-Z_][A-Z0-9_]*)\b/.exec(line);
    if (!m) continue;
    if (/^(0x[0-9a-fA-F]+|\d+)$/.test(m[2])) out[m[1]] = Number(m[2]); else alias[m[1]] = m[2];
  }
  for (const [name, ref] of Object.entries(alias)) {
    let r = ref;
    for (let i = 0; i < 8 && alias[r]; i++) r = alias[r];     // цепочка ссылок
    if (typeof out[r] === 'number') out[name] = out[r];
  }
  return out;
}
module.exports = { parsePins };
