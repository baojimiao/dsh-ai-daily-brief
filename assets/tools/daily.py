#!/usr/bin/env python3
"""AI 热点日报 Harness本地辅助工具；仅负责日期、文件、排版和静态QA，不负责事实检索。"""
from __future__ import annotations
import argparse
from collections import Counter
from datetime import datetime, date, timedelta, time
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo
import hashlib, json, os, re, shutil, subprocess, sys, zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
SH = ROOT / 'sources'
TZ = ZoneInfo('Asia/Shanghai')
CORE = [
 ('DS', 'DeepSeek', ('deepseek','深度求索')),
 ('KIMI', '月之暗面 Kimi', ('kimi','月之暗面','moonshot')),
 ('GLM', '智谱 GLM', ('智谱','glm','z.ai','zhipu')),
 ('QWEN', '千问', ('千问','qwen','通义千问')),
 ('HUNYUAN', '腾讯混元 Hunyuan', ('腾讯混元','hunyuan','混元')),
  ('BAIDU', '百度', ('百度','baidu','文心','文心一言','ERNIE')),
 ('OPENAI', 'OpenAI', ('openai','chatgpt','gpt-')),
 ('ANTHROPIC', 'Anthropic', ('anthropic','claude')),
 ('GOOGLE', 'Google / Gemini', ('google','gemini','deepmind')),
]
DIMS = [('技术','TECH'),('资本','CAPITAL'),('商业','COMMERCIAL'),('监管','REGULATORY')]
SCORE_NAMES = {'高':'高热度','中':'中热度','低':'低热度'}
STARS = {'高':'★★★★★','中':'★★★☆☆','低':'★☆☆☆☆'}
BADGE = {'高':'badge-high','中':'badge-mid','低':'badge-low'}


def weekday_anchor(d:date)->date:
    while d.weekday()>=5: d-=timedelta(days=1)
    return d

def calc_window(target:date):
    if target.weekday()>4: raise ValueError('指定报告日必须为周一至周五')
    prev=weekday_anchor(target-timedelta(days=1))
    return (datetime.combine(prev,time(18),TZ), datetime.combine(target,time(18),TZ))

def window_cmd(a):
    if a.date:
        target=date.fromisoformat(a.date)
    else:
        now=datetime.now(TZ)
        target=weekday_anchor(now.date() if now.time()>=time(18) else now.date()-timedelta(days=1))
    start,end=calc_window(target)
    if a.start or a.end:
        if not (a.start and a.end):raise ValueError('--start和--end必须同时传入')
        start=datetime.strptime(a.start,'%Y-%m-%d %H:%M').replace(tzinfo=TZ)
        end=datetime.strptime(a.end,'%Y-%m-%d %H:%M').replace(tzinfo=TZ)
        if end<=start:raise ValueError('结束时间必须晚于起始时间')
    obj={'report_date':target.isoformat(), 'window_start':start.strftime('%Y-%m-%d %H:%M'),
         'window_end':end.strftime('%Y-%m-%d %H:%M'), 'timezone':'Asia/Shanghai',
         'end_inclusive':True,'start_exclusive':True,'note':'窗口固定，运行耗时不自动延长'}
    print(json.dumps(obj,ensure_ascii=False,indent=2))


def xlsx_sheets(path:Path):
    with zipfile.ZipFile(path) as f:
        root=ET.fromstring(f.read('xl/workbook.xml'))
    q='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    return [x.attrib['name'] for x in root.find(q+'sheets').findall(q+'sheet')]


def chromium_path():
    candidates=['google-chrome','chromium','chromium-browser','chrome','msedge']
    candidates += ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
                   '/Applications/Chromium.app/Contents/MacOS/Chromium',
                   str(Path.home()/'AppData/Local/Google/Chrome/Application/chrome.exe'),
                   r'C:\Program Files\Google\Chrome\Application\chrome.exe',
                   r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe']
    for c in candidates:
        p=shutil.which(c) or (c if Path(c).is_file() else None)
        if p:return p
    return None


def doctor_cmd(a):
    hashes=json.loads((ROOT/'config/原文件SHA256.json').read_text(encoding='utf-8'))
    problems=[]
    for name,wanted in hashes.items():
        path=SH/name
        if not path.exists():problems.append('缺少 '+name);continue
        actual=hashlib.sha256(path.read_bytes()).hexdigest()
        if actual!=wanted:problems.append('SHA256变动 '+name)
    sheets=xlsx_sheets(SH/'AI热点日报_Master_Watchlist_Daily_V2.9.xlsx')
    if len(sheets)!=33: problems.append('期望33工作表，实测'+str(len(sheets)))
    template=(SH/'AI热点日报_HTML_Template_V2.9.html').read_text(encoding='utf-8')
    for token in ('{{GLOBAL_HOT_RANKING_ROWS}}','{{TECH_SECTION_CONTENT}}','{{WINDOW_START}}'):
        if token not in template:problems.append('模板缺token '+token)
    print(json.dumps({'sources_verified':not problems,'source_files':len(hashes),'sheet_count':len(sheets),
        'sheet_names':sheets, 'chrome_path':chromium_path(),
        'python':sys.version.split()[0], 'problems':problems,
        'important':'网页工具是否可用必须在Harness会话中实际调用web_search/web_fetch核对；doctor不能检验网络'},ensure_ascii=False,indent=2))
    if problems:sys.exit(2)


def take_dt(s:str, *,allow_date:bool=False):
    if re.fullmatch(r'\d{4}-\d{2}-\d{2} \d{2}:\d{2}',s):
        return datetime.strptime(s,'%Y-%m-%d %H:%M').replace(tzinfo=TZ)
    if allow_date and re.fullmatch(r'\d{4}-\d{2}-\d{2}',s):
        return datetime.strptime(s,'%Y-%m-%d').replace(tzinfo=TZ)
    raise ValueError('不合规北京时间: '+str(s))


def tier(score):return '高' if score>=80 else '中' if score>=60 else '低'

def matches_core(event,alts):
    es=' '.join(event.get('entities',[])).casefold()
    return any(x.casefold() in es for x in alts)

def validate_pool(data,allow_empty=False):
    errors=[]; events=data.get('events',[])
    if not isinstance(events,list):raise ValueError('events 必须为数组')
    if not events and not allow_empty:errors.append('正式日报不得依靠空数据占位；布局自检加--allow-empty')
    for name in ('report_date','window_start','window_end','daily_one_liner','daily_summary_items'):
        if not data.get(name):errors.append('缺少 '+name)
    if errors:raise ValueError('；'.join(errors))
    ws=take_dt(data['window_start']);we=take_dt(data['window_end'])
    if we<=ws:errors.append('窗口顺序异常')
    if data['report_date']!=we.strftime('%Y-%m-%d'):errors.append('report_date与窗口结束日期不符')
    if not isinstance(data['daily_summary_items'],list) or len(data['daily_summary_items'])!=4:
        errors.append('daily_summary_items必须四条')
    seen_ids=set(); seen_urls=set()
    for i,e in enumerate(events):
        mark=f'event[{i}]'
        for key in ('event_id','title','summary','published_at','source','related_url','entities','heat_score','hotspot_dimension','verification'):
            if key not in e or e[key] in (None,'',[]):errors.append(mark+'缺少'+key)
        if not all(k in e for k in ['event_id','published_at','related_url','heat_score','hotspot_dimension']):continue
        if e['event_id'] in seen_ids:errors.append(mark+' event_id重复')
        seen_ids.add(e['event_id'])
        if e['related_url'] in seen_urls:errors.append(mark+' URL重复，请合并同一事件/来源')
        seen_urls.add(e['related_url'])
        if not re.match(r'^https?://[^\s]+$',str(e['related_url'])):errors.append(mark+'URL不完整')
        if e['hotspot_dimension'] not in dict(DIMS):errors.append(mark+'四维无效')
        if type(e['heat_score']) not in (int,float) or not (0<=e['heat_score']<=100):errors.append(mark+'heat_score无效')
        if e.get('verification') not in ('confirmed','partially_confirmed','unverified'):
            errors.append(mark+'verification无效')
        prec=e.get('source_time_precision','minute')
        if prec=='minute':
            d=take_dt(str(e['published_at']))
            if not ws<d<=we and e.get('reason_in_window')!='continuing_heat':errors.append(mark+'发布时间不在默认窗口')
        elif prec=='date':
            d=take_dt(str(e['published_at']),allow_date=True)
            if not ws.date()<=d.date()<=we.date():errors.append(mark+'日期不在窗口')
            if d.date() in (ws.date(),we.date()) and not e.get('time_boundary_verified'):
                errors.append(mark+'日期精度过低且触及窗口边界，必须提供time_boundary_verified真实证据')
        else:errors.append(mark+'时间精度暂不受自动构建支持，请人工核验')
    if errors: raise ValueError('\n'.join(errors))
    return events


def h(x):return escape(str(x),quote=True)

def stars(e):return STARS[tier(e['heat_score'])]

def sort_key(e):
    ts=take_dt(e['published_at'],allow_date=True).timestamp()
    return (-e['heat_score'],-ts)


def card(e):
    t=tier(e['heat_score']);tit=h(e['title']);summ=h(e['summary'])
    extra=''.join(f'<p class="event-summary">{h(e[key])}</p>' for key in ('impact','uncertainty') if e.get(key))
    tags=''.join('<span class="tag">'+h(v)+'</span>' for v in e.get('tags',[])[:6])
    related=h('、'.join(e.get('entities',[])))
    url=h(e['related_url']);source=h(e['source'])
    dt=h(e['published_at']);dim=h(e['hotspot_dimension'])
    return (f'<article class="event-card" data-event-id="{h(e["event_id"])}" data-heat-tier="{t}">'
            f'<div class="card-header"><span class="{BADGE[t]}">{SCORE_NAMES[t]}</span><span>{tit}</span></div>'
            f'<p class="event-summary">{summ}</p>{extra}'
            f'<div class="tag-line"><span class="tag-label">标签：</span>{tags}'
            f'<span class="tag">{dim}</span></div>'
            f'<p class="meta-line">关联主体：{related}</p>'
            f'<p class="meta-line">时间：{dt}（北京时间）</p>'
            f'<div class="source-line"><div>来源：{source}</div>'
            f'<div>相关地址：<a href="{url}">{url}</a></div></div></article>')


def make_html(data,events):
    template=(SH/'AI热点日报_HTML_Template_V2.9.html').read_text(encoding='utf-8')
    events.sort(key=sort_key)
    vals={
        'REPORT_DATE':data['report_date'].replace('-',''),
        'WINDOW_START':h(data['window_start']),
        'WINDOW_END':h(data['window_end']),
        'DAILY_ONE_LINER':h(data['daily_one_liner']),
        'DAILY_SUMMARY_ITEMS':'\n'.join('<li>'+h(s)+'</li>' for s in data['daily_summary_items']),
    }
    for key,label,alts in CORE:
        ev=next((e for e in events if matches_core(e,alts) and e['heat_score']>=60),None)
        vals[key+'_HEAT']=STARS[tier(ev['heat_score'])] if ev else '—'
        vals[key+'_DRIVER']=h(ev['title']) if ev else '无重大新增'
    ranking=[]
    for i,e in enumerate(events[:15],1):
        ranking.append(f'<tr><td>{i}</td><td class="heat-star">{stars(e)}</td><td>{h(e["title"])}</td>'
                       f'<td>{h(e["hotspot_dimension"])}</td><td>{h("、".join(e.get("entities",[])))}</td></tr>')
    vals['GLOBAL_HOT_RANKING_ROWS']='\n'.join(ranking) if ranking else '<tr><td colspan="5">无重大新增</td></tr>'
    for dim,key in DIMS:
        pool=[e for e in events if e['hotspot_dimension']==dim]
        vals[key+'_SECTION_CONTENT']='\n'.join(card(e) for e in pool) if pool else '<p class="no-update">无重大新增</p>'
    for k,v in vals.items():template=template.replace('{{'+k+'}}',v)
    missing=re.findall(r'{{[A-Z_]+}}',template)
    if missing:raise ValueError('模板残留变量: '+','.join(missing))
    if 'INTERNAL_QA' in template:raise ValueError('HTML含INTERNAL_QA')
    return template


def build_cmd(a):
    path=Path(a.input).resolve();data=json.loads(path.read_text(encoding='utf-8'))
    ev=validate_pool(data,a.allow_empty)
    html=make_html(data,ev)
    dest=Path(a.output).resolve() if a.output else ROOT/'output'/f'AI热点日报_{data["report_date"].replace("-","")}.html'
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_text(html,encoding='utf-8')
    print(json.dumps({'html':str(dest),'events':len(ev),'size_bytes':dest.stat().st_size,
                      'warning':'静态构建完成。真实联网来源核验与Chrome打印目视复核须由Agent另外完成；布局自检不构成日报交付。'},ensure_ascii=False,indent=2))

class ReportHTMLParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_rank=False;self.in_tbody=False;self.in_row=False
        self.ranking_rows=[];self.row_cells=0;self.in_card=0;self.cards=0
        self.in_link=False;self.link_text='';self.link_href='';self.links=[]
    def handle_starttag(self,t,a):
        at=dict(a);classes=at.get('class','').split()
        if t=='table' and 'ranking-table' in classes:self.in_rank=True
        if t=='tbody' and self.in_rank:self.in_tbody=True
        if t=='tr' and self.in_tbody:self.in_row=True;self.row_cells=0
        if t=='td' and self.in_row:self.row_cells+=1
        if t in ('article','div') and 'event-card' in classes:self.cards+=1
        if t=='a':self.in_link=True;self.link_text='';self.link_href=at.get('href','')
    def handle_data(self,s):
        if self.in_link:self.link_text+=s
    def handle_endtag(self,t):
        if t=='a' and self.in_link:self.links.append((self.link_href,self.link_text));self.in_link=False
        if t=='tr' and self.in_row:self.ranking_rows.append(self.row_cells);self.in_row=False
        if t=='tbody' and self.in_tbody:self.in_tbody=False
        if t=='table' and self.in_rank:self.in_rank=False

def qa_cmd(a):
    path=Path(a.html).resolve();html=path.read_text(encoding='utf-8')
    p=ReportHTMLParser();p.feed(html)
    fail=[]
    if '{{' in html and re.search(r'{{[A-Z_]+}}',html):fail.append('模板变量未填充')
    if re.search(r'INTERNAL_QA|该稿属于窗口内新增官方传播|本轮检索|本轮召回|已完成巡检',html):fail.append('包含禁止前台内容')
    if any(c!=5 for c in p.ranking_rows if c!=1):fail.append('全局榜非五列')
    if '<th>排名</th><th>热度</th><th>热点标题</th><th>热点维度</th><th>关联主体</th>' not in html:fail.append('全局榜五列表头缺失')
    if not re.search(r'@page\s*\{[^}]*A4',html):fail.append('缺少A4 print CSS')
    if re.search(r'<script\b',html,re.I):fail.append('HTML模板出现script，需审查')
    if any(href!=text for href,text in p.links):fail.append('URL链接文本与href不一致')
    if any(not href.startswith(('https://','http://')) for href,text in p.links):fail.append('URL不完整')
    if not ('（北京时间，UTC+8）' in html):fail.append('Header时间口径缺失')
    if 'color:#b7791f' not in html:fail.append('未找到金色星级CSS')
    result={'file':str(path),'events':p.cards,'ranking_rows':len(p.ranking_rows),'urls':len(p.links),
            'static_qa_pass':not fail,'print_visual_verified':False,
            'note':'静态QA不能证明Chrome实际分页无裁切；必须另进行浏览器A4检查', 'errors':fail}
    print(json.dumps(result,ensure_ascii=False,indent=2))
    if fail:sys.exit(3)

def print_cmd(a):
    browser=chromium_path()
    if not browser:raise RuntimeError('未发现Chrome/Chromium；无法执行原生浏览器打印验证')
    page=Path(a.html).resolve()
    target=ROOT/'output'/'qa_print';target.mkdir(parents=True,exist_ok=True)
    pdf=target/(page.stem+'_Chrome_QA.pdf')
    args=[browser,'--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
          '--disable-extensions','--disable-features=TranslateUI','--print-to-pdf='+str(pdf),
          '--no-pdf-header-footer',page.as_uri()]
    try:
        result=subprocess.run(args,timeout=70,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    except subprocess.TimeoutExpired:raise RuntimeError('Chrome打印超时')
    if not pdf.is_file() or pdf.stat().st_size<1000:
        raise RuntimeError('Chrome打印失败 exit='+str(result.returncode)+', stderr='+result.stderr[-500:])
    print(json.dumps({'pdf':str(pdf),'size_bytes':pdf.stat().st_size,
         'print_visual_verified':False,'note':'仅Chrome执行打印成功；仍需人工/视觉检查所有普通卡片及榜单分页，不能直接标记通过'},ensure_ascii=False,indent=2))

def main():
    ap=argparse.ArgumentParser(description=__doc__);sub=ap.add_subparsers(dest='cmd',required=True)
    w=sub.add_parser('window');w.add_argument('--date');w.add_argument('--start');w.add_argument('--end');w.set_defaults(func=window_cmd)
    d=sub.add_parser('doctor');d.set_defaults(func=doctor_cmd)
    b=sub.add_parser('build');b.add_argument('--input',required=True);b.add_argument('--output');b.add_argument('--allow-empty',action='store_true');b.set_defaults(func=build_cmd)
    q=sub.add_parser('qa');q.add_argument('--html',required=True);q.set_defaults(func=qa_cmd)
    p=sub.add_parser('print');p.add_argument('--html',required=True);p.set_defaults(func=print_cmd)
    a=ap.parse_args()
    try:a.func(a)
    except (ValueError,RuntimeError,KeyError,FileNotFoundError) as e: print('ERROR: '+str(e),file=sys.stderr);sys.exit(2)
if __name__=='__main__':main()
