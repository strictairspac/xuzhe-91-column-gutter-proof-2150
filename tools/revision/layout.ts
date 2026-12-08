// 与 src/domain/analysis.ts 的排版循环保持同一口径的规划器：
// 暴露每个块的逐段落点（页/栏/顶高/行数/高度），用于补印页 diff。
// 改稿批次与 Playwright 端到端核对共用本文件；evaluate() 的结果仍由应用引擎生成。
import type { Item, Parameters } from '../../src/core/types.ts'

export type Fragment = {
  page: number // 0-based
  column: number // 0-based
  span: number
  top: number
  height: number
  lines: number
}

export type BlockPlan = {
  id: string
  name: string
  order: number
  kind: string
  letters: number
  span: number
  image: number
  totalLines: number
  amount: number
  fragments: Fragment[]
  missing: number
  invalid: boolean
  lone: boolean
}

export type LayoutPlan = {
  colWidth: number
  charPerLineSingle: number
  charPerLineSpan: number
  pageCount: number
  columns: number
  pages: { page: number; columns: number[]; maxTop: number }[]
  blocks: BlockPlan[]
  unplaced: number
  orphans: number
  headline: string
}

const num = (v: unknown) => Number(v)

export function planLayout(items: Item[], parameters: Parameters, fragmentOverride?: number): LayoutPlan {
  const [width, height, columns, gutter, char, line, fragmentParam, pages] = ['width', 'height', 'columns', 'gutter', 'char', 'line', 'fragment', 'pages'].map(k => num(parameters[k]))
  const fragment = fragmentOverride ?? fragmentParam
  const colWidth = (width - (columns - 1) * gutter) / columns
  const valid = [width, height, columns, gutter, char, line, fragment, pages, colWidth].every(v => Number.isFinite(v) && v > 0)
    && Number.isInteger(columns) && columns <= 5 && Number.isInteger(pages) && pages <= 20 && colWidth >= char && height >= line
  const surface = valid ? Array.from({ length: pages }, () => Array<number>(columns).fill(0)) : []
  let page = 0
  let column = 0
  let unplaced = 0
  let orphans = 0
  const blocks: BlockPlan[] = []

  const move = (step: number) => {
    column += step
    if (column >= columns) { column = 0; page++ }
  }

  for (const item of valid ? [...items].sort((a, b) => num(a.values.order) - num(b.values.order)) : []) {
    const [letters, span, image] = ['letters', 'span', 'height'].map(k => num(item.values[k]))
    const isImage = item.values.kind === '插图'
    const tooWide = !Number.isInteger(span) || span < 1 || span > columns
    const invalid = tooWide || !Number.isInteger(letters) || letters < 0 || !Number.isFinite(image) || image < 0 || (isImage && image === 0) || (!isImage && !letters)
    if (invalid) {
      blocks.push({ id: item.id, name: item.name, order: num(item.values.order), kind: String(item.values.kind), letters, span, image, totalLines: 0, amount: 0, fragments: [], missing: 0, invalid: true, lone: false })
      unplaced++
      continue
    }
    const measure = span * colWidth + (span - 1) * gutter
    const lines = Math.ceil(letters / Math.floor(measure / char))
    const fragments: Fragment[] = []
    let remaining = lines
    if (isImage || span > 1) {
      const amount = (isImage ? image + 2 : 0) + line * lines
      while (page < pages && amount <= height + 1e-9) {
        if (column + span > columns) { move(columns - column); continue }
        const row = surface[page]
        const top = Math.max(...row.slice(column, column + span))
        if (top + amount > height + 1e-9) { move(1); continue }
        fragments.push({ page, column, span, top, height: amount, lines })
        row.fill(top + amount, column, column + span)
        remaining = 0
        break
      }
    } else {
      while (page < pages && remaining > 0) {
        const top = surface[page][column]
        const take = Math.min(remaining, Math.floor((height - top + 1e-9) / line))
        if (take > 0) {
          const amount = take * line
          fragments.push({ page, column, span, top, height: amount, lines: take })
          surface[page][column] += amount
          remaining -= take
        }
        if (remaining > 0) move(1)
      }
    }
    const missing = remaining > 0 || (isImage && !fragments.length)
    const lone = !missing && fragments.length > 1 && (fragments[0].lines < fragment || fragments[fragments.length - 1].lines < fragment)
    if (missing) unplaced++
    if (lone) orphans++
    const totalAmount = fragments.reduce((s, f) => s + f.height, 0)
    blocks.push({ id: item.id, name: item.name, order: num(item.values.order), kind: String(item.values.kind), letters, span, image, totalLines: lines, amount: totalAmount, fragments, missing: remaining, invalid: false, lone })
  }
  const pageInfos = surface.map((cols, p) => ({ page: p + 1, columns: [...cols], maxTop: Math.max(...cols) }))
  const headline = !items.length ? '待录入图文顺序' : !valid ? '请核对版心几何' : unplaced ? '版心容量需调整' : orphans ? '段落断点需调整' : '图文均能排入版心'
  return { colWidth, charPerLineSingle: Math.floor(colWidth / char), charPerLineSpan: Math.floor((columns * colWidth + (columns - 1) * gutter) / char), pageCount: pages, columns, pages: pageInfos, blocks, unplaced, orphans, headline }
}

export function describeFragments(b: BlockPlan): string {
  if (b.invalid) return '规格待核对'
  if (!b.fragments.length) return '无可容纳位置' + (b.missing ? ` · 未排 ${b.missing} 行` : '')
  return b.fragments.map(f => `第 ${f.page + 1} 页·第 ${f.column + 1} 栏${f.span > 1 ? `起跨 ${f.span} 栏` : ''} ${f.lines} 行@${f.top.toFixed(1)}`).join('、')
}
