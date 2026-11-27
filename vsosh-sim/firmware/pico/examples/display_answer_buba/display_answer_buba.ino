// Вывод ответа на дисплей OLED SSD1306 128 × 64 библиотекой Adafruit SSD1306 — так, как его читает судья.
// Гнездо A3 платы 5.2.1G, шина I2C: SDA GP4, SCL GP5, адрес 0x3C.
//
// Нужны библиотеки (Arduino IDE → «Управление библиотеками»): Adafruit SSD1306 и Adafruit GFX Library.
//
// Как судья читает экран: шрифт библиотеки по умолчанию (5 × 7, setTextSize 1…4),
// строка n — это setCursor(0, 8 * (n - 1)) при размере 1. Например, во второй день проверяются
// строки 1, 3 и 5: города с «открытиями», города только с «гипотезами» и контрольная сумма.
// Здесь значения — для примера; в решении их вычисляет программа.
//
// SB1 — показать ответ, SB2 — очистить экран. В строке 8 — секунды с начала работы.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "robot_pins.h"

Adafruit_SSD1306 oled(128, 64, &Wire, -1);
bool answer = true;                               // показывать ли ответ

void draw() {
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  if (answer) {
    oled.setCursor(0, 0);  oled.print("3,5,8");     // строка 1
    oled.setCursor(0, 16); oled.print("1,2,9");     // строка 3
    oled.setCursor(0, 32); oled.print(1234);        // строка 5
  }
  oled.setCursor(0, 56);                          // строка 8
  oled.print("t=");
  oled.print(millis() / 1000);
  oled.print(" s");
  oled.display();
}

void setup() {
  pinMode(BTN_1, INPUT); pinMode(BTN_2, INPUT);
  Serial.begin(115200);
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  if (!oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("Дисплей не отвечает: проверьте гнездо A3 и адрес 0x3C");
    while (true) delay(1000);
  }
  Serial.println("Дисплей готов");
}

void loop() {
  // кнопки платы: нажата — на выводе 1 (как в oled_test_buba)
  if (digitalRead(BTN_1) == HIGH) answer = true;
  if (digitalRead(BTN_2) == HIGH) answer = false;
  draw();
  delay(200);
}
