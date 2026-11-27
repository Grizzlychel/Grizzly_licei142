# Модель робота «БУБА» (ВсОШ 2026/27) для симулятора: шасси из STEP организаторов
# плюс колёса, моторы, опоры и плата, построенные по размерам из инструкции по сборке.
#
# Запуск: python3 tools/step/buba2glb.py models-src/buba/Chassis_VSOSH_3color.step models/robot-buba.glb
#
# СК шасси в STEP: плита лежит в плоскости XY, толщина по Z; ось моторов идёт вдоль X
# через y = −105,5, z = 0; балки (перед робота) уходят к y = −210,5; логотип на стороне +Z (верх).
# СК робота: X вперёд, Y влево, Z вверх, начало — центр габарита 210 × 210 на полу.
#   x_r = −(y_s + 105,25);  y_r = x_s + 10;  z_r = z_s + R_колеса
# В glTF: X вперёд, Y вверх, Z вправо (= −Y робота), метры, пол на высоте 0.
import os, sys, json, numpy as np, trimesh
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from buba_lib import solids, paint

WHEEL_D = 62.8          # диск с силиконовым кольцом 052-060-46, по инструкции
WHEEL_W = 10.0          # ОЦЕНКА: ширина шины по ширине колёсной ниши шасси (12,7 мм) с зазором
WHEEL_Y = 86.9          # центр колёсной ниши от оси робота, измерено по STEP
MOTOR_D, MOTOR_L = 25.0, 55.0      # JGA25-370: Ø25, длина с редуктором — ОЦЕНКА по типовому исполнению
# Плата 5.2.1G: контур — из Gerber (Edge_Cuts), детали — из файла координат монтажа (models-src/buba/board-5.2.1G-*).
# Четыре крепёжных отверстия платы (Gerber x 96,05 / 154,05; y −27,425 / −76,425 — шаг 58 × 49) совпадают
# с отверстиями шасси (x −89,9 / −40,9; y −37,7 / 20,3 в СК робота), отсюда привязка:
#   x_r = −y_g − 117,325;  y_r = x_g − 133,75   (поворот на 90°, плата по центру робота, кнопки — к переду).
# Плата на четырёх стойках 10 мм (инструкция по сборке), толщина 1,6 мм.
BOARD_Z0, BOARD_T = 10.0, 1.6
def board_to_robot(x, y): return (-y - 117.325, x - 133.75)

R = WHEEL_D / 2
def to_robot(v):       # СК шасси (мм) → СК робота (мм)
    return np.column_stack([-(v[:, 1] + 105.25), v[:, 0] + 10.0, v[:, 2] + R])
def to_gltf(v):        # СК робота (мм) → glTF (м)
    return np.column_stack([v[:, 0], v[:, 2], -v[:, 1]]) / 1000.0
def cyl_y(d, w, c):    # цилиндр с осью вдоль Y робота
    m = trimesh.creation.cylinder(radius=d / 2, height=w, sections=48)
    m.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0])); m.apply_translation(c); return m
def cyl_z(d, h, c):
    m = trimesh.creation.cylinder(radius=d / 2, height=h, sections=32); m.apply_translation(c); return m

src, dst = sys.argv[1], sys.argv[2]
parts = []
ss = sorted(solids(src), key=lambda m: -m.volume if m.is_volume else -len(m.faces))
body = ss[0]; body.vertices = to_robot(body.vertices)
parts.append(('шасси', paint(body, (236, 236, 232))))
for i, m in enumerate(ss[1:]):                       # логотип: буквы чёрные, скобки синие (как в 3color)
    m.vertices = to_robot(m.vertices)
    parts.append((f'логотип{i}', paint(m, (30, 30, 34))))
zb, zt = body.bounds[0][2], body.bounds[1][2]
for s, name in ((1, 'левое'), (-1, 'правое')):
    parts.append((f'колесо {name}', paint(cyl_y(WHEEL_D, WHEEL_W, (0.25, s * WHEEL_Y, R)), (40, 40, 44))))
    parts.append((f'диск {name}', paint(cyl_y(54.0, WHEEL_W + 0.6, (0.25, s * WHEEL_Y, R)), (228, 228, 224))))
    parts.append((f'мотор {name}', paint(cyl_y(MOTOR_D, MOTOR_L, (0.25, s * (WHEEL_Y - WHEEL_W / 2 - 4 - MOTOR_L / 2), R)), (170, 172, 178))))
SRC_DIR = os.path.dirname(os.path.abspath(src))
# Скользящие опоры («клипса-опора 20-128») в модель робота не входят: это переставляемые детали каталога навески
# (models/buba-support-clip.glb, посадка — tools/step/buba_servo.py). По инструкции: одна по центру сзади и две спереди
# на балках — места по умолчанию в профиле (mounts.items.support_*). Здесь — середины накладок для отчёта.
SUPPORTS = [[-103.75, 0.0], [103.75, 91.0], [103.75, -91.0]]
# --- плата
import re, math
def edge_outline(path):
    """Контур платы из Gerber Edge_Cuts: отрезки и дуги по порядку, круги (отверстия) пропускаются."""
    segs = []; cur = None; mode = 'G01'
    for line in open(path, encoding='utf-8'):
        line = line.strip()
        if line[:3] in ('G01', 'G02', 'G03'): mode = line[:3]; continue
        m = re.match(r'X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*', line)
        if not m: continue
        p = (int(m[1]) / 1e6, int(m[2]) / 1e6)
        if m[5] == '2': cur = p; continue
        if m[3] is not None:
            cx, cy = cur[0] + int(m[3]) / 1e6, cur[1] + int(m[4]) / 1e6
            if math.dist(cur, p) < 1e-6: cur = p; continue          # полный круг — отверстие
            a0, a1 = math.atan2(cur[1] - cy, cur[0] - cx), math.atan2(p[1] - cy, p[0] - cx)
            r = math.dist(cur, (cx, cy))
            if mode == 'G02' and a1 > a0: a1 -= 2 * math.pi            # по часовой
            if mode == 'G03' and a1 < a0: a1 += 2 * math.pi
            pts = [(cx + r * math.cos(a0 + (a1 - a0) * k / 8), cy + r * math.sin(a0 + (a1 - a0) * k / 8)) for k in range(9)]
            segs.append(pts)
        else:
            segs.append([cur, p])
        cur = p
    # сшить отрезки в замкнутые контуры: самый большой — край платы, остальные — прорези (пазы под крепёж модулей)
    rings = []
    while segs:
        ring = segs.pop(0)
        while math.dist(ring[0], ring[-1]) > 1e-3:
            end = ring[-1]
            k = min(range(len(segs)), key=lambda i: min(math.dist(end, segs[i][0]), math.dist(end, segs[i][-1])))
            s2 = segs.pop(k)
            assert min(math.dist(end, s2[0]), math.dist(end, s2[-1])) < 1e-3, 'контур платы не замкнут'
            if math.dist(end, s2[-1]) < math.dist(end, s2[0]): s2 = s2[::-1]
            ring += s2[1:]
        rings.append(ring[:-1])
    return rings
from shapely.geometry import Polygon
rings = sorted((Polygon([board_to_robot(x, y) for x, y in r]) for r in edge_outline(os.path.join(SRC_DIR, 'board-5.2.1G-edge-cuts.gbr'))),
               key=lambda q: -q.area)
poly = rings[0].buffer(0)
for slot in rings[1:]: poly = poly.difference(slot)
for hx, hy in ((96.05, -27.425), (154.05, -27.425), (96.05, -76.425), (154.05, -76.425), (96.404, -42.893), (133.892, -42.893)):
    poly = poly.difference(Polygon([board_to_robot(hx + 1.5 * math.cos(t), hy + 1.5 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 16, endpoint=False)]))
board_z = zt + BOARD_Z0
board = trimesh.creation.extrude_polygon(poly, BOARD_T); board.apply_translation((0, 0, board_z))
board_b = board.bounds.copy()
parts.append(('плата 5.2.1G', paint(board, (20, 110, 60))))
top = board_z + BOARD_T
# Верх платы — картинка из Gerber (медь, маска, шелкография): tools/step/board_texture.py → models-src/buba/board-top.png.
# Тонкая накладка поверх текстолита; UV — координаты Gerber в окне картинки (BOARD_VIEW из того же скрипта).
from PIL import Image
from board_texture import render_top
tex_png, (vx, vy, vw, vh) = render_top(os.path.join(SRC_DIR, 'gerber'), os.path.join(SRC_DIR, 'board-top.png'))
decal = trimesh.creation.extrude_polygon(poly, 0.03); decal.apply_translation((0, 0, top))
gx, gy = decal.vertices[:, 1] + 133.75, -decal.vertices[:, 0] - 117.325          # СК робота → Gerber
uv = np.column_stack([(gx - vx) / vw, 1 - (-gy - vy) / vh])                        # в SVG ось Y — вниз: y_svg = −y_g
decal.visual = trimesh.visual.TextureVisuals(uv=uv, material=trimesh.visual.material.PBRMaterial(
    baseColorTexture=Image.open(tex_png).convert('RGB'), metallicFactor=0.0, roughnessFactor=0.55))
parts.append(('плата 5.2.1G, верх', decal))

pos, rot = {}, {}
for row in open(os.path.join(SRC_DIR, 'board-5.2.1G-positions.csv'), encoding='utf-8-sig'):
    f = row.strip().split(',')
    if len(f) >= 4 and f[0] != 'Designator': pos[f[0]] = board_to_robot(float(f[1]), float(f[2])); rot[f[0]] = float(f[3]) + 90.0
BLACK, WHITE, GOLD, SILVER = (24, 24, 26), (238, 238, 232), (212, 175, 80), (190, 192, 196)
def box_xy(name, xy, size, rgb, z0=None, angle=0.0):
    m = trimesh.creation.box(extents=size)
    if angle: m.apply_transform(trimesh.transformations.rotation_matrix(math.radians(angle), [0, 0, 1]))
    m.apply_translation((xy[0], xy[1], (top if z0 is None else z0) + size[2] / 2))
    parts.append((name, paint(m, rgb)))
def box_at(name, size, rgb, z0=None):
    """Деталь по файлу монтажа: size — вдоль осей посадочного места, поворот — из файла."""
    box_xy(name, pos[name], size, rgb, z0, rot[name])
# Размеры корпусов ниже — типовые для таких деталей (ОЦЕНКА), места и повороты — из файла монтажа.
for sb in ('SB1', 'SB2'):                              # тактовые кнопки 6 × 6 мм
    box_at(sb, (6.0, 6.0, 3.5), (40, 40, 44)); x, y = pos[sb]
    parts.append((sb + ' толкатель', paint(cyl_z(3.5, 1.5, (x, y, top + 3.5 + 0.75)), (200, 40, 40) if sb == 'SB1' else (40, 90, 200))))
box_at('SB3', (4.5, 3.0, 1.8), SILVER); parts.append(('SB3 толкатель', paint(cyl_z(1.6, 0.6, (*pos['SB3'], top + 1.8 + 0.3)), BLACK)))
for i in range(8, 16):                                 # адресные светодиоды HL8…HL15: по шелкографии — корпус около 3,5 мм
    box_at(f'HL{i}', (3.5, 3.5, 1.4), WHITE)
for i in range(1, 8): box_at(f'HL{i}', (1.6, 0.8, 0.6), (250, 250, 235))   # индикаторные светодиоды 0603
for c in ('C1', 'C2', 'C4', 'C12'):                    # электролитические конденсаторы Ø6,3
    box_at(c, (6.6, 6.6, 1.2), BLACK)
    parts.append((c + ' корпус', paint(cyl_z(6.3, 6.5, (*pos[c], top + 1.2 + 3.25)), SILVER)))
for ic, size in (('DA1', (6.5, 6.1, 2.3)), ('DA2', (6.5, 3.5, 1.6)), ('DD1', (4.9, 3.9, 1.5)), ('DD2', (4.9, 3.9, 1.5)),
                 ('D1', (4.3, 2.6, 2.2)), ('D2', (4.3, 2.6, 2.2)), ('D3', (4.3, 2.6, 2.2)), ('FU1', (7.4, 5.1, 2.0))):
    box_at(ic, size, (150, 120, 60) if ic == 'FU1' else BLACK)
for x_ in ('X1', 'X2'):                                # разъёмы моторов JST PH 2,0 на 6 контактов, угловые
    box_at(x_, (13.9, 7.6, 4.8), WHITE)
box_at('X9', (7.9, 4.5, 6.0), WHITE)                   # JST PH на 3 контакта
box_at('X3', (10.2, 5.2, 9.0), (240, 200, 40))         # XT30
# Штыревые разъёмы и гнёзда шага 2,54: по отверстиям из файла сверловки — колодка на каждое отверстие
holes = []
for line in open(os.path.join(SRC_DIR, 'gerber', 'vseros-PTH.drl'), encoding='utf-8'):
    m_ = re.match(r'X(-?[\d.]+)Y(-?[\d.]+)', line.strip())
    if line.startswith('T') and 'C' not in line: tool = line.strip()
    if m_ and tool in ('T5', 'T6', 'T7'): holes.append(board_to_robot(float(m_[1]), float(m_[2])))
    # гнездо дисплея A3 сверлится тоньше (T3, Ø0,762): четыре отверстия в ряд у метки A3
    elif m_ and tool == 'T3' and np.linalg.norm(np.array(board_to_robot(float(m_[1]), float(m_[2]))) - np.array(pos['A3'])) < 6.0:
        holes.append(board_to_robot(float(m_[1]), float(m_[2])))
holes = np.array(holes)
def cluster(seed):                                     # цепочка отверстий с шагом 2,54 мм от ближайшего к метке разъёма
    todo = [int(np.argmin(np.linalg.norm(holes - seed, axis=1)))]; got = set(todo)
    if np.linalg.norm(holes[todo[0]] - seed) > 3.0: return set()
    while todo:
        k = todo.pop()
        for n in np.nonzero(np.abs(np.linalg.norm(holes - holes[k], axis=1) - 2.54) < 0.08)[0]:
            if int(n) not in got: got.add(int(n)); todo.append(int(n))
    return got
SOCKETS = ('X4', 'X5', 'A3', 'XS1', 'XS2')             # гнёзда: в них вставляются Pico, дисплей и дальномер
done = set(); n_pin = n_sock = 0
for name in SOCKETS + tuple(k for k in pos if k[0] == 'X' and k not in SOCKETS and k not in ('X1', 'X2', 'X3', 'X9')):
    for k in sorted(cluster(np.array(pos[name])) - done):
        done.add(k); xy = holes[k]
        if name in SOCKETS: box_xy(f'гнездо {k}', xy, (2.54, 2.54, 8.5), BLACK); n_sock += 1
        else:
            box_xy(f'колодка {k}', xy, (2.54, 2.54, 2.5), BLACK); box_xy(f'штырь {k}', xy, (0.64, 0.64, 8.5), GOLD); n_pin += 1
# Raspberry Pi Pico на гнёздах X4 и X5 (высота гнезда 8,5 мм — типовая), USB — к левому борту
px, py = (np.array(pos['X4']) + np.array(pos['X5'])) / 2
row = np.array(sorted(cluster(np.array(pos['X4'])))); py = float(holes[row][:, 1].mean())
pz = top + 8.5
box_xy('Raspberry Pi Pico', (px, py), (21.0, 51.0, 1.0), (30, 120, 70), pz)
box_xy('RP2040', (px, py - 2.0), (7.0, 7.0, 0.9), BLACK, pz + 1.0)
box_xy('Pico USB', (px, py + 51.0 / 2 - 2.2), (7.5, 5.6, 2.6), SILVER, pz + 1.0)
box_xy('Pico BOOTSEL', (px + 3.5, py + 12.5), (3.5, 4.2, 1.6), WHITE, pz + 1.0)
for sgn in (-1, 1):                                    # ряды паек выводов по краям модуля
    box_xy(f'Pico выводы {sgn}', (px + sgn * 8.89, py), (1.6, 49.5, 0.25), GOLD, pz + 1.0)

# --- батарейный отсек снизу (STL организаторов). Четыре отверстия М3 отсека (шаг 46 × 86) совпадают с отверстиями
# плиты шасси x −85,2 / −39,2; y −42,5 / 43,5 (сечение STEP): дно отсека прижато к низу плиты (41,1 мм),
# ячейки смотрят в пол. Ячейки 18650 (Ø18,5 × 65 мм, зелёная оболочка — как на фото инструкции) лежат на дне.
def stl_part(name):
    return trimesh.load(os.path.join(SRC_DIR, name + '.stl'))
PLATE_LOW = 41.1
bat = stl_part('battery-holder')
BX0, BY0 = (13.1 + 59.1) / 2, (51.03 + 137.03) / 2           # середина отверстий отсека
BXR, BYR = (-85.2 - 39.2) / 2, (-42.5 + 43.5) / 2              # середина отверстий плиты
def bat_to_robot(v):                                          # поворот на 180° вокруг Y: дно отсека — вверх
    return np.column_stack([BXR - (v[:, 0] - BX0), BYR + (v[:, 1] - BY0), PLATE_LOW - (v[:, 2] - 101.5)])
bat.vertices = bat_to_robot(bat.vertices)
parts.append(('батарейный отсек', paint(bat, (30, 30, 34))))
for cx in (13.5, 34.0, 53.75):                                # середины трёх ложементов по сечению отсека
    c = bat_to_robot(np.array([[cx, BY0, 107.5 + 9.25]]))[0]
    parts.append((f'аккумулятор {cx}', paint(cyl_y(18.5, 65.0, c), (60, 150, 70))))

# --- опора макетной платы: два отверстия опоры совпадают с отверстиями платы 5.2.1G (Gerber x 96,404 / 133,892;
# y −42,893), опора стоит на плате. Макетная плата на 170 точек 47 × 35 × 8,5 мм — типовая (ОЦЕНКА).
bb = stl_part('breadboard-mount')
bb.vertices = np.column_stack([*np.array([board_to_robot(x, y - 11.5 - 42.893) for x, y in bb.vertices[:, :2]]).T, bb.vertices[:, 2] + top])
parts.append(('опора макетной платы', paint(bb, (238, 238, 232))))
bx_, by_ = board_to_robot((92.6 + 137.6) / 2, (9 + 24) / 2 - 11.5 - 42.893)
box_xy('макетная плата', (bx_, by_), (35.0, 47.0, 8.5), (245, 245, 240), top + 25.0)
# верх макетной платы: 17 рядов по 10 гнёзд шага 2,54 с канавкой посередине — картинкой
from PIL import ImageDraw
BB_PX = 20                                                   # точек картинки на миллиметр
bb_img = Image.new('RGB', (47 * BB_PX, 35 * BB_PX), (246, 246, 240)); d_ = ImageDraw.Draw(bb_img)
for i in range(17):
    for j in range(10):
        cx_ = (47 / 2 + (i - 8) * 2.54) * BB_PX; cy_ = (35 / 2 + (j - 4.5) * 2.54 + (1.27 if j > 4 else -1.27)) * BB_PX
        d_.rectangle([cx_ - 0.5 * BB_PX, cy_ - 0.5 * BB_PX, cx_ + 0.5 * BB_PX, cy_ + 0.5 * BB_PX], fill=(70, 70, 72))
d_.rectangle([0, (35 / 2 - 1.0) * BB_PX, 47 * BB_PX, (35 / 2 + 1.0) * BB_PX], fill=(214, 214, 206))
bb_top = trimesh.creation.box(extents=(35.0, 47.0, 0.02)); bb_top.apply_translation((bx_, by_, top + 25.0 + 8.5 + 0.01))
u_ = (bb_top.vertices[:, 1] - (by_ - 23.5)) / 47.0; v_ = (bb_top.vertices[:, 0] - (bx_ - 17.5)) / 35.0
bb_top.visual = trimesh.visual.TextureVisuals(uv=np.column_stack([u_, v_]), material=trimesh.visual.material.PBRMaterial(
    baseColorTexture=bb_img, metallicFactor=0.0, roughnessFactor=0.7))
parts.append(('макетная плата, верх', bb_top))

# --- A2 — понижающий преобразователь «mini 560 pro» (схема Э3, лист 2: 3S → 5 В на сервоприводы, светодиоды и
# дисплей). Места — четыре площадки 7,0 × 5,08 мм по меди Gerber: вход (12V IN) у y −32,77, выход (5V OUT) у
# y −3,78, ряды x −80,03 / −68,57. Модуль 33 × 18 × 5,4 мм (размеры продавцов), лежит площадками на плате под
# мостиком опоры макетной платы: просвет между её ножками — 32,8 мм, поэтому длина модуля взята 32,4 мм.
# Расположение деталей на модуле — ОЦЕНКА.
A2_C = ((-80.03 - 68.57) / 2, (-32.77 - 3.78) / 2)
box_xy('A2 плата модуля', A2_C, (18.0, 32.4, 1.2), (30, 80, 170), top)
for dy in (-14.2, 14.2):                                  # полуотверстия-контакты по коротким краям
    for dx in (-5.73, 5.73):
        box_xy(f'A2 контакт {dx} {dy}', (A2_C[0] + dx, A2_C[1] + dy), (4.5, 3.0, 1.3), GOLD, top - 0.05)
box_xy('A2 дроссель', (A2_C[0], A2_C[1] + 3.0), (10.0, 10.0, 4.2), (58, 58, 62), top + 1.2)
box_xy('A2 микросхема', (A2_C[0] + 2.5, A2_C[1] - 9.0), (4.0, 5.0, 1.5), BLACK, top + 1.2)
for k, dy in enumerate((-13.5, 11.5)):                    # керамические конденсаторы входа и выхода
    box_xy(f'A2 конденсатор {k}', (A2_C[0] - 4.5, A2_C[1] + dy), (3.2, 1.6, 1.6), (150, 120, 70), top + 1.2)
    box_xy(f'A2 конденсатор {k}b', (A2_C[0] + 4.5, A2_C[1] + dy), (3.2, 1.6, 1.6), (150, 120, 70), top + 1.2)

# --- органы питания в шасси (вырезы — по сечениям STEP): кнопка с фиксацией — отверстие Ø12 в плите (−85,25; 85);
# цифровой вольтметр 22 × 10 × 8,5 мм (инструкция) — окно 23 × 11 мм в задней стенке, середина y −50, z 31,5;
# гнездо DC5521 — отверстие Ø9 в задней стенке, середина y 73,25, z 31,4. Сами изделия — типовые (ОЦЕНКА формы).
def cyl_x(d, h, c):
    m = trimesh.creation.cylinder(radius=d / 2, height=h, sections=40)
    m.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [0, 1, 0])); m.apply_translation(c); return m
REAR = -105.25
VM = dict(center=(REAR, -50.0, 31.5), size=(22.0, 10.0, 8.5))
box_xy('вольтметр корпус', (REAR + 8.5 / 2 + 0.3, -50.0), (8.5, 22.0, 10.0), (20, 20, 22), 31.5 - 5.0)
box_xy('вольтметр стекло', (REAR + 0.15, -50.0), (0.3, 19.0, 7.5), (50, 6, 6), 31.5 - 3.75)
JACK = (REAR, 73.25, 31.4)
parts.append(('гнездо питания гайка', paint(cyl_x(11.0, 1.6, (REAR - 0.8, JACK[1], JACK[2])), SILVER)))
parts.append(('гнездо питания корпус', paint(cyl_x(8.0, 14.0, (REAR + 7.0, JACK[1], JACK[2])), (150, 152, 156))))
parts.append(('гнездо питания канал', paint(cyl_x(5.5, 0.4, (REAR - 1.65, JACK[1], JACK[2])), BLACK)))
parts.append(('гнездо питания штырь', paint(cyl_x(2.1, 3.0, (REAR - 0.5, JACK[1], JACK[2])), GOLD)))
BTN = (-85.25, 85.0)
PLATE_TOP = 44.15
parts.append(('кнопка питания кольцо', paint(cyl_z(14.0, 1.0, (*BTN, PLATE_TOP + 0.5)), SILVER)))
parts.append(('кнопка питания толкатель', paint(cyl_z(9.5, 1.8, (*BTN, PLATE_TOP + 1.0 + 0.9)), (205, 207, 210))))
parts.append(('кнопка питания корпус', paint(cyl_z(12.0, 18.0, (*BTN, PLATE_TOP - 9.0)), (150, 152, 156))))

sc = trimesh.Scene()
for name, m in parts:
    m.vertices = to_gltf(np.asarray(m.vertices)); m.fix_normals() if name != 'шасси' else None
    sc.add_geometry(m, node_name=name, geom_name=name)
sc.export(dst)
lo = np.min([m.bounds[0] for _, m in parts], axis=0) * 1000; hi = np.max([m.bounds[1] for _, m in parts], axis=0) * 1000
info = dict(wheel_d=WHEEL_D, wheel_w=WHEEL_W, wheel_center_y=WHEEL_Y, axle_x=0.25, chassis_z=[round(float(zb), 2), round(float(zt), 2)],
            supports=SUPPORTS, board_bounds=np.round(board_b, 2).tolist(), board_top_z=round(float(top), 2),
            buttons={k: [round(v, 2) for v in pos[k]] for k in ('SB1', 'SB2')}, leds_x=round(pos['HL8'][0], 2),
            leds_y=[round(pos['HL15'][1], 2), round(pos['HL8'][1], 2)], pico=[round(float(px), 2), round(float(py), 2)],
            board_area_mm2=round(poly.area, 1), board_slots=len(rings) - 1, header_pins=n_pin, socket_pins=n_sock,
            bbox_gltf_mm=[lo.round(1).tolist(), hi.round(1).tolist()], triangles=int(sum(len(m.faces) for _, m in parts)))
print(json.dumps(info, ensure_ascii=False))
