#!/usr/bin/env python3
# Навесное оборудование робота «БУБА» (ВсОШ 2026/27): сервопривод MG996R в креплениях организаторов и хваты.
#
# Пишет модели в models/ и каталог robots/attachments/buba.json — оттуда редактор робота ставит навеску в профиль.
# Все детали — STL организаторов (models-src/buba/), сервопривод — MG996R.step (скачан пользователем).
#
# СК качалки (в ней заданы модели, коробки и капсулы): начало — торец вала, Z — ось вала наружу,
# X — рычаг в нейтрали, Y = Z × X. Единицы: мм (в GLB — метры).
#
# Варианты:
#   grip-g, grip-g-left — Г-образный хват крюком вправо или влево на горизонтальном креплении (одна серва);
#   grip-2g   — два двойных Г-образных хвата, левый и правый, на двух горизонтальных креплениях (две сервы);
#   frame-p   — П-образная рамка на вертикальном креплении с опорой (одна серва);
#   servo     — горизонтальное крепление с сервоприводом без хвата.
# Крепления защёлкиваются на направляющие передней стенки шасси — круглые пазы Ø6 по верхнему и нижнему
# краю стенки (x = 38,8 мм; z = 20,6 и 42,1 мм в СК робота). Посадка найдена совмещением сечений STL и шасси.
# Горизонтальные крепления стоят у боковых балок: середину нижнего паза занимают датчики линии.
#
# Запуск: python3 tools/step/buba_servo.py
import math, os, sys, json, numpy as np, trimesh
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from buba_lib import solids, paint

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'models-src', 'buba')
stl = lambda name: trimesh.load(os.path.join(SRC, name), force='mesh')

def mapped(m, f):
    m = m.copy(); m.vertices = f(m.vertices); return m

# ---------- MG996R (STEP) ----------
# Ось вала вдоль +X модели через (y, z) = (46,8; 97,6), торец вала x = 235,0; низ ушек x = 218,7.
# Середина между отверстиями ушек — z = 107,85: на 10,25 мм дальше от вала вдоль корпуса.
SHAFT = np.array([235.0, 46.8, 97.6])
def servo_to_horn(v):        # X_к = Y_м, Y_к = Z_м, Z_к = X_м (правая тройка)
    d = np.asarray(v) - SHAFT
    return np.stack([d[:, 1], d[:, 2], d[:, 0]], axis=1)
EAR_Z = 218.7 - 235.0        # низ ушек в СК качалки: −16,3 мм
EAR_MID_Y = 10.25            # середина отверстий ушек вдоль корпуса
servo = solids(os.path.join(SRC, 'MG996R.step'), lin=0.6, ang=0.9)
servo = [m for m in servo if abs(m.volume) > 30]    # без четырёх винтов крышки: 7,5 тыс. треугольников ради невидимой мелочи
servo = [mapped(m, servo_to_horn) for m in servo]
CASE_C = max(servo, key=lambda m: m.volume).bounds.mean(axis=0)   # центр корпуса в СК качалки
assert abs(CASE_C[1] - EAR_MID_Y) < 0.3

# ---------- Горизонтальное крепление (STL) ----------
# Окно под корпус: центр X 104,7 и Z 25,1 модели; ушки ложатся на торец Y = 111,97. Внизу (Z 0…15) — защёлка:
# пластина прижимается к передней стенке, крюк заходит в верхний паз, палец с выступом — в нижний.
# Посадка: x_робота = z + 34,0; z_робота = y − 65,0 (сечение защёлки совмещено с сечением стенки). Вал — вверх.
def hmount_to_horn(v):
    v = np.asarray(v)
    return np.stack([v[:, 2] - 25.1, v[:, 0] - 104.7 + EAR_MID_Y, v[:, 1] - 111.97 + EAR_Z], axis=1)
hmount = mapped(stl('servo-mount-horizontal.stl'), hmount_to_horn)

# ---------- Вертикальное крепление (STL) ----------
# Профиль выдавлен вдоль X (18 мм): стенки y 20…22 и 42…44 держат корпус шириной 20, отверстия ушек —
# z 3,75 и 51,75 (середина 27,75). Защёлка — разрезная бобышка Ø6 (центр y 18,0; z 36,75) и пластина
# z 43…45 при y 0…20. Крепление лежит гранью y = 20 на верхней плоскости шасси (z 44,15), бобышка — в верхнем
# пазу передней стенки, пластина прижата к стенке спереди; вал — поперёк робота, у переднего конца корпуса (z = 38).
#   x_робота = 38,8 + (z − 36,75);  z_робота = 44,15 + (y − 20).
# Сервопривод справа, вал смотрит влево (+Y робота): СК качалки X_к = z − 38 (вперёд), Y_к = 31,95 − y (вниз),
# Z_к = x − 34,3 (влево; ушки на грани x = 18). Так диски на ногах рамки смотрят вверх, когда рамка опущена,
# и не задевают балку (с сервоприводом слева дальний диск упирается в правую балку уже при 110°).
def vmount_to_horn(v):
    v = np.asarray(v)
    return np.stack([v[:, 2] - 38.0, 31.95 - v[:, 1], v[:, 0] - 18.0 + EAR_Z], axis=1)
vmount = mapped(stl('servo-mount-vertical.stl'), vmount_to_horn)
V_SHAFT = (38.8 + 38.0 - 36.75, 44.15 + 31.95 - 20)          # ось вала в СК робота: x 40,05; z 56,1
# Сервопривод в вертикальном креплении лежит длинной стороной вдоль X качалки (середина ушек — на −10,25)
servo_v = [mapped(m, lambda v: np.stack([-v[:, 1], v[:, 0], v[:, 2]], axis=1)) for m in servo]

# ---------- Хваты (STL) ----------
# Ступица у всех одна: снизу гнездо Ø11,5 глубиной 4,85 мм под ступицу качалки сервопривода, дно гнезда — 1,95 мм
# над торцом вала (низ хвата — на 2,9 мм ниже торца). Ступица качалки — models/buba-servo-horn.glb.
SEAT = -2.9
def grip_to_horn(hub):
    hub = np.asarray(hub)
    def f(v):
        g = np.asarray(v) - hub
        return np.stack([g[:, 2], -g[:, 1], g[:, 0] + SEAT], axis=1)   # рычаг (+Z модели) — вперёд, ось ступицы — вдоль вала
    return f

def caps(f, items):
    """Капсулы хвата: концы заданы в СК модели STL и переводятся тем же преобразованием, что и сетка."""
    out = []
    for cid, a, b, d in items:
        p = f(np.array([a, b], dtype=float))
        out.append({'id': cid, 'a': np.round(p[0], 2).tolist(), 'b': np.round(p[1], 2).tolist(), 'diameter_mm': d})
    return out

# Г-образный: ступица X 46,65…59,35, отверстие (y, z) = (99,8; 5,65); рычаг X 50…56 до z ≈ 117, крюк вдоль +Y до 159,4.
HUB_G = [46.65, 99.8, 5.65]
f_g = grip_to_horn(HUB_G)
grip_g = mapped(stl('grip-g.stl'), f_g)
caps_g = caps(f_g, [('arm', [53, 99.85, 12], [53, 102.65, 113.5], 7),
                    ('hook', [53, 102.65, 113.5], [53, 155.9, 113.5], 7)])
# Тот же хват крюком в другую сторону — зеркальная деталь (STL отражается в слайсере): Y СК качалки меняет знак.
def mirrored(m):
    m = m.copy(); m.vertices = m.vertices * [1, -1, 1]; m.faces = m.faces[:, ::-1]; return m
grip_g_left = mirrored(grip_g)
caps_g_left = [{**c, 'a': [c['a'][0], -c['a'][1], c['a'][2]], 'b': [c['b'][0], -c['b'][1], c['b'][2]]} for c in caps_g]

# Двойной Г-образный (левый — _1, правый — _2, зеркальны по Y): два рычага на 43,5 мм друг над другом вдоль вала,
# соединены перемычкой на z 57…64; крюки на концах рычагов. Для _2: y' = 123,93 − y.
HUB_2G1 = [0.0, 5.5, 5.65]
f_21 = grip_to_horn(HUB_2G1)
CAPS_2G = [('arm1', [6.4, 5.6, 12], [6.4, 7.6, 113.5], 7), ('hook1', [6.4, 7.6, 113.5], [6.4, 61.6, 113.5], 7),
           ('bridge', [6.4, 6.6, 60.5], [49.9, 6.6, 60.5], 7),
           ('arm2', [49.9, 6.8, 60.5], [49.9, 7.6, 113.5], 7), ('hook2', [49.9, 7.6, 113.5], [49.9, 61.6, 113.5], 7)]
grip_21 = mapped(stl('grip-2g-1.stl'), f_21)
caps_21 = caps(f_21, CAPS_2G)
mir = lambda p: [p[0], 123.93 - p[1], p[2]]
HUB_2G2 = mir(HUB_2G1)
f_22 = grip_to_horn(HUB_2G2)
grip_22 = mapped(stl('grip-2g-2.stl'), f_22)
caps_22 = caps(f_22, [(i, mir(a), mir(b), d) for i, a, b, d in CAPS_2G])

# П-образная рамка: та же ступица, что у Г-образного; ноги X 50…56 и 164…170, перекладина z 111…120;
# на правой ноге — отверстие Ø8 на той же оси: им рамка надевается на опору. Ось — вдоль X модели.
f_p = grip_to_horn(HUB_G)
frame_p = mapped(stl('frame-p.stl'), f_p)
caps_p = caps(f_p, [('leg1', [53, 99.85, 10], [53, 102.7, 115.5], 7.5), ('bar', [53, 102.7, 115.5], [167, 102.7, 115.5], 9),
                    ('leg2', [167, 102.7, 115.5], [167, 99.85, 10], 7.5)])
# Опора: бусина Ø6 (x, y) = (6; 3) входит в верхний паз передней стенки (x 38,8; z 42,1), ложемент Ø8 (6; 17,1)
# держит конец рамки; толщина 8 вдоль Z. Ложемент — на оси рамки там, где её отверстие Ø8 (X модели 170…178).
PIN_Z0 = 170 - HUB_G[0] + SEAT
_bead = np.array([38.8 - V_SHAFT[0], V_SHAFT[1] - 42.1])     # бусина в СК качалки (X — вперёд, Y — вниз)
_u = -_bead / np.linalg.norm(_bead)                            # от бусины к ложементу
def support_to_horn(v):
    v = np.asarray(v); a = v[:, 1] - 17.11; b = v[:, 0] - 6.0
    return np.stack([a * _u[0] + b * _u[1], a * _u[1] - b * _u[0], v[:, 2] + PIN_Z0], axis=1)
support = mapped(stl('frame-p-support.stl'), support_to_horn)

# ---------- модели ----------
BLACK, WHITE, ORANGE, BLUE = (28, 28, 30), (236, 236, 232), (240, 120, 30), (60, 120, 220)
def export(parts, name):
    sc = trimesh.Scene()
    for i, (m, rgb) in enumerate(parts):
        m = m.copy(); m.vertices = m.vertices / 1000.0; m.fix_normals(); sc.add_geometry(paint(m, rgb), node_name=f'{name}_{i}')
    dst = os.path.join(ROOT, 'models', name + '.glb'); sc.export(dst)
    return os.path.getsize(dst)

sizes = {
    'buba-servo-body': export([(m, BLACK) for m in servo] + [(hmount, WHITE)], 'buba-servo-body'),
    'buba-servo-vertical-body': export([(m, BLACK) for m in servo_v] + [(vmount, WHITE), (support, WHITE)], 'buba-servo-vertical-body'),
    'buba-grip-g': export([(grip_g, ORANGE)], 'buba-grip-g'),
    'buba-grip-g-left': export([(grip_g_left, ORANGE)], 'buba-grip-g-left'),
    'buba-grip-2g-left': export([(grip_21, ORANGE)], 'buba-grip-2g-left'),
    'buba-grip-2g-right': export([(grip_22, ORANGE)], 'buba-grip-2g-right'),
    'buba-frame-p': export([(frame_p, BLUE)], 'buba-frame-p'),
}

# ---------- каталог ----------
def box(m, cid, title):
    b = m.bounds
    return {'id': cid, 'title': title, 'center': np.round(b.mean(axis=0), 2).tolist(), 'size': np.round(b[1] - b[0], 2).tolist()}
servo_box = box(trimesh.util.concatenate(servo), 'servo', 'корпус MG996R с ушками')
servo_v_box = box(trimesh.util.concatenate(servo_v), 'servo', 'корпус MG996R с ушками')

def hull(m):
    """Вершины выпуклой оболочки хвата (мм, с шагом 0,5): по ним считаются стартовый габарит и проекция для судьи —
    капсулы скругляют углы крюков и занижают габарит на 1–2 мм."""
    v = np.unique(np.round(m.convex_hull.vertices * 2) / 2, axis=0)
    return v.tolist()
GRIP_MESH = {'buba-grip-g': grip_g, 'buba-grip-g-left': grip_g_left, 'buba-grip-2g-left': grip_21, 'buba-grip-2g-right': grip_22, 'buba-frame-p': frame_p}
def unit(body, boxes, grip_file, grip_caps, grip_title, mount, note, start_deg=None):
    # ступица качалки MG996R (models/buba-servo-horn.glb: Ø11,3, от верха корпуса до дна гнезда хвата) — на валу у всех вариантов
    asm = {'model_glb': {'body': '../models/' + body + '.glb', 'horn': '../models/buba-servo-horn.glb'}, 'collision_boxes_mm': boxes}
    if grip_file:
        asm['model_glb']['grip'] = '../models/' + grip_file + '.glb'
        asm['grip'] = {'title': grip_title, 'capsules': grip_caps, 'hull_mm': hull(GRIP_MESH[grip_file])}
    if start_deg is not None: asm['start_deg'] = start_deg
    return {'assembly': asm, 'mount': {**mount, 'note': note}}

def box_v(v, cid, title):
    return {'id': cid, 'title': title, 'center': np.round((v.min(0) + v.max(0)) / 2, 2).tolist(), 'size': np.round(v.max(0) - v.min(0), 2).tolist()}
# Горизонтальное крепление — две коробки: пластина с корпусом снаружи грани и крюки, которые заходят в пазы
# (только 12 мм посередине пластины). Одной коробкой пазовая часть растянулась бы на всю ширину пластины,
# и крепление «задевало» бы опоры и держатели, которых на деле не касается.
_face = -(59.1 - 38.8) + 6.0                                 # грань стенки в СК качалки: X = −14,3
_hv = hmount.vertices
H_BOXES = [box_v(_hv[_hv[:, 0] >= _face], 'mount', 'горизонтальное крепление'),
           box_v(_hv[_hv[:, 0] < _face], 'hooks', 'крюки крепления в пазах'), servo_box]
V_BOXES = [box(vmount, 'mount', 'вертикальное крепление'), servo_v_box, box(support, 'support', 'опора рамки')]
# Горизонтальное крепление защёлкивается на любую направляющую шасси: пазы Ø6 сверху и снизу идут вдоль передней
# стенки, внутренних граней балок, наружных боков и задней стенки (центры пазов сняты с сечений шасси; от паза до
# грани, к которой прижата пластина, везде 6,0 мм). Торец вала — на 20,3 мм снаружи от оси паза, на высоте 63,27 мм;
# рычаг в нейтрали смотрит от грани. Вдоль направляющей крепление сдвигается: range_mm — ход торца вала, при котором
# корпус крепления (в СК качалки Y от _hy[0] до _hy[1]) не выходит за концы прямого участка, зазор 0,5 мм.
H_OUT, H_Z = 59.1 - 38.8, 63.27
GAP = 0.5
_hy = [float(v) for v in hmount.bounds[:, 1]]
# Крюки горизонтального крепления заходят в пазы только на участке Y 4,25…16,25 СК качалки (12 мм); остальная
# пластина просто прилегает к грани и может свисать за конец паза.
_hy_grip = [4.25, 16.25]
def seat(sid, title, yaw, groove, g_lo, g_hi, o_lo, o_hi, out=H_OUT, z=H_Z, grip=_hy_grip, body=_hy, pitch=0):
    """groove — координата оси паза поперёк направляющей; g_lo…g_hi — где есть прямой паз, o_lo…o_hi — где деталь
    упрётся в стенку или балку (СК робота, вдоль направляющей). out — насколько начало СК детали вынесено от оси паза
    наружу, z — его высота; grip — чем деталь держится за паз, body — вся деталь (вдоль её оси Y).
    Ход: зацеп целиком в пазу, деталь не заходит в соседнюю стенку (зазор 0,5 мм)."""
    c, s_ = round(math.cos(math.radians(yaw))), round(math.sin(math.radians(yaw)))
    axis = 'y' if c else 'x'                               # вдоль чего сдвигается деталь
    ydir = c if c else -s_                                 # куда по этой оси смотрит +Y СК детали
    g = sorted([ydir * grip[0], ydir * grip[1]]); b = sorted([ydir * body[0], ydir * body[1]])
    origin = [groove + c * out, 0.0, z] if c else [0.0, groove + s_ * out, z]
    lo, hi = max(g_lo - g[0], o_lo + GAP - b[0]), min(g_hi - g[1], o_hi - GAP - b[1])
    assert lo <= hi + 1e-6, (sid, lo, hi)
    return {'id': sid, 'title': title, 'rotation_deg': [yaw, pitch, 0], 'origin_mm': [round(v, 2) for v in origin], 'slide': axis,
            'range_mm': [round(lo, 2), round(max(lo, hi), 2)]}
# Пазы сняты с сечений шасси через каждый миллиметр; дальше паз уходит в угол. Передняя стенка: паз идёт до y ±94,
# но перед стенкой при |y| > 77,5 стоят балки. Внутренний паз балки — от передней стенки (x 44,8) до x 94;
# за концом паза пластина может свисать; к передней стенке деталь подходит вплотную (скоба 49 мм при пазе 49,2 мм).
# Торцы балок (паз 20 мм) уже любой детали — мест там нет.
FREE = 1000.0                                              # стенки на пути нет
RAILS = [
    ('front', 'передняя стенка', 0, 38.8, -94.0, 94.0, -77.5, 77.5),
    ('beam-left', 'левая балка, внутренняя грань', -90, 83.5, 44.8, 94.0, 44.8 - GAP, FREE),
    ('beam-right', 'правая балка, внутренняя грань', 90, -83.5, 44.8, 94.0, 44.8 - GAP, FREE),
    ('side-left', 'левый бок', 90, 99.2, -89.0, 94.0, -FREE, FREE),
    ('side-right', 'правый бок', -90, -99.2, -89.0, 94.0, -FREE, FREE),
    ('rear', 'задняя стенка', 180, -99.25, -89.0, 89.0, -FREE, FREE),
]
# Торцы балок спереди: паз там 20 мм (y 81…101, сечения STEP). Деталь, которая уже паза (крюки крепления сервопривода
# 12 мм, клипса датчика линии 12 мм), ходит по нему; скоба шире паза (Sharp, HC-SR04 — 49 мм, скользящая опора —
# 20,5 мм) держится серединой: зацеп 20 мм посередине — ОЦЕНКА, края скобы выходят за паз, торец балки ей не мешает.
END_RAILS = [('beam-end-left', 'торец левой балки', 0, 99.25, 81.0, 101.0, -FREE, FREE),
             ('beam-end-right', 'торец правой балки', 0, 99.25, -101.0, -81.0, -FREE, FREE)]
END_GRIP = [-10.0, 10.0]
def end_grip(g): return g if g[1] - g[0] <= 20.0 else END_GRIP
SEATS = [seat(*r) for r in RAILS] + [seat(*r) for r in END_RAILS]

# --- Держатели датчиков (STL организаторов). Модели — в СК датчика: начало — точка измерения, X — куда смотрит
# датчик, Z — «верх» датчика. Скобы Sharp и HC-SR04 обхватывают направляющую высотой 25,5 мм: выступы скобы заходят
# в верхний и нижний пазы, пластина прижата к грани; середина скобы — на середине высоты направляющей (31,45 мм).
# Клипса датчика линии: бусина — в нижнем пазу, пластина — под стенкой (верх пластины 18,5 мм при низе стенки 18,65),
# модуль TCRT5000 привинчен к пластине снизу и смотрит в пол.
# Размеры самих датчиков — из их документации и по фото инструкции (ОЦЕНКА): Sharp GP2Y0A21 29,5 × 13 × 13,5 мм,
# HC-SR04 — плата 45 × 20 мм, излучатели Ø16 × 12 мм с шагом 26 мм, модуль TCRT5000 — плата 32 × 10 мм,
# датчик в 9 мм от переднего края, отверстие — в 14 мм.
RAIL_MID = (42.2 + 20.7) / 2
BLACK, PCB_BLUE, STEEL = (30, 30, 34), (30, 60, 150), (200, 202, 206)
def stl(name): return trimesh.load(os.path.join(SRC, name + '.stl'))
def bx(size, center):
    m = trimesh.creation.box(extents=size); m.apply_translation(center); return m
def cyl_x(d, h, center):
    m = trimesh.creation.cylinder(radius=d / 2, height=h, sections=32)
    m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0])); m.apply_translation(center); return m
def clip_to_sensor(m, depth):          # скоба: X_stl — поперёк направляющей, грань на стороне +Y, Z_stl — вдоль направляющей
    return mapped(m, lambda v: np.column_stack([-(v[:, 1] + depth), -(v[:, 2] - 24.5), v[:, 0] - 17.4]))
SHARP_D = 13.5                         # от пластины держателя до переднего края корпуса датчика
sharp = [(clip_to_sensor(stl('sharp-mount'), SHARP_D), BLACK),
         (bx((SHARP_D, 29.5, 13.0), (-SHARP_D / 2, 0, 0)), (40, 40, 44)), (bx((2.0, 44.5, 7.0), (-SHARP_D + 1.0, 0, 0)), (40, 40, 44)),
         (bx((0.4, 8.0, 8.0), (0.1, 9.0, 0)), (12, 12, 14)), (bx((0.4, 8.0, 8.0), (0.1, -9.0, 0)), (12, 12, 14))]
# Плата HC-SR04 вставляется в паз держателя: между торцами его рёбер (4,5 мм от края STL) и губками (2,8 мм) —
# паз 1,7 мм под плату 1,6 мм (сечения STL). Излучатели — 12 мм перед платой.
US_D = 12.0 - 2.9                      # от лицевой стороны платы в пазу до торцов излучателей
us = [(clip_to_sensor(stl('ultrasonic-mount'), US_D), (238, 238, 232)), (bx((1.6, 45.0, 20.0), (-12.8, 0, 0)), PCB_BLUE),
      (bx((2.5, 2.5, 10.2), (-14.85, 0, 0.0)), BLACK),                                     # колодка выводов сзади платы, посередине
      (cyl_x(16.0, 12.0, (-6.0, 13.0, 0)), STEEL), (cyl_x(16.0, 12.0, (-6.0, -13.0, 0)), STEEL),
      (cyl_x(12.5, 0.3, (0.1, 13.0, 0)), (60, 60, 64)), (cyl_x(12.5, 0.3, (0.1, -13.0, 0)), (60, 60, 64))]
# клипса датчика линии: бусина (x 3, z 3,7), пластина x 5…6,5; в СК датчика X = X_stl (вниз), Z = Z_stl (от стенки)
LINE_X0, LINE_HOLE = 6.5 + 1.6 + 7.0, 13.4
LINE_Z0 = LINE_HOLE + 5.0
line_clip = mapped(stl('line-sensor-mount'), lambda v: np.column_stack([v[:, 0] - LINE_X0, v[:, 1] - 6.05, v[:, 2] - LINE_Z0]))
pz = LINE_HOLE + 14.0 - 16.0 - LINE_Z0             # середина платы 32 мм вдоль Z
line = [(line_clip, BLACK), (bx((1.6, 10.0, 32.0), (6.5 + 0.8 - LINE_X0, 0, pz)), (20, 20, 22)),
        (bx((7.0, 10.2, 5.8), (-3.5, 0, 0)), (16, 16, 18)), (bx((5.0, 6.6, 6.6), (6.5 + 1.6 + 2.5 - LINE_X0, 0, pz - 4.0)), PCB_BLUE),
        (cyl_x(5.5, 2.0, (6.5 + 1.6 + 1.0 - LINE_X0, 0, -5.0)), STEEL)]
holder_sizes = {n: export(parts, n) for n, parts in (('buba-sharp-holder', sharp), ('buba-ultrasonic-holder', us), ('buba-line-holder', line))}
# Скользящая опора — «клипса-опора 20-128» (STL организаторов): защёлка на стенку. Стойка снаружи по грани, крюк сверху
# лежит на губке и заходит в верхний паз, кубик снизу прижат к дну шасси выступом в нижний паз (положение найдено по
# сечениям STL клипсы и STEP шасси через 1 мм по ширине; по высоте защёлка на 0,5 мм меньше стенки — натяг поровну).
# СК детали: начало — на оси паза на полу, X — наружу от грани (паз в 6 мм от грани), Y — вдоль направляющей, Z — вверх.
# Тефлоновая накладка Ø20 мм достаёт до пола: её толщина (7,58 мм вместе с гнездом 1,46 мм) — ОЦЕНКА.
CLIP_X0, CLIP_LIFT, CLIP_H, PAD_D, PAD_H = 14.75, 6.12, 44.26, 20.0, 6.12 + 1.46
clip = mapped(stl('clip-support'), lambda v: np.column_stack([CLIP_X0 - v[:, 0], v[:, 1] - 10.25, CLIP_LIFT + CLIP_H - v[:, 2]]))
# X и Z отражены вместе — это поворот на 180° вокруг Y, а не зеркало: грани остаются лицом наружу
pad = trimesh.creation.cylinder(radius=PAD_D / 2, height=PAD_H, sections=40); pad.apply_translation((CLIP_X0 - 10.25, 0, PAD_H / 2))
support = [(clip, WHITE), (pad, (250, 250, 250))]
holder_sizes['buba-support-clip'] = export(support, 'buba-support-clip')
def bbox(x0, x1, z0, z1, cid, title):
    return {'id': cid, 'title': title, 'center': [round((x0 + x1) / 2, 2), 0.0, round((z0 + z1) / 2, 2)],
            'size': [round(x1 - x0, 2), 20.5, round(z1 - z0, 2)]}
SUPPORT_BOXES = [bbox(CLIP_X0 - 20.5, CLIP_X0, 0.0, 18.6, 'foot', 'кубик с накладкой'),
                 bbox(CLIP_X0 - 15.1, CLIP_X0 - 5.4, 18.6, 50.4, 'clip', 'стойка и крюк')]
SUPPORT_GRIP = END_GRIP
def half(parts, axis=1):
    lo = min(m.bounds[0][axis] for m, _ in parts); hi = max(m.bounds[1][axis] for m, _ in parts); return [float(lo), float(hi)]
SENSOR_SEATS = {
    'ir_sharp': {'model': '../models/buba-sharp-holder.glb',
                 'box_mm': box(trimesh.util.concatenate([m for m, _ in sharp]), 'holder', 'Sharp в держателе'), 'grip_mm': half(sharp),
                 'seats': [seat(*r, out=6.0 + 5.0 + SHARP_D, z=RAIL_MID, grip=half(sharp), body=half(sharp)) for r in RAILS]
                          + [seat(*r, out=6.0 + 5.0 + SHARP_D, z=RAIL_MID, grip=end_grip(half(sharp)), body=half(sharp)) for r in END_RAILS]},
    'ultrasonic': {'model': '../models/buba-ultrasonic-holder.glb',
                   'box_mm': box(trimesh.util.concatenate([m for m, _ in us]), 'holder', 'HC-SR04 в держателе'), 'grip_mm': half(us),
                   'seats': [seat(*r, out=6.0 + 20.0 + US_D, z=RAIL_MID, grip=half(us), body=half(us)) for r in RAILS]
                            + [seat(*r, out=6.0 + 20.0 + US_D, z=RAIL_MID, grip=end_grip(half(us)), body=half(us)) for r in END_RAILS]},
    'line': {'model': '../models/buba-line-holder.glb',
             'box_mm': box(trimesh.util.concatenate([m for m, _ in line]), 'holder', 'TCRT5000 на клипсе'), 'grip_mm': half(line),
             'seats': [seat(*r, out=LINE_Z0 - 3.7, z=round(20.5 - (LINE_X0 - 3.0), 2), grip=end_grip(half(line)) if r in END_RAILS else half(line),
                            body=half(line), pitch=-90) for r in RAILS + END_RAILS]},
    'support': {'model': '../models/buba-support-clip.glb', 'boxes_mm': SUPPORT_BOXES, 'grip_mm': SUPPORT_GRIP,
                'pad_mm': {'center': [round(CLIP_X0 - 10.25, 2), 0.0, 0.0], 'diameter': PAD_D},
                'seats': [seat(*r, out=0.0, z=0.0, grip=SUPPORT_GRIP, body=[-10.25, 10.25]) for r in END_RAILS + RAILS]},
}
def on_seat(sid, along):
    st = next(q for q in SEATS if q['id'] == sid)
    along = st['range_mm'][0] if along == 'min' else st['range_mm'][1] if along == 'max' else along
    pos = list(st['origin_mm']); pos['xy'.index(st['slide'])] = along
    return {'position_mm': pos, 'rotation_deg': st['rotation_deg'], 'seat': sid}
FRONT = 'защёлкнуто на направляющую шасси: крюк — в верхнем пазу, палец — в нижнем, вал вверх'
RIGHT, LEFT = on_seat('front', 'min'), on_seat('front', 'max')    # у правой и у левой балки
P_NOTE = ('вертикальное крепление лежит на шасси у правой балки, бобышка — в верхнем пазу передней стенки, вал поперёк '
          'робота; опора — в том же пазу у левой балки. Рамка входит между балками с зазором 0,5 мм')

# --- Высотные опоры 100 и 180 мм (STL организаторов: брус и переходник с двумя бусинами Ø6, шаг 15,5 мм).
# Брус — та же направляющая, что у шасси, только двусторонняя: сечение 27,5 × 25,5 мм, на двух гранях по паре пазов.
# Переходник встаёт бусинами в два параллельных паза: на верху балки шасси это верхние пазы внутренней грани
# и бока (y 83,5 и 99,2 — шаг 15,7 мм), на стойке — пазы её боковой грани (Г-образная сборка, как на фото инструкции).
# СК опоры: начало — на привалочной грани посередине между бусинами, X — вдоль бруса от грани, Y — вдоль пазов, куда
# вставлены бусины, Z = X × Y. Бусины — в осях пазов (1,95 мм под гранью). Брус надет на переходник: на торце бруса
# крестовое гнездо «ласточкин хвост» глубиной 5,14 мм (сечения бруса), язык переходника входит в него целиком —
# торец бруса упирается в буртик переходника.
BEAD_X, BEAD_DEPTH = 2.99, 1.95
def post_part(name):
    m = stl(name)
    conn, bar = sorted(m.split(only_watertight=False), key=lambda q: q.bounds[0][0])
    shift_c = np.array([-(BEAD_X + BEAD_DEPTH), -13.75, -12.75])
    x0 = bar.bounds[0][0]
    socket = next(x for x in np.arange(x0, x0 + 10, 0.02) if len(bar.section(plane_origin=[x, 0, 0], plane_normal=[1, 0, 0]).entities) == 1) - x0
    shift_b = shift_c + [conn.bounds[1][0] - socket - x0, 0, 0]
    conn = mapped(conn, lambda v: v + shift_c); bar = mapped(bar, lambda v: v + shift_b)
    return conn, bar
POSTS = {}
for L, name in ((100, 'post-100'), (180, 'post-180')):
    conn, bar = post_part(name)
    gl = 'buba-post-%d' % L
    export([(conn, (238, 238, 232)), (bar, (238, 238, 232))], gl)
    POSTS[str(L)] = {'model': '../models/%s.glb' % gl, 'bar_mm': [round(float(bar.bounds[0][0]), 2), round(float(bar.bounds[1][0]), 2)],
                     'box_mm': box(trimesh.util.concatenate([conn, bar]), 'post', 'опора %d мм' % L)}
# Места опоры на балках: X опоры — вверх, Y — вдоль балки, Z — поперёк (к боку). Середина пары бусин — y ±91,35.
# Ход: обе бусины (брус 27,5 мм вдоль балки) целиком в пазах, которые на верху балки идут от x 44,8 до 94.
POST_SEATS = [
    {'id': 'beam-left', 'title': 'верх левой балки', 'origin_mm': [0.0, 91.35, 44.15], 'basis': [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
     'slide': 'x', 'range_mm': [44.8 + 13.75, 94.0 - 13.75]},
    {'id': 'beam-right', 'title': 'верх правой балки', 'origin_mm': [0.0, -91.35, 44.15], 'basis': [[0, 0, 1], [-1, 0, 0], [0, -1, 0]],
     'slide': 'x', 'range_mm': [44.8 + 13.75, 94.0 - 13.75]},
]
POSTS_NOTE = ('опоры 100 и 180 мм: стоят на верху балки (бусины переходника — в верхних пазах внутренней грани и бока), '
              'перекладина Г — на внутренней боковой грани стойки; держатели датчиков встают на рабочие грани бруса '
              '(сечение как у направляющей шасси) и переставляются вдоль него')

catalog = {
    'title': 'Навесное оборудование робота «БУБА»',
    'source': 'tools/step/buba_servo.py: STL организаторов из VSAR\\Новый робот, MG996R.step',
    'frame': 'СК качалки: начало — торец вала, Z — ось вала наружу, X — рычаг в нейтрали, Y = Z × X; мм',
    'seats_note': 'посадочные места горизонтального крепления: position = origin_mm, по оси slide — сдвиг в пределах range_mm',
    'seats': SEATS,
    'seat_grip_mm': _hy_grip,
    'rail_note': ('направляющая: паз передней стенки (x 38,8) и середина её высоты (z 31,45) — опорная линия; по ней '
                  'считается, где деталь стоит на любой другой направляющей, в том числе на опоре'),
    'rail': {'front_groove_x': 38.8, 'mid_z': RAIL_MID, 'groove_from_face': 6.0},
    'sensor_seats_note': 'держатели датчиков на тех же направляющих: модель в СК датчика и места; line — для line_L и line_R',
    'sensor_seats': SENSOR_SEATS,
    'posts_note': POSTS_NOTE,
    'posts': {'lengths': POSTS, 'seats': POST_SEATS, 'section_mm': [27.5, 25.5], 'groove_from_face_mm': 6.0},
    'items': [
        {'id': 'grip-g', 'title': 'Г-образный хват, крюк вправо',
         'servo': unit('buba-servo-body', H_BOXES, 'buba-grip-g', caps_g, 'Г-образный хват, крюк вправо', LEFT, FRONT)},
        {'id': 'grip-g-left', 'title': 'Г-образный хват, крюк влево',
         'servo': unit('buba-servo-body', H_BOXES, 'buba-grip-g-left', caps_g_left, 'Г-образный хват, крюк влево', RIGHT, FRONT)},
        {'id': 'grip-2g', 'title': 'Два двойных Г-образных хвата',
         # на старте хваты раскрыты на 45° от оси вперёд: в нейтрали крюки левого и правого хватов заходят
         # друг на друга, а рычаги, разведённые в стороны (180° и 0°), не помещаются в 300 мм по ширине
         'servo': unit('buba-servo-body', H_BOXES, 'buba-grip-2g-left', caps_21, 'двойной Г-образный хват, левый',
                       LEFT, FRONT + '; левый хват',
                       start_deg=135),
         'servo2': {'pin': 'SERVO_2', **unit('buba-servo-body', H_BOXES, 'buba-grip-2g-right', caps_22, 'двойной Г-образный хват, правый',
                       RIGHT, FRONT + '; правый хват',
                       start_deg=45)}},
        {'id': 'frame-p', 'title': 'П-образная рамка',
         'servo': unit('buba-servo-vertical-body', V_BOXES, 'buba-frame-p', caps_p, 'П-образная рамка',
                       # торец вала: у правого края стенки (крепление не заходит на балку), рамка — до левой балки;
                       # на старте рамка поднята (0°), 90° — горизонтально вперёд
                       {'position_mm': [round(V_SHAFT[0], 2), -43.45, round(V_SHAFT[1], 2)], 'rotation_deg': [0, 0, -90]}, P_NOTE,
                       start_deg=0)},
        {'id': 'servo', 'title': 'Сервопривод без хвата',
         'servo': unit('buba-servo-body', H_BOXES, None, None, None,
                       RIGHT, FRONT)},
    ],
}
dst = os.path.join(ROOT, 'robots', 'attachments', 'buba.json')
os.makedirs(os.path.dirname(dst), exist_ok=True)
with open(dst, 'w', encoding='utf-8') as fh:
    json.dump(catalog, fh, ensure_ascii=False, indent=2); fh.write('\n')
print(json.dumps({'glb_bytes': sizes, 'catalog': os.path.relpath(dst, ROOT)}, ensure_ascii=False))
