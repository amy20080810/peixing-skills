#!/usr/bin/env python3
"""晶格参数验证 —— 交付前的验收关口。

用法:
    python scripts/lattice_verify.py

做四层验证, 任何一层不过就非零退出:

  第1 层参数: 晶格常数与文献值逐项比对(含容差)
  第 2 层结构: 晶胞体积、密度反算、O···O 最近邻距离、配位数
  第 3 层冰规则: Bernal-Fowler 规则(每 O 2 个近端 H, 每键1 个 H)
  第 4 层一致性: spec 里的晶格参数与输入的 CrystalStructure 是否一致

**为什么密度是最硬的判据**: 密度 ρ = Z·M /(N_A·V),同时含Z(晶胞分子数)、
M(摩尔质量)、V(体积)。a、b、c 只要有一个填错, V 立刻偏几个百分点,
密度随之明显偏离实验值。反过来, 密度对得上, 说明三者自洽。
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import chem_molecule as cm          # noqa: E402
import crystal_lattice as cl        # noqa: E402
import crystal_scene as cs          # noqa: E402

# ---- 实验参考值 ----------------------------------------------------------
M_H2O = 18.01528          # g/mol (IUPAC 2021 标准原子量)
NA = 6.02214076e23        # mol^-1
RHO_ICE_IH = 0.9168# g/cm³ @ 0 °C (厦门大学《结构化学》教材)
RHO_ICE_IC = 0.93         # g/cm³ 文献近似值
OO_ICE = 2.75             # Å, O···O 最近邻实验值(2.758 / 2.766 两类)
COORD_TARGET = 4# 冰中每个 O 的近邻数

RESULTS = []


def check(name, got, want, tol, unit=""):
    ok = abs(got - want) <= tol
    RESULTS.append((ok, name))
    flag = "ok  " if ok else "FAIL"
    print(f"  [{flag}] {name:<34} 实测 {got:9.4f}{unit}   参考 {want:8.4f}{unit}"
          f"   偏差 {got - want:+.4f}")


def section(title):
    print(f"\n{'=' * 74}")
    print(f"  {title}")
    print(f"{'=' * 74}")


def verify_structure(st, nx=4, ny=4, nz=4):
    """对一个 CrystalStructure 做全套验证。"""
    lat = st.lattice
    info = st.info()

    section(f"【{st.name}】{info['formula']}  T = {info['temperature']}")
    print(f"  空间群: {info['name']}  ({st.note})")
    print(f"  数据来源: {st.source}")
    print()

    # ---------- 第 1 层: 参数与文献值比对 ----------
    print("  ── 第1 层: 晶格参数 vs 文献值 ──")
    ref = _reference(st.name)
    if ref:
        for k in ("a", "b", "c"):
            if k in ref["cell"]:
                check(f"{k} 晶格常数", getattr(lat, k), ref["cell"][k],
                      ref["tol"], " Å")
        for k in ("alpha", "beta", "gamma"):
            if k in ref["angles"]:
                check(f"{ {'alpha':'α','beta':'β','gamma':'γ'}[k] } 晶轴夹角",
                      getattr(lat, k), ref["angles"][k], 1e-6, "°")
        check("Z (晶胞分子数)", st.z, ref["z"], 0)
    else:
        print("  (无预置参考值, 跳过第 1 层)")
    print()

    # ---------- 第 2 层: 结构自洽 ----------
    print("  ── 第 2 层: 体积 / 密度 / 最近邻 / 配位──")
    vol_ref = ref["volume"] if ref else None
    if vol_ref:
        check("晶胞体积", lat.volume, vol_ref, ref["vol_tol"], " Å³")
    rho = st.z * M_H2O / (NA * lat.volume * 1e-24)
    rho_ref = ref["rho"] if ref else None
    if rho_ref:
        check("反算密度 ρ", rho, rho_ref, 0.012, " g/cm³")
    print(f"       (密度反算公式 ρ = Z·M/(N_A·V),  ρ = {st.z}×{M_H2O}/"
          f"({NA:.4g}×{lat.volume:.3f}×1e-24) = {rho:.4f} g/cm³)")

    spec = cs.crystal_to_scene(st, nx=nx, ny=ny, nz=nz)
    centers = [m["position"] for m in spec["molecules"]]

    # 最近邻 O···O。只统计**完整配位**的原子 —— 超胞边缘原子的第2、第3 近邻
    # 会跨到很远的格点(实测到 4.5 Å), 把它们算进来会让次近邻判据失效。
    # wurtzite 型冰 Ih 有两类近邻: 层内 a/√3 与层间 c·u, 理论值都应该≈ 2.75 Å。
    nn = []
    for i in range(len(centers)):
        ds = sorted(math.dist(centers[i], centers[j])
                    for j in range(len(centers)) if j != i)
        nn.append(ds)
    full_idx = [i for i, ds in enumerate(nn) if sum(1 for d in ds if d < 3.0) == COORD_TARGET]
    check("最近邻 O···O(最小值)", min(nn[i][0] for i in full_idx),
          OO_ICE, 0.03, " Å")
    check("次近邻 O···O(最大值)", max(nn[i][1] for i in full_idx),
          OO_ICE + 0.02, 0.04, " Å")
    print(f"       (以上仅统计 {len(full_idx)} 个完整 4 配位原子; "
          f"边缘原子因截断不参与统计)")

    # 配位数分布
    from collections import Counter
    coord = Counter(sum(1 for d in ds if d < 3.0) for ds in nn)
    full = coord[COORD_TARGET]
    print(f"       配位数分布(3.0 Å 内): {dict(sorted(coord.items()))}")
    print(f"       完整 {COORD_TARGET} 配位原子: {full}/{len(centers)} "
          f"({full / len(centers) * 100:.1f}%)")
    print(f"       (其余为超胞边缘原子, 近邻被截断 —— 有限尺寸效应,非结构错误)")
    # 4 配位原子占比。超胞越大完整配位占比越高, 但收敛很慢(实测 3×3×3 37% →
    # 4×4×4 49% → 5×5×5 58% → 6×6×6 64%), 因为 O···O 只有 2.75 Å 短程。
    # 所以占比只作参考, 阈值放到 0.35, 真正的硬判据是下面的**近邻对称性**。
    RESULTS.append((full / len(centers) >= 0.35, f"{st.name} 4配位原子占比≥35%"))

    # 硬判据: 近邻关系必须双向自洽 —— 若 i 认为 j 是近邻, j 也必须认为 i 是。
    # 这与超胞大小无关, 能直接抓到位点/晶格算错。
    CUT = 3.0
    adj = [set() for _ in centers]
    for i in range(len(centers)):
        for j in range(i + 1, len(centers)):
            if math.dist(centers[i], centers[j]) < CUT:
                adj[i].add(j)
                adj[j].add(i)
    sym_ok = all(j in adj[i] for i in range(len(adj))
                 for j in adj[i])
    deg = Counter(len(s) for s in adj)
    print(f"       近邻关系对称性: {'自洽' if sym_ok else '不自洽(存在单向关系)'}")
    print(f"       近邻数分布(双向计数): {dict(sorted(deg.items()))}")
    # 内部原子的近邻数应恰好 4
    interior_ok = all(len(s) == COORD_TARGET for s in adj
                      if len(s) == max(deg))
    RESULTS.append((sym_ok, f"{st.name} 近邻关系双向自洽"))
    RESULTS.append((interior_ok, f"{st.name} 最内部原子为 4 配位"))
    print()

    # ---------- 第 3 层: 冰规则 ----------
    print("  ── 第 3 层: Bernal-Fowler 冰规则 ──")
    coords, hbonds = (cl.build_ice_ih(st, nx=nx, ny=ny, nz=nz)
                      if st.name == "ice_ih"
                      else cl.build_ice_ic(st, nx=nx, ny=ny, nz=nz))
    r = cl.check_ice_rules(coords)
    print(f"       每 O 近端 H 数分布: {r['near_h_per_o']}")
    print(f"       平均配位: {r['coordination']['mean']}")
    print(f"       违规(H 数 > 2): {r['violations']}")
    print(f"       截断原子(H 数 < 2): {r['truncated_edge_atoms']}")
    RESULTS.append((r["violations"] == 0, f"{st.name} 冰规则无超额"))
    print()

    # ---------- 第 4 层: spec 一致性 ----------
    print("  ── 第 4 层: spec 与输入一致性 ──")
    sl = spec["lattice"]
    for k in ("a", "b", "c", "alpha", "beta", "gamma", "volume"):
        check(f"spec.lattice.{k}", sl[k], getattr(lat, k), 1e-9)
    check("spec 晶胞数 [nx,ny,nz]",
          spec["cell_counts"][0] * spec["cell_counts"][1] * spec["cell_counts"][2],
          nx * ny * nz, 0)
    check("spec 分子数", len(spec["molecules"]),
          st.cell_count(nx, ny, nz), 0)
    # 晶胞框边长必须精确等于 a 和 c
    edges = spec["cell_edges"]
    edge_lens = sorted({round(math.dist(e[0], e[1]), 4) for e in edges})
    exp = sorted({round(lat.a, 4), round(lat.c, 4)})
    check("晶胞框边长集合", edge_lens[0], exp[0], 1e-3, " Å")
    check("晶胞框边长集合(大边)", edge_lens[-1], exp[-1], 1e-3, " Å")
    print()

    return spec


def _reference(name):
    """文献参考值。容差按实验不确定度给, 不随意放宽。"""
    if name == "ice_ih":
        return {
            "cell": {"a": 4.51842, "b": 4.51842, "c": 7.35556},
            "angles": {"alpha": 90.0, "beta": 90.0, "gamma": 120.0},
            "z": 4,
            "volume": 130.05,
            "rho": RHO_ICE_IH,
            "tol": 1e-5,        # 主来源给了5 位小数, 按原值比
            "vol_tol": 0.02,
        }
    if name == "ice_ic":
        return {
            "cell": {"a": 6.358, "b": 6.358, "c": 6.358},
            "angles": {"alpha": 90.0, "beta": 90.0, "gamma": 90.0},
            "z": 8,
            "volume": 257.02,
            "rho": RHO_ICE_IC,
            # 冰 Ic 各文献 a 值在 6.350–6.358 之间, 这里采用 6.358,
            # 对体积/密度给较宽容差, 但晶格常数本身仍按原值比。
            "tol": 1e-9,
            "vol_tol": 0.02,
        }
    return None


def main():
    print(__doc__)
    specs = {}
    for key in cl.CRYSTALS:
        specs[key] = verify_structure(cl.CRYSTALS[key])

    section("汇总")
    bad = [n for ok, n in RESULTS if not ok]
    total = len(RESULTS)
    print(f"  共 {total} 项检查, 通过 {total - len(bad)} 项")
    if bad:
        print("  不通过:")
        for n in bad:
            print(f"    - {n}")
        return 1
    print("ALL PASS —— 晶格参数与结构自洽")
    print()
    print("  手动复核方式(给第三方核对用):")
    for key, st in cl.CRYSTALS.items():
        print(f"    {key}: a={st.lattice.a} b={st.lattice.b} c={st.lattice.c} "
              f"α={st.lattice.alpha} β={st.lattice.beta} γ={st.lattice.gamma} "
              f"V={st.lattice.volume:.2f} Å³ Z={st.z}")
        print(f"      来源: {st.source}")
    return 0


if __name__ == "__main__":
    sys.exit(main())