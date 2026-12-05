#!/usr/bin/env python3
"""预设分子几何自检 —— 改动任何构造函数后必跑。

用法:
    python scripts/verify.py

全部通过会打印 "ALL PASS"。任何一个指标超出容差就非零退出。
角度一律用 IUPAC 标准定义, 二面角用 atan2 公式(带符号), 不要用简化点积式
—— 简化式会丢符号, 曾经因此把"反式180°"误判成"111.5° 通过"。
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chem_molecule as cm  # noqa: E402

ANG_TOL = 0.15   # 度
LEN_TOL = 0.02   # Å
DIA_TOL = 0.30   # 度


def ang(a, b, c):
    """b 处的键角 a-b-c(度)。"""
    v1 = [a[i] - b[i] for i in range(3)]
    v2 = [c[i] - b[i] for i in range(3)]
    n1 = math.sqrt(sum(x * x for x in v1))
    n2 = math.sqrt(sum(x * x for x in v2))
    if n1 < 1e-9 or n2 < 1e-9:
        return float("nan")
    cs = sum(v1[i] * v2[i] for i in range(3)) / (n1 * n2)
    return math.degrees(math.acos(max(-1.0, min(1.0, cs))))


def dihedral(p0, p1, p2, p3):
    """IUPAC 标准二面角 p0-p1-p2-p3(度, 带符号, (-180, 180])。

    b1=p1-p0, b2=p2-p1, b3=p3-p2; n1=b1 x b2, n2=b2 x b3
    atan2( (n1 x n2)·b2/|b2|, n1·n2 )
    """
    b1 = [p1[i] - p0[i] for i in range(3)]
    b2 = [p2[i] - p1[i] for i in range(3)]
    b3 = [p3[i] - p2[i] for i in range(3)]
    n1 = [b1[1] * b2[2] - b1[2] * b2[1],
          b1[2] * b2[0] - b1[0] * b2[2],
          b1[0] * b2[1] - b1[1] * b2[0]]
    n2 = [b2[1] * b3[2] - b2[2] * b3[1],
          b2[2] * b3[0] - b2[0] * b3[2],
          b2[0] * b3[1] - b2[1] * b3[0]]
    lb2 = math.sqrt(sum(x * x for x in b2)) or 1e-9
    cross = [n1[1] * n2[2] - n1[2] * n2[1],
             n1[2] * n2[0] - n1[0] * n2[2],
             n1[0] * n2[1] - n1[1] * n2[0]]
    x = sum(cross[i] * b2[i] for i in range(3)) / lb2
    y = sum(n1[i] * n2[i] for i in range(3))
    return math.degrees(math.atan2(x, y))


def dist(a, b):
    return math.sqrt(sum((a[i] - b[i]) ** 2 for i in range(3)))


RESULTS = []


def check(name, got, want, tol, unit=""):
    ok = abs(got - want) <= tol
    RESULTS.append(ok)
    flag = "ok  " if ok else "FAIL"
    print(f"  [{flag}] {name:<26} 实测 {got:8.2f}{unit}  目标 {want:7.2f}{unit}")


def main():
    print("=== 预设分子几何自检 ===\n")

    print("H₂O 水")
    p = cm.water_molecule().atoms
    check("H-O-H 键角", ang(p[1]["pos"], p[0]["pos"], p[2]["pos"]), 104.5, ANG_TOL, "°")
    check("O-H 键长", dist(p[0]["pos"], p[1]["pos"]), 0.96, LEN_TOL, " Å")
    print()

    print("CO₂ 二氧化碳")
    p = cm.co2_molecule().atoms
    check("O-C-O 键角", ang(p[1]["pos"], p[0]["pos"], p[2]["pos"]), 180.0, ANG_TOL, "°")
    check("C=O 键长", dist(p[0]["pos"], p[1]["pos"]), 1.16, LEN_TOL, " Å")
    print()

    print("NH₃ 氨")
    p = cm.ammonia_molecule().atoms
    check("H-N-H 键角", ang(p[1]["pos"], p[0]["pos"], p[2]["pos"]), 107.0, ANG_TOL, "°")
    check("N-H 键长", dist(p[0]["pos"], p[1]["pos"]), 1.01, LEN_TOL, " Å")
    print()

    print("CH₄ 甲烷")
    p = cm.methane_molecule().atoms
    check("H-C-H 键角", ang(p[1]["pos"], p[0]["pos"], p[2]["pos"]), 109.47, ANG_TOL, "°")
    check("C-H 键长", dist(p[0]["pos"], p[1]["pos"]), 1.09, LEN_TOL, " Å")
    print()

    print("H₂O₂ 过氧化氢(非平面)")
    p = cm.h2o2_molecule().atoms   # 原子顺序 O,O,H,H; 键 (0,1) (0,2) (1,3)
    check("H-O-O 键角", ang(p[2]["pos"], p[0]["pos"], p[1]["pos"]), 94.8, ANG_TOL, "°")
    check("O-O-H 键角", ang(p[0]["pos"], p[1]["pos"], p[3]["pos"]), 94.8, ANG_TOL, "°")
    check("H-O-O-H 二面角",
          dihedral(p[2]["pos"], p[0]["pos"], p[1]["pos"], p[3]["pos"]),
          111.5, DIA_TOL, "°")
    check("O-O 键长", dist(p[0]["pos"], p[1]["pos"]), 0.95, LEN_TOL, " Å")
    print()

    print("C₂H₅OH 乙醇")
    m = cm.ethanol_molecule()
    p = m.atoms
    check("C-C-O 键角", ang(p[0]["pos"], p[1]["pos"], p[2]["pos"]), 109.5, ANG_TOL, "°")
    check("原子数", len(p), 9, 0)
    check("共价键数", len(m.bonds), 8, 0)
    print()

    print("=== 汇总 ===")
    bad = RESULTS.count(False)
    if bad:
        print(f"{bad} 项不通过 /共 {len(RESULTS)} 项")
        return 1
    print(f"ALL PASS ({len(RESULTS)} 项)")
    return 0


if __name__ == "__main__":
    sys.exit(main())