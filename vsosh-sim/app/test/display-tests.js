'use strict';
// Дисплей SSD1306 без прошивки: байты шины I²C, какими их шлют библиотеки Adafruit SSD1306 и U8g2.
// Запуск: node app/test/display-tests.js
const { Ssd1306 } = require('../core/ssd1306.js');

let fails = 0;
function check(name, ok, info = '') { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!ok) fails++; }
/** Одна передача: адрес уже принят, дальше байты. */
const send = (d, bytes) => { d.start(); for (const b of bytes) d.write(b); };
const lit = (f) => f.px.reduce((n, v) => n + v, 0);
const at = (f, x, y) => f.px[y * f.w + x];

console.log('1. После подачи питания');
{
  const d = new Ssd1306();
  const f = d.frame();
  check('экран погашен, размер 128 × 64', !f.on && f.w === 128 && f.h === 64 && lit(f) === 0);
  check('байт состояния: экран погашен', d.read() === 0x40);
}

console.log('\n2. Вывод сплошным потоком (Adafruit SSD1306)');
{
  const d = new Ssd1306();
  // инициализация библиотеки: команды одной передачей после управляющего байта 0x00
  send(d, [0x00, 0xae, 0xd5, 0x80, 0xa8, 0x3f, 0xd3, 0x00, 0x40, 0x8d, 0x14, 0x20, 0x00, 0xa1, 0xc8,
    0xda, 0x12, 0x81, 0xcf, 0xd9, 0xf1, 0xdb, 0x40, 0xa4, 0xa6, 0x2e, 0xaf]);
  check('после инициализации экран включён и пуст', d.frame().on && lit(d.frame()) === 0 && d.read() === 0x00);
  // display(): окно на весь экран, затем 1024 байта порциями
  const buf = new Uint8Array(1024);
  const dot = (x, y) => { buf[(y >> 3) * 128 + x] |= 1 << (y & 7); };
  dot(0, 0); dot(127, 0); dot(5, 9); dot(127, 63);
  for (let x = 20; x < 40; x++) dot(x, 30);
  send(d, [0x00, 0x22, 0x00, 0xff, 0x21, 0x00, 0x7f]);
  for (let i = 0; i < 1024; i += 31) send(d, [0x40, ...buf.slice(i, i + 31)]);
  const f = d.frame();
  check('точки стоят там, куда их поставила программа', at(f, 0, 0) && at(f, 127, 0) && at(f, 5, 9) && at(f, 127, 63) && at(f, 30, 30) === 1 && lit(f) === 24,
    `светится ${lit(f)} точек`);
  check('после вывода кадр не считается изменённым', d.dirty === false);
  send(d, [0x00, 0xa7]);
  check('инверсия: светятся все остальные точки', lit(d.frame()) === 128 * 64 - 24);
  send(d, [0x00, 0xa6, 0xae]);
  check('команда «выключить»: экран тёмный', !d.frame().on && lit(d.frame()) === 0);
}

console.log('\n3. Вывод по страницам (U8g2)');
{
  const d = new Ssd1306();
  send(d, [0x00, 0xae, 0x20, 0x02, 0xa1, 0xc8, 0xaf]);
  // страница 2, столбец 100: три байта подряд — каждая команда со своим управляющим байтом 0x80
  send(d, [0x80, 0xb2, 0x80, 0x04, 0x80, 0x16, 0x40, 0xff, 0x01, 0x80]);
  const f = d.frame();
  const col = (x) => { let s = ''; for (let y = 16; y < 24; y++) s += at(f, x, y); return s; };
  check('байты легли в страницу 2 со столбца 100', col(100) === '11111111' && col(101) === '10000000' && col(102) === '00000001' && lit(f) === 10,
    `${col(100)} ${col(101)} ${col(102)}`);
}

console.log('\n4. Ориентация');
{
  const d = new Ssd1306();
  send(d, [0x00, 0xaf]);                         // без команд 0xA1 и 0xC8
  send(d, [0x80, 0xb0, 0x80, 0x00, 0x80, 0x10, 0x40, 0x01]);
  const f = d.frame();
  check('без команд разворота картинка отражена — как на настоящем модуле', at(f, 127, 63) === 1 && at(f, 0, 0) === 0);
}

console.log('\n5. Судья читает текст с экрана (шрифт Adafruit GFX)');
{
  const { readText } = require('../core/display-text.js');
  const { GLCD5X7 } = require('../core/fonts/glcd5x7.js');
  // Так рисует Adafruit_GFX::drawChar: столбцы знака, шаг 6 × размер, младший бит сверху
  const buf = new Uint8Array(1024);
  const dot = (x, y) => { if (x >= 0 && x < 128 && y >= 0 && y < 64) buf[(y >> 3) * 128 + x] |= 1 << (y & 7); };
  const print = (x, y, str, s = 1) => {
    for (const ch of str) {
      const c = ch.charCodeAt(0);
      for (let i = 0; i < 5; i++) for (let r = 0; r < 8; r++)
        if ((GLCD5X7[c * 5 + i] >> r) & 1) for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) dot(x + i * s + a, y + r * s + b);
      x += 6 * s;
    }
  };
  const show = (d) => { send(d, [0x00, 0x21, 0, 127, 0x22, 0, 7]); for (let i = 0; i < 1024; i += 16) send(d, [0x40, ...buf.slice(i, i + 16)]); };
  const init = [0x00, 0xae, 0x20, 0x00, 0xa1, 0xc8, 0xa8, 0x3f, 0x8d, 0x14, 0xaf];

  // ответ второго дня: строки 1, 3, 5 (setCursor(0, 0 / 16 / 32))
  print(0, 0, '3,5,8'); print(0, 16, '1,2,9'); print(0, 32, '12345'); print(0, 48, 'Sum: 7  ok');
  for (let x = 100; x < 128; x++) { dot(x, 20); dot(x, 40); }          // рамка рядом с текстом
  for (let y = 20; y <= 40; y++) { dot(100, y); dot(127, y); }
  const d = new Ssd1306(); send(d, init); show(d);
  const lines = readText(d.pixels(), d.w, d.h);
  check('строки 1, 3, 5, 7 прочитаны, рамка не мешает', lines[0] === '3,5,8' && lines[2] === '1,2,9' && lines[4] === '12345'
    && lines[6] === 'Sum: 7  ok' && lines[1] === '' && lines.length === 8, JSON.stringify(lines));

  buf.fill(0); print(10, 3, 'Hi', 2); print(0, 40, 'gpy_x'); show(d);
  const big = readText(d.pixels(), d.w, d.h);
  check('крупный текст (размер 2) и знаки с хвостиками', big[0] === 'Hi' && big[5] === 'gpy_x', JSON.stringify(big));

  send(d, [0x00, 0xa7]);                        // инверсия — тёмные знаки на светлом
  check('инверсия экрана не мешает чтению', readText(d.pixels(), d.w, d.h)[5] === 'gpy_x');
  buf.fill(0); for (let i = 0; i < 64; i++) { dot(i, i); dot(127 - i, i); } send(d, [0x00, 0xa6]); show(d);
  check('картинка без текста — пустые строки', readText(d.pixels(), d.w, d.h).every((l) => l === ''));
  const v = d.version; send(d, [0x40, 0x00]);
  check('счётчик изменений растёт при записи', d.version > v);
}

console.log('\n6. Адресные светодиоды SK6812 (сигнал на выводе GP22)');
{
  const { Ws2812Chain } = require('../core/ws2812.js');
  // Кадр так, как его даёт PIO-программа Adafruit NeoPixel: бит 1,25 мкс, «0» — 0,25 мкс, «1» — 0,875 мкс
  const send = (ch, t, grbList, hi0 = 250, hi1 = 875) => {
    for (const [g, r, b] of grbList) for (const byte of [g, r, b]) for (let k = 7; k >= 0; k--) {
      const one = (byte >> k) & 1; ch.edge(1, t); ch.edge(0, t + (one ? hi1 : hi0)); t += 1250;
    }
    return t;
  };
  const ch = new Ws2812Chain(8);
  let t = send(ch, 1000, [[0, 255, 0], [10, 0, 0], [0, 0, 7]]);    // красный, зелёный 10, синий 7
  check('до паузы цвета не меняются', ch.colors[0].join() === '0,0,0' && ch.frames === 0);
  ch.poll(t + 60000);
  check('после паузы 50 мкс — первые три светодиода', ch.colors[0].join() === '255,0,0' && ch.colors[1].join() === '0,10,0'
    && ch.colors[2].join() === '0,0,7' && ch.colors[3].join() === '0,0,0' && ch.version === 1, JSON.stringify(ch.colors.slice(0, 4)));
  t = send(ch, t + 100000, Array.from({ length: 10 }, (_, i) => [i, i, i]), 400, 800);       // тайминги WS2812, 10 слов
  ch.poll(t + 60000);
  check('тайминги WS2812 тоже читаются, лишние слова уходят дальше по цепочке', ch.colors[7].join() === '7,7,7' && ch.colors[0].join() === '0,0,0');
  const v = ch.version; t = send(ch, t + 100000, Array.from({ length: 8 }, (_, i) => [i, i, i]), 400, 800); ch.poll(t + 60000);
  check('тот же кадр не считается изменением', ch.version === v && ch.frames === 3);
}

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
