import { evaluate } from '/workspace/src/domain/analysis.ts'
import { seedRecords } from '/workspace/src/domain/records.ts'
import { scenarios } from '/workspace/src/domain/controls.ts'
import type { Item, Parameters } from '/workspace/src/core/types.ts'

function showState(label: string, items: Item[], params: Parameters) {
  const r = evaluate(items, params)
  console.log('\n================', label, '================')
  console.log('headline:', r.headline)
  for (const f of r.findings) console.log(`  ${f.id} ${f.title} [${f.tone}/${f.value}] :: ${f.detail}`)
  for (const m of r.metrics) console.log('  metric', m.label, '=', m.value, '|', m.detail)
}

for (const sc of scenarios) {
  showState('BASELINE seed @ ' + sc.name, structuredClone(seedRecords), { ...sc.values })
}
