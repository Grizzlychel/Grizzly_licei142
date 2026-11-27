# Общие функции построителей моделей робота «БУБА»: чтение STEP в сетки и окраска.
import sys, json, numpy as np, trimesh
from OCP.STEPControl import STEPControl_Reader
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_SOLID, TopAbs_REVERSED
from OCP.TopoDS import TopoDS
from OCP.BRep import BRep_Tool
from OCP.TopLoc import TopLoc_Location

def solids(path, lin=0.15, ang=0.35):
    r = STEPControl_Reader(); r.ReadFile(path); r.TransferRoots(); shp = r.OneShape()
    BRepMesh_IncrementalMesh(shp, lin, False, ang, True)
    out = []; exs = TopExp_Explorer(shp, TopAbs_SOLID)
    while exs.More():
        V = []; F = []; ex = TopExp_Explorer(exs.Current(), TopAbs_FACE)
        while ex.More():
            f = TopoDS.Face(ex.Current()); loc = TopLoc_Location(); t = BRep_Tool.Triangulation_s(f, loc)
            if t is not None:
                tr = loc.Transformation(); base = len(V)
                for i in range(1, t.NbNodes() + 1):
                    p = t.Node(i).Transformed(tr); V.append((p.X(), p.Y(), p.Z()))
                rev = f.Orientation() == TopAbs_REVERSED
                for i in range(1, t.NbTriangles() + 1):
                    a, b, c = t.Triangle(i).Get()
                    F.append((base + a - 1, base + c - 1, base + b - 1) if rev else (base + a - 1, base + b - 1, base + c - 1))
            ex.Next()
        out.append(trimesh.Trimesh(np.array(V), np.array(F), process=False)); exs.Next()
    return out

def paint(m, rgb): m.visual = trimesh.visual.ColorVisuals(m, face_colors=np.tile(np.array([*rgb, 255], dtype=np.uint8), (len(m.faces), 1))); return m
