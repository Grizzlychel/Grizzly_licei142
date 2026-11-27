'use strict';
/**
 * Тесты судьи практического тура: геометрия проекций, жеребьёвка, критерии дней 1 и 2,
 * машина состояний режима «Тур». Запуск: node app/test/judge-tests.js
 * Прошивка и arduino-cli не нужны — проверяется только логика судейства.
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const G = require('../core/judge/geom2d.js');
const B = require('../core/judge/bodies.js');
const L = require('../core/judge/lottery.js');
const { Day1Judge } = require('../core/judge/scoring-day1.js');
const { Day2Judge } = require('../core/judge/scoring-day2.js');
const { Tour } = require('../core/judge/tour.js');

let fails = 0;
const check = (name, ok, info = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
};

const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const f1 = rd('fields/zakl-2026-day1/field.json');
const f2 = rd('fields/zakl-2026-day2/field.json');
const geo = rd('robots/factory/robot-buba-2627.json').geometry;

const sceneOf = (f, X, Y) => ({ x: (X - f.size_mm[0] / 2) / 1000, z: (Y - f.size_mm[1] / 2) / 1000 });
function robotAt(f, X, Y, yaw = 0) {
  const s = sceneOf(f, X, Y);
  return { poly: B.chassisCorners(f, geo, s.x, s.z, yaw), yaw_deg: (yaw * 180) / Math.PI };
}
function cargoAt(f, id, X, Y, bottomMm = 0, size = [166, 106, 50]) {
  const s = sceneOf(f, X, Y);
  return B.cargoBody(f, { id, p: [s.x, (bottomMm + size[2] / 2) / 1000, s.z], q: [0, 0, 0, 1] }, { size_mm: size });
}
const zone = (f, id) => G.zoneShape((f.zones || []).find((z) => z.id === id));

/* ---------- 1. Геометрия ---------- */
console.log('\n1. Геометрия проекций');
{
  const sq = G.aabbPoly([0, 0, 100, 100]);
  check('проекция целиком внутри квадрата', G.inside(G.aabbPoly([10, 10, 50, 50]), { kind: 'poly', pts: sq }));
  check('проекция выходит за квадрат — не внутри', !G.inside(G.aabbPoly([60, 10, 60, 50]), { kind: 'poly', pts: sq }));
  check('проекция пересекает квадрат', G.crosses(G.aabbPoly([90, 10, 60, 50]), { kind: 'poly', pts: sq }));
  check('проекция не касается квадрата', !G.crosses(G.aabbPoly([200, 10, 60, 50]), { kind: 'poly', pts: sq }));
  check('проекция внутри круга', G.inside(G.aabbPoly([-10, -10, 20, 20]), { kind: 'circle', center: [0, 0], r: 50 }));
  check('проекция пересекает круг краем', G.crosses(G.aabbPoly([45, -10, 20, 20]), { kind: 'circle', center: [0, 0], r: 50 }));
  const v = G.vsLine(G.aabbPoly([0, 500, 100, 100]), 400, 15);
  check('проекция целиком перед чертой', v.before && !v.beyond && !v.crosses, JSON.stringify(v));
  check('проекция пересекает черту', G.vsLine(G.aabbPoly([0, 380, 100, 100]), 400, 15).crosses);
  check('проекция целиком за чертой', G.vsLine(G.aabbPoly([0, 100, 100, 100]), 400, 15).beyond);
  check('черта 70 на y = 400 по разметке поля', G.markY(f1, 70) === 400, `${G.markY(f1, 70)}`);
}

/* ---------- 2. Проекции тел ---------- */
console.log('\n2. Проекции робота и грузов');
{
  const r = robotAt(f1, 1250, 750);
  const xs = r.poly.map((p) => p[0]), ys = r.poly.map((p) => p[1]);
  check(`корпус робота ${geo.length_mm} × ${geo.width_mm} мм в точке поля`,
    Math.abs(Math.max(...xs) - Math.min(...xs) - geo.length_mm) < 0.01 && Math.abs(Math.max(...ys) - Math.min(...ys) - geo.width_mm) < 0.01,
    `${(Math.max(...xs) - Math.min(...xs)).toFixed(1)} × ${(Math.max(...ys) - Math.min(...ys)).toFixed(1)} мм`);
  const rw = B.robotFootprint(f1, geo, { x: 0, z: 0, yaw: 0 }, [{ r: 0.00125, pts: [{ x: 0.2, y: 0.08, z: 0 }] }]);
  check('проволока входит в проекцию робота', Math.max(...rw.map((p) => p[0])) > 1250 + 100, `${Math.max(...rw.map((p) => p[0])).toFixed(1)} мм`);
  const c = cargoAt(f1, 'c', 500, 500, 0);
  check('груз касается робота — видно по проекциям', B.robotTouches(robotAt(f1, 500 - 105 - 83 + 2, 500).poly, c) && !B.robotTouches(robotAt(f1, 200, 500).poly, c));
}

/* ---------- 3. Жеребьёвка ---------- */
console.log('\n3. Жеребьёвка');
{
  check('жребий воспроизводим по seed', JSON.stringify(L.drawDay1(10, 123)) === JSON.stringify(L.drawDay1(10, 123)));
  let ok3 = true, ok8 = true, okU = true;
  for (let s = 1; s < 300; s++) {
    const a = L.drawDay1(3, s); if (!(a.cards[0] >= 1 && a.cards[0] <= 3)) ok3 = false;
    const b = L.drawDay1(10, s);
    if (b.cards.length !== 4 || b.cards.some((c) => c < 1 || c > 8)) ok8 = false;
    if (new Set(b.cards).size !== 4) okU = false;
  }
  check('задачи 3 и 4: карточка 1…3', ok3);
  check('задача 10: четыре карточки 1…8', ok8);
  check('задача 10: карточки различны', okU);
  let okD = true;
  for (let s = 1; s < 300; s++) {
    const d = L.drawDay2(s);
    if (d.hypothesis_only.length !== 3 || d.with_discovery.length !== 3 || d.empty.length !== 3) okD = false;
    if (new Set([...d.hypothesis_only, ...d.with_discovery, ...d.empty]).size !== 9) okD = false;
    if (d.targets.length !== 6) okD = false;
    if (L.checksumOf(d.digits) !== d.checksum) okD = false;
    if (JSON.stringify(L.digitsOf(d.checksum)) !== JSON.stringify(d.digits)) okD = false;
  }
  check('день 2: 3 + 3 + 3 города, 6 целевых, контрольная сумма сходится', okD);
  const d7 = L.drawDay2(7);
  check('контрольная сумма — троичное число, город 1 — младший разряд',
    d7.checksum === d7.digits.reduce((a, v, i) => a + v * 3 ** i, 0), `${d7.digits.join('')} → ${d7.checksum}`);
}

/* ---------- 4. День 1: критерии ---------- */
console.log('\n4. День 1 — критерии задач');
const Y50 = G.markY(f1, 50), Y70 = G.markY(f1, 70);
const YEL = [1890 + 185, 1090 + 185], BLU = [415 + 185, 1090 + 185], RED = [1015 + 185, 1090 + 185];
function run(task, lot, scenario) {
  const j = new Day1Judge(f1, task, lot);
  j.begin(scenario.begin);
  for (const s of scenario.mid || []) j.observe(s);
  return j.finish(scenario.end);
}
{
  // задача 1
  const c0 = cargoAt(f1, 'c1', YEL[0], YEL[1]);
  const r1 = run(1, { cards: [] }, {
    begin: { t_s: 0, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [c0] },
    end: { t_s: 40, moving: false, robot: robotAt(f1, 1500, 800), cargo: [cargoAt(f1, 'c1', 2075, Y50)] },
  });
  check('задача 1 выполнена', r1.ok && r1.points === 1, r1.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));
  const r1b = run(1, { cards: [] }, {
    begin: { t_s: 0, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [c0] },
    end: { t_s: 40, moving: false, robot: robotAt(f1, 1500, 800), cargo: [cargoAt(f1, 'c1', 2075, Y50 - 200)] },
  });
  check('задача 1 не засчитана, если груз не на черте 50', !r1b.ok);

  // задача 2
  const r2 = run(2, { cards: [] }, {
    begin: { t_s: 0, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [] },
    mid: [{ t_s: 20, robot: robotAt(f1, 2075, 200), cargo: [] }],
    end: { t_s: 60, moving: false, robot: robotAt(f1, YEL[0], YEL[1], Math.PI), cargo: [] },
  });
  check('задача 2 выполнена', r2.ok, r2.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));
  const r2b = run(2, { cards: [] }, {
    begin: { t_s: 0, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [] },
    mid: [{ t_s: 20, robot: robotAt(f1, 2075, 200), cargo: [] }],
    end: { t_s: 60, moving: false, robot: robotAt(f1, YEL[0], YEL[1], 0), cargo: [] },
  });
  check('задача 2 не засчитана без разворота на 180°', !r2b.ok);

  // задача 3
  const lot3 = L.drawDay1(3, 42);
  const r3 = run(3, lot3, {
    begin: { t_s: 0, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [cargoAt(f1, 'c1', 2075, G.markY(f1, lot3.cards[0] * 10))] },
    end: { t_s: 80, moving: false, robot: robotAt(f1, 1500, 800), cargo: [cargoAt(f1, 'c1', YEL[0], YEL[1])] },
  });
  check('задача 3 выполнена', r3.ok, r3.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));

  // задача 5
  const r5 = run(5, { cards: [] }, {
    begin: { t_s: 0, robot: robotAt(f1, BLU[0], BLU[1]), cargo: [] },
    mid: [{ t_s: 15, robot: robotAt(f1, 700, 800), cargo: [] }],
    end: { t_s: 45, moving: false, robot: robotAt(f1, RED[0], RED[1]), cargo: [] },
  });
  check('задача 5 выполнена', r5.ok, r5.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));

  // задача 6
  const lot6 = L.drawDay1(6, 42);
  const r6 = run(6, lot6, {
    begin: { t_s: 0, robot: robotAt(f1, 1250, 750), cargo: [] },
    end: { t_s: 50, moving: false, robot: robotAt(f1, 1250, 750), cargo: [], display: [String(lot6.cards[0])] },
  });
  check('задача 6 выполнена', r6.ok, r6.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));
  const r6b = run(6, lot6, {
    begin: { t_s: 0, robot: robotAt(f1, 1250, 750), cargo: [] },
    end: { t_s: 50, moving: false, robot: robotAt(f1, 1250, 750), cargo: [] },
  });
  check('задача 6 без дисплея не засчитана', !r6b.ok && r6b.checks.some((c) => c.detail === 'дисплей не подключён'));

  // задача 7
  const lot7 = L.drawDay1(7, 42);
  const opp = f1.opposite_fields[String(lot7.cards[0])];
  const g = (f1.zones || []).find((z) => z.id === 'G' + opp).rect;
  const r7 = run(7, lot7, {
    begin: { t_s: 0, robot: robotAt(f1, 1250, 750), cargo: [cargoAt(f1, 'c1', 1250, 400)] },
    end: { t_s: 100, moving: false, robot: robotAt(f1, 1250, 600),
      cargo: [cargoAt(f1, 'c1', g[0] + g[2] / 2, g[1] + g[3] / 2)] },
  });
  check(`задача 7 выполнена (жребий ${lot7.cards[0]} → поле ${opp})`, r7.ok, r7.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));

  // задача 8
  const g2 = (f1.zones || []).find((z) => z.id === 'G2').rect, g8 = (f1.zones || []).find((z) => z.id === 'G8').rect;
  const r8 = run(8, { cards: [] }, {
    begin: { t_s: 0, robot: robotAt(f1, 1250, 750), cargo: [] },
    end: { t_s: 110, moving: false, robot: robotAt(f1, 1250, 600),
      cargo: [cargoAt(f1, 'a', g2[0] + g2[2] / 2, g2[1] + g2[3] / 2), cargoAt(f1, 'b', g8[0] + g8[2] / 2, g8[1] + g8[3] / 2)] },
  });
  check('задача 8 выполнена', r8.ok, r8.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));

  // задачи 4 и 9 (груз на груз) убраны: «БУБА» груз не поднимает
  check('в разметке «Поля 1» нет задач 4 и 9, остальные номера как в PDF', f1.tasks.map((t) => t.n).join() === '1,2,3,5,6,7,8,10');
  const r4 = run(4, { cards: [] }, { begin: { t_s: 0, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [] }, end: { t_s: 10, moving: false, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [] } });
  check('судья не засчитывает убранную задачу 4 и объясняет почему', !r4.ok && /убрана/.test(r4.checks[0].detail), r4.checks[0].detail);

  // задача 10
  const lot10 = L.drawDay1(10, 42);
  const r10 = run(10, lot10, {
    begin: { t_s: 0, robot: robotAt(f1, RED[0], RED[1]), cargo: [] },
    end: { t_s: 70, moving: false, robot: robotAt(f1, BLU[0], BLU[1]), cargo: [], display: [lot10.cards.join(',')] },
  });
  check('задача 10 выполнена', r10.ok, r10.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));

  // таймлимит
  const rT = run(1, { cards: [] }, {
    begin: { t_s: 0, robot: robotAt(f1, YEL[0], YEL[1]), cargo: [cargoAt(f1, 'c1', YEL[0], YEL[1])] },
    end: { t_s: 130, moving: false, robot: robotAt(f1, 1500, 800), cargo: [cargoAt(f1, 'c1', 2075, Y50)] },
  });
  check('таймлимит 2 минуты соблюдается', !rT.ok && rT.checks.some((c) => !c.ok && c.title.startsWith('таймлимит')));
}

/* ---------- 5. День 2 ---------- */
console.log('\n5. День 2 — «Колмогоровград»');
{
  const lot = L.drawDay2(7);
  const city = (n) => (f2.zones || []).find((z) => z.id === 'CITY' + n);
  const cap = (f2.zones || []).find((z) => z.id === 'CAPITAL');
  const roles = {}, cargo = [];
  lot.targets.forEach((n, i) => { const id = 'h' + i; roles[id] = 'hypothesis'; cargo.push(cargoAt(f2, id, city(n).center[0], city(n).center[1])); });
  for (let i = 0; i < 3; i++) { const id = 'd' + i; roles[id] = 'discovery'; cargo.push(cargoAt(f2, id, cap.center[0], cap.center[1], i * 50)); }
  const j = new Day2Judge(f2, lot, roles);
  const res = j.finish({
    t_s: 150, robot: robotAt(f2, cap.center[0], cap.center[1]), cargo,
    display: [lot.display.line1, '', lot.display.line3, '', lot.display.line5],
  });
  const by = Object.fromEntries(res.items.map((i) => [i.id, i]));
  check('гипотезы: 6 из 6', by.hypotheses.points === 6, by.hypotheses.detail);
  check('открытия в столице: 9 из 9', by.discoveries.points === 9, by.discoveries.detail);
  check('финиш в столице: 4 из 4', by.finish.points === 4, by.finish.detail);
  check('пункта «стопка открытий» нет: «БУБА» груз не поднимает', !by.stack && res.max_points === 27);
  check('дисплей: 4 из 4', by.display.points === 4, by.display.detail);
  check('сумма автоматических баллов 23 из 27', res.points === 23 && res.max_points_auto === 23, `${res.points} / ${res.max_points_auto}`);

  const bad = j.finish({
    t_s: 150, robot: robotAt(f2, city(1).center[0], city(1).center[1]), cargo,
    display: [lot.display.line1, '', '9,9,9', '', lot.display.line5],
  });
  const byB = Object.fromEntries(bad.items.map((i) => [i.id, i]));
  check('финиш в городе, а не в столице — 0 баллов за финиш', byB.finish.points === 0, byB.finish.detail);
  check('неверная строка 3 — 0 баллов за дисплей', byB.display.points === 0);

  const over = j.finish({ t_s: 200, robot: robotAt(f2, cap.center[0], cap.center[1]), cargo, display: [lot.display.line1, '', lot.display.line3, '', lot.display.line5] });
  check('таймлимит 3 минуты обнуляет попытку', over.points === 0 && !over.time_ok, over.note);
}

/* ---------- 6. Режим «Тур» ---------- */
console.log('\n6. Режим «Тур»');
{
  const t = new Tour(f1, { day: 1, task: 1, seed: 42 });
  check('новая попытка — подготовка', t.state === 'setup');
  let err = ''; try { t.start(0, {}); } catch (e) { err = e.message; }
  check('старт без жеребьёвки недоступен', /недоступно/.test(err));
  t.draw(31);
  check('после жеребьёвки состояние ready', t.state === 'ready');
  err = ''; try { t.draw(32); } catch (e) { err = e.message; }
  check('второй жребий в той же попытке недоступен', /недоступно/.test(err));
  const beginSnap = { robot: robotAt(f1, YEL[0], YEL[1]), cargo: [cargoAt(f1, 'c1', YEL[0], YEL[1])] };
  t.start(40, beginSnap);
  check('после кнопки «старт» состояние running', t.state === 'running');
  t.tick(60, { robot: robotAt(f1, 2075, 600), cargo: [] });
  check('перезапуск на дне 1 недоступен', !t.restart(50).ok);
  const res = t.score(100, { moving: false, robot: robotAt(f1, 1500, 800), cargo: [cargoAt(f1, 'c1', 2075, Y50)] });
  check('попытка оценена', t.state === 'scored' && res.points === 1, `${res.points} балл(ов), время ${res.time_s} с`);
  err = ''; try { t.score(101, {}); } catch (e) { err = e.message; }
  check('оценить попытку дважды нельзя', /недоступно/.test(err));
  check('протокол содержит критерии и ход попытки', /Протокол попытки/.test(t.protocol()) && /Ход попытки/.test(t.protocol()));

  const t2 = new Tour(f2, { day: 2, seed: 7, roles: {} });
  t2.draw(0); t2.start(0, {});
  check('день 2: перезапуск в первые 30 с разрешён', t2.restart(20).ok);
  t2.start(100, {});
  check('день 2: второй перезапуск запрещён', !t2.restart(110).ok, t2.restart(110).reason);
  const t3 = new Tour(f2, { day: 2, seed: 7, roles: {} });
  t3.draw(0); t3.start(0, {});
  check('день 2: перезапуск позже 30 с запрещён', !t3.restart(45).ok, t3.restart(45).reason);
  check('день 2: таймлимит 180 с', t3.tick(181, { robot: robotAt(f2, 0, 0), cargo: [] }) === 'finished');
}

/* ---------- 7. Расстановка по жребию ---------- */
console.log('\n7. Расстановка грузов по жребию');
{
  const S = require('../core/judge/setup.js');
  // день 1, задача 3: груз пересекает свою черту и не пересекает другие подписанные
  let okLines = true, okOther = true;
  for (let card = 1; card <= 3; card++) {
    const pl = S.placeDay1(f1, 3, { cards: [card] })[0];
    const body = cargoAt(f1, pl.id, pl.X, pl.Y);
    const hw = f1.line_width_mm / 2;
    if (!G.vsLine(body.poly, G.markY(f1, card * 10), hw).crosses) okLines = false;
    for (const m of f1.scale.marks) if (m.value !== card * 10 && G.vsLine(body.poly, m.y, hw).crosses) okOther = false;
  }
  check('день 1, задача 3: груз встаёт на черту по жребию', okLines);
  check('день 1, задача 3: груз не пересекает другие подписанные черты', okOther);

  // день 1, задача 10: грузы попадают в поля жребия
  const lot10 = L.drawDay1(10, 99);
  const pl10 = S.placeDay1(f1, 10, lot10);
  const hit10 = pl10.every((p, i) => G.crosses(cargoAt(f1, p.id, p.X, p.Y).poly, zone(f1, 'G' + lot10.cards[i])));
  check('день 1, задача 10: четыре груза в полях жребия', hit10 && pl10.length === 4, lot10.cards.join(', '));

  // день 2: расстановка проходит правило «груз находится в городе»
  let okAll = true, bad = [];
  for (let seed = 1; seed <= 40; seed++) {
    const lot = L.drawDay2(seed);
    const pl = S.placeDay2(f2, lot);
    const roles = S.rolesOf(pl);
    const j = new Day2Judge(f2, lot, roles);
    for (const p of pl) {
      const body = cargoAt(f2, p.id, p.X, p.Y, p.bottom_mm);
      if (j.cityOf(body) !== p.city) { okAll = false; if (bad.length < 3) bad.push(`${p.id} → ${j.cityOf(body)} вместо ${p.city}`); }
    }
  }
  check('день 2: каждый груз расстановки принадлежит своему городу (40 жребиев)', okAll, bad.join('; '));

  // день 2: открытие под гипотезой
  const lot2 = L.drawDay2(7), pl2 = S.placeDay2(f2, lot2);
  const okUnder = lot2.with_discovery.every((n) => {
    const d = pl2.find((p) => p.id === 'd' + n), h = pl2.find((p) => p.id === 'h' + n);
    return d && h && d.bottom_mm === 0 && h.bottom_mm > 0;
  });
  check('день 2: открытие лежит под гипотезой', okUnder);
  check('день 2: шесть гипотез и три открытия', pl2.filter((p) => p.role === 'hypothesis').length === 6 && pl2.filter((p) => p.role === 'discovery').length === 3);
}

/* ---------- 8. Связка судьи с симуляцией ---------- */
console.log('\n8. TourRunner: снимок и ход попытки');
{
  const { TourRunner, snapshot } = require('../core/judge/runner.js');
  const prof = rd('robots/factory/robot-buba-2627.json');
  const preset = rd('objects/cargo-presets.json').cargo[0];
  // заглушка мира: отдаёт то же, что World, но без физики
  const mkWorld = () => ({
    cargo: new Map(),
    wireScenePoints: () => [],
    cargoState() { return [...this.cargo].map(([id, c]) => ({ id, p: c.p, q: [0, 0, 0, 1] })); },
    addCargo(id, pr, pos) { this.cargo.set(id, { preset: pr, p: [pos.x, (pos.y || 0) + pr.size_mm[2] / 2000, pos.z] }); },
    removeCargo(id) { this.cargo.delete(id); },
  });
  const mkRobot = (world) => ({ x: 0, z: 0, yaw: 0, v: 0, w: 0, servo: { angle: 90 }, servoAngles: () => [90], world, p: prof });

  const world = mkWorld(), rb = mkRobot(world);
  const snap = snapshot(rb, f1, prof);
  check('снимок даёт проекцию робота', snap.robot.poly.length === 4 && !snap.moving);

  const run = new TourRunner(rb, f1, prof);
  let e8 = ''; try { run.draw(0, preset); } catch (e) { e8 = e.message; }
  check('жеребьёвка до начала попытки — понятная ошибка', /попытка не начата/.test(e8), e8);
  run.configure({ day: 1, task: 3, seed: 42 }, 0);
  const d = run.draw(0, preset);
  check('жеребьёвка через runner даёт расстановку и стартовую зону',
    d.scene.length === 1 && d.start_zone === 'START_YELLOW' && Array.isArray(d.start_point), d.lottery.note);
  // интерфейс ставит грузы и робота
  for (const w of d.scene) world.addCargo(w.id, preset, w.pos);
  const sp = B.toScene(f1, d.start_point[0], d.start_point[1]);
  rb.x = sp.x; rb.z = sp.z;
  run.start(0);
  check('попытка идёт', run.status(1).state === 'running');
  run.tick(30);
  // робот привёз груз в жёлтую зону и отъехал
  const yc = B.toScene(f1, 2075, 1275);
  world.cargo.get('c1').p = [yc.x, preset.size_mm[2] / 2000, yc.z];
  const away = B.toScene(f1, 1400, 700); rb.x = away.x; rb.z = away.z;
  const res = run.score(50);
  check('runner посчитал задачу 3', res.ok && res.points === 1, res.checks.filter((c) => !c.ok).map((c) => c.title).join('; '));
  check('протокол сформирован', /Протокол попытки/.test(run.protocol()));
  check('статус после оценки', run.status(50).state === 'scored');

  // день 2 через runner
  const w2 = mkWorld(), rb2 = mkRobot(w2);
  const run2 = new TourRunner(rb2, f2, prof);
  run2.configure({ day: 2, seed: 7 }, 0);
  const d2 = run2.draw(0, preset);
  check('день 2: девять грузов и роли', d2.scene.length === 9 && Object.values(run2.tour.roles).filter((r) => r === 'discovery').length === 3);
  check('день 2: старт из столицы', d2.start_zone === 'CAPITAL');
}

console.log(fails ? `\nИТОГ: ошибок ${fails}` : '\nИТОГ: все проверки пройдены');
process.exit(fails ? 1 : 0);
