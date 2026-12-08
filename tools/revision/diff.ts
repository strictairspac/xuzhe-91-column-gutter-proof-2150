// 补印页 diff：以昨日签发凭证对应的版心落点为基线，与改稿后重新试校的落点逐页比对。
// 只有落点确实变化（增/删/移位/行数变化）的页才列入补印；纯元数据或无关参数变化不产生差异。
import type { Item } from '../../src/core/types.ts'
import { planLayout, type BlockPlan, type LayoutPlan, type Fragment } from './layout.ts'

export type BlockTouch = {
  id: string
  name: string
  order: number
  kind: string
  action: 'withdrawn' | 'inserted' | 'shortened' | 'caption-corrected' | 'reordered' | 'reflowed' | 'unchanged'
  clue: string
  baseline?: { page: number; column: number; span: number; lines: number; top: number }
  revised?: { page: number; column: number; span: number; lines: number; top: number }
  reason: string
}

export type PageReprint = {
  page: number
  needsReprint: boolean
  changedBlocks: BlockTouch[]
  firstBlock?: BlockTouch & { position: string }
  signatureBefore: string
  signatureAfter: string
}

const fragKey = (f?: Fragment) => f ? `p${f.page + 1}c${f.column + 1}s${f.span}t${f.top.toFixed(2)}l${f.lines}` : '-'

// 一个块在某一页上的片段（用于判定该页是否被该块触及）
function fragmentsOnPage(b: BlockPlan, page1: number): Fragment[] {
  return b.fragments.filter(f => f.page + 1 === page1)
}

function pageSignature(plan: LayoutPlan, page1: number): string {
  const parts: string[] = []
  for (const b of plan.blocks) {
    const fs = fragmentsOnPage(b, page1)
    if (fs.length) parts.push(`${b.id}:${fs.map(fragKey).join('|')}`)
  }
  return parts.sort().join(';')
}

export function diffPages(baselineItems: Item[], revisedItems: Item[], params: ParametersLike, opts: {
  revisionMap?: Record<string, { action: BlockTouch['action']; clue: string; reason: string }>
} = {}): PageReprint[] {
  const before = planLayout(baselineItems, params as any)
  const after = planLayout(revisedItems, params as any)
  const pageCount = Math.max(before.pageCount, after.pageCount)
  const beforeById = new Map(before.blocks.map(b => [b.id, b]))
  const afterById = new Map(after.blocks.map(b => [b.id, b]))
  const out: PageReprint[] = []

  for (let p = 1; p <= pageCount; p++) {
    const sigBefore = pageSignature(before, p)
    const sigAfter = pageSignature(after, p)
    const changed = sigBefore !== sigAfter
    const touches: BlockTouch[] = []
    const allIds = new Set([...beforeById.keys(), ...afterById.keys()])
    for (const id of allIds) {
      const b = beforeById.get(id)
      const a = afterById.get(id)
      const fb = b ? fragmentsOnPage(b, p) : []
      const fa = a ? fragmentsOnPage(a, p) : []
      const onPageBefore = fb.length > 0
      const onPageAfter = fa.length > 0
      if (!onPageBefore && !onPageAfter) continue
      const rev = opts.revisionMap?.[id]
      let action: BlockTouch['action'] = rev?.action ?? 'reflowed'
      // 判定具体变化
      if (b && !a) action = 'withdrawn'
      else if (!b && a) action = 'inserted'
      else if (b && a) {
        const samePlace = JSON.stringify(fb.map(f => [f.column, f.span, f.top.toFixed(2), f.lines])) === JSON.stringify(fa.map(f => [f.column, f.span, f.top.toFixed(2), f.lines]))
        if (rev) action = rev.action
        else if (!samePlace) action = 'reflowed'
        else action = 'unchanged'
      }
      if (action === 'unchanged') continue
      const primaryBefore = fb[0]
      const primaryAfter = fa[0]
      touches.push({
        id, name: (a ?? b)!.name, order: Number((a ?? b)!.order), kind: (a ?? b)!.kind,
        action,
        clue: rev?.clue ?? `记录 ID ${id}`,
        reason: rev?.reason ?? '版心重排后落点变化',
        baseline: primaryBefore ? { page: primaryBefore.page + 1, column: primaryBefore.column + 1, span: primaryBefore.span, lines: primaryBefore.lines, top: primaryBefore.top } : undefined,
        revised: primaryAfter ? { page: primaryAfter.page + 1, column: primaryAfter.column + 1, span: primaryAfter.span, lines: primaryAfter.lines, top: primaryAfter.top } : undefined,
      })
    }
    // 每页“最先要动的块”：按出版顺序（order 升序）取该页受影响块中最早的一块；
    // order 相同/缺失时退化为该页新落点的栏序+顶高。
    touches.sort((x, y) => x.order - y.order || (x.revised?.column ?? 99) - (y.revised?.column ?? 99) || (x.revised?.top ?? 99) - (y.revised?.top ?? 99))
    const first = touches[0] ? { ...touches[0], position: touches[0].revised ? `第 ${touches[0].revised.page} 页·第 ${touches[0].revised.column} 栏` : `原第 ${touches[0].baseline?.page} 页` } : undefined
    out.push({ page: p, needsReprint: changed, changedBlocks: touches, firstBlock: first, signatureBefore: sigBefore, signatureAfter: sigAfter })
  }
  return out
}

type ParametersLike = Record<string, number | string>
