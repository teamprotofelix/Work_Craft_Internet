// Local patent tables. No macro execution, formula evaluation or external workbook links.
(function(root){
'use strict';
const children=(el,name)=>Array.from(el.getElementsByTagNameNS('*',name));
const clean=s=>String(s??'').replace(/[\t\r\n]+/g,' ').trim();
const table=rows=>rows.map(row=>row.map(clean).join('\t')).join('\n');
function requireValue(ok,msg){if(!ok)throw Error(msg);}
function column(n){
  let s='';
  while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}
  return s;
}
function index(s){return [...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);}
async function excel(file,cfg,signal){
  requireValue(/\.xlsx$/i.test(file.name),'Excel 통합문서(.xlsx)를 선택하세요.');
  const zip=await root.WCDocuments.inspectZip(file,signal);
  async function xml(path){
    const str=new TextDecoder('utf-8',{fatal:true}).decode(await zip.read(path));
    requireValue(!/<!DOCTYPE|<!ENTITY/i.test(str),'지원하지 않는 XML입니다.');
    const doc=new DOMParser().parseFromString(str,'application/xml');
    requireValue(!children(doc,'parsererror').length,'Excel XML 오류입니다.');
    return doc;
  }
  const sheets=children(await xml('xl/workbook.xml'),'sheet');
  const sheet=cfg.sheetName?sheets.find(e=>e.getAttribute('name')===cfg.sheetName):sheets[0];
  requireValue(sheet,'시트 이름을 확인하세요.');
  const rid=sheet.getAttribute('r:id');
  const rel=children(await xml('xl/_rels/workbook.xml.rels'),'Relationship').find(e=>e.getAttribute('Id')===rid);
  const target=rel?.getAttribute('Target')?.replace(/^\/xl\//,'');
  requireValue(/^worksheets\/[^/]+\.xml$/.test(target)&&!rel.hasAttribute('TargetMode'),'일반 워크시트만 지원합니다.');
  const strings=zip.entries.has('xl/sharedStrings.xml')?children(await xml('xl/sharedStrings.xml'),'si').map(e=>e.textContent):[];
  const selected=cfg.columns?.trim()?cfg.columns.toUpperCase().split(',').map(s=>s.trim()):[];
  requireValue(selected.every(c=>/^[A-Z]{1,3}$/.test(c)&&index(c)<=16384),'열은 A,C,D 형식으로 입력하세요.');
  const rows=[];
  let width=0,formulas=0;
  for(const row of children(await xml('xl/'+target),'row')){
    const cells=new Map();
    for(const cell of children(row,'c')){
      const col=cell.getAttribute('r')?.match(/^[A-Z]{1,3}/)?.[0];
      requireValue(col,'셀 주소를 확인하세요.');
      if(selected.length&&!selected.includes(col))continue;
      const type=cell.getAttribute('t'),value=children(cell,'v')[0]?.textContent??'';
      if(children(cell,'f').length)formulas++;
      const v=type==='s'?strings[Number(value)]:type==='inlineStr'?children(cell,'is')[0]?.textContent:value;
      requireValue(v!==undefined,'셀 문자열을 확인하세요.');
      cells.set(col,clean(v));width=Math.max(width,index(col));
    }
    if(cells.size)rows.push(cells);
  }
  const count=selected.length||width;
  requireValue(rows.length&&count<=256&&rows.length*count<=100000,'시트와 열을 확인하세요. 최대 256열·10만 셀입니다.');
  const cols=selected.length?selected:Array.from({length:width},(_,i)=>column(i+1));
  let length=0;
  const text=rows.map(row=>{
    const line=cols.map(c=>row.get(c)||'').join('\t');
    length+=line.length+1;
    requireValue(length<=1000000,'100만 자 이내로 열 범위를 줄이세요.');
    return line;
  }).join('\n');
  const digest=await root.WCSources.digest(new TextEncoder().encode(text),signal);
  return {text,type:'text',sourceKind:'user-file',displayName:file.name+' · '+sheet.getAttribute('name'),engine:'Excel 저장값',sourceId:'excel-'+digest,contentDigest:digest,complete:!formulas,warnings:formulas?['수식 '+formulas+'개는 계산하지 않고 저장된 값만 읽었습니다. 원본을 확인하세요.']:[]};
}
const escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
async function workbook(text,signal){
  const rows=text.split(/\r?\n/).map(line=>line.split('\t'));
  const width=Math.max(...rows.slice(0,10001).map(r=>r.length));
  requireValue(rows.length<=10000&&width<=256&&width*rows.length<=100000,'Excel 출력 한도는 1만 행·256열·10만 셀입니다.');
  const data=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((s,j)=>{
    requireValue(s.length<=32767&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s),'셀 길이 또는 제어 문자를 확인하세요.');
    return '<c r="'+column(j+1)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+escape(s)+'</t></is></c>';
  }).join('')+'</row>').join('');
  const ns='http://schemas.openxmlformats.org/',main=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships';
  const links=(type,path)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+path+'"/></Relationships>';
  const zip=await root.WCDocuments.createPackage([
    ['[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels',links('officeDocument','xl/workbook.xml')],
    ['xl/_rels/workbook.xml.rels',links('worksheet','worksheets/sheet1.xml')],
    ['xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="결과" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/worksheets/sheet1.xml','<worksheet xmlns="'+main+'"><cols><col min="1" max="'+width+'" width="32" customWidth="1"/></cols><sheetData>'+data+'</sheetData><autoFilter ref="A1:'+column(width)+rows.length+'"/></worksheet>']
  ],{signal});
  return zip.slice(0,zip.size,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
function claims(s){
  const marks=[...s.matchAll(/^[ \t]*[【\[(]?[ \t]*청구[ \t]*항[ \t]*(\d+)[ \t]*[\]】).:：-]?[ \t]*/gm)];
  if(!marks.length)marks.push(...s.matchAll(/^[ \t]*제[ \t]*(\d+)[ \t]*항(?=[ \t:：.\r\n]|$)[ \t:：.]*/gm));
  requireValue(marks.length<=10000,'청구항 수가 1만 개를 초과합니다.');
  const map=new Map();
  for(const [i,m] of marks.entries()){
    const id=Number(m[1]),body=s.slice(m.index+m[0].length,marks[i+1]?.index).trim();
    requireValue(id&&body&&!map.has(id),'빈 항 또는 중복된 항 번호를 확인하세요.');
    map.set(id,body);
  }
  requireValue(map.size,'각 항을 새 줄에서 청구항 1 또는 제1항으로 시작하세요.');
  return map;
}
function parts(s){
  const rows=[['청구항','구성','구성 후보']];
  for(const [n,body] of claims(s)){
    const chunks=body.split(/[;；]|\n+|,(?!\d)\s*(?:및\s+|그리고\s+)?/).map(clean).filter(Boolean);
    requireValue(rows.length+chunks.length<=10000,'구성 후보 수를 1만 행 이하로 줄이세요.');
    chunks.forEach((v,i)=>rows.push([n,column(i+1),v]));
  }
  return rows;
}
function compare(a,b){
  const before=claims(a),after=claims(b),rows=[['청구항','구분','보정 전','보정 후']];
  for(const n of [...new Set([...before.keys(),...after.keys()])].sort((x,y)=>x-y)){
    const x=before.get(n),y=after.get(n);
    rows.push([n,!x?'신규':!y||/^삭제$/.test(y)?'삭제':clean(x)===clean(y)?'유지':'수정',x,y]);
  }
  return table(rows);
}
function chart(s,ref){
  const rows=s.startsWith('청구항\t구성\t구성 후보\n')?s.split('\n').map(r=>r.split('\t')):parts(s);
  const lines=ref.split(/\r?\n/);
  requireValue(rows.length<=501&&lines.length<=20000&&rows.length*ref.length<=30000000,'대비할 항이나 인용문헌 분량을 줄이세요.');
  const terms=t=>new Set(t.toLowerCase().match(/[가-힣a-z0-9]{2,}/g)||[]);
  const docs=lines.map(terms);
  return table([rows[0].concat(['문헌 행','공통어','근거 후보 · 원문 확인 필요']),...rows.slice(1).map(row=>{
    requireValue(row.length===3,'구성 목록의 열을 확인하세요.');
    const tokens=terms(row[2]);
    let best=[],at=-1;
    docs.forEach((d,i)=>{
      const hits=[...d].filter(t=>tokens.has(t));
      if(hits.length>best.length){best=hits;at=i;}
    });
    return row.concat([at<0?'':at+1,best.join(', '),lines[at]||'일치 어휘 없음']);
  })]);
}
async function run(card,prev,cfg,signal){
  const s=prev.text,ref=cfg.referenceText;
  if(card==='out_bundle'){
    requireValue(prev.files?.length,'수집한 파일이 없습니다.');
    const notice=root.WCEngine.downloadText({...prev,type:'text'});
    const metadata=JSON.stringify(root.WCEngine.documentSources(prev),null,2);
    const blob=await root.WCDocuments.createPackage([...prev.files,['수집목록.txt',notice],['source-metadata.json',metadata]],{signal});
    return {type:'zip',documentWarningsEmbedded:true,blob,text:s,final:true,engine:'원문 ZIP'};
  }
  if(card==='out_excel')return {type:'xlsx',text:s,blob:await workbook(s,signal),final:true,engine:'Excel 출력'};
  if(card!=='claim_parts')requireValue(ref?.trim(),'보조자료를 입력하세요.');
  return {type:'text',text:card==='claim_parts'?table(parts(s)):card==='claim_diff'?compare(s,ref):chart(s,ref),engine:'로컬 표 분석'};
}
root.WCPatent={run,excel};
})(typeof window==='object'?window:globalThis);
