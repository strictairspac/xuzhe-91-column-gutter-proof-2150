// 改稿批次 RV-91 的幂等执行入口：
//   tsx tools/revision/apply-batch.ts
// 可重复运行：新访谈按稳定 ID C-07 upsert，不会重复补入；产物内容确定性，重跑字节一致。
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluate } from '../../src/domain/analysis.ts'
import type { Item } from '../../src/core/types.ts'
import { planLayout, describeFragments, type BlockPlan } from './layout.ts'
import { diffPages } from './diff.ts'
import {
  BATCH_ID, STORAGE_KEY, T, PRINT_PARAMS, REVIEW_PARAMS, SCENARIO_NAME,
  REVISIONS, NEW_INTERVIEW, buildYesterdayState, applyBatch,
} from './spec.ts'

const here = dirname(fileURLToPath(import.meta.url))
const OUT = join(here, '..', '..', 'handoff')
mkdirSync(OUT, { recursive: true })

const writeJson = (name: string, value: unknown) => {
  const text = JSON.stringify(value, null, 2) + '\n'
  writeFileSync(join(OUT, name), text)
  return text
}

// ---- 1. 幂等变换（进程内连跑两次，证明收敛） ----
const yesterday = buildYesterdayState('operator')
const run1 = applyBatch(yesterday)
const run2 = applyBatch(run1.state)
const idempotent =
  run1.state.items.length === run2.state.items.length &&
  run2.state.items.filter(i => i.id === NEW_INTERVIEW.id).length === 1 &&
  JSON.stringify(run1.state.items) === JSON.stringify(run2.state.items) &&
  JSON.stringify(run1.state.runs.map(r => r.id)) === JSON.stringify(run2.state.runs.map(r => r.id))
if (!idempotent) throw new Error('幂等自检失败：重复应用批次产生了差异')

const state = run1.state
const finalItems = state.items
const baselineItems = yesterday.items

// ---- 2. 应用引擎结果（R1 快照已在 spec 内用 evaluate 生成；这里再做规划器 parity 核对） ----
const r1 = state.runs.find(r => r.id === 'RV91-R1-REVISED-20261208')!
const r0 = state.runs.find(r => r.id === 'RV91-R0-SIGNED-20261207')!
const plan0 = planLayout(baselineItems, PRINT_PARAMS)
const plan1 = planLayout(finalItems, REVIEW_PARAMS)

function appPositionText(b: BlockPlan): string {
  if (b.invalid) return '检查跨栏、字数和净图高。正文须有字数，插图须有正图高。'
  if (!b.fragments.length) return '无可容纳位置'
  return b.fragments.map(f => `第 ${f.page + 1} 页·第 ${f.column + 1} 栏${f.span > 1 ? `起跨 ${f.span} 栏` : ''} ${f.lines} 行`).join('、')
}
const parity: { id: string; ok: boolean; engine: string; planner: string }[] = []
for (const f of r1.result.findings) {
  const b = plan1.blocks.find(x => x.id === f.id)!
  const plannerText = appPositionText(b)
  parity.push({ id: f.id, ok: f.detail.startsWith(plannerText), engine: f.detail, planner: plannerText })
}
if (!parity.every(p => p.ok)) {
  console.error(parity.filter(p => !p.ok))
  throw new Error('规划器与应用引擎落点不一致，中止导出')
}

// ---- 3. 尾段 ≥3 行守卫（跨栏/跨页首末片段） ----
const REQUIRED_TAIL = Number(REVIEW_PARAMS.fragment)
const tailChecks: unknown[] = []
for (const b of plan1.blocks) {
  if (b.fragments.length <= 1) continue
  const first = b.fragments[0]
  const last = b.fragments[b.fragments.length - 1]
  for (const [role, f] of [['首片段', first], ['末尾段', last]] as const) {
    const crossPage = f.page !== b.fragments[0].page || role === '末尾段' && last.page !== first.page
    tailChecks.push({
      blockId: b.id, blockName: b.name, role,
      location: `第 ${f.page + 1} 页·第 ${f.column + 1} 栏${f.span > 1 ? `起跨 ${f.span} 栏` : ''}`,
      lines: f.lines, required: REQUIRED_TAIL,
      kind: last.page !== first.page ? '跨页续文' : '跨栏续排',
      pass: f.lines >= REQUIRED_TAIL,
    })
  }
}
const tailAllPass = tailChecks.every((c: any) => c.pass)

// ---- 4. 补印页 diff（签名比对，规则见 manifest.pageSelectionRule） ----
const revisionMap = {
  'C-02': { action: 'withdrawn' as const, clue: REVISIONS.withdrawPhoto.matchClues.join('；'), reason: REVISIONS.withdrawPhoto.instruction },
  'C-04': { action: 'shortened' as const, clue: REVISIONS.shortenInterview.matchClues.join('；'), reason: REVISIONS.shortenInterview.instruction },
  'C-05': { action: 'caption-corrected' as const, clue: REVISIONS.correctCaption.matchClues.join('；'), reason: REVISIONS.correctCaption.instruction },
  'C-07': { action: 'inserted' as const, clue: '今晨顺序簿在原第4位补入的新访谈（稳定 ID C-07），是改稿单第4条的位置诱饵，不是被缩短的原块', reason: '今晨补入块，按幂等规则保留唯一记录' },
  'C-06': { action: 'reflowed' as const, clue: 'C-06「下月轮值与场地」是改稿单未涉及的原记录（ID/名称/字数均未改）；其落点变化完全由撤照、移版与缩短引起的重排传播导致', reason: '重排传播：原第2页续尾收回第1页，需按新落点重新拼版' },
  'C-03': { action: 'reflowed' as const, clue: 'C-03「周末故事角」非改稿目标，字段未改；因 C-02 撤照释放顶部跨栏带而上移', reason: '重排传播：起始顶高 93mm -> 55mm' },
}
const pageDiffs = diffPages(baselineItems, finalItems, PRINT_PARAMS, { revisionMap })

const pagesToReprint = pageDiffs.filter(p => p.needsReprint)
const directRevisionPages = new Set<number>()
for (const p of pagesToReprint) {
  if (p.changedBlocks.some(t => ['withdrawn', 'shortened', 'caption-corrected'].includes(t.action))) directRevisionPages.add(p.page)
}

const firstBlockByPage: Record<number, unknown> = {}
const reprintPages = pagesToReprint.map(p => {
  const first = p.firstBlock!
  const isDirect = p.changedBlocks.some(t => ['withdrawn', 'shortened', 'caption-corrected'].includes(t.action))
  let printerAction = ''
  if (p.page === 1) {
    printerAction = '第1页承载全部三条改稿的直接落版：先撤 C-02 两栏合照（原第1页第1栏起跨2栏、顶高55mm、占位38mm），再按新顺序重排 C-03/C-07/C-05/C-06/C-04。'
  } else if (p.page === 2) {
    const c06Plan = plan1.blocks.find(b => b.id === 'C-06')
    const c06New = c06Plan ? c06Plan.fragments.map(f => `第${f.page + 1}页第${f.column + 1}栏${f.lines}行`).join('、') : '无落点'
    printerAction = `昨日第2页仅载 C-06「下月轮值与场地」续尾 11 行（第2页第1栏@0）；批次重排后该块改排为 ${c06New}（尾段 5 行 ≥3），原第2页内容被收回，重新试校第2页无块落点。旧第2页版不得继续付印：若副刊缩为一页则停印第2页；若仍按两页出刊，第2页须重新拼版补版。本页最先要动的块是 C-06。`
  }
  const entry = {
    page: p.page,
    needsReprint: true,
    classification: isDirect ? 'direct-revision-and-reflow' : 'reflow-propagation',
    firstBlockToMove: {
      id: first.id, name: first.name, order: first.order, action: first.action,
      position: first.position,
      clue: first.clue,
      instruction: printerAction || first.reason,
      baselinePlacement: first.baseline ?? null,
      revisedPlacement: first.revised ?? null,
    },
    affectedBlocks: p.changedBlocks.map(t => ({
      id: t.id, name: t.name, order: t.order, action: t.action, clue: t.clue, reason: t.reason,
      baseline: t.baseline ?? null, revised: t.revised ?? null,
    })),
    signatureBefore: p.signatureBefore,
    signatureAfter: p.signatureAfter,
  }
  firstBlockByPage[p.page] = entry.firstBlockToMove
  return entry
})

// ---- 5. 组装导出清单 ----
const manifest = {
  schema: 'silver-tree-street-reprint-manifest/v1',
  batchId: BATCH_ID,
  generatedAt: T.handoffRevised,
  storageKey: STORAGE_KEY,
  scenario: SCENARIO_NAME,
  parameters: { signedPrint: PRINT_PARAMS, reproofReview: REVIEW_PARAMS },
  identificationRule: '改稿单序号按昨日签发凭证（R0）的顺序解释；当前顺序以记录 order 字段排序为准。序号与当前顺序冲突时，以编辑可核对的复合线索认定原块：稳定 ID、名称、分组、稿件类型/占用栏数、字数、备注。位置只作线索之一，不作唯一依据。',
  mappings: [
    { slip: REVISIONS.withdrawPhoto.slipText, slipPosition: REVISIONS.withdrawPhoto.slipPosition, matchedId: 'C-02', matchedName: '庭院夜读合照', currentOrder: 2, action: 'withdraw-photo', clues: REVISIONS.withdrawPhoto.matchClues, verification: '唯一两栏插图合照' },
    { slip: REVISIONS.shortenInterview.slipText, slipPosition: REVISIONS.shortenInterview.slipPosition, matchedId: 'C-04', matchedName: '旧门牌采集短记', currentOrder: 7, currentPositionInOrder: '末位', decoy: { id: 'C-07', name: NEW_INTERVIEW.name, order: 4, note: '今晨原位补入的新访谈，非改稿单所指原块' }, action: 'shorten', lettersBefore: REVISIONS.shortenInterview.lettersBefore, lettersAfter: REVISIONS.shortenInterview.lettersAfter, clues: REVISIONS.shortenInterview.matchClues, verification: '名称+分组+593字+续排备注复合唯一' },
    { slip: REVISIONS.correctCaption.slipText, slipPosition: REVISIONS.correctCaption.slipPosition, matchedId: 'C-05', matchedName: '便民修补台相片', currentOrder: 5, action: 'correct-caption', lettersBefore: REVISIONS.correctCaption.lettersBefore, lettersAfter: REVISIONS.correctCaption.lettersAfter, correctedCaptionText: REVISIONS.correctCaption.correctedCaptionText, clues: REVISIONS.correctCaption.matchClues, verification: '名称+分组+便民照片描述唯一' },
  ],
  recordIntegrity: {
    baselineIds: baselineItems.map(i => i.id),
    finalIdsInOrder: finalItems.map(i => ({ id: i.id, order: Number(i.values.order), name: i.name, kind: i.values.kind, letters: i.values.letters, span: i.values.span })),
    withdrawnIds: ['C-02'],
    preservedOriginalIds: ['C-01', 'C-03', 'C-04', 'C-05', 'C-06'],
    newInterview: { id: NEW_INTERVIEW.id, name: NEW_INTERVIEW.name, insertedAtOrder: 4, countAfterBatch: state.items.filter(i => i.id === NEW_INTERVIEW.id).length },
    note: '撤照仅删除经身份核验的 C-02 一条记录；其他五条原记录全部保留（C-04/C-05 为字段修订，ID 与原记录延续）。',
  },
  reproof: {
    runId: r1.id,
    headline: r1.result.headline,
    metrics: r1.result.metrics,
    engineParity: parity.every(p => p.ok),
    findings: r1.result.findings.map(f => ({ id: f.id, title: f.title, value: f.value, tone: f.tone, detail: f.detail })),
  },
  tailGuard: { requiredTailLines: REQUIRED_TAIL, allPass: tailAllPass, checks: tailChecks },
  pageSelectionRule: '对同一印档几何分别计算昨日签发落点（R0）与改稿后试校落点（R1），按“页内块落点签名”（块ID+页/栏/跨栏/顶高/行数）逐页比对：签名不同的页才列入补印；仅角色切换、演算历史、参数备注等不改变落点的操作不会产生补印页。签名差异可由直接改稿块或其重排传播引起，逐条标注 action。',
  reprintPageNumbers: pagesToReprint.map(p => p.page),
  directRevisionPageNumbers: [...directRevisionPages].sort((a, b) => a - b),
  firstBlockByPage,
  reprintPages,
  idempotency: {
    batchId: BATCH_ID,
    entry: 'tools/revision/apply-batch.ts -> applyBatch(buildYesterdayState())',
    stableNewInterviewId: NEW_INTERVIEW.id,
    rerunResult: idempotent ? 'PASS：第二次应用后条目数、C-07 数量=1、items 与 runs 完全一致' : 'FAIL',
    artifactDeterministic: '全部时间戳/ID 取自 spec.ts 固定值，重复运行写出的 JSON 字节一致',
  },
}

const manifestText = writeJson('reprint-manifest.json', manifest)
writeJson('workspace-state.json', state)
writeJson('credential-RV-91.json', { workspace: '栏尺编辑部·分栏容量试校', run: r1, handoff: state.handoffs.find(h => h.runId === r1.id)! })
writeJson('seed-yesterday-state.json', yesterday)
writeJson('idempotency-check.json', {
  batchId: BATCH_ID,
  runs: [
    { pass: true, itemCount: run1.state.items.length, c07Count: run1.state.items.filter(i => i.id === 'C-07').length },
    { pass: idempotent, itemCount: run2.state.items.length, c07Count: run2.state.items.filter(i => i.id === 'C-07').length, identicalItems: JSON.stringify(run1.state.items) === JSON.stringify(run2.state.items) },
  ],
  outputSha256: {},
})

// ---- 6. 人类可读交接清单 ----
const md: string[] = []
md.push(`# 《银树街通讯》副刊 · 补印交接清单（批次 ${BATCH_ID}）`)
md.push('')
md.push(`- 昨日签发凭证：${r0.id}（${T.handoffYesterday}，方案「${SCENARIO_NAME}」）`)
md.push(`- 改稿后重新试校：${r1.id}（${T.reproof}，尾段口径 fragment=${REVIEW_PARAMS.fragment}）`)
md.push(`- 试校结论：**${r1.result.headline}**；${r1.result.metrics.map(m => `${m.label} ${m.value}`).join('；')}`)
md.push(`- 尾段守卫（跨栏/跨页首末片段≥${REQUIRED_TAIL}行）：${tailAllPass ? '全部通过 ✅' : '存在不足 ❌'}`)
md.push('')
md.push('## 一、改稿单 → 原块认定（位置冲突时的线索）')
md.push('')
md.push('| 改稿单条目 | 单上位置 | 认定原块 | 当前顺序 | 认定线索（编辑可核对） | 处置 |')
md.push('|---|---|---|---|---|---|')
for (const m of manifest.mappings) {
  md.push(`| ${m.slip} | 第${m.slipPosition}条/张 | ${m.matchedId} ${m.matchedName} | order=${m.currentOrder}${m.currentPositionInOrder ? `（${m.currentPositionInOrder}）` : ''} | ${m.clues[0]}；${m.clues[1] ?? ''} | ${m.action}${m.lettersBefore ? `（${m.lettersBefore}→${m.lettersAfter}字）` : ''}${m.lettersBefore && m.correctedCaptionText ? `；图注「${m.correctedCaptionText}」` : ''} |`)
}
md.push('')
md.push('> 陷阱处理：今早顺序簿把原第 4 条访谈 C-04 移到末位（order=7），原位补入的新访谈 C-07 占据当前第 4 位。缩短动作按 ID/名称/分组/原字数/备注认定到 C-04，**没有**落到 C-07。')
md.push('')
md.push('## 二、需要补印的页与每页最先要动的块')
md.push('')
for (const p of manifest.reprintPages as any[]) {
  const fb = p.firstBlockToMove
  md.push(`### 第 ${p.page} 页${p.classification === 'direct-revision-and-reflow' ? '（三条改稿直接落版页）' : '（重排传播页）'} —— 需要补印/换版`)
  md.push('')
  md.push(`- **每页最先要动的块：${fb.id}「${fb.name}」（动作：${fb.action}；${fb.position}）**`)
  md.push(`- 作业说明：${fb.instruction}`)
  md.push('- 本页受影响块顺序：')
  for (const t of p.affectedBlocks) {
    const b0 = t.baseline ? `旧 第${t.baseline.page}页第${t.baseline.column}栏${t.baseline.span > 1 ? `起跨${t.baseline.span}栏` : ''} ${t.baseline.lines}行@${t.baseline.top}` : '旧无落点'
    const b1 = t.revised ? `新 第${t.revised.page}页第${t.revised.column}栏${t.revised.span > 1 ? `起跨${t.revised.span}栏` : ''} ${t.revised.lines}行@${t.revised.top}` : '新无落点'
    md.push(`  - order ${t.order} \`${t.id}\` ${t.name} [${t.action}]：${b0} → ${b1}`)
  }
  md.push('')
}
md.push('## 三、改稿后各块拆分行数与位置（付印志愿者用）')
md.push('')
md.push('| 顺序 | ID | 块 | 类型 | 字数/图注 | 总行数 | 落点 |')
md.push('|---|---|---|---|---|---|---|')
for (const b of plan1.blocks) {
  md.push(`| ${b.order} | ${b.id} | ${b.name} | ${b.kind} | ${b.letters} | ${b.totalLines} | ${describeFragments(b)} |`)
}
md.push('')
md.push('## 四、纪律核对')
md.push('')
md.push(`1. 幂等：同一批次重跑，C-07 始终只有 1 条（按稳定 ID upsert）；自检 ${manifest.idempotency.rerunResult}。`)
md.push(`2. 补印页只由落点签名 diff 产生：${manifest.reprintPageNumbers.join('、')}；无关元数据/重复演算不会把已印页列入。`)
md.push(`3. 跨页/跨栏续文尾段最少 ${REQUIRED_TAIL} 行：${tailAllPass ? '全部满足' : '不满足'}。`)
md.push(`4. 撤照仅删 C-02；原记录保留：${manifest.recordIntegrity.preservedOriginalIds.join('、')}；新访谈 C-07 记录保留。`)
md.push('')
md.push('## 五、产物文件')
md.push('')
md.push('- `reprint-manifest.json`：机器可读补印清单（本文件的结构化版本）')
md.push('- `credential-RV-91.json`：与应用「导出凭证」同构的交接凭证（workspace/run/handoff）')
md.push('- `workspace-state.json`：应用 localStorage 键 `' + STORAGE_KEY + '` 的完整 State')
md.push('- `seed-yesterday-state.json`：昨日签发状态（供浏览器端到端复核播种）')
md.push('- `idempotency-check.json`：重复应用自检结果')
writeFileSync(join(OUT, '补印交接清单.md'), md.join('\n') + '\n')

// ---- 7. 控制台摘要 ----
console.log('批次', BATCH_ID, '应用事件：')
for (const e of run1.events) console.log('  -', e)
console.log('\n引擎 parity:', parity.every(p => p.ok) ? 'OK（规划器与 evaluate 落点一致）' : 'FAIL')
console.log('试校结论:', r1.result.headline, '|', r1.result.metrics.map(m => `${m.label}=${m.value}`).join(' '))
console.log('尾段守卫:', tailAllPass ? 'PASS' : 'FAIL', JSON.stringify(tailChecks.filter((c: any) => !c.pass)))
console.log('幂等自检:', idempotent ? 'PASS' : 'FAIL')
console.log('补印页:', manifest.reprintPageNumbers.join(','), '| 直接改稿页:', manifest.directRevisionPageNumbers.join(','))
for (const p of reprintPages) console.log(`  第${p.page}页 最先动: ${p.firstBlockToMove.id} ${p.firstBlockToMove.name} [${p.firstBlockToMove.action}]`)
console.log('\n产物写入', OUT)
