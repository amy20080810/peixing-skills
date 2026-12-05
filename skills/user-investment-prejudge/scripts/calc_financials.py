# -*- coding: utf-8 -*-
"""
calc_financials.py —— 项目投资研判报告 本地财务测算脚本（WorkBuddy 可运行版）

依赖：仅 Python 标准库（json / math / os / argparse），无需 numpy。

输入：calc_inputs.json
  {
    "land": {
      "area": 42200.07,          # 占地面积 ㎡
      "far": 2.4,                # 容积率
      "start_price": 6684490000, # 起始总价 元（未知填 0 → 假设开发法倒推）
      "halt_price": 9358280000,  # 中止总价 元（可选）
      "deposit": 1336900000,     # 保证金 元（可选）
      "pit_cost": 460000000,     # 基坑等隐性成本 元（计入综合楼面价）
      "other_hidden": 17000000   # 其他隐性成本 元（如开关站搬迁，可选）
    },
    "sale": {                    # 可选：用于静态货值/货地比
      "sellable_area": null,     # 可售面积 ㎡（无则 null）
      "avg_price": null          # 销售均价 元/㎡（无则 null）
    },
    "model": {                   # 可选：完整模式
      "revenue": 20000000000,    # 可售货值 元
      "total_cost": 18000000000, # 总成本（含土地）元
      "net_profit": 2000000000,  # 净利润 元（可选，缺则按 revenue-total_cost）
      "equity_ratio": 1.0,       # 我方权益比例
      "cashflow": [-8000000000, 3000000000, 4000000000, 5000000000, 6000000000], # 全投资各期净现金流 元
      "discount_rate": 0.08,     # NPV/资本金折现率
      "base_land": 6684490000     # 地价敏感性基准土地款 元（缺则用 start_price）
    },
    "params": { "net_margin_floor": 0.10 }
  }

输出：
  --output  calc_results.json   （结构化结果，供报告引用）
  --md-output 财务测算结果.md   （可读表格，供 MD 报告原样引用）

严禁心算：所有指标以本脚本输出为准。
"""
import json
import math
import os
import argparse

DEMO_INPUTS = {
    "land": {
        "area": 42200.07,
        "far": 2.4,
        "start_price": 6684490000,
        "halt_price": 9358280000,
        "deposit": 1336900000,
        "pit_cost": 460000000,
        "other_hidden": 17000000,
    },
    "sale": {"sellable_area": None, "avg_price": None},
    "model": None,
    "params": {"net_margin_floor": 0.10},
}


def irr_bisection(cashflow, lo=-0.9, hi=10.0, tol=1e-6, max_iter=200):
    """全投资 IRR：二分法求解 NPV(r)=0。无正解返回 None。"""
    def npv(r):
        return sum(cf / (1.0 + r) ** i for i, cf in enumerate(cashflow))
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(max_iter):
        mid = (lo + hi) / 2.0
        f_mid = npv(mid)
        if abs(f_mid) < tol:
            return mid
        if f_lo * f_mid < 0:
            hi, f_hi = mid, f_mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2.0


def static_metrics(d):
    land = d.get("land", {})
    area = land.get("area")
    far = land.get("far")
    out = {}
    if area and far:
        cap = area * far
        out["计容建面_㎡"] = round(cap, 2)
    else:
        out["计容建面_㎡"] = None
    cap = out.get("计容建面_㎡")
    start = land.get("start_price", 0)
    halt = land.get("halt_price", 0)
    pit = land.get("pit_cost", 0)
    other = land.get("other_hidden", 0)
    if cap:
        out["有票楼面价_起始_元每㎡"] = round(start / cap, 1) if start else None
        out["有票楼面价_中止_元每㎡"] = round(halt / cap, 1) if halt else None
        out["综合楼面价_起始_元每㎡"] = round((start + pit + other) / cap, 1) if start else None
        out["综合楼面价_中止_元每㎡"] = round((halt + pit + other) / cap, 1) if halt else None
    dep = land.get("deposit", 0)
    if start:
        out["保证金比例_占起始价"] = round(dep / start, 4)
    # 假设开发法倒推（start_price=0 时）
    floor = d.get("params", {}).get("net_margin_floor", 0.10)
    sale = d.get("sale", {})
    sa = sale.get("sellable_area")
    ap = sale.get("avg_price")
    if (not start) and cap and sa and ap:
        static_value = sa * ap
        max_total_cost = static_value * (1 - floor)
        max_land = max_total_cost - (pit + other) - (d.get("model", {}).get("total_cost", 0) - (start or 0))
        # 简化：最大土地总价 = 货值*(1-净利率底线) - 非地成本（此处非地成本取 pit+other 近似）
        non_land = pit + other
        max_land_total = static_value * (1 - floor) - non_land
        out["假设开发法_最大土地总价_元"] = round(max_land_total, 2)
        out["假设开发法_楼面价上限_元每㎡"] = round(max_land_total / cap, 1) if cap else None
    # 静态货值 / 货地比
    if sa and ap and start:
        val = sa * ap
        out["静态货值_元"] = round(val, 2)
        out["货地比_倍"] = round(val / start, 2)
    return out


def full_model(d):
    m = d.get("model")
    if not m:
        return None
    out = {}
    rev = m.get("revenue")
    tc = m.get("total_cost")
    np_ = m.get("net_profit")
    if np_ is None and rev is not None and tc is not None:
        np_ = rev - tc
    out["可售货值_元"] = rev
    out["总成本_元"] = tc
    out["净利润_元"] = round(np_, 2) if np_ is not None else None
    if rev:
        out["净利润率"] = round(np_ / rev, 4) if np_ is not None else None
    cf = m.get("cashflow")
    if cf:
        r = irr_bisection(cf)
        out["全投资IRR"] = round(r, 4) if r is not None else None
        dr = m.get("discount_rate", 0.08)
        out["NPV_税后_元"] = round(sum(c / (1 + dr) ** i for i, c in enumerate(cf)), 2)
        # 静态回收期
        cum = 0.0
        payback = None
        for i, c in enumerate(cf):
            prev = cum
            cum += c
            if prev < 0 and cum >= 0:
                payback = i - 1 + (-prev) / c if c != 0 else i
                break
        out["静态回收期_年"] = round(payback, 2) if payback is not None else None
    eq = m.get("equity_ratio", 1.0)
    if np_ is not None and eq is not None:
        out["归属我方净利润_元"] = round(np_ * eq, 2)
        out["归属我方净利润率"] = round(np_ * eq / rev, 4) if rev else None
    # 售价敏感性（±5% 阶梯）
    sa = d.get("sale", {}).get("sellable_area")
    ap = d.get("sale", {}).get("avg_price")
    sens_price = []
    if sa and ap and tc is not None and rev is not None:
        base_rev = sa * ap
        for v in [-0.05, -0.03, 0, 0.03, 0.05]:
            rv = base_rev * (1 + v)
            pf = rv - tc
            sens_price.append({
                "售价变动": f"{int(v*100):+d}%",
                "货值_元": round(rv, 2),
                "净利润_元": round(pf, 2),
                "净利润率": round(pf / rv, 4) if rv else None,
            })
    out["售价敏感性"] = sens_price
    # 地价敏感性（基准土地款乘数）
    base_land = m.get("base_land") or d.get("land", {}).get("start_price", 0)
    sens_land = []
    if rev is not None and tc is not None and base_land:
        non_land = tc - base_land
        for mult in [0.9, 1.0, 1.1, 1.2, 1.3]:
            land_v = base_land * mult
            cost_v = non_land + land_v
            pf = rev - cost_v
            sens_land.append({
                "地价乘数": f"{mult:.1f}x",
                "土地款_元": round(land_v, 2),
                "总成本_元": round(cost_v, 2),
                "净利润_元": round(pf, 2),
                "净利润率": round(pf / rev, 4) if rev else None,
            })
    out["地价敏感性"] = sens_land
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default=None)
    ap.add_argument("--output", default="calc_results.json")
    ap.add_argument("--md-output", default="财务测算结果.md")
    args = ap.parse_args()

    data = DEMO_INPUTS
    if args.input and os.path.exists(args.input):
        with open(args.input, "r", encoding="utf-8") as f:
            data = json.load(f)

    result = {"status": "ok", "static": static_metrics(data), "full": full_model(data)}
    # 校验
    if data.get("land", {}).get("area") is None or data.get("land", {}).get("far") is None:
        result["status"] = "error"
        result["message"] = "land.area 与 land.far 为必填，缺失无法计算计容建面"

    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    # MD 输出
    lines = ["# 财务测算结果", "", f"> 数据状态：{result['status']}", ""]
    lines.append("## 一、静态指标（降级模式可用）")
    for k, v in result["static"].items():
        lines.append(f"- **{k}**：{v}")
    if result["full"]:
        lines.append("")
        lines.append("## 二、完整财务测算")
        for k, v in result["full"].items():
            if isinstance(v, list):
                continue
            lines.append(f"- **{k}**：{v}")
        if result["full"].get("售价敏感性"):
            lines.append("")
            lines.append("### 售价敏感性（货值/利润随售价变动）")
            lines.append("| 售价变动 | 货值(元) | 净利润(元) | 净利润率 |")
            lines.append("| --- | --- | --- | --- |")
            for s in result["full"]["售价敏感性"]:
                lines.append(f"| {s['售价变动']} | {s['货值_元']} | {s['净利润_元']} | {s['净利润率']} |")
        if result["full"].get("地价敏感性"):
            lines.append("")
            lines.append("### 地价敏感性（利润随成交地价变动）")
            lines.append("| 地价乘数 | 土地款(元) | 总成本(元) | 净利润(元) | 净利润率 |")
            lines.append("| --- | --- | --- | --- | --- |")
            for s in result["full"]["地价敏感性"]:
                lines.append(f"| {s['地价乘数']} | {s['土地款_元']} | {s['总成本_元']} | {s['净利润_元']} | {s['净利润率']} |")
    else:
        lines.append("")
        lines.append("> 未提供 model（B类经济测算资料）→ 完整财务矩阵标「待补充正式测算」。")

    with open(args.md_output, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    print(f"[OK] 结果已写入 {args.output} 与 {args.md_output}")
    print(json.dumps(result["static"], ensure_ascii=False, indent=2))
    if result["full"]:
        print(json.dumps({k: v for k, v in result["full"].items() if not isinstance(v, list)}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
