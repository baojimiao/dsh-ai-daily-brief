#!/usr/bin/env python3
"""无第三方依赖，按工作表原始顺序将V2.9 XLSX导出JSON，可逐表/分块读入Harness。"""
import json, re, zipfile, hashlib, xml.etree.ElementTree as ET
from pathlib import Path

ROOT=Path(__file__).resolve().parent.parent
FILE=ROOT/'sources'/'AI热点日报_Master_Watchlist_Daily_V2.9.xlsx'
DEST=ROOT/'data'/'watchlist_tables'
MAIN='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
REL='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
PKG='{http://schemas.openxmlformats.org/package/2006/relationships}'

def cellval(c,strings):
    kind=c.get('t','')
    v=c.find(MAIN+'v')
    if kind=='inlineStr':
        x=c.find(MAIN+'is');return ''.join(t.text or '' for t in x.iter(MAIN+'t')) if x is not None else ''
    if v is None:return None
    raw=v.text or ''
    if kind=='s':return strings[int(raw)]
    if kind in ('str','e'):return raw
    if kind=='b':return raw=='1'
    try:
        n=float(raw)
        return int(n) if n.is_integer() else n
    except (ValueError,TypeError):return raw

def colnum(ref):
    letters=re.match(r'[A-Z]+',ref)
    if not letters:return 0
    n=0
    for ch in letters.group():n=n*26+ord(ch)-64
    return n-1

def main():
    DEST.mkdir(parents=True,exist_ok=True)
    idx=[]
    with zipfile.ZipFile(FILE) as f:
        ss=[]
        if 'xl/sharedStrings.xml' in f.namelist():
            root=ET.fromstring(f.read('xl/sharedStrings.xml'))
            ss=[''.join((x.text or '') for x in item.iter(MAIN+'t')) for item in root.findall(MAIN+'si')]
        wb=ET.fromstring(f.read('xl/workbook.xml'))
        relroot=ET.fromstring(f.read('xl/_rels/workbook.xml.rels'))
        relmap={r.get('Id'):r.get('Target') for r in relroot.findall(PKG+'Relationship')}
        for i,sh in enumerate(wb.find(MAIN+'sheets').findall(MAIN+'sheet'),1):
            name=sh.get('name');target=relmap[sh.get(REL+'id')]
            path=target.lstrip('/') if target.startswith('/') else 'xl/'+target
            path=path.replace('xl/xl/','xl/')
            tree=ET.fromstring(f.read(path))
            rows=[]
            for row in tree.findall('.//'+MAIN+'sheetData/'+MAIN+'row'):
                values={colnum(c.get('r','A1')):cellval(c,ss) for c in row.findall(MAIN+'c')}
                if not values:continue
                last=max(values)
                arr=[values.get(j,None) for j in range(last+1)]
                while arr and arr[-1] in (None,''):arr.pop()
                if arr:rows.append({'excel_row':int(row.get('r','0')),'cells':arr})
            fn=f'{i:02d}_'+re.sub(r'[^A-Za-z0-9_-]+','_',name).strip('_')+'.json'
            (DEST/fn).write_text(json.dumps({'sheet_name':name,'rows':rows},ensure_ascii=False,indent=1)+'\n',encoding='utf-8')
            idx.append({'sheet_name':name,'export_file':fn,'nonempty_rows':len(rows)})
    manifest={'source_file':FILE.name,'sha256':hashlib.sha256(FILE.read_bytes()).hexdigest(),
              'sheet_count':len(idx),'sheets':idx,'caution':'此文件为原始XLSX的只读内容展开；执行应逐表实际读取，不得把JSON的存在视为完成检索'}
    (DEST/'index.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if len(idx)!=33:raise RuntimeError(f'expected 33 sheets, got {len(idx)}')
    print(json.dumps({'exported_sheets':len(idx),'nonempty_rows_total':sum(x['nonempty_rows'] for x in idx),
                      'index':str(DEST/'index.json')},ensure_ascii=False,indent=2))
if __name__=='__main__':main()
