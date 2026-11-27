'use strict';
/**
 * Автоформатирование кода скетча — clang-format (сборка WebAssembly, пакет @wasm-fmt/clang-format, работает без сети).
 *
 * Стиль близок к «Автоформату» Arduino IDE 2: основа LLVM, отступ 2 пробела, скобки на той же строке, длинные строки
 * и комментарии не переносятся (ColumnLimit 0 — русские пояснения остаются как написаны), порядок #include не
 * меняется, короткие пустые функции и if без else можно держать в одну строку, до двух пустых строк подряд.
 */
const path = require('path');
const { pathToFileURL } = require('url');

const STYLE = '{BasedOnStyle: LLVM, IndentWidth: 2, ColumnLimit: 0, SortIncludes: Never, '
  + 'AllowShortFunctionsOnASingleLine: Empty, AllowShortIfStatementsOnASingleLine: WithoutElse, '
  + 'AllowShortBlocksOnASingleLine: Empty, AllowShortLoopsOnASingleLine: true, KeepEmptyLinesAtTheStartOfBlocks: true, '
  + 'MaxEmptyLinesToKeep: 2, AlignTrailingComments: true, SpacesBeforeTrailingComments: 2, IndentCaseLabels: true}';

let lib = null;
async function load() {
  if (!lib) {
    // пакет — модуль ES; из CommonJS он подключается динамическим import по пути файла
    const entry = require.resolve('@wasm-fmt/clang-format/node');
    lib = await import(pathToFileURL(entry).href);
  }
  return lib;
}

/**
 * Отформатировать текст файла name (.ino считается как .cpp). Возвращает { ok, code } или { ok: false, error }.
 * Синтаксические ошибки clang-format не исправляет и не падает на них: что не разобрал — оставляет как было.
 */
async function formatCode(code, name = 'sketch.ino') {
  try {
    const m = await load();
    const as = /\.(c|h|hpp|cpp)$/i.test(name) ? path.basename(name) : 'sketch.cpp';
    return { ok: true, code: m.format(code, as, STYLE) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

module.exports = { formatCode, STYLE };
