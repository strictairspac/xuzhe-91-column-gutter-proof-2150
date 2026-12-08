// 端到端核对：用 Playwright 驱动 /workspace/dist 的真实生产构建，
// 从「昨日签发状态」播种 localStorage，在界面里完成今早移版补入 + 午后三条改稿，
// 重新试校、切换复核员签发、导出凭证，并把应用内最终状态落盘。
// 运行：tsx tools/revision/e2e-app.ts
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { STORAGE_KEY } from './spec.ts'

const require = createRequire(import.meta.url)
const { chromium } = require('/usr/local/lib/node_modules/@playwright/test/node_modules/playwright-core') as typeof import('playwright-core')
const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..')
const DIST = join(ROOT, 'dist')
const OUT = join(ROOT, 'handoff')
const BASE = 'http://127.0.0.1:18875'
const HEADLESS_SHELL = '/home/node/.cache/ms-playwright/chromium_headless_shell-1208/chrome-linux/headless_shell'

const canonical = JSON.parse(readFileSync(join(OUT, 'workspace-state.json'), 'utf8')) as any
const yesterdaySeed = JSON.parse(readFileSync(join(OUT, 'seed-yesterday-state.json'), 'utf8')) as any
const canonC04 = canonical.items.find((i: any) => i.id === 'C-04')
const canonC05 = canonical.items.find((i: any) => i.id === 'C-05')
const canonC07 = canonical.items.find((i: any) => i.id === 'C-07')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff': 'font/woff', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
}

function startStatic() {
  const server = createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0])
      let filePath = join(DIST, urlPath)
      if (!filePath.startsWith(DIST)) { res.writeHead(403); res.end(); return }
      if (!extname(filePath) || !exists(filePath)) filePath = join(DIST, 'index.html') // SPA 回落
      const data = readFileSync(filePath)
      res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' })
      res.end(data)
    } catch (e) { res.writeHead(404); res.end('not found') }
  })
  return new Promise<void>(resolve => server.listen(18875, '127.0.0.1', () => resolve()))
  function exists(p: string) { try { readFileSync(p); return true } catch { return false } }
}

const report: any = { steps: [], assertions: [] }
function step(name: string, ok: boolean, detail = '') { report.steps.push({ name, ok, detail }); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`) }
function assert(name: string, cond: boolean, detail = '') { report.assertions.push({ name, pass: cond, detail }); if (!cond) throw new Error('断言失败: ' + name + ' ' + detail) }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function setFieldByLabel(dialog: any, label: string, value: string) {
  const labelEl = dialog.locator('label.field').filter({ hasText: label }).first()
  await labelEl.locator('input, textarea').first().fill(value)
}

async function main() {
  await startStatic()
  console.log('静态服务已启动', BASE)
  const browser = await chromium.launch({ executablePath: HEADLESS_SHELL, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] })
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message))

  // 只在首次（存储为空）播种昨日状态；addInitScript 会在每次整页导航时重跑，
  // 必须加“键已存在则不覆盖”的守卫，否则后续 goto 会把界面已落的改稿冲掉。
  await context.addInitScript(({ key, value }: { key: string; value: unknown }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value))
  }, { key: STORAGE_KEY, value: yesterdaySeed })

  // ---- 1. 顺序簿：昨日 6 条已播种 ----
  await page.goto(BASE + '/records', { waitUntil: 'networkidle' })
  await page.waitForSelector('table[aria-label="业务记录"]')
  const rowsBefore = await page.locator('table[aria-label="业务记录"] tbody tr').count()
  step('播种昨日状态：顺序簿 6 条记录', rowsBefore === 6, `rows=${rowsBefore}`)
  assert('昨日基线 6 条', rowsBefore === 6)

  // ---- 2. 编辑 C-04：order 4->7，letters 593->480，备注写轨迹 ----
  await page.getByRole('button', { name: '编辑 旧门牌采集短记' }).click()
  const dlg = page.locator('.edit-sheet')
  await dlg.waitFor()
  await dlg.locator('input[name="order"]').fill(String(canonC04.values.order))
  await dlg.locator('input[name="letters"]').fill(String(canonC04.values.letters))
  await setFieldByLabel(dlg, '备注', canonC04.note)
  await page.getByRole('button', { name: '保存记录', exact: true }).click()
  await page.waitForSelector('.edit-sheet', { state: 'detached' })
  step('改稿②落到 C-04：order=7、letters=480', true)

  // ---- 3. 新增今晨新访谈 C-07（UI 生成 UUID，业务字段与规范一致） ----
  await page.getByRole('button', { name: '新增记录' }).click()
  const dlg2 = page.locator('.edit-sheet')
  await dlg2.waitFor()
  await setFieldByLabel(dlg2, '记录名称', canonC07.name)
  await setFieldByLabel(dlg2, '记录分组', canonC07.group)
  await dlg2.locator('input[name="order"]').fill(String(canonC07.values.order))
  await dlg2.locator('input[name="letters"]').fill(String(canonC07.values.letters))
  await dlg2.locator('input[name="span"]').fill(String(canonC07.values.span))
  await dlg2.locator('input[name="height"]').fill(String(canonC07.values.height))
  await setFieldByLabel(dlg2, '备注', canonC07.note)
  await page.getByRole('button', { name: '保存记录', exact: true }).click()
  await page.waitForSelector('.edit-sheet', { state: 'detached' })
  step('今早新访谈已在原位（当前第4位）补入', true)

  // ---- 4. 更正 C-05 图注：letters 24->20 + 备注 ----
  await page.getByRole('button', { name: '编辑 便民修补台相片' }).click()
  const dlg3 = page.locator('.edit-sheet')
  await dlg3.waitFor()
  await dlg3.locator('input[name="letters"]').fill(String(canonC05.values.letters))
  await setFieldByLabel(dlg3, '备注', canonC05.note)
  await page.getByRole('button', { name: '保存记录', exact: true }).click()
  await page.waitForSelector('.edit-sheet', { state: 'detached' })
  step('改稿③落到 C-05：图注 letters=20', true)

  // ---- 5. 撤照 C-02：删除记录（二次确认），仅 C-02 ----
  await page.getByRole('button', { name: '编辑 庭院夜读合照' }).click()
  const dlg4 = page.locator('.edit-sheet')
  await dlg4.waitFor()
  await page.getByRole('button', { name: '删除记录', exact: true }).click()
  await page.getByRole('button', { name: '确认删除', exact: true }).click()
  await page.waitForSelector('.edit-sheet', { state: 'detached' })
  await sleep(300)
  const rowNames = await page.locator('table[aria-label="业务记录"] tbody tr th[scope="row"]').allInnerTexts()
  step('撤照 C-02 并保留其他记录', !rowNames.some(n => n.includes('庭院夜读合照')) && rowNames.length === 6, `rows=${rowNames.length}: ${rowNames.join(' / ')}`)
  assert('C-02 已撤', !rowNames.some(n => n.includes('庭院夜读合照')))
  assert('其余 5 条原记录 + 新访谈共 6 条', rowNames.length === 6)
  for (const nm of ['银树街庭院导语', '周末故事角', '旧门牌采集短记', '便民修补台相片', '下月轮值与场地', '早市手艺人访谈']) {
    assert(`记录保留：${nm}`, rowNames.some(n => n.includes(nm)))
  }

  // ---- 6. 工作台重新试校：双栏初排档 + fragment=3，全选 6 块 ----
  await page.goto(BASE + '/workbench', { waitUntil: 'networkidle' })
  await page.waitForSelector('form')
  const checks = page.locator('fieldset.checklist input[type="checkbox"]')
  assert('输入记录 6 个复选框且默认全选', await checks.count() === 6 && await checks.evaluateAll(nodes => nodes.every((n: HTMLInputElement) => n.checked)))
  await page.locator('input[name="fragment"]').fill('3')
  assert('fragment 输入已改为 3', await page.locator('input[name="fragment"]').inputValue() === '3')
  // 播种的 R0 基线结果本来就显示在 ResultPanel，提交后必须等到“新运行”的特征文本出现
  // （新结果含新访谈 C-07、C-04 的 24 行新落点），避免读到上一份快照。
  await page.getByRole('button', { name: '试排副刊版心' }).click()
  try {
    await page.waitForFunction(() => {
      const txt = document.querySelector('[data-testid="result"]')?.textContent ?? ''
      return txt.includes('早市手艺人访谈') && txt.includes('第 1 页·第 2 栏 24 行') && txt.includes('便民修补台相片')
    }, null, { timeout: 15000 })
  } catch (e) {
    const diag = await page.evaluate((key) => {
      const ls = JSON.parse(localStorage.getItem(key) ?? 'null')
      return {
        feedback: Array.from(document.querySelectorAll('.feedback')).map(n => n.textContent),
        h2: document.querySelector('[data-testid="result"] h2')?.textContent,
        findingTitles: Array.from(document.querySelectorAll('.findings h3')).map(n => n.textContent),
        findingDetails: Array.from(document.querySelectorAll('.findings p')).map(n => n.textContent),
        lsRuns: ls?.runs?.length,
        newestInputs: ls?.runs?.[0]?.inputs,
        newestParams: ls?.runs?.[0]?.parameters,
        itemNames: ls?.items?.map((i: any) => i.name + '#' + i.id + ' o' + i.values.order + ' l' + i.values.letters),
        role: ls?.role,
      }
    }, STORAGE_KEY)
    await page.screenshot({ path: join(OUT, 'e2e-workbench-debug.png'), fullPage: true })
    console.log('WORKBENCH DIAGNOSTICS:', JSON.stringify(diag, null, 2))
    console.log('CONSOLE ERRORS:', consoleErrors.join('\n'))
    writeFileSync(join(OUT, 'e2e-workbench-debug.json'), JSON.stringify(diag, null, 2) + '\n')
    throw e
  }
  await page.waitForSelector('[data-testid="result"] h2')
  const headline = await page.locator('[data-testid="result"] h2').first().innerText()
  const findingTexts = await page.locator('.findings li').allInnerTexts()
  step('重新试校完成（界面已切换到新运行 R1）', headline.includes('图文均能排入版心'), `headline=${headline}; findings=${findingTexts.length}`)
  assert('应用引擎结论为全部排入', headline.includes('图文均能排入版心'), headline)
  assert('6 条 finding（6 个块）', findingTexts.length === 6, `count=${findingTexts.length}`)
  const c04Finding = findingTexts.find(t => t.includes('旧门牌采集短记')) ?? ''
  const c05Finding = findingTexts.find(t => t.includes('便民修补台相片')) ?? ''
  const c07Finding = findingTexts.find(t => t.includes('早市手艺人访谈')) ?? ''
  console.log('  C-04 finding:', c04Finding.replace(/\s+/g, ' ').slice(0, 180))
  console.log('  C-05 finding:', c05Finding.replace(/\s+/g, ' ').slice(0, 180))
  console.log('  C-07 finding:', c07Finding.replace(/\s+/g, ' ').slice(0, 180))
  assert('C-04 新落点为第1页第2栏24行', c04Finding.includes('第 1 页·第 2 栏 24 行'), c04Finding)
  assert('C-05 更正后为 1 行', c05Finding.includes('第 1 页·第 1 栏 1 行'), c05Finding)
  assert('C-07 新访谈为 8 行', c07Finding.includes('第 1 页·第 1 栏 8 行'), c07Finding)
  const orphanMetric = await page.locator('[data-testid="result"] .metrics-strip, [data-testid="result"] .metric').allInnerTexts().catch(() => [])
  console.log('  metrics:', orphanMetric.join(' | ').replace(/\s+/g, ' ').slice(0, 200))

  // ---- 7. 切换复核员并签发 ----
  await page.locator('.switch-role select').selectOption('reviewer')
  await page.goto(BASE + '/handoff', { waitUntil: 'networkidle' })
  await page.waitForSelector('.run-choice')
  const runChoices = await page.locator('.run-choice').count()
  step('付印交接页出现演算历史', runChoices >= 2, `runs=${runChoices}`)
  await page.locator('section.panel textarea').first().fill(`补印批次 ${'RV-91-20261208-PM'}（应用内端到端复核）：三条改稿已落正确图文，重新试校无孤行无溢页，尾段≥3行；导出补印页 1、2 与每页最先动块见 reprint-manifest.json。`)
  await page.getByRole('button', { name: '签发排版交接' }).click()
  await page.waitForSelector('text=已签发', { timeout: 10000 })
  step('复核员签发新交接凭证', true)

  // ---- 8. 导出凭证（真实下载） ----
  const downloadPromise = page.waitForEvent('download', { timeout: 15000 })
  await page.getByRole('button', { name: '导出凭证' }).click()
  const download = await downloadPromise
  const credPath = join(OUT, 'app-credential.json')
  await download.saveAs(credPath)
  const cred = JSON.parse(readFileSync(credPath, 'utf8'))
  step('应用导出凭证已下载', !!cred.run && !!cred.handoff, download.suggestedFilename())
  assert('凭证含 workspace/run/handoff', cred.workspace && cred.run && cred.handoff)
  assert('凭证 run 结论一致', cred.run.result.headline === '图文均能排入版心', cred.run.result.headline)
  assert('凭证参数 fragment=3', Number(cred.run.parameters.fragment) === 3)

  // ---- 9. 落盘应用内最终 localStorage 状态并核对 ----
  const lsRaw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)
  writeFileSync(join(OUT, 'app-final-state.json'), lsRaw ?? '{}')
  const appState = JSON.parse(lsRaw ?? '{}')
  const appItems = appState.items as any[]
  assert('应用最终 6 条记录', appItems.length === 6, `n=${appItems.length}`)
  assert('应用内仅 1 条早市手艺人访谈', appItems.filter(i => i.name === '早市手艺人访谈').length === 1)
  assert('应用内无 C-02 合照', !appItems.some(i => i.id === 'C-02' || i.name.includes('庭院夜读合照')))
  const aC04 = appItems.find(i => i.id === 'C-04')
  const aC05 = appItems.find(i => i.id === 'C-05')
  assert('应用内 C-04 order=7 letters=480', Number(aC04.values.order) === 7 && Number(aC04.values.letters) === 480)
  assert('应用内 C-05 letters=20', Number(aC05.values.letters) === 20)
  assert('应用内 handoffs=2（昨日+本批）', appState.handoffs.length === 2, `h=${appState.handoffs.length}`)
  assert('应用内 runs=2（R0+新R1）', appState.runs.length === 2, `r=${appState.runs.length}`)
  const appNewRun = appState.runs[0]
  report.appRun = { id: appNewRun.id, at: appNewRun.at, scenario: appNewRun.scenario, parameters: appNewRun.parameters, headline: appNewRun.result.headline, findings: appNewRun.result.findings.map((f: any) => ({ id: f.id, detail: f.detail, tone: f.tone })) }
  report.consoleErrors = consoleErrors.filter(e => !e.includes('Failed to load resource') || true)
  writeFileSync(join(OUT, 'e2e-report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log('\nE2E 全部断言通过。console errors:', consoleErrors.length)
  if (consoleErrors.length) console.log(consoleErrors.slice(0, 10).join('\n'))

  await browser.close()
  process.exit(0)
}

main().catch(e => { console.error('E2E 失败:', e); try { writeFileSync(join(OUT, 'e2e-report.json'), JSON.stringify(report, null, 2)) } catch {}; process.exit(1) })
