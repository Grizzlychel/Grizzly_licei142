// Подсказки для редактора: функции и константы Arduino плюс имена выводов робота.
// Имена выводов берутся из распиновки робота (firmware/pico/robot_pins_buba.h), поэтому подсказки всегда
// соответствуют текущей распиновке: поменяли заголовок — поменялись подсказки.

export const ARDUINO_API = [
  ['pinMode', 'pinMode(pin, OUTPUT)', 'Задать режим вывода: INPUT, OUTPUT или INPUT_PULLUP.'],
  ['digitalWrite', 'digitalWrite(pin, HIGH)', 'Выставить на цифровом выводе HIGH или LOW.'],
  ['digitalRead', 'digitalRead(pin)', 'Прочитать цифровой вывод: HIGH или LOW.'],
  ['analogRead', 'analogRead(pin)', 'Прочитать аналоговый вывод. На Pico — 0…1023 при 12-битном АЦП, приведённом к 10 битам.'],
  ['analogWrite', 'analogWrite(pin, 128)', 'ШИМ на выводе, скважность 0…255.'],
  ['delay', 'delay(1000)', 'Пауза в миллисекундах. Во время паузы программа ничего не делает.'],
  ['delayMicroseconds', 'delayMicroseconds(10)', 'Пауза в микросекундах — например, импульс запуска HC-SR04.'],
  ['millis', 'millis()', 'Миллисекунды с момента запуска. Для таймеров без delay.'],
  ['micros', 'micros()', 'Микросекунды с момента запуска.'],
  ['pulseIn', 'pulseIn(pin, HIGH)', 'Длительность импульса на выводе, мкс. Так читается эхо HC-SR04.'],
  ['map', 'map(v, 0, 1023, 0, 255)', 'Линейно перевести значение из одного диапазона в другой.'],
  ['constrain', 'constrain(v, 0, 255)', 'Ограничить значение диапазоном.'],
  ['abs', 'abs(v)', 'Модуль числа.'],
  ['attachInterrupt', 'attachInterrupt(digitalPinToInterrupt(pin), isr, CHANGE)', 'Прерывание по фронту — так считаются импульсы энкодера.'],
  ['digitalPinToInterrupt', 'digitalPinToInterrupt(pin)', 'Номер прерывания для вывода.'],
  ['Serial.begin', 'Serial.begin(115200)', 'Открыть порт. Скорость должна совпадать с монитором порта.'],
  ['Serial.print', 'Serial.print(v)', 'Вывести значение без перевода строки.'],
  ['Serial.println', 'Serial.println(v)', 'Вывести значение и перевести строку.'],
  ['Serial.available', 'Serial.available()', 'Сколько байт пришло в порт.'],
  ['Serial.readStringUntil', 'Serial.readStringUntil(\'\\n\')', 'Прочитать строку из порта до символа.'],
  ['Servo', 'Servo s;', 'Объект сервопривода из библиотеки Servo.'],
  ['attach', 's.attach(SERVO_PIN, 500, 2500)', 'Привязать сервопривод к выводу. Для MG996R полный размах даёт 500…2500 мкс.'],
  ['write', 's.write(90)', 'Повернуть вал на угол 0…180°. Нейтраль — 90°.'],
  ['writeMicroseconds', 's.writeMicroseconds(1500)', 'Задать длительность импульса напрямую, мкс.'],
  ['Wire.begin', 'Wire.begin()', 'Запустить шину I²C — по ней подключён дисплей.'],
  // дисплей SSD1306 (библиотека Adafruit SSD1306): судья читает текст её шрифтом, строка n — setCursor(0, 8·(n−1))
  ['Adafruit_SSD1306', 'Adafruit_SSD1306 oled(128, 64, &Wire, -1);', 'Дисплей OLED 128 × 64 на шине I²C (адрес 0x3C, гнездо A3).'],
  ['begin', 'oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)', 'Включить дисплей. false — дисплей не ответил.'],
  ['clearDisplay', 'oled.clearDisplay()', 'Очистить память изображения (на экране — после display()).'],
  ['setTextSize', 'oled.setTextSize(1)', 'Размер шрифта 1…4: знак 6 × 8 точек на размер.'],
  ['setTextColor', 'oled.setTextColor(SSD1306_WHITE)', 'Цвет текста.'],
  ['setCursor', 'oled.setCursor(0, 16)', 'Куда писать: x, y в точках. Строка n при размере 1 — y = 8·(n−1).'],
  ['display', 'oled.display()', 'Вывести нарисованное на экран.'],
  // адресные светодиоды SK6812 на плате (библиотека Adafruit NeoPixel)
  ['Adafruit_NeoPixel', 'Adafruit_NeoPixel leds(RGB_COUNT, RGB_PIN, NEO_GRB + NEO_KHZ800);', 'Восемь SK6812 на GP22, порядок цветов G, R, B.'],
  ['setPixelColor', 'leds.setPixelColor(0, 255, 0, 0)', 'Цвет светодиода i: красный, зелёный, синий 0…255 (видно после show()).'],
  ['setBrightness', 'leds.setBrightness(40)', 'Общая яркость 0…255.'],
  ['show', 'leds.show()', 'Отправить цвета в светодиоды.'],
  ['ColorHSV', 'leds.ColorHSV(hue)', 'Цвет по тону 0…65535 — для радуги.'],
];

export const ARDUINO_CONST = [
  ['HIGH', 'Логическая единица на выводе.'],
  ['LOW', 'Логический ноль на выводе.'],
  ['INPUT', 'Вывод как вход без подтяжки.'],
  ['INPUT_PULLUP', 'Вход с подтяжкой к питанию. Для кнопки: не нажата — HIGH.'],
  ['OUTPUT', 'Вывод как выход.'],
  ['CHANGE', 'Прерывание по любому фронту.'],
  ['RISING', 'Прерывание по переднему фронту.'],
  ['FALLING', 'Прерывание по заднему фронту.'],
  ['SSD1306_SWITCHCAPVCC', 'Питание дисплея от встроенного преобразователя — для begin().'],
  ['SSD1306_WHITE', 'Светящаяся точка дисплея.'],
  ['NEO_GRB', 'Порядок цветов SK6812: зелёный, красный, синий.'],
  ['NEO_KHZ800', 'Скорость сигнала адресных светодиодов 800 кГц.'],
];

/** Разбор файла распиновки (robot_pins_buba.h): #define ИМЯ значение // пояснение */
export function parsePinDefines(text) {
  const out = [];
  if (!text) return out;
  for (const line of text.split('\n')) {
    const m = /^\s*#define\s+([A-Z_][A-Z0-9_]*)\s+(\S+)\s*(?:\/\/\s*(.*))?$/.exec(line);
    if (m) out.push({ name: m[1], value: m[2], note: (m[3] || '').trim() });
  }
  return out;
}

/** Регистрирует подсказки и всплывающие описания для C++ в Monaco. */
export function registerArduino(monaco, pins) {
  const docOf = (text) => ({ value: text });

  monaco.languages.registerCompletionItemProvider('cpp', {
    triggerCharacters: ['.', '_'],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber,
        startColumn: word.startColumn, endColumn: word.endColumn };
      const K = monaco.languages.CompletionItemKind;
      const items = [];
      for (const p of pins) items.push({
        label: p.name, kind: K.Constant, insertText: p.name, range, sortText: '0' + p.name,
        detail: `вывод ${p.value}`, documentation: docOf(p.note || `Вывод робота ${p.name} = ${p.value}.`),
      });
      for (const [name, snippet, note] of ARDUINO_API) items.push({
        label: name, kind: K.Function, insertText: name, range, sortText: '1' + name,
        detail: snippet, documentation: docOf(note),
      });
      for (const [name, note] of ARDUINO_CONST) items.push({
        label: name, kind: K.Keyword, insertText: name, range, sortText: '2' + name, documentation: docOf(note),
      });
      return { suggestions: items };
    },
  });

  monaco.languages.registerHoverProvider('cpp', {
    provideHover(model, position) {
      const w = model.getWordAtPosition(position);
      if (!w) return null;
      const pin = pins.find((p) => p.name === w.word);
      if (pin) return { contents: [{ value: `**${pin.name}** — вывод ${pin.value}` }, { value: pin.note || '' }] };
      const api = ARDUINO_API.find((a) => a[0] === w.word || a[0].endsWith('.' + w.word));
      if (api) return { contents: [{ value: '`' + api[1] + '`' }, { value: api[2] }] };
      const c = ARDUINO_CONST.find((a) => a[0] === w.word);
      if (c) return { contents: [{ value: `**${c[0]}**` }, { value: c[1] }] };
      return null;
    },
  });
}

/** Ошибки arduino-cli → метки в редакторе. Формат: путь:строка:столбец: error: текст */
export function parseBuildErrors(log) {
  const out = [];
  for (const line of (log || '').split('\n')) {
    const m = /^(.*?):(\d+):(\d+):\s*(error|warning|ошибка|предупреждение):\s*(.+)$/i.exec(line);
    // file — имя файла без папки: по нему ошибка ставится на свою вкладку (sketch.ino — основной файл)
    if (m) out.push({ file: m[1].split(/[\\/]/).pop(), line: +m[2], col: +m[3], severity: /err|ошиб/i.test(m[4]) ? 8 : 4, message: m[5].trim() });
  }
  return out;
}
