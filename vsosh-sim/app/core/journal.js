'use strict';
/**
 * Журнал попыток: кто, какое занятие или задание, сколько баллов, за какое время и с каким скетчем.
 * Файл — journal/zhurnal.jsonl в папке проекта: одна попытка — одна строка JSON. Строку только дописывают,
 * поэтому журнал не портится, если программу закрыли посреди записи (битая последняя строка пропускается).
 *
 * Попытка: { t: время ISO, student, field, field_title, task, task_title, lesson: bool, points, max_points,
 *            elapsed_s, failed: [названия невыполненных проверок], sketch_hash, sketch, files: [{ name, code }] — вкладки }.
 */
const fs = require('fs');
const path = require('path');

const DIR = 'journal';
const FILE = 'zhurnal.jsonl';
const SKETCH_MAX = 64 * 1024;   // длиннее — обрезается: журнал не должен разрастаться

const file = (root) => path.join(root, DIR, FILE);

/** Короткая метка текста скетча (FNV-1a, 8 шестнадцатеричных знаков): одинаковый код — одинаковая метка. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Привести попытку к виду журнала; ошибка — исключение с понятным текстом. */
function clean(r) {
  const student = String(r.student || '').trim().slice(0, 80);
  if (!student) throw new Error('не указан ученик');
  const num = (v) => (Number.isFinite(+v) ? +v : null);
  const sketch = String(r.sketch || '');
  const files = (Array.isArray(r.files) ? r.files : []).slice(0, 10)
    .map((f) => ({ name: String((f && f.name) || '').slice(0, 60), code: String((f && f.code) || '').slice(0, SKETCH_MAX) })).filter((f) => f.name);
  return {
    t: r.t || new Date().toISOString(),
    student,
    field: String(r.field || ''), field_title: String(r.field_title || r.field || ''),
    task: num(r.task), task_title: String(r.task_title || ''), lesson: !!r.lesson,
    points: num(r.points), max_points: num(r.max_points), elapsed_s: num(r.elapsed_s),
    failed: (r.failed || []).map(String).slice(0, 20),
    sketch_hash: sketch ? hash(sketch + files.map((f) => '\0' + f.name + '\0' + f.code).join('')) : '',
    sketch: sketch.length > SKETCH_MAX ? sketch.slice(0, SKETCH_MAX) + '\n// … скетч обрезан в журнале\n' : sketch,
    files,
  };
}

function append(root, rec) {
  const r = clean(rec);
  fs.mkdirSync(path.join(root, DIR), { recursive: true });
  fs.appendFileSync(file(root), JSON.stringify(r) + '\n', 'utf8');
  return r;
}

/** Все попытки по порядку; битые строки пропускаются. */
function read(root) {
  let text = '';
  try { text = fs.readFileSync(file(root), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && r.student) out.push(r); } catch { /* недописанная строка */ }
  }
  return out;
}

/**
 * Итоги для учителя: по каждому ученику и заданию — лучший балл, число попыток, время лучшей попытки,
 * пройдено ли (полный балл). @returns { tasks: [{ field, task, title }], rows: [{ student, cells: { 'поле#n': итог } }] }
 */
function summary(list) {
  const key = (r) => `${r.field}#${r.task}`;
  const tasks = new Map(), rows = new Map();
  for (const r of list) {
    if (!tasks.has(key(r))) tasks.set(key(r), { key: key(r), field: r.field, field_title: r.field_title, task: r.task, title: r.task_title });
    if (!rows.has(r.student)) rows.set(r.student, { student: r.student, cells: {} });
    const cells = rows.get(r.student).cells;
    const c = cells[key(r)] || (cells[key(r)] = { attempts: 0, best: null, max: r.max_points, best_s: null, done: false, last_t: null });
    c.attempts++; c.last_t = r.t;
    if (r.points !== null && (c.best === null || r.points > c.best || (r.points === c.best && r.elapsed_s < c.best_s))) {
      c.best = r.points; c.best_s = r.elapsed_s; c.max = r.max_points;
    }
    if (r.points !== null && r.points === r.max_points) c.done = true;
  }
  const sortTask = (a, b) => (a.field_title || '').localeCompare(b.field_title || '', 'ru') || (a.task ?? 0) - (b.task ?? 0);
  return {
    tasks: [...tasks.values()].sort(sortTask),
    rows: [...rows.values()].sort((a, b) => a.student.localeCompare(b.student, 'ru')),
  };
}

/** Попытки в CSV (точка с запятой — так файл сразу открывается в Excel на русской Windows). */
function toCsv(list) {
  const q = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['Время', 'Ученик', 'Полигон', 'Задание', 'Название', 'Баллы', 'Из', 'Время попытки, с', 'Не выполнено', 'Метка скетча'];
  const lines = [head.join(';')];
  for (const r of list) {
    lines.push([new Date(r.t).toLocaleString('ru-RU'), r.student, r.field_title, r.task, r.task_title, r.points, r.max_points,
      r.elapsed_s === null || r.elapsed_s === undefined ? '' : String(r.elapsed_s).replace('.', ','), (r.failed || []).join(', '), r.sketch_hash].map(q).join(';'));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

module.exports = { DIR, FILE, hash, clean, append, read, summary, toCsv };
