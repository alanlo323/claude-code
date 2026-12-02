// research-report.workflow.mjs
// 技术研究报告 workflow。
// 由 run.ts 通过 @claude-code-best/workflow-engine 的 runWorkflow() 直接执行——
// 不经 Workflow 工具、不经核心 runAgent。脚本内的 agent / parallel / pipeline /
// phase / log / args 均为引擎运行时注入的全局（见 src/engine/script.ts 的沙箱）。
//
// 编排：多角度并行调研（parallel 屏障）→ 逐条深挖（pipeline 无屏障）→ 综合成报告。

export const meta = {
  name: 'research-report',
  description:
    'Multi-angle tech research → deep-read → synthesize into a Markdown report',
  whenToUse: '調研一個技術主題：從多個角度並行研究、逐條深挖、綜合成結構化報告',
  phases: [
    { title: 'Research', detail: '多角度並行調研（parallel 屏障）' },
    { title: 'DeepRead', detail: '逐條深挖（pipeline 無屏障）' },
    { title: 'Synthesize', detail: '綜合成 Markdown 報告' },
  ],
}

// agent(schema) 让子 agent 返回「校验对象」而非纯文本。
const ANGLE_SCHEMA = {
  type: 'object',
  required: ['angle', 'findings'],
  properties: {
    angle: { type: 'string', description: '本次調研的角度名' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['claim', 'evidence'],
        properties: {
          claim: { type: 'string', description: '一句話結論' },
          evidence: { type: 'string', description: '依據/來源/理由' },
        },
      },
    },
  },
}

const DEEP_SCHEMA = {
  type: 'object',
  required: ['claim', 'analysis', 'confidence'],
  properties: {
    claim: { type: 'string' },
    analysis: { type: 'string', description: '機理/前提/邊界/反例' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
}

// ---- 输入（由 run.ts 通过 args 透传）----
const topic = args.topic
if (typeof topic !== 'string' || topic.length === 0) {
  throw new Error('research-report 需要 args.topic（研究主題字符串）')
}
const angles =
  Array.isArray(args.angles) && args.angles.length > 0
    ? args.angles
    : ['核心概念與原理', '主流方案與對比', '工程實踐與權衡', '生態與趨勢']

// ---- Phase 1：多角度并行调研。parallel = 屏障，等所有角度完成后才继续。----
phase('Research')
log(`主題「${topic}」：${angles.length} 個角度並行調研中`)
const researched = await parallel(
  angles.map(
    a => () =>
      agent(
        `你是資深技術研究分析師。針對技術主題「${topic}」，從「${a}」角度調研，給出該角度下 2-4 條最關鍵的技術發現，每條須附依據。`,
        { label: `research:${a}`, phase: 'Research', schema: ANGLE_SCHEMA },
      ),
  ),
)
// parallel 返回 (object|null)[]：skipped/dead 的角度为 null，过滤后展平
const allFindings = researched
  .filter(Boolean)
  .flatMap(r => r.findings.map(f => ({ ...f, angle: r.angle })))
log(`收集到 ${allFindings.length} 條發現，進入深挖`)

if (allFindings.length === 0) {
  return {
    topic,
    report: '（所有角度調研均失敗，無可用發現）',
    anglesCovered: 0,
    findingsDeepened: 0,
  }
}

// ---- Phase 2：逐条深挖。pipeline = 无屏障，每条发现独立跑完所有 stage，互不等待。----
phase('DeepRead')
const deepened = await pipeline(
  allFindings,
  f =>
    agent(
      `針對以下技術發現，深入分析其機理、成立前提、適用邊界與可能的反例：\n結論：${f.claim}\n依據：${f.evidence}\n角度：${f.angle}`,
      { label: `deep:${f.angle}`, phase: 'DeepRead', schema: DEEP_SCHEMA },
    ),
  // 第二个 stage：按置信度标注交叉价值（演示多 stage pipeline 链式传递）。
  // stage-1 若 dead 返回 null，这里显式守卫——避免对 null 取属性（否则被 pipeline
  // 的 per-item catch 吞掉、整条静默丢失）。
  d =>
    d
      ? {
          ...d,
          crossCutting:
            d.confidence === 'high' ? '可作為報告主幹' : '需謹慎引用或佐證',
        }
      : null,
)
const deepFindings = deepened.filter(Boolean)
log(`深挖完成 ${deepFindings.length}/${allFindings.length} 條`)

// ---- Phase 3：综合成 Markdown 报告（无 schema → 返回纯文本）----
phase('Synthesize')
const report = await agent(
  `你是首席技術分析師。基於以下經深挖的技術發現，綜合一份結構化研究報告（純 Markdown 敍述）。\n要求：含摘要、分角度分析、關鍵結論、落地建議與風險；用自然語言陳述每條發現並標註 confidence。\n禁止：在報告中粘貼 JSON 代碼塊或原樣引用下方輸入數據。\n\n主題：${topic}\n\n深度發現（JSON，僅供你理解，不要原樣輸出）：\n${JSON.stringify(deepFindings)}`,
  { label: 'synthesize', phase: 'Synthesize', maxTokens: 8192 },
)

return {
  topic,
  report,
  anglesCovered: angles.length,
  findingsDeepened: deepFindings.length,
}
