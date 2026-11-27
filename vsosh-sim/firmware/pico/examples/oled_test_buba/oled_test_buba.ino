// Проверка дисплея OLED SSD1306 128 × 64 (гнездо A3 платы 5.2.1G, шина I2C: SDA GP4, SCL GP5).
// Библиотеки не нужны: команды и картинка передаются через Wire.
//
// На экране: рамка, счётчик секунд крупными цифрами, два квадрата — кнопки SB1 и SB2
// (закрашен — нажата) и две полоски — датчики линии (длиннее — темнее под датчиком).
#include <Wire.h>
#include "robot_pins.h"

uint8_t fb[1024];                       // картинка: 8 страниц по 128 столбцов, бит 0 — верхняя точка

void dot(int x, int y, bool on = true) {
  if (x < 0 || x > 127 || y < 0 || y > 63) return;
  if (on) fb[(y >> 3) * 128 + x] |= 1 << (y & 7);
  else    fb[(y >> 3) * 128 + x] &= ~(1 << (y & 7));
}
void box(int x, int y, int w, int h, bool fill) {
  for (int i = 0; i < w; i++)
    for (int j = 0; j < h; j++)
      if (fill || i == 0 || j == 0 || i == w - 1 || j == h - 1) dot(x + i, y + j);
}

// Цифры 3 × 5 точек, по строке на три бита (старший — слева)
const uint8_t DIGITS[10][5] = {
  {7, 5, 5, 5, 7}, {2, 6, 2, 2, 7}, {7, 1, 7, 4, 7}, {7, 1, 7, 1, 7}, {5, 5, 7, 1, 1},
  {7, 4, 7, 1, 7}, {7, 4, 7, 5, 7}, {7, 1, 2, 2, 2}, {7, 5, 7, 5, 7}, {7, 5, 7, 1, 7}};
void digit(int x, int y, int d, int k) {            // k — размер точки
  for (int r = 0; r < 5; r++)
    for (int c = 0; c < 3; c++)
      if (DIGITS[d][r] & (4 >> c)) box(x + c * k, y + r * k, k, k, true);
}
void number(int x, int y, long v, int k) {
  char s[12]; ltoa(v, s, 10);
  for (int i = 0; s[i]; i++) digit(x + i * 4 * k, y, s[i] - '0', k);
}

void command(const uint8_t *c, int n) {
  Wire.beginTransmission(OLED_ADDR);
  Wire.write((uint8_t)0x00);                        // дальше — команды
  Wire.write(c, n);
  Wire.endTransmission();
}
void show() {
  const uint8_t window[] = {0x21, 0, 127, 0x22, 0, 7};   // окно на весь экран
  command(window, sizeof window);
  for (int i = 0; i < 1024; i += 16) {              // данные порциями по 16 байт
    Wire.beginTransmission(OLED_ADDR);
    Wire.write((uint8_t)0x40);
    Wire.write(fb + i, 16);
    Wire.endTransmission();
  }
}

void setup() {
  pinMode(BTN_1, INPUT); pinMode(BTN_2, INPUT);
  Serial.begin(115200);
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  Wire.setClock(400000);
  // выключить, вывод сплошным потоком, изображение прямо (0xA1, 0xC8), питание от преобразователя, включить
  const uint8_t init[] = {0xAE, 0x20, 0x00, 0xA1, 0xC8, 0xA8, 0x3F, 0xDA, 0x12, 0x8D, 0x14, 0x81, 0xCF, 0xA4, 0xA6, 0xAF};
  command(init, sizeof init);
}

void loop() {
  memset(fb, 0, sizeof fb);
  box(0, 0, 128, 64, false);
  number(6, 6, millis() / 1000, 6);                 // секунды
  box(6, 44, 14, 14, digitalRead(BTN_1) == HIGH);   // SB1
  box(24, 44, 14, 14, digitalRead(BTN_2) == HIGH);  // SB2
  int l = analogRead(LINE_L), r = analogRead(LINE_R);
  box(46, 44, map(l, 0, 1023, 1, 76), 6, true);     // датчик линии, левый
  box(46, 52, map(r, 0, 1023, 1, 76), 6, true);     // датчик линии, правый
  show();
  Serial.print("SB1:"); Serial.print(digitalRead(BTN_1));
  Serial.print(" SB2:"); Serial.print(digitalRead(BTN_2));
  Serial.print(" линия_Л:"); Serial.print(l); Serial.print(" линия_П:"); Serial.println(r);
  delay(100);
}
