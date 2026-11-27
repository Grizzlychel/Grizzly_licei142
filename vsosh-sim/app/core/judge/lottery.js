'use strict';
/**
 * Жеребьёвка практического тура ЗЭ ВсОШ 2026.
 *
 * День 1 (prob_1.pdf):
 *   задачи 3 и 4  — карточка 1..3: груз выставляется так, чтобы его проекция пересекала
 *                   черту 10*N и не пересекала другие подписанные черты;
 *   задачи 6 и 7  — карточка 1..8: груз на зелёное поле N;
 *   задача 10     — последовательно 4 различные карточки 1..8: грузы на эти поля.
 *
 * День 2 (prob_2.pdf): из карточек 1..9 сначала случайно определяются 3 города только
 *   с «гипотезами», затем ещё 3 города с «гипотезой» и «открытием» (открытие под гипотезой).
 *
 * Жребий воспроизводим: генератор инициализируется seed, и seed пишется в протокол,
 * чтобы попытку можно было повторить точно так же.
 */

/** Детерминированный генератор (mulberry32). */
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed() { return (Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0; }

/** k различных карточек из 1..n, в порядке вытягивания. */
function drawCards(n, k, rnd) {
  const deck = Array.from({ length: n }, (_, i) => i + 1);
  const out = [];
  for (let i = 0; i < k; i++) out.push(...deck.splice(Math.floor(rnd() * deck.length), 1));
  return out;
}

/** Жребий для задачи дня 1. Задачи без жеребьёвки возвращают cards: []. */
function drawDay1(task, seed = randomSeed()) {
  const rnd = rng(seed);
  let cards = [], note = 'жеребьёвка не проводится';
  if (task === 3) { cards = drawCards(3, 1, rnd); note = `груз пересекает черту ${cards[0] * 10}`; }
  else if (task === 6 || task === 7) { cards = drawCards(8, 1, rnd); note = `груз в зелёном поле №${cards[0]}`; }
  else if (task === 10) { cards = drawCards(8, 4, rnd); note = `грузы в зелёных полях №${cards.join(', №')}`; }
  return { day: 1, task, seed, cards, note };
}

/**
 * Жребий дня 2.
 * @returns {{day, seed, hypothesis_only:number[], with_discovery:number[], empty:number[],
 *            checksum:number, digits:number[], targets:number[]}}
 *   digits[i] — разряд города i+1: 2 — гипотеза и открытие, 1 — только гипотеза, 0 — пусто;
 *   checksum  — десятичное представление 9-разрядного троичного числа (город 1 — младший разряд);
 *   targets   — города, в которых по окончании попытки должно быть по одной «гипотезе»
 *               (изначально не было открытия или не было гипотезы).
 */
function drawDay2(seed = randomSeed(), cityCount = 9) {
  const rnd = rng(seed);
  const six = drawCards(cityCount, 6, rnd);
  const hypothesisOnly = six.slice(0, 3).sort((a, b) => a - b);
  const withDiscovery = six.slice(3, 6).sort((a, b) => a - b);
  const all = Array.from({ length: cityCount }, (_, i) => i + 1);
  const empty = all.filter((c) => !six.includes(c));
  const digits = all.map((c) => (withDiscovery.includes(c) ? 2 : hypothesisOnly.includes(c) ? 1 : 0));
  const checksum = digits.reduce((acc, d, i) => acc + d * 3 ** i, 0);
  return {
    day: 2, seed, order: six,
    hypothesis_only: hypothesisOnly, with_discovery: withDiscovery, empty,
    digits, checksum,
    // по окончании попытки по одной «гипотезе» должно быть в городах, где изначально
    // не было открытия или не было гипотезы, — это все города, кроме трёх с открытиями
    targets: all.filter((c) => !withDiscovery.includes(c)),
    display: {
      line1: withDiscovery.join(','),
      line3: hypothesisOnly.join(','),
      line5: String(checksum),
    },
  };
}

/** Контрольная сумма из раскладки digits (город 1 — младший разряд). */
function checksumOf(digits) { return digits.reduce((acc, d, i) => acc + d * 3 ** i, 0); }

/** Раскладка digits из контрольной суммы — для проверки ответа участника. */
function digitsOf(checksum, cityCount = 9) {
  const out = [];
  let v = checksum;
  for (let i = 0; i < cityCount; i++) { out.push(v % 3); v = Math.floor(v / 3); }
  return out;
}

/**
 * Жеребьёвка, описанная в разметке задания:
 *   "lottery": { "objects": ["K1", …], "positions": ["POS1", …] }
 * Каждый перечисленный предмет получает своё положение — центр одной из зон-положений,
 * без повторов. Положений должно быть не меньше, чем предметов.
 * Без описания жребий пуст: предметы стоят там, где нарисованы.
 */
function drawMarkup(task, seed = randomSeed()) {
  const spec = (task && task.lottery) || null;
  if (!spec || !(spec.objects || []).length) {
    return { kind: 'markup', seed, places: {}, note: 'жеребьёвка в задании не предусмотрена' };
  }
  const pos = spec.positions || [];
  if (pos.length < spec.objects.length) {
    throw new Error(`жеребьёвка: положений ${pos.length}, а предметов ${spec.objects.length}`);
  }
  const rnd = rng(seed);
  const pool = pos.slice();
  const places = {};
  for (const id of spec.objects) places[id] = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
  return { kind: 'markup', seed, places,
    note: spec.objects.map((id) => `${id} → ${places[id]}`).join(', ') };
}

module.exports = { randomSeed, drawDay1, drawDay2, drawMarkup, checksumOf, digitsOf };
