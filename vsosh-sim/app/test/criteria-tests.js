'use strict';
// Конструктор критериев: каждая проверка считает то, что написано в её названии.
// Запуск: node app/test/criteria-tests.js
const { CHECKS, CHECK_LIST, TaskRun } = require('../core/judge/criteria.js');

let fails = 0;
const check = (name, cond, info = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); if (!cond) fails++; };
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

// поле: квадрат старта, круг-ринг и шкала черт как у поля 1
const field = {
  size_mm: [2500, 1500], line_width_mm: 30,
  zones: [
    { id: 'START', kind: 'rect', rect: [100, 1000, 400, 400] },
    { id: 'RING', kind: 'circle', center: [1250, 750], r: 500 },
  ],
  scale: { marks: [{ value: 10, y: 1000 }, { value: 50, y: 600 }, { value: 70, y: 400 }] },
};

const snap = (o = {}) => ({
  robot: { poly: box(150, 1050, 200, 200), yaw_deg: 0 },
  cargo: [], objects: [], moving: false, display: [], ...o,
});

console.log('1. Робот и зоны');
{
  const run = new TaskRun(field, { score: [] });
  check('робот целиком внутри зоны', CHECKS.robot_in_zone.run(field, snap(), { zone: 'START' }, run));
  check('робот снаружи — не внутри', !CHECKS.robot_in_zone.run(field,
    snap({ robot: { poly: box(600, 100, 200, 200), yaw_deg: 0 } }), { zone: 'START' }, run));
  check('робот касается зоны краем', CHECKS.robot_crosses_zone.run(field,
    snap({ robot: { poly: box(450, 1300, 200, 200), yaw_deg: 0 } }), { zone: 'START' }, run));
  check('неизвестная зона не засчитывается', !CHECKS.robot_in_zone.run(field, snap(), { zone: 'НЕТ' }, run));
}

console.log('\n2. Черты');
{
  const run = new TaskRun(field, { score: [] });
  // черта 70 — это y = 400; «за чертой» значит целиком выше неё
  check('робот целиком за чертой 70', CHECKS.robot_beyond_line.run(field,
    snap({ robot: { poly: box(1000, 200, 150, 150), yaw_deg: 0 } }), { mark: 70 }, run));
  check('робот перед чертой — не за ней', !CHECKS.robot_beyond_line.run(field,
    snap({ robot: { poly: box(1000, 500, 150, 150), yaw_deg: 0 } }), { mark: 70 }, run));
  check('робот пересекает черту 50', CHECKS.robot_crosses_line.run(field,
    snap({ robot: { poly: box(1000, 550, 150, 150), yaw_deg: 0 } }), { mark: 50 }, run));
  const cargo = [{ id: 'g1', poly: box(1000, 560, 100, 80), y_min_mm: 0, y_max_mm: 50 }];
  check('груз пересекает черту 50', CHECKS.cargo_crosses_line.run(field, snap({ cargo }), { mark: 50 }, run));
  check('груз не за чертой 50', !CHECKS.cargo_beyond_line.run(field, snap({ cargo }), { mark: 50 }, run));
}

console.log('\n3. Разворот копится по ходу попытки');
{
  const task = { score: [{ points: 1, check: 'robot_turned', args: { deg: 180 } }] };
  const run = new TaskRun(field, task);
  run.start(snap());
  run.step(snap({ robot: { poly: box(150, 1050, 200, 200), yaw_deg: 90 } }));
  check('на полпути не засчитано', run.result(snap()).score === 0);
  run.step(snap({ robot: { poly: box(150, 1050, 200, 200), yaw_deg: 181 } }));
  check('после разворота засчитано', run.result(snap()).score === 1);
  check('и остаётся засчитанным, даже если робот вернулся',
    run.result(snap({ robot: { poly: box(150, 1050, 200, 200), yaw_deg: 0 } })).score === 1);
}

console.log('\n4. Предметы: кегли за рингом');
{
  const run = new TaskRun(field, { score: [] });
  const inside = { id: 'K1', poly: box(1200, 700, 70, 70), y_min_mm: 0, y_max_mm: 120 };
  const outside = { id: 'K2', poly: box(2000, 100, 70, 70), y_min_mm: 0, y_max_mm: 120 };
  check('кегля в ринге — не вытолкнута', !CHECKS.object_outside_zone.run(field,
    snap({ objects: [inside] }), { zone: 'RING', object: 'K1' }, run));
  check('кегля за рингом — вытолкнута', CHECKS.object_outside_zone.run(field,
    snap({ objects: [outside] }), { zone: 'RING', object: 'K2' }, run));
  check('счёт вытолкнутых предметов', CHECKS.objects_outside_zone_count.run(field,
    snap({ objects: [inside, outside] }), { zone: 'RING', n: 1 }, run));
  check('двух вытолкнутых ещё нет', !CHECKS.objects_outside_zone_count.run(field,
    snap({ objects: [inside, outside] }), { zone: 'RING', n: 2 }, run));
}

console.log('\n5. Задание целиком');
{
  const task = { n: 1, title: 'Груз на черту 50', time_limit_s: 120, score: [
    { points: 1, check: 'cargo_crosses_line', args: { mark: 50 }, text: 'груз на черте 50' },
    { points: 1, check: 'robot_stopped', args: {}, text: 'робот остановился' },
    { points: 1, check: 'robot_touches', args: {}, text: 'робот не касается груза', invert: true },
  ] };
  const run = new TaskRun(field, task);
  const cargo = [{ id: 'g1', poly: box(1000, 560, 100, 80), y_min_mm: 0, y_max_mm: 50 }];
  const r = run.result(snap({ cargo }));
  check('итог считается по всем критериям', r.max === 3 && r.score === 3, `${r.score} из ${r.max}`);
  check('критерий «не касается» засчитан, пока касания нет', r.rows[2].ok);
  // а если робот упёрся в груз — этот балл теряется
  const touch = run.result(snap({ cargo: [{ id: 'g1', poly: box(150, 1050, 200, 200), y_min_mm: 0, y_max_mm: 50 }] }));
  check('при касании груза балл не даётся', touch.rows[2].ok === false);
  check('у критерия есть понятная подпись', r.rows[0].text === 'груз на черте 50');
}

console.log('\n6. Словарь проверок');
{
  check('у каждой проверки есть название и вид', CHECK_LIST.every((c) => c.title && Array.isArray(c.args) && c.at));
  check('все проверки словаря исполнимы', CHECK_LIST.every((c) => typeof CHECKS[c.id].run === 'function'));
  const kinds = new Set(CHECK_LIST.flatMap((c) => c.args));
  check('редактор умеет спросить все виды значений',
    [...kinds].every((k) => ['zone', 'mark', 'cargo', 'object', 'deg', 'n', 'text'].includes(k)), [...kinds].join(', '));
}

console.log('\n7. Задание поля «Кегельринг-Макро» целиком');
{
  const fs = require('fs'), path = require('path');
  const fj = path.resolve(__dirname, '..', '..', 'fields', 'kegelring-makro', 'field.json');
  if (!fs.existsSync(fj)) { console.log('     пропуск: поля нет на диске'); }
  else {
    const kg = JSON.parse(fs.readFileSync(fj, 'utf8'));
    const task = kg.tasks[0];
    check('задание есть и оно с критериями', !!task && Array.isArray(task.score), `${task.score.length} критериев`);
    const ring = kg.zones.find((z) => z.id === 'RING');
    const at = (o, X, Y) => ({ id: o.id, poly: box(X - 35, Y - 35, 70, 70), y_min_mm: 0, y_max_mm: 120 });
    const centre = { poly: box(ring.center[0] - 100, ring.center[1] - 100, 200, 200), yaw_deg: 0 };
    // все кегли на местах, робот в центре: только балл за то, что он в ринге
    let run = new TaskRun(kg, task);
    let r = run.result({ robot: centre, cargo: [], objects: kg.objects.map((o) => at(o, o.center[0], o.center[1])), moving: false });
    check('кегли не тронуты — один балл за робота в ринге', r.score === 1 && r.max === 9, `${r.score} из ${r.max}`);
    // все кегли вытолканы далеко за кайму
    run = new TaskRun(kg, task);
    r = run.result({ robot: centre, cargo: [], objects: kg.objects.map((o, i) => at(o, 40 + i * 10, 40)), moving: false });
    check('все кегли за рингом — полный балл', r.score === 9, `${r.score} из ${r.max}`);
    // робот уехал за кайму целиком: свой балл теряет, кегли остаются засчитанными
    run = new TaskRun(kg, task);
    r = run.result({ robot: { poly: box(20, 20, 150, 150), yaw_deg: 0 }, cargo: [],
      objects: kg.objects.map((o, i) => at(o, 300 + i * 10, 40)), moving: false });
    check('робот вне ринга — балл за ринг не даётся', r.score === 8 && !r.rows[8].ok, `${r.score} из ${r.max}`);
  }
}

console.log('\n8. Жеребьёвка из разметки');
{
  const L = require('../core/judge/lottery.js');
  const task = { lottery: { objects: ['K1', 'K2', 'K3'], positions: ['P1', 'P2', 'P3', 'P4', 'P5'] } };
  const a = L.drawMarkup(task, 42), b = L.drawMarkup(task, 42), c = L.drawMarkup(task, 43);
  check('один seed — один жребий', JSON.stringify(a.places) === JSON.stringify(b.places));
  check('каждому предмету своё положение', new Set(Object.values(a.places)).size === 3);
  check('положения только из списка', Object.values(a.places).every((z) => task.lottery.positions.includes(z)));
  const many = new Set(); for (let s = 1; s <= 40; s++) many.add(JSON.stringify(L.drawMarkup(task, s).places));
  check('разные seed дают разные расстановки', many.size > 10, `${many.size} из 40`);
  check('без описания жребий пуст', Object.keys(L.drawMarkup({}, 1).places).length === 0);
  let err = '';
  try { L.drawMarkup({ lottery: { objects: ['A', 'B'], positions: ['P1'] } }, 1); } catch (e) { err = e.message; }
  check('положений меньше, чем предметов, — понятная ошибка', /положений 1/.test(err), err);
  void c;
  const fs = require('fs'), path = require('path');
  const fj = path.resolve(__dirname, '..', '..', 'fields', 'kegelring-makro', 'field.json');
  if (fs.existsSync(fj)) {
    const kg = JSON.parse(fs.readFileSync(fj, 'utf8'));
    const lot = kg.tasks[0].lottery;
    const zones = new Set(kg.zones.map((z) => z.id)), objs = new Set(kg.objects.map((o) => o.id));
    check('кегельринг-макро: жребий ссылается на существующие предметы и зоны',
      lot.objects.every((o) => objs.has(o)) && lot.positions.every((z) => zones.has(z)),
      `${lot.objects.length} кеглей на ${lot.positions.length} положений`);
  }
}

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
