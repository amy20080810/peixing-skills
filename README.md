# 培星 Skill 合集（Peixing Skills）

培星智学在实战项目中沉淀的一批 **Agent Skill**（Claude / WorkBuddy 通用 `SKILL.md` 规范），覆盖商业地产招商、投资研判、企业培训、AI 上岗训练、化学教学可视化等场景。

每个技能都是一个自包含目录：`SKILL.md` 定义触发条件与执行流程，同级附带 `references/`（知识参考）、`assets/`（模板）、`scripts/`（可执行脚本）、`examples/`（成品示例）。

## 技能目录

| 技能 | 目录 | 适用场景 |
|---|---|---|
| 招商手册制作 Agent | [`skills/zhaoshang-manual-maker`](skills/zhaoshang-manual-maker) | 输入项目资料 → 生成万象城级购物中心招商手册（HTML，可在浏览器内改字换图，一键导出 PDF） |
| 项目投资研判报告 | [`skills/user-investment-prejudge`](skills/user-investment-prejudge) | 依据出让/挂牌文件与测算表，按立项模板输出《项目投资研判报告》网页 PPT，并给出「积极推进/谨慎跟进/建议放弃」结论 |
| 地产投资研判专家 | [`skills/user-property-investment-analysis`](skills/user-property-investment-analysis) | 投拓与决策层视角，漏斗式市场研判 + 脚本财务测算，输出《土地价值研究及投资可行性报告》 |
| FDE 上岗学习系统 | [`skills/fde-onboarding-system`](skills/fde-onboarding-system) | 28 张知识卡 + 随机考试 + 7 天计划 + 多平台六步沙盘 + 面试弹药，训练「把 AI 变成客户店里真干活的员工」 |
| 3D 分子与晶体结构 | [`skills/chem-molecule-viz`](skills/chem-molecule-viz) | 参数化生成「GLB 模型 + spec + 交互式 HTML 查看器」，含分子、晶体、氢键网络、球棍模型预设 |
| 化学反应 3D 视频 | [`skills/chem-3d-video`](skills/chem-3d-video) | 用 Remotion + CPU 光栅化器生成化学反应分子动画视频（球棍模型、CPK 配色、真实键长键角） |
| 青科大化学课题组会议纪要 | [`skills/qingkeda-chem-group-meeting-minutes`](skills/qingkeda-chem-group-meeting-minutes) | 把组会速记 / 录音要点 / 实验进展整理成结构化中文会议纪要 |
| 化学教学片段 | [`skills/chemistry-lesson-fragment`](skills/chemistry-lesson-fragment) | 依据教师提供的一页课件摘录，先建可追溯内容索引，再分步产出课件或题库并校验专业性 |
| 培星培训计划表 | [`skills/peixing-training-plan`](skills/peixing-training-plan) | 按日期管理早/中/晚三段培训计划，三态任务 + 风险项追踪 + 可勾选 HTML 看板 |
| 高校 AI 培训团队交接 | [`skills/training-team-handoff`](skills/training-team-handoff) | 多人多助手协作时明确派工、接单、成果回收、版本核验与下一棒，带验收标准 |
| AI 梅说内容运营 | [`skills/ai-meishuo-content`](skills/ai-meishuo-content) | 小红书 / 公众号 / 视频号 / 抖音四平台，三大内容板块的每日内容生成与发布管理 |
| 小红书小工具打包 | [`skills/minitool-zip-builder`](skills/minitool-zip-builder) | 把 H5 页面打包成符合容器规范的离线 zip，含端能力限制与容器 CSP 约束处理 |
| AI 投入回报测算 | [`skills/ai-investment-roi-calculator`](skills/ai-investment-roi-calculator) | 用 10 年 ROI 工作簿评估企业 AI 投入的商业合理性（成本、节省、NPV、IRR、回收期） |

## 安装方式

把需要的技能目录整个拷到对应 Agent 的 skills 目录下即可：

```bash
# WorkBuddy 用户级技能
cp -r skills/<skill-name> ~/.workbuddy/skills/

# 项目级技能
cp -r skills/<skill-name> <your-project>/.workbuddy/skills/
```

技能通过 `SKILL.md` 头部 frontmatter 的 `name` / `description` 注册，`description` 中的触发词决定何时被自动唤起。

## 目录结构

```
peixing-skills/
├── skills/
│   ├── zhaoshang-manual-maker/          # SKILL.md + assets + inputs + references + examples
│   ├── user-investment-prejudge/        # SKILL.md + scripts + templates
│   ├── user-property-investment-analysis/ # SKILL.md（地产投资研判四阶段流程）
│   ├── fde-onboarding-system/           # SKILL.md + 知识卡
│   ├── chem-molecule-viz/               # SKILL.md + *.py 生成器 + 示例（冰 Ih/Ic 晶格、水/过氧化氢/甲烷）
│   ├── chem-3d-video/                   # SKILL.md + reference/（Remotion 工程）+ scripts
│   ├── qingkeda-chem-group-meeting-minutes/
│   ├── chemistry-lesson-fragment/       # SKILL.md + scripts + 试跑样例
│   ├── peixing-training-plan/
│   ├── training-team-handoff/           # SKILL.md + references
│   ├── ai-meishuo-content/
│   ├── minitool-zip-builder/            # SKILL.md + references + scripts + skill-package.json
│   └── ai-investment-roi-calculator/
└── README.md
```

## 说明

- 各技能的 `name` 字段与目录名可能不完全一致（目录名做了英文可读化），以 `SKILL.md` 内的 `name` 为准。
- `chem-molecule-viz` 中的 `.glb` / `.html` 为可交互示例产物，直接用浏览器打开 `*.html` 即可查看 3D 效果。
- 部分技能含内部业务模板（如立项报告章节模板、招商手册版式），对外复用前请自行核对其中的公司口径与数据。

---

由培星智学整理并开源。
