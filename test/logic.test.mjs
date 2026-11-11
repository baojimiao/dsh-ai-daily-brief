// 逻辑自测：用 mock ctx 加载 index.js，验证落地 + 工具注册 + 各工具执行。
import { apply } from '../index.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-brief-test-'))
const registered = []
const ctx = {
  get: (name) => (name === 'schedule' ? null : undefined),
  tools: { register: (def) => { registered.push(def); return () => {} } },
  effect: (cb) => cb(),
  logger: { info: () => {}, warn: (m) => console.log('  [warn]', m) },
}

apply(ctx, { workspaceDir: workspace })

console.log('registered tools:', registered.map((t) => t.name).join(', '))

const names = registered.map((t) => t.name)
const expect = ['ai_brief_window', 'ai_brief_doctor', 'ai_brief_instructions', 'ai_brief_source', 'ai_brief_watchlist_index', 'ai_brief_watchlist_table', 'ai_brief_build_html', 'ai_brief_qa']
for (const n of expect) {
  if (!names.includes(n)) throw new Error('missing tool ' + n)
}

const call = async (name, args) => {
  const def = registered.find((t) => t.name === name)
  return def.execute(args || {})
}

// 1) window
const w = await call('ai_brief_window', { date: '2026-11-11' })
console.log('window(2026-11-11):', JSON.stringify(w))
if (w.report_date !== '2026-11-11') throw new Error('bad report_date')
if (w.window_start !== '2026-11-10 18:00') throw new Error('bad window_start: ' + w.window_start)
if (w.window_end !== '2026-11-11 18:00') throw new Error('bad window_end')

// 2) doctor
const doc = await call('ai_brief_doctor')
console.log('doctor:', JSON.stringify(doc))
if (doc.source_files !== 4) throw new Error('doctor source_files != 4')
if (doc.sheet_count !== 33) throw new Error('doctor sheet_count != 33')
if (!doc.sources_verified) throw new Error('doctor not verified: ' + JSON.stringify(doc.problems))

// 3) watchlist index + table
const idx = await call('ai_brief_watchlist_index')
if ((idx.sheets || []).length !== 33) throw new Error('index sheets != 33')
const tbl = await call('ai_brief_watchlist_table', { sheet: 'Entity Watchlist' })
console.log('watchlist_table:', tbl.sheet_name, 'total=', tbl.total_rows, 'returned=', tbl.returned_rows, 'truncated=', tbl.truncated)
if (tbl.total_rows < 1) throw new Error('Entity Watchlist 为空')
const allCells = JSON.stringify(tbl.rows)
if (!/DeepSeek|OpenAI|Anthropic/i.test(allCells)) throw new Error('核心主体不应被误删')
const tblPaged = await call('ai_brief_watchlist_table', { sheet: 'Entity Watchlist', limit: 3 })
if (tblPaged.returned_rows !== 3) throw new Error('行分页返回数异常')

// 4) source + instructions
const src = await call('ai_brief_source', { source: 'html_template' })
if (!src.content.includes('{{GLOBAL_HOT_RANKING_ROWS}}')) throw new Error('template token missing in source')
const ins = await call('ai_brief_instructions', { part: 'agenda' })
if (!ins.includes('AI 热点日报')) throw new Error('instructions missing content')

// 5) build + qa
const pool = {
  report_date: '2026-11-11',
  window_start: '2026-11-10 18:00',
  window_end: '2026-11-11 18:00',
  daily_one_liner: '测试主线（自测，非正式日报）',
  daily_summary_items: ['技术：测试', '资本：测试', '商业：测试', '监管：测试'],
  events: [
    { event_id: 'T1', title: '测试事件一', summary: '用于自测的事实摘要。', published_at: '2026-11-11 09:00', source_time_precision: 'minute', source: '测试来源', related_url: 'https://example.org/t1', verification: 'confirmed', heat_score: 85, hotspot_dimension: '技术', entities: ['OpenAI'], tags: ['大模型'], reason_in_window: 'fresh' },
    { event_id: 'T2', title: '测试事件二', summary: '第二条自测摘要。', published_at: '2026-11-10 19:00', source_time_precision: 'minute', source: '测试来源', related_url: 'https://example.org/t2', verification: 'partially_confirmed', heat_score: 70, hotspot_dimension: '资本', entities: ['DeepSeek'], tags: ['融资'], reason_in_window: 'fresh' },
  ],
}
const poolPath = path.join(workspace, 'data', 'event_pool_test.json')
fs.writeFileSync(poolPath, JSON.stringify(pool, null, 2))
const built = await call('ai_brief_build_html', { input: poolPath })
console.log('build:', JSON.stringify(built))
if (!fs.existsSync(built.html)) throw new Error('build did not write html')
const qa = await call('ai_brief_qa', { html: built.html })
console.log('qa:', JSON.stringify(qa))
if (!qa.static_qa_pass) throw new Error('qa failed: ' + JSON.stringify(qa.errors))
if (qa.events !== 2) throw new Error('qa events != 2')

// 6) output.render 返回文本块
const def = registered.find((t) => t.name === 'ai_brief_window')
const blocks = def.output.render({}, w)
if (!Array.isArray(blocks) || blocks[0]?.type !== 'text' || typeof blocks[0]?.text !== 'string') throw new Error('render bad')

// 7) 升级不覆盖私有数据：先写入自定义标记与改动，再删除版本标记强制重新落地
const agendaPath = path.join(workspace, 'AGENTS.md')
const original = fs.readFileSync(agendaPath, 'utf8')
const customized = original + '\n\n<!-- 用户自定义：绝不应被升级覆盖 -->'
fs.writeFileSync(agendaPath, customized)
const newFile = path.join(workspace, 'data', 'event_pool_private.json')
fs.writeFileSync(newFile, '{"private":true}')
fs.rmSync(path.join(workspace, '.ai-daily-brief.json'))
apply(ctx, { workspaceDir: workspace })
if (fs.readFileSync(agendaPath, 'utf8') !== customized) throw new Error('AGENTS.md 被覆盖，违反“升级不覆盖私有数据”')
if (!fs.existsSync(newFile)) throw new Error('私有文件在升级后丢失')
if (!fs.readFileSync(newFile, 'utf8').includes('"private":true')) throw new Error('私有文件被改动')

console.log('\nALL LOGIC TESTS PASSED (workspace=', workspace, ')')
