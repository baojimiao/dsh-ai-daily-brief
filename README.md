# AI 热点日报 · DeepSeek Harness 插件

把「工作日 AI 热点日报」完整工作流（V2.9 规则 + 33 表 watchlist + HTML 模板 + 辅助脚本）封装成**即装即用**的 DeepSeek Harness 插件。

安装后自动完成三件事：

1. **落地工作区** —— 把 `assets/`（AGENTS.md、prompts、sources、data/watchlist_tables、tools）同步到本地工作区目录。
2. **注册定时任务** —— 创建「工作日 AI 热点日报」任务（周一至周五 18:00，Asia/Shanghai），每次运行开启新会话并绑定该工作区。
3. **提供工具** —— 注册 `ai_brief_*` 工具，供 Agent 完成窗口计算、依赖自检、清单读取、HTML 构建与静态 QA，无需本机 Python。

> 联网检索（`web_search` / `web_fetch`）由 Agent 在会话内完成，插件本身不联网、不虚构结果。使用前请在 DSH 的 `Settings → Models` 配置模型/API 凭据。

## 安装

### 本地目录安装

```bash
git clone https://github.com/baojimiao/dsh-ai-daily-brief.git
```

在 DeepSeek Harness 的 **Plugin Manager** 中安装该目录（`install_bundle` 的 `target` 传其绝对路径）：

```
plugin_manager install_bundle /path/to/dsh-ai-daily-brief
```

### npm 安装

发布到 npm 后，可在 Plugin Manager 中以包名安装：

```
plugin_manager install_bundle dsh-ai-daily-brief
```

## 配置

`cordis.patch.yml` 的插件行支持以下 `config`（均可省略，省略时使用默认值）：

| 键 | 默认值 | 说明 |
|---|---|---|
| `workspaceDir` | `~/.dsh-ai-daily-brief` | 工作区落地目录（绝对路径） |
| `preset` | `standard` | 定时任务会话使用的 Agent preset |
| `schedule.enabled` | `true` | 是否自动注册定时任务 |
| `schedule.title` | `工作日 AI 热点日报` | 定时任务名（按名称幂等去重） |
| `schedule.time` | `18:00` | 触发时刻 |
| `schedule.timezone` | `Asia/Shanghai` | 时区 |
| `schedule.weekdays` | `[1,2,3,4,5]` | 周一至周五 |

示例：

```yaml
- insert:
    - id: ai-daily-brief
      name: 'dsh-ai-daily-brief'
      config:
        workspaceDir: '/Users/me/Projects/ai-daily-brief'
        schedule:
          time: '18:00'
          timezone: 'Asia/Shanghai'
          weekdays: [1, 2, 3, 4, 5]
```

> **升级不覆盖私有数据**：首次安装会把 `assets/` 落地到工作区；之后升级**只补缺失文件、绝不覆盖已存在的文件**。你自己改过的源文件/清单，以及运行时生成的日报、事件池、历史记录都不会被覆盖。如需用新版内容重建工作区，请先备份再删除该目录，重新激活插件。

## 使用

- **自动**：定时任务在每个工作日 18:00 触发，输出 `output/AI热点日报_YYYYMMDD.html`。
- **手动**：在任意会话向 Agent 发送「跑热点日报」，或直接调用 `ai_brief_*` 工具。

## ai_brief_* 工具

| 工具 | 作用 |
|---|---|
| `ai_brief_window` | 计算北京时间监测窗口（前一日 18:00 之后 → 当日 18:00 含截止，周一覆盖周末） |
| `ai_brief_doctor` | 校验 4 份源文件 SHA256、33 张 watchlist 表、HTML 模板 token |
| `ai_brief_instructions` | 读取 AGENTS.md + prompts/00 + prompts/01 |
| `ai_brief_source` | 读取四份 V2.9 权威文件之一 |
| `ai_brief_watchlist_index` | 返回 33 张工作表的索引 |
| `ai_brief_watchlist_table` | 读取某张工作表（支持行分页） |
| `ai_brief_build_html` | 把 Event Pool JSON 填入 V2.9 模板生成 HTML |
| `ai_brief_qa` | 对 HTML 做静态 QA |

## 目录结构

```
dsh-ai-daily-brief/
├── index.js              # Host 插件：落地工作区 + 注册定时任务 + 注册工具
├── client.js             # Client 设置页（只读状态说明）
├── cordis.patch.yml      # bundle patch
├── package.json          # dsh.bundle + dsh.client 清单
├── locale/               # 显示元数据（en / zh）
├── icon.svg
├── assets/               # 打包的工作区内容（规则 / 清单 / 模板 / 脚本，参考附件）
│   ├── AGENTS.md
│   ├── prompts/  config/
│   ├── data/watchlist_tables/  data/event_pool.schema.json   # 33 表 watchlist
│   ├── sources/                                              # 四份 V2.9 权威文件
│   ├── tools/  tests/  output/
│   └── history/                                             # 仅占位说明，历史日报由运行时生成
├── test/                 # 逻辑自测
├── README.md
└── LICENSE
```

## 注意事项

- 关闭 DSH Host 进程后定时任务无法实时执行；重启后可能补跑最近一次错过的周期，请留意重复执行与窗口锁定。
- 本插件不导出任何 API key / cookie / 令牌；凭据请在 DSH 自己的设置中配置。

## License

[MIT](./LICENSE)
