// KIPRIS PLUS. Credentials and signed links never become workflow text.
(function(root){
'use strict';
const host='plus.kipris.or.kr';
const labels={op:'의견제출통지서',re:'거절결정서',rg:'등록결정서',pub:'공개공보',ann:'등록공보'};
const services={
  history:'RelatedDocsonfilePatService/relatedDocsonfileInfo',
  order:'ClaimsChangeHistoryService/amendmentHistoryInfo',
  detail:'ClaimsChangeHistoryService/amendmentHistoryDetailInfo',
  op:'IntermediateDocumentOPService/pdfInfoV2',
  re:'IntermediateDocumentREService/pdfInfoV2',
  rg:'IntermediateDocumentRGService/pdfInfoV2',
  pub:'getPubFullTextInfoSearch',ann:'getAnnFullTextInfoSearch',claims:'patUtiModInfoSearchSevice/patentClaimInfo'
};
const lists=new WeakMap();
const localOrigin=()=>typeof location!=='undefined'&&location.origin==='http://127.0.0.1:8765';
const slot='workcraft.kipris.v1';
let secret='',remember=false,mode=localOrigin()?'relay':'direct',probe=null;
try{
  const saved=JSON.parse(localStorage.getItem(slot)||'{}');
  if(saved.mode==='direct')mode='direct';
  if(typeof saved.key==='string'&&saved.key){secret=saved.key;remember=true;}
}catch{}
const relay=()=>mode==='relay'&&localOrigin();
const ready=()=>relay()||!!secret;
const products={history:'행정처리 이력',claims:'청구항',order:'보정 순서',detail:'청구항 변경 상세',...labels};
const panel=`<section id="kpSettings" class="sourcebox full">
<h3>KIPRIS PLUS API</h3>
<label for="kpMode">연결 방식</label>
<select id="kpMode"><option value="direct">브라우저 직접 연결</option><option value="relay">PC 중계 · 서버 키 우선</option></select>
<div id="kpDirect"><label for="kpKey">KIPRIS PLUS API 키</label>
<input type="password" id="kpKey" autocomplete="off" maxlength="2048">
<div class="field-meta"><label class="check-label"><input type="checkbox" id="kpRemember"> 이 브라우저에 키 기억</label>
<button class="text-button" id="kpReveal">표시</button></div>
<p>기본은 현재 창에서만 사용합니다. 기억하면 평문으로 저장됩니다. 직접 연결은 네트워크 기록에 키가 표시되며 CORS로 차단될 수 있습니다.</p></div>
<p id="kpRelay" hidden>PC 중계는 서버 키만 사용합니다. 저장소에서 <code>python scripts/kipris_server.py</code>를 실행하고 터미널에 키를 입력한 뒤 <a href="http://127.0.0.1:8765/index.html" target="_blank" rel="noopener noreferrer">PC용 WorkCraft</a>를 여세요. 서버 키는 여기서 지울 수 없습니다.</p>
<button class="text-button" id="kpDelete">브라우저 키 지우기</button>
<details id="kpChecks"><summary>연결 테스트 · 상품별 이용 권한 확인</summary>
<label for="kpNumber">테스트 출원번호</label><input id="kpNumber" placeholder="10-2024-0000001" autocomplete="off">
<label for="kpProduct">확인할 상품</label><select id="kpProduct"></select>
<p>버튼을 누르면 입력한 번호와 인증 정보로 plus.kipris.or.kr에 요청합니다. 연결 테스트는 이력 1회, 권한 확인은 선택 상품당 1회입니다. PDF는 받지 않습니다.</p>
<div class="actions"><button class="quiet" id="kpTest">연결 테스트</button><button class="quiet" id="kpCheck">이용 권한 확인</button><button class="quiet" id="kpStop" hidden>중단</button></div>
</details><p id="kpStatus" role="status"></p></section>`;
function cancelProbe(){probe?.abort();probe=null;}
function bind(){
  const el=id=>document.getElementById('kp'+id);
  const input=el('Key'),route=el('Mode'),keep=el('Remember'),status=el('Status'),product=el('Product');
  input.value=secret;keep.checked=remember;route.value=mode;
  for(const [k,v] of Object.entries(products))product.add(new Option(v,k));
  product.add(new Option('전체 상품 (9회)','all'));
  function sync(){
    const pc=route.value==='relay';
    el('Direct').hidden=pc;el('Relay').hidden=!pc;
    input.type='password';el('Reveal').textContent='표시';
    status.textContent=pc?(localOrigin()?'PC 중계 서버 키 사용 중':'PC용 WorkCraft에서만 중계를 사용할 수 있습니다.'):'';
  }
  sync();route.onchange=sync;
  el('Reveal').onclick=()=>{
    input.type=input.type==='password'?'text':'password';
    el('Reveal').textContent=input.type==='password'?'표시':'숨기기';
  };
  el('Delete').onclick=()=>{
    cancelProbe();input.value=secret='';keep.checked=remember=false;
    try{localStorage.removeItem(slot);status.textContent='현재 창과 브라우저 저장소에서 KIPRIS 키를 지웠습니다.';}
    catch{status.textContent='현재 창에서 지웠습니다. 브라우저 저장소 삭제 여부를 확인하세요.';}
  };
  function draft(){
    const pc=route.value==='relay';
    check(!pc||localOrigin(),'PC용 WorkCraft에서 중계를 사용하세요.');
    check(root.isSecureContext!==false||(!pc&&!input.value),'HTTPS 또는 PC용 WorkCraft에서 설정하세요.');
    return {mode:route.value,key:pc?'':input.value.trim()};
  }
  el('Stop').onclick=()=>probe?.abort();
  async function test(all){
    if(probe)return;
    const controller=probe=new AbortController();
    const controls=[route,input,el('Number'),product,el('Test'),el('Check'),el('Delete'),document.getElementById('saveSettings')];
    controls.forEach(c=>c.disabled=true);el('Stop').hidden=false;
    try{
      const config=draft(),pc=config.mode==='relay',id=number(el('Number').value);
      check(pc||config.key,'KIPRIS PLUS API 키를 입력하세요.');
      const kinds=all?(product.value==='all'?Object.keys(products):[product.value]):['history'];
      const lines=[];
      for(const kind of kinds){
        controller.signal.throwIfAborted();
        status.innerText=[...lines,products[kind]+' 확인 중…'].join('\n');
        try{
          const items=await query(kind,id,config.key,controller.signal,{pc});
          lines.push(products[kind]+' · '+(items.length?'조회 성공':'자료 없음 · 권한 판정 보류'));
        }catch(e){
          controller.signal.throwIfAborted();
          lines.push(products[kind]+' · '+e.message);
        }
        status.innerText=lines.join('\n');
      }
    }catch(e){status.textContent=controller.signal.aborted?'테스트 중단':e.message;}
    finally{
      if(probe===controller)probe=null;
      controls.forEach(c=>c.disabled=false);
      if(status.isConnected)el('Stop').hidden=true;
    }
  }
  el('Test').onclick=()=>test(false);el('Check').onclick=()=>test(true);
  return ()=>{
    const config=draft();
    const persist=keep.checked&&!!config.key;
    try{
      localStorage.removeItem(slot);
      if(persist||localOrigin())localStorage.setItem(slot,JSON.stringify({...config,key:persist?config.key:''}));
    }catch{
      if(remember||persist)throw Error('KIPRIS 키 저장소에 접근할 수 없습니다. 브라우저 설정을 확인하세요.');
    }
    mode=config.mode;secret=config.key;remember=persist;
  };
}
function check(ok,msg='자료가 불완전합니다. 원문과 이력을 확인하세요.'){
  if(!ok)throw Error(msg);
}
function number(value,diagnostic=false){
  const s=value.trim();
  check(/^(?:\d{13}|\d{2}-\d{4}-\d{7})$/.test(s)&&(diagnostic||/^(10|20)/.test(s)),
    (diagnostic?'진단':'특허·실용신안 출원')+'번호 한 건을 13자리 또는 00-0000-0000000 형식으로 입력하세요.');
  return s.replaceAll('-','');
}
function lookup(id,csv){
  const [header,...rows]=root.WCEngine.parseCSV(csv);
  const cols=header?.map(v=>v.replace(/\s/g,''))||[];
  const i=cols.indexOf('진단번호'),j=cols.indexOf('출원번호');
  check(i>=0&&j>=0&&cols.lastIndexOf('진단번호')===i&&cols.lastIndexOf('출원번호')===j,'진단번호·출원번호 열을 각 하나씩 준비하세요.');
  const matches=new Set(rows.filter(row=>number(row[i],true)===id).map(row=>number(row[j])));
  check(matches.size===1,matches.size?'출원번호가 여러 개입니다. 매핑을 확인하세요.':'일치하는 진단번호가 없습니다.');
  return [...matches][0];
}
function ask(title,description,fields,button,signal){
  signal?.throwIfAborted();
  const modal=document.createElement('dialog');
  modal.setAttribute('aria-label',title);
  const form=document.createElement('form');
  form.autocomplete='off';
  modal.append(form);
  const add=(tag,text,parent=form)=>{
    const el=document.createElement(tag);
    el.textContent=text;
    parent.append(el);
    return el;
  };
  add('h2',title);
  add('p',description);
  if(fields.some(([, ,type])=>type==='password')){
    const help=add('details','');
    add('summary','PC 중계로 조회하기 (권장)',help);
    add('p','직접 조회는 KIPRIS PLUS의 브라우저 접근 허용이 필요하며 네트워크 기록에 키가 보일 수 있습니다. PC 중계는 브라우저에 키를 입력하지 않습니다.',help);
    add('p','저장소 전체를 내려받아 Python 3.10 이상에서 python scripts/kipris_server.py 를 실행하고 터미널에 키를 입력하세요. 아래 주소에서 설계도를 다시 실행하세요.',help);
    const link=add('a','PC용 WorkCraft 열기',help);
    link.href='http://127.0.0.1:8765/index.html';
    link.target='_blank';
    link.rel='noopener noreferrer';
  }
  const controls={};
  for(const [name,label,type] of fields){
    const box=add('label',label);
    const select=typeof type==='object';
    const el=controls[name]=add(select?'select':'input','',box);
    el.required=true;
    if(select){
      el.add(new Option('선택하세요',''));
      for(const [value,text] of Object.entries(type))el.add(new Option(text,value));
    }else{
      el.type=type;
      if(type==='file')el.accept='.csv';
      if(type==='password')el.autocomplete='new-password';
    }
  }
  const cancel=add('button','실행 취소');
  cancel.type='button';
  cancel.className='secondary';
  add('button',button).className='primary';
  document.body.append(modal);
  return new Promise((resolve,reject)=>{
    function finish(ok){
      const answers={};
      if(ok)for(const [k,el] of Object.entries(controls))answers[k]=el.type==='file'?el.files[0]:el.value;
      form.reset();
      signal?.removeEventListener('abort',stop);
      modal.close();
      modal.remove();
      if(ok)resolve(answers);
      else reject(new DOMException('사용자가 조회를 취소했습니다.','AbortError'));
    }
    const stop=()=>finish(false);
    cancel.onclick=stop;
    modal.oncancel=e=>{e.preventDefault();stop();};
    form.onsubmit=e=>{e.preventDefault();finish(true);};
    signal?.addEventListener('abort',stop,{once:true});
    modal.showModal();
  });
}
function pdfURL(path){
  let u;
  try{u=new URL(path,'https://'+host+'/');}catch{}
  check(path&&u&&['http:','https:'].includes(u.protocol)&&u.host===host&&!u.username&&!u.password&&!u.hash,'허용되지 않는 원문 주소입니다.');
  u.protocol='https:';
  return u.href;
}
async function request(url,signal,pdf=false,pc=relay()){
  const max=(pdf?32:8)*1024*1024;
  const timer=AbortSignal.timeout(45000);
  const options={cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    signal:signal?AbortSignal.any([signal,timer]):timer};
  let res;
  try{
    res=pc?await fetch('/kipris',{...options,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,pdf})}):await fetch(url,options);
    if(!res.ok||!res.body)throw Error();
    const reader=res.body.getReader(),chunks=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((size+=value.length)>max){await reader.cancel();throw Error();}
      chunks.push(value);
    }
    return new Blob(chunks,{type:pdf?'application/pdf':'application/xml'});
  }catch{
    signal?.throwIfAborted();
    throw Error(timer.aborted?'KIPRIS 응답 시간이 초과됐습니다.':'KIPRIS 요청 실패 · 상품 권한, 원문 만료, 용량 및 연결을 확인하세요. 브라우저 CORS 제한 시 scripts/kipris_server.py를 사용하세요.');
  }
}
const nodes=(el,tag)=>Array.from(el.getElementsByTagNameNS('*',tag));
const read=(el,tag)=>nodes(el,tag)[0]?.textContent.trim()||'';
function parse(xml,id){
  check(!/<!DOCTYPE|<!ENTITY/i.test(xml),'지원하지 않는 XML입니다.');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  check(!nodes(doc,'parsererror').length&&!nodes(doc,'html').length,'XML 응답을 확인하세요.');
  for(const code of ['resultCode','returnReasonCode','resultCd']){
    const value=read(doc,code);
    check(!value||/^(0+|200|NORMAL_SERVICE)$/.test(value),'KIPRIS 오류 · 키, 상품 승인 및 호출 한도를 확인하세요.');
  }
  if(id)for(const el of nodes(doc,'applicationNumber'))check(number(el.textContent)===id,'요청과 다른 출원번호가 포함되어 있습니다.');
  return doc;
}
async function query(kind,id,key,signal,probeOptions){
  const pc=probeOptions?.pc??relay();
  const service=services[kind],legacy=service.includes('/');
  const url=new URL('https://'+host+(legacy?'/openapi/rest/':'/kipo-api/kipi/patUtiModInfoSearchSevice/')+service);
  url.searchParams.set('applicationNumber',id);
  if(!pc)url.searchParams.set(legacy?'accessKey':'ServiceKey',key);
  const tag=({history:'documentNumber',claims:'claim',order:'receiptSendSerialNumber',detail:'petitionclauseNumber',pub:'path',ann:'path'})[kind]||'filePath';
  const rows=[],pages=new Set();
  for(let page=1;page<=30;page++){
    if(page>1)url.searchParams.set('pageNo',page);
    const xml=await (await request(url.href,signal,false,pc)).text();
    const doc=parse(xml,id);
    if(key)check(!doc.documentElement?.textContent.includes(key),'인증 정보가 포함된 응답을 차단했습니다.');
    const items=nodes(doc,tag).map(el=>el.parentElement);
    if(probeOptions){
      check(nodes(doc,'response').length&&nodes(doc,'body').length,'상품 응답 형식을 확인하세요.');
      return items.filter(row=>read(row,tag));
    }
    check(items.length,'조회 자료가 없습니다. 상품과 번호를 확인하세요.');
    const signature=JSON.stringify(items.map(row=>read(row,tag)));
    check(!pages.has(signature),'페이지가 반복되어 조회를 중단했습니다.');
    pages.add(signature);
    rows.push(...items);
    const total=read(doc,'totalCount')||read(doc,'totalCnt');
    if(!total||rows.length===Number(total))return rows;
    check(rows.length<Number(total),'응답 건수가 일치하지 않습니다.');
  }
  throw Error('30페이지 조회 한도를 넘었습니다.');
}
function reconstruct(order,detail,date){
  const serial=r=>read(r,'receiptSendSerialNumber');
  const day=r=>read(r,'receiptSendDate').replace(/[.-]/g,'');
  const timeline=[...order].sort((a,b)=>Number(serial(a))-Number(serial(b)));
  const stages=new Map(),claims=new Map(),seen=new Set();
  const error='보정 순서·청구항 변경 이력이 불완전하거나 중복됩니다. 판본 확정을 보류하세요.';
  for(const row of timeline){
    const s=serial(row),d=day(row);
    check(/^\d+$/.test(s)&&/^\d{8}$/.test(d)&&!stages.has(s)&&d!==date,error);
    const last=timeline[stages.size-1];
    if(!last)check(Number(s)<=1,error);
    if(last)check(Number(s)===Number(serial(last))+1&&d>=day(last),error);
    stages.set(s,[]);
  }
  for(const row of detail){
    check(stages.has(serial(row)),error);
    stages.get(serial(row)).push(row);
  }
  const applied=[];
  for(const row of timeline){
    if(day(row)>date)break;
    const changes=stages.get(serial(row));
    const receipt=read(row,'receiptSendNumber');
    for(const change of changes){
      if(day(change))check(day(change)===day(row),error);
      if(receipt&&read(change,'receiptSendNumber'))check(read(change,'receiptSendNumber')===receipt,error);
    }
    check(changes.length,error);
    const changed=new Set();
    for(const change of changes){
      const n=Number(read(change,'petitionclauseNumber')),kind=read(change,'changeTypeName');
      const body=read(change,'petitionclause').replace(/<br\s*\/?>/gi,'\n');
      check(Number.isSafeInteger(n)&&n>0&&!changed.has(n),error);
      changed.add(n);
      if(kind==='삭제')check(claims.delete(n),error);
      else{
        check(body&&(kind==='신규'?!seen.has(n):kind==='수정'&&claims.has(n)),error);
        claims.set(n,body);
        seen.add(n);
      }
    }
    check(seen.size===Math.max(...seen),error);
    applied.push(day(row)+' · '+serial(row)+'차 · '+changes.length+'건');
  }
  check(claims.size,error);
  return '통지일 '+date+' 직전 복원안 · '+claims.size+'항 (행정 이력·보정 원문 대조 필요)\n'+applied.join('\n')+'\n\n'+
    [...claims].sort(([a],[b])=>a-b).map(([n,t])=>'제'+n+'항\n'+t).join('\n\n');
}
const textResult=text=>({type:'text',text,engine:'KIPRIS PLUS'});
function references(text){
  const ids=new Set();
  for(const match of text.matchAll(/(?<!\d)(10|20)[ -]?(\d{4})[ -]?(\d{7})(?!\d)|(?<!\d)(10|20)[ -]?(\d{7})(?!\d)/g)){
    const id=match[0].replace(/[ -]/g,'');
    if(id.length===13&&!/^(10|20)(19|20)/.test(id))continue;
    ids.add(id);
  }
  check(ids.size&&ids.size<=10,'국내 공개번호(13자리) 또는 등록번호(9자리)를 1~10건 입력하세요.');
  return [...ids];
}
async function resolveReference(value,key,signal){
  const pub=value.length===13,number=pub?value:value+'0000';
  const url=new URL('https://'+host+'/openapi/rest/patUtiModInfoSearchSevice/'+(pub?'open':'registration')+'NumberSearchInfo');
  url.searchParams.set(pub?'openNumber':'registerNumber',number);
  url.searchParams.set('docsStart','1');
  if(!relay())url.searchParams.set('accessKey',key);
  const xml=await (await request(url.href,signal)).text();
  const doc=parse(xml,null);
  const ids=new Set(nodes(doc,'ApplicationNumber').filter(el=>read(el.parentElement,pub?'OpeningNumber':'RegistrationNumber')===number).map(el=>el.textContent.trim()));
  check(ids.size===1,'번호가 일치하는 출원을 특정할 수 없습니다.');
  const [id]=ids;
  check(/^(10|20)\d{11}$/.test(id),'출원번호 형식 오류');
  return {id,kind:pub?'pub':'ann'};
}
async function collect(card,prev,signal){
  check(ready()&&root.isSecureContext!==false,'API 연결 설정에서 KIPRIS PLUS 키와 HTTPS 연결을 확인하세요.');
  const refs=card==='kp_refs';
  const numbers=refs?references(prev.text):[number(prev.text)];
  const fields=refs?[['selected','번호 확인 · 출원번호가 섞이면 취소 후 목록을 편집하세요.',{all:'목록 전체',...Object.fromEntries(numbers.map(n=>[n,n]))}]]:[];
  const form=await ask(root.WC.byId[card].name,numbers.join(', ')+' · '+(refs?'13자리는 공개번호, 9자리는 등록번호로 조회합니다.':'행정 이력과 통지서·거절/등록결정서·공개/등록공보를 조회합니다.')+' plus.kipris.or.kr에 번호와 인증 정보를 보내며 PDF를 최대 30건 요청합니다. 상품별 호출 한도가 적용됩니다.',fields,'수집 승인',signal);
  const key=relay()?null:secret;
  const files=[],log=['수집 결과 · 원문 표지와 번호를 대조하세요.'];
  let bytes=0,count=0;
  function fail(item,e){
    signal?.throwIfAborted();
    log.push(item+' · 미수집 · '+(e.message.startsWith('조회 자료')?'자료 없음 또는 번호 오류':'권한·연결·원문 형식 또는 번호 확인 필요'));
  }
  for(const value of numbers){
    if(refs&&form.selected!=='all'&&form.selected!==value)continue;
    let id=value,kinds=Object.keys(labels);
    if(refs){
      try{
        const found=await resolveReference(value,key,signal);
        id=found.id;kinds=[found.kind];
        log.push(value+' → 출원 '+id);
      }catch(e){fail(value,e);continue;}
    }else{
      try{
        const rows=await query('history',id,key,signal);
        const history=rows.map(r=>['documentDate','documentNumber','documentTitle'].map(t=>read(r,t)).join('\t')).join('\n');
        check(!/https?:\/\//i.test(history));
        files.push([id+'_행정이력.txt',history]);log.push('행정 이력 '+rows.length+'건');
      }catch(e){fail('행정 이력',e);}
    }
    for(const kind of kinds){
      const label=value+' · '+labels[kind];
      try{
        const entries=await catalogRows(kind,id,k=>query(k,id,key,signal));
        for(const entry of entries){
          if(count>=30||bytes>=64*1024*1024){log.push(label+' · 수집 한도 도달, 나머지 제외');break;}
          count++;
          try{
            const blob=await download(entry,signal);
            bytes+=blob.size;
            const name=value+'_'+entry.title+'.pdf';
            files.push([name,blob]);log.push(name+' · '+blob.size+' bytes');
          }catch(e){fail(value+' '+entry.title,e);}
        }
      }catch(e){fail(label,e);}
    }
  }
  check(files.length,log.join('\n'));
  return {type:'bundle',files,text:log.join('\n'),engine:'KIPRIS PLUS 수집'};
}
async function download(entry,signal){
  const blob=await request(entry.url,signal,true);
  check((await blob.slice(0,5).text())==='%PDF-'&&(await blob.slice(-2048).text()).includes('%%EOF'),'PDF 파일이 아니거나 전송이 중단됐습니다. 목록을 다시 조회하세요.');
  return blob;
}
async function catalogRows(kind,id,get){
  const gazette=['pub','ann'].includes(kind);
  const entries=[],seen=new Map();
  for(const row of await get(kind)){
    const url=pdfURL(read(row,gazette?'path':'filePath'));
    const serial=read(row,'sendNumber');
    check(gazette||(/^\d+$/.test(serial)&&number(read(row,'applicationNumber'))===id),'원문의 출원번호·발송번호를 확인할 수 없습니다.');
    const token=gazette?url:serial;
    if(seen.has(token)){check(seen.get(token)===url,'발송번호에 여러 경로가 있습니다.');continue;}
    seen.set(token,url);
    entries.push({url,serial:gazette?'':serial,title:labels[kind]+' '+(gazette?entries.length+1:serial)});
  }
  return entries;
}
async function run(card,prev,cfg,signal){
  if(card==='kp_case'||card==='kp_refs')return collect(card,prev,signal);
  if(card==='diagnostic_lookup'){
    const id=number(prev.text,true);
    const {file}=await ask('진단번호 대조',id+' · UTF-8 CSV는 이 창에서만 읽습니다.',[['file','진단번호·출원번호 열이 있는 파일','file']],'대조',signal);
    check(file.size<=8*1024*1024,'CSV를 8 MiB 이하로 준비하세요.');
    return {type:'text',text:lookup(id,await file.text()),engine:'로컬 CSV 대조'};
  }
  if(card==='kp_download'){
    const list=lists.get(prev.catalog);
    check(list,'원문 목록을 다시 조회하세요.');
    const {choice}=await ask('원문 PDF 받기',list.id+' · plus.kipris.or.kr에서 PDF 한 건을 요청합니다. 원문 첫 쪽의 번호·문서명·날짜를 대조하세요.',
      [['choice','대상 문서',list.entries.map(e=>e.title)]],'선택한 PDF 요청',signal);
    const entry=list.entries[choice];
    const blob=await download(entry,signal);
    return {type:'pdf',blob,kiprisDocument:{id:list.id,serial:entry.serial},name:list.id+'_'+entry.title+'.pdf',engine:'KIPRIS PLUS 원문'};
  }
  check(root.isSecureContext!==false,'HTTPS 또는 로컬 PC에서만 조회할 수 있습니다.');
  const id=number(prev.text);
  const product=cfg.product||'choose';
  const fields=[];
  if(card==='kp_list'&&product==='choose')fields.push(['kind','원문 상품',labels]);
  if(card==='kp_version')fields.push(['date','통지일 (당일 변경이 있으면 보류)','date']);
  if(!ready())fields.push(['key','KIPRIS PLUS API 키 (저장하지 않음)','password']);
  const label=card==='kp_list'&&Object.hasOwn(labels,product)?labels[product]:root.WC.byId[card].name;
  const form=await ask(label,id+' · '+(relay()?'PC 중계 서버의 키로':'브라우저에서 직접')+' plus.kipris.or.kr에 출원번호와 키를 전송합니다. 상품별 호출 한도가 적용됩니다.'+(card==='kp_version'?' 보정 순서와 상세를 각각 조회합니다.':''),fields,'조회 승인',signal);
  const key=relay()?null:secret||form.key?.trim();
  check(relay()||key,'API 키를 입력하세요.');
  const get=kind=>query(kind,id,key,signal);
  const header=id+' · '+label+'\n';
  if(card==='kp_version')return textResult(header+reconstruct(await get('order'),await get('detail'),form.date.replaceAll('-','')));
  if(card==='kp_history'||card==='kp_claims'){
    const history=card==='kp_history';
    const rows=await get(history?'history':'claims');
    const values=rows.map(r=>history?['documentDate','documentNumber','documentTitle'].map(t=>read(r,t)).join(' · '):read(r,'claim'));
    check(values.every(v=>v&&!/https?:\/\/[^\s]*[?&](?:accessKey|ServiceKey|signature)=/i.test(v)));
    return textResult(header+(history?'':'판본 미확인 · 등록공보 및 정정 여부와 대조하세요.\n')+values.join('\n'));
  }
  const kind=form.kind||product;
  check(Object.hasOwn(labels,kind),'원문 상품을 선택하세요.');
  const entries=await catalogRows(kind,id,get);
  const catalog={};
  lists.set(catalog,{entries,id});
  return {type:'kipris',engine:'KIPRIS PLUS',catalog,text:id+'\n'+entries.map(e=>e.title).join('\n')};
}
root.WCKipris={panel,bind,ready,cancelProbe,run,labels,lookup,reconstruct,parse,pdfURL};
})(typeof window!=='undefined'?window:globalThis);
