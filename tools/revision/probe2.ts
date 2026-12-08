import { planLayout, describeFragments } from './layout.ts'
import { seedRecords } from '../../src/domain/records.ts'
import type { Item, Parameters } from '../../src/core/types.ts'

const P: Parameters = { width: 170, height: 221, columns: 2, gutter: 6, char: 4, line: 5, fragment: 3, pages: 2 }
const P2: Parameters = { ...P, fragment: 2 }

const clone = <T,>(x: T): T => structuredClone(x)
const byId = (items: Item[], id: string) => items.find(i => i.id === id)!

function morningState(nLetters: number): Item[] {
  const items = clone(seedRecords)
  const c04 = byId(items, 'C-04')
  c04.values.order = 7 // 今早移到末位
  const fresh: Item = {
    id: 'C-07', name: '晨市手艺人访谈', group: '社区访谈',
    values: { order: 4, kind: '正文', letters: nLetters, span: 1, height: 0 },
    note: '今早顺序簿原位补入的新访谈（改稿批次 RV-91 稳定块）。',
  }
  return [...items, fresh].sort((a, b) => Number(a.values.order) - Number(b.values.order))
}

function finalState(nLetters: number, l4: number, c5: number): Item[] {
  const items = morningState(nLetters).filter(i => i.id !== 'C-02') // 撤照：仅移除 C-02
  const c04 = byId(items, 'C-04')
  c04.values.letters = l4 // 第四条访谈（原 C-04）缩短
  const c05 = byId(items, 'C-05')
  c05.values.letters = c5 // 第五条便民照片图注更正
  return items.sort((a, b) => Number(a.values.order) - Number(b.values.order))
}

function dump(title: string, items: Item[], p: Parameters) {
  const plan = planLayout(items, p)
  console.log(`\n### ${title} [fragment=${p.fragment}] => ${plan.headline} unplaced=${plan.unplaced} orphans=${plan.orphans} cw=${plan.colWidth} 单栏每行${plan.charPerLineSingle}字`)
  for (const b of plan.blocks) {
    const flag = b.lone ? ' [LONE]' : b.missing ? ` [MISSING ${b.missing}]` : ''
    console.log(`  ord${b.order} ${b.id} ${b.name} ${b.kind} letters=${b.letters} span=${b.span} h=${b.image} lines=${b.totalLines}${flag}\n      ${describeFragments(b)}`)
  }
  for (const pg of plan.pages) console.log(`  page${pg.page} colTops=${pg.columns.map(x => x.toFixed(1)).join('/')} max=${pg.maxTop.toFixed(1)}`)
  return plan
}

dump('R0 昨日签发基线（seed 原序）', clone(seedRecords), P2)
dump('S1 今早顺序（N=160，C-04 移末位，C-02 仍在）', morningState(160), P2)

console.log('\n========== 候选缩短方案扫描（最终态, fragment=3 复核口径） ==========')
for (const nL of [120, 160, 220]) {
  for (const l4 of [300, 360, 400, 420, 440, 460, 480]) {
    for (const c5 of [18, 20, 22, 24]) {
      const plan = planLayout(finalState(nL, l4, c5), P)
      const bad = plan.blocks.filter(b => b.lone || b.missing || b.invalid)
      const tailInfo = plan.blocks.map(b => `${b.id}:${b.fragments.length ? b.fragments[b.fragments.length - 1].lines : '-'}`).join(' ')
      console.log(`N=${nL} L4=${l4} C5=${c5} => ${plan.headline} un=${plan.unplaced} orph=${plan.orphans} bad=[${bad.map(b => b.id + (b.lone ? ':lone' : ':miss')).join(',')}] tails{${tailInfo}}`)
    }
  }
}
