'use strict';
/**
 * Посадочные места навесных деталей робота «БУБА» (каталог навески, robots/attachments/*.json).
 *
 * Место — это направляющая: поворот детали, её начало (origin_mm, СК робота) и ось, вдоль которой деталь
 * сдвигается (slide: x, y или z), с ходом range_mm. Места бывают двух видов:
 *   — постоянные, из каталога: направляющие шасси (seats, sensor_seats) и верх балок для опор (posts.seats);
 *   — зависящие от сборки: грани опоры и перекладины Г. Они считаются по тому, где сейчас стоит опора.
 *
 * Опора и перекладина — тоже детали на местах: mounts.items.post и mounts.items.post_arm (length_mm 100 или 180).
 * СК опоры (из каталога): X — вдоль бруса от привалочной грани, Y — вдоль пазов, куда вставлен переходник, Z = X × Y;
 * рабочие грани бруса — Y = ±13,75 мм, перекладина ставится на боковую грань Z = −12,75 мм (к середине робота).
 */
const M = require('./geom/mounts.js');

const AXES = 'xyz';
const HALF_T = 13.75, HALF_W = 12.75;          // половины сечения бруса 27,5 × 25,5 мм

const add = (a, b) => a.map((v, i) => v + b[i]);
const mul = (a, k) => a.map((v) => v * k);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const r2 = (v) => Math.round(v * 100) / 100;

/** Поворот [yaw, pitch, roll] с кратными 90° углами, при котором оси детали X и Y идут вдоль ex и ey. */
function rotFromBasis(ex, ey) {
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;
  for (const yaw of [0, 90, 180, -90]) for (const pitch of [0, 90, -90, 180]) for (const roll of [0, 90, 180, -90]) {
    const B = M.rotMatrix([yaw, pitch, roll]);
    if (near(B[0], ex) && near(B[1], ey)) return [yaw, pitch, roll];
  }
  throw new Error('оси детали не кратны 90°');
}

/** Точка и направление из СК детали m в СК робота. */
const frame = (m) => ({ o: m.position_mm, B: M.rotMatrix(m.rotation_deg) });
const pt = (f, p) => add(f.o, add(add(mul(f.B[0], p[0]), mul(f.B[1], p[1])), mul(f.B[2], p[2])));
const dir = (f, v) => add(add(mul(f.B[0], v[0]), mul(f.B[1], v[1])), mul(f.B[2], v[2]));
const axisOf = (v) => [0, 1, 2].find((k) => Math.abs(v[k]) > 0.5);

/**
 * Место вдоль прямой: деталь с осями ex, ey (СК робота) встаёт в точку start + t·u, t от t0 до t1
 * (u — единичный вектор вдоль одной из осей робота).
 */
function lineSeat(id, title, start, u, t0, t1, ex, ey) {
  const k = axisOf(u), s = u[k] > 0 ? 1 : -1;
  const a = start[k] + s * t0, b = start[k] + s * t1;
  const origin = start.slice(); origin[k] = 0;
  return { id, title, origin_mm: origin.map(r2), rotation_deg: rotFromBasis(ex, ey), slide: AXES[k], range_mm: [r2(Math.min(a, b)), r2(Math.max(a, b))] };
}

/** Места опоры на верху балок (из каталога). */
function postSeats(catalog) {
  const P = catalog && catalog.posts;
  if (!P) return [];
  return P.seats.map((q) => ({ ...q, rotation_deg: rotFromBasis(q.basis[0], q.basis[1]) }));
}

/** Место перекладины: внутренняя боковая грань стоящей опоры, перекладина сдвигается по высоте. */
function armSeats(catalog, profile) {
  const post = profile && profile.mounts.items.post;
  const P = catalog && catalog.posts;
  if (!post || !P) return [];
  const f = frame(post), bar = P.lengths[post.length_mm].bar_mm;
  const ex = dir(f, [0, 0, -1]), ey = dir(f, [1, 0, 0]);
  return [lineSeat('post-side', 'внутренняя грань опоры', pt(f, [0, 0, -HALF_W]), ey, bar[0] + HALF_T, bar[1] - HALF_T, ex, ey)];
}

/** Набор постоянных мест детали в каталоге (без мест на опоре) и чем она держится за паз (grip_mm вдоль направляющей). */
function baseSet(catalog, id) {
  if (/^servo2?$/.test(id)) return catalog.seats ? { seats: catalog.seats, grip_mm: catalog.seat_grip_mm } : null;
  const s = catalog.sensor_seats || {};
  return s[id] || (/^line_/.test(id) ? s.line : null) || (/^support_/.test(id) ? s.support : null) || null;
}

/**
 * Места любой детали на направляющей (сервопривод, держатели, датчики линии) на гранях опоры и перекладины.
 * Как деталь стоит относительно направляющей, берётся с её места на передней стенке шасси: там нормаль грани — X,
 * направляющая идёт вдоль Y, поперёк — Z, опорная линия — паз x 38,8 на середине высоты. На грани бруса —
 * та же раскладка: нормаль грани, вдоль бруса, поперёк; опорная линия — в 6 мм от грани посередине бруса.
 */
function railPostSeats(catalog, profile, id) {
  const P = catalog && catalog.posts, rail = catalog && catalog.rail, base = catalog && baseSet(catalog, id);
  if (!P || !rail || !base || !base.grip_mm || !profile) return [];
  const front = base.seats.find((q) => q.id === 'front');
  if (!front) return [];
  const B = M.rotMatrix(front.rotation_deg);
  const rel = [front.origin_mm[0] - rail.front_groove_x, 0, front.origin_mm[2] - rail.mid_z];   // в (нормаль, вдоль, поперёк)
  const name = (v) => (v[0] > 0.5 ? 'передняя' : v[0] < -0.5 ? 'задняя' : v[1] > 0.5 ? 'левая' : v[1] < -0.5 ? 'правая' : v[2] < 0 ? 'нижняя' : 'верхняя');
  const out = [];
  const onBar = (m, prefix, what) => {
    const f = frame(m), bar = P.lengths[m.length_mm].bar_mm;
    for (const [sid, sg] of [[prefix + '-a', 1], [prefix + '-b', -1]]) {
      // на перекладине «a» — нижняя грань (Y СК перекладины смотрит вверх), на опоре — грань +Y
      const s2 = prefix === 'arm' ? -sg : sg;
      const n = dir(f, [0, s2, 0]), u = dir(f, [1, 0, 0]), w = cross(n, u);
      const map = (v) => add(add(mul(n, v[0]), mul(u, v[1])), mul(w, v[2]));
      const start = add(pt(f, [0, s2 * (HALF_T - rail.groove_from_face), 0]), map(rel));
      out.push(lineSeat(sid, `${what}, ${name(n)} грань`, start, u, bar[0] - base.grip_mm[0], bar[1] - base.grip_mm[1], map(B[0]), map(B[1])));
    }
  };
  const post = profile.mounts.items.post, arm = profile.mounts.items.post_arm;
  if (post) onBar(post, 'post', 'опора');
  if (post && arm) onBar(arm, 'arm', 'перекладина');
  return out;
}

/**
 * Посадочные места компонента: у сервоприводов — catalog.seats, у датчиков — места держателей (catalog.sensor_seats,
 * оба датчика линии — под ключом line) и, если стоит опора, грани опоры и перекладины; у опоры — верх балок, у перекладины — грань
 * опоры. Нет мест — null. profile нужен для мест, зависящих от сборки.
 */
function seatSet(catalog, id, profile) {
  if (!catalog) return null;
  if (id === 'post' || id === 'post_arm') {
    const m = profile && profile.mounts.items[id];
    const L = m && catalog.posts && catalog.posts.lengths[m.length_mm];
    const seats = id === 'post' ? postSeats(catalog) : armSeats(catalog, profile);
    return seats.length ? { seats, model: L && L.model, box_mm: L && L.box_mm } : null;
  }
  const base = baseSet(catalog, id);
  if (!base) return null;
  if (/^support_/.test(id)) return base;                      // скользящая опора стоит только на шасси — ей нужен пол
  const extra = railPostSeats(catalog, profile, id);
  return extra.length ? { ...base, seats: [...base.seats, ...extra] } : base;
}

/**
 * Куда встанет деталь, если тянуть её к точке pos (СК робота, мм): ближайшее место и сдвиг на нём.
 * Так деталь переходит с направляющей на соседнюю — за угол, по всему периметру, на опору и обратно.
 * Нынешнее место keep выигрывает, пока другое ближе меньше чем на 8 мм, чтобы у угла деталь не прыгала.
 */
function nearestSeat(catalog, id, pos, keep, profile) {
  const set = seatSet(catalog, id, profile);
  if (!set) return null;
  let best = null;
  for (const st of set.seats) {
    const k = AXES.indexOf(st.slide);
    const along = Math.min(st.range_mm[1], Math.max(st.range_mm[0], pos[k]));
    const at = st.origin_mm.slice(); at[k] = along;
    // места на шасси — в плане; места на опоре — по высоте тоже
    const dz = st.slide === 'z' || /^(post|arm)/.test(st.id) ? pos[2] - at[2] : 0;
    const d = Math.hypot(pos[0] - at[0], pos[1] - at[1], dz) - (st.id === keep ? 8 : 0);
    if (!best || d < best.d) best = { seat: st.id, along, d };
  }
  return best;
}

/** Держатели и перекладина, которые стоят на опоре (их места надо пересчитать, когда опора двигается). */
function riders(profile, hostId) {
  const pat = hostId === 'post' ? /^(post-|arm-)/ : /^arm-/;
  return Object.entries(profile.mounts.items).filter(([id, m]) => id !== hostId && m.seat
    && (hostId === 'post' && id === 'post_arm' ? m.seat === 'post-side' : pat.test(m.seat))).map(([id]) => id);
}

/**
 * Посадить деталь на место seatId; along — координата вдоль направляющей (по умолчанию — нынешняя).
 * Если двигается опора или перекладина, вместе с ней едут перекладина и держатели на них: каждый сохраняет
 * свой сдвиг от начала грани.
 */
function seatMount(profile, id, catalog, seatId, along) {
  const m = profile.mounts.items[id];
  const set = seatSet(catalog, id, profile);
  const st = ((set && set.seats) || []).find((q) => q.id === seatId);
  if (!m || !st) throw new Error('нет посадочного места: ' + seatId);
  const k = AXES.indexOf(st.slide);
  // пока опора на старом месте — запомнить, где на ней стоят ездоки
  const ride = id === 'post' || id === 'post_arm' ? riders(profile, id).map((r) => {
    const rm = profile.mounts.items[r], rs = seatSet(catalog, r, profile).seats.find((q) => q.id === rm.seat);
    return rs ? [r, rm.seat, rm.position_mm[AXES.indexOf(rs.slide)] - rs.range_mm[0]] : null;
  }).filter(Boolean) : [];
  const v = Number.isFinite(along) ? along : (m.position_mm || st.origin_mm)[k];
  const pos = st.origin_mm.slice();
  pos[k] = r2(Math.min(st.range_mm[1], Math.max(st.range_mm[0], v)));
  m.position_mm = pos; m.rotation_deg = st.rotation_deg.slice(); m.seat = st.id;
  if (set.model) { m.model = set.model; if (set.box_mm) m.box_mm = set.box_mm; }   // деталь встаёт вместе со своим держателем
  delete m.placeholder;
  if (/^support_/.test(id)) syncSupports(profile, catalog);
  for (const [r, seat, lift] of ride) {
    const rs = seatSet(catalog, r, profile).seats.find((q) => q.id === seat);
    seatMount(profile, r, catalog, seat, rs.range_mm[0] + lift);
  }
  return m;
}

/**
 * Поставить опору длиной length (100 или 180) или убрать её (null). Новая опора встаёт на верх левой балки
 * в середину хода. Без опоры перекладина снимается, а держатели с опоры возвращаются на бока шасси.
 */
function setPost(profile, catalog, length) {
  const items = profile.mounts.items;
  if (!length) {
    for (const r of riders(profile, 'post')) {
      if (r === 'post_arm') continue;
      seatMount(profile, r, catalog, r === 'ultrasonic' ? 'side-left' : 'side-right', 0);
    }
    delete items.post; delete items.post_arm;
    return profile;
  }
  const had = items.post;
  items.post = { ...(had || {}), length_mm: length };
  const seat = had ? had.seat : 'beam-left';
  const st = postSeats(catalog).find((q) => q.id === seat);
  seatMount(profile, 'post', catalog, seat, had ? undefined : (st.range_mm[0] + st.range_mm[1]) / 2);
  if (items.post_arm) seatMount(profile, 'post_arm', catalog, 'post-side');   // высота перекладины — в пределах новой опоры
  return profile;
}

/** Поставить перекладину Г длиной length на верх опоры или убрать её (null). */
function setArm(profile, catalog, length) {
  const items = profile.mounts.items;
  if (!items.post) throw new Error('перекладина ставится на опору — сначала поставьте опору');
  if (!length) {
    for (const r of riders(profile, 'post_arm')) seatMount(profile, r, catalog, 'post-a');
    delete items.post_arm;
    return profile;
  }
  const had = items.post_arm;
  items.post_arm = { ...(had || {}), length_mm: length };
  seatMount(profile, 'post_arm', catalog, 'post-side', had ? undefined : 1e6);
  return profile;
}

const SUPPORT_TITLES = { rear: 'задняя скользящая опора', front_left: 'левая передняя скользящая опора', front_right: 'правая передняя скользящая опора' };
/**
 * Скользящие опоры — детали на направляющих (mounts.items.support_*), а физика, стартовый габарит и проекция для
 * судьи берут их из geometry.supports: середина накладки на полу и коробки в СК робота. Пересчитать их по местам.
 */
function syncSupports(profile, catalog) {
  const S = catalog && catalog.sensor_seats && catalog.sensor_seats.support;
  if (!S) return profile;
  const g = profile.geometry || (profile.geometry = {});
  const old = new Map((g.supports || []).map((q) => [q.id, q]));
  g.supports = Object.entries(profile.mounts.items).filter(([id, m]) => /^support_/.test(id) && m.seat).map(([id, m]) => {
    const sid = id.slice('support_'.length), f = frame(m);
    const c = pt(f, S.pad_mm.center);
    const boxes = S.boxes_mm.map((b) => {
      const cs = [];
      for (let k = 0; k < 8; k++) cs.push(pt(f, [0, 1, 2].map((i) => b.center[i] + ((k >> i) & 1 ? 0.5 : -0.5) * b.size[i])));
      return { id: b.id, min: [0, 1, 2].map((i) => r2(Math.min(...cs.map((q) => q[i])))), max: [0, 1, 2].map((i) => r2(Math.max(...cs.map((q) => q[i])))) };
    });
    const was = old.get(sid) || {};
    return { ...was, id: sid, title: was.title || SUPPORT_TITLES[sid] || 'скользящая опора', position_mm: [r2(c[0]), r2(c[1])],
      diameter_mm: S.pad_mm.diameter, boxes_mm: boxes };
  });
  return profile;
}

/** На какой детали держится компонент (его коробка может заходить в коробку этой детали). */
function hostOf(profile, id) {
  const m = profile.mounts.items[id];
  if (!m || !m.seat) return null;
  if (id === 'post_arm') return 'post';
  if (/^post-/.test(m.seat)) return 'post';
  if (/^arm-/.test(m.seat)) return 'post_arm';
  return null;
}

module.exports = { rotFromBasis, seatSet, nearestSeat, seatMount, setPost, setArm, hostOf, syncSupports };
