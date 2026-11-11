# AI 热点日报 · DeepSeek Harness 本地工作区指令

该工作区用于每个工作日执行《AI热点日报》。所有文件名与路径均相对此工作区根目录。使用本地 `sources/` 中四份 V2.9 权威原始文件；先完整读取 `prompts/00_定时任务执行指令.md` 与 `prompts/01_20261111_增补规则.md`，再读取 `sources/AI热点日报_Load_Prompt_V2.9.md`、`sources/AI热点日报_Prompt_System_V2.9.md`、`sources/AI热点日报_Master_Watchlist_Daily_V2.9.xlsx` 的**全部33个工作表**、`sources/AI热点日报_HTML_Template_V2.9.html`。不要把 AGENTS.md 简短内容当作对后续文件的替代。

优先级：用户即时指令（仅本次）＞`prompts/01_20261111_增补规则.md` 的新增事项＞四份 V2.9 文件的最新具体约束（前置的2026-11-02及2026-10-16补丁优先于历史规则）＞本文件。对于核心实质规则，四份 V2.9 仍是完整执行依据。不得削弱 Open Discovery First、双 Coverage、八核心、四维、Q18/Q19、Freshness Guard、Final Recheck 与逐源证据。

任务必须实际进行中英文联网检索，使用 web_search 与 web_fetch 或真实可用的等效检索/浏览工具。工具缺失、权限不足、来源受限、未访问到原始出处时如实记录；绝不编造已核查或已执行的动作。不得让定时任务仅发提醒而不执行实质研究。

报告输出 `output/AI热点日报_YYYYMMDD.html`。JSON事件池、来源记录、证据与QA只在 `data/`，禁止插入前台 HTML，尤其禁止 INTERNAL_QA 或任何后台执行解释。不默认生成 PDF。避免使用“不是……而是……”句式。
