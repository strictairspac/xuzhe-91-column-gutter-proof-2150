import { planLayout, describeFragments } from './layout.ts'
import { diffPages } from './diff.ts'
import { seedRecords } from '../../src/domain/records.ts'
import type { Item, Parameters } from '../../src/core/types.ts'

const PRINT: Parameters = { width: 170, height: 221, columns: 2, gutter: 6, char: 4, line: 5, fragment: 2, pages: 2 }
const REVIEW: Parameters = { ...PRINT, fragment: 3 }

const N_LETTERS = 180   // 今早补入的新访谈（自定规格，稳定块 C-07）
const L4 = 420          // C-04 缩短后字数 593 -> 420
const C5 = 20            // C-05 更正后图注字数 24 -> 20（单栏一行）

function buildFinal(): Item[] {
  const items = structuredClone(seedRecords)
  const c04 = items.find(i => i.id === 'C-04')!
  c04.values.order = 7
  const c05 = items.find(i => i.id === 'C-05')!
  c05.values.letters = C5
  c04.values.letters = L4
  const fresh: Item = { id: 'C-07', name: '早市手艺人访谈', group: '社区访谈', values: { order: 4, kind: '正文', letters: N_LETTERS, span: 1, height: 0 }, note: '今早顺序簿原位补入。' }
  return [...items.filter(i => i.id !== 'C-02'), fresh].sort((a, b) => Number(a.values.order) - Number(b.values.order))
}

const baseline = structuredClone(seedRecords)
const finalItems = buildFinal()

console.log('===== 基线 R0 落点（签发口径 fragment=2） =====')
const b0 = planLayout(baseline, PRINT)
for (const b of b0.blocks) console.log(`  ${b.id} ord${b.order} ${b.name}: ${describeFragments(b)}`)

console.log('\n===== 改稿后 R1 落点（复核口径 fragment=3，几何同印档） =====')
const b1 = planLayout(finalItems, REVIEW)
console.log('headline:', b1.headline, 'orphans:', b1.orphans, 'unplaced:', b1.unplaced)
for (const b of b1.blocks) console.log(`  ${b.id} ord${b.order} ${b.name} L=${b.letters} lines=${b.totalLines}${b.lone ? ' [LONE]' : ''}: ${describeFragments(b)}`)
for (const pg of b1.pages) console.log(`  page${pg.page} tops=${pg.columns.map(x => x.toFixed(1)).join('/')}`)

console.log('\n===== 补印页 diff（按印档几何比对） =====')
const revMap = {
  'C-02': { action: 'withdrawn' as const, clue: '改稿单第2条「第二张两栏合照撤照」：名称含合照、kind=插图、span=2、order=2，唯一匹配 C-02', reason: '撤照：移除两栏合照及其图注块' },
  'C-04': { action: 'shortened' as const, clue: '改稿单第4条「第四条访谈」按昨日签发顺序定位 C-04（旧序4，名「旧门牌采集短记」，社区访谈，593字，备注允许栏底续排）；今早被移至末位 order=7，当前序4是新访谈 C-07', reason: `访谈缩短 593 -> ${L4} 字，跨页尾段保留≥3行` },
  'C-05': { action: 'caption-corrected' as const, clue: '改稿单第5条「第五条便民照片图注更正」：名称「便民修补台相片」、分组照片与图注、order=5，与当前顺序一致，唯一匹配 C-05', reason: `图注更正 ${24} -> ${C5} 字` },
  'C-07': { action: 'inserted' as const, clue: '今早顺序簿在原第4位补入的新访谈（稳定 ID C-07），非改稿单第4条所指原块', reason: '今晨补入的新访谈，保留其原记录' },
}
const pages = diffPages(baseline, finalItems, PRINT, { revisionMap: revMap })
for (const p of pages) {
  console.log(`\n-- 第 ${p.page} 页 needsReprint=${p.needsReprint}`)
  console.log(`   sigBefore: ${p.signatureBefore}`)
  console.log(`   sigAfter : ${p.signatureAfter}`)
  for (const t of p.changedBlocks) console.log(`   touch [${t.action}] ${t.id} ord${t.order} ${t.name} | ${t.baseline ? `旧:p${t.baseline.page}c${t.baseline.column}L${t.baseline.lines}@${t.baseline.top}` : '无'} -> ${t.revised ? `新:p${t.revised.page}c${t.revised.column}L${t.revised.lines}@${t.revised.top}` : '无'}`)
  console.log(`   >>> 每页最先要动的块: ${p.firstBlock ? `${p.firstBlock.id} ${p.firstBlock.name} (${p.firstBlock.action}) @${p.firstBlock.position}` : '无'}`)
}

// 约束校验：跨页续文尾段 >=3 行
console.log('\n===== 约束校验 =====')
for (const b of b1.blocks) {
  const crossPage = b.fragments.filter((f, i) => i > 0 && f.page !== b.fragments[0].page)
  for (const f of crossPage) console.log(`  跨页片段 ${b.id} ${b.name}: 第${f.page + 1}页尾/续片段 ${f.lines} 行 ${f.lines >= 3 ? 'OK(>=3)' : 'FAIL(<3)'}`)
  const last = b.fragments[b.fragments.length - 1]
  if (b.fragments.length > 1) console.log(`  末片段 ${b.id}: ${last.lines} 行 ${last.lines >= 3 ? 'OK' : 'FAIL'}`)
}
