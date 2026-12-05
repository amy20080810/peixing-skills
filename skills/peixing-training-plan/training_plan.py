#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""培星培训计划表 - 单一数据源文件引擎（仅 Python 标准库）。

职责边界：
- 负责确定性的事：plan.json 读写、字段校验、状态校验、按日期/时段渲染、
  进度统计、遗留归集、HTML 看板投影、变更清单回写。
- 不负责语义理解、任务内容编排、风险判断。用户口述内容由调用方（Agent）
  整理成条目后通过命令行参数传入；不代用户生成任务、不补写缺失字段。

状态一致性：
- plan.json 是唯一状态源。view / progress / carryover / risks / board / export
  全部只读，不改写状态。
- 只有 init / new-day / add-task / set-task / set-status / add-risk /
  set-risk / apply 会写状态，且每次写入前校验枚举值。
- apply 采用整批校验：任一条非法则整批拒绝，不产生部分写入。

数据布局（root 下）：
    plan.json                  唯一数据源
    days/YYYY-MM-DD.md         单日视图（只读投影）
    progress_<范围>.md         进度视图（只读投影）
    carryover_YYYY-MM-DD.md    遗留清单（只读投影）
    board_<日期>.html          可勾选看板（只读投影，变更需导出后 apply）
    export_<日期>.md           全量导出（只读投影）

self-test 在临时目录运行，不写入真实计划表。
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import sys
import tempfile

DEFAULT_ROOT = os.path.expanduser("~/.workbuddy/peixing-training-plan")
PLAN_FILE = "plan.json"

SCHEMA_VERSION = "1.0"
DEFAULT_TITLE = "培星培训计划表"

# 本 Skill 内部字段取值约定（非外部标准定义）
SLOTS = ["早", "中", "晚"]
TASK_STATUS = ["已完成", "未完成", "待解决"]
RISK_STATUS = ["未处理", "处理中", "已解决", "已关闭"]
OPEN_TASK_STATUS = ["未完成", "待解决"]
OPEN_RISK_STATUS = ["未处理", "处理中"]

TASK_FIELDS = ("id", "date", "slot", "title", "deliverable", "criterion",
               "status", "note", "created_at", "updated_at")
RISK_FIELDS = ("id", "date", "title", "impact", "action", "owner", "due",
               "status", "linked_task_id", "note", "created_at", "updated_at")


# ---------- 基础工具 ----------
def now_str() -> str:
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M")


def date_str(d: datetime.date | None = None) -> str:
    return (d or datetime.date.today()).strftime("%Y-%m-%d")


def parse_date(s: str | None) -> datetime.date:
    if not s:
        return datetime.date.today()
    try:
        return datetime.datetime.strptime(s, "%Y-%m-%d").date()
    except ValueError:
        raise SystemExit("日期格式错误：%s（应为 YYYY-MM-DD）" % s)


def split_items(text: str | None) -> list[str]:
    if not text:
        return []
    return [x.strip() for x in re.split(r"[|;；]", text) if x.strip()]


def ensure_root(root: str) -> None:
    os.makedirs(root, exist_ok=True)


def atomic_write(path: str, content: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(content)
    os.replace(tmp, path)


def new_plan(title: str) -> dict:
    return {
        "schema_version": SCHEMA_VERSION,
        "title": title,
        "created_at": now_str(),
        "updated_at": now_str(),
        "slots": list(SLOTS),
        "task_status": list(TASK_STATUS),
        "risk_status": list(RISK_STATUS),
        "tasks": [],
        "risks": [],
    }


def load_plan(root: str) -> dict:
    path = os.path.join(root, PLAN_FILE)
    if not os.path.exists(path):
        raise SystemExit("未找到 %s。先执行：python training_plan.py init --root <目录>" % path)
    with open(path, encoding="utf-8") as f:
        plan = json.load(f)
    plan.setdefault("tasks", [])
    plan.setdefault("risks", [])
    return plan


def save_plan(root: str, plan: dict) -> None:
    ensure_root(root)
    plan["updated_at"] = now_str()
    atomic_write(os.path.join(root, PLAN_FILE),
                 json.dumps(plan, ensure_ascii=False, indent=2) + "\n")


def check_status(value: str, allowed: list[str], label: str) -> str:
    if value not in allowed:
        raise SystemExit("%s 取值非法：%s；允许值：%s" % (label, value, " / ".join(allowed)))
    return value


def check_slot(value: str) -> str:
    if value not in SLOTS:
        raise SystemExit("时段取值非法：%s；允许值：%s" % (value, " / ".join(SLOTS)))
    return value


def next_id(plan: dict, prefix: str, d: str, collection: str) -> str:
    stamp = d.replace("-", "")
    pattern = re.compile(r"^%s-%s-(\d+)$" % (re.escape(prefix), re.escape(stamp)))
    used = []
    for item in plan[collection]:
        m = pattern.match(str(item.get("id", "")))
        if m:
            used.append(int(m.group(1)))
    return "%s-%s-%02d" % (prefix, stamp, (max(used) + 1) if used else 1)


def find_task(plan: dict, tid: str) -> dict:
    for t in plan["tasks"]:
        if t["id"] == tid:
            return t
    raise SystemExit("任务 ID 不存在：%s" % tid)


def find_risk(plan: dict, rid: str) -> dict:
    for r in plan["risks"]:
        if r["id"] == rid:
            return r
    raise SystemExit("风险 ID 不存在：%s" % rid)


def make_task(plan: dict, d: str, slot: str, title: str, deliverable: str,
              criterion: str, status: str, note: str) -> dict:
    ts = now_str()
    return {
        "id": next_id(plan, "T", d, "tasks"),
        "date": d,
        "slot": slot,
        "title": title,
        "deliverable": deliverable,
        "criterion": criterion,
        "status": status,
        "note": note,
        "created_at": ts,
        "updated_at": ts,
    }


def make_risk(plan: dict, d: str, title: str, impact: str, action: str,
              owner: str, due: str, status: str, linked: str, note: str) -> dict:
    ts = now_str()
    return {
        "id": next_id(plan, "R", d, "risks"),
        "date": d,
        "title": title,
        "impact": impact,
        "action": action,
        "owner": owner,
        "due": due,
        "status": status,
        "linked_task_id": linked,
        "note": note,
        "created_at": ts,
        "updated_at": ts,
    }


# ---------- 写命令 ----------
def cmd_init(root: str, args) -> str:
    ensure_root(root)
    path = os.path.join(root, PLAN_FILE)
    if os.path.exists(path) and not args.force:
        return "已存在，未覆盖：%s（如需重建加 --force）" % path
    plan = new_plan(args.title or DEFAULT_TITLE)
    save_plan(root, plan)
    return json.dumps(plan, ensure_ascii=False, indent=2)


def cmd_new_day(root: str, args) -> str:
    plan = load_plan(root)
    d = date_str(parse_date(args.date))
    status = check_status(args.status or "未完成", TASK_STATUS, "任务状态")
    created = []
    for slot, text in (("早", args.morning), ("中", args.noon), ("晚", args.evening)):
        for title in split_items(text):
            t = make_task(plan, d, slot, title, "", "", status, "")
            plan["tasks"].append(t)
            created.append(t)
    if not created:
        return "未创建任务：--morning / --noon / --evening 均未给条目。当前材料没有【当日任务内容】，所以给不了。"
    save_plan(root, plan)
    return "已创建 %d 项任务（%s）：\n%s" % (
        len(created), d,
        "\n".join("  %s [%s] %s" % (t["id"], t["slot"], t["title"]) for t in created))


def cmd_add_task(root: str, args) -> str:
    plan = load_plan(root)
    d = date_str(parse_date(args.date))
    if not args.title:
        raise SystemExit("缺少 --title：当前材料没有【任务内容】，所以给不了。")
    slot = check_slot(args.slot)
    status = check_status(args.status or "未完成", TASK_STATUS, "任务状态")
    t = make_task(plan, d, slot, args.title, args.deliverable or "",
                  args.criterion or "", status, args.note or "")
    plan["tasks"].append(t)
    save_plan(root, plan)
    return "已添加任务 %s [%s %s] %s" % (t["id"], d, slot, t["title"])


def cmd_set_task(root: str, args) -> str:
    plan = load_plan(root)
    t = find_task(plan, args.id)
    if args.date:
        t["date"] = date_str(parse_date(args.date))
    if args.slot:
        t["slot"] = check_slot(args.slot)
    for key in ("title", "deliverable", "criterion", "note"):
        v = getattr(args, key, None)
        if v is not None:
            t[key] = v
    t["updated_at"] = now_str()
    save_plan(root, plan)
    return "已更新任务 %s：%s" % (t["id"], json.dumps(t, ensure_ascii=False))


def cmd_set_status(root: str, args) -> str:
    plan = load_plan(root)
    t = find_task(plan, args.id)
    t["status"] = check_status(args.status, TASK_STATUS, "任务状态")
    if args.note is not None:
        t["note"] = args.note
    t["updated_at"] = now_str()
    save_plan(root, plan)
    return "任务 %s → %s" % (t["id"], t["status"])


def cmd_add_risk(root: str, args) -> str:
    plan = load_plan(root)
    d = date_str(parse_date(args.date))
    if not args.title:
        raise SystemExit("缺少 --title：当前材料没有【风险项内容】，所以给不了。")
    status = check_status(args.status or "未处理", RISK_STATUS, "风险处理状态")
    if args.linked:
        find_task(plan, args.linked)
    r = make_risk(plan, d, args.title, args.impact or "", args.action or "",
                  args.owner or "", args.due or "", status, args.linked or "",
                  args.note or "")
    plan["risks"].append(r)
    save_plan(root, plan)
    return "已登记风险 %s [%s] %s（状态：%s）" % (r["id"], d, r["title"], r["status"])


def cmd_set_risk(root: str, args) -> str:
    plan = load_plan(root)
    r = find_risk(plan, args.id)
    if args.status:
        r["status"] = check_status(args.status, RISK_STATUS, "风险处理状态")
    if args.due is not None:
        r["due"] = args.due
    if args.linked is not None:
        if args.linked:
            find_task(plan, args.linked)
        r["linked_task_id"] = args.linked
    for key in ("title", "impact", "action", "owner", "note"):
        v = getattr(args, key, None)
        if v is not None:
            r[key] = v
    r["updated_at"] = now_str()
    save_plan(root, plan)
    return "已更新风险 %s：%s" % (r["id"], json.dumps(r, ensure_ascii=False))


def cmd_apply(root: str, args) -> str:
    """整批回写看板导出的变更清单；任一条非法则整批拒绝。"""
    plan = load_plan(root)
    with open(args.file, encoding="utf-8") as f:
        changes = json.load(f)
    if not isinstance(changes, list):
        raise SystemExit("变更清单格式错误：应为数组 [{\"id\":..., \"status\":...}]")
    staged_tasks, staged_risks, errors = [], [], []
    for i, ch in enumerate(changes, 1):
        if not isinstance(ch, dict) or "id" not in ch or "status" not in ch:
            errors.append("第 %d 条缺少 id 或 status" % i)
            continue
        cid, st = str(ch["id"]), str(ch["status"])
        if cid.startswith("T-"):
            try:
                find_task(plan, cid)
                check_status(st, TASK_STATUS, "任务状态")
                staged_tasks.append((cid, st))
            except SystemExit as e:
                errors.append("第 %d 条：%s" % (i, e))
        elif cid.startswith("R-"):
            try:
                find_risk(plan, cid)
                check_status(st, RISK_STATUS, "风险处理状态")
                staged_risks.append((cid, st))
            except SystemExit as e:
                errors.append("第 %d 条：%s" % (i, e))
        else:
            errors.append("第 %d 条 ID 前缀非法：%s" % (i, cid))
    if errors:
        raise SystemExit("整批拒绝，未写入任何状态：\n  " + "\n  ".join(errors))
    for cid, st in staged_tasks:
        find_task(plan, cid)["status"] = st
        find_task(plan, cid)["updated_at"] = now_str()
    for cid, st in staged_risks:
        find_risk(plan, cid)["status"] = st
        find_risk(plan, cid)["updated_at"] = now_str()
    save_plan(root, plan)
    return "已回写 %d 项任务、%d 项风险状态" % (len(staged_tasks), len(staged_risks))


# ---------- 只读视图 ----------
def task_table(tasks: list[dict]) -> list[str]:
    lines = ["| 状态 | ID | 任务内容 | 交付物 | 完成判据 | 备注 | 更新时间 |",
             "|---|---|---|---|---|---|---|"]
    if not tasks:
        lines.append("| — | — | 当前材料没有【该时段任务】 | — | — | — | — |")
    for t in sorted(tasks, key=lambda x: x["id"]):
        lines.append("| %s | %s | %s | %s | %s | %s | %s |" % (
            t["status"], t["id"], t["title"], t["deliverable"] or "—",
            t["criterion"] or "—", t["note"] or "—", t["updated_at"]))
    return lines


def risk_table(risks: list[dict]) -> list[str]:
    lines = ["| 处理状态 | ID | 风险项 | 影响 | 处理动作 | 责任人 | 截止 | 关联任务 | 登记日 | 备注 |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    if not risks:
        lines.append("| — | — | 当前材料没有【风险项】 | — | — | — | — | — | — | — |")
    for r in sorted(risks, key=lambda x: x["id"]):
        lines.append("| %s | %s | %s | %s | %s | %s | %s | %s | %s | %s |" % (
            r["status"], r["id"], r["title"], r["impact"] or "—",
            r["action"] or "—", r["owner"] or "—", r["due"] or "—",
            r["linked_task_id"] or "—", r["date"], r["note"] or "—"))
    return lines


def open_tasks(plan: dict, until: str) -> list[dict]:
    return sorted([t for t in plan["tasks"]
                   if t["date"] <= until and t["status"] in OPEN_TASK_STATUS],
                  key=lambda x: (x["date"], SLOTS.index(x["slot"]) if x["slot"] in SLOTS else 9, x["id"]))


def open_risks(plan: dict, until: str | None = None) -> list[dict]:
    return sorted([r for r in plan["risks"]
                   if r["status"] in OPEN_RISK_STATUS and (not until or r["date"] <= until)],
                  key=lambda x: x["id"])


def cmd_view(root: str, args) -> str:
    plan = load_plan(root)
    d = date_str(parse_date(args.date))
    day_tasks = [t for t in plan["tasks"] if t["date"] == d]
    lines = ["# 培星培训计划表 · %s" % d, "",
             "> 本页由 plan.json 生成，只读投影。状态以 plan.json 为准。", ""]
    for slot in SLOTS:
        lines += ["## %s" % slot, ""] + task_table([t for t in day_tasks if t["slot"] == slot]) + [""]
    due_risks = [r for r in plan["risks"] if r["date"] == d]
    carry_risks = [r for r in open_risks(plan, d) if r["date"] != d]
    lines += ["## 风险项", "", "### 当日登记", ""] + risk_table(due_risks) + [""]
    lines += ["### 往日未解决（累积，不因跨日消失）", ""] + risk_table(carry_risks) + [""]
    legacy = [t for t in open_tasks(plan, d) if t["date"] < d]
    lines += ["## 遗留任务（截至 %s）" % d, ""]
    if legacy:
        for t in legacy:
            days = (parse_date(d) - parse_date(t["date"])).days
            lines.append("- %s ｜ %s ｜ %s ｜ %s ｜ 遗留 %d 天" % (
                t["id"], t["date"], t["slot"], t["title"], days))
    else:
        lines.append("- 当前材料没有【遗留任务】")
    lines.append("")
    out = os.path.join(root, "days", "%s.md" % d)
    atomic_write(out, "\n".join(lines))
    return "已生成单日视图：%s\n\n%s" % (out, "\n".join(lines))


def cmd_progress(root: str, args) -> str:
    plan = load_plan(root)
    end = parse_date(args.date)
    start = parse_date(args.start) if args.start else end - datetime.timedelta(days=6)
    if start > end:
        raise SystemExit("--start 不能晚于 --date")
    ds, de = date_str(start), date_str(end)
    tasks = [t for t in plan["tasks"] if ds <= t["date"] <= de]
    total = len(tasks)
    counts = {s: sum(1 for t in tasks if t["status"] == s) for s in TASK_STATUS}
    rate = ("%d/%d" % (counts["已完成"], total)) if total else "当前材料没有【任务记录】，所以给不了完成率"
    lines = ["# 培星培训计划表 · 进度 %s ~ %s" % (ds, de), "",
             "> 统计口径：按任务登记日期筛选；数字由 plan.json 计算，非人工填写。", "",
             "## 总览", "",
             "| 指标 | 值 |", "|---|---|",
             "| 任务总数 | %d |" % total]
    for s in TASK_STATUS:
        lines.append("| %s | %d |" % (s, counts[s]))
    lines += ["| 已完成占比 | %s |" % rate,
              "| 未解决风险数 | %d |" % len(open_risks(plan, de)), "",
              "## 按日期", "",
              "| 日期 | 时段 | 已完成 | 未完成 | 待解决 |", "|---|---|---|---|---|"]
    if tasks:
        for d in sorted({t["date"] for t in tasks}):
            for slot in SLOTS:
                sub = [t for t in tasks if t["date"] == d and t["slot"] == slot]
                if not sub:
                    continue
                lines.append("| %s | %s | %d | %d | %d |" % (
                    d, slot,
                    sum(1 for t in sub if t["status"] == "已完成"),
                    sum(1 for t in sub if t["status"] == "未完成"),
                    sum(1 for t in sub if t["status"] == "待解决")))
    else:
        lines.append("| — | — | — | — | — |")
    lines += ["", "## 待解决任务（阻塞项）", ""]
    blocked = [t for t in tasks if t["status"] == "待解决"]
    lines += task_table(blocked)
    lines.append("")
    fn = "progress_%s_%s.md" % (ds, de)
    out = os.path.join(root, fn)
    atomic_write(out, "\n".join(lines) + "\n")
    return "已生成进度视图：%s\n\n%s" % (out, "\n".join(lines))


def cmd_carryover(root: str, args) -> str:
    plan = load_plan(root)
    d = date_str(parse_date(args.date))
    legacy = open_tasks(plan, d)
    blocked = [t for t in legacy if t["status"] == "待解决"]
    risks = open_risks(plan, d)
    lines = ["# 培星培训计划表 · 遗留与风险追踪 %s" % d, "",
             "> 口径：登记日期 ≤ %s 且状态为「未完成 / 待解决」的任务，以及状态为「未处理 / 处理中」的风险。" % d, "",
             "## 遗留任务", ""]
    if legacy:
        lines += ["| 状态 | ID | 原日期 | 时段 | 任务内容 | 交付物 | 完成判据 | 遗留天数 | 备注 |",
                  "|---|---|---|---|---|---|---|---|---|"]
        for t in legacy:
            lines.append("| %s | %s | %s | %s | %s | %s | %s | %d | %s |" % (
                t["status"], t["id"], t["date"], t["slot"], t["title"],
                t["deliverable"] or "—", t["criterion"] or "—",
                (parse_date(d) - parse_date(t["date"])).days, t["note"] or "—"))
    else:
        lines.append("- 当前材料没有【遗留任务】")
    lines += ["", "## 待解决任务（阻塞项，需决策或补材料）", ""]
    lines += task_table(blocked)
    lines += ["", "## 未解决风险", ""] + risk_table(risks) + [""]
    out = os.path.join(root, "carryover_%s.md" % d)
    atomic_write(out, "\n".join(lines))
    return "已生成遗留清单：%s\n\n%s" % (out, "\n".join(lines))


def cmd_risks(root: str, args) -> str:
    plan = load_plan(root)
    risks = plan["risks"]
    if args.status:
        check_status(args.status, RISK_STATUS, "风险处理状态")
        risks = [r for r in risks if r["status"] == args.status]
    if args.open_only:
        risks = [r for r in risks if r["status"] in OPEN_RISK_STATUS]
    lines = ["# 培星培训计划表 · 风险项清单", ""] + risk_table(risks) + [""]
    if args.out:
        atomic_write(args.out, "\n".join(lines))
        return "已写入：%s\n\n%s" % (args.out, "\n".join(lines))
    return "\n".join(lines)


def cmd_export(root: str, args) -> str:
    plan = load_plan(root)
    d = date_str(parse_date(args.date))
    lines = ["# %s · 全量导出 %s" % (plan.get("title", DEFAULT_TITLE), d), "",
             "> 由 plan.json 生成，只读投影。", ""]
    dates = sorted({t["date"] for t in plan["tasks"]} | {r["date"] for r in plan["risks"]})
    for day in dates:
        lines += ["## %s" % day, ""]
        for slot in SLOTS:
            lines += ["### %s" % slot, ""] + task_table(
                [t for t in plan["tasks"] if t["date"] == day and t["slot"] == slot]) + [""]
        lines += ["### 当日登记风险", ""] + risk_table(
            [r for r in plan["risks"] if r["date"] == day]) + [""]
    if not dates:
        lines.append("当前材料没有【培训安排与风险项】，所以给不了。")
    out = args.out or os.path.join(root, "export_%s.md" % d)
    atomic_write(out, "\n".join(lines) + "\n")
    return "已导出：%s" % out


# ---------- HTML 看板（只读投影 + 变更清单导出） ----------
BOARD_HTML = """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>培星培训计划表 · 看板</title>
<style>
:root{--bg:#f5f7fa;--card:#fff;--ink:#1c2536;--sub:#67718a;--line:#e3e8f0;--brand:#0a66c2;--done:#0f8a5f;--undone:#b7791f;--blocked:#c0392b;--risk:#7c4dcc}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 -apple-system,"Microsoft YaHei",sans-serif;padding:24px}
.wrap{max-width:1180px;margin:0 auto}h1{font-size:22px;margin:0 0 4px}.meta{color:var(--sub);font-size:12px;margin-bottom:18px}
.bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:16px}
button{border:1px solid var(--brand);background:var(--brand);color:#fff;border-radius:8px;padding:7px 14px;cursor:pointer;font-size:13px}
button.ghost{background:#fff;color:var(--brand)}button:hover{opacity:.88}
.stat{display:flex;gap:18px;flex-wrap:wrap;margin-bottom:16px}
.stat div{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 16px;min-width:120px}
.stat b{display:block;font-size:20px}.stat span{color:var(--sub);font-size:12px}
.day{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px}
.day h2{font-size:16px;margin:0 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.slot{margin-bottom:12px}.slot h3{font-size:13px;color:var(--sub);margin:0 0 6px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid var(--line);padding:7px 9px;text-align:left;vertical-align:top}
th{background:#f0f4f9;color:var(--sub);font-weight:600}td.s{white-space:nowrap}
select{border:1px solid var(--line);border-radius:6px;padding:4px 6px;background:#fff;color:var(--ink);font-size:12px}
.tag{display:inline-block;padding:1px 8px;border-radius:20px;font-size:12px}
.t-done{background:#e6f6ef;color:var(--done)}.t-undone{background:#fff4e0;color:var(--undone)}
.t-blocked{background:#fdeaea;color:var(--blocked)}.t-risk{background:#f1eafa;color:var(--risk)}
.note{color:var(--sub);font-size:12px;margin-top:12px;border-left:3px solid var(--brand);padding-left:10px}
.pending{color:var(--undone);font-size:12px}
</style></head><body><div class="wrap">
<h1>培星培训计划表 · 看板</h1>
<div class="meta" id="meta"></div>
<div class="bar">
  <button onclick="exportChanges()">导出变更清单 (.json)</button>
  <button class="ghost" onclick="resetMarks()">清除本地标记</button>
  <span class="pending" id="pending"></span>
</div>
<div class="stat" id="stat"></div>
<div id="days"></div>
<div class="note">本页是 plan.json 的只读投影。下拉框改动只保存在本机浏览器，<b>不会</b>改写计划表。点「导出变更清单」下载文件后，执行<br><code>python training_plan.py apply --root &lt;数据目录&gt; --file &lt;变更清单.json&gt;</code><br>才会整批回写。任一条状态非法则整批拒绝，保证状态一致。
<br><br>时段取值只有「早 / 中 / 晚」三个标签。当前材料没有【各时段的具体时间边界】，本表不设时间区间。</div>
</div>
<script id="plan-data" type="application/json">__PLAN_DATA__</script>
<script>
const plan=JSON.parse(document.getElementById('plan-data').textContent);
const KEY='peixing-training-plan-changes';
const TASK_STATUS=plan.task_status||['已完成','未完成','待解决'];
const RISK_STATUS=plan.risk_status||['未处理','处理中','已解决','已关闭'];
const SLOTS=plan.slots||['早','中','晚'];
let changes={};try{changes=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){changes={}}
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function sel(id,cur,list){return '<select data-id="'+esc(id)+'" onchange="mark(this)">'+list.map(v=>'<option value="'+esc(v)+'"'+(v===cur?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select>'}
function mark(el){changes[el.dataset.id]=el.value;localStorage.setItem(KEY,JSON.stringify(changes));render()}
function tbl(items,cols,fields,statusList){if(!items.length)return '<table><tr><td>当前材料没有【该范围记录】</td></tr></table>';
  return '<table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+items.map(x=>
  '<tr><td class="s">'+sel(x.id,x.status,statusList)+'</td><td>'+esc(x.id)+'</td>'+fields.map(k=>'<td>'+esc(x[k]||'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table>'}
function render(){
  document.getElementById('meta').textContent='生成时间：'+esc(plan.updated_at||'')+' ｜ 数据源：plan.json ｜ 任务 '+plan.tasks.length+' 项 ｜ 风险 '+plan.risks.length+' 项';
  const c={};TASK_STATUS.forEach(s=>c[s]=0);plan.tasks.forEach(t=>c[t.status]=(c[t.status]||0)+1);
  const openR=plan.risks.filter(r=>r.status==='未处理'||r.status==='处理中').length;
  document.getElementById('stat').innerHTML=TASK_STATUS.map(s=>'<div><b>'+(c[s]||0)+'</b><span>'+esc(s)+'任务</span></div>').join('')+'<div><b>'+esc(plan.tasks.length?(c['已完成']||0)+'/'+plan.tasks.length:'无记录')+'</b><span>已完成占比</span></div><div><b>'+openR+'</b><span>未解决风险</span></div>';
  const dates=[...new Set([...plan.tasks.map(t=>t.date),...plan.risks.map(r=>r.date)])].sort();
  document.getElementById('days').innerHTML=dates.length?dates.map(d=>{
    let h='<div class="day"><h2>'+esc(d)+'</h2>';
    SLOTS.forEach(s=>{h+='<div class="slot"><h3>'+esc(s)+'</h3>'+tbl(plan.tasks.filter(t=>t.date===d&&t.slot===s),['状态','ID','任务内容','交付物','完成判据','备注'],['title','deliverable','criterion','note'],TASK_STATUS)+'</div>'});
    h+='<div class="slot"><h3>风险项（独立于时段维护）</h3>'+tbl(plan.risks.filter(r=>r.date===d),['处理状态','ID','风险项','影响','处理动作','责任人','截止','关联任务','备注'],['title','impact','action','owner','due','linked_task_id','note'],RISK_STATUS)+'</div></div>';return h}).join(''):'<div class="day">当前材料没有【培训安排与风险项】，所以给不了。</div>';
  const n=Object.keys(changes).length;
  document.getElementById('pending').textContent=n?('本地待提交变更：'+n+' 项'):'本地无待提交变更';
}
function exportChanges(){
  const arr=Object.keys(changes).map(id=>({id:id,status:changes[id]}));
  const blob=new Blob([JSON.stringify(arr,null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='changes_'+new Date().toISOString().slice(0,10)+'.json';a.click();URL.revokeObjectURL(a.href);
}
function resetMarks(){changes={};localStorage.removeItem(KEY);render()}
render();
</script></body></html>
"""


def cmd_board(root: str, args) -> str:
    plan = load_plan(root)
    d = date_str(parse_date(args.date))
    payload = json.dumps(plan, ensure_ascii=False).replace("</", "<\\/")
    html = BOARD_HTML.replace("__PLAN_DATA__", payload)
    out = args.out or os.path.join(root, "board_%s.html" % d)
    atomic_write(out, html)
    return "已生成看板：%s\n状态仍以 plan.json 为准；看板改动需导出后用 apply 回写。" % out


def cmd_self_test(_root: str, _args) -> str:
    """在临时目录跑完整流程，不触碰真实计划表。"""
    tmp = tempfile.mkdtemp(prefix="peixing_plan_test_")
    root = os.path.join(tmp, "data")
    d1 = (datetime.date.today() - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    d2 = date_str()
    checks = []

    def run(fn, **kw):
        return fn(root, _NS(**kw))

    run(cmd_init, title=DEFAULT_TITLE, force=False)
    run(cmd_new_day, date=d1, morning="自测早段任务A|自测早段任务B",
        noon="自测中段任务A", evening="自测晚段任务A", status=None)
    plan = load_plan(root)
    ids = [t["id"] for t in plan["tasks"]]
    checks.append(("new-day 生成 4 项且分属三时段", len(ids) == 4 and
                   {t["slot"] for t in plan["tasks"]} == {"早", "中", "晚"}))
    run(cmd_set_status, id=ids[0], status="已完成", note=None)
    run(cmd_set_status, id=ids[1], status="待解决", note="自测阻塞占位")
    run(cmd_add_task, date=d2, slot="早", title="自测今日任务",
        deliverable="自测交付物", criterion="自测判据", status=None, note=None)
    run(cmd_add_risk, date=d1, title="自测风险A", impact="", action="",
        owner="", due="", status=None, linked="", note="")
    plan = load_plan(root)
    rid = plan["risks"][0]["id"]
    checks.append(("任务三态写入正确",
                   [t["status"] for t in plan["tasks"][:2]] == ["已完成", "待解决"]))
    checks.append(("风险默认状态为未处理", plan["risks"][0]["status"] == "未处理"))

    run(cmd_view, date=d2)
    run(cmd_progress, date=d2, start=d1)
    run(cmd_carryover, date=d2)
    run(cmd_board, date=d2, out=None)
    run(cmd_export, date=d2, out=None)
    for fn in ["days/%s.md" % d2, "progress_%s_%s.md" % (d1, d2),
               "carryover_%s.md" % d2, "board_%s.html" % d2, "export_%s.md" % d2]:
        p = os.path.join(root, fn)
        checks.append((fn, os.path.exists(p) and os.path.getsize(p) > 0))

    carry = open(os.path.join(root, "carryover_%s.md" % d2), encoding="utf-8").read()
    checks.append(("遗留清单含跨日未完成/待解决", "自测早段任务B" in carry and "自测中段任务A" in carry))
    checks.append(("遗留清单含未解决风险", "自测风险A" in carry))
    checks.append(("遗留清单不含已完成项", "自测早段任务A" not in carry))

    # apply：合法整批
    patch = os.path.join(tmp, "changes_ok.json")
    with open(patch, "w", encoding="utf-8") as f:
        json.dump([{"id": ids[1], "status": "已完成"}, {"id": rid, "status": "已解决"}],
                  f, ensure_ascii=False)
    run(cmd_apply, file=patch)
    plan = load_plan(root)
    checks.append(("apply 整批回写生效",
                   find_task(plan, ids[1])["status"] == "已完成" and
                   find_risk(plan, rid)["status"] == "已解决"))

    # apply：非法整批拒绝（不得部分写入）
    before = find_task(load_plan(root), ids[2])["status"]
    bad = os.path.join(tmp, "changes_bad.json")
    with open(bad, "w", encoding="utf-8") as f:
        json.dump([{"id": ids[2], "status": "已完成"},
                   {"id": rid, "status": "不存在的状态"}], f, ensure_ascii=False)
    rejected = False
    try:
        run(cmd_apply, file=bad)
    except SystemExit:
        rejected = True
    checks.append(("apply 非法批次整批拒绝",
                   rejected and find_task(load_plan(root), ids[2])["status"] == before))

    # 非法状态被拦截
    blocked = False
    try:
        run(cmd_set_status, id=ids[2], status="进行中", note=None)
    except SystemExit:
        blocked = True
    checks.append(("非法任务状态被拦截", blocked))

    lines = ["self-test root: %s" % root]
    for name, ok in checks:
        lines.append("  [%s] %s" % ("OK" if ok else "FAIL", name))
    ok = all(c[1] for c in checks)
    lines.append("结论：%s（%d/%d）" % ("全部通过" if ok else "存在失败项",
                                      sum(1 for c in checks if c[1]), len(checks)))
    return "\n".join(lines) + ("\n" if ok else "\n")


class _NS:
    def __init__(self, **kw):
        self.__dict__.update(kw)


# ---------- 入口 ----------
def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    ap = argparse.ArgumentParser(description="培星培训计划表 - 单一数据源文件引擎")
    ap.add_argument("--root", default=DEFAULT_ROOT, help="数据目录，默认 ~/.workbuddy/peixing-training-plan")
    sub = ap.add_subparsers(dest="cmd")

    p = sub.add_parser("init", help="初始化 plan.json")
    p.add_argument("--title", help="计划表标题，默认「培星培训计划表」")
    p.add_argument("--force", action="store_true", help="覆盖已有 plan.json")

    p = sub.add_parser("new-day", help="按早/中/晚三段批量建当日任务")
    p.add_argument("--date", help="YYYY-MM-DD，默认今天")
    p.add_argument("--morning", help="早段任务，用 | 或 ; 分隔")
    p.add_argument("--noon", help="中段任务，用 | 或 ; 分隔")
    p.add_argument("--evening", help="晚段任务，用 | 或 ; 分隔")
    p.add_argument("--status", help="初始状态，默认「未完成」")

    p = sub.add_parser("add-task", help="添加单项任务")
    p.add_argument("--date", help="YYYY-MM-DD，默认今天")
    p.add_argument("--slot", required=True, choices=SLOTS)
    p.add_argument("--title", required=True)
    p.add_argument("--deliverable")
    p.add_argument("--criterion", help="完成判据")
    p.add_argument("--status", choices=TASK_STATUS, default="未完成")
    p.add_argument("--note")

    p = sub.add_parser("set-task", help="补写/修改任务字段（不改状态）")
    p.add_argument("--id", required=True)
    p.add_argument("--date")
    p.add_argument("--slot", choices=SLOTS)
    p.add_argument("--title")
    p.add_argument("--deliverable")
    p.add_argument("--criterion")
    p.add_argument("--note")

    p = sub.add_parser("set-status", help="更新任务状态")
    p.add_argument("--id", required=True)
    p.add_argument("--status", required=True, choices=TASK_STATUS)
    p.add_argument("--note")

    p = sub.add_parser("add-risk", help="单独登记风险项")
    p.add_argument("--date", help="YYYY-MM-DD，默认今天")
    p.add_argument("--title", required=True)
    p.add_argument("--impact", help="影响")
    p.add_argument("--action", help="处理动作")
    p.add_argument("--owner", help="责任人")
    p.add_argument("--due", help="截止日期或时点，原文记录")
    p.add_argument("--status", choices=RISK_STATUS, default="未处理")
    p.add_argument("--linked", help="关联任务 ID（T-...）")
    p.add_argument("--note")

    p = sub.add_parser("set-risk", help="更新风险项与处理状态")
    p.add_argument("--id", required=True)
    p.add_argument("--status", choices=RISK_STATUS)
    p.add_argument("--title")
    p.add_argument("--impact")
    p.add_argument("--action")
    p.add_argument("--owner")
    p.add_argument("--due")
    p.add_argument("--linked")
    p.add_argument("--note")

    p = sub.add_parser("apply", help="整批回写看板导出的变更清单")
    p.add_argument("--file", required=True, help="changes.json 路径")

    p = sub.add_parser("view", help="生成单日视图 days/YYYY-MM-DD.md")
    p.add_argument("--date")

    p = sub.add_parser("progress", help="生成进度视图")
    p.add_argument("--start", help="起始日 YYYY-MM-DD，默认结束日前 6 天")
    p.add_argument("--date", help="结束日 YYYY-MM-DD，默认今天")

    p = sub.add_parser("carryover", help="生成遗留任务与未解决风险清单")
    p.add_argument("--date", help="截至日 YYYY-MM-DD，默认今天")

    p = sub.add_parser("risks", help="查看风险项清单")
    p.add_argument("--status", choices=RISK_STATUS)
    p.add_argument("--open-only", action="store_true", help="只看未处理/处理中")
    p.add_argument("--out", help="可选，写入 Markdown 文件")

    p = sub.add_parser("board", help="生成可勾选 HTML 看板（只读投影）")
    p.add_argument("--date")
    p.add_argument("--out", help="输出 HTML 路径")

    p = sub.add_parser("export", help="导出全量 Markdown")
    p.add_argument("--date")
    p.add_argument("--out")

    sub.add_parser("self-test", help="临时目录跑全流程自检，不触碰真实数据")

    args = ap.parse_args()
    root = os.path.abspath(os.path.expanduser(args.root))
    if not args.cmd:
        ap.print_help()
        return 1
    if args.cmd == "self-test":
        out = cmd_self_test(root, args)
        print(out)
        return 0 if "全部通过" in out else 1

    handlers = {
        "init": cmd_init, "new-day": cmd_new_day, "add-task": cmd_add_task,
        "set-task": cmd_set_task, "set-status": cmd_set_status,
        "add-risk": cmd_add_risk, "set-risk": cmd_set_risk, "apply": cmd_apply,
        "view": cmd_view, "progress": cmd_progress, "carryover": cmd_carryover,
        "risks": cmd_risks, "board": cmd_board, "export": cmd_export,
    }
    out = handlers[args.cmd](root, args)
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
