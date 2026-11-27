// Занятие 7. Сосчитай черты
// Решение: 1625 мм по энкодеру, на ходу счёт черт левым датчиком линии с гистерезисом, ответ на экран.
// Учебное поле 2, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

volatile long encL = 0, encR = 0;
void isrL() { encL += (digitalRead(ENC_L_A) == digitalRead(ENC_L_B)) ? 1 : -1; }
void isrR() { encR += (digitalRead(ENC_R_A) == digitalRead(ENC_R_B)) ? 1 : -1; }
long countsL() { noInterrupts(); long v = encL; interrupts(); return v; }

// Один мотор: v от −255 (назад) до 255 (вперёд)
void motor(int in1, int in2, int v) {
  v = constrain(v, -255, 255);
  if (v >= 0) { analogWrite(in1, v); analogWrite(in2, 0); }
  else        { analogWrite(in1, 0); analogWrite(in2, -v); }
}
void drive(int l, int r) { motor(MOTOR_L_IN1, MOTOR_L_IN2, l); motor(MOTOR_R_IN1, MOTOR_R_IN2, r); }
void brake() {      // оба входа 1 — торможение
  analogWrite(MOTOR_L_IN1, 255); analogWrite(MOTOR_L_IN2, 255);
  analogWrite(MOTOR_R_IN1, 255); analogWrite(MOTOR_R_IN2, 255);
}
void stopMotors() { drive(0, 0); }  // оба входа 0 — выбег

void setupRobot() {
  Serial.begin(115200);
  pinMode(BTN_1, INPUT);
  pinMode(ENC_L_A, INPUT); pinMode(ENC_L_B, INPUT); pinMode(ENC_R_A, INPUT); pinMode(ENC_R_B, INPUT);
  attachInterrupt(digitalPinToInterrupt(ENC_L_A), isrL, CHANGE);
  attachInterrupt(digitalPinToInterrupt(ENC_R_A), isrR, CHANGE);
  stopMotors();
}

// Ждать нажатия SB1 (кнопка «Старт» в панели заданий нажимает её сама). Нажата — HIGH.
void waitStart() {
  while (digitalRead(BTN_1) == LOW) delay(1);
  delay(200);
}


Adafruit_SSD1306 oled(128, 64, &Wire, -1);
void setupOled() {
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  oled.clearDisplay(); oled.display();
}

const int ON_LINE = 600, OFF_LINE = 300;   // гистерезис: черта началась выше 600, кончилась ниже 300
int stripes = 0;
bool onBlack = false;

void countStripes() {
  int v = analogRead(LINE_L);
  if (!onBlack && v > ON_LINE) { onBlack = true; stripes++; }
  else if (onBlack && v < OFF_LINE) onBlack = false;
}

void setup() {
  setupRobot();
  setupOled();
  waitStart();
  // та же езда, что move(), но с подсчётом черт на каждом шаге
  long c0 = countsL(), target = (long)(1625 * COUNTS_PER_MM);
  drive(160, 160);
  while (true) {
    countStripes();
    long left = target - labs(countsL() - c0);
    if (left <= 0) break;
    if (left < 60 * COUNTS_PER_MM) drive(96, 96);
    delay(1);
  }
  brake(); delay(300); stopMotors();
  oled.setTextSize(2); oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0); oled.print(stripes);   // строка 1 — ответ
  oled.display();
  Serial.print("Черт: "); Serial.println(stripes);
}

void loop() {}
