'use strict';
// Тесты ядра: компиляция через arduino-cli и исполнение на PicoMachine.
// Запуск: node test/run-core-tests.js   (нужен arduino-cli с ядром rp2040)
// Переменные окружения: ARDUINO_CLI — путь к arduino-cli; ARDUINO_EXTRA — доп. аргументы через «;».
const { buildCached, sketch } = require('./fwcache.js');
const { PicoMachine } = require('../core/pico-machine.js');

let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };
const extraArgs = (process.env.ARDUINO_EXTRA || '').split(';').filter(Boolean);

const BLINK = sketch('core_blink');

(async () => {
  const t0 = Date.now();
  const r = await buildCached({ code: BLINK, board: 'pico', configFile: null, extraArgs, title: 'Blink + Serial (ядро)' });
  check('компиляция Blink + Serial для Pico', r.ok, r.ok ? `${r.firmware.length} байт, ${((Date.now() - t0) / 1000).toFixed(1)} с` : r.log.slice(-800));
  if (!r.ok) process.exit(1);

  const m = new PicoMachine({ cpuHz: r.cpuHz });
  m.load(r.firmware);
  const edges = [], lines = [];
  m.on('pin', (n, lv, t) => { if (n === 25) edges.push([lv, t]); });
  m.on('serial', (port, text) => lines.push([port, text.trim(), m.nanos]));
  const w0 = Date.now();
  m.run(4.2e9); // 4,2 с времени эмуляции
  const wall = (Date.now() - w0) / 1000;

  const rises = edges.filter((e) => e[0] === 1).map((e) => e[1]);
  const periods = rises.slice(1).map((t, i) => (t - rises[i]) / 1e6);
  const highs = edges.map((e, i) => e[0] === 0 && i > 0 && edges[i - 1][0] === 1 ? (e[1] - edges[i - 1][1]) / 1e6 : null).filter((x) => x !== null);
  check('светодиод GP25 мигает', rises.length >= 3, `фронтов: ${rises.length}`);
  check('период мигания 1000 мс ±1 %', periods.length > 0 && periods.every((p) => Math.abs(p - 1000) < 10), periods.map((p) => p.toFixed(2)).join(', ') + ' мс');
  check('светится 500 мс ±1 %', highs.length > 0 && highs.every((p) => Math.abs(p - 500) < 5), highs.map((p) => p.toFixed(2)).join(', ') + ' мс');
  const usb = lines.filter((l) => l[0] === 'Serial').map((l) => l[1]);
  check('Serial.println через USB: строки «tick 0», «tick 1», …', usb.length >= 2 && usb[0] === 'tick 0' && usb[1] === 'tick 1', JSON.stringify(usb.slice(0, 4)));
  // Кнопка SB1 «БУБЫ» на GP12: подтяжка к земле на плате, при нажатии — на +3,3 В (нажата — HIGH)
  const BTN = sketch('core_knopka');
  const rb = await buildCached({ code: BTN, board: 'pico', configFile: null, extraArgs, title: 'Кнопка и Serial (ядро)' });
  check('компиляция скетча кнопки', rb.ok, rb.ok ? '' : rb.log.slice(-500));
  const mb = new PicoMachine({ cpuHz: rb.cpuHz }); mb.load(rb.firmware);
  const bl = []; mb.on('serial', (p, t) => bl.push(t.trim()));
  mb.setPin(12, false); mb.run(0.5e9); mb.setPin(12, true); mb.run(0.3e9); mb.setPin(12, false); mb.run(0.3e9);
  // первая строка (BTN 0 сразу после старта) уходит до подключения монитора порта и теряется — как на плате
  check('кнопка SB1: нажатие → BTN 1, отпускание → BTN 0', bl.join(',') === 'BTN 1,BTN 0', JSON.stringify(bl));
  console.log(`     скорость эмуляции: 4,2 с за ${wall.toFixed(1)} с реального времени (${(4.2 / wall * 100).toFixed(0)} % от реального)`);
  console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e.needFixtures ? e.message : e); process.exit(1); });
