/* WorkCraft IV: spatial sketchbook and accessible structured pipeline editor. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const {cards,byId,recipes,samples,format} = WC;
  const STATE_KEY = 'workcraft.pipeline.v3', SETTINGS_KEY = 'workcraft.llm.v3', KEY_KEY = 'workcraft.apiKey.v3';
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const image = (name,alt='') => '<img src="assets/'+esc(name)+'.webp" alt="'+esc(alt)+'" draggable="false">';
  const sprite = c => '<span class="studio-sprite sprite-'+({입력:'input',변환:'transform',LLM:'ai',심사품질:'review',제어:c.id==='gate'?'review':'branch',출력:'output',명령:'review'}[c.cat]||'transform')+'" aria-hidden="true"></span>';
  // Text remains visible if decorative sticker or WebP assets fail to load.
  const roleBadge=(c,cls='')=>'<span class="wc-role-label '+cls+'">'+esc(WC.roleLabels[c.role])+'</span>';
  const roleMode=c=>c.domain==='quality'?'심사품질 · '+c.processing:c.processing;
  const filterLabel=c=>({LLM:'AI 일반',심사품질:'AI 심사품질',명령:'로컬 처리'}[c]||c);
  const freshSketchbook = () => ({camera:{x:60,y:60,zoom:1},frames:[],snap:true});
  const readJSON = key => {try { return JSON.parse(localStorage.getItem(key)||'null'); } catch { return null; }};
  const storage = {saved:[],count:0,allowNet:false};
  let settings = {...WCLLM.DEFAULTS};
  try {
    const stored = readJSON(SETTINGS_KEY);
    settings = WCLLM.normalizeSettings(stored ? {...WCLLM.INSTITUTION, ...stored} : {});
    if (stored && settings.rememberKey) {
      const rawKey = localStorage.getItem(KEY_KEY) || '';
      const savedKey = readJSON(KEY_KEY);
      settings.apiKey = savedKey?.baseUrl === settings.baseUrl ? savedKey.key :
        stored.credentialFormat === 2 ? '' : rawKey;
    }
    else localStorage.removeItem(KEY_KEY);
  } catch { settings = {...WCLLM.DEFAULTS}; }
  let steps=[], title='새 작업', selected=null, target=null, filter='전체', compatibleOnly=false, activeRecipe=null, sampleKey=null;
  let sketchbook=freshSketchbook(), board=null, viewMode='canvas', autoFit=true, pendingCanvasPoint=null;
  let running=false, controller=null, pendingApproval=null, currentResult=null, view='result', logs=[], vault=[], executions=0, runText='실행 대기';
  const MIB=1024*1024;
  const RUN_LIMIT=30, RESULT_LIMIT=200, RESULT_BYTES=96*MIB, SOURCE_BYTES=64*MIB, DRAFT_BYTES=24*MIB;
  const downloadURLs=new Map(),resultDownloads=new Map();
  let workId=0,workSerial=0,packageController=null;
  let redoStack=[],inputFlow=null,outputFlow=null,drawerTrigger=null,geometryBefore=null;
  let cardActions=null,fullscreenPending=false;
  const referenceCards=new Set(['claim_chart','claim_diff','txt_bundle','llm_compare','compare','llm_review']);
  const isReferenceCard=n=>byId[n.card].cat==='심사품질'||referenceCards.has(n.card);
  const referenceRequired=n=>['claim_chart','claim_diff','txt_bundle','llm_compare','compare'].includes(n.card);
  const runNames={preparing:'실행 준비',running:'실행 중','waiting-review':'검토 대기',completed:'실행 완료',partial:'부분 결과',failed:'실행 실패',cancelled:'실행 중단'};
  let runRecords=[],currentRun=null,executionClock=null;
  const executionNames={started:'실행 중','waiting-review':'검토 대기',completed:'완료',partial:'부분 결과',failed:'실패',cancelled:'중단',skipped:'건너뜀'};
  let files=new Map(), fileRecords=new Map(), referenceRecords=new Map(), referenceLoads=new Map(), sourcePreviewURL=null, pdfViewerController=null, pdfReadiness=null, fileTarget=null, referenceTarget=null, drag=null, undoStack=[], serial=0, toastTimer, persistTimer, previewURL=null, testController=null;
  const allNodes = () => WCEngine.flatten(steps);
  const findNode = id => allNodes().find(n=>n.id===id);
  const hasQuality = () => WC.hasQualitySources(steps);
  const sourceOptions = () => ({sampleKey,hasFile:id=>files.has(id)});
  const isPractice = () => WC.isPracticeSources(steps,sourceOptions());
  const currentDesign = (name=title) => ({name,steps,sample:sampleKey,sketchbook,sourceContext:'work'});
  const suffix = {zip:'zip',xlsx:'xlsx',text:'txt',pdf:'pdf',hwpx:'hwpx',docx:'docx',csv:'csv'};
  const sourceStates={selected:'파일 선택됨 · 읽기 필요',checking:'검사 중 · 내용 읽는 중',ready:'내용 준비', 'review-required':'확인 필요',failed:'읽기 실패'};
  const sourceStateLabel=status=>sourceStates[status]||'파일 선택됨';
  const sourceReady=record=>['ready','review-required'].includes(record?.status);
  const referenceOrigin=source=>source?.referenceEdited?'첨부 추출문을 편집한 내용 · 원본의 추출 범위와 경고 유지':source?'첨부 파일에서 읽은 내용 · 아래에서 원본과 추출문 확인':'';
  const hasPendingSources=()=>[...fileRecords.values(),...referenceRecords.values()].some(r=>r.status==='checking');
  function snapshotSourceRecord(record){return {...record,controller:null,...(['checking','selected'].includes(record.status)?{status:'failed',error:'중단된 파일입니다. 다시 읽기를 눌러 확인하세요.',data:null}:{})};}
  function snapshotSourceRecords(records){return new Map([...records].map(([id,record])=>[id,snapshotSourceRecord(record)]));}
  function cancelSourceRecord(record){if(record?.controller){record.controller.abort();record.controller=null;if(record.status==='checking'){record.status='failed';record.error='문서 읽기를 중단했습니다. 다시 읽거나 파일을 바꾸세요.';record.data=null;}}}
  function abortSourceReads(){for(const r of [...fileRecords.values(),...referenceRecords.values()])cancelSourceRecord(r);referenceLoads.clear();}
  function removeSourceRecords(id){cancelSourceRecord(fileRecords.get(id));cancelSourceRecord(referenceRecords.get(id));fileRecords.delete(id);referenceRecords.delete(id);referenceLoads.delete(id);}
  function releaseSourcePreview(){if(sourcePreviewURL){URL.revokeObjectURL(sourcePreviewURL);sourcePreviewURL=null;}}
  function parsePages(value){
    if(!value.trim())return undefined;
    const result=new Set();for(const part of value.split(',')){const match=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!match)throw Error('쪽 범위는 1-3,5 형식으로 입력하세요. 비우면 전체 쪽을 읽습니다.');const first=Number(match[1]),last=Number(match[2]||match[1]);if(first<1||last<first||last>500)throw Error('PDF 쪽 범위는 1~500 사이의 오름차순 범위여야 합니다.');for(let i=first;i<=last;i++)result.add(i);}return [...result].sort((a,b)=>a-b);
  }
  function coverageSummary(data){
    if(!data)return '';
    const coverage=data.coverage;
    if(!coverage?.totalPages)return (data.text?.length||0).toLocaleString()+'자'+(data.csv?' · CSV '+data.csv.rows+'행 / '+data.csv.columns+'열':'')+' · '+data.engine;
    return '전체 '+coverage.totalPages+'쪽 · 요청 '+(coverage.requestedPages?.length||0)+'쪽 · 처리 '+(coverage.processedPages?.length||0)+'쪽 · 텍스트 확인 '+(coverage.pagesWithText||0)+'쪽 · 확인 필요 '+(coverage.pagesNeedingReview||[]).length+'쪽'+(coverage.excludedPages?.length?' · 선택 제외 '+coverage.excludedPages.join(', ')+'쪽':'')+' · '+(data.text?.length||0).toLocaleString()+'자';
  }
  function sourceControls(record,reference=false){
    if(!record)return '';
    const prefix=reference?'reference':'source',textType=/\.(txt|md|csv)$/i.test(record.file.name),pdfType=/\.pdf$/i.test(record.file.name),data=record.data;
    const usable=sourceReady(record);
    return '<section class="source-input-details"><p id="'+prefix+'InputStatus" class="source-input-status '+(record.status==='failed'?'danger':'')+'" data-state="'+record.status+'" role="status">'+esc(sourceStateLabel(record.status))+'</p><div class="source-kind-tags"><span>실제 자료</span><span>내 PC에서 추출</span></div><p class="help-text">'+esc(record.file.name)+' · '+record.file.size.toLocaleString()+' bytes'+(data?.encoding?' · '+esc(data.encoding):'')+'</p>'+
      (data?'<p id="'+prefix+'Coverage" class="source-coverage">'+esc(coverageSummary(data))+'</p>':'')+
      '<p id="'+prefix+'ReadError" class="warning" '+(record.error?'':'hidden')+'>'+esc(record.error)+'</p>'+
      (reference&&record.previous?.text&&!usable?'<p class="help-text">보조 원문 칸에는 이전 실제 자료가 보존되어 있습니다. 선택한 새 파일이 준비되기 전에는 실행되지 않습니다.</p>':'')+
      (data?.warnings?.length?'<div class="warning">'+data.warnings.map(esc).join('<br>')+'</div>':'')+
      (textType&&usable?'<p class="help-text">선택한 인코딩으로 읽은 내용 · '+Math.min(data.text.length,300)+'자 미리보기</p><pre class="source-text-snippet">'+esc(data.text.slice(0,300))+(data.text.length>300?'…':'')+'</pre>':'')+
      (textType?'<label for="'+prefix+'Encoding">텍스트 인코딩 · 선택 후 다시 읽기</label><select id="'+prefix+'Encoding" '+(running?'disabled':'')+'>'+[['utf-8','UTF-8 (기본)'],['utf-16le','UTF-16 LE'],['utf-16be','UTF-16 BE'],['euc-kr','EUC-KR / CP949']].map(([v,t])=>'<option value="'+v+'" '+(record.options.encoding===v?'selected':'')+'>'+t+'</option>').join('')+'</select>':'')+
      (pdfType?'<label for="'+prefix+'Pages">PDF 요청 쪽 · 비우면 전체</label><input id="'+prefix+'Pages" value="'+esc(record.pageText||'')+'" placeholder="예: 1-3,5" maxlength="2000" '+(running?'disabled':'')+'><p class="help-text">직접 제외한 쪽과 텍스트 미검출 쪽을 구분해 결과에 남깁니다. OCR은 지원하지 않습니다.</p>':'')+
      '<div class="actions"><button id="'+(reference?'retryReference':'retrySource')+'" class="quiet" '+(running||record.status==='checking'?'disabled':'')+'>다시 읽기</button><button id="'+prefix+'Preview" class="quiet" '+(!data||running?'disabled':'')+'>원문·추출 내용 확인</button></div>'+
      (reference?'<p class="help-text">다시 읽기에 성공하면 원문 칸을 새 추출문으로 채웁니다.</p>':'')+
      (reference&&(record.previous?.text||record.previous?.record)&&record.status==='failed'?'<button id="restoreReference" class="quiet" '+(running?'disabled':'')+'>이전 보조자료로 돌아가기</button>':'')+
      (!usable&&record.status!=='checking'?'<p class="help-text">내용을 읽기 전에는 실행되지 않습니다. 다른 인코딩으로 다시 읽거나 파일을 바꾸세요.</p>':'')+'</section>';
  }
  function markSourceOptionsChanged(record,prefix){
    cancelSourceRecord(record);record.data=null;record.attempt=Symbol('options-changed');for(const [id,r] of referenceLoads)if(r===record)referenceLoads.delete(id);record.status='selected';record.error='추출 설정이 변경되었습니다. 다시 읽기를 눌러 적용하세요.';
    const status=$(prefix+'InputStatus');if(status){status.dataset.state='selected';status.textContent=sourceStateLabel('selected');status.classList.remove('danger');}
    const error=$(prefix+'ReadError');if(error){error.textContent=record.error;error.hidden=false;}
    const retry=$(prefix==='reference'?'retryReference':'retrySource');if(retry)retry.disabled=false;
    const panel=status?.closest('.source-input-details');panel?.querySelector('.source-text-snippet')?.remove();if($(prefix+'Coverage'))$(prefix+'Coverage').textContent='변경한 설정으로 다시 읽어야 범위를 확인할 수 있습니다.';if($(prefix+'Preview'))$(prefix+'Preview').disabled=true;
    resetRun();renderTrack();renderMonitor();
  }
  function removeReference(node){
    if(running||!referenceRecords.has(node.id))return;
    remember();cancelSourceRecord(referenceRecords.get(node.id));referenceRecords.delete(node.id);referenceLoads.delete(node.id);
    if(referenceTarget===node.id)referenceTarget=null;
    delete node.config.referenceSource;delete node.config.reference;node.config.referenceText='';
    resetRun();renderAll();scheduleSave();toast('보조 첨부와 입력 내용이 지워졌습니다. 새 보조 원문을 직접 입력하거나 파일을 선택하세요.');
  }
  function bindSourceControls(record,id,reference=false){
    if(!record)return;const prefix=reference?'reference':'source';
    if($(prefix+'Encoding'))$(prefix+'Encoding').onchange=e=>{record.options={...record.options,encoding:e.target.value};markSourceOptionsChanged(record,prefix);};
    if($(prefix+'Pages'))$(prefix+'Pages').oninput=e=>{record.pageText=e.target.value;markSourceOptionsChanged(record,prefix);};
    if($(reference?'retryReference':'retrySource'))$(reference?'retryReference':'retrySource').onclick=()=>readSourceRecord(id,record,reference);
    if($(prefix+'Preview'))$(prefix+'Preview').onclick=()=>showSourcePreview(record);
    if(reference&&$('restoreReference'))$('restoreReference').onclick=()=>{if(running||!record.previous)return;const node=findNode(id);if(!node)return;remember();cancelSourceRecord(record);referenceLoads.delete(id);node.config.referenceText=record.previous.text;if(record.previous.metadata)node.config.referenceSource=record.previous.metadata;else delete node.config.referenceSource;if(record.previous.record)referenceRecords.set(id,{...record.previous.record,controller:null});else referenceRecords.delete(id);resetRun();renderAll();scheduleSave();toast('이전 실제 보조자료로 돌아갔습니다. 실행 전에 자료 목록을 다시 확인하세요.');};
  }
  function showSourcePreview(record,location){
    if(!record?.data)return;releaseSourcePreview();const data=record.data,pages=data.pages||[],text=data.text||'';
    const passage=location&&WCEngine.evidenceLocations(data).find(item=>item.paragraph===location.paragraph&&item.page===location.page&&item.part===location.part);
    dialog('<h2 id="dialogTitle">원문과 추출 내용 확인</h2><p>'+esc(record.file.name)+' · '+esc(sourceStateLabel(record.status))+'</p><p id="sourcePreviewCoverage">'+esc(coverageSummary(data))+'</p><p>추출기: '+esc(data.engine)+(data.engineVersion?' · '+esc(data.engineVersion):'')+'</p><button class="quiet" id="sourceOriginalDownload">원본 파일 그대로 받기</button>'+
      (/\.pdf$/i.test(record.file.name)?'<button class="quiet" id="sourceOriginalPreview">원본 PDF 보기</button><div id="sourceOriginalFrame"></div>':'<p class="help-text">원본 서식은 원본 파일에서 확인하세요. 아래는 읽어 낸 텍스트입니다.</p>')+
      (data.warnings?.length?'<div class="warning">'+data.warnings.map(esc).join('<br>')+'</div>':'')+
      (pages.length?'<details open><summary>쪽별 추출 상태</summary><table class="source-page-table"><thead><tr><th>쪽</th><th>상태</th><th>문자 수</th></tr></thead><tbody>'+pages.map(p=>'<tr><td>'+esc(p.pageNumber)+'</td><td>'+esc({'text-found':'텍스트 확인','no-text-found':'텍스트 미검출 · 원문 확인 필요','extraction-error':'추출 오류'}[p.status]||p.status)+'</td><td>'+esc(p.textChars)+'</td></tr>').join('')+'</tbody></table></details>':'')+
      (passage?'<h3>인용 위치 · '+(location.page?esc(location.page)+'쪽 · ':'')+(location.part?esc(location.part)+' · ':'')+'추출 문단 '+esc(location.paragraph)+'</h3><pre id="citationPassage" class="preview-text">'+esc(passage.text.slice(0,40000))+'</pre>':'')+
      '<h3>추출된 텍스트</h3><pre id="sourceExtractedText" class="preview-text">'+esc(text.slice(0,40000))+(text.length>40000?'\n\n… 미리보기는 40,000자까지입니다. 전체 텍스트는 TXT 출력으로 확인하세요.':'')+'</pre><p class="help-text">텍스트가 있어도 그림·표 모양·읽기 순서 전체 보존을 보증하지 않습니다. 확인 후에도 누락 범위와 경고는 유지됩니다.</p><div class="close-row"><button class="primary" data-close>닫기</button></div>');
    $('sourceOriginalDownload').onclick=()=>download(record.file,record.file.name);
    if($('sourceOriginalPreview'))$('sourceOriginalPreview').onclick=()=>{releaseSourcePreview();sourcePreviewURL=URL.createObjectURL(new Blob([record.file],{type:'application/pdf'}));const frame=document.createElement('iframe');frame.title='선택한 원본 PDF';frame.src=sourcePreviewURL+(location?.page?'#page='+location.page:'');frame.className='source-pdf-preview';$('sourceOriginalFrame').replaceChildren(frame);};
  }
  async function readSourceRecord(id,record,reference=false){
    if(running)return;const node=findNode(id),records=reference?referenceRecords:fileRecords;if(!node||records.get(id)!==record)return;
    if(record.status!=='checking'&&[...fileRecords.values(),...referenceRecords.values()].filter(item=>item.status==='checking').length>=4){
      record.status='selected';record.error='동시 문서 읽기 한도(4개)입니다. 읽기가 끝나면 다시 읽으세요.';renderAll();return;
    }
    cancelSourceRecord(record);const attempt=Symbol('source-read');record.attempt=attempt;record.controller=new AbortController();record.status='checking';record.error='';record.data=null;
    if(reference)referenceLoads.set(id,record);resetRun();renderAll();
    const stillCurrent=()=>records.get(id)===record&&record.attempt===attempt&&findNode(id)===node&&!signal.aborted;
    const signal=record.controller.signal;
    try{
      const pages=/\.pdf$/i.test(record.file.name)?parsePages(record.pageText||''):undefined;
      record.options={...record.options,pages};
      const data=!reference&&node.card==='in_excel'?await WCPatent.excel(record.file,node.config,signal):await WCSources.extract(record.file,{...record.options,...(!reference?{type:byId[node.card].output}:{}),allowNet:storage.allowNet,signal});
      if(!stillCurrent()||running||signal.aborted)return;
      record.data=data;
      let text=data.text;
      if(reference){
        const warnings=data.warnings||[];
        if(warnings.length)text='[보조 문서 추출 안내 · 원문 아님]\n'+warnings.map(w=>'- '+w).join('\n')+'\n\n[추출된 원문]\n'+text;
        if(text.length>1000000)throw Error('추출 안내를 포함한 참조 문서가 1,000,000자를 넘습니다. 원문을 자르지 않았습니다.');
      }
      if(sourceBytes()+(reference&&text!==data.text ? 2*text.length : 0)>SOURCE_BYTES){
        WCSources.clearCache();throw Error('원문과 추출 내용의 보관 한도(64 MiB)를 초과했습니다. 자료를 정리하거나 범위를 줄여 다시 읽으세요.');
      }
      if(reference){
        record.originalText=text.replace(/\r\n?/g,'\n');
        node.config.referenceText=record.originalText;node.config.referenceSource=WCEngine.documentMeta(data);
        delete record.previous;
      }
      record.status=data.complete===false||data.warnings?.length?'review-required':'ready';
      trimUndo();
      toast(record.file.name+' · '+sourceStateLabel(record.status));scheduleSave();
    }catch(error){
      if(records.get(id)!==record||record.attempt!==attempt||findNode(id)!==node)return;
      record.status='failed';record.error=error.name==='AbortError'?'문서 읽기를 중단했습니다. 다시 읽거나 파일을 바꾸세요.':error.message;record.data=error.extraction||null;
      if(sourceBytes()>SOURCE_BYTES)record.data=null;
      trimUndo();toast(record.error);
    }finally{
      if(reference&&referenceLoads.get(id)===record&&record.attempt===attempt)referenceLoads.delete(id);
      if(records.get(id)===record&&record.attempt===attempt){record.controller=null;renderAll();}
    }
  }
  async function attachReference(id,file){
    const node=findNode(id);if(!file||running||!node||!canAttach(file,id,true))return;remember();transitionFromPractice();const old=referenceRecords.get(id);
    const previous={text:node.config.referenceText||'',metadata:node.config.referenceSource,record:old?{...snapshotSourceRecord(old),previous:undefined}:null};cancelSourceRecord(old);
    const record={file,status:'selected',options:{encoding:'utf-8'},pageText:'',data:null,error:'',previous,originalText:old?.originalText};referenceRecords.set(id,record);trimUndo();
    resetRun();renderAll();return readSourceRecord(id,record,true);
  }
  function updatePDFReadiness(){
    if(!WCPDF.readiness)return;const key=String(storage.allowNet);if(pdfReadiness?.key===key)return;
    pdfReadiness={key,message:'PDF 처리 환경 확인 중…'};
    WCPDF.readiness({allowNet:storage.allowNet}).then(result=>{if(pdfReadiness?.key!==key)return;pdfReadiness={...result,key};if($('pdfReadiness'))$('pdfReadiness').textContent=result.message;}).catch(error=>{if(pdfReadiness?.key!==key)return;pdfReadiness={key,ready:false,message:error.message};if($('pdfReadiness'))$('pdfReadiness').textContent=error.message;});
  }
  function toast(message) {
    const node=$('toast');
    node.textContent=message;
    if(node.showPopover&&!node.matches(':popover-open'))node.showPopover();
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>{node.classList.remove('show');node.hidePopover?.();},4500);
  }
  let ordinary=null,lessonUI;
  function saveLocal(designs=storage.saved) {
    clearTimeout(persistTimer);persistTimer=null;
    try {
      localStorage.setItem(STATE_KEY,JSON.stringify({saved:designs.map(WCDesigns.sanitizeDesign),count:storage.count,allowNet:storage.allowNet,
        last:ordinary?.design||WCDesigns.sanitizeDesign(currentDesign())}));
      $('saveState').hidden=true;
      return true;
    } catch { $('saveState').hidden=false;return false; }
  }
  function scheduleSave() {clearTimeout(persistTimer);persistTimer=setTimeout(saveLocal,250);}
  function saveSettings(next) {
    settings=WCLLM.normalizeSettings(next);
    const publicSettings={...settings,apiKey:''};
    try {
      localStorage.removeItem(KEY_KEY);
      localStorage.setItem(SETTINGS_KEY,JSON.stringify({...publicSettings,credentialFormat:2}));
      if(settings.rememberKey && settings.apiKey) localStorage.setItem(KEY_KEY,JSON.stringify({baseUrl:settings.baseUrl,key:settings.apiKey}));
    } catch {toast('설정은 현재 창에 적용했습니다. 브라우저에 저장하지 못했습니다.');}
    renderHeader();renderPrivacy();
  }
  function snapshotNodes(list) {
    return list.map(n=>({id:n.id,card:n.card,config:{...n.config},...(n.position?{position:{...n.position}}:{}),
      ...(n.branches?{branches:n.branches.map(b=>({id:b.id,name:b.name,steps:snapshotNodes(b.steps)}))}:{}),
      ...(n.children?{children:snapshotNodes(n.children)}:{})}));
  }
  function sourceBytes(includeUndo=false) {
    const seen=new Set();
    let size=0;
    function add(value, bytes) {
      if(value==null||seen.has(value))return;
      seen.add(value);size+=bytes;
    }
    function record(r) {
      if(!r||seen.has(r))return;
      add(r,0);
      add(r.file,r.file.size||0);
      add(r.originalText,2*(r.originalText?.length||0));
      add(r.previous?.text,2*(r.previous?.text?.length||0));
      record(r.previous?.record);
      if(!r.data||seen.has(r.data))return;
      add(r.data,0);
      for(const text of [r.data.text,...(r.data.pages||[]).map(page=>page.text),...(r.data.segments||[]).map(part=>part.text)])add(text,2*(text?.length||0));
    }
    for(const state of [{steps,fileRecords,referenceRecords},...(includeUndo?[...undoStack,...redoStack]:[])]){
      for(const map of [state.fileRecords,state.referenceRecords])for(const item of map.values())record(item);
      for(const node of WCEngine.flatten(state.steps))for(const value of Object.values(node.config))if(typeof value==='string')add(value,2*value.length);
    }
    return size;
  }
  function trimUndo() {
    while(undoStack.length+redoStack.length>15||sourceBytes(true)>SOURCE_BYTES){
      if(redoStack.length)redoStack.shift();
      else if(undoStack.length)undoStack.shift();
      else break;
    }
    updateHistoryButtons();
  }
  function canAttach(file,id,reference=false) {
    if(file.size>15*MIB){toast('입력 파일은 최대 15 MiB입니다. 파일을 나누어 선택하세요.');return false;}
    const map=reference?referenceRecords:fileRecords, previous=map.get(id);
    // A reference keeps the previous version until the new one is readable.
    const replacing=reference?0:(previous?.file.size||0);
    if(sourceBytes()+file.size-replacing>SOURCE_BYTES){toast('현재 원문·첨부 보관 한도(64 MiB)를 초과합니다. 자료를 정리하거나 파일을 나누어 선택하세요.');return false;}
    return true;
  }
  function captureEdit() {
    return {steps:snapshotNodes(steps),title,selected,sampleKey,activeRecipe,workId,files:new Map(files),
      fileRecords:snapshotSourceRecords(fileRecords),referenceRecords:snapshotSourceRecords(referenceRecords),
      sketchbook:WC.sanitizeSketchbook(sketchbook)};
  }
  function updateHistoryButtons() {
    if($('undoBtn'))$('undoBtn').disabled=running||!undoStack.length;
    if($('redoBtn'))$('redoBtn').disabled=running||!redoStack.length;
  }
  function remember(edit=captureEdit()) {
    redoStack=[];
    undoStack.push(edit);
    trimUndo();
  }
  function restoreEdit(from,to,message) {
    if(running||!from.length)return;
    const old=from.pop();
    to.push(captureEdit());
    abortSourceReads();
    ({steps,title,selected,sampleKey,activeRecipe,workId,files,fileRecords,referenceRecords,sketchbook}=old);
    referenceLoads.clear();target=null;pendingCanvasPoint=null;autoFit=false;
    resetRun();trimUndo();renderAll();saveLocal();toast(message);
  }
  const undo=()=>restoreEdit(undoStack,redoStack,'마지막 편집을 되돌렸습니다.');
  const redo=()=>restoreEdit(redoStack,undoStack,'편집을 다시 적용했습니다.');
  function lane(key='root') {
    if(key==='root')return steps;
    const parts=key.split(':');const n=findNode(parts[1]);
    if(parts[0]==='loop')return n?.children;
    if(parts[0]==='branch')return n?.branches?.find(b=>b.id===parts[2])?.steps;
    return null;
  }
  function locate(id,list=steps,key='root') {
    for(let i=0;i<list.length;i++){
      const n=list[i];if(n.id===id)return {node:n,list,index:i,key};
      if(n.branches)for(const b of n.branches){const found=locate(id,b.steps,'branch:'+n.id+':'+b.id);if(found)return found;}
      if(n.children){const found=locate(id,n.children,'loop:'+n.id);if(found)return found;}
    }
    return null;
  }
  function resetRun() {
    allNodes().forEach(n=>{n.status='idle';delete n.result;delete n.error;delete n.path;});
    clearInterval(executionClock);executionClock=null;
    currentResult=null;currentRun=null;logs=[];executions=0;runText='실행 대기';releasePreview();
  }
  function clearWorkSources() {
    WC.clearSourceData(steps);allNodes().forEach(n=>delete n.config.referenceSource);sampleKey=null;activeRecipe=null;
    abortSourceReads();files.clear();fileRecords.clear();referenceRecords.clear();WCSources.clearCache();fileTarget=null;referenceTarget=null;resetRun();
  }
  function transitionFromPractice() {
    const options=sourceOptions();
    const residue=sampleKey||WC.hasDemoSources(steps)||allNodes().some(n=>n.config?.sourceMode==='sample'||n.config?.sampleKey);
    sampleKey=null;activeRecipe=null;
    if(!residue)return false;
    WC.clearPracticeSources(steps,options);
    fileTarget=null;referenceTarget=null;resetRun();
    toast('실제 업무로 전환했습니다. 가상 자료·판본 정보는 비우고 입력한 실제 자료는 유지했습니다.');return true;
  }
  function edited() {try{WCDesigns.sanitizeNodes(steps,{keepInput:true});}catch(e){abortSourceReads();const old=undoStack.pop();if(old)({steps,title,selected,sampleKey,activeRecipe,workId,files,fileRecords,referenceRecords,sketchbook}=old);target=null;resetRun();renderAll();toast(e.message);return false;}activeRecipe=null;resetRun();renderAll();scheduleSave();return true;}
  function defaultTarget(card) {
    if(byId[card].cat==='입력')return {key:'root',index:0};
    const chosen=locate(selected);
    if(chosen && byId[chosen.node.card].cat!=='출력')return {key:chosen.key,index:chosen.index+1};
    if(chosen)return {key:chosen.key,index:chosen.index};
    return {key:'root',index:steps.length && byId[steps.at(-1).card].cat==='출력'?steps.length-1:steps.length};
  }
  function insertionContext(position=target||defaultTarget('txt_clean')) {
    const list=lane(position.key);
    if(!list)return {position,input:'none',previous:null};
    const index=Math.max(0,Math.min(position.index,list.length)),previous=list[index-1];
    return {position:{key:position.key,index},input:previous?byId[previous.card].output:(position.key==='root'?'none':'text'),previous};
  }
  function connectionPlan(card,position) {
    const c=byId[card],context=insertionContext(position),input=context.input;
    const direct=c.input==='any'?!['none','end'].includes(input):c.input===input;
    const converter=c.input==='text'?({pdf:'pdf_txt',hwpx:'hwpx_txt',docx:'docx_txt',csv:'csv_txt'}[input]||null):null;
    return {...context,direct,converter,compatible:direct||!!converter};
  }
  function addCard(card,position=target,canvasPoint=pendingCanvasPoint) {
    if(running||!Object.hasOwn(byId,card))return;
    const p=position||target||defaultTarget(card),list=lane(p.key);
    if(!list)return toast('추가할 위치를 다시 선택하세요.');
    if(byId[card].cat==='입력'&&(p.key!=='root'||p.index!==0))return toast('입력 카드는 전체 흐름의 맨 처음에 놓으세요.');
    const plan=connectionPlan(card,p),extra=plan.converter?1:0;
    if(allNodes().length+1+extra>64)return toast('변환 카드를 포함해 최대 64개 카드까지 사용할 수 있습니다.');
    remember();const n=WC.createNode(card),added=plan.converter?[WC.createNode(plan.converter),n]:[n];
    if(canvasPoint){
      const occupied=allNodes().filter(node=>node.position);
      added.forEach((node,i)=>{node.position=WCSpatial.findFreePosition({x:canvasPoint.x+i*320,y:canvasPoint.y},occupied,node);occupied.push(node);});
    }
    list.splice(Math.min(p.index,list.length),0,...added);selected=n.id;target=null;pendingCanvasPoint=null;
    const fromDrawer=$('toolDrawer').contains(document.activeElement);
    if(!edited())return;
    if($('autoCloseDrawer').checked){
      closeDrawer('toolDrawer',false);
      if(fromDrawer)(board?.viewport||$('workshop')).focus({preventScroll:true});
    }
    toast(plan.converter?byId[plan.converter].name+'를 함께 연결했습니다. '+byId[card].name+' 설정을 확인하세요.':byId[card].name+' 추가 · 카드 설정에서 내용을 확인하세요.');
    if(viewMode==='canvas'&&!canvasPoint)board?.focus([n.id]);
    else if(viewMode==='list')document.querySelector('[data-step="'+n.id+'"]')?.scrollIntoView({block:'nearest'});
  }
  function confirmRemoveCard(id) {
    const node=findNode(id);
    if(!node||running)return;
    dialog('<h2 id="dialogTitle">카드 삭제</h2><p>'+esc(byId[node.card].name)+' 카드와 내부 경로를 삭제할까요?</p><div class="close-row"><button class="quiet" data-close>취소</button><button id="confirmCardDelete" class="primary">카드 삭제</button></div>');
    $('confirmCardDelete').onclick=()=>{closeDialog();removeCard(id);};
  }
  function removeCard(id) {
    if(running)return;const at=locate(id);if(!at)return;
    remember();const removed=WCEngine.flatten([at.node]);removed.forEach(n=>{removeSourceRecords(n.id);files.delete(n.id);});
    at.list.splice(at.index,1);selected=at.list[Math.min(at.index,at.list.length-1)]?.id||steps[0]?.id||null;target=null;
    edited();toast('카드를 삭제했습니다. 되돌리기로 복구할 수 있습니다.');
  }
  function moveCard(id,direction) {
    if(running)return;const at=locate(id);if(!at||at.index+direction<0||at.index+direction>=at.list.length)return;
    remember();[at.list[at.index],at.list[at.index+direction]]=[at.list[at.index+direction],at.list[at.index]];target=null;edited();
  }
  function duplicateCard(id) {
    if(running)return;const at=locate(id);if(!at)return;
    const count=WCEngine.flatten([at.node]).length;if(allNodes().length+count>64)return toast('복제하면 64개 카드 한도를 넘습니다.');
    if(byId[at.node.card].cat==='입력')return toast('입력 카드는 하나만 사용합니다. 여러 결과가 필요하면 분기를 추가하세요.');
    remember();const clone=WC.createNode(at.node.card,at.node);
    const occupied=allNodes().filter(n=>n.position);
    const references=snapshotSourceRecords(referenceRecords),originals=WCEngine.flatten([at.node]);
    WCEngine.flatten([clone]).forEach((n,i)=>{
      const reference=references.get(originals[i].id);if(reference)referenceRecords.set(n.id,reference);
      if(!n.position)return;
      n.position=WCSpatial.findFreePosition({x:n.position.x+60,y:n.position.y+180},occupied,n);
      occupied.push(n);
    });
    at.list.splice(at.index+1,0,clone);selected=clone.id;edited();
  }
  function moveTo(id,position) {
    const at=locate(id),dest=lane(position.key);if(!at||!dest||running)return;
    const descendantIds=new Set(WCEngine.flatten([at.node]).map(n=>n.id));
    if(position.key!=='root'&&descendantIds.has(position.key.split(':')[1]))return toast('카드를 자기 내부로 이동할 수 없습니다.');
    if(byId[at.node.card].cat==='입력'&&(position.key!=='root'||position.index!==0))return toast('입력 카드는 첫 위치에 놓으세요.');
    remember();let index=position.index;if(at.list===dest&&at.index<index)index--;
    at.list.splice(at.index,1);dest.splice(Math.max(0,Math.min(index,dest.length)),0,at.node);selected=id;target=null;return edited();
  }
  function connectCard(position,id,sourceId) {
    if(running)return;
    if(id===sourceId)return toast('카드를 자기 자신에게 연결할 수 없습니다. 반복 카드를 사용하세요.');
    const at=locate(id),dest=lane(position.key);if(!at||!dest)return;
    if(byId[at.node.card].cat==='입력')return toast('입력 카드는 흐름의 시작입니다. 입력 카드에서 다음 카드로 연결하세요.');
    const descendants=new Set(WCEngine.flatten([at.node]).map(n=>n.id));
    if((sourceId&&descendants.has(sourceId))||(position.key!=='root'&&descendants.has(position.key.split(':')[1])))return toast('상위 카드를 자기 내부 경로에 연결할 수 없습니다. 반복 카드를 사용하세요.');
    if(at.list===dest&&position.index===at.index){
      lessonUI?.connected(sourceId,id);
      return toast('이 순서로 연결되어 있습니다.');
    }
    if(at.list===dest&&position.index===at.index+1)return toast('이미 이 순서로 연결되어 있습니다.');
    if(moveTo(id,position)){lessonUI?.connected(sourceId,id);toast('연결 순서를 바꿨습니다. 카드 위치는 유지됩니다.');}
  }
  function editFrame(id,isNew=false) {
    if(running)return;const frame=sketchbook.frames.find(f=>f.id===id);if(!frame)return;
    dialog('<h2 id="dialogTitle">작업 영역 설정</h2><p>영역 이름은 설계도와 함께 저장됩니다. 영역 제목을 끌면 안의 카드도 함께 이동합니다.</p><label for="frameTitle">영역 이름</label><input id="frameTitle" data-frame-title maxlength="80" value="'+esc(frame.title)+'"><label for="frameColor">영역 색상</label><select id="frameColor">'+[['teal','청록'],['blue','파랑'],['violet','보라'],['amber','호박색']].map(([v,t])=>'<option value="'+v+'" '+(v===frame.color?'selected':'')+'>'+t+'</option>').join('')+'</select><div class="inline-field"><div><label for="frameWidth">너비</label><input id="frameWidth" type="number" min="240" max="12000" value="'+Math.round(frame.width)+'"></div><div><label for="frameHeight">높이</label><input id="frameHeight" type="number" min="180" max="12000" value="'+Math.round(frame.height)+'"></div></div><p id="frameError" class="warning" hidden role="alert"></p><div class="close-row"><button class="quiet danger" id="removeFrame">영역 삭제</button><button class="quiet" data-close>닫기</button><button class="primary" id="saveFrame">적용</button></div>');
    $('saveFrame').onclick=()=>{
      if(running)return;const width=Number($('frameWidth').value),height=Number($('frameHeight').value);
      if(!Number.isFinite(width)||!Number.isFinite(height)||width<240||width>12000||height<180||height>12000){$('frameError').hidden=false;$('frameError').textContent='너비는 240~12,000, 높이는 180~12,000 사이로 입력하세요.';return;}
      remember();Object.assign(frame,{title:$('frameTitle').value.trim()||'작업 영역',color:$('frameColor').value,width,height});closeDialog();renderTrack();scheduleSave();
    };
    $('removeFrame').onclick=()=>{if(running)return;remember();sketchbook.frames=sketchbook.frames.filter(f=>f.id!==id);closeDialog();renderTrack();scheduleSave();toast('작업 영역을 삭제했습니다. 카드는 유지됩니다.');};
    $('frameTitle').focus();if(isNew)$('frameTitle').select();
  }
  function ensureBoard() {
    if(board)return;
    board=new WCSketchbook.Board({container:$('track'),summary:configSummary,primaryAction,art:sprite,onToast:toast,onSelect:select,onRemove:confirmRemoveCard,onDuplicate:duplicateCard,onConnect:connectCard,onAdd:(...args)=>{finishDrag();return addCard(...args);},onOpen:openCard,onMenu:showCardMenu,onFullscreen:toggleStudioFullscreen,onCameraChange:()=>closeCardMenu(),onEditStart:remember,
      onGeometryStart:()=>{geometryBefore=captureEdit();},
      onGeometryEnd:commit=>{if(commit&&geometryBefore)remember(geometryBefore);geometryBefore=null;},
      onChange:scheduleSave,onRendered:()=>{renderExecutionCards();updateHistoryButtons();syncStudioFullscreen();},onUndo:undo,onRedo:redo,onFrameEdit:editFrame,onFitted:()=>{autoFit=false;},onInsert:(position,point)=>{if(running)return;target=position;pendingCanvasPoint=point||null;renderLibrary();openDrawer('tool','cards');$('cardSearch').focus();toast('보관함에서 카드를 선택하세요. 선택한 위치에 놓습니다.');}});
  }
  function setView(mode) {
    if(viewMode===mode)return;pauseExecutionFollow();viewMode=mode;board?.destroy();board=null;renderTrack();if(mode==='canvas')scheduleSave();
  }
  function loadRecipe(id,initial=false) {
    if(running)return;const recipe=recipes.find(r=>r.id===id);if(!recipe)return;
    if(!initial)remember();
    workId=++workSerial;abortSourceReads();fileRecords.clear();referenceRecords.clear();WCSources.clearCache();steps=WC.cloneNodes(recipe.steps);title=recipe.name;activeRecipe=id;sampleKey=recipe.sample||null;files=new Map();target=null;selected=steps[0]?.id||null;sketchbook=freshSketchbook();autoFit=true;pendingCanvasPoint=null;
    for(const n of allNodes())if(byId[n.card].cat==='입력'&&!n.config.demoRecipe&&sampleKey&&(n.card!=='in_keyboard'||n.config.text===samples[sampleKey].text))Object.assign(n.config,{sampleKey,sourceMode:'sample'});
    resetRun();renderAll();saveLocal();lessonUI?.loaded(id);if(!initial)toast(recipe.name+' 설계도를 불러왔습니다.');
  }
  function loadDesign(design,initial=false) {
    if(running)return;
    const clean=WCDesigns.sanitizeDesign(design);
    if(!initial)remember();
    workId=++workSerial;abortSourceReads();fileRecords.clear();referenceRecords.clear();WCSources.clearCache();steps=WC.cloneNodes(clean.steps);title=clean.name;sampleKey=clean.sample;activeRecipe=null;files=new Map();target=null;selected=steps[0]?.id||null;sketchbook=clean.sketchbook||freshSketchbook();autoFit=!clean.sketchbook;pendingCanvasPoint=null;
    resetRun();closeDialog();renderAll();saveLocal();if(!initial)toast('설계도를 불러왔습니다. 입력 자료와 참조 문서를 선택하세요.');
  }
  function replaceWork(action) {
    if(running)return;
    const hasSources=files.size||referenceRecords.size||allNodes().some(n=>{
      const cfg=n.config;
      return !cfg.demoRecipe&&(cfg.reference||cfg.referenceText||
        (n.card==='in_keyboard'&&cfg.sourceMode!=='sample'&&cfg.text?.trim()));
    });
    if(!hasSources&&!currentRun?.outputSerial)return action();
    dialog('<h2 id="dialogTitle">현재 작업 바꾸기</h2><p>카드에 입력한 원문과 첨부 자료는 새 작업에 이어지지 않습니다. 이전 실행 결과는 결과함에 남고, 입력은 되돌리기 이력이 남아 있는 동안 복원할 수 있습니다.</p><div class="close-row"><button class="quiet" data-close autofocus>취소</button><button id="replaceWorkBtn" class="primary">작업 바꾸기</button></div>');
    $('replaceWorkBtn').onclick=()=>{closeDialog();action();};
  }
  function newPipeline(quiet=false) {
    if(running)return;remember();workId=++workSerial;abortSourceReads();fileRecords.clear();referenceRecords.clear();WCSources.clearCache();steps=[];title='새 작업';activeRecipe=null;sampleKey=null;files=new Map();selected=null;target={key:'root',index:0};sketchbook=freshSketchbook();autoFit=false;pendingCanvasPoint=null;
    resetRun();renderAll();saveLocal();if(!quiet)toast('새 작업 · 이전 입력 자료는 비웠습니다. 이전 실행 결과는 결과함에 남습니다. 입력 카드부터 추가하세요.');
  }
  function select(id,openSettings=false) {
    if(running&&currentRun){currentRun.previewPinned=true;currentRun.previewNodeId=id;pauseExecutionFollow();}
    selected=id;target=null;pendingCanvasPoint=null;view='result';renderLibrary();renderTrack();renderInspector();renderMonitor();
    if(openSettings&&id)openCard(id);
  }
  function dialog(body) {
    $('dialogBody').innerHTML=body;if(!$('dialog').open)$('dialog').showModal();
  }
  function releaseDialog() {
    WCKipris.cancelProbe();
    releaseSourcePreview();testController?.abort();testController=null;packageController?.abort();
    $('dialogBody').replaceChildren();
  }
  function closeDialog(){releaseDialog();if($('dialog').open)$('dialog').close();}
  function renderHeader() {
    $('heroBot').src='assets/'+(running?'robot-work':runText==='실행 완료'?'robot-happy':'robot-builder')+'.webp';
  }
  function renderRecipes() {
    $('recipes').innerHTML=recipes.map(r=>'<button class="recipe '+(activeRecipe===r.id?'active':'')+'" data-recipe="'+r.id+'" '+(running?'disabled':'')+'>'+image(r.img)+'<span><small class="recipe-kind">'+(r.kp?(r.llm?'KIPRIS PLUS · LLM':'KIPRIS PLUS'):r.cat==='심사품질'?'심사품질 · LLM 사용':r.llm?'LLM 사용':'API 키 없이 사용')+'</small><b>'+esc(r.name)+'</b><small>'+esc(r.desc)+'</small></span></button>').join('');
  }
  function renderLibrary() {
    const cats=['전체','입력','KIPRIS','심사품질','LLM','변환','명령','제어','출력'];
    $('filters').innerHTML=cats.map(c=>'<button data-filter="'+c+'" class="'+(filter===c?'active':'')+'" aria-pressed="'+(filter===c)+'">'+filterLabel(c)+'</button>').join('');
    const context=insertionContext(),query=$('cardSearch').value.trim().toLowerCase();
    const list=cards.filter(c=>(filter==='전체'||c.cat===filter)&&(!query||(c.name+' '+c.desc+' '+c.id+' '+(c.rules||[]).join(' ')).toLowerCase().includes(query))&&(!compatibleOnly||connectionPlan(c.id,context.position).compatible));
    $('libCount').textContent=list.length+' / '+cards.length;
    $('cardList').innerHTML=list.length?list.map(c=>{
      const plan=connectionPlan(c.id,context.position);
      return `<button class="tool" data-card="${c.id}" data-cat="${c.cat}" data-role="${esc(c.role)}" draggable="${!running}" ${running?'disabled':''} title="${esc(c.desc)}">
        <span class="deck-art"><img src="assets/${esc(c.img)}.webp" alt="" width="62" height="62" loading="lazy" decoding="async" draggable="false"><b class="touch-card-grip" title="카드를 스케치북으로 끌기" aria-hidden="true">⠿</b></span>
        <span class="deck-copy"><span class="deck-category">${esc(filterLabel(c.cat))}</span><strong>${esc(c.name)}</strong><small>${esc(c.desc)}</small></span>
        <em>${esc(format[c.input])} → ${esc(format[c.output])}</em>
        ${plan.converter?'<small class="conversion-hint">＋ '+esc(byId[plan.converter].name)+' 자동 연결</small>':''}
      </button>`;
    }).join(''):'<p class="empty">조건에 맞는 카드가 없습니다. 검색어 또는 형식 필터를 바꾸세요.</p>';
    let tools=$('connectionTools');
    if(!tools){tools=document.createElement('div');tools.id='connectionTools';tools.className='connection-tools';$('libraryHint').before(tools);}
    const suggestions=(context.input==='none'?['in_keyboard','in_pdf','in_txt']:byId[context.previous?.card]?.cat==='심사품질'?['quality_report','gate','out_screen']:context.input==='text'?['quality_notice','quality_claims','out_screen']:({pdf:['pdf_txt','quality_notice','quality_claims'],hwpx:['hwpx_txt','quality_notice','quality_claims'],docx:['docx_txt','quality_notice','quality_claims'],csv:['csv_txt','out_csv']}[context.input]||[])).filter(id=>byId[id]&&id!==context.previous?.card);
    tools.innerHTML='<div class="connection-position">'+esc(context.previous?byId[context.previous.card].name+' 다음':context.position.key==='root'?'흐름 시작 위치':'선택한 내부 경로 시작')+' · <b>'+esc(format[context.input]||context.input)+'</b></div><label class="connection-filter"><input id="compatibleOnly" type="checkbox" '+(compatibleOnly?'checked':'')+'> 입력 형식에 맞는 카드만</label>'+(suggestions.length?'<div class="connection-suggestions"><span>추천</span>'+suggestions.map(id=>'<button data-suggest-card="'+id+'" '+(running?'disabled':'')+'>'+esc(byId[id].name)+'</button>').join('')+'</div>':'');
    $('compatibleOnly').onchange=e=>{compatibleOnly=e.target.checked;renderLibrary();};
    tools.onclick=e=>{const b=e.target.closest('[data-suggest-card]');if(b)addCard(b.dataset.suggestCard);};
    $('libraryHint').textContent=target?'지정한 + 위치에 추가합니다. 필요한 텍스트 변환 카드는 함께 연결됩니다.':'선택한 카드 다음에 추가합니다. PDF·HWPX·DOCX·CSV는 필요한 텍스트 변환을 함께 연결합니다.';
  }
  // UI readiness is separate from structural/type validation and engine checks.
  function inputReadiness(n) {
    const cfg=n.config||{},c=byId[n.card];
    if(c.cat!=='입력')return null;
    if(n.card==='in_keyboard'){
      if(!cfg.text?.trim())return {label:'입력 필요',issue:'키보드 입력 카드에 텍스트를 입력하거나 붙여넣으세요.',action:'내용 입력'};
      return {label:cfg.sourceMode==='sample'||cfg.demoRecipe?'가상 예제 · 입력 있음':'실제 직접 입력 · 내용 준비',action:'내용 확인·바꾸기'};
    }
    const record=fileRecords.get(n.id),file=files.get(n.id);
    if(file){
      const label='실제 첨부 · '+sourceStateLabel(record?.status);
      return {label,action:sourceReady(record)&&record?.data?'내용 확인·바꾸기':'파일 확인·바꾸기',
        ...(!sourceReady(record)||!record?.data||record.file!==file?{issue:c.name+' · '+(record?.error||sourceStateLabel(record?.status))+' — 카드에서 파일을 확인하세요.'}:{})};
    }
    if(WC.sampleForInput(n,sampleKey))return {label:'가상 예제 · 사용 예정',action:'예제 확인·파일 선택'};
    return {label:'파일 선택 필요',issue:c.name+' · '+(cfg.sourceMode==='file'?'입력 파일을 다시 선택하세요.':'실제 파일 또는 가상 연습 자료를 선택하세요.'),action:'파일 선택'};
  }
  function deferredSources() {
    const deferred=new Set();
    function visit(nodes,conditional=false){
      for(const node of nodes){
        if(conditional)deferred.add(node.id);
        for(const branch of node.branches||[])visit(branch.steps,conditional||node.config.mode==='condition');
        if(node.children)visit(node.children,true);
      }
    }
    visit(steps);
    return deferred;
  }
  function sourceIssue(node) {
    const input=inputReadiness(node);
    if(input?.issue)return input.issue;
    const name=byId[node.card].name,reference=referenceRecords.get(node.id);
    if(reference&&!sourceReady(reference))return name+' · 보조자료 '+sourceStateLabel(reference.status)+' — '+(reference.error||'내용 읽기를 완료하세요.');
    const cfg=node.config||{},text=node.card==='txt_bundle'?cfg.referenceText:cfg.referenceText||cfg.reference;
    if(referenceRequired(node)&&!text?.trim())return name+' · 필요한 보조 문서 원문을 입력하거나 파일을 선택하세요.';
    return '';
  }
  const structureIssues=()=>WCEngine.validate(steps,{allowMissingSources:true});
  function uiValidation(deferred=deferredSources()){
    return [...structureIssues(),...allNodes().filter(node=>!deferred.has(node.id)).flatMap(node=>{
      const msg=sourceIssue(node);
      return msg?[{id:node.id,msg,source:true}]:[];
    })];
  }
  function primaryAction(n){
    return inputReadiness(n)?.action||(byId[n.card].cat==='출력'?(n.result?'결과 확인·받기':'출력 설정'):'');
  }
  function focusCardSettings(trigger){
    if(!findNode(selected))return;
    openDrawer('workspace','settings',trigger instanceof HTMLElement?trigger:null);
    $('detailPanel').scrollIntoView?.({block:'nearest'});
    $('cardSettingsHeading')?.focus?.({preventScroll:true});
  }
  function returnToCard(){
    closeDrawer('workspaceDrawer',false);
    const card=[...$('track').querySelectorAll('[data-select]')].find(b=>b.dataset.select===selected);
    if(card){card.scrollIntoView?.({block:'nearest'});card.focus?.({preventScroll:true});}
    else $('workshop').focus?.();
  }
  function configSummary(n) {
    const c=n.config||{};
    if(n.card==='branch')return c.mode==='condition'?'조건에 맞는 경로 하나 실행':'각 경로에 같은 입력 전달';
    if(n.card==='loop')return c.mode==='repeat'?'이전 결과를 '+c.count+'번 반복 처리':({paragraph:'문단',line:'줄',custom:'구분자 항목'}[c.separator]||'항목')+'마다 처리 · 최대 '+c.maxItems+'개';
    if(n.card==='in_keyboard')return inputReadiness(n).label+(c.text?.trim()?' · '+c.text.trim().replace(/\s+/g,' ').slice(0,45):'');
    if(byId[n.card].cat==='입력')return inputReadiness(n).label+' · '+(files.get(n.id)?.name||WC.sampleForInput(n,sampleKey)?.name||'파일을 선택하세요.');
    if(byId[n.card].cat==='출력')return (c.outputFilename||'자동 파일명')+' · '+(c.outputTitle||'현재 경로의 결과')+' · '+(n.result?'결과 있음':'실행 후 확인');
    if(n.card==='llm_translate')return '번역 언어: '+(c.targetLanguage||'영어');
    if(n.card==='llm_polish')return c.tone||'명확하고 간결한 공문체';
    if(n.card==='llm_custom')return c.instruction||'수행할 업무를 카드 설정에 입력하세요.';
    if(byId[n.card].cat==='심사품질')return (c.documentLabel?c.documentLabel+' · ':'')+(byId[n.card].rules||[]).join(' · ');
    if(n.card==='txt_bundle')return (c.documentLabel||'기준 문서')+' + '+(c.referenceLabel||'보조 문서');
    return byId[n.card].desc;
  }
  function insertButton(key,index,empty=false) {
    const chosen=target?.key===key&&target.index===index;
    return '<div class="insertion '+(chosen?'chosen':'')+'" data-lane="'+esc(key)+'" data-index="'+index+'"><span class="flow-line"></span><button data-add-at aria-label="'+(empty?'이 경로에 첫 카드 추가':(index+1)+'번째 위치에 카드 추가')+'" '+(running?'disabled':'')+'>'+ (empty?'＋ 이 경로에 카드 추가':'＋ 추가')+'</button><span class="flow-line"></span></div>';
  }
  function renderLane(list,key,bad,depth=0) {
    let html=insertButton(key,0,!list.length);
    list.forEach((n,i)=>{
      const c=byId[n.card],status=n.status||'idle',state={idle:'대기',running:'실행 중',done:'완료',waiting:'검토 대기',skipped:'건너뜀',error:'실패',partial:'부분 결과',stopped:'중단'}[status]||status;
      const action=primaryAction(n),actionId='card-action-'+esc(n.id);
      html+='<div class="node-block '+(n.card==='branch'?'branch-block':n.card==='loop'?'loop-block':'')+'">'+
        '<article class="step '+status+' '+(selected===n.id?'selected':'')+' '+(bad.has(n.id)?'invalid':'')+'" data-step="'+n.id+'" data-cat="'+c.cat+'" data-role="'+esc(c.role)+'" draggable="'+!running+'">'+
        '<button class="node-select" data-select="'+n.id+'" aria-pressed="'+(selected===n.id)+'" aria-label="'+esc(c.name)+' 설정"'+(action?' aria-describedby="'+actionId+'"':'')+'>'+
        image(c.img)+'<span class="node-copy"><span class="node-top">'+roleBadge(c,'category')+'<strong>'+esc(c.name)+'</strong><span class="state">'+(bad.has(n.id)?'연결 확인':state)+'</span></span>'+
        (action?'<span class="wc-primary-action" id="'+actionId+'">'+esc(action)+'</span>':'')+
        '<span class="node-description">'+esc(configSummary(n))+'</span><span class="format">'+esc(roleMode(c))+' · '+esc(format[c.input])+' → '+esc(format[c.output])+'</span></span></button>'+
        '<div class="node-actions"><button data-move="'+n.id+'" data-dir="-1" aria-label="'+esc(c.name)+' 위로 이동" '+(running||i===0?'disabled':'')+'>↑</button><button data-move="'+n.id+'" data-dir="1" aria-label="'+esc(c.name)+' 아래로 이동" '+(running||i===list.length-1?'disabled':'')+'>↓</button><button data-duplicate="'+n.id+'" aria-label="'+esc(c.name)+' 복제" '+(running?'disabled':'')+'>⧉</button><button data-remove="'+n.id+'" aria-label="'+esc(c.name)+' 삭제" class="remove" '+(running?'disabled':'')+'>×</button></div></article>';
      if(n.branches){
        html+='<div class="branch-lanes">';
        n.branches.forEach((b,j)=>{html+='<section class="branch-lane"><div class="lane-label"><span class="lane-number">'+(n.config.mode==='condition'?(j===0?'참':'거짓'):String(j+1).padStart(2,'0'))+'</span><strong>'+esc(b.name)+'</strong></div>'+renderLane(b.steps,'branch:'+n.id+':'+b.id,bad,depth+1)+'</section>';});
        html+='</div><div class="join-label">↳ 경로별 산출물 보관 · 다음 카드에는 텍스트 결과를 모아 전달</div>';
      }
      if(n.children)html+='<section class="loop-lane"><div class="lane-label"><span class="lane-number">↻</span><strong>반복할 카드</strong><small>위에서 아래로 실행</small></div>'+renderLane(n.children,'loop:'+n.id,bad,depth+1)+'</section><div class="join-label">↳ 반복 결과를 모아 다음 카드로 전달</div>';
      html+='</div>'+insertButton(key,i+1);
    });
    return html;
  }
  function renderPrivacy() {
    const count=allNodes().filter(n=>byId[n.card].llm).length;
    $('privacyNotice').className='privacy-notice'+(count?' uses-llm':'');
    $('privacyNotice').innerHTML=count?'<b>AI 사용 · LLM 카드 '+count+'개</b> 실행 시 입력·참조 텍스트가 <strong>'+esc(settings.baseUrl)+'</strong>로 전송됩니다. 반복 횟수만큼 추가 호출됩니다. <button id="quickSettings" class="text-button">연결 설정</button>':'<b>로컬 문서 작업</b> 이 흐름에는 LLM 호출이 없습니다. 입력·결과는 현재 작업 메모리에 유지됩니다.';
    if(allNodes().some(n=>byId[n.card].cat==='KIPRIS')){
      if(!count)$('privacyNotice').textContent='';
      $('privacyNotice').append(' KIPRIS PLUS · 승인 시 출원번호와 인증 정보를 전송합니다. 상품별 이용 권한이 필요합니다.');
    }
    if($('quickSettings'))$('quickSettings').onclick=showSettings;
  }
  function renderSourceSafety() {
    let panel=$('sourceSafety');
    if(!panel){panel=document.createElement('section');panel.id='sourceSafety';panel.className='source-safety';$('privacyNotice').after(panel);}
    panel.hidden=!hasQuality()&&!WC.hasDemoSources(steps);
    if(panel.hidden)return;
    const practice=isPractice();panel.classList.toggle('practice',practice);
    panel.innerHTML='<div><b>'+(practice?'가상 연습 모드':'실제 업무 · 실행 전 자료 확인')+'</b><p>'+(practice?'내장 예제를 사용 중입니다. 실제 자료를 입력하면 모든 가상 원문·보조자료·문서 기준일을 함께 비웁니다.':'LLM 카드가 실행될 때 전송할 입력·보조자료와 판본을 확인합니다. 다른 사건을 시작하려면 현재 자료를 비우세요.')+'</p></div><button id="useActualSources" class="quiet" '+(running?'disabled':'')+'>'+(practice?'실제 업무로 전환':'새 사건 · 자료 비우기')+'</button>';
    $('useActualSources').onclick=()=>{if(running)return;remember();clearWorkSources();selected=steps[0]?.id||null;renderAll();saveLocal();toast('모든 원문·보조자료·판본 정보를 비웠습니다. 실제 업무 자료를 입력하세요.');};
  }

  function executionElapsed(event){
    const elapsed=['started','waiting-review'].includes(event.event)?event.elapsedMs+Math.max(0,Date.now()-Date.parse(event.at)):event.elapsedMs;
    return Math.floor(elapsed/1000)+'초';
  }
  function executionDetail(event){return (event.path||'작업')+' · '+executionElapsed(event);}
  function renderExecutionCards(){
    const trace=currentRun?.trace;if(!trace)return;
    const nodes=allNodes(),active=running&&!controller?.signal.aborted?trace.activeExecutionId:null;
    for(const el of $('track').querySelectorAll('.step[data-step]')){
      const n=nodes.find(node=>node.id===el.dataset.step);if(!n)continue;
      const event=trace.latest.get(n.id),isActive=!!event&&event.executionId===active;
      for(const state of ['idle','running','waiting','done','partial','error','stopped','skipped'])el.classList.toggle(state,(n.status||'idle')===state);
      el.classList.toggle('active-execution',isActive);
      el.classList.toggle('recent-result',!!n.result&&event?.completedOperation===true&&Date.now()-Date.parse(event.at)<1600);
      if(!event)continue;
      el.dataset.executionId=event.executionId;
      const label=el.querySelector('.state'),detail=el.querySelector('.node-description');
      if(label&&label.textContent!==executionNames[event.event])label.textContent=executionNames[event.event];
      if(detail){const text=executionDetail(event);if(detail.textContent!==text)detail.textContent=text;detail.title=text+' · '+event.executionId;}
    }
  }
  function renderExecutionDisplay(){
    const record=currentRun,trace=record?.trace,location=WCEngine.executionLocation(trace);
    if($('runLabel').textContent!==runText)$('runLabel').textContent=runText;
    const count=trace?.completed||0,total=trace?.total;
    const value=record?WCEngine.executionProgress(trace):0;
    const controls=document.querySelector('.pipeline-controls');
    controls.hidden=!record;
    const action=$('runAction');
    action.hidden=running||!record;
    const hasResults=record&&vault.some(item=>item.r.runId===record.runId);
    const setup=['API_KEY','DIRECT_CONSENT'].includes(record?.errorCode);
    if(!action.hidden){
      if(setup)action.textContent='연결 설정';
      else if(record.status==='failed')action.textContent='원인 확인';
      else action.textContent=hasResults?'결과 보기':'실행 기록';
      action.onclick=()=>{
        if(setup)return showSettings();
        if(hasResults&&record.status!=='failed')return showOutputStudio(record);
        openDrawer('work','execution',action);
        document.querySelector('[data-view="log"]').click();
        document.querySelector('[data-view="log"]').focus();
      };
    }
    if(setup)$('runLabel').textContent='AI 연결 설정이 필요해요';
    if(record?.errorCode==='OFFLINE')$('runLabel').textContent='인터넷 연결을 확인해 주세요';
    $('progressText').textContent=running?count+(total==null?'':' / '+total)+'개 동작 완료':'';
    const progress=document.querySelector('.progress');
    progress.hidden=!running||value===null;
    if(value===null)progress.removeAttribute('aria-valuenow');
    else if(progress.getAttribute('aria-valuenow')!==String(value))progress.setAttribute('aria-valuenow',String(value));
    progress.setAttribute('aria-valuetext',runText+' · '+$('progressText').textContent);
    if(running&&record)$('progressText').textContent+=' · '+Math.floor((Date.now()-Date.parse(record.startedAt))/1000)+'초';
    $('progressBar').style.width=(value??0)+'%';
    $('progressBar').classList.toggle('nonfinal-progress',!!record&&['partial','failed','cancelled'].includes(record.status));
    $('executionTools').hidden=!record;$('traceFollow').disabled=!running;
    $('traceFollow').setAttribute('aria-pressed',String(!!running&&!!record?.followExecution));
    $('traceFollow').textContent=record?.followExecution&&running?'자동 따라가기 켜짐':'자동 따라가기 꺼짐';
    $('traceJump').disabled=!location;
    $('traceLocation').textContent=location?(executionNames[location.event]||'')+' · '+(byId[findNode(location.nodeId)?.card]?.name||'카드')+' · '+executionDetail(location):record?'실행 준비 중':'';
    renderExecutionCards();
  }
  function pauseExecutionFollow(){
    if(!running||!currentRun?.followExecution)return;
    currentRun.followExecution=false;
    $('traceFollow').setAttribute('aria-pressed','false');$('traceFollow').textContent='자동 따라가기 꺼짐';
  }
  function focusExecution(manual=false){
    const event=WCEngine.executionLocation(currentRun?.trace);if(!event)return;
    if(board){
      if(board.gesture)return;
      board.focus([event.nodeId],false);
      if(manual)board.viewport.scrollIntoView({block:'nearest',inline:'nearest'});
    }else{
      const card=[...$('track').querySelectorAll('.step[data-step]')].find(el=>el.dataset.step===event.nodeId);
      card?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    }
  }
  function renderTrack() {
    closeCardMenu();
    const errors=uiValidation(),bad=new Set(errors.map(e=>e.id));
    $('pipelineTitle').textContent=title;$('stepCount').textContent=allNodes().length+'개 카드 · 최대 64개';
    $('validity').className='validity'+(errors.length?' bad':'');
    $('validity').textContent=errors.length?'⚠ '+errors[0].msg+(errors.length>1?' 외 '+(errors.length-1)+'건':''):'✓ 연결 준비 완료';
    $('track').classList.toggle('list-view',viewMode==='list');
    if(viewMode==='canvas'){
      ensureBoard();
      const needsInput=new Set(errors.filter(error=>error.source).map(error=>error.id));
      board.update({steps,selected,bad,needsInput,running,sketchbook,target,autoFit});
    }
    else{const scroll=$('track').scrollTop;$('track').innerHTML=steps.length?renderLane(steps,'root',bad):'<div class="empty">'+image('blueprint')+'<b>새 업무 흐름을 만들어 보세요.</b><p>입력 → 처리 → 출력 순서로 카드를 연결합니다.</p></div>'+insertButton('root',0,true);$('track').scrollTop=scroll;}
    ['canvas','list'].forEach(mode=>{const b=$(mode+'ViewBtn');if(b){b.classList.toggle('active',viewMode===mode);b.setAttribute('aria-pressed',String(viewMode===mode));}});
    $('workSourceBudget').textContent='원문·첨부·되돌리기 약 '+(sourceBytes(true)/MIB).toFixed(1)+' / 64 MiB · 한도에 가까우면 오래된 되돌리기부터 정리';
    $('insertHint').textContent=target?'＋ 위치 선택됨 · 보관함에서 추가할 카드를 선택하세요.':viewMode==='canvas'?'카드 위치는 자유롭게 · 실행 순서는 연결선을 따라갑니다. 여러 경로는 분기, 되풀이 작업은 반복 카드로 만드세요.':'＋로 위치를 골라 추가하고, 카드의 ↑ ↓ · ⧉ · ×로 이동·복제·삭제하세요.';
    // Missing-but-not-loading inputs open actionable preflight instead of a failed run.
    $('runBtn').disabled=running;$('stopBtn').disabled=!running&&!hasPendingSources();
    $('stopBtn').hidden=$('stopBtn').disabled;
    $('runBtn').hidden=!$('stopBtn').hidden;
    $('openCardSettings').disabled=$('editSelectedBtn').disabled=$('cardMenuBtn').disabled=!findNode(selected);
    ['newBtn','newMenuBtn','saveBtn','saveMenuBtn','saveDesignBtn','importDesignBtn','settingsBtn'].forEach(id=>{$(id).disabled=running;});
    $('exportWorkBtn').disabled=running||!steps.length;
    $('saveBtn').disabled=$('saveMenuBtn').disabled=running||!steps.length;updateHistoryButtons();refreshInputStudio();
    renderExecutionDisplay();
    renderPrivacy();renderSourceSafety();
  }
  function field(label,key,value,opts={}) {
    const id='cfg_'+key,attr='id="'+id+'" data-config="'+key+'" class="config-input" '+(running?'disabled':'');
    if(opts.select)return '<label for="'+id+'">'+esc(label)+'</label><select '+attr+'>'+opts.select.map(([v,t])=>'<option value="'+esc(v)+'" '+(String(value)===String(v)?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select>';
    if(opts.textarea)return '<label for="'+id+'">'+esc(label)+'</label><textarea '+attr+' rows="'+(opts.rows||5)+'" maxlength="'+(opts.max||20000)+'" placeholder="'+esc(opts.placeholder||'')+'">'+esc(value||'')+'</textarea>';
    if(opts.check)return '<label class="check-label"><input '+attr+' type="checkbox" '+(value?'checked':'')+'> '+esc(label)+'</label>';
    return '<label for="'+id+'">'+esc(label)+'</label><input '+attr+' type="'+(opts.number?'number':opts.date?'date':'text')+'" value="'+esc(value??'')+'" '+(opts.number?'min="'+(opts.min||1)+'" max="'+(opts.max||20)+'"':'maxlength="'+(opts.max||20000)+'"')+'>';
  }
  function renderOutputResult(n) {
    const actualType=n.result?.type||byId[n.card].input;
    $('outputResultFormat').textContent=actualType==='any'?'직전 카드의 실제 문서 형식':format[actualType]||actualType;
    const retained=vault.find(v=>v.r===n.result);
    const filename=$('outputResultFilename');
    filename.hidden=!retained;
    filename.textContent=retained?downloadName(exportPayload(retained.r),retained.name):'';
    $('showCardResult').disabled=!vault.some(v=>v.nodeId===n.id&&v.r.runId===currentRun?.runId)||running;
    $('outputResultStatus').textContent=n.result?'':running?'실행 중입니다.':n.outputNeedsRerun?
      '출력 설정을 바꿨습니다. 새 결과를 만들려면 다시 실행하세요.':
      '이 카드에서 확인할 결과가 없습니다. 파이프라인을 실행하세요.';
  }
  function renderSelectedOutputResult() {
    if($('showCardResult'))renderOutputResult(findNode(selected));
  }
  function renderInspector() {
    const n=findNode(selected);$('selectedBadge').textContent=n?WC.roleLabels[byId[n.card].role]+(byId[n.card].domain==='quality'?' · 심사품질':''):'—';
    $('returnToCard').disabled=!n;
    if(!n){$('inspector').innerHTML='<div class="empty">작업대의 카드를 선택하면 입력 내용과 설정이 표시됩니다.</div>';return;}
    const c=byId[n.card],cfg=n.config||{},quality=c.cat==='심사품질';let extra='';
    if(n.card==='in_keyboard'){
      extra='<p class="input-readiness" id="inputReadinessText" role="status">'+esc(inputReadiness(n).label)+'</p>'+field('입력할 텍스트','text',cfg.text,{textarea:true,rows:9,max:1000000,placeholder:'여기에 직접 입력하거나 문서 내용을 붙여넣으세요.'})+
        '<div class="field-meta"><span id="inputLength">'+String((cfg.text||'').length).toLocaleString()+'자</span><button class="text-button" id="pasteInput" '+(running?'disabled':'')+'>붙여넣기</button><button class="text-button" id="sampleInput" '+(running?'disabled':'')+'>가상 연습 자료 넣기</button></div><div class="source-kind-tags"><span id="keyboardSourceKind">'+(cfg.sourceMode==='sample'?'가상 연습 자료':'실제 직접 입력')+'</span><span>내 PC에서 처리</span></div><p class="help-text">키보드 입력 내용은 자동 저장하지 않습니다. 새로고침하면 다시 입력해야 합니다.</p>';
    }else if(c.cat==='입력'){
      const selectedFile=files.get(n.id);
      const readiness=inputReadiness(n),sample=WC.sampleForInput(n,sampleKey);
      extra='<p class="input-readiness" role="status">'+esc(readiness.label)+'</p><div id="fileDropZone" class="file-drop" tabindex="'+(running?-1:0)+'" role="button" aria-disabled="'+running+'" aria-label="'+(selectedFile?'입력 파일 바꾸기':'입력 파일 선택')+'">'+image(c.img)+'<b>'+esc(selectedFile?.name||'파일을 끌어 놓거나 선택하세요')+'</b><small>'+esc(n.card==='in_excel'?'XLSX':c.output.toUpperCase())+' · '+(n.card!=='in_excel'&&['text','csv'].includes(c.output)?'최대 2 MiB · 500,000자':'최대 15 MiB')+'</small></div>'+
        '<div class="actions"><button id="chooseFile" class="primary" '+(running?'disabled':'')+'>'+(selectedFile?'파일 바꾸기':'파일 선택')+'</button>'+(selectedFile?'<button id="removeInput" class="quiet danger" '+(running?'disabled':'')+'>첨부 지우기</button>':'')+'<button id="sampleInput" class="text-button" '+(running||n.card==='in_excel'||n.card==='in_docx'?'disabled':'')+'>가상 연습 자료</button></div><p class="help-text">현재 입력: '+esc(selectedFile?.name||sample?.name||'미선택')+'<br>파일 선택과 내용 읽기는 별도입니다. 직접 붙여넣기는 키보드 입력 카드를 사용하세요. 파일 내용은 작업 메모리에만 유지됩니다.</p>'+
        (sample?'<details><summary>가상 예제 내용 확인 · 실제 문서 아님</summary><pre class="source-text-snippet">'+esc(sample.text.slice(0,40000))+'</pre></details>':'')+sourceControls(fileRecords.get(n.id));
      if(n.card==='in_pdf'){updatePDFReadiness();extra+='<p id="pdfReadiness" class="help-text">'+esc(pdfReadiness?.message||'PDF 처리 환경을 확인합니다.')+'</p>';}
    }
    if(c.cat==='출력'){
      extra+='<div class="sourcebox"><b>결과 형식: <span id="outputResultFormat"></span></b><p>이 출력 카드는 현재 경로의 종료 지점입니다. 다른 형식이 필요하면 출력 앞에 호환 변환 카드를 연결하거나 출력 카드 종류를 바꾸세요. 여러 산출물은 분기로 만드세요.</p></div>'+
        field('파일명 앞부분 (확장자는 자동)','outputFilename',cfg.outputFilename||'',{max:80})+
        field('문서 제목 (결과함 표시용)','outputTitle',cfg.outputTitle||'',{max:160})+
        field('파일 구분','outputNaming',cfg.outputNaming==='path'?'path':'serial',{select:[['serial','실행 ID + 일련번호'],['path','경로·회차 + 실행 ID + 일련번호']]})+
        '<p class="help-text">파일명·제목은 현재 작업에만 유지합니다. 파일 내부의 원문·제목은 바꾸지 않습니다. 실제 형식에 맞는 확장자와 미완료 표시를 자동 적용합니다. 경고가 필요한 파일은 안내 ZIP으로 받습니다.</p>'+
        '<p id="outputResultFilename" class="source-coverage" hidden></p>'+
        '<button id="showCardResult" class="primary" disabled>결과 미리보기 · 복사 · 받기</button>'+
        '<div id="outputResultStatus" class="help-text" role="status"></div>';
    }
    if(quality){
      extra+='<div class="quality-brief"><b>검토할 자료</b><ul>'+(c.required||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+(c.optional?.length?'<p>함께 있으면 좋은 자료: '+c.optional.map(esc).join(' · ')+'</p>':'')+'<div class="rule-tags">'+(c.rules||[]).map(x=>'<span>'+esc(x)+'</span>').join('')+'</div></div>'+
        field('대상 문서 이름','documentLabel',cfg.documentLabel,{max:200})+
        field('문서 기준일 · 확인된 경우만','documentDate',cfg.documentDate,{date:true})+
        field('확인된 심사 단계','documentStage',cfg.documentStage||'unknown',{select:[['unknown','미확인 · 판단에 필요한 부분은 보류'],['office_action','의견제출통지'],['final_notice','최후통지'],['rejection','거절결정'],['grant','특허결정·등록']]})+
        '<p class="help-text">입력 문서와 판본을 구별해 검토합니다. 빠진 자료는 확인 불가로 남기고 가능한 항목은 계속 점검합니다.</p>';
    }
    if(n.card==='txt_bundle')extra+=field('입력 문서 이름','documentLabel',cfg.documentLabel||'기준 문서',{max:200})+field('입력 문서 기준일 (선택)','documentDate',cfg.documentDate,{date:true})+field('보조 문서 이름','referenceLabel',cfg.referenceLabel||'보조 문서',{max:200})+field('보조 문서 기준일 (선택)','referenceDate',cfg.referenceDate,{date:true});
    if(isReferenceCard(n)){
      const label=n.card==='claim_diff'?'보정 후 청구항 (필수)':quality?(c.referenceLabel||'보조 원문 자료 (선택)'):n.card==='txt_bundle'?'묶을 보조 원문 (필수)':n.card==='llm_review'?'추가 명세서·설명 (선택)':'대조할 참조 문서 (필수)';
      const reference=referenceRecords.get(n.id);
      extra+=field(label,'referenceText',cfg.referenceText,{textarea:true,rows:5,max:1000000,placeholder:c.referenceHint||'참조 문서 내용을 붙여넣거나 파일에서 불러오세요.'})+
        (cfg.referenceSource?'<p id="referenceTextOrigin" class="help-text" aria-live="polite">'+esc(referenceOrigin(cfg.referenceSource))+'</p>':'')+
        '<div class="reference-actions"><button id="chooseReference" class="quiet" '+(running?'disabled':'')+'>보조 문서 파일 읽기</button>'+(reference?'<button id="removeReference" class="quiet danger" '+(running?'disabled':'')+'>첨부와 원문 지우기</button>':'')+'<span>TXT · MD · CSV · PDF · HWPX · DOCX</span></div>'+
        '<p class="help-text">'+(reference?'독립된 보조 원문을 직접 입력하려면 첨부와 원문을 먼저 지우세요. ':'')+'보조 원문은 현재 작업에서만 유지되며 설계도에는 저장하지 않습니다.</p>'+sourceControls(reference,true);
      updatePDFReadiness();extra+='<p id="pdfReadiness" class="help-text">'+esc(pdfReadiness?.message||'PDF 처리 환경을 확인합니다.')+'</p>';
    }
    if(quality)extra+=field('추가 검토 요청 (선택)','instruction',cfg.instruction,{textarea:true,rows:3,max:20000,placeholder:'예: 제3항의 용어와 인용관계를 집중 확인해 주세요.'})+'<p class="quality-routing-note">이 카드는 직전 카드의 결과를 검토합니다. 같은 원문을 여러 관점으로 점검하려면 분기를 사용하거나 심사품질 설계도에서 시작하세요.</p>';
    if(n.card==='txt_redact')extra+='<div class="sourcebox"><b>외부 전송 전에 로컬에서 가림</b><p>이메일·전화번호·주민등록번호 형식의 후보를 가립니다. 이름·주소 등 모든 개인정보의 제거를 보장하지 않으므로 다음 카드로 보내기 전에 결과를 확인하세요.</p></div>';
    if(n.card==='llm_translate')extra+=field('번역할 언어','targetLanguage',cfg.targetLanguage);
    if(n.card==='llm_polish')extra+=field('문체 · 작성 방향','tone',cfg.tone);
    if(n.card==='llm_custom')extra+=field('수행할 업무 지시','instruction',cfg.instruction,{textarea:true,rows:7,placeholder:'예: 아래 회의록에서 결정 사항과 미결 쟁점을 표로 정리해 주세요.'});
    if(c.llm){
      extra+='<div class="sourcebox"><b>'+esc(settings.model)+'</b><p>'+esc(settings.apiMode==='responses'?'Responses API':'Chat Completions')+' · 최대 '+settings.maxTokens.toLocaleString()+' 토큰</p><button id="editLLM" class="text-button" '+(running?'disabled':'')+'>API 연결 설정 열기</button></div>';
      if(n.card==='llm_review')extra+='<p class="help-text">청구범위와 명세서의 원문 근거를 함께 검토하세요. 입력에 없는 인용문헌을 자동으로 찾아 대조하지 않습니다.</p>';
      if(n.card==='llm_redact')extra+='<p class="warning">이 카드는 점검할 원문을 LLM 서버에 전송합니다. 외부 전송 전 익명화 용도로 사용할 수 없습니다.</p>';
    }
    if(n.card==='txt_clean')extra+=field('모든 빈 줄 제거','removeBlankLines',cfg.removeBlankLines,{check:true});
    if(n.card==='txt_template')extra+=field('문서 틀 · {{text}}에 원문 삽입','template',cfg.template,{textarea:true,rows:7});
    if(n.card==='branch'){
      extra+=field('분기 방식','mode',cfg.mode,{select:[['all','모든 경로 실행 · 같은 입력 전달'],['condition','조건에 맞는 경로 하나 실행']]});
      if(cfg.mode==='condition')extra+=field('조건','operator',cfg.operator,{select:[['contains','문구 포함'],['notContains','문구 미포함'],['equals','전체 내용 일치'],['notEmpty','내용이 비어 있지 않음']]})+
        (cfg.operator!=='notEmpty'?field('비교할 문구','value',cfg.value):'')+'<p class="help-text">첫 경로는 조건 충족, 두 번째 경로는 조건 불충족일 때 실행합니다.</p>';
      extra+='<div class="branch-settings">'+n.branches.map((b,i)=>'<label for="branchName'+i+'">경로 '+(i+1)+' 이름</label><div class="inline-field"><input id="branchName'+i+'" data-branch-name="'+b.id+'" maxlength="60" value="'+esc(b.name)+'" '+(running?'disabled':'')+'><button data-remove-lane="'+b.id+'" class="quiet danger" aria-label="'+esc(b.name)+' 경로 삭제" '+(running||n.branches.length<=2||cfg.mode==='condition'?'disabled':'')+'>삭제</button></div>').join('')+'</div>'+
        (cfg.mode==='all'?'<button id="addLane" class="quiet" '+(running||n.branches.length>=6?'disabled':'')+'>＋ 분기 경로 추가 (최대 6개)</button>':'');
    }
    if(n.card==='loop'){
      extra+=field('반복 방식','mode',cfg.mode,{select:[['items','문단·줄 등 항목마다 처리'],['repeat','이전 결과를 정해진 횟수만큼 재처리']]});
      if(cfg.mode==='items')extra+=field('항목 구분','separator',cfg.separator,{select:[['paragraph','빈 줄로 구분한 문단'],['line','줄마다'],['custom','직접 지정한 구분자']]})+
        (cfg.separator==='custom'?field('구분자','delimiter',cfg.delimiter):'')+field('처리할 항목 수 한도','maxItems',cfg.maxItems,{number:true,min:1,max:20})+
        '<p class="help-text">항목 수가 한도를 넘으면 누락 없이 전체 작업을 중단합니다. 최대 20개입니다.</p>';
      else extra+=field('반복 횟수','count',cfg.count,{number:true,min:1,max:20})+'<p class="help-text">앞 회차 결과를 다음 회차 입력으로 전달합니다. LLM이 있으면 회차마다 호출됩니다.</p>';
      extra+='<p class="help-text">반복 영역의 ＋에 처리 카드를 넣으세요. 파일을 매번 만들려면 반복 안에 출력 카드를 넣습니다.</p>';
    }
    if(n.card==='gate')extra+='<div class="sourcebox">이 단계에서 실행이 멈춥니다. 모니터의 결과를 확인하고 “승인하고 계속”을 누르세요.</div>';
    if(n.card==='variable')extra+=field('동작','mode',cfg.mode,{select:[['save','저장하고 통과'],['load','저장한 내용으로 교체']]});
    if(['variable','merge_text'].includes(n.card))extra+=field('변수 이름','variableName',cfg.variableName,{max:50});
    if(n.card==='in_excel')extra+=field('시트 이름 (비우면 첫 시트)','sheetName',cfg.sheetName,{max:31})+field('열 문자 (예 A,C,D · 비우면 전체)','columns',cfg.columns,{max:500})+'<p>설정을 바꾸면 파일을 다시 선택하세요.</p>';
    if(n.card==='kp_list')extra+=field('원문 상품','product',cfg.product||'choose',{select:[['choose','실행 시 선택'],...Object.entries(WCKipris.labels)]});
    if(n.card==='kp_refs')extra+='<p>국내 공개번호(13자리)·등록번호(9자리)를 확인하고 한 건 또는 전체를 선택하세요. 출원번호와 공개번호는 형식이 같습니다.</p>';
    else if(c.cat==='KIPRIS')extra+='<p class="help-text">출원번호 예시 10-2024-0000001 · 키는 실행 시에만 사용합니다. 원문 PDF 받기 뒤에 PDF 출력을 연결하면 파일을 저장할 수 있습니다.</p>';
    if(n.card==='pdf_txt')extra+='<p class="help-text">일반 PDF는 함께 제공된 PDF.js 또는 로컬 Poppler로 읽습니다. 쪽별 미검출 범위를 확인하세요. OCR은 지원하지 않습니다.</p>';
    if(['hwpx_txt','docx_txt'].includes(n.card))extra+='<p class="help-text">본문·표의 텍스트를 추출합니다. 그림, 수식, 도형, 주석 및 원본 편집 서식은 그대로 복원되지 않습니다.</p>';
    if(n.card==='txt_hwpx')extra+='<p class="help-text">한글에서 편집할 수 있는 기본 문단형 HWPX를 만듭니다. 원문의 복잡한 서식이나 표 모양을 재현하는 변환은 아닙니다.</p>';
    $('inspector').innerHTML='<div class="detail-head">'+sprite(c)+'<div><strong>'+esc(c.name)+'</strong><p>'+esc(c.desc)+'</p></div></div>'+
      '<div class="detail-format" data-role="'+esc(c.role)+'">'+roleBadge(c)+'<span>'+esc(roleMode(c))+' · '+esc(format[c.input])+' → '+esc(format[c.output])+'</span></div>'+extra+
      (n.error?'<p class="warning">'+esc(n.error)+'</p>':'')+
      '<div class="detail-actions"><button class="quiet" data-duplicate="'+n.id+'" '+(running?'disabled':'')+'>⧉ 카드 복제</button><button class="quiet danger" data-remove="'+n.id+'" '+(running?'disabled':'')+'>× 카드 삭제</button></div>';
    bindSourceControls(fileRecords.get(n.id),n.id);bindSourceControls(referenceRecords.get(n.id),n.id,true);
    if($('sampleInput'))$('sampleInput').onclick=()=>chooseSample(n);
    if($('pasteInput'))$('pasteInput').onclick=async()=>{
      const editor=$('cfg_text');
      try{
        const text=await navigator.clipboard.readText();
        if(!editor?.isConnected||findNode(selected)!==n)return;
        editor.focus();
        const start=editor.selectionStart,end=editor.selectionEnd;
        if(editor.value.length-end+start+text.length>editor.maxLength)return toast('입력 텍스트는 최대 1,000,000자입니다.');
        editor.setRangeText(text,start,end,'end');editor.dispatchEvent(new Event('input',{bubbles:true}));
      }catch{toast('텍스트 영역에서 기기의 붙여넣기 기능을 사용하세요.');}
    };
    if($('chooseFile'))$('chooseFile').onclick=()=>pickFile(n);
    if($('removeInput'))$('removeInput').onclick=()=>{if(running||findNode(n.id)!==n)return;remember();cancelSourceRecord(fileRecords.get(n.id));fileRecords.delete(n.id);files.delete(n.id);if(fileTarget===n.id)fileTarget=null;n.config.sourceMode='file';delete n.config.sampleKey;resetRun();renderAll();scheduleSave();$('chooseFile')?.focus();toast('첨부를 지웠습니다. 새 파일을 선택하세요.');};
    if(c.cat==='출력'){
      renderOutputResult(n);
      $('showCardResult').onclick=()=>openCardOutput(n.id);
    }
    if($('fileDropZone')){
      const box=$('fileDropZone');box.onclick=()=>pickFile(n);box.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();pickFile(n);}};
      box.ondragover=e=>{if(running||findNode(n.id)!==n)return;if(Array.from(e.dataTransfer?.types||[]).includes('Files')){e.preventDefault();box.classList.add('dragover');}};box.ondragleave=()=>box.classList.remove('dragover');
      box.ondrop=e=>{e.preventDefault();e.stopPropagation();box.classList.remove('dragover');if(!running&&findNode(n.id)===n&&e.dataTransfer.files[0])attachFile(n.id,e.dataTransfer.files[0]);};
    }
    if($('chooseReference'))$('chooseReference').onclick=()=>{referenceTarget=n.id;$('refPicker').value='';$('refPicker').click();};
    if($('removeReference'))$('removeReference').onclick=()=>removeReference(n);
    if($('editLLM'))$('editLLM').onclick=showSettings;
    if($('addLane'))$('addLane').onclick=()=>{if(running||n.branches.length>=6)return;remember();n.branches.push({id:'b_ui_'+(++serial),name:'분기 '+(n.branches.length+1),steps:[]});edited();};
  }
  function pickFile(n) {
    if(running)return;fileTarget=n.id;
    const type=byId[n.card].output;$('filePicker').accept=n.card==='in_excel'?'.xlsx':{text:'.txt,.md',csv:'.csv',pdf:'.pdf',hwpx:'.hwpx',docx:'.docx'}[type]||'';
    $('filePicker').value='';$('filePicker').click();
  }
  async function attachFile(id,file) {
    const n=findNode(id);if(running||!n||byId[n.card].cat!=='입력'||!canAttach(file,id))return;
    remember();transitionFromPractice();cancelSourceRecord(fileRecords.get(id));files.set(id,file);
    const record={file,status:'selected',options:{encoding:'utf-8'},pageText:'',data:null,error:''};fileRecords.set(id,record);trimUndo();
    n.config.sourceMode='file';delete n.config.sampleKey;resetRun();renderAll();scheduleSave();
    await readSourceRecord(id,record);
    if(selected===id&&fileRecords.get(id)===record&&!$('dialog').open&&[document.body,$('filePicker')].includes(document.activeElement))($('sourcePreview')&&!$('sourcePreview').disabled?$('sourcePreview'):$('chooseFile'))?.focus?.({preventScroll:true});
  }
  function chooseSample(n) {
    const type=byId[n.card].output;
    let list=Object.keys(samples).filter(k=>type==='text'?/\.(txt|md)$/.test(samples[k].name):type==='csv'?samples[k].name.endsWith('.csv'):true);
    dialog('<h2 id="dialogTitle">가상 연습 자료</h2><p>내장 예제를 선택하면 현재 입력·보조자료·판본 정보를 모두 비웁니다. 되돌리기로 이전 자료를 복구할 수 있습니다.</p>'+list.map(k=>'<button class="sample-choice" data-sample="'+k+'">'+image(type==='csv'?'csv':'txt')+'<span>'+esc(samples[k].name)+'<small>'+esc(samples[k].text.slice(0,70))+'</small></span></button>').join('')+'<div class="close-row"><button class="quiet" data-close>닫기</button></div>');
    $('dialogBody').querySelectorAll('[data-sample]').forEach(b=>b.onclick=()=>{
      if(running||!findNode(n.id))return;remember();
      clearWorkSources();
      if(n.card==='in_keyboard')n.config.text=samples[b.dataset.sample].text;
      n.config.sampleKey=b.dataset.sample;n.config.sourceMode='sample';sampleKey=b.dataset.sample;
      files.delete(n.id);resetRun();closeDialog();renderAll();saveLocal();
    });
  }
  function needsSourcePackage(r){
    if(!r.blob&&r.type!=='csv')return false;
    const nonfinal=r.runStatus&&r.runStatus!=='completed';
    if(r.documentWarningsEmbedded&&!nonfinal)return false;
    const sources=WCEngine.documentSources(r);
    return !!(nonfinal||r.complete===false||r.warnings?.length||r.citations||sources.some(d=>d.warnings?.length||d.complete===false||d.referenceEdited||d.coverage?.scope==='selected'||d.coverage?.pagesNeedingReview?.length));
  }
  function blobFor(r) {return r.blob||new Blob([r.type==='csv'&&needsSourcePackage(r)?r.text||'':WCEngine.downloadText?WCEngine.downloadText(r):(r.text||'')],{type:r.type==='csv'?'text/csv;charset=utf-8':'text/plain;charset=utf-8'});}
  function exportPayload(r){
    const record=runRecords.find(x=>x.runId===r.runId);
    return record?{...r,runStatus:record.status}:r;
  }
  function resultState(r){
    if(r.complete===false||['partial','failed','cancelled'].includes(r.runStatus))return 'partial';
    return r.runStatus&&r.runStatus!=='completed'?'pending':'completed';
  }
  function artifactName(r,filename){
    if(resultState(r)!=='completed')return filename.startsWith('미완료_')?filename:'미완료_'+filename;
    return filename;
  }
  function downloadName(r,filename){
    const name=artifactName(r,filename);
    return needsSourcePackage(r)?name.replace(/\.[^.]+$/,'')+'_확인사항.zip':name;
  }
  function outputBase(value,limit=60){
    return String(value||'').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,'_').replace(/\s+/g,' ').trim().replace(/[. ]+$/,'').slice(0,limit).replace(/[. ]+$/,'');
  }
  function configuredOutputName(record,r,path,node,serial){
    const cfg=node?.config||{},custom=outputBase(cfg.outputFilename).replace(/\.(txt|csv|pdf|hwpx|docx|zip)$/i,'');
    const pathPart=cfg.outputNaming==='path'?'_'+(outputBase(path,55)||'경로'):'';
    const original=r.kiprisDocument&&r.type==='pdf'?outputBase(r.name.replace(/\.pdf$/i,'')):'';
    return (custom||original||record.fileBase)+pathPart+'_'+record.runId+'_'+String(serial).padStart(2,'0')+(r.diagnosticOnly?'_응답진단':'')+'.'+(suffix[r.type]||'txt');
  }
  function cancelResultDownloads(predicate=()=>true) {
    for(const [result,owner] of resultDownloads)if(predicate(result)){
      owner.abort();resultDownloads.delete(result);
    }
  }
  async function downloadResult(result,filename){
    if(resultDownloads.has(result))return;
    const payload=exportPayload(result);
    filename=artifactName(payload,filename);
    let owner;
    try{
      if(needsSourcePackage(payload)){
        if(resultDownloads.size>=2)return toast('확인사항 ZIP 두 개를 만드는 중입니다. 완료 후 다시 받으세요.');
        owner=new AbortController();resultDownloads.set(result,owner);
        const notice=WCEngine.downloadText({...payload,type:'text',text:''}).trim();
        const bundle=await WCDocuments.createWarningPackage(blobFor(payload),{filename,notice,sourceDocuments:WCEngine.documentSources(payload),signal:owner.signal});
        if(!owner.signal.aborted)download(bundle,downloadName(payload,filename));
      }else download(blobFor(payload),filename);
    }catch(error){if(!owner?.signal.aborted)toast('파일을 받지 못했습니다. '+error.message);}
    finally{if(resultDownloads.get(result)===owner)resultDownloads.delete(result);}
  }
  function releaseDownload(url) {
    clearTimeout(downloadURLs.get(url)?.timer);downloadURLs.delete(url);URL.revokeObjectURL(url);
  }
  function download(blob,name) {
    const held=()=>[...downloadURLs.values()].reduce((sum,item)=>sum+item.size,0);
    while(downloadURLs.size&&(downloadURLs.size>=12||held()+blob.size>128*MIB))releaseDownload(downloadURLs.keys().next().value);
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
    lessonUI?.downloaded(name);
    downloadURLs.set(url,{size:blob.size,timer:setTimeout(()=>releaseDownload(url),15000)});
  }
  function baseName() {return outputBase(title,50)||'WorkCraft';}
  function saveResult(r,name='산출물') {
    const retained=vault.find(v=>v.r===r);
    const record=runRecords.find(x=>x.runId===r.runId);
    return downloadResult(r,retained?.name||((record?.fileBase||baseName())+'_'+(r.executionId||r.runId||'preview')+'_'+name+'.'+(suffix[r.type]||'txt')));
  }
  function log(message,level='') {logs.push({time:new Date().toLocaleTimeString('ko-KR',{hour12:false}),message,level});if(logs.length>600)logs.shift();}
  function releasePreview(){pdfViewerController?.abort();pdfViewerController=null;if(previewURL){URL.revokeObjectURL(previewURL);previewURL=null;}}
  function renderMonitor() {
    releasePreview();
    const approval=pendingApproval,studioItem=outputFlow?.item,visibleView=approval||outputFlow?'result':view;
    document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===visibleView);b.setAttribute('aria-pressed',String(b.dataset.view===visibleView));});
    const n=approval?.node||findNode(running&&currentRun?currentRun.previewNodeId:selected),r=outputFlow?studioItem?.r:approval?.payload||(n?n.result:currentResult);
    let html='';
    if(visibleView==='log'&&currentRun?.trace){
      const trace=currentRun.trace;
      html='<div class="execution-history"><b>카드 호출 기록 · '+trace.invocations.size+'건</b>'+[...trace.invocations.values()].map(e=>'<div class="log-entry"><time>'+esc(executionElapsed(e))+'</time><span>'+esc(executionNames[e.event]+' · '+(byId[findNode(e.nodeId)?.card]?.name||'카드')+' · '+e.path+' · '+e.executionId)+'</span></div>').join('')+'</div>';
      if(currentRun.eventsTruncated)html+='<p class="help-text">상세 이벤트 기록 한도 도달 · 실제 호출별 최종 상태는 위에 유지합니다.</p>';
    }
    if(visibleView==='log')html+=logs.length?'<div class="log-list">'+logs.map(l=>'<div class="log-entry '+l.level+'"><time>'+esc(l.time)+'</time><span>'+esc(l.message)+'</span></div>').join('')+'</div>':'<div class="empty">실행한 카드와 선택된 경로가 여기에 기록됩니다.</div>';
    else if(r){
      const text=r.diagnosticOnly?'응답 본문 없음':r.text||'본문 텍스트가 없는 문서입니다. 텍스트 추출 카드를 연결하거나 파일을 내려받으세요.';
      const record=runRecords.find(x=>x.runId===r.runId);
      const payload=exportPayload(r),state=resultState(payload),retained=vault.find(v=>v.r===r);
      const resultTitle=r.diagnosticOnly?'미완료 LLM 응답 진단':
        (retained?.title||(!outputFlow&&(approval||n?.result)?byId[n.card].name:'선택한 산출물'))+(state==='partial'?' · 미완료 결과':'')+' · '+(format[r.type]||r.type);
      const metadata=(retained?'<p class="result-filename">받을 파일: '+esc(downloadName(payload,retained.name))+' · '+blobFor(payload).size.toLocaleString()+' bytes</p>':'')+
        (record?'<div class="run-origin">'+esc(record===currentRun?'현재 실행':'이전 실행')+' · '+esc(record.title)+' · '+esc(record.runId)+' · '+esc(runNames[record.status])+(record.model?' · '+esc(record.model):'')+(r.diagnosticOnly&&r.executionId?' · 카드 실행 ID '+esc(r.executionId):'')+'</div>':'')+
        (r.sourceDocuments?.length?'<details class="run-sources" open><summary>자료 출처 '+r.sourceDocuments.length+'건</summary>'+r.sourceDocuments.map(d=>'<p>'+esc(d.displayName||'자료')+' · '+esc(d.sourceKind==='demo'?'가상 연습':d.sourceKind==='user-text'?'실제 직접 입력':'실제 첨부')+' · '+esc(d.engine||'')+'<br>'+esc(d.contentDigest||d.sourceId||'')+'</p>').join('')+'</details>':'');
      const review=(r.citations?'<details '+(studioItem?'':'open')+' class="run-sources"><summary>모델 초안 · 인용 검사</summary>'+WCEngine.citationLines(r.citations).map(line=>'<p>'+esc(line)+'</p>').join('')+
          WCEngine.visibleCitations(r.citations).map((entry,index)=>entry.status==='text-match'&&sourceRecordById(entry.sourceId)?'<button type="button" class="quiet" data-citation-index="'+index+'">인용 '+(index+1)+'의 원문·추출문 보기</button>':'').join('')+'</details>':'')+
        (r.warnings?.length?'<div class="warning">'+r.warnings.map(esc).join('<br>')+'</div>':'');
      const body=(r.type==='pdf'&&r.blob?'<button id="previewPDF" class="text-button">PDF 페이지 미리보기 열기</button><div id="pdfFrame"></div>':'')+
        '<pre class="preview-text">'+esc(text.slice(0,40000))+(text.length>40000?'\n\n… 전체 내용은 파일 다운로드로 확인하세요.':'')+'</pre>';
      const usage=(r.usage?'<div class="usage">토큰 사용량: '+esc(Object.entries(r.usage).map(([k,v])=>k+' '+v).join(' · '))+'</div>':'');

      if(studioItem){
        html=studioDelivery(studioItem,payload,state,metadata+usage,review,body);
      }else{
        html='<div class="output-head"><div><strong>'+esc(resultTitle)+'</strong><small>'+esc(r.engine||'문서 입력')+'</small></div><div class="actions"><button class="quiet" id="copyOutput">복사</button><button class="quiet" id="downloadStep">'+(r.diagnosticOnly?'↓ 응답 진단 받기':needsSourcePackage(payload)?'↓ 원본과 추출 안내 ZIP':state!=='completed'?'↓ 미완료 결과 받기':'↓ 파일 받기')+'</button></div></div>'+
          metadata+review+body+usage;
      }
    }else html='<div class="empty"><b>'+(outputFlow?'이 실행에서 확인할 결과가 없습니다.':n?esc(byId[n.card].name)+' · 현재 카드의 결과 없음':'아직 선택한 결과가 없습니다.')+'</b>'+
      (n?.error?'<p class="warning">'+esc(n.error)+'</p>':'<p>파이프라인 실행 후 카드를 선택하면 각 단계의 결과를 확인할 수 있습니다. 이전 실행은 결과함에서 선택하세요.</p>')+'</div>';
    if(approval)html='<div class="gatebox"><b>결과를 검토하고 계속할까요?</b><p>이 실행에서 승인할 자료가 아래에 표시됩니다.</p><button class="primary" id="approveGate">✓ 승인하고 계속</button><button class="quiet danger" id="rejectGate">중단</button></div>'+html;
    $('monitorContent').innerHTML=html;
    $('monitorContent').querySelectorAll('[data-citation-index]').forEach(button=>{
      button.onclick=()=>{
        const entry=r.citations.entries[Number(button.dataset.citationIndex)];
        showSourcePreview(sourceRecordById(entry.sourceId),entry.location);
      };
    });
    if(outputFlow&&r){
      renderStudioFormat(r);
      const item=studioItem;
      const payload=exportPayload(r),filename=artifactName(payload,item.name);
      if(typeof File==='function'&&navigator.canShare&&!needsSourcePackage(payload)){
        const file=new File([blobFor(payload)],filename,{type:blobFor(payload).type});
        if(navigator.canShare({files:[file]})){
          const share=document.createElement('button');share.type='button';share.className='quiet';share.textContent='공유';
          share.onclick=()=>navigator.share({files:[file]}).catch(error=>{if(error.name!=='AbortError')toast('파일을 공유하지 못했습니다.');});
          $('monitorContent').querySelector('.delivery-tools').append(share);
        }
      }
    }
    if($('downloadStep'))$('downloadStep').onclick=()=>studioItem?downloadResult(r,studioItem.name):saveResult(r,r.diagnosticOnly?'응답진단':r.complete===false?'미완료_검토결과':'산출물');
    if($('copyOutput'))$('copyOutput').onclick=async()=>{
      const feedback=message=>{
        if(!studioItem)toast(message);
        else if(outputFlow?.item===studioItem)$('outputFeedback').textContent=message;
      };
      try{
        await navigator.clipboard.writeText(WCEngine.downloadText({...exportPayload(r),type:'text'}));
        feedback('결과를 복사했어요.');
      }catch{feedback('복사 권한이 없습니다. 본문을 직접 선택해 주세요.');}
    };
    if($('previewPDF'))$('previewPDF').onclick=()=>{if(outputFlow)return previewOutputPDF(r.blob);previewURL=URL.createObjectURL(new Blob([r.blob],{type:'application/pdf'}));const frame=document.createElement('iframe');frame.title='생성된 PDF 미리보기';frame.src=previewURL;frame.className='pdf-preview';$('pdfFrame').replaceChildren(frame);$('previewPDF').disabled=true;};
    if(approval){
      $('approveGate').onclick=()=>{
        if(pendingApproval!==approval)return;
        pendingApproval=null;approval.resolve(true);renderSelectedOutputResult();renderMonitor();renderVault();
      };
      $('rejectGate').onclick=()=>{if(pendingApproval===approval)stop();};
    }
  }
  const resultBytes=r=>(r.blob?.size||0)+2*(r.text?.length||0)+2*JSON.stringify([WCEngine.documentSources(r),r.citations,r.warnings]).length;
  function sourceRecordById(id) {
    return [...fileRecords.values(),...referenceRecords.values()].find(record=>record.data?.sourceId===id);
  }
  const retainedBytes=()=>vault.reduce((sum,v)=>sum+resultBytes(v.r),0);
  function trimResults(record,additional=0){
    let removed=0;
    while(runRecords.length>RUN_LIMIT||vault.length+(additional?1:0)>RESULT_LIMIT||retainedBytes()+additional>RESULT_BYTES){
      const oldest=runRecords.at(-1);if(!oldest||oldest===record)throw Object.assign(Error('현재 실행의 결과 보관 한도를 초과했습니다. 결과를 정리하고 문서 범위를 나누어 실행하세요.'),{code:'RESULT_LIMIT'});
      runRecords.pop();vault=vault.filter(v=>v.r.runId!==oldest.runId);
      cancelResultDownloads(result=>result.runId===oldest.runId);removed++;
      if(currentResult?.runId===oldest.runId){
        currentResult=null;
        // A pinned vault preview otherwise ignores updates from running cards.
        if(!pendingApproval&&!record.previewNodeId&&view==='result')renderMonitor();
      }
    }
    if(removed)log('결과 보관 한도에 따라 이전 실행 '+removed+'건을 정리했습니다.','warning');
  }
  function retainResult(record,r,path,node=null){
    trimResults(record,resultBytes(r));
    const entry={id:'out_'+(++serial),nodeId:node?.id,screen:node?.card==='out_screen',r,path,name:configuredOutputName(record,r,path,node,++record.outputSerial),title:typeof node?.config?.outputTitle==='string'?node.config.outputTitle.trim().slice(0,160):''};
    vault.unshift(entry);return entry;
  }
  function deleteResult(id){
    if(running)return;
    const entry=vault.find(v=>v.id===id);
    if(!entry)return;
    const selectedNode=findNode(selected);
    const previewDeleted=(selectedNode?selectedNode.result:currentResult)===entry.r;
    const affectedNodes=allNodes().filter(n=>n.result===entry.r);
    for(const n of affectedNodes)delete n.result;
    if(currentResult===entry.r)currentResult=null;
    vault=vault.filter(v=>v!==entry);cancelResultDownloads(result=>result===entry.r);

    if(affectedNodes.length)renderTrack();
    if(selectedNode&&affectedNodes.includes(selectedNode)&&byId[selectedNode.card].cat==='출력')renderOutputResult(selectedNode);
    if(previewDeleted)renderMonitor();
    renderVault();
  }
  function retainDraft(record,node,result,path) {
    const text=WCEngine.downloadText({...result,type:'text'});
    const draft={executionId:result.executionId,card:node.card,path,text,bytes:new Blob([text]).size};
    record.drafts.push(draft);
    let total=runRecords.reduce((sum,run)=>sum+run.drafts.reduce((n,item)=>n+item.bytes,0),0);
    for(const run of [...runRecords].reverse()){
      while(run.drafts.length&&total>DRAFT_BYTES){
        total-=run.drafts.shift().bytes;
        run.omittedDrafts=(run.omittedDrafts||0)+1;
      }
      if(total<=DRAFT_BYTES)break;
    }
  }
  function outputPackageEntries(record,detailed) {
    const outputs=vault.filter(v=>v.r.runId===record.runId).slice().reverse().map((item,index)=>{
      const payload=exportPayload(item.r);
      return {
        entry:'산출물/'+(index+1)+'_'+artifactName(payload,item.name),
        blob:blobFor(payload),state:resultState(payload),path:item.path,executionId:payload.executionId,
        processor:payload.processor||payload.engine||'미확인',sourceIds:WCEngine.documentSources(payload).map(d=>d.sourceId),
        notice:needsSourcePackage(payload)?WCEngine.downloadText({...payload,type:'text',text:''}):null
      };
    });
    return WCWorkPackages.resultEntries(record,outputs,detailed);
  }
  async function exportPackage(name,build) {
    if(running||packageController)return;
    const owner=new AbortController();packageController=owner;
    const button=$('confirmZipBtn'),status=$('zipStatus');
    button.disabled=true;status.textContent='ZIP을 만드는 중입니다…';
    try{
      const entries=await build(owner.signal);
      const blob=await WCDocuments.createPackage(entries,{signal:owner.signal});
      if(!owner.signal.aborted){download(blob,name);closeDialog();}
    }catch(error){
      if(!owner.signal.aborted){status.textContent=error.message;button.disabled=false;}
    }finally{packageController=null;}
  }
  const zipActions='<p id="zipStatus" class="settings-status" role="status"></p><div class="close-row"><button class="quiet" data-close>닫기</button><button class="primary" id="confirmZipBtn">ZIP 받기</button></div>';
  function showResultZip(runId) {
    const record=runRecords.find(run=>run.runId===runId);
    if(running||!record)return;
    const files=vault.filter(item=>item.r.runId===runId).slice().reverse();
    const names=files.flatMap((item,index)=>{
      const payload=exportPayload(item.r),name='산출물/'+(index+1)+'_'+artifactName(payload,item.name);
      return needsSourcePackage(payload)?[name,name+'.확인사항.txt']:[name];
    });
    dialog('<h2 id="dialogTitle">실행 결과 ZIP</h2><p>'+esc(runNames[record.status])+' · '+files.length+'개 산출물. 실행 안내에 사용 자료, 처리 범위 및 경고를 담습니다.</p>'+
      (names.length?'<ul class="package-list">'+names.map(name=>'<li>'+esc(name)+'</li>').join('')+'</ul>':'')+
      '<label class="check-label"><input id="resultManifest" type="checkbox"> 상세 manifest 포함 · 자료 ID, 표시명, 원본 해시 및 쪽별 상태</label>'+zipActions);
    $('confirmZipBtn').onclick=()=>exportPackage('WorkCraft_'+record.runId+'_결과.zip',()=>outputPackageEntries(record,$('resultManifest').checked));
  }
  function workInputEntries() {
    const originals=[],extracted=[],catalog=[];
    allNodes().forEach((node,index)=>{
      const prefix=(index+1)+'_'+node.card, cfg=node.config;
      for(const [slot,record,text] of [['입력',fileRecords.get(node.id),node.card==='in_keyboard'?cfg.text:''],['보조',referenceRecords.get(node.id),cfg.referenceText||cfg.reference]]){
        if(record){
          const original='원문/'+prefix+'_'+slot+'_'+outputBase(record.file.name,160);
          originals.push([original,record.file]);
          const data=record.data, paths=[];
          if(sourceReady(record)&&data){
            const path='추출문/'+prefix+'_'+slot+'.txt';
            paths.push(path);extracted.push([path,data.text]);
            for(const page of data.pages||[])if(page.status==='text-found'){
              const pagePath='추출문/'+prefix+'_'+slot+'_'+page.pageNumber+'쪽.txt';
              paths.push(pagePath);extracted.push([pagePath,page.text]);
            }
            for(const segment of data.segments||[]){
              const partPath='추출문/'+prefix+'_'+slot+'_본문'+segment.ordinal+'.txt';
              paths.push(partPath);extracted.push([partPath,segment.text]);
            }
          }
          const usedText=slot==='보조'&&text&&text!==record.originalText?'원문/'+prefix+'_보조_편집입력.txt':null;
          if(usedText)originals.push([usedText,text]);
          catalog.push({card:node.card,slot,status:record.status,document:WCEngine.documentMeta(data),original,extracted:paths,usedText});
        }else if(text&&cfg.sourceMode!=='sample'&&!cfg.demoRecipe){
          const original='원문/'+prefix+'_'+slot+'_직접입력.txt';
          originals.push([original,text]);catalog.push({card:node.card,slot,status:'직접 입력',original,directText:text});
        }
      }
    });
    return {originals,extracted,catalog};
  }
  function showWorkZip() {
    if(running||!steps.length)return;
    const runs=runRecords.filter(run=>run.workId===workId),inputs=workInputEntries();
    const options=[
      ['workOriginal','원문·첨부 원본',inputs.originals.length],
      ['workExtracted','추출 텍스트',inputs.extracted.length],
      ['workResults','이 작업의 실행 결과와 사용 자료 metadata',runs.length],
      ['workDrafts','모델 초안과 인용 검사',runs.reduce((sum,run)=>sum+run.drafts.length,0)],
      ['workReviews','자료 확인 및 사용자 검토 기록',runs.reduce((sum,run)=>sum+run.reviews.length+Number(!!run.sourceReview),0)]
    ];
    dialog('<h2 id="dialogTitle">현재 작업 내보내기</h2><p>설계도 JSON이 포함됩니다. 카드에 작성한 지시문과 서식도 설계도에 저장됩니다.</p><p>추가 자료를 선택하면 업무 내용이 현재 PC의 ZIP 파일에 저장됩니다. 실행 결과나 초안에도 원문 일부가 들어갈 수 있습니다.</p>'+
      options.map(([id,label,count])=>'<label class="check-label"><input type="checkbox" id="'+id+'" '+(count?'':'disabled')+'> '+label+' · '+count+'건</label>').join('')+
      (runs.some(run=>run.omittedDrafts)?'<p class="warning">초안 보관 한도(24 MiB)에 따라 이전 초안 '+runs.reduce((sum,run)=>sum+(run.omittedDrafts||0),0)+'건을 정리했습니다.</p>':'')+
      '<details open><summary>선택한 자료 목록</summary><ul id="workPackageList" class="package-list"></ul></details>'+zipActions);
    const build=(inputCatalog=inputs.catalog)=>{
      const entries=[['설계도.json',WCDesigns.exportDesigns([currentDesign()])]];
      const original=$('workOriginal').checked,extracted=$('workExtracted').checked;
      if(original)entries.push(...inputs.originals);
      if(extracted)entries.push(...inputs.extracted);
      if(original||extracted)entries.push(['입력_자료.json',WCWorkPackages.json({
        schemaVersion:1,paragraphNumbering:'추출문에서 빈 줄로 나눈 비어 있지 않은 문단을 처리 순서대로 셉니다.',
        documents:inputCatalog.filter(item=>(original&&item.original)||(extracted&&item.extracted?.length)).map(({directText,...item})=>({
          ...item,original:original?item.original:undefined,usedText:original?item.usedText:undefined,extracted:extracted?item.extracted:undefined
        }))
      })]);
      for(const run of runs){
        if($('workResults').checked)entries.push(...outputPackageEntries(run,true).map(([name,data])=>['실행/'+run.runId+'/'+name,data]));
        if($('workDrafts').checked)for(const draft of run.drafts)entries.push(['모델_초안/'+run.runId+'/'+draft.executionId+'_'+draft.card+'.txt',draft.text]);
        if($('workReviews').checked&&(run.sourceReview||run.reviews.length))entries.push(['검토_기록/'+run.runId+'.json',WCWorkPackages.json({sourceReview:run.sourceReview,reviews:run.reviews})]);
      }
      return entries;
    };
    const updateList=()=>{
      const list=$('workPackageList');
      try{list.innerHTML=build().map(([name])=>'<li>'+esc(name)+'</li>').join('');}
      catch(error){list.textContent=error.message;}
    };
    for(const [id] of options)$(id).onchange=updateList;
    updateList();
    $('confirmZipBtn').onclick=()=>exportPackage('WorkCraft_현재작업.zip',async signal=>{
      const entries=build();
      const metadata=entries.find(([name])=>name==='입력_자료.json');
      if(metadata&&$('workOriginal').checked){
        const catalog=JSON.parse(metadata[1]);
        const direct=new Map(inputs.catalog.filter(item=>item.directText).map(item=>[item.original,item.directText]));
        for(const item of catalog.documents)if(direct.has(item.original)){
          const digest=await WCEngine.digestText(direct.get(item.original),signal);
          item.document={sourceId:'source-user-text-'+digest,sourceKind:'user-text',contentDigest:digest};
        }
        metadata[1]=WCWorkPackages.json(catalog);
      }
      return entries;
    });
  }
  function showDiagnosticZip() {
    if(running)return;
    dialog('<h2 id="dialogTitle">개인정보 제외 진단 ZIP</h2><p>포함 항목은 앱 버전, 실행 ID, 카드 종류와 번호로 표시한 경로, 상태, 처리량, 소요시간, 오류코드, 지원 기능입니다.</p><p>원문·응답·프롬프트·파일명·내부 주소·내용 해시·API 키는 제외합니다. 파일을 현재 PC로 받습니다.</p>'+zipActions);
    $('confirmZipBtn').onclick=()=>exportPackage('WorkCraft_진단.zip',async signal=>{
      const probeSignal=AbortSignal.any([signal,AbortSignal.timeout(1500)]);
      const pdf=WCPDF.readiness({allowNet:false,signal:probeSignal}).catch(()=>null);
      let localRelay=false;
      if(location.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname)){
        try{
          const response=await fetch('/api/runtime',{credentials:'omit',redirect:'error',cache:'no-store',signal:probeSignal});
          localRelay=response.ok&&(await response.json()).llmProxy===true;
        }catch{}
      }
      return [['diagnostics.json',WCWorkPackages.json(WCWorkPackages.diagnostics(runRecords,{localRelay,pdfReady:(await pdf)?.ready}))]];
    });
  }
  function showClearCase() {
    if(running)return;
    dialog('<h2 id="dialogTitle">현재 사건 정리</h2><p>이 사건의 원문·첨부·실행 결과·초안·검토 기록과 되돌리기 기록을 지웁니다. 카드 배치와 저장된 설계도, API 연결 설정은 보관합니다.</p><p>되돌릴 수 없습니다. 필요한 자료가 있으면 먼저 현재 작업을 내보내세요.</p><div class="close-row"><button class="quiet" data-close>닫기</button><button id="confirmClearCase" class="danger">사건 자료 지우기</button></div>');
    $('confirmClearCase').onclick=()=>{
      if(running)return;
      const removed=new Set(runRecords.filter(run=>run.workId===workId).map(run=>run.runId));
      cancelResultDownloads(result=>removed.has(result.runId));
      vault=vault.filter(item=>!removed.has(item.r.runId));
      runRecords=runRecords.filter(run=>run.workId!==workId);
      clearWorkSources();undoStack=[];redoStack=[];workId=++workSerial;
      for(const node of allNodes()){
        delete node.config.outputFilename;delete node.config.outputTitle;delete node.outputNeedsRerun;
      }
      $('filePicker').value='';$('refPicker').value='';
      for(const url of downloadURLs.keys())releaseDownload(url);
      closeDialog();renderAll();saveLocal();
      toast('현재 사건 자료를 정리했습니다. 입력 카드에서 새 원문을 선택하세요.');
    };
  }
  function renderVault() {
    $('outputCount').textContent=String(vault.filter(v=>resultState(exportPayload(v.r))==='completed').length);
    $('clearResultsBtn').disabled=running||!runRecords.length;
    $('clearCaseBtn').disabled=running||(!steps.length&&!undoStack.length&&!runRecords.some(run=>run.workId===workId));
    $('diagnosticZipBtn').disabled=running;
    const row=v=>{
      const payload=exportPayload(v.r),name=downloadName(payload,v.name),state=resultState(payload),packaged=needsSourcePackage(payload);
      const rowClass={completed:'vault-row',pending:'vault-pending',partial:'vault-partial'}[state];
      const label=v.r.diagnosticOnly?' · 미완료 LLM 응답 진단':{completed:'',pending:' · 진행 중 산출물',partial:' · 부분 결과'}[state];
      const downloadLabel=v.r.diagnosticOnly?'응답 진단 받기':state==='partial'?'부분 결과 받기':state==='pending'?'진행 중 산출물 받기':'';
      const packageLabel=packaged?'원본과 추출 안내 ZIP':'';
      const buttonLabel=[downloadLabel,packageLabel].filter(Boolean).join(' · ')||'↓ 받기';
      return '<div class="'+rowClass+'">'+image(v.r.type==='hwpx'?'book':v.r.type==='pdf'?'pdf':'result')+'<div class="fileinfo"><strong>'+esc(name)+'</strong>'+(v.title?'<small class="result-title">'+esc(v.title)+'</small>':'')+'<small>'+esc(v.path)+label+' · '+Math.ceil(resultBytes(v.r)/1024)+' KB'+(packaged?' · 안내 ZIP':'')+'</small>'+(v.r.warnings?.length?'<small class="danger">확인할 안내 '+v.r.warnings.length+'건</small>':'')+'</div><button class="quiet" data-preview="'+v.id+'" '+(pendingApproval?'disabled':'')+'>보기</button><button class="quiet" data-download="'+v.id+'">'+buttonLabel+'</button><button class="quiet danger" data-delete-result="'+v.id+'" aria-label="'+esc(name)+' 결과 삭제" '+(running?'disabled':'')+'>×</button></div>';
    };
    $('vaultList').innerHTML=runRecords.length?'<p class="run-memory">실행 '+runRecords.length+'건 · 결과 '+vault.length+'개 · 약 '+(retainedBytes()/1048576).toFixed(1)+' / 96 MB (본문·파일 기준). 새로고침하면 지워지며, 한도 초과 시 이전 실행부터 정리합니다.</p>'+runRecords.map(record=>{
      const entries=vault.filter(v=>v.r.runId===record.runId);
      return '<section class="vault-run" data-run-id="'+esc(record.runId)+'" data-run-status="'+esc(record.status)+'"><div class="vault-run-head"><strong>'+esc(record===currentRun?'현재 실행':'이전 실행')+' · '+esc(record.title)+' · '+esc(runNames[record.status])+'</strong><small>'+esc(record.startedAt)+' · '+esc(record.runId)+(record.model?' · '+esc(record.model):'')+'</small>'+(record.error?'<p class="danger">'+esc(record.error)+'</p>':'')+'<div class="actions"><button class="quiet" data-result-zip="'+esc(record.runId)+'" '+(running?'disabled':'')+'>↓ 실행 결과 ZIP</button>'+(record===currentRun&&['failed','partial','cancelled'].includes(record.status)?'<button class="quiet" data-restart-work '+(running?'disabled':'')+'>원문부터 다시 실행</button>':'')+'</div></div>'+ (entries.length?entries.map(row).join(''):'<p class="help-text">출력물 없음</p>')+'</section>';
    }).join(''):'<div class="vault-empty">'+image('chest')+'<span>실행별 화면·파일 출력물이 여기에 모입니다.</span></div>';
  }
  function renderAll(){renderHeader();renderRecipes();renderLibrary();renderTrack();renderInspector();renderMonitor();renderVault();}
  async function getInput(type,node) {
    if(node.card==='in_keyboard'){
      const text=node.config.text||'';if(!text.trim())throw Error('키보드 입력 카드에 텍스트를 입력하세요.');
      return {type:'text',text,engine:'키보드 입력',sourceKind:node.config.sourceMode==='sample'?'demo':'user-text'};
    }
    const file=files.get(node.id);
    if(file){
      const record=fileRecords.get(node.id);
      if(!record||record.file!==file||!['ready','review-required'].includes(record.status)||!record.data)throw Error(record?.error||'파일의 내용 읽기가 완료되지 않았습니다. 입력 카드에서 다시 읽으세요.');
      const data=record.data;
      return {...data,type,name:file.name,...(['pdf','hwpx','docx'].includes(type)?{blob:file}:{}),extractedDocument:data,engine:'사용자 문서 입력 · '+data.engine};
    }
    if(node.config.sourceMode==='file')throw Error('이 설계도의 입력 파일을 다시 선택하세요. 파일 내용은 저장하지 않습니다.');
    const sample=WC.sampleForInput(node,sampleKey);if(!sample)throw Error('입력 카드에서 파일 또는 연습 자료를 선택하세요.');
    if(type==='pdf')return {type,blob:await WCPDF.create(sample.text,{signal:controller?.signal}),name:'연습용.pdf',engine:'가상 연습 PDF',sourceKind:'demo'};
    if(type==='hwpx')return {type,blob:await WCDocuments.createHWPX(sample.text,{signal:controller?.signal}),name:'연습용.hwpx',engine:'가상 연습 HWPX',sourceKind:'demo'};
    if(type==='docx')throw Error('DOCX 입력 카드에서 실제 DOCX 파일을 선택하세요.');
    if(type==='csv'&&!sample.name.endsWith('.csv'))throw Error('CSV 연습 자료를 선택하세요.');
    if(type==='text'&&sample.name.endsWith('.csv'))throw Error('텍스트 연습 자료를 선택하세요.');
    return {type,text:sample.text,engine:'가상 연습 자료',sourceKind:'demo'};
  }
  function stop() {if(!running){abortSourceReads();renderAll();toast('문서 읽기를 중단했습니다. 다시 읽거나 파일을 바꾸세요.');return;}abortSourceReads();controller?.abort();const approval=pendingApproval;pendingApproval=null;approval?.resolve(false);runText='중단 요청';renderExecutionDisplay();renderMonitor();}
  function checkLLMConnection(config) {
    const settings=WCLLM.normalizeSettings(config);
    if(!navigator.onLine)throw Object.assign(Error('오프라인에서는 이 LLM 카드를 실행할 수 없습니다. 인터넷 연결 후 다시 실행하세요.'),{code:'OFFLINE'});
    if(WCLLM.needsDirectConsent(settings))throw Object.assign(Error('API 연결 설정에서 OpenAI 직접 연결을 허용한 뒤 다시 실행하세요.'),{code:'DIRECT_CONSENT'});
    if(new URL(settings.baseUrl).hostname==='api.openai.com'&&!settings.apiKey)throw Object.assign(Error('API 연결 설정에서 OpenAI API 키를 입력한 뒤 다시 실행하세요.'),{code:'API_KEY'});
    return WCLLM.endpoint(settings);
  }
  function reviewTransmission(node,input,reference,endpoint,signal,qualityReview) {
    const cfg=node.config||{},card=byId[node.card],source=cfg.referenceSource;
    const rows=WCEngine.documentSources(input).map(doc=>'<li>'+esc(doc.displayName||'입력 자료')+(doc.warnings?.length?' · '+esc(doc.warnings.join(' · ')):'')+'</li>');
    const preview=(label,text)=>text?'<details><summary>'+label+' · '+text.length.toLocaleString()+'자</summary><pre>'+esc(text)+'</pre></details>':'';
    const attached=source?'<p>'+esc(source.displayName)+' · '+esc(referenceOrigin(source))+' · '+esc(coverageSummary(referenceRecords.get(node.id)?.data))+'</p>':'';
    const statement=qualityReview?'입력·보조자료가 같은 사건의 의도한 판본임을 확인했고, 미제공·미확인 자료를 확인했습니다.':'표시된 서버로 이 카드의 입력과 보조자료를 전송하는 데 동의합니다.';
    return new Promise(resolve=>{
      if(signal.aborted){resolve(false);return;}
      const modal=$('dialog');
      const finish=accepted=>{
        modal.removeEventListener('close',cancel);
        signal.removeEventListener('abort',cancel);
        if(modal.open)closeDialog();
        resolve(accepted);
      };
      const cancel=()=>finish(false);
      dialog('<h2 id="dialogTitle">'+(qualityReview?'실제 업무 자료 확인':'LLM 전송 확인')+'</h2><p>'+esc(node.path||'작업')+' · '+esc(card.name)+'</p>'+
        '<p>전송 대상 <code>'+esc(endpoint)+'</code></p><p>이번 실행에서 이 카드가 반복되면 같은 서버로 후속 입력을 보냅니다.</p>'+
        (qualityReview?'<p>문서명·기준일은 입력한 값입니다. 대상 '+esc(cfg.documentLabel||'이름 미확인')+' · 기준일 '+esc(cfg.documentDate||'미확인')+' · 단계 '+esc(WCQuality.STAGES?.[cfg.documentStage]||'미확인')+'</p>':'')+
        '<div class="source-review-list">'+(rows.length?'<ul>'+rows.join('')+'</ul>':'')+preview('현재 카드 입력 확인',input?.text)+
        attached+(reference?'<p>보조자료 '+esc(cfg.referenceLabel||card.name)+' · 기준일 '+esc(cfg.referenceDate||'미확인')+'</p>'+
        preview('보조자료 확인',reference):'<p>이 카드에 제공된 보조자료 없음</p>')+'</div>'+
        '<label class="source-acknowledgement"><input id="sourceAcknowledgement" type="checkbox"> '+statement+'</label>'+
        '<div class="close-row"><button class="quiet" data-close>전송 취소</button><button class="primary" id="confirmSourcesBtn" disabled>확인하고 전송</button></div>');
      modal.addEventListener('close',cancel,{once:true});
      signal.addEventListener('abort',cancel,{once:true});
      $('sourceAcknowledgement').onchange=()=>{$('confirmSourcesBtn').disabled=!$('sourceAcknowledgement').checked;};
      $('confirmSourcesBtn').onclick=()=>{if($('sourceAcknowledgement').checked&&!signal.aborted)finish(true);};
    });
  }
  function closeDrawer(id,restoreFocus=true) {
    $(id).hidden=true;
    document.querySelectorAll('[aria-controls="'+id+'"][aria-expanded]').forEach(button=>button.setAttribute('aria-expanded','false'));
    if(!restoreFocus)return;
    const trigger=drawerTrigger?.getClientRects().length?drawerTrigger:$(id==='toolDrawer'?'toolsBtn':'workspaceBtn');
    trigger.focus({preventScroll:true});
  }
  function openDrawer(side,tab,trigger=null) {
    const tools=side==='tool',id=tools?'toolDrawer':'workspaceDrawer',scope=tools?'tool':'work';
    closeDrawer(tools?'workspaceDrawer':'toolDrawer',false);
    $(id).hidden=false;
    drawerTrigger=trigger||$(tools?'toolsBtn':'workspaceBtn');
    document.querySelectorAll('[aria-controls="'+id+'"][aria-expanded]').forEach(button=>{
      button.setAttribute('aria-expanded',String(!button.dataset.libraryTab||button.dataset.libraryTab===tab));
    });
    document.querySelectorAll('[data-'+scope+'-pane]').forEach(pane=>{pane.hidden=pane.getAttribute('data-'+scope+'-pane')!==tab;});
    document.querySelectorAll('[data-'+scope+'-tab]').forEach(button=>{
      const active=button.getAttribute('data-'+scope+'-tab')===tab;
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    });
  }
  function openCard(id) {
    const node=findNode(id);
    if(!node)return;
    if(byId[node.card].cat==='출력')return openCardOutput(id);
    if(!running&&byId[node.card].cat==='입력')return showInputStudio(id);
    return focusCardSettings();
  }
  const cardActionDetails={
    input:['자료 입력','blue','M4 3h12l4 4v14H4z M8 11h8 M8 15h8 M8 7h4'],
    output:['결과 보기','blue','M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'],
    settings:['설정','neutral','M12 3v3 M12 18v3 M3 12h3 M18 12h3 M6 6l2 2 M16 16l2 2 M6 18l2-2 M16 8l2-2 M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0 M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0'],
    duplicate:['복사','blue','M7 7h13v13H7z M16 4H4v12'],
    before:['앞에 추가','teal','M11 6l-6 6 6 6 M5 12h9 M18 8v8 M14 12h8'],
    after:['뒤에 추가','teal','M13 6l6 6-6 6 M10 12h9 M6 8v8 M2 12h8'],
    connect:['다음 연결','teal','M7 12h10 M7 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M22 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0'],
    disconnect:['연결 취소','neutral','M2 12h6 M16 12h6 M9 9l6 6 M15 9l-6 6'],
    focus:['확대','neutral','M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5 M12 9v6 M9 12h6'],
    download:['다운로드','blue','M12 3v12 M7 10l5 5 5-5 M4 16v4h16v-4'],
    remove:['삭제','danger','M6 6l12 12 M18 6L6 18'],
    close:['돌아가기','neutral','M10 6l-6 6 6 6 M4 12h11a5 5 0 0 1 5 5']
  };
  function closeCardMenu(restoreFocus=false) {
    if(!cardActions)return;
    const {trigger}=cardActions;
    cardActions=null;
    $('cardActionMenu').hidden=true;
    trigger?.setAttribute('aria-expanded','false');
    if(restoreFocus){
      if(trigger?.isConnected&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
      else (board?.viewport||$('workshop')).focus({preventScroll:true});
    }
  }
  function placeCardMenu(menu,anchor,card) {
    const viewport=board?.viewport.getBoundingClientRect()||$('track').getBoundingClientRect();
    const margin=8,gap=12;
    const bounds={left:viewport.left+margin,right:viewport.right-margin,
      top:viewport.top+margin,bottom:viewport.bottom-margin};
    const visual=window.visualViewport;
    const visualLeft=visual?.offsetLeft||0,visualTop=visual?.offsetTop||0;
    bounds.left=Math.max(bounds.left,visualLeft+margin);
    bounds.top=Math.max(bounds.top,visualTop+margin);
    bounds.right=Math.min(bounds.right,visualLeft+(visual?.width||innerWidth)-margin);
    bounds.bottom=Math.min(bounds.bottom,visualTop+(visual?.height||innerHeight)-margin);
    menu.style.maxHeight=Math.max(0,bounds.bottom-bounds.top)+'px';
    menu.style.maxWidth=Math.max(0,bounds.right-bounds.left)+'px';
    const {width,height}=menu.getBoundingClientRect();
    const rect=anchor.getBoundingClientRect();
    const overlap=(x,y,r)=>Math.max(0,Math.min(x+width,r.right)-Math.max(x,r.left))*
      Math.max(0,Math.min(y+height,r.bottom)-Math.max(y,r.top));
    const obstacles=[...document.querySelectorAll('.sketchbook-tools,#boardMinimap:not([hidden]),.studio-drawer:not([hidden])')];
    const otherCards=[...$('track').querySelectorAll('[data-step]')].filter(node=>node!==card);
    const occupied=otherCards.map(node=>node.getBoundingClientRect());
    const fixed=obstacles.map(node=>node.getBoundingClientRect());
    const centerX=rect.left+(rect.width-width)/2,centerY=rect.top+(rect.height-height)/2;
    const candidates=[[rect.right+gap,centerY],[centerX,rect.bottom+gap],
      [rect.left-width-gap,centerY],[centerX,rect.top-height-gap]];
    const best=candidates.map(([x,y])=>{
      const left=Math.max(bounds.left,Math.min(x,bounds.right-width));
      const top=Math.max(bounds.top,Math.min(y,bounds.bottom-height));
      const score=5*overlap(left,top,rect)+3*fixed.reduce((sum,r)=>sum+overlap(left,top,r),0)+
        occupied.reduce((sum,r)=>sum+overlap(left,top,r),0)+Math.abs(left-x)+Math.abs(top-y);
      return {left,top,score};
    }).sort((a,b)=>a.score-b.score)[0];
    menu.style.left=best.left+'px';
    menu.style.top=best.top+'px';
  }
  function showCardMenu(id,source) {
    const at=locate(id);
    if(!at)return;
    const wasOpen=cardActions?.id===id;
    closeCardMenu(wasOpen);
    if(wasOpen)return;
    if(selected!==id)select(id,false);
    const card=byId[at.node.card];
    const node=$('track').querySelector('[data-step="'+CSS.escape(id)+'"]');
    const visible=node?.getBoundingClientRect(),view=board?.viewport.getBoundingClientRect();
    const onBoard=visible&&(!view||(visible.right>view.left&&visible.left<view.right&&visible.bottom>view.top&&visible.top<view.bottom));
    const settingsTrigger=source===$('cardMenuBtn');
    const trigger=settingsTrigger?source:
      source?.closest('[data-select]')?node?.querySelector('[data-select]'):
      node?.querySelector('[data-card-menu]')||node?.querySelector('[data-select]');
    const anchor=onBoard?node:settingsTrigger?source:board?.viewport||$('track');
    const actions=['settings'];
    if(card.cat==='입력'&&!running)actions.unshift('input');
    if(card.cat==='출력')actions.unshift('output');
    if(!running){
      if(card.cat!=='입력')actions.push('duplicate','before');
      if(card.cat!=='출력')actions.push('after',...(board?['connect']:[]));
      if(board?.pending)actions.push('disconnect');
    }
    if(board)actions.push('focus');
    if(card.cat==='출력'&&vault.some(v=>v.nodeId===id&&v.r.runId===currentRun?.runId))actions.push('download');
    if(!running)actions.push('remove');
    actions.push('close');
    const menu=$('cardActionMenu');
    menu.innerHTML='<h2 id="cardActionTitle">'+esc(card.name)+'</h2><div class="card-action-grid">'+actions.map(action=>{
      const [label,tone,path]=cardActionDetails[action];
      return '<button type="button" data-card-action="'+action+'" class="card-action '+tone+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'+label+'</button>';
    }).join('')+'</div>';
    cardActions={id,trigger};
    trigger?.setAttribute('aria-expanded','true');
    menu.hidden=false;
    placeCardMenu(menu,anchor,node);
    menu.querySelector('button').focus({preventScroll:true});
  }
  function executeCardAction(action) {
    if(!cardActions)return;
    const {id,trigger}=cardActions;
    const at=locate(id);
    closeCardMenu(true);
    if(!at)return;
    switch(action){
      case 'close': return;
      case 'input':
      case 'output': return openCard(id);
      case 'settings': return focusCardSettings(trigger);
      case 'focus': return board?.focus([id]);
      case 'download': {
        const item=vault.find(v=>v.nodeId===id&&v.r.runId===currentRun?.runId);
        if(item)return downloadResult(item.r,item.name);
        return;
      }
    }
    if(running)return;
    switch(action){
      case 'duplicate': return duplicateCard(id);
      case 'remove': return confirmRemoveCard(id);
      case 'disconnect': return board?.cancelGesture();
      case 'connect': {
        const port=board?.el.querySelector('[data-port-out="'+CSS.escape(id)+'"]');
        if(port)board.beginConnection(port);
        return;
      }
      case 'before':
      case 'after':
        target={key:at.key,index:at.index+(action==='after'?1:0)};
        pendingCanvasPoint=null;
        renderLibrary();openDrawer('tool','cards');$('cardSearch').focus();
    }
  }

  function studioFullscreen() {
    const root=$('studioRoot');
    return document.fullscreenElement===root||root.classList.contains('studio-focus');
  }
  function syncStudioFullscreen() {
    const expanded=studioFullscreen(),exit=$('exitStudioBtn'),restore=!expanded&&document.activeElement===exit;
    exit.hidden=!expanded;
    const button=$('track').querySelector('[data-board-action="fullscreen"]');
    button?.setAttribute('aria-label',expanded?'전체 화면 종료':'스케치북 전체 화면');
    button?.setAttribute('aria-pressed',String(expanded));
    if(button)button.title=button.getAttribute('aria-label');
    if(restore)(button?.getClientRects().length?button:$('workshop')).focus({preventScroll:true});
  }
  async function toggleStudioFullscreen() {
    if(fullscreenPending)return;
    fullscreenPending=true;
    closeCardMenu();
    const root=$('studioRoot');
    try{
      if(document.fullscreenElement===root)await document.exitFullscreen();
      else if(root.classList.contains('studio-focus'))root.classList.remove('studio-focus');
      else {
        try{
          if(!document.fullscreenEnabled||!root.requestFullscreen)throw new Error('Fullscreen unavailable');
          await root.requestFullscreen();
        }catch{
          root.classList.add('studio-focus');
          toast('이 브라우저에서는 집중 모드로 작업 공간을 펼칩니다.');
        }
      }
    }catch{toast('전체 화면을 종료할 수 없습니다. 브라우저의 전체 화면 종료 키를 사용하세요.');}
    finally{fullscreenPending=false;syncStudioFullscreen();board?.resizeCamera();}
  }

  function inputCards() {
    return allNodes().filter(n=>byId[n.card].cat==='입력'||isReferenceCard(n));
  }
  function refreshInputStudio() {
    if(!inputFlow)return;
    const deferred=deferredSources(),issues=uiValidation(deferred);
    const choices=inputCards();
    const html=choices.map(n=>{
      const record=referenceRecords.get(n.id);
      const status=inputReadiness(n)?.label||(record?sourceStateLabel(record.status):
        n.config.referenceText?.trim()?'보조자료 준비':referenceRequired(n)?'보조자료 필요 · 필수':'보조자료 미제공');
      return '<button class="quiet" data-input-card="'+esc(n.id)+'" aria-pressed="'+(n.id===selected)+'">'+esc(byId[n.card].name)+' · '+esc(status)+(deferred.has(n.id)?' · 경로 진입 시 확인':'')+'</button>';
    }).join('');
    if(inputFlow.choiceHTML!==html){
      inputFlow.choiceHTML=html;
      $('inputChoices').innerHTML=html;
    }
    let destination='로컬 처리';
    if(allNodes().some(n=>byId[n.card].llm)){
      destination='LLM 카드 실행 시 연결 상태와 전송 대상 '+WCLLM.endpoint(settings)+'를 확인합니다.';
    }
    if(allNodes().some(n=>byId[n.card].cat==='KIPRIS'))destination='KIPRIS PLUS · 출원번호 13자리 입력 후 전송 승인. '+(destination==='로컬 처리'?'':destination);
    $('inputDestination').textContent=issues[0]?.msg||destination;
    $('stopInputRead').hidden=!hasPendingSources();
    $('continueRun').hidden=!inputFlow.run;
    $('continueRun').disabled=!!issues.length;
  }
  function selectInputCard(id) {
    select(id,false);
    $('inputEditor').scrollIntoView({block:'nearest'});
  }
  function showInputStudio(id,run=false) {
    if(running)return;
    inputFlow={run,choiceHTML:null};
    $('inputWorkTitle').textContent=title;
    $('inputEditor').append($('inspector'));
    selectInputCard(id);
    refreshInputStudio();
    if(!$('inputStudio').open)$('inputStudio').showModal();
  }
  function closeInputStudio() {
    if(!inputFlow)return;
    inputFlow=null;
    $('detailPanel').append($('inspector'));
    if($('inputStudio').open)$('inputStudio').close();
    renderInspector();
  }
  function confirmStudioRun() {
    if(running||!inputFlow?.run)return;
    if(uiValidation().length)return refreshInputStudio();
    closeInputStudio();
    return runPipeline();
  }

  function openCardOutput(id) {
    if(running||pendingApproval)return focusCardSettings();
    const node=findNode(id);
    if(!node)return;
    const record=runRecords.find(r=>r.runId===currentRun?.runId);
    showOutputStudio(record,id);
  }
  function showOutputStudio(record,nodeId=null,itemId=null) {
    if(running)return;
    const entries=vault.filter(item=>item.r.runId===record?.runId&&(!nodeId||item.nodeId===nodeId)).reverse();
    outputFlow={record,entries,item:null};
    const choices=$('outputChoices');
    choices.hidden=entries.length<2;
    choices.replaceChildren(...entries.map((item,index)=>{
      const label=item.title|| (isScreenResult(item)?'화면 결과':'파일');
      const path=item.path?.replace(/^작업(?: \/ |$)/,'').replace(/(항목|반복) (\d+) \/ (\d+)/g,'$1 $2회/$3회');
      const shorten=(value,limit)=>value.length>limit?value.slice(0,limit-1)+'…':value;
      const labelParts=[String(index+1),shorten(label,24),path&&shorten(path,36),outputType(item.r)].filter(Boolean);
      const option=new Option(labelParts.join(' · '),item.id);
      option.dataset.outputId=item.id;
      return option;
    }));
    $('outputViewer').append($('monitorContent'));
    $('outputZip').hidden=!record||!entries.length;
    selectStudioOutput(entries.find(item=>item.id===itemId)||entries[0]||null);
    if(!$('outputStudio').open)$('outputStudio').showModal();
    const initial=$('outputViewer').querySelector('.delivery-primary,.delivery-paper')||$('closeOutputStudio');
    initial.focus({preventScroll:true});
  }
  function selectStudioOutput(item) {
    outputFlow.item=item;
    lessonUI?.viewed(outputFlow.record,item);
    $('outputChoices').value=item?.id||'';
    $('outputStudioTitle').textContent=!item?'결과 스튜디오':isScreenResult(item)?'화면 결과':'파일 결과';
    $('outputFeedback').textContent='';
    renderMonitor();
    $('outputViewer').scrollTop=0;
  }
  function isScreenResult(item) {
    // Retained results remain viewable even after their source card is removed.
    return item.screen||item.r.diagnosticOnly||(!item.nodeId&&item.r.type==='text');
  }
  function outputType(result) {
    return (suffix[result.type]||result.type).toUpperCase();
  }
  function studioDelivery(item,payload,state,metadata,review,body) {
    const screen=isScreenResult(item),packaged=needsSourcePackage(payload);
    const complete=state==='completed'&&!payload.diagnosticOnly;
    const name=downloadName(payload,item.name);
    const label=name.replace('_'+payload.runId+'_','_');
    const heading=payload.diagnosticOnly?'응답 진단':!complete?'미완료 결과':
      screen?'결과가 준비되었어요':'파일이 준비되었어요';
    const download='<button id="downloadStep" class="'+(screen?'quiet':'delivery-primary')+'">'+
      '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>'+
      (payload.diagnosticOnly?'진단 받기':packaged?'원본과 추출 안내 ZIP':complete?'파일 받기':'미완료 결과 받기')+'</button>';
    const copy=payload.text?'<button id="copyOutput" class="'+(screen?'delivery-primary':'quiet')+'">결과 복사</button>':'';
    const badge='<div class="delivery-name"><b>'+esc(outputType(payload))+(packaged?' · ZIP':'')+'</b><span title="'+esc(label)+'">'+esc(label)+'</span></div>';
    const draft=payload.aiDraft||payload.citations||payload.diagnosticOnly
      ?'<aside class="delivery-review" aria-label="AI 초안 검토 상태"><strong>AI 초안 · 사람 검토 필요</strong>'+
        '<p>'+WCEngine.citationSummary(payload.citations).map(esc).join(' · ')+'</p>'+
        '<p>문구 대조만으로 법률적·기술적 판단의 타당성을 확인할 수 없습니다.</p></aside>':'';
    const art=complete?'<img src="assets/'+(screen?'result':'robot-happy')+'.webp" alt="">':'';
    return '<section class="delivery '+(screen?'reading':'pickup')+'">'+
      '<div class="delivery-hero">'+art+'<h3>'+heading+'</h3>'+(screen?copy:download+badge)+'</div>'+
      draft+review+'<div class="delivery-paper" role="region" aria-label="'+(screen?'결과 본문':'파일 미리보기')+'" tabindex="0">'+body+'</div>'+
      '<div class="delivery-tools">'+(screen?download:copy)+'</div>'+
      '<details class="delivery-details"><summary>상세 정보</summary>'+
      '<p>'+esc(item.title?item.title+' · ':'')+esc(item.path)+' · '+esc(item.r.engine||'')+' · '+esc(item.r.executionId||'')+'</p>'+
      metadata+'</details></section>';
  }
  function closeOutputStudio() {
    if(!outputFlow)return;
    outputFlow=null;
    document.querySelector('.monitor').append($('monitorContent'));
    if($('outputStudio').open)$('outputStudio').close();
    renderMonitor();
  }
  async function previewOutputPDF(blob) {
    pdfViewerController?.abort();
    const controller=new AbortController(),signal=controller.signal,container=$('pdfFrame');
    pdfViewerController=controller;
    $('previewPDF').disabled=true;
    container.textContent='PDF 미리보기 준비 중…';
    try{
      const pdf=await WCPDF.preview(blob,signal);
      if(signal.aborted)return;
      container.innerHTML='<div class="actions pdf-preview-controls"><button class="quiet" data-pdf-nav="-1">이전 쪽</button><span class="pdf-page" role="status"></span><button class="quiet" data-pdf-nav="1">다음 쪽</button><button class="quiet" data-pdf-zoom="-1" aria-label="PDF 축소">−</button><button class="quiet" data-pdf-zoom="1" aria-label="PDF 확대">＋</button></div><div class="pdf-canvas-scroll"></div>';
      let pageNumber=1,zoom=1,render=null,sequence=0;
      const scroll=container.querySelector('.pdf-canvas-scroll');
      signal.addEventListener('abort',()=>render?.cancel(),{once:true});
      async function paint(){
        const id=++sequence;
        render?.cancel();
        try{
          const page=await pdf.getPage(pageNumber);
          if(signal.aborted||sequence!==id)return;
          const original=page.getViewport({scale:1});
          const fit=Math.min(1.5,(scroll.clientWidth||600)/original.width);
          const scale=Math.min(fit*zoom,Math.sqrt(4500000/(original.width*original.height)));
          const viewport=page.getViewport({scale});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          canvas.setAttribute('aria-label','PDF '+pageNumber+'쪽');
          render=page.render({canvas,canvasContext:canvas.getContext('2d'),viewport});
          await render.promise;
          if(signal.aborted||sequence!==id)return;
          scroll.replaceChildren(canvas);
          container.querySelector('.pdf-page').textContent=pageNumber+' / '+pdf.numPages+'쪽 · '+Math.round(zoom*100)+'%';
        }catch(error){
          if(!signal.aborted&&sequence===id&&error.name!=='RenderingCancelledException')scroll.textContent='이 쪽을 표시하지 못했습니다. 다운로드한 PDF에서 확인하세요.';
        }
      }
      container.querySelectorAll('.pdf-preview-controls button').forEach(button=>button.onclick=()=>{
        if(button.dataset.pdfNav)pageNumber=Math.max(1,Math.min(pdf.numPages,pageNumber+Number(button.dataset.pdfNav)));
        else zoom=Math.max(.55,Math.min(3,zoom+Number(button.dataset.pdfZoom)*.25));
        void paint();
      });
      await paint();
    }catch{
      if(!signal.aborted)container.textContent='PDF 미리보기를 열 수 없습니다. 파일을 내려받아 확인하세요.';
    }
  }
  function renderStudioFormat(result) {
    const parent=$('monitorContent'),preview=parent.querySelector('.preview-text');
    if(result.type==='csv'&&result.text){
      try{
        const rows=WCEngine.parseCSV(result.text),table=document.createElement('table'),wrapper=document.createElement('div');
        wrapper.className='studio-table';wrapper.tabIndex=0;wrapper.setAttribute('aria-label','CSV 표 미리보기');
        for(const row of rows.slice(0,100)){
          const tr=table.insertRow();
          for(const value of row.slice(0,30))tr.insertCell().textContent=value.slice(0,2000);
        }
        wrapper.append(table);
        const raw=document.createElement('details');
        raw.innerHTML='<summary>CSV 원문 보기</summary>';
        preview.before(wrapper,raw);raw.append(preview);
        if(rows.length>100||rows[0]?.length>30){
          const limit=document.createElement('p');limit.textContent='처음 100행 · 30열까지 표시합니다.';wrapper.after(limit);
        }
      }catch{ /* Preserve the original text when a partial CSV cannot be parsed. */ }
    }
    if(result.type==='text'&&result.text?.length<=40000&&/^(?:#{1,6} |[-*] )/m.test(result.text)){
      const lines=result.text.split('\n');
      if(lines.length>1000)return;
      const formatted=document.createElement('div');
      formatted.className='studio-formatted';
      for(const line of lines){
        const heading=line.match(/^(#{1,6}) (.*)$/);
        const el=document.createElement(heading?'h'+Math.min(6,heading[1].length+2):'div');
        el.textContent=heading?heading[2]:line.replace(/^[-*] /,'• ');
        formatted.append(el);
      }
      const original=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent='원문 보기';preview.before(formatted,original);original.append(summary,preview);
    }
  }

  function enablePaletteDrag() {
    const list=$('cardList');
    let dragState=null;
    let suppressedCard=null;
    list.addEventListener('pointerdown',event=>{
      suppressedCard=null;
      if(running||!board||event.pointerType==='mouse'||dragState||!event.target.closest('.touch-card-grip'))return;
      const button=event.target.closest('[data-card]');
      if(!button)return;
      dragState={id:event.pointerId,card:button.dataset.card,x:event.clientX,y:event.clientY,marker:null};
      list.setPointerCapture(event.pointerId);
    });
    list.addEventListener('pointermove',event=>{
      const state=dragState;
      if(state?.id!==event.pointerId)return;
      if(!state.marker&&Math.hypot(event.clientX-state.x,event.clientY-state.y)>10){
        state.marker=document.createElement('span');
        state.marker.className='palette-drag-label';
        state.marker.textContent=byId[state.card].name;
        $('studioRoot').append(state.marker);
        $('toolDrawer').classList.add('palette-drag-active');
      }
      if(state.marker)state.marker.style.transform='translate('+event.clientX+'px,'+event.clientY+'px)';
    });
    const finish=(event,cancel=false)=>{
      const state=dragState;
      if(state?.id!==event.pointerId)return;
      dragState=null;
      $('toolDrawer').classList.remove('palette-drag-active');
      if(!state.marker)return;
      state.marker.remove();
      suppressedCard=state.card;
      if(cancel||running||!board)return;
      const bounds=board.viewport.getBoundingClientRect();
      if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)return;
      const point=board.worldPoint(event);
      addCard(state.card,null,{x:point.x-WCSpatial.NODE_WIDTH/2,y:point.y-WCSpatial.NODE_HEIGHT/2});
    };
    list.addEventListener('pointerup',event=>finish(event));
    list.addEventListener('pointercancel',event=>finish(event,true));
    list.addEventListener('lostpointercapture',event=>finish(event,true));
    list.addEventListener('click',event=>{
      if(suppressedCard===event.target.closest('[data-card]')?.dataset.card){
        event.preventDefault();event.stopImmediatePropagation();suppressedCard=null;
      }
    },true);
  }

  function initializeStudio() {
    const media=matchMedia('(prefers-color-scheme: dark)'),prefs=readJSON('workcraft.studio.v1')||{};
    $('themeChoice').value=['system','light','dark'].includes(prefs.theme)?prefs.theme:'light';
    $('autoCloseDrawer').checked=prefs.autoClose!==false;
    const applyTheme=()=>{
      const choice=$('themeChoice').value;
      const theme=choice==='system'?(media.matches?'dark':'light'):choice;
      document.documentElement.dataset.studioTheme=theme;
      document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#101c2d':'#f6f9fc';
    };
    const savePreferences=()=>{
      applyTheme();
      try{localStorage.setItem('workcraft.studio.v1',JSON.stringify({theme:$('themeChoice').value,autoClose:$('autoCloseDrawer').checked}));}catch{}
    };
    enablePaletteDrag();
    applyTheme();media.addEventListener?.('change',applyTheme);
    $('themeChoice').onchange=savePreferences;$('autoCloseDrawer').onchange=savePreferences;
    $('studioVersion').textContent='WorkCraft '+WORKCRAFT_VERSION+' · Interactive Tutorial Studio';
    document.querySelectorAll('[data-library-tab]').forEach(button=>button.onclick=()=>{
      const tab=button.dataset.libraryTab;
      if(button.getAttribute('aria-expanded')==='true')return closeDrawer('toolDrawer');
      openDrawer('tool',tab,button);
      if(tab==='cards')$('cardSearch').focus({preventScroll:true});
      else if(tab==='tutorial')lessonUI.library();
      else if(tab==='designs')$('savedBtn').focus({preventScroll:true});
    });
    $('exitStudioBtn').onclick=toggleStudioFullscreen;
    document.addEventListener('fullscreenchange',()=>{
      closeCardMenu();syncStudioFullscreen();board?.resizeCamera();
    });
    const actionMenu=$('cardActionMenu');
    actionMenu.onclick=event=>{
      const action=event.target.closest('[data-card-action]');
      if(action)executeCardAction(action.dataset.cardAction);
    };
    document.addEventListener('pointerdown',event=>{
      if(!actionMenu.contains(event.target)&&!event.target.closest('[data-card-menu],#cardMenuBtn'))closeCardMenu();
    },true);
    document.addEventListener('focusin',event=>{
      if(!actionMenu.contains(event.target)&&event.target!==cardActions?.trigger)closeCardMenu();
    });
    window.addEventListener('resize',()=>closeCardMenu(true));
    window.visualViewport?.addEventListener('resize',()=>closeCardMenu(true));
    $('track').addEventListener('scroll',()=>closeCardMenu(true));
    $('workspaceBtn').onclick=()=> $('workspaceDrawer').hidden?openDrawer('workspace',pendingApproval?'execution':'settings',$('workspaceBtn')):closeDrawer('workspaceDrawer');
    document.querySelectorAll('[data-tool-tab]').forEach(b=>b.onclick=()=>openDrawer('tool',b.dataset.toolTab,drawerTrigger));
    document.querySelectorAll('[data-work-tab]').forEach(b=>b.onclick=()=>openDrawer('workspace',b.dataset.workTab,drawerTrigger));
    document.querySelectorAll('[data-close-drawer]').forEach(b=>b.onclick=()=>closeDrawer(b.dataset.closeDrawer));
    document.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||event.defaultPrevented||document.querySelector('dialog[open]'))return;
      if(cardActions){event.preventDefault();return closeCardMenu(true);}
      const drawer=['toolDrawer','workspaceDrawer'].find(id=>!$(id).hidden);
      if(drawer){event.preventDefault();return closeDrawer(drawer);}
      if($('studioRoot').classList.contains('studio-focus')){event.preventDefault();toggleStudioFullscreen();}
    });
    $('newMenuBtn').onclick=()=>replaceWork(()=>{newPipeline();closeDrawer('toolDrawer',false);});
    $('saveMenuBtn').onclick=saveDesign;
    $('saveDesignBtn').onclick=saveDesign;
    $('importDesignBtn').onclick=()=>{if(running)return;$('importPicker').value='';$('importPicker').click();};
    $('rescueDesign').onclick=()=>$('exportDesignsBtn').click();
    $('exportDesignsBtn').onclick=()=>download(new Blob([WCDesigns.exportDesigns(steps.length?[currentDesign()]:storage.saved)],{type:'application/json'}),steps.length?'workcraft-design-v4.json':'workcraft-designs-v4.json');
    $('editSelectedBtn').onclick=()=>selected&&openCard(selected);
    $('cardMenuBtn').onclick=e=>selected&&showCardMenu(selected,e.currentTarget);
    $('inputChoices').onclick=e=>{
      const button=e.target.closest('[data-input-card]');
      if(button){selectInputCard(button.dataset.inputCard);$('inputChoices').querySelector('[aria-pressed="true"]')?.focus();}
    };
    $('inputStudio').addEventListener('close',()=>{if(!$('inputStudio').open)closeInputStudio();});
    $('closeInputStudio').onclick=closeInputStudio;
    $('stopInputRead').onclick=stop;
    $('continueRun').onclick=confirmStudioRun;
    $('expandInput').onclick=()=>{
      const expanded=$('inputStudio').classList.toggle('full-editor');
      $('expandInput').setAttribute('aria-pressed',String(expanded));
      $('expandInput').textContent=expanded?'기본 크기':'전체 화면';
    };
    $('outputChoices').onchange=e=>selectStudioOutput(outputFlow.entries.find(item=>item.id===e.target.value));
    $('outputStudio').addEventListener('close',()=>{if(!$('outputStudio').open)closeOutputStudio();});
    $('closeOutputStudio').onclick=closeOutputStudio;
    $('outputZip').onclick=()=>outputFlow?.record&&showResultZip(outputFlow.record.runId);
    const resizeModal=()=>document.documentElement.style.setProperty('--studio-visual-height',(window.visualViewport?.height||innerHeight)+'px');
    window.visualViewport?.addEventListener('resize',resizeModal);resizeModal();
    window.WorkCraftStudio={
      refreshConnection:()=>{renderHeader();refreshInputStudio();},
      installHelp:()=>dialog('<h2 id="dialogTitle">WorkCraft 설치</h2><p>Android Chrome에서는 브라우저 메뉴에서 앱 설치 또는 홈 화면에 추가를 선택하세요. PC에서는 주소 표시줄의 설치 아이콘을 사용할 수 있습니다.</p><div class="close-row"><button data-close class="quiet">닫기</button></div>'),
      updateBlockReason:()=>{
        if(ordinary)return '튜토리얼을 종료하고 원래 작업으로 돌아간 뒤 업데이트하세요.';
        if(running||testController||packageController||hasPendingSources())return '실행 또는 문서 처리가 끝난 후 업데이트할 수 있습니다.';
        if(document.querySelector('dialog[open]')||board?.gesture)return '열린 편집을 마친 후 업데이트할 수 있습니다.';
        const hasSources=files.size||referenceRecords.size||allNodes().some(n=>{
          const cfg=n.config;
          return !cfg.demoRecipe&&(cfg.referenceText||cfg.reference||
            (n.card==='in_keyboard'&&cfg.sourceMode!=='sample'&&cfg.text)||
            cfg.outputFilename||cfg.outputTitle);
        });
        if(hasSources||vault.length||runRecords.length)return '현재 창의 원문이나 결과를 먼저 내려받고 작업을 정리한 후 업데이트하세요.';
        if(!saveLocal())return '설계도를 저장하지 못했습니다. JSON으로 내보낸 후 다시 열어 주세요.';
        return '';
      }
    };
    $('checkUpdateBtn').onclick=async()=>{
      try{if(await window.WorkCraftStudio.checkUpdate?.())toast('현재 버전을 사용 중입니다.');}
      catch{toast('온라인 상태에서 업데이트를 다시 확인하세요.');}
    };
  }
  function execute() {
    if(running)return;
    if(structureIssues().length)return showValidation();
    if(allNodes().some(n=>byId[n.card].cat==='KIPRIS')&&!WCKipris.ready()){showSettings();$('kpKey').focus();$('kpStatus').textContent='키를 저장한 후 실행을 다시 누르세요.';return;}
    const available=inputCards();
    const retryNode=currentRun?.errorCode==='SOURCE_REQUIRED'?currentRun.trace.failure?.nodeId:null;
    const first=available.find(n=>inputReadiness(n)?.issue)||available.find(n=>n.id===retryNode&&sourceIssue(n))||available[0];
    if(first)showInputStudio(first.id,true);
  }
  async function runPipeline() {
    if(running)return;
    if(uiValidation().length)return showValidation();
    // Pending extraction cannot modify the run's source snapshot. Required inputs are already ready.
    abortSourceReads();
    resetRun();running=true;controller=new AbortController();const runController=controller,runSettings={...settings};
    const authorizedNodes=new Set(),qualityReview=hasQuality()&&!isPractice();
    const record={schemaVersion:1,runId:WCEngine.newRunId(),workId,title,fileBase:baseName(),startedAt:new Date().toISOString(),status:'preparing',outputSerial:0,sourceCatalog:[],sourceIds:[],events:[],drafts:[],reviews:[]};
    record.trace=WCEngine.createExecutionTrace(steps,record.runId);record.followExecution=true;record.previewPinned=false;record.previewNodeId=selected;
    currentRun=record;runRecords.unshift(record);view='result';runText='실행 준비';log('파이프라인 실행 시작 · '+record.runId);
    const active=()=>running&&currentRun===record&&controller===runController;
    const rememberSources=result=>{for(const source of WCEngine.documentSources(result)){if(!record.sourceCatalog.some(d=>JSON.stringify(d)===JSON.stringify(source)))record.sourceCatalog.push(source);}record.sourceIds=[...new Set(record.sourceCatalog.map(d=>d.sourceId).filter(Boolean))];};
    try {
      trimResults(record);
      renderAll();
      executionClock=setInterval(()=>{if(running&&currentRun===record)renderExecutionDisplay();},1000);
      record.designDigest=await WCEngine.digestText(JSON.stringify(snapshotNodes(steps)),runController.signal);
      if(runController.signal.aborted){const error=Error('사용자가 실행을 중단했습니다.');error.name='AbortError';throw error;}
      if(!active())return;
      record.status='running';runText='실행 시작';
      const execution=await WCEngine.execute(steps,{
        runId:record.runId,signal:runController.signal,allowNet:storage.allowNet,llmSettings:runSettings,getInput,
        beforeNode:node=>{
          const issue=sourceIssue(node);
          if(issue)throw Object.assign(Error(issue+' 해당 카드에 자료를 준비한 뒤 다시 실행하세요.'),{code:'SOURCE_REQUIRED'});
        },
        beforeLLM:async({node,input,reference,referenceSource,meta})=>{
          const endpoint=checkLLMConnection(runSettings);
          if(authorizedNodes.has(node.id))return;
          record.status='waiting-review';runText='LLM 전송 확인 대기';renderExecutionDisplay();renderVault();
          const accepted=await reviewTransmission(node,input,reference,endpoint,runController.signal,qualityReview);
          const at=new Date().toISOString();
          record.reviews.push({kind:'llm-transmission',card:node.card,executionId:meta.executionId,path:node.path,
            decision:accepted?'approved':runController.signal.aborted?'cancelled':'rejected',at,
            sourceIds:[...new Set(WCEngine.documentSources(input,referenceSource).map(doc=>doc.sourceId).filter(Boolean))]});
          if(!accepted)throw Object.assign(Error('LLM 전송을 취소했습니다.'),{code:'REVIEW_REJECTED'});
          checkLLMConnection(runSettings);
          authorizedNodes.add(node.id);
          if(qualityReview&&!record.sourceReview)record.sourceReview={acknowledgedAt:at,designDigest:record.designDigest};
          Object.assign(record,{model:runSettings.model,apiMode:runSettings.apiMode,transport:runSettings.transport,status:'running'});
          runText=byId[node.card].name+' 실행 중';renderExecutionDisplay();
        },
        getReferenceEvidence:(node,text)=>{
          const input=referenceRecords.get(node.id);
          return input?.originalText===text?input.data:null;
        },
        confirm:async(text,node,payload)=>{
          if(!active()||runController.signal.aborted)return false;
          view='result';record.status='waiting-review';runText='검토 승인 대기';
          return new Promise(resolve=>{
            pendingApproval={node,payload:payload||{type:'text',text,engine:'사용자 검토 대기',runId:record.runId},resolve:accepted=>{
              const event=record.trace.latest.get(node.id);
              record.reviews.push({card:node.card,executionId:event?.executionId,path:event?.path,decision:accepted?'approved':runController.signal.aborted?'cancelled':'rejected',at:new Date().toISOString(),sourceIds:WCEngine.documentSources(payload).map(d=>d.sourceId)});
              resolve(accepted);
            }};
            renderExecutionDisplay();renderSelectedOutputResult();renderMonitor();renderVault();
            openDrawer('workspace','execution');
            $('approveGate')?.focus();
          });
        },
        onExecution:event=>{
          if(!active()||(runController.signal.aborted&&(['started','waiting-review','completed','skipped'].includes(event.event)||event.completedOperation)))return;
          if(!WCEngine.observeExecution(record.trace,event))return;
          executions=record.trace.started;
          if(record.events.length<1600)record.events.push({...event,card:findNode(event.nodeId)?.card});else record.eventsTruncated=true;
        },
        onNode:(n,event,result,path,meta)=>{
          if(!active()||(runController.signal.aborted&&['running','waiting','done','skipped'].includes(event)))return;
          n.status=event==='done'&&result?.complete===false?'partial':event;n.path=path;
          const suffix=' · '+path+' · '+(meta?.executionId||'');
          if(event==='done'){
            const nodeResults=allNodes().filter(other=>other!==n&&other.result).map(other=>other.result);
            const blobs=new Set(),texts=new Set();
            let intermediate=0;
            for(const output of [...nodeResults,result]){
              if(output.blob&&!blobs.has(output.blob)){blobs.add(output.blob);intermediate+=output.blob.size;}
              if(output.text&&!texts.has(output.text)){texts.add(output.text);intermediate+=2*output.text.length;}
            }
            if(intermediate>RESULT_BYTES)throw Object.assign(Error('실행 중 카드 결과가 96 MiB를 초과했습니다. 문서 범위 또는 출력 카드 수를 줄이세요.'),{code:'RESULT_LIMIT'});
            if(byId[n.card].llm)retainDraft(record,n,result,path);
            record.status='running';n.result=result;delete n.outputNeedsRerun;rememberSources(result);
            if(!record.previewPinned){currentResult=result;record.previewNodeId=n.id;}
            log(byId[n.card].name+' '+(n.status==='partial'?'부분 결과':'완료')+suffix,n.status==='partial'?'warning':'done');
          }
          if(event==='running'){record.status='running';delete n.result;delete n.error;runText=byId[n.card].name+' 실행 중';log(byId[n.card].name+' 시작'+suffix);}
          if(event==='waiting'){runText='검토 승인 대기';log(byId[n.card].name+' 검토 대기'+suffix);}
          if(event==='skipped'){delete n.result;delete n.error;log(byId[n.card].name+' 건너뜀'+suffix);}
          if(event==='error'||event==='partial'||event==='stopped'){
            n.error=result?.message||String(result);
            if(result?.partialResult){n.result=result.partialResult;rememberSources(result.partialResult);
              if(byId[n.card].llm)retainDraft(record,n,result.partialResult,path);
              if(!record.previewPinned){currentResult=result.partialResult;record.previewNodeId=n.id;}}
            log(n.error+suffix,event==='partial'?'warning':'error');
          }
          // Do not rebuild the editor or change its selection on execution events.
          renderExecutionDisplay();board?.renderWires();
          if(record.followExecution&&['running','waiting'].includes(event)&&!runController.signal.aborted)focusExecution();
          if(!record.previewPinned||record.previewNodeId===n.id||view==='log')renderMonitor();
          if(selected===n.id)renderSelectedOutputResult();
        },
        onProgress:info=>{if(active()&&!runController.signal.aborted)executions=info.executions;},
        onOutput:(node,result,path)=>{
          if(!active()||runController.signal.aborted)return;
          rememberSources(result);retainResult(record,result,path,node);
          if(selected===node.id)renderSelectedOutputResult();
          if(view==='result'&&record.previewNodeId===node.id)renderMonitor();
          renderVault();
        }
      });
      if(!active())return;
      record.status=execution.status;storage.count++;runText=record.status==='partial'?'부분 결과 · 입력 확인 필요':'실행 완료';
      log(runText+' · 출력물 '+record.outputSerial+'개',record.status==='partial'?'warning':'done');
      toast(record.status==='partial'?'읽지 못한 문서 범위가 있습니다. 부분 결과와 원문을 함께 확인하세요.':'제작 완료! '+record.outputSerial+'개 결과를 확인하세요.');saveLocal();
    } catch(error) {
      if(!active())return;
      record.status=WCEngine.classifyRunError(error,runController.signal);record.error=error.message;
      record.errorCode=error.code||'WORKFLOW_ERROR';
      runText=record.status==='partial'?'부분 결과 · 입력 확인 필요':runNames[record.status];
      allNodes().filter(n=>['running','waiting'].includes(n.status)).forEach(n=>{n.status=record.status==='cancelled'?'stopped':record.status==='partial'?'partial':'error';n.error=error.message;});
      if(!record.previewPinned&&record.trace.failure)record.previewNodeId=record.trace.failure.nodeId;
      if(record.status==='partial'&&error.partialResult){if(!record.previewPinned){currentResult=error.partialResult;record.previewNodeId=null;}rememberSources(error.partialResult);try{retainResult(record,error.partialResult,error.path||'작업');}catch(limit){log(limit.message,'warning');}}
      if(error.warnings?.length)log(error.warnings.join(' · '),'warning');
      log(error.message,record.status==='partial'?'warning':'error');toast(error.message);
    } finally {if(active()){record.finishedAt=new Date().toISOString();clearInterval(executionClock);executionClock=null;if(!record.previewPinned)selected=record.previewNodeId;running=false;controller=null;pendingApproval=null;renderAll();
      if(vault.some(v=>v.r.runId===record.runId)&&record.status!=='cancelled')showOutputStudio(record);
    }}
  }
  function showValidation() {
    const errors=uiValidation();
    const repairFor=id=>{const at=locate(id);return at?connectionPlan(at.node.card,{key:at.key,index:at.index}).converter:null;};
    dialog('<h2 id="dialogTitle">연결 확인</h2>'+(errors.length?'<p>항목을 누르면 해당 카드로 이동합니다. 문서 형식이 맞지 않으면 필요한 변환 카드를 바로 연결할 수 있습니다.</p>'+errors.map(e=>{const repair=e.id&&!e.source?repairFor(e.id):null;return '<div class="validation-item"><button class="validation-row" data-error-node="'+esc(e.id||'')+'">'+esc(e.msg)+'</button>'+(repair?'<button class="quiet" data-repair-node="'+esc(e.id)+'">＋ '+esc(byId[repair].name)+' 연결</button>':'')+'</div>';}).join(''):'<p>모든 경로의 입력·출력 형식이 연결되었습니다.</p>')+'<div class="close-row"><button class="quiet" data-close>닫기</button></div>');
    $('dialogBody').querySelectorAll('[data-error-node]').forEach(b=>b.onclick=()=>{closeDialog();if(b.dataset.errorNode){select(b.dataset.errorNode,false);if(board)board.focus([b.dataset.errorNode]);focusCardSettings();}});
    $('dialogBody').querySelectorAll('[data-repair-node]').forEach(b=>b.onclick=()=>{if(running)return;const at=locate(b.dataset.repairNode),converter=repairFor(b.dataset.repairNode);if(!at||!converter)return;closeDialog();addCard(converter,{key:at.key,index:at.index});});
  }
  function saveDesign() {
    if(running||!steps.length)return;
    dialog('<h2 id="dialogTitle">나의 설계도로 저장</h2><p>카드 위치·화면 배율·영역 이름·분기·반복 설정과 업무 지시문을 이 브라우저에 보관합니다. 입력한 원문, 참조 문서, 파일, 결과, API 키는 설계도에 포함되지 않습니다.</p><label for="designName">설계도 이름</label><input id="designName" maxlength="80" value="'+esc(title)+'"><div class="close-row"><button class="quiet" data-close>취소</button><button class="primary" id="confirmSave">저장</button></div>');
    $('confirmSave').onclick=()=>{
      try{
        const entry=WCDesigns.sanitizeDesign(currentDesign($('designName').value||'나의 설계도'));
        const previous=storage.saved,previousTitle=title;
        if(ordinary&&previous.some(d=>d.name===entry.name)){
          $('designName').focus();
          return toast('이미 저장된 이름입니다. 학습 설계도에 새 이름을 붙여 주세요.');
        }
        if(ordinary&&previous.length>=40)return toast('설계도 40개가 저장되어 있어요. JSON으로 내보내 주세요.');
        storage.saved=[entry,...previous.filter(d=>d.name!==entry.name)].slice(0,40);
        title=entry.name;
        const saved=saveLocal();
        if(ordinary&&!saved){storage.saved=previous;title=previousTitle;}
        closeDialog();renderTrack();
        if(saved){lessonUI?.saved();toast('설계도를 저장했습니다.');}
      }catch(e){toast(e.message);}
    };
  }
  function showSaved() {
    const notice=ordinary?'<p>학습 중에는 설계도를 삭제할 수 없습니다. 종료 후 관리해 주세요.</p>':'';
    dialog('<h2 id="dialogTitle">나의 설계도</h2>'+notice+'<p>설계도는 현재 브라우저에 저장됩니다. JSON으로 내보내면 다른 PC에서도 사용할 수 있습니다. 기존 v2/v3 설계도도 가져올 수 있습니다.</p>'+
      (storage.saved.length?storage.saved.map((d,i)=>'<div class="saved-row"><strong>'+esc(d.name)+'</strong><small>'+WCDesigns.sanitizeNodes(d.steps||d.cards).length+'개 최상위 카드</small><button class="quiet" data-load="'+i+'" '+(running?'disabled':'')+'>불러오기</button><button class="quiet danger" data-delete-design="'+i+'" '+(ordinary?'disabled':'')+'>삭제</button></div>').join(''):'<div class="empty">저장된 설계도가 없습니다.</div>')+
      '<div class="close-row"><button class="quiet" id="importDesign" '+(running?'disabled':'')+'>JSON 가져오기</button><button class="quiet" id="exportCurrent" '+(!steps.length?'disabled':'')+'>현재 설계도 내보내기</button><button class="quiet" id="exportDesigns">전체 백업</button><button class="quiet" data-close>닫기</button></div>');
    $('dialogBody').querySelectorAll('[data-load]').forEach(b=>b.onclick=()=>{const design=storage.saved[Number(b.dataset.load)];if(design)replaceWork(()=>{loadDesign(design);closeDrawer('toolDrawer',false);});});
    $('dialogBody').querySelectorAll('[data-delete-design]').forEach(b=>b.onclick=()=>{if(ordinary)return;storage.saved.splice(Number(b.dataset.deleteDesign),1);saveLocal();showSaved();});
    $('importDesign').onclick=()=>{$('importPicker').value='';$('importPicker').click();};
    $('exportCurrent').onclick=()=>download(new Blob([WCDesigns.exportDesigns([currentDesign()])],{type:'application/json'}),'workcraft-design-v4.json');
    $('exportDesigns').onclick=()=>download(new Blob([WCDesigns.exportDesigns(storage.saved)],{type:'application/json'}),'workcraft-designs-v4.json');
  }
  function settingField(label,key,value,options={}) {
    const id='setting_'+key;
    if(options.select)return '<label for="'+id+'">'+esc(label)+'</label><select id="'+id+'">'+options.select.map(([v,t])=>'<option value="'+esc(v)+'" '+(String(value)===String(v)?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select>';
    return '<label for="'+id+'">'+esc(label)+'</label><input id="'+id+'" type="'+(options.type||'text')+'" value="'+esc(value??'')+'" '+(options.type==='number'?'min="'+(options.min??16)+'" max="'+(options.max||1000000)+'" step="'+(options.step||1)+'"':'')+' autocomplete="'+(key==='apiKey'?'new-password':'off')+'" spellcheck="false">';
  }
  function showSettings() {
    if(running)return;
    dialog('<h2 id="dialogTitle">API 연결 설정</h2><div class="field-meta"><h3>LLM API</h3><button class="text-button" id="kpJump">KIPRIS PLUS 설정으로 이동 ↓</button></div>'+
      '<div class="preset-row"><button class="quiet" data-preset="moip">기관 LLM · GPT-OSS 120B</button><button class="quiet" data-preset="luna">OpenAI · GPT-6 Luna</button><button class="quiet" data-preset="custom">직접 설정</button></div>'+
      '<div class="settings-grid"><div class="full">'+settingField('BASE URL','baseUrl',settings.baseUrl)+'</div>'+
      '<div>'+settingField('MODEL','model',settings.model)+'</div><div>'+settingField('최대 출력 토큰 (기본 30,000)','maxTokens',settings.maxTokens,{type:'number'})+'</div>'+
      '<div class="full">'+settingField('LLM API 키','apiKey',settings.apiKey,{type:'password'})+'<div class="field-meta"><label class="check-label"><input type="checkbox" id="rememberKey" '+(settings.rememberKey?'checked':'')+'> 이 PC에 API 키 기억</label><button id="toggleKey" class="text-button" type="button">표시</button></div><p class="help-text">기본은 현재 창에서만 사용합니다. “기억”을 선택하면 브라우저에 평문으로 저장됩니다. 공용 PC에서는 선택하지 마세요.</p></div>'+
      '<div>'+settingField('API 호출 방식','apiMode',settings.apiMode,{select:[['chat','Chat Completions · /chat/completions'],['responses','Responses · /responses']]})+'</div>'+
      '<div id="tokenParamField">'+settingField('Chat 토큰 제한 필드','tokenParam',settings.tokenParam,{select:[['max_tokens','max_tokens · GPT-OSS / 호환 서버'],['max_completion_tokens','max_completion_tokens · 최신 OpenAI'],['auto','모델 이름에 따라 선택']]})+'</div>'+
      '<div>'+settingField('연결 경로','transport',settings.transport,{select:[['direct','브라우저에서 LLM 서버로 직접'],['local','로컬 서버 경유 · CORS 대응']]})+'</div>'+
      '<div>'+settingField('요청 제한시간 (초)','timeoutSeconds',settings.timeoutSeconds,{type:'number',min:1,max:3600})+'</div></div>'+
      '<p class="endpoint-preview">요청 주소 <code id="endpointPreview"></code></p><p class="help-text">Responses는 max_output_tokens를 사용합니다. 최신 모델은 지원 API가 다를 수 있으므로 서버 설명에 맞춰 선택하세요. 응답 상한은 추론 토큰을 포함할 수 있으며 서버 한도에 따라 조정해야 합니다.</p><p class="help-text">연결 테스트는 설정한 출력 한도와 별도로 최대 64토큰을 사용합니다. 실제 작업에는 위의 최대 출력 토큰 설정이 적용됩니다.</p>'+
      '<details><summary>고급 옵션 · 모델이 지원할 때만 지정</summary><div class="settings-grid"><div>'+settingField('추론 수준','reasoningEffort',settings.reasoningEffort,{select:[['','서버 기본값 (전송 안 함)'],['none','none'],['low','low'],['medium','medium'],['high','high'],['xhigh','xhigh'],['max','max']]})+'</div><div>'+settingField('Temperature (비워두면 전송 안 함)','temperature',settings.temperature,{type:'number',min:0,max:2,step:.1})+'</div></div></details>'+
      '<div class="sourcebox"><p>브라우저 직접 연결에서 API 키는 사용자의 브라우저에 노출됩니다. 신뢰할 수 있는 사용자 관리 프록시를 연결 주소로 사용할 수 있습니다.</p><label class="check-label"><input id="directConsent" type="checkbox" '+(settings.directConsent?'checked':'')+'> OpenAI 직접 연결 허용</label></div>'+
      '<div class="sourcebox"><b>문서 · 개인정보 안내</b><p>로컬 카드는 외부 LLM에 연결하지 않습니다. LLM 카드는 원문과 참조 텍스트를 위 서버로 전송합니다. 서버의 보관 정책은 해당 운영자 정책을 따릅니다.</p><p>로컬 경유는 Node.js로 실행한 127.0.0.1 화면에서 사용합니다. 키와 요청은 디스크에 저장하지 않습니다.</p></div>'+
      WCKipris.panel+
      '<label class="check-label"><input id="netToggle" type="checkbox" '+(storage.allowNet?'checked':'')+'> 번들이 없는 환경에서 외부 PDF.js 코드 불러오기 허용</label><p class="help-text">기본은 꺼짐입니다. 앱에 함께 제공된 PDF.js와 로컬 Poppler를 사용합니다. 허용하면 번들이 없는 환경에서 고정 버전 코드를 jsDelivr에서 받아 브라우저에서 처리합니다. 문서 원문을 CDN에 업로드하지 않습니다.</p>'+
      '<p id="settingsStatus" role="status" class="settings-status"></p><div class="close-row"><button class="quiet danger" id="forgetKey">LLM 키 지우기</button><button class="quiet" id="testConnection">LLM 테스트</button><button class="quiet" data-close>닫기</button><button class="primary" id="saveSettings">설정 저장</button></div>');
    const saveKipris=WCKipris.bind();
    $('kpJump').onclick=()=>{$('kpSettings').scrollIntoView({block:'start'});$('kpMode').focus();};
    function collect() {
      const next={...settings};Object.keys(WCLLM.DEFAULTS).forEach(k=>{if($('setting_'+k))next[k]=$('setting_'+k).value;});next.rememberKey=$('rememberKey').checked;next.directConsent=$('directConsent').checked;return WCLLM.normalizeSettings(next);
    }
    function updateEndpoint() {
      try{$('endpointPreview').textContent=WCLLM.endpoint(collect());}catch{$('endpointPreview').textContent='주소와 설정을 확인하세요.';}
      $('tokenParamField').hidden=$('setting_apiMode').value==='responses';
    }
    let previousBase=$('setting_baseUrl').value;
    $('setting_baseUrl').addEventListener('input',()=>{
      const current=$('setting_baseUrl').value;
      if(current!==previousBase){$('setting_apiKey').value='';$('rememberKey').checked=false;$('directConsent').checked=false;$('settingsStatus').textContent='서버 주소가 바뀌어 키 입력을 비웠습니다. 해당 서버의 키를 입력하세요.';previousBase=current;}
      updateEndpoint();
    });
    $('dialogBody').querySelectorAll('input,select').forEach(input=>input.addEventListener('input',updateEndpoint));
    $('dialogBody').querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
      if(b.dataset.preset==='custom'){
        $('setting_apiKey').value='';$('rememberKey').checked=false;$('directConsent').checked=false;
        $('setting_baseUrl').focus();return;
      }
      const next=b.dataset.preset==='moip'?WCLLM.INSTITUTION:WCLLM.DEFAULTS;
      Object.keys(next).forEach(k=>{if($('setting_'+k))$('setting_'+k).value=next[k];});$('rememberKey').checked=false;$('directConsent').checked=false;previousBase=next.baseUrl;updateEndpoint();$('settingsStatus').textContent='기본값을 채웠습니다. 사용할 API 키를 입력하고 저장하세요.';
    });
    $('toggleKey').onclick=()=>{const input=$('setting_apiKey');input.type=input.type==='password'?'text':'password';$('toggleKey').textContent=input.type==='password'?'표시':'숨기기';};
    $('saveSettings').onclick=()=>{try{const next=collect();saveKipris();saveSettings(next);storage.allowNet=$('netToggle').checked;saveLocal();closeDialog();renderAll();toast('API 연결 설정을 저장했습니다.');}catch(e){$('settingsStatus').textContent=e.message;}};
    $('forgetKey').onclick=()=>{settings.apiKey='';settings.rememberKey=false;$('setting_apiKey').value='';$('rememberKey').checked=false;try{localStorage.removeItem(KEY_KEY);}catch{}saveSettings(settings);$('settingsStatus').textContent='메모리와 브라우저에 저장된 키를 지웠습니다.';};
    $('testConnection').onclick=async()=>{
      if(testController){testController.abort();return;}
      let ownController=null;
      const statusElement=$('settingsStatus'),button=$('testConnection');
      const stillCurrent=()=>testController===ownController&&$('settingsStatus')===statusElement;
      try{
        const draft=collect();ownController=new AbortController();testController=ownController;button.textContent='테스트 중단';
        statusElement.textContent='짧은 연습 문장으로 연결을 확인하고 있습니다. 업무 문서는 전송하지 않습니다.';
        const result=await WCLLM.request(draft,{system:'Return a short connectivity confirmation.',user:'Reply with OK.',maxTokens:64,signal:ownController.signal});
        if(stillCurrent())statusElement.textContent='연결 성공 · '+draft.model+' · '+result.text.slice(0,120)+(result.warnings?.length?' · '+result.warnings.join(' '):'');
      }catch(e){if(stillCurrent())statusElement.textContent=e?.code==='EMPTY_RESPONSE'&&/토큰\s*한도/.test(String(e.message||''))?'서버 응답은 확인했습니다. 짧은 연결 테스트의 토큰 한도로 답변이 생성되지 않았습니다. 설정을 저장하고 실제 작업으로 확인하세요.':e.message;}
      finally{if(testController===ownController){testController=null;if($('testConnection')===button)button.textContent='연결 테스트 (소량 호출)';}}
    };
    updateEndpoint();
  }
  function showHelp() {
    dialog('<h2 id="dialogTitle">WorkCraft 스케치북 안내</h2><h3>자유롭게 펼치기</h3><p>카드를 끌어 원하는 위치에 배치합니다. 휠이나 두 손가락으로 확대·축소하고, 빈 곳 또는 Space + 드래그로 화면을 이동하세요. 카드를 두 번 누르면 입력·결과 또는 상세 설정을 엽니다. 길게 누르거나 ⋯에서 카드 메뉴를 열 수 있습니다. 전체 보기(0), 선택 보기(F), 미니맵으로 위치를 찾습니다.</p><h3>흐름 연결하기</h3><p>출발 카드의 오른쪽 점 → 다음 카드의 왼쪽 점을 누르거나 끌어 연결합니다. 다음 카드를 해당 실행 위치로 옮기며 화면 좌표는 유지됩니다. 분기·반복 내부는 카드 아래의 경로 연결점을 사용하세요. 분기·반복 구조 안에서 실행하며 임의 순환 연결은 허용하지 않습니다. 순서 보기에서는 기존 ＋, ↑, ↓ 방식도 사용할 수 있습니다.</p><h3>영역으로 정리하기</h3><p>Shift + 클릭 또는 Shift + 빈 곳 드래그로 여러 카드를 선택해 함께 이동합니다. 영역 버튼으로 묶고, 제목을 끌면 안에 포함된 카드도 따라갑니다. 영역 이름·색상·크기는 ··· 버튼으로 편집합니다. 하단 영역 이름과 단계 둘러보기로 확대 이동할 수 있습니다. 위치 편집은 되돌리기 또는 Ctrl/Cmd + Z로 복구합니다.</p><h3>실행 준비</h3><ol><li><b>설계도 선택</b> — API 키 없이 쓰려면 “PDF · HWPX 함께 만들기”로 시작하세요.</li><li><b>입력 준비</b> — 입력 카드를 눌러 텍스트를 쓰거나 파일을 넣습니다.</li><li><b>카드 연결</b> — 필요한 위치의 ＋를 누르고 보관함에서 카드를 선택합니다. 각 카드의 ↑ ↓, 복제, 삭제 버튼을 사용하세요.</li><li><b>분기·반복</b> — 분기 경로와 반복 영역 안에 카드를 넣습니다. 조건 분기는 한 경로만, 전체 분기는 모든 경로를 차례로 실행합니다.</li><li><b>API 연결 설정</b> — 서버·모델·API 키와 Chat / Responses 방식을 지정합니다.</li><li><b>실행·검토</b> — 모니터에서 결과를 확인하고 결과물 창고에서 내려받습니다.</li></ol><h3>문서 지원</h3><p>입력: 키보드, TXT/MD, CSV, PDF, HWPX, DOCX. 출력: 화면, TXT, CSV, PDF, HWPX. PDF는 텍스트 레이어를 읽으며 스캔 OCR은 포함되지 않습니다. HWPX 출력은 기본 문단형입니다.</p><h3>저장 범위</h3><p>설계도와 연결 설정은 현재 브라우저에 저장합니다. 키보드 원문, 참조 내용, 파일과 결과는 현재 작업 메모리에만 있습니다. API 키 저장은 선택 사항입니다. JSON 내보내기에는 문서와 API 키가 들어가지 않습니다.</p><h3>실행 한도</h3><p>최대 64개 카드, 6단계 중첩, 6개 분기, 반복 20회, 총 200개 실행 동작으로 제한합니다. 한도를 넘는 입력은 임의로 잘라 처리하지 않습니다.</p><p class="help-text">본 제품은 한컴의 HWP 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.</p><div class="close-row"><button class="quiet" data-close>닫기</button></div>');
  }
  // Event handlers delegate to stable containers so the editor remains responsive after updates.
  $('recipes').onclick=e=>{const b=e.target.closest('[data-recipe]');if(b)replaceWork(()=>{loadRecipe(b.dataset.recipe);closeDrawer('toolDrawer',false);});};
  $('filters').onclick=e=>{
    const button=e.target.closest('[data-filter]');
    if(!button)return;
    filter=button.dataset.filter;
    renderLibrary();
    $('filters').querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  };
  $('cardSearch').oninput=renderLibrary;
  $('cardList').onclick=e=>{const b=e.target.closest('[data-card]');if(b)addCard(b.dataset.card);};
  function actions(e) {
    const remove=e.target.closest('[data-remove]');if(remove){confirmRemoveCard(remove.dataset.remove);return true;}
    const move=e.target.closest('[data-move]');if(move){moveCard(move.dataset.move,Number(move.dataset.dir));return true;}
    const duplicate=e.target.closest('[data-duplicate]');if(duplicate){duplicateCard(duplicate.dataset.duplicate);return true;}
    return false;
  }
  $('track').onclick=e=>{
    if(viewMode==='canvas')return;
    if(actions(e))return;
    const add=e.target.closest('[data-add-at]');if(add&&!running){const container=add.closest('[data-lane]');target={key:container.dataset.lane,index:Number(container.dataset.index)};renderTrack();renderLibrary();openDrawer('tool','cards');$('cardSearch').focus();return;}
    const choice=e.target.closest('[data-select]');if(choice)select(choice.dataset.select,true);
  };
  $('inspector').onclick=e=>{
    if(actions(e)||running)return;const b=e.target.closest('[data-remove-lane]');if(!b)return;
    const n=findNode(selected);if(n?.branches?.length<=2||n?.config.mode==='condition')return;
    remember();const removed=n.branches.find(l=>l.id===b.dataset.removeLane);WCEngine.flatten(removed.steps).forEach(x=>{removeSourceRecords(x.id);files.delete(x.id);});n.branches=n.branches.filter(l=>l!==removed);edited();
  };
  $('inspector').addEventListener('focusin',e=>{if(!running&&(e.target.matches('[data-config]')||e.target.matches('[data-branch-name]')))remember();});
  $('inspector').addEventListener('input',e=>{
    if(running)return;const n=findNode(selected);if(!n)return;
    if(e.target.dataset.branchName){const b=n.branches?.find(b=>b.id===e.target.dataset.branchName);if(b)b.name=e.target.value;renderTrack();scheduleSave();return;}
    const key=e.target.dataset.config;if(!key)return;
    const transitioned=WC.sourceKeys.includes(key)&&transitionFromPractice();
    if(n.card==='branch'&&key==='mode'&&e.target.value==='condition'&&n.branches.length!==2){e.target.value='all';toast('조건 분기를 사용하려면 경로를 두 개로 정리하세요.');return;}
    if(n.card==='in_excel'&&['sheetName','columns'].includes(key)){cancelSourceRecord(fileRecords.get(n.id));fileRecords.delete(n.id);files.delete(n.id);}
    const oldValue=n.config[key];
    n.config[key]=e.target.type==='checkbox'?e.target.checked:e.target.type==='number'?Number(e.target.value):e.target.value;
    if(typeof n.config[key]==='string'&&sourceBytes()>SOURCE_BYTES){
      if(oldValue===undefined)delete n.config[key];else n.config[key]=oldValue;
      e.target.value=oldValue??'';toast('원문·첨부 보관 한도(64 MiB)를 넘었습니다. 내용을 나누거나 자료를 정리하세요.');return;
    }
    trimUndo();
    if(key==='referenceText'&&n.config.referenceSource){
      const original=referenceRecords.get(n.id)?.originalText;
      n.config.referenceSource={...n.config.referenceSource,referenceEdited:n.config.referenceText!==original};
      if($('referenceTextOrigin'))$('referenceTextOrigin').textContent=referenceOrigin(n.config.referenceSource);
    }
    if(n.card==='in_keyboard'&&key==='text'){n.config.sourceMode='text';delete n.config.sampleKey;if($('keyboardSourceKind'))$('keyboardSourceKind').textContent='실제 직접 입력';}
    const output=byId[n.card].cat==='출력',wasCurrentRun=!!currentRun;
    if(output&&n.result)n.outputNeedsRerun=true;
    activeRecipe=null;resetRun();renderTrack();renderMonitor();scheduleSave();
    if(output)renderOutputResult(n);
    if(wasCurrentRun)renderVault();
    if($('inputLength')&&key==='text')$('inputLength').textContent=e.target.value.length.toLocaleString()+'자';
    if($('inputReadinessText')&&key==='text')$('inputReadinessText').textContent=inputReadiness(n).label;
    if(transitioned){
      // Keep the active control alive: replacing it would interrupt Korean IME composition.
      const cfg={...WC.defaults[n.card],...n.config};
      $('inspector').querySelectorAll('[data-config]').forEach(field=>{
        if(field!==e.target&&WC.sourceKeys.includes(field.dataset.config))field.value=cfg[field.dataset.config]??'';
      });
    }else if(e.target.tagName==='SELECT'&&['mode','separator','operator'].includes(key))renderInspector();
  });
  $('filePicker').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)return attachFile(fileTarget,file);};
  $('refPicker').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)return attachReference(referenceTarget,file);};
  function importLessonDesigns(imported) {
    const previous=storage.saved;
    if(previous.length+imported.length>40){
      dialog('<h2 id="dialogTitle">가져오기를 취소했습니다</h2><p>보관함은 최대 40개입니다. 남은 자리 '+(40-previous.length)+'개에 맞춰 JSON을 선택하세요. 기존 설계도는 그대로입니다.</p><button class="quiet" data-close>닫기</button>');
      return;
    }
    const names=new Set(previous.map(d=>d.name)),changes=[];
    const entries=imported.map(entry=>{
      let name=entry.name;
      for(let i=1;names.has(name);i++){
        const suffix=' (학습 '+i+')';
        name=entry.name.slice(0,80-suffix.length).trimEnd()+suffix;
      }
      names.add(name);
      if(name!==entry.name)changes.push('<li>'+esc(entry.name)+' → '+esc(name)+'</li>');
      return {...entry,name};
    });
    function commit(){
      if(!ordinary||running||storage.saved!==previous)return;
      const candidate=[...entries,...previous];
      if(!saveLocal(candidate)){
        dialog('<h2 id="dialogTitle">가져오기에 실패했습니다</h2><p>설계도 보관함은 변경되지 않았습니다. 저장 공간을 확인한 뒤 다시 시도하세요.</p><button class="quiet" data-close>닫기</button>');
        return;
      }
      storage.saved=candidate;
      showSaved();toast(entries.length+'개 설계도를 가져왔습니다.');
    }
    if(!changes.length)return commit();
    dialog('<h2 id="dialogTitle">같은 이름의 설계도가 있습니다</h2><p>기존 설계도를 유지하고 새 이름으로 가져올까요?</p><ul>'+changes.join('')+'</ul>'+
      '<div class="close-row"><button class="quiet" data-close autofocus>가져오기 취소</button><button class="primary" id="importCopies">새 이름으로 가져오기</button></div>');
    $('importCopies').onclick=commit;
  }
  $('importPicker').onchange=async e=>{
    const file=e.target.files[0],session=ordinary,work=workId;
    if(!file||running)return;
    try{
      if(file.size>2000000)throw Error('설계도 파일은 최대 2MB입니다.');
      const imported=WCDesigns.importDesigns(await file.text());
      if(session!==ordinary||work!==workId||running)return toast('작업이 바뀌어 가져오기를 취소했습니다.');
      if(ordinary)return importLessonDesigns(imported);
      storage.saved=[...imported,...storage.saved].filter((d,i,a)=>a.findIndex(x=>x.name===d.name)===i).slice(0,40);
      saveLocal();showSaved();toast(imported.length+'개 설계도를 가져왔습니다.');
    }catch(err){toast(err.message);}
  };
  function dragStart(e) {
    if(running||e.target.closest('input,textarea,select'))return;
    if(viewMode==='canvas'&&e.target.closest('#track'))return;
    const element=e.target.closest('[data-card],[data-step]');if(!element)return;
    drag=element.dataset.card?{card:element.dataset.card}:{id:element.dataset.step};e.dataTransfer.setData('text/plain',JSON.stringify(drag));e.dataTransfer.effectAllowed=drag.card?'copy':'move';element.classList.add('dragging');
    if(drag.card)$('toolDrawer').classList.add('palette-drag-active');
    element.addEventListener('dragend',finishDrag,{once:true});
  }
  function finishDrag(){
    $('toolDrawer').classList.remove('palette-drag-active');
    drag=null;
    document.querySelectorAll('.dragging,.dragover').forEach(el=>el.classList.remove('dragging','dragover'));
  }
  $('cardList').addEventListener('dragstart',dragStart);$('track').addEventListener('dragstart',dragStart);
  $('track').addEventListener('dragover',e=>{if(viewMode==='canvas'||!drag||running)return;const container=e.target.closest('[data-lane]');if(!container)return;e.preventDefault();container.classList.add('dragover');});
  $('track').addEventListener('dragleave',e=>e.target.closest('[data-lane]')?.classList.remove('dragover'));
  $('track').addEventListener('drop',e=>{if(viewMode==='canvas'||!drag||running)return;const container=e.target.closest('[data-lane]');if(!container)return;e.preventDefault();const d=drag;finishDrag();const position={key:container.dataset.lane,index:Number(container.dataset.index)};if(d.card)addCard(d.card,position);else moveTo(d.id,position);});
  $('vaultList').onclick=e=>{
    const dl=e.target.closest('[data-download]'),preview=e.target.closest('[data-preview]'),remove=e.target.closest('[data-delete-result]');
    if(dl){const v=vault.find(v=>v.id===dl.dataset.download);if(v)downloadResult(v.r,v.name);}
    if(preview&&!running){const v=vault.find(v=>v.id===preview.dataset.preview);if(v)showOutputStudio(runRecords.find(r=>r.runId===v.r.runId),null,v.id);}
    if(remove)deleteResult(remove.dataset.deleteResult);
    const zip=e.target.closest('[data-result-zip]');if(zip)showResultZip(zip.dataset.resultZip);
    if(e.target.closest('[data-restart-work]'))execute();
  };
  $('exportWorkBtn').onclick=showWorkZip;$('diagnosticZipBtn').onclick=showDiagnosticZip;$('clearCaseBtn').onclick=showClearCase;
  $('clearResultsBtn').onclick=()=>{
    if(running||!runRecords.length)return;
    dialog('<h2 id="dialogTitle">실행 결과 비우기</h2><p>현재 창의 결과물과 실행 기록을 모두 지울까요?</p><div class="close-row"><button class="quiet" data-close>취소</button><button id="confirmClearResults" class="primary">결과 비우기</button></div>');
    $('confirmClearResults').onclick=()=>{
      closeDialog();
      cancelResultDownloads();vault=[];runRecords=[];
      for(const n of allNodes())delete n.outputNeedsRerun;
      resetRun();releasePreview();renderAll();toast('현재·이전 실행의 결과를 비웠습니다.');
    };
  };
  $('dialogBody').onclick=e=>{if(e.target.closest('[data-close]'))closeDialog();};
  $('dialog').addEventListener('cancel',releaseDialog);
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{view=pendingApproval?'result':b.dataset.view;renderMonitor();});
  $('openCardSettings').onclick=focusCardSettings;$('returnToCard').onclick=returnToCard;
  $('detailPanel').addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('dialog').open){e.preventDefault();returnToCard();}});
  $('traceFollow').onclick=()=>{if(!running||!currentRun)return;currentRun.followExecution=!currentRun.followExecution;renderExecutionDisplay();if(currentRun.followExecution)focusExecution(true);};
  $('traceJump').onclick=()=>{pauseExecutionFollow();focusExecution(true);};
  $('track').addEventListener('pointerdown',pauseExecutionFollow,true);
  $('track').addEventListener('wheel',pauseExecutionFollow,{capture:true,passive:true});
  $('track').addEventListener('keydown',pauseExecutionFollow,true);
  $('runBtn').onclick=execute;$('stopBtn').onclick=stop;$('newBtn').onclick=()=>replaceWork(newPipeline);
  $('saveBtn').onclick=saveDesign;$('savedBtn').onclick=showSaved;$('settingsBtn').onclick=showSettings;$('helpBtn').onclick=showHelp;$('validity').onclick=showValidation;
  if($('canvasViewBtn'))$('canvasViewBtn').onclick=()=>setView('canvas');if($('listViewBtn'))$('listViewBtn').onclick=()=>setView('list');
  window.addEventListener('beforeunload',()=>{if(persistTimer)saveLocal();releasePreview();releaseSourcePreview();abortSourceReads();WCSources.clearCache();controller?.abort();packageController?.abort();cancelResultDownloads();for(const url of downloadURLs.keys())releaseDownload(url);});
  // Keep the original live objects (including File handles, results and undo history) in this tab.
  function changeLesson(recipe){
    if(!ordinary){
      saveLocal();
      ordinary={design:WCDesigns.sanitizeDesign(currentDesign()),viewMode,steps,title,selected,target,filter,compatibleOnly,
        activeRecipe,sampleKey,sketchbook,pendingCanvasPoint,currentResult,view,logs,vault,executions,runText,
        workId,redoStack,runRecords,currentRun,files,fileRecords,referenceRecords,referenceLoads,undoStack,
        search:$('cardSearch').value};
    }
    closeDrawer('toolDrawer',false);closeDrawer('workspaceDrawer',false);closeCardMenu();
    board?.destroy();board=null;
    steps=[];files=new Map();fileRecords=new Map();referenceRecords=new Map();referenceLoads=new Map();
    vault=[];runRecords=[];undoStack=[];redoStack=[];filter='전체';compatibleOnly=false;
    $('cardSearch').value='';$('compatibleOnly').checked=false;view='result';
    viewMode='canvas';
    if(recipe==='editable')loadDesign({name:'문서 정리 연습',steps:['in_keyboard','out_txt']},true);
    else if(recipe)loadRecipe(recipe,true);
    else newPipeline(true);
    undoStack=[];redoStack=[];updateHistoryButtons();
  }
  function endLesson(restore){
    closeDrawer('toolDrawer',false);closeDrawer('workspaceDrawer',false);closeCardMenu();
    if(restore){
      board?.destroy();board=null;releasePreview();
      ({viewMode,steps,title,selected,target,filter,compatibleOnly,activeRecipe,sampleKey,sketchbook,pendingCanvasPoint,
        currentResult,view,logs,vault,executions,runText,workId,redoStack,runRecords,currentRun,
        files,fileRecords,referenceRecords,referenceLoads,undoStack}=ordinary);
      $('cardSearch').value=ordinary.search;$('compatibleOnly').checked=compatibleOnly;
      autoFit=false;
    }
    ordinary=null;renderAll();saveLocal();$('tutorialBtn').focus({preventScroll:true});
  }
  initializeStudio();
  lessonUI=window.WCTutorial({
    changeLesson,endLesson,dialog,closeDialog,saveDesign,showSettings,toast,
    blocked:()=>running||hasPendingSources()||testController||packageController||resultDownloads.size||board?.gesture,
    read:()=>({steps,nodes:allNodes(),running,currentRun,pendingApproval,inputFlow,outputFlow,activeRecipe,workId,
      pending:board?.pending,selected,runText,shape:()=>JSON.stringify(WCDesigns.sanitizeDesign(currentDesign()).steps),valid:()=>!structureIssues().length,
      focus:id=>innerWidth>=1120&&steps.length<=3?board?.fit():board?.focus([id]),ready:()=>{try{checkLLMConnection(settings);return true;}catch{return false;}}})
  });
  // Previous v2 designs migrate once; their original storage remains untouched.
  const loaded=readJSON(STATE_KEY)||readJSON('workcraft.pipeline.v2');
  try {
    if(loaded){
      storage.saved=(loaded.saved||[]).slice(0,40).flatMap(d=>{try{return [WCDesigns.sanitizeDesign(d)];}catch{return [];}});
      storage.count=Number.isSafeInteger(loaded.count)?Math.max(0,loaded.count):0;storage.allowNet=loaded.allowNet===true;
      if(loaded.last){loadDesign(loaded.last,true);return;}
    }
  } catch {}
  loadRecipe('branch_files',true);
})();
