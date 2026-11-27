// Занятие 1. Привет, экран
// Заготовка: выведите HELLO в первой строке экрана.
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
  oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  // TODO: очистить экран, выбрать цвет текста, поставить курсор в начало строки 1,
  //       напечатать HELLO и показать кадр: clearDisplay, setTextColor, setCursor, print, display
}

void loop() {}
