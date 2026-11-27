// Проверка адресных светодиодов SK6812 на плате 5.2.1G (8 шт., вывод GP22, разъём X9 «Адресная лента»).
//
// Нужна библиотека Adafruit NeoPixel (Arduino IDE → «Управление библиотеками»).
//
// SB1 — следующий режим, номер режима выводится в монитор порта:
//   1 — светодиоды по очереди: красный, зелёный, синий (проверка порядка цветов и цепочки)
//   2 — бегущий огонь
//   3 — радуга
//   4 — светодиоды показывают датчики линии: левые четыре — левый датчик, правые — правый
//       (зелёный — белое поле, красный — чёрная линия)
#include <Adafruit_NeoPixel.h>
#include "robot_pins.h"

Adafruit_NeoPixel leds(RGB_COUNT, RGB_PIN, NEO_GRB + NEO_KHZ800);   // SK6812: порядок цветов G, R, B
const int MODES = 4;
int mode = 1;
bool was1 = false;
const int LINE_LEVEL = 512;                       // порог датчика линии: выше — чёрное

bool pressed() {                                  // нажатие SB1 (кнопка платы даёт «1»)
  bool now = digitalRead(BTN_1) == HIGH;
  bool edge = now && !was1;
  was1 = now;
  return edge;
}

void setup() {
  pinMode(BTN_1, INPUT);
  Serial.begin(115200);
  leds.begin();
  leds.setBrightness(40);                         // ярко на полную не нужно: 8 светодиодов по 60 мА
  leds.show();
  Serial.println("Режим 1: красный, зелёный, синий по очереди");
}

void loop() {
  if (pressed()) {
    mode = mode % MODES + 1;
    Serial.print("Режим "); Serial.println(mode);
  }
  unsigned long t = millis();
  leds.clear();
  if (mode == 1) {                                // каждый светодиод — свой цвет, сдвиг раз в полсекунды
    int s = (t / 500) % 3;
    for (int i = 0; i < RGB_COUNT; i++) {
      int c = (i + s) % 3;
      leds.setPixelColor(i, c == 0 ? 255 : 0, c == 1 ? 255 : 0, c == 2 ? 255 : 0);
    }
  } else if (mode == 2) {                         // один огонёк бежит по цепочке
    leds.setPixelColor((t / 120) % RGB_COUNT, 255, 160, 0);
  } else if (mode == 3) {                         // радуга, оборот за 2 с
    for (int i = 0; i < RGB_COUNT; i++)
      leds.setPixelColor(i, leds.ColorHSV((uint16_t)(t * 32 + i * 65536L / RGB_COUNT)));
  } else {                                        // датчики линии
    bool blackL = analogRead(LINE_L) > LINE_LEVEL, blackR = analogRead(LINE_R) > LINE_LEVEL;
    for (int i = 0; i < RGB_COUNT; i++) {
      bool black = i < RGB_COUNT / 2 ? blackL : blackR;
      leds.setPixelColor(i, black ? 255 : 0, black ? 0 : 255, 0);
    }
  }
  leds.show();
  delay(20);
}
