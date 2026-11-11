// AI 热点日报 · Client 设置页（只读状态说明）
window.__ModuleLoader__.load({
  id: 'dsh-ai-daily-brief',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const row = (label, value) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
      h('span', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, flex: '0 0 160px' } }, label),
      h('span', { style: { color: 'var(--dsw-alias-label-primary)', fontSize: 13, flex: 1, overflowWrap: 'anywhere' } }, value))

    function Panel() {
      return h('div', { style: { maxWidth: 720, padding: 8, fontFamily: 'inherit' } },
        h('h2', { style: { color: 'var(--dsw-alias-label-primary)', fontSize: 17, margin: '0 0 8px' } }, 'AI 热点日报'),
        h('p', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: 1.7, margin: '0 0 16px' } },
          '该插件安装即用：落地日报工作区、注册每个工作日 18:00 的定时任务，并向 Agent 提供 ai_brief_* 工具（窗口计算、自检、清单读取、HTML 构建与静态 QA）。'),
        h('div', { style: { background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 10, padding: '4px 16px', marginBottom: 16 } },
          row('定时任务', '工作日 AI 热点日报'),
          row('触发', '周一至周五 18:00（Asia/Shanghai）'),
          row('工作区', '~/.dsh-ai-daily-brief（可在插件 config.workspaceDir 覆盖）'),
          row('报告输出', 'output/AI热点日报_YYYYMMDD.html')),
        h('div', { style: { background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 10, padding: '12px 16px', marginBottom: 16 } },
          h('h3', { style: { color: 'var(--dsw-alias-label-primary)', fontSize: 14, margin: '0 0 8px' } }, '手动试跑'),
          h('p', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: 1.7, margin: 0 } },
            '在任意会话中向 Agent 发送“跑热点日报”，或直接调用 ai_brief_* 工具；联网检索请确保已配置模型/API 凭据并具备 web_search / web_fetch。')),
        h('p', { style: { color: 'var(--dsw-alias-state-success-primary)', fontSize: 12, margin: 0 } }, '● 已启用'))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'ai-daily-brief', order: 100, label: 'AI 热点日报',
        }, Panel))
      },
    }
  },
})
