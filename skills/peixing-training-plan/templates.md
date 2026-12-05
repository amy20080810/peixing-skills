# 培星培训计划表 · 视图模板与每日更新话术

> 以下模板中的 `（……）` 均为**结构占位**，不是真实培训内容、不是案例。
> 现有材料没有【任何一条培训任务、风险项、责任人、日期安排】，本 Skill 不代填。

## 1. 单日视图模板（`days/YYYY-MM-DD.md`，由 `view` 生成）

```markdown
# 培星培训计划表 · YYYY-MM-DD

> 本页由 plan.json 生成，只读投影。状态以 plan.json 为准。

## 早

| 状态 | ID | 任务内容 | 交付物 | 完成判据 | 备注 | 更新时间 |
|---|---|---|---|---|---|---|
| （任务状态） | T-YYYYMMDD-NN | （用户口述原文） | （交付物或 —） | （完成判据或 —） | （备注或 —） | YYYY-MM-DD HH:MM |

## 中

（同上表结构）

## 晚

（同上表结构）

## 风险项

### 当日登记

| 处理状态 | ID | 风险项 | 影响 | 处理动作 | 责任人 | 截止 | 关联任务 | 登记日 | 备注 |
|---|---|---|---|---|---|---|---|---|---|
| （风险处理状态） | R-YYYYMMDD-NN | （用户口述原文） | （或 —） | （或 —） | （或 —） | （或 —） | （T-... 或 —） | YYYY-MM-DD | （或 —） |

### 往日未解决（累积，不因跨日消失）

（同上表结构）

## 遗留任务（截至 YYYY-MM-DD）

- T-YYYYMMDD-NN ｜ 原日期 ｜ 时段 ｜ 任务内容 ｜ 遗留 N 天
```

## 2. 进度视图模板（`progress_<起始>_<结束>.md`）

```markdown
# 培星培训计划表 · 进度 YYYY-MM-DD ~ YYYY-MM-DD

> 统计口径：按任务登记日期筛选；数字由 plan.json 计算，非人工填写。

## 总览

| 指标 | 值 |
|---|---|
| 任务总数 | （计算值） |
| 已完成 | （计算值） |
| 未完成 | （计算值） |
| 待解决 | （计算值） |
| 已完成占比 | （已完成/总数；无记录时写「当前材料没有【任务记录】，所以给不了完成率」） |
| 未解决风险数 | （计算值） |

## 按日期

| 日期 | 时段 | 已完成 | 未完成 | 待解决 |
|---|---|---|---|---|

## 待解决任务（阻塞项）

（任务表；无记录时写「当前材料没有【该时段任务】」）
```

## 3. 遗留清单模板（`carryover_YYYY-MM-DD.md`）

```markdown
# 培星培训计划表 · 遗留与风险追踪 YYYY-MM-DD

> 口径：登记日期 ≤ 截至日 且状态为「未完成 / 待解决」的任务，以及状态为「未处理 / 处理中」的风险。

## 遗留任务

| 状态 | ID | 原日期 | 时段 | 任务内容 | 交付物 | 完成判据 | 遗留天数 | 备注 |
|---|---|---|---|---|---|---|---|---|

## 待解决任务（阻塞项，需决策或补材料）

（任务表）

## 未解决风险

（风险表）
```

## 4. 每日更新引导话术（四问法，先问再写）

按顺序问，用户只答其中几问也能落盘；未答字段留空，不代填。

1. **今天早 / 中 / 晚三段各要做什么？**（对应 `new-day --morning --noon --evening`，条目用 `|` 分隔）
2. **昨天哪些还没做完、哪些卡住了？**（对应 `carryover`；由脚本自动归集，不要求用户复述）
3. **每项现在是什么状态：已完成 / 未完成 / 待解决？**（对应 `set-status`）
4. **有没有要单独登记或推进的风险项？**（对应 `add-risk` / `set-risk`）

> 用户没给内容时，写「当前材料没有【当日任务内容】，所以给不了」，并列出需补充项：
> 需补充的数据：【日期】、【时段】、【任务内容】；需补充的状态：【每项的任务状态】、【风险处理状态】。

## 5. 每日更新四步（含成功标志与排错）

| 步 | 点哪里 / 跑什么 | 填什么（可复制） | 看到什么算成功 | 卡住怎么办 |
|---|---|---|---|---|
| ① 初始化 | 终端跑 `python scripts/training_plan.py init --root "<数据目录>"` | `<数据目录>` 换成实际目录；要能直接打开文件卡片时用当前工作区内目录 | 输出含 `"title": "培星培训计划表"` 的 JSON | 提示「未找到 plan.json」→ 先跑 init；路径含空格要加双引号 |
| ② 建当日三段 | `python scripts/training_plan.py --root "<数据目录>" new-day --date YYYY-MM-DD --morning "任务A\|任务B" --noon "任务C" --evening "任务D"` | 任务文字用用户口述原文，`\|` 分隔；日期严格 `YYYY-MM-DD` | 输出逐行 `T-YYYYMMDD-NN [早/中/晚] 任务名` | 报「时段取值非法」→ `slot` 只能是 早/中/晚；报「日期格式错误」→ 检查连字符与位数 |
| ③ 更新状态 | `python scripts/training_plan.py --root "<数据目录>" set-status --id T-YYYYMMDD-NN --status 已完成` | `--status` 三选一：已完成 / 未完成 / 待解决 | 输出 `任务 T-... → 已完成` | 报「任务 ID 不存在」→ 先跑 `view` 查 ID；报「取值非法」→ 状态写法必须与三态完全一致 |
| ④ 看进度与遗留 | `python scripts/training_plan.py --root "<数据目录>" view --date YYYY-MM-DD`<br>`... carryover --date YYYY-MM-DD`<br>`... progress --date YYYY-MM-DD` | 只填日期 | 输出 `已生成单日视图 / 已生成遗留清单 / 已生成进度视图` + 文件绝对路径 | 视图里全是 `—` → 字段本来就没提供，用 `set-task --id ... --deliverable ... --criterion ...` 补写；不要自己补内容 |

风险项独立维护：

```bash
# 登记
python scripts/training_plan.py --root "<数据目录>" add-risk \
  --date YYYY-MM-DD --title "（用户口述的风险项原文）" --status 未处理
# 推进
python scripts/training_plan.py --root "<数据目录>" set-risk \
  --id R-YYYYMMDD-NN --status 处理中 --action "（用户口述的处理动作）"
# 只看未解决
python scripts/training_plan.py --root "<数据目录>" risks --open-only
```

## 6. HTML 看板与变更清单

```bash
python scripts/training_plan.py --root "<数据目录>" board --date YYYY-MM-DD
```

看板是**只读投影**：下拉框改动只保存在浏览器 localStorage，自动保存、刷新不丢，但**不会**改写 `plan.json`。
点「导出变更清单 (.json)」下载文件，格式如下（数组，元素只含 `id` 与 `status`）：

```json
[
  { "id": "T-YYYYMMDD-NN", "status": "已完成" },
  { "id": "R-YYYYMMDD-NN", "status": "已解决" }
]
```

回写：

```bash
python scripts/training_plan.py --root "<数据目录>" apply --file "<下载的 changes_YYYY-MM-DD.json>"
```

成功标志：`已回写 N 项任务、N 项风险状态`。
排错：报「整批拒绝，未写入任何状态」→ 看报错行，常见两种：`T-` 条目写了风险状态、`R-` 条目写了任务状态，或 ID 不存在。修正后重跑，前一批次未写入任何内容，无需回滚。

## 7. 自动化配置（可选）

建两条每日任务，提示词自包含，未来运行读不到本次对话：

- **晨间建表**（每天 08:00）：`调用 peixing-training-plan，把口述的当日培训安排按早/中/晚三段写入培星培训计划表，数据目录用 --root 指定的路径，未提供的字段留空，不代填。`
- **收尾盘点**（每天 21:00）：`调用 peixing-training-plan，生成当日视图、进度视图与遗留清单，列出所有未完成/待解决任务与未处理/处理中风险，只报告不改写状态。`

rrule 示例：`FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;BYHOUR=8;BYMINUTE=0`
