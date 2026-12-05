---
name: peixing-training-plan
version: "1.0.0"
display_name: 培星培训计划表
display_name_en: Peixing Training Plan Table
description: |
  按日期管理「培星培训计划表」的单一数据源台账。每天把培训安排固定划入早 / 中 / 晚三个时段，
  逐项记录「已完成 / 未完成 / 待解决」三态，并独立于时段单独维护风险项及其处理状态
  （未处理 / 处理中 / 已解决 / 已关闭）。提供每日更新、单日视图、进度统计、遗留任务追踪、
  未解决风险归集、可勾选 HTML 看板（变更导出后整批回写）与全量导出。
  This skill should be used when the user asks to create, update, view or audit a dated
  training plan with morning/noon/evening slots, task status tracking, leftover items
  and separately maintained risk items.
  触发词：培星培训计划表、培训计划表、今日培训安排、早中晚安排、培训进度、遗留任务、
  培训待解决、培训风险项、风险处理状态、培训计划看板、training plan、daily training schedule。
description_zh: |
  按日期组织培训安排，每天划为早/中/晚三个时段，逐项记录已完成/未完成/待解决，并单独维护风险项与处理状态；支持每日更新、进度查看、遗留追踪与 HTML 看板。
description_en: |
  A single-source-of-truth ledger for a dated training plan: three daily slots (morning / noon / evening), a three-state task status (done / not done / pending resolution), and separately maintained risk items with their own handling states. Supports daily updates, progress views, leftover tracking and a checkable HTML board.
agent_created: true
category: productivity
---

# 培星培训计划表

## 用途

把培训安排钉在**日期 × 时段**的网格上，把状态钉在**一个文件**上。

- 每天固定三段：`早` / `中` / `晚`。三段是标签，不是时间区间——当前材料没有【各时段的具体时间边界】，本 Skill 不设时间区间。
- 每项任务只有一个状态：`已完成` / `未完成` / `待解决`。
- 风险项**不塞进时段**，单独一张表维护，带自己的处理状态：`未处理` / `处理中` / `已解决` / `已关闭`。
- `plan.json` 是唯一状态源。日报、进度、遗留清单、HTML 看板全部是只读投影，避免多处状态打架。
- 跨日不丢：未完成 / 待解决的任务、未处理 / 处理中的风险自动进入 `carryover`，按登记日算遗留天数。

## 何时使用

| 用户说 | 执行 |
|---|---|
| 「建一份培星培训计划表」「初始化培训计划」 | `init` |
| 「今天早中晚分别做 X / Y / Z」「加一条培训任务」 | `new-day` / `add-task` |
| 「X 做完了」「Y 卡住了」「把 Z 标成待解决」 | `set-status` |
| 「补一下交付物 / 完成判据 / 备注」 | `set-task` |
| 「登记一个风险」「这个风险处理到哪一步了」 | `add-risk` / `set-risk` / `risks` |
| 「今天进度怎么样」「还差什么」 | `view` + `progress` + `carryover` |
| 「给我个能点勾的看板」 | `board`，并说明导出 → `apply` 的回写路径 |
| 「导出整张表」 | `export` |

用户配了每日自动化时，到点按 `references/templates.md` 第 7 节的两条提示词唤起，无需用户主动想起。

## 铁律（违反即返工）

1. **不编造**。任务内容、风险项、责任人、截止、完成判据一律取用户口述原文。字段没给就留空，视图显示 `—`。不代填、不推断、不引用既有项目内容充当计划内容。
2. **不混用枚举**。任务三态只用于 `T-` 条目，风险四态只用于 `R-` 条目。写入前校验；`apply` 任一条非法则整批拒绝，不产生部分写入。
3. **不删除**。无删除命令。条目只在状态上收敛，历史永久保留，遗留可追。
4. **不双写**。看板下拉改动只存浏览器本地；导出变更清单后经 `apply` 回写 `plan.json`。
5. **信息不足就直说**。用户没给当日内容时，写「当前材料没有【当日任务内容】，所以给不了」，并列出需补充项；不用「可能 / 大概 / 通常」掩盖缺口。
6. **进度数字只做计算**。统计值由 `plan.json` 实时算出，不人工填写、不估算、不补历史数据。

## 如何使用

脚本只做确定性读写、校验与渲染；口述内容的理解、拆分与追问由 Agent 完成。数据目录用 `--root` 指定，默认 `~/.workbuddy/peixing-training-plan`。**要用文件卡片直接打开生成的 Markdown / HTML 时，把 `--root` 指向当前会话工作区内的目录**，否则预览器可能因文件在工作区外报错。

脚本路径：`<skill 目录>/scripts/training_plan.py`，纯 Python 标准库，无第三方依赖。下列命令中统一用 `PY` 代指该脚本绝对路径。

### 1. 初始化（只做一次）

```bash
python "$PY" init --root "<数据目录>"
```

成功标志：输出含 `"title": "培星培训计划表"` 的 JSON。已存在时默认不覆盖，避免清空历史。

### 2. 每日更新（四步）

```bash
# ① 建当日三段：条目用 | 或 ; 分隔，追加不覆盖
python "$PY" --root "<数据目录>" new-day --date YYYY-MM-DD \
  --morning "任务A|任务B" --noon "任务C" --evening "任务D"

# ② 补字段（可选；不改状态）
python "$PY" --root "<数据目录>" set-task --id T-YYYYMMDD-01 \
  --deliverable "（用户口述）" --criterion "（用户口述）"

# ③ 改状态：三态之一
python "$PY" --root "<数据目录>" set-status --id T-YYYYMMDD-01 --status 已完成

# ④ 单独维护风险项
python "$PY" --root "<数据目录>" add-risk --date YYYY-MM-DD \
  --title "（用户口述的风险项原文）" --status 未处理
python "$PY" --root "<数据目录>" set-risk --id R-YYYYMMDD-01 \
  --status 处理中 --action "（用户口述的处理动作）"
```

单项任务用 `add-task --date YYYY-MM-DD --slot 早|中|晚 --title "..."`。
关联风险到任务用 `add-risk --linked T-YYYYMMDD-01`，脚本会校验该任务 ID 存在。

### 3. 查看进度与追踪遗留

```bash
python "$PY" --root "<数据目录>" view --date YYYY-MM-DD        # 单日视图 days/YYYY-MM-DD.md
python "$PY" --root "<数据目录>" progress --date YYYY-MM-DD    # 进度 + 按日/时段分解 + 待解决阻塞项
python "$PY" --root "<数据目录>" carryover --date YYYY-MM-DD   # 遗留任务 + 未解决风险 + 遗留天数
python "$PY" --root "<数据目录>" risks --open-only             # 只看未处理/处理中
python "$PY" --root "<数据目录>" export --date YYYY-MM-DD      # 全量 Markdown
```

`view` 同时列出当日登记风险与**往日未解决风险**，`carryover` 归集登记日 ≤ 截至日的全部未收敛任务。汇报时按「已完成 / 未完成 / 待解决 / 未解决风险」四组呈现，不润色状态、不合并条目。

### 4. 可勾选看板（只读投影 + 整批回写）

```bash
python "$PY" --root "<数据目录>" board --date YYYY-MM-DD
# 用 present_files 打开生成的 board_YYYY-MM-DD.html
# 用户点「导出变更清单 (.json)」后：
python "$PY" --root "<数据目录>" apply --file "<下载的 changes_YYYY-MM-DD.json>"
```

看板下拉改动自动存浏览器 localStorage、刷新不丢，但**不改写状态**。必须导出 + `apply` 才落盘。成功标志：`已回写 N 项任务、N 项风险状态`；报「整批拒绝」时按报错行修正清单重跑，无需回滚。

### 5. 自检

```bash
python "$PY" self-test
```

在临时目录跑完整流程，不触碰真实计划表。结论须为「全部通过」。

## 每日引导话术

先问再写，用户只答部分也能落盘：

1. 今天早 / 中 / 晚三段各做什么？
2. 昨天哪些没做完、哪些卡住了？（由 `carryover` 自动归集，不要求用户复述）
3. 每项现在是什么状态：已完成 / 未完成 / 待解决？
4. 有没有要单独登记或推进的风险项？

完整话术、成功标志与逐步排错见 `references/templates.md` 第 4–6 节。

## 关键文件

| 文件 | 内容 |
|---|---|
| `scripts/training_plan.py` | 全部 15 个命令的实现、状态校验、原子写入、视图渲染、HTML 看板生成、14 项 `self-test` |
| `references/schema.md` | 字段字典、两套状态枚举、数据布局、命令速查、参考来源与边界红线 |
| `references/templates.md` | 单日/进度/遗留视图模板、每日更新四问、四步操作（含成功标志与排错）、变更清单格式、自动化提示词 |

## 约束与边界

- 全库检索 `培星培训计划表` 无同名既有文件。`init` 创建空表，**不导入任何既有培训数据**。若需迁移已有表格，先索取源文件，逐行核对后再录入。
- 现有材料只给出「早 / 中 / 晚」三个名称与三类任务状态名称，未给出术语定义、时间边界、状态流转规则。本 Skill 只做字段落地约定，不补定义、不补规则来源。
- 本地 Markdown / JSON 文件，换机器不自动同步；如需同步，把 `--root` 指向同步盘目录。
- 脚本不理解语义、不判断风险等级、不给优先级。自由文本的拆分与追问由 Agent 完成。
- 视图是归集，不是润色。对外汇报前需人工再核一遍措辞；未核实内容不得写入正式材料。
- `present_files` 打开的文件须位于当前会话工作区内；生成前把 `--root` 指过去。
