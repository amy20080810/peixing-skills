---
name: ai-investment-roi-calculator
description: Assess the business case for a company's AI initiative using a 10-year ROI workbook. Use when a founder, business lead, or consultant needs to estimate AI costs, cost savings, error reduction, capacity gains, revenue contribution, payback, NPV, IRR, or scenario risk; not for securities or personal investment advice.
---

# AI 投入回报测算

Use this skill to turn a proposed enterprise-AI initiative into a transparent, scenario-based business case. The aim is decision support: identify what must be true for the investment to work, not to promise a return.

The reusable calculation template is [assets/AI投资测算表V3.xlsx](assets/AI投资测算表V3.xlsx). Before changing it, make a working copy in the user's selected folder; do not overwrite the asset.

## Workflow

1. Clarify the decision: which AI initiative is proposed, which departments and processes are in scope, and whether the question is POC approval, scaled rollout, or full deployment.
2. Collect inputs in the order in [references/input-map.md](references/input-map.md). Use estimates when verified data is unavailable, label them as estimates, and never ask for confidential files unless the user explicitly offers them.
3. Populate only the intended editable inputs in the working copy. Preserve formulas, sheet order, and formatting. Do not replace formula cells with hardcoded results.
4. Review the decision outputs: one-time investment, 10-year total cost, four value dimensions (cost saving, error reduction, capacity gain, incremental profit), NPV, IRR, payback, ROI, and the optimistic/base/pessimistic comparison.
5. Report the result in plain language: the base case, what makes it fail, the smallest sensible Gate 1 POC, the metrics that must be observed, and what inputs are assumptions rather than facts.

## Interpretation rules

- Treat increased capacity as value only to the extent the business can monetize it. Do not count “hours saved” as revenue by default.
- Treat revenue contribution as incremental **net profit**, not sales revenue. Do not convert projected revenue directly into benefit.
- Keep implementation, integration, training, SaaS, model/token, ongoing maintenance, and a risk reserve as separate cost categories.
- Use the three scenarios to express adoption, realization, delay, cost overrun, cost-saving, and revenue differences. Do not collapse uncertainty into a single optimistic number.
- For a high-uncertainty proposal, recommend a staged Gate 1 POC rather than a 10-year commitment.
- Do not make buy/sell recommendations, guarantee ROI, or present the model as legal, tax, accounting, or investment advice.

## Important template note

The template has 15 linked sheets and is designed for Excel. Some third-party renderers may display `#NAME?` for formulas with Chinese sheet references even though the original formulas are intact. Verify decision outputs in Excel before presenting them externally; if calculation cannot be verified, provide the completed input workbook but do not state final NPV, IRR, payback, or ROI as confirmed.

## Deliverable

Provide the completed working workbook and a concise decision summary containing:

- decision and scope;
- base, optimistic, and pessimistic outcomes;
- the three most sensitive assumptions;
- Gate 1 budget, pass/fail criteria, and the next decision;
- a clear “model estimate, not a return commitment” disclaimer.
