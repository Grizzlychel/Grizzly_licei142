// Занятие 1. Привет, экран
// Решение: HELLO в первой строке экрана.
// Учебное поле, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "robot_pins.h"

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

void setup() {
  Serial.begin(115200);
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  if (!oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("Дисплей не отвечает");
    while (true) delay(1000);
  }
  oled.clearDisplay();
  oled.setTextSize(2);                 // крупно: судья читает размеры 1…4
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);                // строка 1
  oled.print("HELLO");
  oled.display();                      // без display() на экране ничего не появится
}

void loop() {}
