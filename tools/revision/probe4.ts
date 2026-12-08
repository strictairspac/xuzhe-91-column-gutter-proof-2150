import { planLayout } from './layout.ts'
import { seedRecords } from '../../src/domain/records.ts'
import type { Item, Parameters } from '../../src/core/types.ts'

const PRINT: Parameters = { width: 170, height: 221, columns: 2, gutter: 6, char: 4, line: 5, fragment: 3, pages: 2 }

function build(N: number, L4: number, C5: number): Item[] {
  const items = structuredClone(seedRecords)
  const c04 = items.find(i => i.id === 'C-04')!; c04.values.order = 7; c04.values.letters = L4
  const c05 = items.find(i => i.id === 'C-05')!; c05.values.letters = C5
  const fresh: Item = { id: 'C-07', name: '早市手艺人访谈', group: '社区访谈', values: { order: 4, kind: '正文', letters: N, span: 1, height: 0 }, note: '' }
  return [...items.filter(i => i.id !== 'C-02'), fresh].sort((a, b) => Number(a.values.order) - Number(b.values.order))
}

for (const [N, C5] of [[160, 20], [160, 24], [120, 20], [200, 20]] as const) {
  console.log(`\n########## N=${N} C5=${C5} ##########`)
  for (let L4 = 380; L4 <= 600; L4 += 10) {
    const plan = planLayout(build(N, L4, C5), PRINT)
    const c04 = plan.blocks.find(b => b.id === 'C-04')!
    const c06 = plan.blocks.find(b => b.id === 'C-06')!
    const p2 = plan.pages[1]
    const c04desc = c04.fragments.map(f => `p${f.page + 1}c${f.column + 1}L${f.lines}@${f.top.toFixed(0)}`).join('+') || 'NONE'
    const c06desc = c06.fragments.map(f => `p${f.page + 1}c${f.column + 1}L${f.lines}@${f.top.toFixed(0)}`).join('+')
    const p2tops = p2.columns.map(x => x.toFixed(0)).join('/')
    const tail = c04.fragments.length ? c04.fragments[c04.fragments.length - 1].lines : 0
    const crossPage = c04.fragments.length > 1 && c04.fragments[c04.fragments.length - 1].page === 1
    const flag = c04.lone ? 'LONE' : c04.missing ? `MISS${c04.missing}` : 'ok'
    console.log(`L4=${L4} lines=${c04.totalLines} C04[${c04desc}] tail=${tail} crossPage=${crossPage} ${flag} | C06[${c06desc}] | p2tops=${p2tops} orph=${plan.orphans}`)
  }
}
