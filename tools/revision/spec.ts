// 《银树街通讯》活动副刊 · 午后改稿批次 RV-91 的唯一事实来源。
// 所有认定线索、规格取值、时间戳与导出结构都在这里定义，apply-batch 与 e2e-app 共用。
import { seedRecords } from '../../src/domain/records.ts'
import { scenarios } from '../../src/domain/controls.ts'
import { evaluate } from '../../src/domain/analysis.ts'
import type { Handoff, Item, Parameters, Role, Snapshot, State } from '../../src/core/types.ts'

export const STORAGE_KEY = 'xuzhe-91-column-gutter-proof:workspace:v1'
export const BATCH_ID = 'RV-91-20261208-PM'
export const BATCH_NOTE_TAG = `[改稿批次 ${BATCH_ID}]`

// 时间线（容器日期 2026-12-08；场景内“昨天”= 2026-12-07）
export const T = {
  signedYesterday: '2026-12-07T10:32:00.000Z',   // 昨日交接凭证签发（北京 18:32）
  handoffYesterday: '2026-12-07T10:40:00.000Z',
  morningBook: '2026-12-08T00:40:00.000Z',       // 今早 08:40 顺序簿移版+补入
  slipAfternoon: '2026-12-08T05:20:00.000Z',      // 午后编辑改稿单（北京 13:20）
  reproof: '2026-12-08T06:05:00.000Z',            // 重新试校（北京 14:05）
  handoffRevised: '2026-12-08T06:20:00.000Z',     // 本批付印交接签发（北京 14:20）
}

// 昨日签发印档 = 应用默认方案「双栏初排档」（双栏、两页）。
export const PRINT_PARAMS: Parameters = { ...scenarios[0].values }
// 本批复核口径：几何沿用印档，跨栏/跨页首末片段最少行数按改稿要求收紧到 3 行。
export const REVIEW_PARAMS: Parameters = { ...PRINT_PARAMS, fragment: 3 }
export const SCENARIO_NAME = scenarios[0].name

// 今晨原位补入的新访谈（顺序簿当前第 4 位）。任务未给正文，按顺序簿录入口径给出
// 可核算的字数规格；以稳定 ID C-07 幂等维护，重跑批次不得重复补入。
export const NEW_INTERVIEW: Item = {
  id: 'C-07',
  name: '早市手艺人访谈',
  group: '社区访谈',
  values: { order: 4, kind: '正文', letters: 160, span: 1, height: 0 },
  note: `2026-12-08 08:40 图文顺序簿把原第4条访谈移到末位后，在原位置补入的新访谈（8 行）。${BATCH_NOTE_TAG} 稳定块 C-07，批次重跑按 ID 幂等更新。`,
}

// 午后改稿单的三条处置（位置均按“昨日签发顺序”解释；线索供编辑核对）。
export const REVISIONS = {
  withdrawPhoto: {
    slipPosition: 2,
    slipText: '第二张两栏合照撤照',
    targetId: 'C-02',
    matchClues: [
      '改稿单序号 2（昨日签发顺序第 2 块）',
      '描述“两栏合照”：全簿唯一 kind=插图 且 span=2 的块',
      '名称「庭院夜读合照」、分组「照片与图注」、净图高 31mm、图注 33 字',
      '当前 order 仍为 2，未受今早移版影响',
    ],
    currentOrder: 2,
    action: 'withdrawn' as const,
    instruction: '撤照：从版样移除 C-02 合照及其图注块（记录本身按删除流程仅删该 ID），不得按当前位置误删其他块。',
  },
  shortenInterview: {
    slipPosition: 4,
    slipText: '第四条访谈缩短',
    targetId: 'C-04',
    matchClues: [
      '改稿单序号 4 按昨日签发顺序对应 C-04「旧门牌采集短记」',
      '分组「社区访谈」、原字数 593、备注“连续访谈正文，遇到栏底允许续排”——与“访谈/跨页续文”描述吻合',
      '今早顺序簿已把该块移到末位：当前 order=7（排序最后）',
      '当前 order=4 的块是今晨新补入的 C-07「早市手艺人访谈」，名称/字数/备注均与改稿单所指原块不同，不得改动',
    ],
    currentOrder: 7,
    decoyId: 'C-07',
    action: 'shortened' as const,
    lettersBefore: 593,
    lettersAfter: 480, // 593 -> 480（30 行 -> 24 行），实质性缩短且重排后无孤行、尾段≥3 行
    instruction: '把 C-04 字数改为 480；保留原记录与备注，追加改稿痕迹；复核其续排尾段不少于 3 行。',
  },
  correctCaption: {
    slipPosition: 5,
    slipText: '第五条便民照片的图注更正',
    targetId: 'C-05',
    matchClues: [
      '改稿单序号 5 对应 C-05「便民修补台相片」',
      '分组「照片与图注」、kind=插图、单栏、净图高 38mm，与“便民照片”完全对应',
      '今早移版/补入发生在第 4 位，C-05 的 order 仍为 5，位置未漂移',
      '原图注 24 字（单栏排 2 行），备注“给图注保留一行姓名”',
    ],
    currentOrder: 5,
    action: 'caption-corrected' as const,
    lettersBefore: 24,
    lettersAfter: 20, // 更正后图注 20 字，恰好单栏一行（每栏每行 20 字），保留地点与署名行
    correctedCaptionText: '便民修补台开放日，老街居民修伞磨剪，志愿者周师傅摄',
    instruction: '把 C-05 图注字数更正为 20（单栏一行），备注记录更正后的图注文本；图高与照片记录不动。',
  },
} as const

export function baselineItems(): Item[] {
  return structuredClone(seedRecords)
}

function runSnapshot(id: string, at: string, scenario: string, parameters: Parameters, items: Item[]): Snapshot {
  return {
    id, at, scenario, parameters: { ...parameters },
    inputs: items.map(item => `${item.name} · ${item.id}`),
    result: evaluate(items, parameters),
  }
}

// 昨日已签发的交接状态（批次输入）：6 条原始记录 + R0 演算 + H0 凭证。
export function buildYesterdayState(role: Role = 'operator'): State {
  const items = baselineItems()
  const r0 = runSnapshot('RV91-R0-SIGNED-20261207', T.signedYesterday, SCENARIO_NAME, PRINT_PARAMS, items)
  const h0: Handoff = {
    runId: r0.id,
    at: T.handoffYesterday,
    note: '《银树街通讯》活动副刊交接凭证（昨日签发）：双栏两页初排档，版心 170×221mm、两栏、栏距 6mm、字宽 4mm、行高 5mm；6 个图文块全部排入，未排 0、孤行 0。印厂据此按页付印。',
  }
  return { items, runs: [r0], handoffs: [h0], role }
}

// 幂等应用同一批改稿：无论传入的是昨日状态还是已应用过的状态，结果都收敛到同一最终状态。
// 关键幂等点：新访谈以稳定 ID C-07 upsert（绝不重复插入）；C-02 按 ID+身份核验后移除；
// C-04/C-05 按 ID 落改并写入批次痕迹。
export function applyBatch(input: State): { state: State; events: string[] } {
  const events: string[] = []
  const items = structuredClone(input.items)
  const byId = new Map(items.map(i => [i.id, i]))

  // 1) 身份核验：改稿单三条目标必须与线索唯一吻合，否则中止（防止按位置误改）。
  //    C-02 在已应用过批次的状态中应已被移除——缺席是幂等收敛态，不是错误。
  const c02 = byId.get(REVISIONS.withdrawPhoto.targetId)
  if (c02) {
    if (c02.values.kind !== '插图' || Number(c02.values.span) !== 2 || !c02.name.includes('合照')) {
      throw new Error('撤照目标身份核验失败：C-02 不是唯一的两栏合照，已中止批次。')
    }
    const otherTwoColPhotos = items.filter(i => i.id !== 'C-02' && i.values.kind === '插图' && Number(i.values.span) >= 2)
    if (otherTwoColPhotos.length) {
      throw new Error('撤照目标身份核验失败：簿中存在其他跨栏插图，需编辑进一步核对，已中止批次。')
    }
  }
  const c04 = byId.get(REVISIONS.shortenInterview.targetId)
  if (!c04 || c04.group !== '社区访谈' || !c04.name.includes('旧门牌')) {
    throw new Error('缩短访谈目标身份核验失败：C-04 线索不符，已中止批次。')
  }
  const c05 = byId.get(REVISIONS.correctCaption.targetId)
  if (!c05 || !c05.name.includes('便民修补台') || c05.values.kind !== '插图') {
    throw new Error('图注更正目标身份核验失败：C-05 线索不符，已中止批次。')
  }

  // 2) 今早顺序簿：C-04 移到末位（order=7）。
  const movedOrder = Number(c04.values.order)
  c04.values.order = 7
  if (movedOrder !== 7) events.push(`C-04「${c04.name}」顺序 ${movedOrder} -> 7（今早移到末位）`)
  else events.push('C-04 已在末位 order=7（重复运行保持）')

  // 3) 原位补入新访谈 C-07：稳定 ID upsert，保证重跑不重复补入。
  const existing07 = byId.get(NEW_INTERVIEW.id)
  if (existing07) {
    Object.assign(existing07, structuredClone(NEW_INTERVIEW))
    events.push('新访谈 C-07 已存在：按稳定 ID 幂等更新，未重复补入')
  } else {
    items.push(structuredClone(NEW_INTERVIEW))
    byId.set(NEW_INTERVIEW.id, items[items.length - 1])
    events.push(`补入新访谈 C-07「${NEW_INTERVIEW.name}」于原第 4 位（order=4）`)
  }

  // 4) 午后改稿①：撤照 C-02 —— 仅按 ID 删除该照片块，其他原记录一律保留。
  const idx02 = items.findIndex(i => i.id === 'C-02')
  if (idx02 >= 0) {
    items.splice(idx02, 1)
    events.push('撤照：移除 C-02「庭院夜读合照」记录（其余 C-01/C-03/C-04/C-05/C-06 原记录保留）')
  } else {
    events.push('C-02 已撤照移除（重复运行保持，未误删其他记录）')
  }

  // 5) 午后改稿②：缩短 C-04（落到经线索认定的原访谈，而非当前第 4 位的 C-07）。
  c04.values.letters = REVISIONS.shortenInterview.lettersAfter
  if (!c04.note.includes(BATCH_NOTE_TAG)) {
    c04.note = `${c04.note} ${BATCH_NOTE_TAG} 午后改稿单第4条（按昨日顺序认定原块）：字数 ${REVISIONS.shortenInterview.lettersBefore} -> ${REVISIONS.shortenInterview.lettersAfter}，缩短后复核跨页/跨栏尾段≥3行。`
  }
  events.push(`C-04「${c04.name}」缩短：letters=${REVISIONS.shortenInterview.lettersBefore} -> ${REVISIONS.shortenInterview.lettersAfter}`)

  // 6) 午后改稿③：更正 C-05 图注。
  c05.values.letters = REVISIONS.correctCaption.lettersAfter
  if (!c05.note.includes(BATCH_NOTE_TAG)) {
    c05.note = `${c05.note} ${BATCH_NOTE_TAG} 午后改稿单第5条：图注更正为「${REVISIONS.correctCaption.correctedCaptionText}」（${REVISIONS.correctCaption.lettersAfter} 字，单栏一行）；原记录字数 ${REVISIONS.correctCaption.lettersBefore}。`
  }
  events.push(`C-05「${c05.name}」图注更正：letters=${REVISIONS.correctCaption.lettersBefore} -> ${REVISIONS.correctCaption.lettersAfter}`)

  items.sort((a, b) => Number(a.values.order) - Number(b.values.order))

  // 7) 重新试校：R1 用应用引擎生成真实快照（复核口径 fragment=3）。
  const r1 = runSnapshot('RV91-R1-REVISED-20261208', T.reproof, SCENARIO_NAME, REVIEW_PARAMS, items)
  const h1: Handoff = {
    runId: r1.id,
    at: T.handoffRevised,
    note: `补印批次 ${BATCH_ID} 签发：三条午后改稿已按编辑可核对线索落到正确图文（撤 C-02 两栏合照；原第4条访谈 C-04 已移末位并缩短至480字；C-05 便民照片图注更正为20字）；今晨新访谈 C-07 仅幂等保留。重新试校结论：${r1.result.headline}（孤行 ${r1.result.metrics[1].value}，续排待处理 ${r1.result.metrics[0].value}）。补印页与每页最先动块见 reprint-manifest.json。`,
  }

  // 保留昨日 R0/H0（若输入中已有确定性记录则原样保留），追加/替换本批 R1/H1。
  const runs = [...input.runs.filter(r => r.id !== r1.id), r1]
  const handoffs = [...input.handoffs.filter(h => h.runId !== h1.runId), h1]
  const state: State = { items, runs, handoffs, role: 'reviewer' }
  return { state, events }
}

// 仅供 E2E 播种的“昨日状态”（浏览器首次加载前写入 localStorage）。
export function yesterdaySeedJson(): string {
  return JSON.stringify(buildYesterdayState('operator'))
}
