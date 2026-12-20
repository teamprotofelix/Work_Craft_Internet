/* WorkCraft 3 structured workflow executor. No code evaluation or automatic network fallback. */
(function (root) {
'use strict';
const WC=root.WC||(typeof require==='function'?require('./data.js'):null);
const {byId}=WC;
const LIMITS=Object.freeze({nodes:64,depth:6,iterations:20,executions:200,text:1000000,branches:6});
const CITATION_DISPLAY_LIMIT=40,CITATION_CHECK_LIMIT=40,CITATION_TRACK_LIMIT=512;
const lines=s=>String(s).replace(/\r/g,'').split('\n').map(x=>x.trim()).filter(Boolean);
const known=card=>typeof card==='string'&&Object.hasOwn(byId,card);
const config=n=>({...WC.defaults[n.card],...(n.config||{})});
const asText=(text,engine='규칙 기반 처리',extra={})=>({type:'text',text:String(text),engine,...extra});
// Extraction metadata follows the source, not the most recent card's processor.
// Keep page/part positions, but do not duplicate document bodies in metadata.
function documentMeta(source){
 if(!source||typeof source!=='object')return null;
 const result={};
 for(const key of ['sourceId','sourceKind','displayName','contentDigest','mimeType','byteSize','engine','engineVersion','encoding','complete'])if(source[key]!==undefined)result[key]=source[key];
 if(!result.sourceId&&result.contentDigest)result.sourceId='source-'+(result.sourceKind||'user-file')+'-'+result.contentDigest;
 if(source.referenceEdited===true)result.referenceEdited=true;
 if(source.coverage)result.coverage=JSON.parse(JSON.stringify(source.coverage));
 result.warnings=Array.isArray(source.warnings)?source.warnings.slice():[];
 if(Array.isArray(source.pages))result.pages=source.pages.map(({pageNumber,textChars,status,warnings})=>({pageNumber,textChars,status,warnings:Array.isArray(warnings)?warnings.slice():[]}));
 if(Array.isArray(source.segments))result.segments=source.segments.map(({part,ordinal,textChars})=>({part,ordinal,textChars}));
 return result;
}
function documentSources(...payloads){
 const result=[],seen=new Set();
 for(const payload of payloads){
  if(!payload)continue;
  const docs=Array.isArray(payload.sourceDocuments)?payload.sourceDocuments:payload.extractedDocument?[payload.extractedDocument]:[];
  for(const source of docs){
   const meta=documentMeta(source);if(!meta)continue;
   const key=JSON.stringify(meta);
   if(!seen.has(key)){seen.add(key);result.push(meta);}
  }
 }
 return result;
}
function withDocuments(result,...inputs){
 if(!result.aiDraft&&inputs.some(input=>input?.aiDraft))result={...result,aiDraft:true};
 const sourceDocuments=documentSources(result,...inputs);
 return sourceDocuments.length?{...result,sourceDocuments,sourceIds:[...new Set(sourceDocuments.map(d=>d.sourceId).filter(Boolean))]}:result;
}
// Match only slots whose text was supplied as source data for this request.
function evidenceSource(data, meta = data) {
 if(!meta?.sourceId||!['user-file','user-text'].includes(meta.sourceKind)||typeof data?.text!=='string'||meta.referenceEdited)return null;
 return {meta:documentMeta(meta),text:data.text,pages:data.pages,segments:data.segments,start:0};
}
function referenceEvidence(ctx,node,cfg,text,referenceSource){
 const meta=referenceSource?.extractedDocument;
 if(!meta)return null;
 if(!cfg.referenceSource)return evidenceSource({text},meta);
 const extracted=ctx.getReferenceEvidence?.(node,text);
 return extracted?.text===text&&extracted.sourceId===meta.sourceId?evidenceSource(extracted,meta):null;
}
function offsetEvidence(payload,offset){
 return (payload?.evidence||[]).map(source=>({...source,start:source.start+offset}));
}
const normalizeQuote=text=>text.replace(/\s+/gu,' ').trim();
function evidenceLocations(source) {
 const scopes=source.pages?.length?source.pages.filter(page=>page.status==='text-found').map(page=>({page:page.pageNumber,text:page.text})):
  source.segments?.length?source.segments.map(segment=>({part:segment.part,text:segment.text})):[{text:source.text}];
 let paragraph=0;
 return scopes.flatMap(({text,page,part})=>typeof text==='string'?text.split(/\r?\n[ \t]*\r?\n/).filter(x=>x.trim()).map(body=>({
  ...(page?{page}:{}),...(part?{part}:{}),paragraph:++paragraph,text:normalizeQuote(body)
 })):[]);
}
function* citationSpans(text){
 for(const line of text.matchAll(/[^\r\n]+/g)){
  const match=line[0].match(/^\s*(?:[-*]\s+)?WC-CITE\b(.*)$/);
  if(!match)continue;
  yield {start:line.index+line[0].indexOf('WC-CITE'),end:line.index+line[0].trimEnd().length,json:match[1]};
 }
}
let citationSerial=0;
function citationContext(meta){
 return meta&&{runId:meta.runId,executionId:meta.executionId,branchPath:meta.branchPath,iterationPath:meta.iterationPath};
}
function citationReview(text,meta,resolve){
 const entries=[],origin=citationContext(meta);let untracked=0;
 for(const {start,end,json} of citationSpans(text)){
  if(entries.length===CITATION_TRACK_LIMIT){untracked++;continue;}
  const id='cite-'+(++citationSerial);
  let value;
  try{value=JSON.parse(json);}catch{}
  const positive=n=>n==null||(Number.isSafeInteger(n)&&n>0);
  const record={id,start,end,originId:id,origin};
  if(typeof value?.sourceId!=='string'||!value.sourceId||value.sourceId.length>160||typeof value.quote!=='string'||value.quote.length>500||normalizeQuote(value.quote).length<4||!positive(value.page)||!positive(value.paragraph)){
   entries.push({...record,status:'invalid'});continue;
  }
  const claimed={...record,sourceId:value.sourceId,quote:value.quote,page:value.page??null,paragraph:value.paragraph??null};
  entries.push({...claimed,...resolve(claimed,entries.length)});
 }
 return {entries,untracked};
}
function checkCitations(text,candidates,meta) {
 const indexed=candidates.map(source=>({sourceId:source.meta.sourceId,locations:evidenceLocations(source)}));
 return citationReview(text,meta,(claimed,index)=>{
  if(index>=CITATION_CHECK_LIMIT)return {status:'check-limit'};
  const documents=indexed.filter(source=>source.sourceId===claimed.sourceId);
  if(!documents.length)return {status:'source-unavailable'};
  const locations=documents.flatMap(doc=>doc.locations).filter(loc=>(claimed.page===null||claimed.page===loc.page)&&(claimed.paragraph===null||claimed.paragraph===loc.paragraph));
  const matches=locations.filter(loc=>loc.text.includes(normalizeQuote(claimed.quote)));
  if(matches.length!==1)return {status:matches.length?'ambiguous':locations.length?'quote-missing':'location-unavailable'};
  const {page,part,paragraph}=matches[0];
  return {status:'text-match',location:{page,part,paragraph}};
 });
}
// Only an output span mapped to a complete input occurrence can inherit its check.
function carryCitations(text,meta,positions){
 return citationReview(text,meta,claim=>{
  const prior=positions?.get(claim.start);
  if(!prior||prior.end!==claim.end||prior.sourceId!==claim.sourceId||prior.page!==claim.page||
   prior.paragraph!==claim.paragraph||prior.quote!==claim.quote)return {status:'recheck-required'};
  const {status,location,origin,originId,paths,routes}=prior;
  return {status,location,origin,originId,paths,routes};
 });
}
function copiedCitationPositions(entries,from,to,offsets){
 const positions=new Map();
 for(const offset of offsets)for(const entry of entries){
  if(entry.start>=from&&entry.end<=to)positions.set(entry.start+offset,{...entry,end:entry.end+offset});
 }
 return positions;
}
function wrapBody(prev,meta,engine,prefix,suffix=''){
 const body=prev?.text||'',text=prefix+body+suffix;
 const result=asText(text,engine);
 if(prev?.citations&&text.length<=LIMITS.text){
  const positions=copiedCitationPositions(prev.citations.entries,0,body.length,[prefix.length]);
  result.citations=carryCitations(text,meta,positions);
 }
 return result;
}
function cleanedCitationPositions(before,after,review){
 // Cleaning changes whitespace around lines, and preserves their order.
 const oldSpans=[...citationSpans(before)],newSpans=[...citationSpans(after)];
 if(oldSpans.length!==newSpans.length)return null;
 const newByOldStart=new Map();
 for(let i=0;i<oldSpans.length;i++){
  if(oldSpans[i].json.trimEnd()!==newSpans[i].json.trimEnd())return null;
  newByOldStart.set(oldSpans[i].start,newSpans[i]);
 }
 const positions=new Map();
 for(const entry of review.entries){
  const span=newByOldStart.get(entry.start);
  if(span)positions.set(span.start,{...entry,end:span.end});
 }
 return positions;
}
const citationNote='인용 검사는 해당 자료에서 문구와 위치를 대조합니다. 문맥·판본·판단의 타당성은 사람이 검토해야 하며, 지정 형식 밖의 인용은 미확인입니다.';
const citationStatus={'text-match':'문구 일치',invalid:'미확인 · 인용 형식 오류','source-unavailable':'미확인 · 자료 ID 없음','location-unavailable':'미확인 · 해당 위치 자료 없음','quote-missing':'미확인 · 해당 문구 없음',ambiguous:'미확인 · 여러 위치에서 발견','recheck-required':'미확인 · 후속 처리에서 추가 또는 변경된 인용','not-checked':'미확인 · 이 카드에서 검사하지 않음','check-limit':'미확인 · 인용 검사 한도 초과'};
const redactedCitationWarning='가림 처리 이전의 인용 검사 결과를 제외했습니다. 가림 처리된 인용은 미확인입니다.';
const visibleCitations=review=>review?.entries.slice(0,CITATION_DISPLAY_LIMIT)||[];
function citationSummary(review){
 if(!review?.entries.length&&!review?.untracked)return ['구조화 인용 없음 · 미확인'];
 const counts=new Map();
 for(const entry of review.entries)counts.set(entry.status,(counts.get(entry.status)||0)+1);
 // Include inspection limits even when the affected entries are outside the detail preview.
 const issues=[...counts].filter(([status])=>status!=='text-match')
  .map(([status,count])=>(citationStatus[status]||'미확인')+' '+count+'건');
 if(review.untracked)issues.push('인용 검사 한도 초과 '+review.untracked+'건 (기록 생략)');
 const matched=counts.get('text-match');
 if(matched)issues.push('문구 일치 '+matched+'건');
 return issues;
}
function citationLines(review){
 if(!review)return [];
 const entries=visibleCitations(review),hidden=review.entries.length-entries.length+review.untracked;
 return [citationNote,...(!entries.length?['구조화 인용 없음 · 미확인']:[]),...entries.map((entry,i)=>{
  const location=entry.location||entry,coords=[location.page?location.page+'쪽':'',location.part||'',location.paragraph?'추출 문단 '+location.paragraph:''].filter(Boolean);
  return '인용 '+(i+1)+' · '+citationStatus[entry.status]+(entry.sourceId?' · '+entry.sourceId:'')+(coords.length?' · '+coords.join(' / '):'')+(entry.paths?.length?' · 경로 '+entry.paths.join(', '):'')+(entry.quote?' · '+JSON.stringify(entry.quote):'');
 }),...(hidden?['표시 한도 '+CITATION_DISPLAY_LIMIT+'건 초과 · '+hidden+'건 생략']:[])];
}
function downloadText(payload){
 const text=String(payload?.text||''),sources=documentSources(payload),citations=citationLines(payload.citations);
 const warnings=[...new Set([...sources.flatMap(s=>s.warnings||[]),...(payload.warnings||[])])];
 const needsScope=sources.some(s=>s.coverage?.scope==='selected'||s.coverage?.pagesNeedingReview?.length||s.complete===false||s.referenceEdited);
 const nonFinal=payload.complete===false||(payload.runStatus&&payload.runStatus!=='completed');
 if(!warnings.length&&!needsScope&&!nonFinal&&!citations.length)return text;
 if(payload.type==='csv')throw Error('추출 경고가 있는 결과를 CSV 본문에 덧붙이면 표 형식이 손상됩니다. CSV → 텍스트 변환과 TXT 출력으로 주의사항을 함께 받으세요. 원본은 입력 카드의 원본 다운로드에서 받을 수 있습니다.');
 const scope=sources.map((source,index)=>{
  const c=source.coverage||{},rows=[`자료 ${index+1}: ${source.displayName||'입력 문서'}`,...(source.sourceId?['자료 ID: '+source.sourceId]:[]),`추출기: ${source.engine||'미확인'}${source.engineVersion?' '+source.engineVersion:''}`];
  if(source.contentDigest)rows.push((source.sourceKind==='user-text'?'직접 입력 SHA-256: ':'원본 파일 SHA-256: ')+source.contentDigest);
  if(source.referenceEdited)rows.push('이 작업에서 첨부의 추출문을 편집했습니다. 파일 해시와 추출 범위는 원본 첨부의 정보입니다.');
  if(c.totalPages!==undefined)rows.push(`전체 ${c.totalPages}쪽 / 요청 ${(c.requestedPages||[]).join(', ')||'전체'}쪽 / 처리 ${(c.processedPages||[]).join(', ')||'없음'}쪽`);
  if(c.excludedPages?.length)rows.push(`요청 범위에서 제외한 쪽: ${c.excludedPages.join(', ')}`);
  if(c.pagesNeedingReview?.length)rows.push(`텍스트 미검출 또는 추출 오류 — 확인 필요: ${c.pagesNeedingReview.join(', ')}쪽`);
  if(c.processedParts?.length)rows.push(`추출 본문 위치: ${c.processedParts.join(', ')}`);
  return rows.join('\n');
 });
 const labels={preparing:'실행 준비',running:'실행 중','waiting-review':'검토 대기',partial:'부분 결과',failed:'실행 실패',cancelled:'실행 중단'};
 const usage=payload.usage&&Object.entries(payload.usage).map(([key,value])=>key+' '+value).join(' · ');
 const processing=nonFinal?[payload.engine?'처리기: '+payload.engine:'',usage?'토큰 사용량: '+usage:''].filter(Boolean):[];
 const heading=payload.diagnosticOnly?'--- 미완료 LLM 응답 진단 ---\n응답 본문 없음\n':text+'\n\n--- 문서 추출 범위와 주의사항 ---\n';
 return heading+(payload.runStatus&&payload.runStatus!=='completed'?'전체 실행 상태: '+(labels[payload.runStatus]||payload.runStatus)+' — 최종본이 아닙니다.\n':'')+(payload.runId?'실행 ID: '+payload.runId+'\n':'')+(payload.executionId?'카드 실행 ID: '+payload.executionId+'\n':'')+(payload.complete===false?'부분 결과: 읽히지 않은 내용 또는 미완료 처리가 남아 있습니다.\n':'')+[...processing,...scope].join('\n\n')+'\n'+[...warnings,...citations].map(w=>'• '+w).join('\n');
}
const copyPayload=p=>p?{...p,warnings:Array.isArray(p.warnings)?p.warnings.slice():undefined,
 ...(p.sourceDocuments?{sourceDocuments:documentSources(p)}:{}),
 ...(p.sourceIds?{sourceIds:p.sourceIds.slice()}:{}),
 ...(p.coverage?{coverage:JSON.parse(JSON.stringify(p.coverage))}:{}),
 ...(p.usage&&typeof p.usage==='object'?{usage:{...p.usage}}:{}),
 ...(p.redactions&&typeof p.redactions==='object'?{redactions:{...p.redactions}}:{})}:null;
function cardConfigErrors(card,cfg,{allowMissingSources=false}={}){
 const errors=[];
 if(byId[card]?.llm&&cfg.maxTokens!==undefined&&cfg.maxTokens!==''){
  if(!['number','string'].includes(typeof cfg.maxTokens)||!Number.isSafeInteger(Number(cfg.maxTokens))||Number(cfg.maxTokens)<16||Number(cfg.maxTokens)>1000000)errors.push('카드의 최대 출력 토큰은 16~1,000,000 사이의 정수로 입력하세요.');
 }
 if(card.startsWith('quality_')){
  const quality=root.WCQuality||(typeof require==='function'?require('./quality.js'):null);
  if(!quality)errors.push('심사품질 규칙을 불러오지 못했습니다. 페이지를 새로 고침하세요.');
  else errors.push(...quality.validateConfig(card,cfg));
 }
 if(card==='txt_bundle'){
  for(const key of ['documentLabel','referenceLabel'])if(cfg[key]!==undefined&&(typeof cfg[key]!=='string'||cfg[key].length>200||/[\r\n\u0000]/.test(cfg[key])))errors.push('문서명은 줄바꿈 없이 최대 200자로 입력하세요.');
  for(const key of ['documentDate','referenceDate']){
   const date=cfg[key];if(date===undefined||date==='')continue;
   if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith('0000')||!Number.isFinite(Date.parse(date+'T00:00:00.000Z'))||new Date(date+'T00:00:00.000Z').toISOString().slice(0,10)!==date)errors.push('판본 기준일은 실제 날짜를 YYYY-MM-DD 형식으로 입력하거나 비워 두세요.');
  }
  if(!allowMissingSources&&(typeof cfg.referenceText!=='string'||!cfg.referenceText.trim()))errors.push('자료 묶기에 보조 문서 원문을 입력하거나 파일로 불러오세요.');
  else if(typeof cfg.referenceText==='string'&&cfg.referenceText.length>LIMITS.text)errors.push('보조 문서 원문은 최대 1,000,000자입니다.');
 }
 return errors;
}
function abort(signal){if(signal?.aborted){const e=Error('사용자가 실행을 중단했습니다.');e.name='AbortError';throw e;}}
async function withSignal(promise,signal){
 if(!signal)return await promise;abort(signal);let listener;
 try{return await Promise.race([promise,new Promise((_,reject)=>{listener=()=>{const e=Error('사용자가 실행을 중단했습니다.');e.name='AbortError';reject(e);};signal.addEventListener('abort',listener,{once:true});})]);}
 finally{if(listener)signal.removeEventListener('abort',listener);}
}
function flatten(nodes){
 const out=[],seen=new Set();
 function walk(list,depth){if(!Array.isArray(list)||depth>LIMITS.depth)return;
  for(const n of list){if(!n||typeof n!=='object'||seen.has(n)||out.length>=LIMITS.nodes)continue;seen.add(n);out.push(n);
   if(n.card==='branch'&&Array.isArray(n.branches))for(const b of n.branches.slice(0,LIMITS.branches))walk(b?.steps,depth+1);
   if(n.card==='loop')walk(n.children,depth+1);
  }
 }
 walk(nodes,0);return out;
}
function validate(nodes,options={}){
 const errors=[],ids=new Set(),seen=new Set();let total=0;
 const err=(n,i,msg)=>errors.push({id:n?.id??null,i,msg});
 function walk(list,input,depth,parent){
  if(depth>LIMITS.depth){err(parent,0,`분기·반복 중첩은 최대 ${LIMITS.depth}단계입니다.`);return {type:input,terminal:false};}
  if(!Array.isArray(list)){err(parent,0,'카드 목록 형식이 올바르지 않습니다.');return {type:input,terminal:false};}
  if(!list.length){err(parent,0,parent?'비어 있는 분기·반복 안에 카드를 추가하세요.':'입력 카드부터 작업을 구성하세요.');return {type:input,terminal:false};}
  let prev=input,terminal=false;
  for(let i=0;i<list.length;i++){
   const n=list[i];total++;
   if(total>LIMITS.nodes){err(n,i,`설계도는 최대 ${LIMITS.nodes}개 카드까지 지원합니다.`);break;}
   if(!n||typeof n!=='object'||Array.isArray(n)){err(n,i,'카드 형식이 올바르지 않습니다.');continue;}
   if(seen.has(n)){err(n,i,'같은 카드 객체가 순환하거나 여러 위치에 사용되었습니다.');continue;}seen.add(n);
   if(!['string','number'].includes(typeof n.id)||String(n.id).length===0){err(n,i,'카드 식별자가 없습니다.');}
   else if(ids.has(String(n.id))){err(n,i,'중복 카드 식별자가 있습니다.');}else ids.add(String(n.id));
   if(!known(n.card)){err(n,i,'알 수 없는 카드입니다.');continue;}
   const c=byId[n.card];
   if(n.config!==undefined&&(!n.config||typeof n.config!=='object'||Array.isArray(n.config))){err(n,i,'카드 설정 형식이 올바르지 않습니다.');continue;}
   const cfg=config(n);
   for(const msg of cardConfigErrors(n.card,cfg,options))err(n,i,msg);
   if(terminal)err(n,i,'출력 카드 뒤에는 같은 경로의 카드를 연결할 수 없습니다. 분기 카드를 사용하세요.');
   if(c.input==='any'?['none','end'].includes(prev):c.input!==prev)err(n,i,`${WC.format[prev]||prev} → ${c.name}: ${WC.format[c.input]||c.input} 입력이 필요합니다.`);
   if(c.cat==='입력'&&(depth>0||i!==0))err(n,i,'입력 카드는 전체 흐름의 맨 처음에 놓으세요.');
   terminal=c.output==='end';
   if(n.card==='branch'){
    if(!['all','condition'].includes(cfg.mode))err(n,i,'분기 방식은 전체 실행 또는 조건 선택이어야 합니다.');
    const branches=n.branches;
    if(!Array.isArray(branches)||branches.length<2||branches.length>LIMITS.branches){err(n,i,`분기는 2~${LIMITS.branches}개 경로가 필요합니다.`);}
    else {
     if(cfg.mode==='condition'&&branches.length!==2)err(n,i,'조건 분기는 충족·불충족 두 경로로 구성하세요.');
     const laneIds=new Set();
     const lanes=branches.map((b,j)=>{
      if(!b||typeof b!=='object'){err(n,i,`분기 ${j+1}의 형식이 올바르지 않습니다.`);return {terminal:false};}
      if(typeof b.id!=='string'||!b.id||laneIds.has(b.id))err(n,i,'분기 경로 식별자가 없거나 중복되었습니다.');else laneIds.add(b.id);
      return walk(b.steps,'text',depth+1,n);
     });
     terminal=lanes.every(x=>x.terminal);
    }
    if(cfg.mode==='condition'){
     if(!['contains','notContains','equals','notEmpty'].includes(cfg.operator))err(n,i,'지원하지 않는 분기 조건입니다.');
     if(cfg.operator!=='notEmpty'&&(typeof cfg.value!=='string'||!cfg.value.trim()))err(n,i,'비교할 조건 문구를 입력하세요.');
    }
    prev='text';
    // A control may emit files and still pass its joined text to the next outer card.
    if(i<list.length-1)terminal=false;
   }else if(n.card==='loop'){
    if(!['items','repeat'].includes(cfg.mode))err(n,i,'반복 방식은 항목별 또는 횟수 반복이어야 합니다.');
    if(!Number.isInteger(Number(cfg.count))||Number(cfg.count)<1||Number(cfg.count)>LIMITS.iterations)err(n,i,`반복 횟수는 1~${LIMITS.iterations}입니다.`);
    if(!Number.isInteger(Number(cfg.maxItems))||Number(cfg.maxItems)<1||Number(cfg.maxItems)>LIMITS.iterations)err(n,i,`처리 항목 한도는 1~${LIMITS.iterations}입니다.`);
    if(!['line','paragraph','custom'].includes(cfg.separator))err(n,i,'항목 구분 방식이 올바르지 않습니다.');
    if(cfg.mode==='items'&&cfg.separator==='custom'&&(typeof cfg.delimiter!=='string'||!cfg.delimiter))err(n,i,'사용자 지정 구분자를 입력하세요.');
    const child=walk(n.children,'text',depth+1,n);terminal=child.terminal;prev='text';
    if(i<list.length-1)terminal=false;
   }else{
    if(n.branches!==undefined||n.children!==undefined)err(n,i,'일반 카드에는 하위 경로를 넣을 수 없습니다.');
    if(n.card==='txt_template'&&(typeof cfg.template!=='string'||!cfg.template.includes('{{text}}')))err(n,i,'문서 틀에 {{text}}를 포함하세요.');
    prev=c.output;
   }
  }
  return {type:prev,terminal};
 }
 const result=walk(nodes,'none',0,null);
 errors.push(...WC.demoSourceErrors(nodes));
 if(Array.isArray(nodes)&&nodes.length&&!result.terminal)err(nodes.at(-1),nodes.length-1,'각 최종 경로에 화면 또는 파일 출력 카드를 연결하세요.');
 return errors;
}
function extractClaims(s){let all=String(s).replace(/\r/g,'');const re=/(?:^|\n)\s*[\[【(]?\s*(?:청구항|청구\s*항|Claim)\s*(\d+)\s*[\]】).:：-]?\s*/gi;const m=[...all.matchAll(re)];if(!m.length)throw Error('번호가 있는 청구항을 찾지 못했습니다. 원문 텍스트 또는 청구항 표기를 확인하세요.');return m.map((x,i)=>{let body=all.slice(x.index+x[0].length,m[i+1]?.index??all.length).split(/\n\s*[\[【]?\s*(?:발명의 설명|발명의 상세한 설명|기술분야|배경기술|도면의 간단한 설명|Description|Abstract)(?=\s|$|[:：\]】])|\n\s*[\[【]\s*(?:발명의 설명|발명의 상세한 설명|기술분야|배경기술|도면의 간단한 설명)[\]】]/i)[0].trim();return `청구항 ${x[1]}\n${body}`;}).join('\n\n');}
function review(s){const flags=[['적절한','판단 기준 또는 범위를 특정할 수 있는지 확인'],['필요에 따라','선택적 구성의 의미와 범위 확인'],['약','수치 범위·측정 기준 확인'],['충분한','객관적 기준 또는 명세서 정의 확인'],['소정의','어떤 조건을 의미하는지 확인'],['등','열거 범위가 특정되는지 확인']];let found=[];for(const l of lines(s)){for(const [word,note] of flags){if(l.includes(word))found.push(`• 후보 표현: ${word}\n  원문: ${l}\n  확인: ${note}`);}}return `기재불비 검토 후보 보고서 (규칙 기반 시연)\n※ 표현만으로 거절이유를 확정하지 않습니다. 명세서·기술상식·법적 요건을 사람이 검토해야 합니다.\n\n${found.length?found.join('\n\n'):'지정된 표현 후보 없음. 기재요건 충족을 의미하지 않습니다.'}\n\n--- 검토 대상 청구항 ---\n${s}`;}
function parseCSV(s){
 const rows=[];let row=[],field='',state='start';const t=String(s).replace(/^\uFEFF/,'');
 const finishField=()=>{row.push(field);field='';state='start';};
 const finishRow=()=>{finishField();if(rows.length&&row.length!==rows[0].length)throw Error(`CSV ${rows.length+1}번째 행의 열 수(${row.length})가 제목 행(${rows[0].length})과 다릅니다. 누락된 쉼표나 따옴표를 확인하세요.`);rows.push(row);row=[];};
 for(let i=0;i<t.length;i++){
  const c=t[i];
  if(state==='quoted'){
   if(c==='"'){if(t[i+1]==='"'){field+='"';i++;}else state='closed';}else field+=c;
  }else if(c===',')finishField();
  else if(c==='\n'||c==='\r'){if(c==='\r'&&t[i+1]==='\n')i++;finishRow();}
  else if(c==='"'&&state==='start')state='quoted';
  else if(c==='"'||state==='closed')throw Error('CSV 따옴표 위치가 올바르지 않습니다. 필드를 큰따옴표로 감싸고 내부 따옴표는 두 번 입력하세요.');
  else{field+=c;state='plain';}
 }
 if(state==='quoted')throw Error('CSV 따옴표가 닫히지 않았습니다.');
 if(field||row.length||state==='closed')finishRow();
 return rows;
}

function checkedText(text){if(typeof text!=='string'||!text.trim())throw Error('입력 텍스트가 비어 있습니다.');if(text.length>LIMITS.text)throw Error(`텍스트는 최대 ${LIMITS.text.toLocaleString()}자까지 처리합니다.`);return text;}
function redactText(text){
 const values={email:new Map(),phone:new Map(),resident:new Map()},labels={email:'이메일',phone:'전화번호',resident:'주민등록번호'};
 const substitute=type=>value=>{const key=type==='email'?value.toLowerCase():value.replace(/\D/g,'');const map=values[type];if(!map.has(key))map.set(key,map.size+1);return '['+labels[type]+' '+map.get(key)+']';};
 let result=checkedText(text)
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,substitute('email'))
  .replace(/(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[- ]?[1-8]\d{6}(?!\d)/g,substitute('resident'))
  .replace(/(?<!\d)(?:\+82[-. ]?(?:0)?1[016789]|01[016789]|0(?:2|[3-6]\d|70))[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g,substitute('phone'));
 const counts=Object.fromEntries(Object.entries(values).map(([key,value])=>[key,value.size]));
 return asText(result,'로컬 개인정보 패턴 가림',{redactions:counts,warnings:[`로컬 패턴 가림: 이메일 ${counts.email}개, 전화번호 ${counts.phone}개, 주민등록번호 ${counts.resident}개. 같은 값은 같은 표식으로 바꿨습니다. 이름·주소·이미지 및 다른 형식의 개인정보는 남을 수 있으므로 LLM 전송 전에 결과를 확인하세요.`]});
}
async function run(card,prev,ctx={},node={card,config:{}},referenceSource=null,meta){
 if(!known(card))throw Error('미지원 카드: '+String(card));
 abort(ctx.signal);const cfg=config(node),s=prev?.text||'';
 const cfgErrors=cardConfigErrors(card,cfg);if(cfgErrors.length)throw Error(cfgErrors[0]);
 if(['claim_parts','claim_diff','claim_chart','out_excel','out_bundle'].includes(card))return root.WCPatent.run(card,prev,cfg,ctx.signal);
 if(card==='variable'||card==='merge_text'){
  const name=String(cfg.variableName||'').trim();
  if(!name||name.length>50||!ctx.variables)throw Error('변수 이름과 실행 범위를 확인하세요.');
  if(card==='variable'&&cfg.mode==='save'){ctx.variables.set(name,copyPayload(prev));return {...prev};}
  const saved=ctx.variables.get(name);
  if(!saved)throw Error('먼저 같은 이름의 변수를 저장하세요.');
  if(card==='variable')return copyPayload(saved);
  return joined([{label:name,result:saved},{label:'현재 결과',result:prev}],'결과 합치기');
 }
 if(card==='diagnostic_lookup'||card.startsWith('kp_')){
  if(!root.WCKipris)throw Error('KIPRIS 모듈을 다시 불러오세요.');
  return root.WCKipris.run(card,prev,cfg,ctx.signal);
 }
 if(byId[card].cat==='입력'){
  let r;
  if(ctx.getInput)r=await ctx.getInput(byId[card].output,node);
  else if(card==='in_keyboard')r=asText(checkedText(cfg.text),'키보드 입력');
  else throw Error('입력 카드에서 파일을 선택하세요.');
  if(!r||r.type!==byId[card].output)throw Error('입력 카드와 파일 형식이 일치하지 않습니다.');
  if(cfg.demoRecipe&&card==='in_keyboard'&&r.text!==cfg.text)throw Error('가상 연습자료와 다른 입력입니다. 실제 업무로 전환하여 자료를 다시 확인하세요.');
  if(['text','csv'].includes(r.type))checkedText(r.text);
  else if(!r.blob)throw Error('입력 문서 파일이 없습니다.');
  return r;
 }
 if(byId[card].llm){
  if(card.startsWith('quality_')&&prev?.complete===false)throw Error(documentSources(prev).some(s=>s.complete===false)?'입력 문서에 읽지 못한 범위가 있습니다. 해당 원문을 확인하고 처리 범위를 조정한 뒤 다시 검토하세요.':'입력 자료가 이전 LLM의 미완료 결과입니다. 원문 또는 완료된 결과를 연결하여 다시 검토하세요.');
  if(card.startsWith('quality_')&&cfg.referenceSource?.complete===false)throw Error('보조 문서에 읽지 못한 범위가 있습니다. 원문과 추출 범위를 확인한 뒤 다시 검토하세요.');
  checkedText(s);const ref=cfg.referenceText||cfg.reference||ctx.reference||'';
  if(card==='llm_compare'&&!String(ref).trim())throw Error('구성 대비 카드에 참조 문서를 입력하거나 선택하세요.');
  if(card==='llm_custom'&&!String(cfg.instruction||cfg.customPrompt||'').trim())throw Error('사용자 지시 카드에 수행할 업무를 입력하세요.');
  const primary=(prev?.evidence||[]).filter(source=>s.slice(source.start,source.start+source.text.length)===source.text);
  const reference=referenceEvidence(ctx,node,cfg,ref,referenceSource);
  const slots=primary.map(source=>['source',source,s.length]);
  if(reference)slots.push(['reference',reference,ref.length]);
  const shouldVerify=(card.startsWith('quality_')||['llm_errors','llm_compare','llm_review','llm_summary','llm_tasks','llm_report','llm_custom'].includes(card))&&Boolean(referenceSource||prev?.runId);
  const promptConfig={...cfg,text:s,...(shouldVerify?{citationSources:slots.map(([field,source,fieldLength])=>({
   field,sourceId:source.meta.sourceId,
   ...(source.text.length===fieldLength?{}:{start:source.start,end:source.start+source.text.length}),
   ...(source.pages?.length?{pages:source.pages.filter(page=>page.status==='text-found').map(page=>page.pageNumber)}:{})
  }))}:{})};
  if(card.startsWith('quality_')){
   const inputWarnings=prev?.warnings||[],referenceWarnings=cfg.referenceSource?.warnings;
   promptConfig.sourceWarnings=Array.isArray(inputWarnings)&&referenceWarnings!==undefined
    ?Array.isArray(referenceWarnings)?inputWarnings.concat(referenceWarnings):referenceWarnings
    :inputWarnings;
  }
  const prompt=root.WCLLM.getPrompt(card,promptConfig,ref,s);
  if(ctx.beforeLLM)await ctx.beforeLLM({node,input:prev,reference:ref,referenceSource,meta});
  abort(ctx.signal);
  let r,emptyResponseError;
  try{r=await root.WCLLM.request(ctx.llmSettings||{}, {...prompt,signal:ctx.signal,...(cfg.maxTokens!==undefined&&cfg.maxTokens!==''?{maxTokens:Number(cfg.maxTokens)}:{})});}
  catch(error){
   if(!error.partialResponse)throw error;
   r=error.partialResponse;emptyResponseError=error;
  }
  abort(ctx.signal);if(!emptyResponseError)checkedText(r.text);
  const candidates=slots.map(([, source])=>source).filter((source,index,all)=>all.findIndex(x=>x.meta.sourceId===source.meta.sourceId&&x.text===source.text)===index);
  const citations=shouldVerify?checkCitations(r.text,candidates,meta):
   card==='llm_redact'?null:citationReview(r.text,meta,()=>({status:'not-checked'}));
  const warnings=r.warnings||[];
  const result=asText(r.text,r.engine,{aiDraft:true,usage:r.usage,warnings:card==='llm_redact'&&prev?.citations?[...warnings,redactedCitationWarning]:warnings,...(shouldVerify||citations?.entries.length?{citations}:{}),...(r.complete!==undefined?{complete:r.complete}:{})});
  if(r.complete===false){
   const quality=card.startsWith('quality_');
   const error=emptyResponseError||Error((quality?'심사품질 검토 응답이 중간에 끝나':'이전 LLM의 미완료 결과가 생성되어')+' 후속 실행을 중단했습니다. 부분 결과를 확인하고 출력 토큰·입력 길이를 조정하여 다시 실행하세요.');
   error.code=quality?'INCOMPLETE_REVIEW':'INCOMPLETE_LLM';
   error.partialResult=withDocuments({
    ...result,...(emptyResponseError?{diagnosticOnly:true}:{}),
    warnings:[...new Set([...(prev?.warnings||[]),...(cfg.referenceSource?.warnings||[]),...result.warnings,error.message])]
   },prev,cfg.referenceSource?{extractedDocument:cfg.referenceSource}:null);
   throw error;
  }
  return result;
 }
 switch(card){
 case 'pdf_txt':case 'hwpx_txt':case 'docx_txt':{
  // Locally generated files contain rendered notices. Keep them separate on round-trip.
  if(prev.documentWarningsEmbedded&&prev.citations)return asText(s,prev.engine,{citations:prev.citations});
  if(prev.kiprisDocument){
   const source=await root.WCSources.extract(new File([prev.blob],prev.name,{type:'application/pdf'}),{type:'pdf',signal:ctx.signal});
   const digits=source.text.replace(/[\s-]/g,'');
   if(!digits.includes(prev.kiprisDocument.id)||(prev.kiprisDocument.serial&&!digits.includes(prev.kiprisDocument.serial))){
    throw Error('추출문에서 출원번호 또는 발송번호를 확인할 수 없습니다. 원문 PDF를 별도 저장해 대조하세요.');
   }
   return withDocuments(asText(source.text,source.engine,{warnings:source.warnings,complete:source.complete,coverage:source.coverage,pages:source.pages,evidence:[evidenceSource(source)]}),{extractedDocument:source});
  }
  const r=prev.extractedDocument||(card==='pdf_txt'?await root.WCPDF.extract(prev.blob,{allowNet:ctx.allowNet,signal:ctx.signal}):await root.WCDocuments.extract(prev.blob,{filename:prev.name||prev.filename||'input.'+prev.type,signal:ctx.signal}));
  abort(ctx.signal);checkedText(r.text);
  const source={...r,displayName:r.displayName||prev.name||prev.filename,sourceKind:r.sourceKind||prev.sourceKind||'user-file'};
  const evidence=evidenceSource(source);
  return withDocuments(asText(r.text,r.engine,{warnings:r.warnings||[],...(r.complete!==undefined?{complete:r.complete}:{}),...(r.coverage?{coverage:r.coverage}:{}),...(r.pages?{pages:r.pages}:{}),...(evidence?{evidence:[evidence]}:{})}),{extractedDocument:source});
 }
 case 'csv_txt':{const r=parseCSV(s);if(!r.length)throw Error('CSV가 비어 있습니다.');return asText(r.slice(1).map((row,i)=>`[행 ${i+1}] ${row.map((v,j)=>`${r[0][j]||'열 '+(j+1)}: ${v}`).join(' / ')}`).join('\n')||r[0].join(' / '),'CSV 파서');}
 case 'txt_pdf':checkedText(s);return withDocuments({type:'pdf',blob:await root.WCPDF.create(downloadText(prev),{signal:ctx.signal}),text:s,citations:prev.citations,engine:'내장 A4 PDF 제작기',documentWarningsEmbedded:true},prev);
 case 'txt_hwpx':checkedText(s);return withDocuments({type:'hwpx',blob:await root.WCDocuments.createHWPX(downloadText(prev),{signal:ctx.signal}),text:s,citations:prev.citations,engine:'내장 HWPX 제작기',documentWarningsEmbedded:true},prev);
 case 'txt_clean':{
  let text=s.replace(/\r\n?/g,'\n').split('\n').map(x=>x.replace(/[\t ]+$/g,'')).join('\n').trim();
  text=cfg.removeBlankLines?text.split('\n').filter(x=>x.trim()).join('\n'):text.replace(/\n{3,}/g,'\n\n');
  const citations=prev.citations&&carryCitations(text,meta,cleanedCitationPositions(s,text,prev.citations));
  return asText(text,'로컬 텍스트 정리',{citations});
 }
 case 'txt_bundle':{
  checkedText(s);const ref=checkedText(cfg.referenceText);
  const referenceLabel=cfg.referenceSource?.referenceEdited?'편집한 추출문':'원문';
  const header='검토 자료 꾸러미\n※ 문서명과 기준일은 사용자가 입력한 값이며, 발송일·적용 판본을 자동 확인한 결과가 아닙니다.\n\n[기준 문서]\n문서명: '+(cfg.documentLabel?.trim()||'기준 문서')+'\n판본 기준일: '+(cfg.documentDate||'미확인')+'\n--- 원문 시작 ---\n';
  const referenceHeader='\n--- 원문 끝 ---\n\n[보조 문서]\n문서명: '+(cfg.referenceLabel?.trim()||'보조 문서')+'\n판본 기준일: '+(cfg.referenceDate||'미확인')+'\n--- '+referenceLabel+' 시작 ---\n';
  const text=header+s+referenceHeader+ref+'\n--- '+referenceLabel+' 끝 ---';
  if(text.length>LIMITS.text)throw Error('자료 꾸러미 전체가 1,000,000자를 초과했습니다. 원문을 자르지 않았습니다. 문서 범위를 조정하세요.');
  const evidence=offsetEvidence(prev,header.length);
  const reference=referenceEvidence(ctx,node,cfg,ref,referenceSource);
  if(reference)evidence.push({...reference,start:header.length+s.length+referenceHeader.length});
  const citations=prev.citations&&carryCitations(text,meta,copiedCitationPositions(prev.citations.entries,0,s.length,[header.length]));
  return asText(text,'로컬 문서 꾸러미',{evidence,citations});
 }
 case 'txt_redact':{
  const result=redactText(s);
  if(prev?.citations)result.warnings.push(redactedCitationWarning);
  return result;
 }
 case 'txt_template':{
  checkedText(s);if(typeof cfg.template!=='string'||!cfg.template.includes('{{text}}'))throw Error('문서 틀에 {{text}}를 포함하세요.');
  const parts=cfg.template.split('{{text}}'),count=parts.length-1;
  if(cfg.template.length-count*8+count*s.length>LIMITS.text)throw Error('문서 틀 적용 결과가 텍스트 처리 한도를 초과합니다. 원문 반복 횟수를 줄이세요.');
  const text=parts.join(s);
  let citations;
  if(prev.citations){
   let offset=0;
   const offsets=parts.slice(0,-1).map(part=>{offset+=part.length+s.length;return offset-s.length;});
   citations=carryCitations(text,meta,copiedCitationPositions(prev.citations.entries,0,s.length,offsets));
  }
  return asText(text,'사용자 문서 틀',{evidence:offsetEvidence(prev,parts[0].length),citations});
 }
 case 'txt_stats':return wrapBody(prev,meta,'로컬 문자·줄 계산',`문서 분량\n\n글자 수 (공백 포함): ${Array.from(s).length.toLocaleString()}\n글자 수 (공백 제외): ${Array.from(s.replace(/\s/g,'')).length.toLocaleString()}\n어절 수: ${s.trim()?s.trim().split(/\s+/).length.toLocaleString():0}\n전체 줄 수: ${s.split(/\r?\n/).length.toLocaleString()}\n문단 수: ${s.trim()?s.trim().split(/\r?\n\s*\r?\n/).length.toLocaleString():0}\n\n--- 원문 ---\n`);
 case 'claims':return asText(extractClaims(s),'청구항 표기 추출 규칙');
 case 'review':return asText(review(s));
 case 'summary':{const ls=lines(s),prioritized=ls.filter(l=>/결정|기한|담당|요청|제출|해야|필요|미결|계획/.test(l));return asText('핵심 요약 (원문 문장 추출)\n'+[...new Set([ls[0],...prioritized,...ls].filter(Boolean))].slice(0,7).map(l=>'• '+l).join('\n'));}
 case 'tasks':{const ls=lines(s).filter(l=>/기한|담당|까지|제출|작성|취합|검토|요청|해야|후속|미결|회의/.test(l));return asText('후속 업무 후보 (원문 발췌)\n'+(ls.length?ls.map((l,i)=>`${i+1}. ${l}`).join('\n'):'명시적 후속 업무 표현 없음. 담당자가 원문을 확인하세요.')+'\n\n담당·기한이 명시되지 않은 항목은 별도 확인이 필요합니다.');}
 case 'report':return wrapBody(prev,meta,'규칙 기반 처리',
  '업무 검토 보고서 (초안)\n\n1. 검토 목적\n입력 자료의 핵심 내용과 후속 조치 확인\n\n2. 검토 내용\n',
  '\n\n3. 후속 조치\n담당자 확인 및 근거 검토 후 확정\n\n※ 자동 생성 서식 초안. 결재·발송 전 원문 검토 필요.');
 case 'complaint':return wrapBody(prev,meta,'규칙 기반 처리',
  '민원 검토 초안\n\n1. 접수 내용 (원문)\n',
  '\n\n2. 확인 사항\n• 담당 부서 및 처리 상태 확인\n• 관련 기준과 안내 절차 확인\n• 사실관계 및 회신 기한 확인\n\n3. 답변 서식\n귀하의 요청사항을 확인하고 관련 절차에 따라 검토하겠습니다. 구체적인 답변은 사실 확인 후 확정합니다.');
 case 'compare':{const ref=cfg.referenceText||cfg.reference||ctx.reference;if(!ref)throw Error('문서 줄 대조 카드에 참조 텍스트를 입력하세요.');const a=lines(s),b=lines(ref),aa=new Set(a),bb=new Set(b);return asText('문서 대조 (줄 단위)\n\n기준에만 있는 줄\n'+(a.filter(x=>!bb.has(x)).join('\n')||'없음')+'\n\n참조에만 있는 줄\n'+(b.filter(x=>!aa.has(x)).join('\n')||'없음'),'줄 단위 비교');}
 case 'gate':{if(typeof ctx.confirm!=='function')throw Error('검토 승인을 받을 수 없습니다.');const accepted=await withSignal(Promise.resolve(ctx.confirm(s,node,copyPayload(prev))),ctx.signal);abort(ctx.signal);if(accepted===false){const error=Error('사용자가 검토를 승인하지 않아 중단했습니다.');error.code='REVIEW_REJECTED';throw error;}return {...copyPayload(prev),engine:'사용자 검토 확인'};}
 case 'out_screen':case 'out_pdf':case 'out_txt':case 'out_csv':case 'out_hwpx':return {...prev,processor:prev.processor||prev.engine,engine:card==='out_screen'?'화면 출력':'출력 파일 준비',final:true};
 default:throw Error('분기·반복 카드는 전체 파이프라인 실행으로 처리하세요.');
 }
}
function chooseBranch(text,cfg){switch(cfg.operator){case 'contains':return text.includes(cfg.value);case 'notContains':return !text.includes(cfg.value);case 'equals':return text.trim()===cfg.value.trim();case 'notEmpty':return !!text.trim();default:throw Error('지원하지 않는 조건입니다.');}}
function itemSlices(text,cfg){
 const separator=cfg.separator==='line'?/\n/g:cfg.separator==='custom'?
  new RegExp(cfg.delimiter.replace(/[-/\\^$*+?.()|[\]{}]/g,'\\$&'),'g'):/\n\s*\n/g;
 const items=[];let start=0;
 const add=end=>{
  const part=text.slice(start,end),item=part.trim();
  if(item)items.push({text:item,start:start+part.length-part.trimStart().length});
 };
 for(const match of text.matchAll(separator)){add(match.index);start=match.index+match[0].length;}
 add(text.length);
 return items;
}
function splitItems(text,cfg){return itemSlices(text.replace(/\r\n?/g,'\n'),cfg).map(item=>item.text);}
function normalizedCitationEntries(text,entries){
 const breaks=text.matchAll(/\r(?=\n)/g);
 let next=breaks.next(),removed=0;
 const offset=at=>{
  while(!next.done&&next.value.index<at){removed++;next=breaks.next();}
  return at-removed;
 };
 return entries.map(entry=>({...entry,start:offset(entry.start),end:offset(entry.end)}));
}
function joined(results,engine){
 const sections=results.map(({label,result})=>({label,result,header:'['+label+']\n',body:result.text||'('+(WC.format[result.type]||result.type)+' 파일)'}));
 const text=sections.map(({header,body})=>header+body).join('\n\n');
 if(text.length>LIMITS.text)throw Error('분기·반복 결과의 전체 텍스트 한도를 초과했습니다. 항목 수를 줄이세요.');
 const combined=asText(text,engine,{warnings:results.flatMap(x=>x.result.warnings||[]),...(results.some(x=>x.result.complete===false)?{complete:false}:{})});
 let nextSection=0;
 for(const {label,result,header,body} of sections){
  const offset=nextSection+header.length;
  nextSection=offset+body.length+2;
  if(!result.citations)continue;
  const review=combined.citations??={entries:[],untracked:0};
  const {entries,untracked}=result.citations;
  const available=CITATION_TRACK_LIMIT-review.entries.length,route=citationContext(result);
  for(const entry of entries.slice(0,available)){
   const paths=entry.paths?.map(path=>label+' / '+path)||[label];
   review.entries.push({...entry,id:'cite-'+(++citationSerial),start:entry.start+offset,end:entry.end+offset,paths,routes:[...(entry.routes||[]),route]});
  }
  review.untracked+=untracked+Math.max(0,entries.length-available);
 }
 return withDocuments(combined,...results.map(x=>x.result));
}
let runSerial=0;
function newRunId(){return 'run-'+Date.now().toString(36)+'-'+(++runSerial).toString(36)+'-'+Math.random().toString(36).slice(2,10);}
async function digestText(text,signal){
 const sources=root.WCSources||(typeof require==='function'?require('./sources.js'):null);
 if(!sources?.digest)return null;
 const bytes=typeof TextEncoder==='function'?new TextEncoder().encode(String(text)):new Uint8Array(await new Blob([String(text)]).arrayBuffer());
 return sources.digest(bytes,signal);
}
async function directSource(text,kind,name,engine,signal,fallbackId){
 const contentDigest=await digestText(text,signal);
 return {sourceId:contentDigest?'source-'+kind+'-'+contentDigest:fallbackId,sourceKind:kind,displayName:name,engine,contentDigest:contentDigest||undefined,warnings:[],coverage:{scope:'all',status:'checked'}};
}
function classifyRunError(error,signal){return signal?.aborted||error.code==='REVIEW_REJECTED'?'cancelled':['INCOMPLETE_LLM','INCOMPLETE_REVIEW'].includes(error.code)?'partial':'failed';}
// Count real calls (including control cards), not unique card IDs.
function estimateOperations(nodes){
 if(validate(nodes).length)return null;
 function count(list){
  let total=0;
  for(const n of list){
   total++;const cfg=config(n);
   if(n.card==='branch'){
    if(cfg.mode==='condition')return null;
    for(const b of n.branches){const amount=count(b.steps);if(amount===null)return null;total+=amount;}
   }else if(n.card==='loop'){
    if(cfg.mode==='items')return null;
    const amount=count(n.children);if(amount===null)return null;total+=amount*Number(cfg.count);
   }
  }
  return total;
 }
 return count(nodes);
}
function createExecutionTrace(nodes,runId){
 return {runId,total:estimateOperations(nodes),completed:0,started:0,latest:new Map(),invocations:new Map(),activeExecutionId:null,last:null,failure:null};
}
function executionLocation(trace){
 return trace?(trace.failure||trace.invocations.get(trace.activeExecutionId)||trace.last):null;
}
function observeExecution(trace,event){
 if(!trace||event.runId!==trace.runId)return false;
 const open=e=>e&&['started','waiting-review'].includes(e.event);
 const prior=trace.invocations.get(event.executionId);
 if(prior&&!open(prior)&&open(event))return false;
 if(event.event!=='skipped'){
  trace.invocations.set(event.executionId,event);trace.last=event;
  if(!trace.failure&&(['failed','cancelled'].includes(event.event)||(event.event==='partial'&&!event.completedOperation)))trace.failure=event;
 }
 trace.latest.set(event.nodeId,event);
 trace.completed=event.completedOperations;trace.started=event.startedOperations;
 trace.activeExecutionId=[...trace.invocations.values()].reverse().find(open)?.executionId||null;
 return true;
}
function executionProgress(trace){
 if(!trace?.total)return null;
 return Math.floor(100*trace.completed/trace.total);
}
async function execute(nodes,ctx={}){
 ctx={...ctx,variables:new Map()};
 const errors=validate(nodes,{allowMissingSources:typeof ctx.beforeNode==='function'});if(errors.length){const e=Error(errors[0].msg);e.validation=errors;throw e;}
 if(WC.hasDemoSources(nodes)&&ctx.reference)throw Error('가상 연습에 별도 참조 자료를 섞을 수 없습니다. 실제 업무로 전환하세요.');
 abort(ctx.signal);let executions=0,completedOperations=0,invocations=0,observedPartial=false;const outputs=[],runId=ctx.runId||newRunId(),knownTotalOperations=estimateOperations(nodes);
 const call=async(name,...args)=>{if(typeof ctx[name]==='function')await ctx[name](...args);};
 const invocation=(n,branchPath,iterationPath,parentExecutionId)=>({runId,executionId:runId+'-op-'+(++invocations),nodeId:n.id,branchPath:branchPath.slice(),iterationPath:iterationPath.map(x=>({...x})),...(parentExecutionId?{parentExecutionId}:{}),started:Date.now()});
 const emit=async(n,status,value,path,meta)=>{
  const event={running:'started',waiting:'waiting-review',done:'completed',error:'failed',stopped:'cancelled',partial:'partial',skipped:'skipped'}[status];
  const {started,...id}=meta;
  await call('onExecution',{...id,event:status==='done'&&value?.complete===false?'partial':event,path,at:new Date().toISOString(),elapsedMs:Date.now()-started,completedOperations,startedOperations:executions,completedOperation:status==='done',...(knownTotalOperations===null?{}:{knownTotalOperations})});
  await call('onNode',n,status,value,path,id);
 };
 async function skip(list,path,branches,iterations,parent){
  for(const n of list){abort(ctx.signal);const m=invocation(n,branches,iterations,parent);await emit(n,'skipped',null,path,m);
   if(n.card==='branch')for(const b of n.branches)await skip(b.steps,path+' / '+b.name,[...branches,b.id],iterations,m.executionId);
   if(n.card==='loop')await skip(n.children,path+' / 반복',branches,iterations,m.executionId);}
 }
 async function walk(list,input,path,branches=[],iterations=[],parent){
  let prev=copyPayload(input);
  for(const n of list){
   abort(ctx.signal);
   if(executions>=LIMITS.executions)throw Error(`실행 한도 ${LIMITS.executions}회에 도달했습니다. 반복·분기 수를 줄이세요.`);
   const meta=invocation(n,branches,iterations,parent);let reference=null;
   executions++;
   try{
    await emit(n,'running',null,path,meta);await call('onProgress',{executions,node:n,path,runId,executionId:meta.executionId,completedOperations});
    await call('beforeNode',n);
    abort(ctx.signal);
    const cfg=config(n);let result;
    if(cfg.referenceSource)reference={extractedDocument:cfg.referenceSource};
    else {const ref=cfg.referenceText||cfg.reference||((byId[n.card].llm||n.card==='compare')?ctx.reference:'');
     if(typeof ref==='string'&&ref.trim())reference={extractedDocument:await directSource(ref,WC.hasDemoSources(nodes)?'demo':'user-text',cfg.referenceLabel||'보조 직접 입력','보조 텍스트',ctx.signal,meta.executionId+'-reference')};}
    abort(ctx.signal);
    if(n.card==='branch'){
     const selected=cfg.mode==='condition'?(chooseBranch(prev.text,cfg)?0:1):null,results=[];
     for(let i=0;i<n.branches.length;i++){
      const b=n.branches[i],branchPath=path+' / '+b.name;
      if(selected!==null&&i!==selected){await skip(b.steps,branchPath,[...branches,b.id],iterations,meta.executionId);continue;}
      results.push({label:b.name,result:await walk(b.steps,copyPayload(prev),branchPath,[...branches,b.id],iterations,meta.executionId)});
     }
     result=joined(results,cfg.mode==='condition'?'조건 분기':'전체 분기');
    }else if(n.card==='loop'){
     const count=Number(cfg.count),byItem=cfg.mode==='items';
     const items=byItem?itemSlices(prev.text.replace(/\r\n?/g,'\n'),cfg):Array.from({length:count},()=>null);
     if(!items.length)throw Error('반복할 텍스트 항목이 없습니다. 구분 방식과 입력을 확인하세요.');
     if(items.length>Number(cfg.maxItems)&&cfg.mode==='items')throw Error(`반복 항목 ${items.length}개가 설정 한도 ${cfg.maxItems}개를 초과했습니다. 입력을 나누거나 한도를 조정하세요.`);
     if(items.length>LIMITS.iterations)throw Error(`최대 ${LIMITS.iterations}회까지 반복할 수 있습니다.`);
     let carry=copyPayload(prev);const results=[];
     const normalized=byItem&&prev.citations?normalizedCitationEntries(prev.text,prev.citations.entries):null;
     for(let i=0;i<items.length;i++){
      abort(ctx.signal);const label=`${cfg.mode==='items'?'항목':'반복'} ${i+1} / ${items.length}`;
      const item=items[i],inherited=byItem?prev:carry,text=byItem?item.text:carry.text||'';
      const iterationPath=[...iterations,{nodeId:n.id,index:i+1,total:items.length}];
      const citations=normalized?carryCitations(text,{...meta,iterationPath},
       copiedCitationPositions(normalized,item.start,item.start+text.length,[-item.start])):inherited.citations;
      const input=withDocuments(asText(text,byItem?'반복 항목':carry.engine||'이전 반복 결과',{
       citations,evidence:byItem?undefined:carry.evidence,runId:inherited.runId,
       warnings:inherited.warnings||[],...(inherited.complete===false?{complete:false}:{})
      }),inherited);
      const r=await walk(n.children,input,path+' / '+label,branches,iterationPath,meta.executionId);results.push({label,result:r});carry=r;
     }
     result=cfg.mode==='repeat'?withDocuments(asText(carry.text||'',`횟수 반복 ${items.length}회`,{warnings:results.flatMap(x=>x.result.warnings||[]),...(carry.citations?{citations:carry.citations}:{}),...(carry.evidence?{evidence:carry.evidence}:{}),...(results.some(x=>x.result.complete===false)?{complete:false}:{})}),...results.map(x=>x.result)):joined(results,`항목별 반복 ${items.length}건`);
    }else{
     if(n.card==='gate'){
      await emit(n,'waiting',prev,path,meta);
      abort(ctx.signal);
     }
     result=await withSignal(run(n.card,prev,ctx,n,reference,meta),ctx.signal);
     if(byId[n.card].cat==='입력'&&!documentSources(result).length&&typeof result.text==='string'){
      const kind=result.sourceKind||(cfg.sourceMode==='sample'||cfg.demoRecipe?'demo':'user-text');
      const source=await directSource(result.text,kind,kind==='demo'?'가상 연습 자료':'직접 입력',result.engine,ctx.signal,meta.executionId+'-source');
      const evidence=evidenceSource({text:result.text},source);
      result=withDocuments({...result,evidence:evidence?[evidence]:[]},{extractedDocument:source});
     }else if(byId[n.card].cat==='입력'&&result.extractedDocument){
      const evidence=evidenceSource(result.extractedDocument);
      result={...result,evidence:evidence?[evidence]:[]};
     }
    }
    abort(ctx.signal);
    if(result?.text!==undefined&&typeof result.text!=='string')throw Error('카드가 올바른 텍스트 결과를 반환하지 않았습니다.');
    if(result?.text?.length>LIMITS.text)throw Error('카드 결과의 텍스트 처리 한도를 초과했습니다.');
    const inheritedWarnings=Array.isArray(prev?.warnings)?prev.warnings:[];
    const newWarnings=Array.isArray(result?.warnings)?result.warnings:[];
    if(inheritedWarnings.length||newWarnings.length)result={...result,warnings:[...new Set([...inheritedWarnings,...newWarnings])]};
    if(prev?.complete===false)result={...result,complete:false};
    if(!byId[n.card].llm&&n.card!=='txt_redact'&&n.card!=='branch'&&n.card!=='loop'){
     if(!result.evidence&&prev?.evidence&&result.text===prev.text)result.evidence=prev.evidence;
     if(!result.citations&&prev?.citations&&typeof result.text==='string'){
      result.citations=carryCitations(result.text,meta);
     }
    }
    if(reference){
     result={...result,warnings:[...new Set([...(result.warnings||[]),...(reference.extractedDocument.warnings||[])])]};
     if(reference.extractedDocument.complete===false)result.complete=false;
    }
    result=withDocuments(result,prev,reference);
    if(!result.coverage&&prev?.coverage)result.coverage=JSON.parse(JSON.stringify(prev.coverage));
    if(documentSources(result).some(d=>d.complete===false||d.coverage?.pagesNeedingReview?.length))result.complete=false;
    observedPartial ||= result.complete===false;
    result={...result,runId,executionId:meta.executionId,branchPath:meta.branchPath,iterationPath:meta.iterationPath};
    prev=result;completedOperations++;await emit(n,'done',result,path,meta);abort(ctx.signal);
    if(byId[n.card].cat==='출력'){
     const entry={node:n,result,path,runId,executionId:meta.executionId};await call('onOutput',n,result,path,entry);outputs.push(entry);
    }
   }catch(e){
    const status=classifyRunError(e,ctx.signal);
    e.nodeId=e.nodeId||n.id;e.path=e.path||path;e.runId=runId;e.runStatus=status;
    if(!e.executionId){
     e.executionId=meta.executionId;
     if(e.partialResult)e.partialResult={...withDocuments(e.partialResult,prev,reference),runId,executionId:meta.executionId,branchPath:meta.branchPath,iterationPath:meta.iterationPath};
    }
    await emit(n,status==='cancelled'?'stopped':status==='partial'?'partial':'error',e,path,meta);throw e;
   }
  }
  return prev;
 }
 const result=await walk(nodes,null,'작업');return {result,outputs,executions,runId,status:observedPartial?'partial':'completed',completedOperations};
}
const api={LIMITS,validate,run,execute,flatten,parseCSV,extractClaims,review,splitItems,documentMeta,documentSources,downloadText,checkCitations,citationSummary,citationLines,visibleCitations,evidenceLocations,newRunId,digestText,classifyRunError,estimateOperations,createExecutionTrace,observeExecution,executionLocation,executionProgress};root.WCEngine=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
