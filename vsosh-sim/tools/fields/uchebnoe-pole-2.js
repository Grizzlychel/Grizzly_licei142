'use strict';
/**
 * «Учебное поле 2» — вторая часть занятий с «БУБОЙ» (занятия 7–10), ближе к задачам тура:
 * счёт черт и ответ на экране, толкание груза в гараж, поиск кубика по жребию дальномером,
 * сбить кеглю хватом. Баннер 3000 × 1600 мм (1 пиксель = 1 мм), разметка и критерии — как в редакторе поля.
 *
 * Полосы (X вправо, Y вниз, мм):
 *   верх   — СТАРТ 7, пять поперечных черт, ФИНИШ 7 (занятие 7);
 *   середина — СТАРТ 9 и коридор, над ним ряд с тремя местами для кубика (жребий) и чёрная граница ряда (занятие 9);
 *   низ    — СТАРТ 8, кубик и ГАРАЖ (занятие 8); правее — СТАРТ 10 и кегля в кружке (занятие 10).
 *
 * Запуск: node tools/fields/uchebnoe-pole-2.js   (перезаписывает fields/uchebnoe-pole-2/field.png и field.json)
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
const DIR = path.join(ROOT, 'fields', 'uchebnoe-pole-2');
const W = 3000, H = 1600, LINE = 30;

// ---------- геометрия ----------
// занятие 7: черты поперёк пути
const START7 = [100, 50, 350, 350];
const STRIPES_X = [700, 900, 1100, 1300, 1500];
const STRIPE_Y = [75, 375];
const FINISH7 = [1700, 25, 400, 400];
// занятие 9: коридор и ряд с местами для кубика
const START9 = [100, 725, 350, 350];
const ROW9 = [650, 545, 1500, 120];                  // ряд, где стоит кубик; над ним — чёрная граница
const ROW9_LINE_Y = ROW9[1] - LINE / 2 - 1;          // середина чёрной границы ряда
const P9 = [950, 1350, 1750].map((x) => [x, ROW9[1] + ROW9[3] / 2]);
// занятие 8: гараж
const START8 = [100, 1125, 350, 350];
const CUBE8 = [750, 1300];
const GARAGE = [1250, 1170, 260, 260];
// занятие 10: кегля в кружке
const START10 = [1900, 1125, 350, 350];
const KEG = [2075 + 130 + 150, 1300];                 // после подъезда на 130 мм — прямо перед роботом, в 150 мм от центра
const KEGZONE = { c: KEG, r: 70 };

// ---------- баннер ----------
const png = new PNG({ width: W, height: H });
png.data.fill(255);
const put = (x, y, c) => {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) << 2; png.data[i] = c[0]; png.data[i + 1] = c[1]; png.data[i + 2] = c[2]; png.data[i + 3] = 255;
};
const fillRect = (x, y, w, h, c) => { for (let j = Math.round(y); j < Math.round(y + h); j++) for (let i = Math.round(x); i < Math.round(x + w); i++) put(i, j, c); };
const frame = (r, c, t = 6) => { const [x, y, w, h] = r; fillRect(x, y, w, t, c); fillRect(x, y + h - t, w, t, c); fillRect(x, y, t, h, c); fillRect(x + w - t, y, t, h, c); };
const ring = (c, r, col, t = 6) => { for (let y = c[1] - r - t; y <= c[1] + r + t; y++) for (let x = c[0] - r - t; x <= c[0] + r + t; x++) { const d = Math.hypot(x - c[0], y - c[1]); if (d >= r - t && d <= r) put(x, y, col); } };
const BLACK = [20, 20, 20];
const TINT = { start: [214, 238, 214], finish: [212, 226, 250], stop: [250, 238, 196] };
const EDGE = { start: [120, 170, 120], finish: [110, 140, 200], stop: [200, 170, 80] };
const zoneArt = (r, k) => { fillRect(...r, TINT[k]); frame(r, EDGE[k]); };

zoneArt(START7, 'start'); zoneArt(FINISH7, 'finish');
for (const x of STRIPES_X) fillRect(x - LINE / 2, STRIPE_Y[0], LINE, STRIPE_Y[1] - STRIPE_Y[0], BLACK);
zoneArt(START9, 'start'); zoneArt(ROW9, 'stop');
fillRect(ROW9[0], ROW9_LINE_Y - LINE / 2, ROW9[2], LINE, BLACK);
zoneArt(START8, 'start'); zoneArt(GARAGE, 'finish');
zoneArt(START10, 'start');
ring(KEGZONE.c, KEGZONE.r, EDGE.stop);
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, 'field.png'), PNG.sync.write(png));

// ---------- разметка и занятия ----------
const rect = (id, label, r) => ({ id, label, kind: 'rect', rect: r.map((v) => Math.round(v * 10) / 10) });
const sk = (n, kind) => `${kind}/zanyatie-${n}.ino`;
const tasks = [
  {
    n: 7, title: 'Сосчитай черты', time_limit_s: 40, start: { zone: 'START7', yaw_deg: 0 },
    text: 'Проехать прямо до синего квадрата ФИНИШ 7 и по дороге сосчитать чёрные черты под роботом. Остановиться в финише и вывести число черт в первой строке экрана.',
    lesson: {
      level: 3, goal: 'счёт событий датчиком линии, гистерезис, ответ на экране',
      hints: [
        'Черта — это переход «белое → чёрное» под датчиком: считайте, когда analogRead(LINE_L) стал больше 600, а до этого был меньше 300.',
        'Два порога (гистерезис) нужны, чтобы край черты не посчитался дважды: пока не вернулись на белое, новую черту не считать.',
        'Ответ — после остановки: oled.setCursor(0, 0); oled.print(count); oled.display(). Путь до середины финиша — 1625 мм.',
      ],
      sketch: sk(7, 'zagotovki'), solution: sk(7, 'resheniya'),
    },
    score: [
      { points: 2, check: 'display_line', args: { n: 1, text: String(STRIPES_X.length) }, text: `на экране — число черт (${STRIPES_X.length})` },
      { points: 1, check: 'robot_in_zone', args: { zone: 'FINISH7' }, text: 'робот целиком в квадрате ФИНИШ 7' },
    ],
  },
  {
    n: 8, title: 'Кубик в гараж', time_limit_s: 40, start: { zone: 'START8', yaw_deg: 0 },
    text: 'Впереди лежит кубик. Затолкать его целиком в синий квадрат ГАРАЖ и остановиться.',
    lesson: {
      level: 3, goal: 'толкание предмета на точное расстояние',
      hints: [
        'Кубик со стороной 60 мм лежит в 475 мм от середины старта, середина гаража — в 1105 мм.',
        'Перед роботом кубик едет вместе с ним: робот должен проехать столько, чтобы кубик встал в середину гаража.',
        'Толкайте медленно (ШИМ 120–150) и тормозите: на большой скорости кубик проскальзывает дальше.',
      ],
      sketch: sk(8, 'zagotovki'), solution: sk(8, 'resheniya'),
    },
    score: [
      { points: 2, check: 'object_in_zone', args: { zone: 'GARAGE', object: 'CUBE8' }, text: 'кубик целиком в гараже' },
      { points: 1, check: 'robot_stopped', args: {}, text: 'робот остановился' },
    ],
  },
  {
    n: 9, title: 'Найди кубик', time_limit_s: 60, start: { zone: 'START9', yaw_deg: 0 },
    text: 'В ряду слева от коридора по жребию стоит один кубик. Ехать вдоль ряда, найти кубик левым дальномером HC-SR04, повернуть к нему и вытолкнуть его за чёрную границу ряда.',
    lesson: {
      level: 4, goal: 'жребий, поиск дальномером на ходу, поворот на 90°, толкание',
      hints: [
        'HC-SR04 на левом боку: импульс TRIG 10 мкс, затем pulseIn(US_ECHO, HIGH, 30000); расстояние в мм = время · 343 / 2000. Без препятствия — 0 или около 5 м.',
        'Кубик примерно в 13 см от дальномера, пустое место — дальше 30 см. Как только расстояние меньше 250 мм, тормозите: дальномер стоит почти напротив центра робота.',
        'Поворот влево на 90° на месте: путь колеса π · 173,8 / 4 ≈ 137 мм. Потом прямо около 300 мм — кубик уедет за границу ряда.',
      ],
      sketch: sk(9, 'zagotovki'), solution: sk(9, 'resheniya'),
    },
    lottery: { objects: ['CUBE9'], positions: ['P1', 'P2', 'P3'] },
    score: [
      { points: 2, check: 'object_outside_zone', args: { zone: 'ROW9', object: 'CUBE9' }, text: 'кубик вытолкнут из ряда' },
      { points: 1, check: 'robot_stopped', args: {}, text: 'робот остановился' },
    ],
  },
  {
    n: 10, title: 'Сбей кеглю хватом', time_limit_s: 30, start: { zone: 'START10', yaw_deg: 0 },
    text: 'Подъехать к кегле так, чтобы не задеть её корпусом, и сбить её из кружка поворотом хвата.',
    lesson: {
      level: 3, goal: 'сервопривод, библиотека Servo, согласование езды и хвата',
      hints: [
        'Подключите <Servo.h>: Servo s; s.attach(SERVO_PIN, 500, 2500); — тогда write(0…180) даёт полный размах.',
        'На старте держите хват в нейтрали: s.write(90). Подъехать на 130 мм по энкодеру и остановиться.',
        'Хват стоит на левой балке: на 90° он лежит поперёк робота, на 180° смотрит вперёд. Поворот 90° → 180° проходит перед роботом и сбивает кеглю. MG996R поворачивается на 60° за 0,19 с — подождите полсекунды.',
      ],
      sketch: sk(10, 'zagotovki'), solution: sk(10, 'resheniya'),
    },
    score: [
      { points: 2, check: 'object_outside_zone', args: { zone: 'KEGZONE', object: 'KEG' }, text: 'кегля выбита из кружка' },
      { points: 1, check: 'robot_stopped', args: {}, text: 'робот остановился' },
    ],
  },
];

const field = {
  units: 'mm', origin: 'левый верхний угол баннера, ось X вправо, ось Y вниз', size_mm: [W, H],
  texture: 'field.png', texture_px_per_mm: 1, line_width_mm: LINE,
  id: 'uchebnoe-pole-2', title: 'Учебное поле 2', short_title: 'Учебное поле 2',
  description: 'Занятия 7–10 с роботом «БУБА», ближе к задачам тура: счёт черт и ответ на экране, кубик в гараж, поиск кубика по жребию дальномером, кегля хватом. У каждого занятия — подсказки, заготовка скетча и проверка судьёй.',
  source: 'tools/fields/uchebnoe-pole-2.js',
  start: { zone: 'START7', yaw_deg: 0 },
  zones: [
    rect('START7', 'старт 7', START7), rect('FINISH7', 'финиш 7', FINISH7),
    rect('START9', 'старт 9', START9), rect('ROW9', 'ряд с кубиком', ROW9),
    ...P9.map((p, i) => ({ id: `P${i + 1}`, label: `место кубика ${i + 1}`, kind: 'circle', center: p, r: 30 })),
    rect('START8', 'старт 8', START8), rect('GARAGE', 'гараж', GARAGE),
    rect('START10', 'старт 10', START10), { id: 'KEGZONE', label: 'кружок кегли', kind: 'circle', center: KEGZONE.c, r: KEGZONE.r },
  ],
  objects: [
    { id: 'CUBE8', shape: 'box', center: CUBE8, size_mm: [60, 60, 60], angle_deg: 0, fixed: false, mass_g: 60, friction: 0.4, color: '#e0a030' },
    { id: 'CUBE9', shape: 'box', center: P9[0], size_mm: [60, 60, 60], angle_deg: 0, fixed: false, mass_g: 60, friction: 0.4, color: '#e05050' },
    { id: 'KEG', shape: 'cylinder', center: KEG, size_mm: [66, 66, 115], angle_deg: 0, fixed: false, mass_g: 50, friction: 0.4, color: '#ffffff' },
  ],
  tour: { judge: 'criteria', lessons: true },
  tasks,
  generator: 'node tools/fields/uchebnoe-pole-2.js',
};
fs.writeFileSync(path.join(DIR, 'field.json'), JSON.stringify(field, null, 2) + '\n');
console.log(`fields/uchebnoe-pole-2: баннер ${W} × ${H}, занятий ${tasks.length}`);
