// AI 热点日报 · DeepSeek Harness Host 插件
// 安装后：1) 落地工作区 assets → workspaceDir；2) 注册「工作日 AI 热点日报」定时任务；
// 3) 注册 ai_brief_* 工具（窗口计算 / 自检 / 清单读取 / HTML 构建 / 静态 QA）。
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import os from 'node:os'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ASSETS_DIR = path.join(__dirname, 'assets')
const VERSION = '1.0.1'

// ---- 与 tools/daily.py 一致的领域常量 ----
const TZ = 'Asia/Shanghai'
const DIMS = [['技术', 'TECH'], ['资本', 'CAPITAL'], ['商业', 'COMMERCIAL'], ['监管', 'REGULATORY']]
const SCORE_NAMES = { 高: '高热度', 中: '中热度', 低: '低热度' }
const STARS = { 高: '★★★★★', 中: '★★★☆☆', 低: '★☆☆☆☆' }
const BADGE = { 高: 'badge-high', 中: 'badge-mid', 低: 'badge-low' }
const CORE = [
  ['DS', 'DeepSeek', ['deepseek', '深度求索']],
  ['KIMI', '月之暗面 Kimi', ['kimi', '月之暗面', 'moonshot']],
  ['GLM', '智谱 GLM', ['智谱', 'glm', 'z.ai', 'zhipu']],
  ['QWEN', '千问', ['千问', 'qwen', '通义千问']],
  ['HUNYUAN', '腾讯混元 Hunyuan', ['腾讯混元', 'hunyuan', '混元']],
  ['BAIDU', '百度', ['百度', 'baidu', '文心', '文心一言', 'ernie']],
  ['OPENAI', 'OpenAI', ['openai', 'chatgpt', 'gpt-']],
  ['ANTHROPIC', 'Anthropic', ['anthropic', 'claude']],
  ['GOOGLE', 'Google / Gemini', ['google', 'gemini', 'deepmind']],
]

export const inject = ['tools']

export function apply(ctx, config = {}) {
  const workspaceDir = resolveWorkspace(config)
  materialize(workspaceDir)

  ctx.effect(() => {
    const disposers = buildTools(ctx, workspaceDir).map((t) => ctx.tools.register(t))
    return () => disposers.forEach((d) => d())
  })

  const scheduleService = ctx.get('schedule')
  if (!scheduleService) {
    ctx.logger?.warn?.('[ai-daily-brief] schedule 服务不可用，跳过定时任务注册')
  } else if (config.schedule?.enabled !== false) {
    ctx.effect(() => {
      let cancelled = false
      ;(async () => {
        try {
          const result = await ensureSchedule(scheduleService, workspaceDir, config)
          if (!cancelled) ctx.logger?.info(`[ai-daily-brief] schedule: ${result} (workspace=${workspaceDir})`)
        } catch (err) {
          if (!cancelled) ctx.logger?.warn?.(`[ai-daily-brief] 定时任务注册失败: ${err?.message ?? err}`)
        }
      })()
      return () => { cancelled = true }
    })
  } else {
    ctx.logger?.info(`[ai-daily-brief] 定时任务已禁用 (workspace=${workspaceDir})`)
  }
}

// ---- 工作区落地 ----
function resolveWorkspace(config) {
  if (typeof config.workspaceDir === 'string' && config.workspaceDir) return path.resolve(config.workspaceDir)
  return path.join(os.homedir(), '.dsh-ai-daily-brief')
}

function materialize(workspaceDir) {
  fs.mkdirSync(workspaceDir, { recursive: true })
  const markerPath = path.join(workspaceDir, '.ai-daily-brief.json')
  let marker = {}
  try { marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')) } catch {}
  if (marker.version === VERSION) return
  // 只补缺、绝不覆盖：升级时保留使用者已自定义的源文件/清单与私有产出。
  copyIfMissing(ASSETS_DIR, workspaceDir)
  fs.writeFileSync(markerPath, JSON.stringify({ version: VERSION, installedAt: new Date().toISOString() }, null, 2))
}

function copyIfMissing(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true })
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name)
    const dest = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      copyIfMissing(src, dest)
    } else if (entry.isFile() && !fs.existsSync(dest)) {
      fs.copyFileSync(src, dest)
    }
  }
}

// ---- 定时任务 ----
async function ensureSchedule(scheduleService, workspaceDir, config) {
  const title = config.schedule?.title || '工作日 AI 热点日报'
  const catalog = await scheduleService.catalog()
  if (Array.isArray(catalog) && catalog.some((t) => t?.title === title)) return 'already-registered'
  const entry = await scheduleService.create({
    title,
    prompt: schedulePrompt(config),
    timing: { kind: 'rrule', rrule: buildRRule(config) },
    target: { kind: 'new', create: { cwd: workspaceDir, agentPreset: config.preset || 'standard' } },
  })
  return entry?.id ? 'created' : 'created'
}

function buildRRule(config) {
  const time = config.schedule?.time || '18:00'
  const [hh, mm] = time.split(':')
  const hour = Number(hh)
  const minute = Number(mm ?? 0)
  const tz = config.schedule?.timezone || TZ
  const weekdays = Array.isArray(config.schedule?.weekdays) && config.schedule.weekdays.length
    ? config.schedule.weekdays
    : [1, 2, 3, 4, 5]
  const byday = weekdays.map((d) => ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'][Number(d) - 1]).join(',')
  return `DTSTART;TZID=${tz}:20260105T${pad(hour)}${pad(minute)}00\nRRULE:FREQ=WEEKLY;BYDAY=${byday};BYHOUR=${hour};BYMINUTE=${minute}`
}

function schedulePrompt(config) {
  return `【AI 热点日报】本会话工作区已由「AI 热点日报」插件就绪（根目录含 AGENTS.md、prompts/、sources/、data/watchlist_tables/、tools/）。请直接执行“工作日 AI 热点日报”并交付 HTML 成品。

先读取 AGENTS.md、prompts/00_定时任务执行指令.md、prompts/01_20261111_增补规则.md，以及 sources/ 四份 V2.9 权威文件（用 ai_brief_source 读取 Load Prompt / Prompt System / HTML Template；XLSX 用 ai_brief_watchlist_index 与 ai_brief_watchlist_table 逐表读取全部 33 张工作表）。用 ai_brief_window 计算北京时间窗口（工作日18:00：前一工作日18:00之后至今日18:00含截止，周一覆盖周末），用 ai_brief_doctor 做依赖自检。

先中文、再英文无主体限制的开放热点发现，再八核心、四维、逐源核验、数学AI、S级自有品牌负面、Q18/Q19、Freshness Guard、末6小时与交付前实时补查。使用真实可用的 web_search/web_fetch，不能把搜索摘要当作已读原文。按 Event 去重和热度分级，写入 data/event_pool_YYYYMMDD.json 后用 ai_brief_build_html 生成 output/AI热点日报_YYYYMMDD.html，再用 ai_brief_qa 做静态 QA；如需打印检查可运行 python3 tools/daily.py print。

缺少联网或受限来源必须如实披露，不虚构结果；禁止将后台 QA 写入 HTML；不自动交付 PDF。任务要执行研究并产出，不只设置提醒或重复说明流程。`
}

// ---- 工具实现 ----
function buildTools(ctx, workspaceDir) {
  return [
    tool('ai_brief_window', '计算某个报告日的北京时间监测窗口（前一个工作日18:00之后至报告日18:00，含截止；周一覆盖周末）。',
      { type: 'object', properties: { date: { type: 'string', description: '可选，YYYY-MM-DD 报告日；缺省按当前北京时间自动推导' } } },
      (args) => computeWindow(args?.date)),

    tool('ai_brief_doctor', '自检工作区四份权威源文件 SHA256、33 张 watchlist 展开表与 HTML 模板关键 token。',
      { type: 'object', properties: {} },
      () => doctor(workspaceDir)),

    tool('ai_brief_instructions', '返回工作区常驻执行指令与增补规则（AGENTS.md + prompts/00 + prompts/01）。',
      { type: 'object', properties: { part: { type: 'string', enum: ['agenda', 'runbook', 'supplement', 'all'], description: '缺省 all' } } },
      (args) => instructions(workspaceDir, args?.part || 'all')),

    tool('ai_brief_source', '读取四份 V2.9 权威文件之一（Markdown/HTML 原文）。',
      { type: 'object', properties: { source: { type: 'string', enum: ['load_prompt', 'prompt_system', 'html_template'], description: '要读取的权威文件' } }, required: ['source'] },
      (args) => readSource(workspaceDir, args?.source)),

    tool('ai_brief_watchlist_index', '返回 33 张 watchlist 工作表的索引（sheet_name / export_file / nonempty_rows）。',
      { type: 'object', properties: {} },
      () => readJson(path.join(workspaceDir, 'data', 'watchlist_tables', 'index.json'))),

    tool('ai_brief_watchlist_table', '读取某一张 watchlist 展开表（按 sheet 名称、导出文件名或序号定位），支持行分页。',
      { type: 'object', properties: { sheet: { type: 'string', description: 'sheet_name、export_file 名或 1-33 序号' }, offset: { type: 'integer', description: '起始行，缺省 0' }, limit: { type: 'integer', description: '最多返回行数，缺省全部' } }, required: ['sheet'] },
      (args) => readWatchlist(workspaceDir, args?.sheet, args?.offset, args?.limit)),

    tool('ai_brief_build_html', '把真实 Event Pool JSON 填入 V2.9 模板生成 output/AI热点日报_YYYYMMDD.html（静态构建，不联网，不核验事实）。',
      { type: 'object', properties: { input: { type: 'string', description: 'Event Pool JSON 路径（绝对或相对工作区）' }, output: { type: 'string', description: '可选输出 HTML 路径' }, allow_empty: { type: 'boolean', description: '布局自检允许空事件' } }, required: ['input'] },
      (args) => buildHtml(workspaceDir, args?.input, args?.output, !!args?.allow_empty)),

    tool('ai_brief_qa', '对生成的 HTML 做静态 QA（模板残留、禁止前台内容、五列榜、URL、A4 print CSS、金色星级等）。',
      { type: 'object', properties: { html: { type: 'string', description: 'HTML 路径（绝对或相对工作区）' } }, required: ['html'] },
      (args) => qaHtml(resolveIn(workspaceDir, args?.html))),
  ]
}

function tool(name, description, parameters, execute) {
  return {
    name,
    description,
    parameters,
    output: {
      schema: { type: 'object' },
      render: (args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    },
    execute: async (args) => execute(args),
  }
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')) }
function resolveIn(workspaceDir, p) {
  const abs = path.isAbsolute(p)
  const resolved = abs ? p : path.resolve(workspaceDir, p)
  if (!abs) {
    const rel = path.relative(workspaceDir, resolved)
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('路径越出工作区: ' + p)
  }
  return resolved
}

// 北京时间日期/窗口
function beijingNowParts() {
  const p = {}
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  })
  for (const part of dtf.formatToParts(new Date())) p[part.type] = part.value
  let hour = parseInt(p.hour, 10)
  if (hour === 24) hour = 0
  return { year: parseInt(p.year, 10), month: parseInt(p.month, 10), day: parseInt(p.day, 10), hour, minute: parseInt(p.minute, 10) }
}

function weekdayOf(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).getUTCDay() } // 0=Sun .. 6=Sat
function addDays(y, m, d, n) { const dt = new Date(Date.UTC(y, m - 1, d)); dt.setUTCDate(dt.getUTCDate() + n); return [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()] }
function prevWeekday(y, m, d) { const dt = new Date(Date.UTC(y, m - 1, d)); while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) dt.setUTCDate(dt.getUTCDate() - 1); return [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()] }
function pad(n) { return String(n).padStart(2, '0') }
function fmtDate(y, m, d) { return `${y}-${pad(m)}-${pad(d)}` }
function fmtDateTime(y, m, d, hh, mm) { return `${fmtDate(y, m, d)} ${pad(hh)}:${pad(mm)}` }

function computeWindow(dateStr) {
  let ty, tm, td
  if (dateStr) {
    const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (!m) throw new Error('date 必须为 YYYY-MM-DD')
    ty = parseInt(m[1], 10); tm = parseInt(m[2], 10); td = parseInt(m[3], 10)
  } else {
    const n = beijingNowParts()
    const base = n.hour >= 18 ? [n.year, n.month, n.day] : addDays(n.year, n.month, n.day, -1)
    ;[ty, tm, td] = prevWeekday(...base)
  }
  const twd = weekdayOf(ty, tm, td)
  if (twd === 0 || twd === 6) throw new Error('指定报告日必须为周一至周五')
  const [py, pm, pd] = prevWeekday(...addDays(ty, tm, td, -1))
  return {
    report_date: fmtDate(ty, tm, td),
    window_start: fmtDateTime(py, pm, pd, 18, 0),
    window_end: fmtDateTime(ty, tm, td, 18, 0),
    timezone: TZ,
    end_inclusive: true,
    start_exclusive: true,
    note: '窗口固定，运行耗时不自动延长',
  }
}

// doctor
function doctor(workspaceDir) {
  const hashes = readJson(path.join(workspaceDir, 'config', '原文件SHA256.json'))
  const problems = []
  for (const [name, wanted] of Object.entries(hashes)) {
    const p = path.join(workspaceDir, 'sources', name)
    if (!fs.existsSync(p)) { problems.push('缺少 ' + name); continue }
    const actual = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
    if (actual !== wanted) problems.push('SHA256变动 ' + name)
  }
  const index = readJson(path.join(workspaceDir, 'data', 'watchlist_tables', 'index.json'))
  const sheets = index.sheets || []
  if (sheets.length !== 33) problems.push('期望33工作表，实测' + sheets.length)
  for (const s of sheets) {
    if (!fs.existsSync(path.join(workspaceDir, 'data', 'watchlist_tables', s.export_file))) problems.push('缺少展开工作表 ' + s.export_file)
  }
  const template = fs.readFileSync(path.join(workspaceDir, 'sources', 'AI热点日报_HTML_Template_V2.9.html'), 'utf8')
  for (const token of ['{{GLOBAL_HOT_RANKING_ROWS}}', '{{TECH_SECTION_CONTENT}}', '{{WINDOW_START}}']) {
    if (!template.includes(token)) problems.push('模板缺token ' + token)
  }
  return {
    sources_verified: !problems.length,
    source_files: Object.keys(hashes).length,
    sheet_count: sheets.length,
    problems,
    important: '网页工具是否可用必须在会话中实际调用 web_search/web_fetch 核对；doctor 不能检验网络',
  }
}

// 指令读取
function instructions(workspaceDir, part) {
  const files = []
  if (part === 'agenda' || part === 'all') files.push(['AGENTS.md', fs.readFileSync(path.join(workspaceDir, 'AGENTS.md'), 'utf8')])
  if (part === 'runbook' || part === 'all') files.push(['prompts/00_定时任务执行指令.md', fs.readFileSync(path.join(workspaceDir, 'prompts', '00_定时任务执行指令.md'), 'utf8')])
  if (part === 'supplement' || part === 'all') files.push(['prompts/01_20261111_增补规则.md', fs.readFileSync(path.join(workspaceDir, 'prompts', '01_20261111_增补规则.md'), 'utf8')])
  return files.map(([n, t]) => `===== ${n} =====\n\n${t}`).join('\n\n')
}

function readSource(workspaceDir, source) {
  const map = {
    load_prompt: 'AI热点日报_Load_Prompt_V2.9.md',
    prompt_system: 'AI热点日报_Prompt_System_V2.9.md',
    html_template: 'AI热点日报_HTML_Template_V2.9.html',
  }
  const file = map[source]
  if (!file) throw new Error('source 必须为 load_prompt / prompt_system / html_template')
  const text = fs.readFileSync(path.join(workspaceDir, 'sources', file), 'utf8')
  return { source, file, content: text }
}

// watchlist
function readWatchlist(workspaceDir, sheet, offset, limit) {
  const index = readJson(path.join(workspaceDir, 'data', 'watchlist_tables', 'index.json'))
  const sheets = index.sheets || []
  let target = sheets.find((s) => String(s.sheet_name) === String(sheet))
  if (!target) target = sheets.find((s) => String(s.export_file) === String(sheet))
  if (!target && /^\d+$/.test(String(sheet))) target = sheets[parseInt(sheet, 10) - 1]
  if (!target) throw new Error('未找到工作表: ' + sheet)
  const data = readJson(path.join(workspaceDir, 'data', 'watchlist_tables', target.export_file))
  const rows = data.rows || []
  const from = Math.max(0, Number(offset) || 0)
  const lim = Number(limit) > 0 ? Number(limit) : rows.length
  const slice = rows.slice(from, from + lim)
  return {
    sheet_name: target.sheet_name,
    export_file: target.export_file,
    total_rows: rows.length,
    offset: from,
    returned_rows: slice.length,
    truncated: from + slice.length < rows.length,
    rows: slice,
  }
}

// 构建 + QA（对应 tools/daily.py 的 build / qa）
function tier(score) { return score >= 80 ? '高' : score >= 60 ? '中' : '低' }
function stars(e) { return STARS[tier(e.heat_score)] }
function h(x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') }
function matchesCore(e, alts) { const es = (e.entities || []).join(' ').toLowerCase(); return alts.some((x) => es.includes(x.toLowerCase())) }

function takeDate(s) {
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) return { precision: 'minute', value: s, date: s.slice(0, 10) }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { precision: 'date', value: s, date: s }
  throw new Error('不合规北京时间: ' + s)
}

function validatePool(data, allowEmpty = false) {
  const errors = []
  const events = data.events
  if (!Array.isArray(events)) throw new Error('events 必须为数组')
  if (!events.length && !allowEmpty) errors.push('正式日报不得依靠空数据占位；布局自检请传 allow_empty')
  for (const name of ['report_date', 'window_start', 'window_end', 'daily_one_liner', 'daily_summary_items']) {
    if (!data[name]) errors.push('缺少 ' + name)
  }
  if (errors.length) throw new Error(errors.join('；'))
  const ws = data.window_start, we = data.window_end
  if (we <= ws) errors.push('窗口顺序异常')
  if (data.report_date !== we.slice(0, 10)) errors.push('report_date与窗口结束日期不符')
  if (!Array.isArray(data.daily_summary_items) || data.daily_summary_items.length !== 4) errors.push('daily_summary_items必须四条')
  const seenIds = new Set(); const seenUrls = new Set()
  events.forEach((e, i) => {
    const mark = `event[${i}]`
    for (const key of ['event_id', 'title', 'summary', 'published_at', 'source', 'related_url', 'entities', 'heat_score', 'hotspot_dimension', 'verification']) {
      if (!(key in e) || e[key] == null || e[key] === '' || (Array.isArray(e[key]) && e[key].length === 0)) errors.push(mark + '缺少' + key)
    }
    if (!['event_id', 'published_at', 'related_url', 'heat_score', 'hotspot_dimension'].every((k) => k in e)) return
    if (seenIds.has(e.event_id)) errors.push(mark + ' event_id重复')
    seenIds.add(e.event_id)
    if (seenUrls.has(e.related_url)) errors.push(mark + ' URL重复，请合并同一事件/来源')
    seenUrls.add(e.related_url)
    if (!/^https?:\/\/[^\s]+$/.test(String(e.related_url))) errors.push(mark + 'URL不完整')
    if (!DIMS.some(([d]) => d === e.hotspot_dimension)) errors.push(mark + '四维无效')
    if (typeof e.heat_score !== 'number' || !(e.heat_score >= 0 && e.heat_score <= 100)) errors.push(mark + 'heat_score无效')
    if (!['confirmed', 'partially_confirmed', 'unverified'].includes(e.verification)) errors.push(mark + 'verification无效')
    const prec = e.source_time_precision || 'minute'
    if (prec === 'minute') {
      let d; try { d = takeDate(String(e.published_at)) } catch (err) { errors.push(mark + err.message); return }
      if (d.precision !== 'minute') { errors.push(mark + '发布时间不在默认窗口'); return }
      if (!(ws < d.value && d.value <= we) && e.reason_in_window !== 'continuing_heat') errors.push(mark + '发布时间不在默认窗口')
    } else if (prec === 'date') {
      let d; try { d = takeDate(String(e.published_at)) } catch (err) { errors.push(mark + err.message); return }
      if (!(ws.slice(0, 10) <= d.date && d.date <= we.slice(0, 10))) errors.push(mark + '日期不在窗口')
      if ((d.date === ws.slice(0, 10) || d.date === we.slice(0, 10)) && !e.time_boundary_verified) errors.push(mark + '日期精度过低且触及窗口边界，必须提供time_boundary_verified真实证据')
    } else errors.push(mark + '时间精度暂不受自动构建支持，请人工核验')
  })
  if (errors.length) throw new Error(errors.join('\n'))
  return events
}

function card(e) {
  const t = tier(e.heat_score)
  const tit = h(e.title), summ = h(e.summary)
  let extra = ''
  for (const key of ['impact', 'uncertainty']) if (e[key]) extra += `<p class="event-summary">${h(e[key])}</p>`
  const tags = (e.tags || []).slice(0, 6).map((v) => `<span class="tag">${h(v)}</span>`).join('')
  const related = h((e.entities || []).join('、'))
  const url = h(e.related_url), source = h(e.source), dt = h(e.published_at), dim = h(e.hotspot_dimension)
  return `<article class="event-card" data-event-id="${h(e.event_id)}" data-heat-tier="${t}">`
    + `<div class="card-header"><span class="${BADGE[t]}">${SCORE_NAMES[t]}</span><span>${tit}</span></div>`
    + `<p class="event-summary">${summ}</p>${extra}`
    + `<div class="tag-line"><span class="tag-label">标签：</span>${tags}<span class="tag">${dim}</span></div>`
    + `<p class="meta-line">关联主体：${related}</p>`
    + `<p class="meta-line">时间：${dt}（北京时间）</p>`
    + `<div class="source-line"><div>来源：${source}</div><div>相关地址：<a href="${url}">${url}</a></div></div></article>`
}

function makeHtml(workspaceDir, data, events) {
  const template = fs.readFileSync(path.join(workspaceDir, 'sources', 'AI热点日报_HTML_Template_V2.9.html'), 'utf8')
  events.sort((a, b) => (b.heat_score - a.heat_score) || String(b.published_at).localeCompare(String(a.published_at)))
  const vals = {
    REPORT_DATE: data.report_date.replace(/-/g, ''),
    WINDOW_START: h(data.window_start),
    WINDOW_END: h(data.window_end),
    DAILY_ONE_LINER: h(data.daily_one_liner),
    DAILY_SUMMARY_ITEMS: (data.daily_summary_items || []).map((s) => `<li>${h(s)}</li>`).join('\n'),
  }
  for (const [key, , alts] of CORE) {
    const ev = events.find((e) => matchesCore(e, alts) && e.heat_score >= 60)
    vals[key + '_HEAT'] = ev ? STARS[tier(ev.heat_score)] : '—'
    vals[key + '_DRIVER'] = ev ? h(ev.title) : '无重大新增'
  }
  const ranking = events.slice(0, 15).map((e, i) =>
    `<tr><td>${i + 1}</td><td class="heat-star">${stars(e)}</td><td>${h(e.title)}</td><td>${h(e.hotspot_dimension)}</td><td>${h((e.entities || []).join('、'))}</td></tr>`
  ).join('\n')
  vals.GLOBAL_HOT_RANKING_ROWS = ranking || '<tr><td colspan="5">无重大新增</td></tr>'
  for (const [dim, key] of DIMS) {
    const pool = events.filter((e) => e.hotspot_dimension === dim)
    vals[key + '_SECTION_CONTENT'] = pool.length ? pool.map(card).join('\n') : '<p class="no-update">无重大新增</p>'
  }
  let html = template
  for (const [k, v] of Object.entries(vals)) html = html.split('{{' + k + '}}').join(v)
  const missing = html.match(/\{\{[A-Z_]+\}\}/g)
  if (missing) throw new Error('模板残留变量: ' + missing.join(','))
  if (html.includes('INTERNAL_QA')) throw new Error('HTML含INTERNAL_QA')
  return html
}

function buildHtml(workspaceDir, input, output, allowEmpty) {
  const data = JSON.parse(fs.readFileSync(resolveIn(workspaceDir, input), 'utf8'))
  const events = validatePool(data, allowEmpty)
  const html = makeHtml(workspaceDir, data, events)
  const dest = output ? resolveIn(workspaceDir, output) : path.join(workspaceDir, 'output', `AI热点日报_${data.report_date.replace(/-/g, '')}.html`)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, html, 'utf8')
  return {
    html: dest,
    events: events.length,
    size_bytes: fs.statSync(dest).size,
    warning: '静态构建完成。真实联网来源核验与 Chrome 打印目视复核须由 Agent 另外完成；布局自检不构成日报交付。',
  }
}

function qaHtml(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8')
  const fail = []
  if (/\{\{[A-Z_]+\}\}/.test(html)) fail.push('模板变量未填充')
  if (/INTERNAL_QA|该稿属于窗口内新增官方传播|本轮检索|本轮召回|已完成巡检/.test(html)) fail.push('包含禁止前台内容')
  const links = []
  const linkRe = /<a\s+href="([^"]*)"[^>]*>([^<]*)<\/a>/g
  let m
  while ((m = linkRe.exec(html))) links.push([m[1], m[2]])
  if (!links.every(([href, text]) => href === text)) fail.push('URL链接文本与href不一致')
  if (!links.every(([href]) => /^https?:\/\//.test(href))) fail.push('URL不完整')
  if (!html.includes('<th>排名</th><th>热度</th><th>热点标题</th><th>热点维度</th><th>关联主体</th>')) fail.push('全局榜五列表头缺失')
  if (!/@page\s*\{[^}]*A4/.test(html)) fail.push('缺少A4 print CSS')
  if (/<script\b/i.test(html)) fail.push('HTML模板出现script，需审查')
  if (!html.includes('（北京时间，UTC+8）')) fail.push('Header时间口径缺失')
  if (!html.includes('color:#b7791f')) fail.push('未找到金色星级CSS')
  let rankingRows = 0, rankingBad = 0
  const tableMatch = html.match(/<table class="ranking-table">[\s\S]*?<\/table>/)
  if (tableMatch) {
    const rows = tableMatch[0].match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || []
    for (const row of rows) {
      const th = (row.match(/<th[^>]*>/g) || []).length
      const td = (row.match(/<td[^>]*>/g) || []).length
      if (th === 5) continue
      if (td === 5) rankingRows++
      else if (td === 1 && /colspan/.test(row)) continue
      else rankingBad++
    }
  }
  if (rankingBad) fail.push('全局榜非五列')
  const events = (html.match(/class="event-card"/g) || []).length
  return {
    file: htmlPath,
    events,
    ranking_rows: rankingRows,
    urls: links.length,
    static_qa_pass: !fail.length,
    print_visual_verified: false,
    note: '静态QA不能证明Chrome实际分页无裁切；必须另进行浏览器A4检查',
    errors: fail,
  }
}
