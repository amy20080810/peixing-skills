# 示例与效果说明

本目录说明本 Skill 的最终产出形态。**成品样例（含真实项目数据）已从本仓库剔除**，可基于 `assets/template.html` 自行生成。

## 如何得到一份样例

1. 准备输入：定位报告 PPTX，或填写 `inputs/brief-template.md`。
2. 让 Agent 加载本 Skill，说："根据这份定位报告生成招商手册"。
3. Agent 自动：提取数据 → 生成文案 → 配图 → 注入 `assets/template.html` → 交付可预览 HTML。
4. 在浏览器里点几下改字换图，导出 PDF 即对外发布。

生成出的 HTML 具备以下能力：

- 双击即可在浏览器打开，**无需联网、无需代码**（已去除 Google Fonts 外网依赖，改用系统字体栈）。
- 图区默认占位兜底，点图即可换成本地实景照。
- 右下角工具条：✎编辑 / 🖼换图 / 💾保存 / 📄导出PDF / ⬇下载 / ↺重置。

## 从 0 到 1 跑通本 Skill

见 `SKILL.md` 的「执行流程」章节；输入规范见 `inputs/brief-template.md`，版式规范见 `references/design-system.md`。

> 本 Skill 不替代设计师做概念级定制视觉，也不验证客户数据真实性；它做的是"资料→文案→配图→排版→可发布手册"这一段。
