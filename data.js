/* WorkCraft 3 — local card catalog and synthetic, reusable example designs. */
(function (root) {
'use strict';
const Quality=root.WCQuality||(typeof require==='function'?require('./quality.js'):null);
if(!Quality)throw Error('심사품질 카드 모듈을 불러오지 못했습니다. 페이지를 새로고침하세요.');
// Display-only roles. Keep original categories, card IDs and engine formats unchanged.
const roleByCategory=Object.freeze({KIPRIS:'network',입력:'input',변환:'transform',명령:'local',LLM:'ai',심사품질:'ai',제어:'control',출력:'output'});
const roleLabels=Object.freeze({network:'KIPRIS PLUS',input:'입력',transform:'변환',local:'로컬 처리',ai:'AI 분석',control:'제어',output:'출력'});
const roleModes=Object.freeze({network:'외부 조회',input:'로컬',transform:'로컬',local:'로컬',ai:'LLM',control:'흐름 제어',output:'로컬'});
const cards = [
 ['in_keyboard','입력','키보드 입력','txt','텍스트를 직접 쓰거나 붙여넣기','none','text'],
 ['in_txt','입력','TXT · MD 입력','import','UTF-8 텍스트 문서 선택','none','text'],
 ['in_pdf','입력','PDF 입력','pdf','PDF 문서 선택 후 텍스트 추출 카드 연결','none','pdf'],
 ['in_hwpx','입력','HWPX 입력','book','한글 HWPX 문서에서 본문 추출 준비','none','hwpx'],
 ['in_docx','입력','DOCX 입력','notice','Word DOCX 문서에서 본문 추출 준비','none','docx'],
 ['in_csv','입력','CSV 입력','csv','UTF-8 표 자료 입력','none','csv'],
 ['pdf_txt','변환','PDF → TXT','pdf-to-text','PDF 텍스트 레이어 추출 · 스캔본 OCR 제외','pdf','text'],
 ['hwpx_txt','변환','HWPX → TXT','extract','HWPX 본문과 표의 텍스트 추출','hwpx','text'],
 ['docx_txt','변환','DOCX → TXT','extract','DOCX 본문과 표의 텍스트 추출','docx','text'],
 ['csv_txt','변환','CSV → TXT','conveyor','표를 열 이름과 값으로 읽기 쉽게 정리','csv','text'],
 ['txt_pdf','변환','TXT → PDF','text-to-pdf','한글 텍스트를 A4 PDF로 제작','text','pdf'],
 ['txt_hwpx','변환','TXT → HWPX','compose','텍스트를 편집 가능한 한글 HWPX로 제작','text','hwpx'],
 ['txt_clean','변환','텍스트 정리','check','줄 끝 공백과 불필요한 빈 줄 정리','text','text'],
 ['txt_bundle','변환','검토 자료 묶기','book','기준·보조 문서를 이름·기준일과 함께 원문 그대로 묶기','text','text'],
 ['txt_redact','변환','개인정보 가림 (로컬)','policy','전송 전 이메일·전화·주민번호 패턴 가림 · 결과 확인 필요','text','text'],
 ['txt_template','변환','문서 틀 적용','blueprint','{{text}} 위치에 내용을 넣어 서식 구성','text','text'],
 ['txt_stats','명령','문서 분량 확인','stats','글자·단어·줄·문단 수를 로컬에서 계산','text','text'],
 ['claims','명령','청구항 추출','claims','번호가 붙은 청구항과 본문 추출','text','text'],
 ['review','명령','표현 검토 (규칙)','review','사전 지정 표현의 검토 후보 표시 · AI 미사용','text','text'],
 ['summary','명령','문장 요약 (규칙)','summary','핵심 표현을 포함한 문장 발췌 · AI 미사용','text','text'],
 ['tasks','명령','후속 업무 (규칙)','extract','담당·기한·행동이 언급된 줄 추출','text','text'],
 ['report','명령','보고서 틀 (규칙)','report','기본 보고서 서식으로 재구성','text','text'],
 ['complaint','명령','민원 검토 틀','complaint','요구사항·사실 확인·답변 초안 틀 생성','text','text'],
 ['compare','명령','문서 줄 대조','compare','참조 문서와 다른 줄 비교 · AI 미사용','text','text'],
 ['llm_translate','LLM','LLM 번역','compose','목표 언어로 원문의 의미를 보존하여 번역','text','text'],
 ['llm_polish','LLM','LLM 문장 다듬기','check','선택한 문체로 문장과 표현 개선','text','text'],
 ['llm_errors','LLM','LLM 오류 검토','review','오기·불일치·논리상 오류 후보와 근거 확인','text','text'],
 ['llm_compare','LLM','LLM 구성 대비','compare','기준 문서와 참조 문서의 구성요소 대비표','text','text'],
 ['llm_review','LLM','LLM 기재불비 검토','claims','명확성·뒷받침·실시가능성 쟁점 검토 초안','text','text'],
 ['llm_summary','LLM','LLM 핵심 요약','summary','핵심 내용·결론·미확인 사항 정리','text','text'],
 ['llm_tasks','LLM','LLM 후속 업무','meeting','할 일·담당·기한·확인 사항 추출','text','text'],
 ['llm_report','LLM','LLM 보고서 작성','report','입력 근거를 바탕으로 업무 보고서 초안 작성','text','text'],
 ['llm_redact','LLM','LLM 개인정보 점검','policy','개인정보 후보와 가림 처리 초안 · 모델에 원문 전송','text','text'],
 ['llm_custom','LLM','LLM 사용자 지시','robot-work','직접 작성한 업무 지시로 텍스트 처리','text','text'],
 ['diagnostic_lookup','명령','진단번호 → 출원번호','csv','진단번호 입력 후 로컬 CSV에서 일치하는 출원번호 찾기','text','text'],
 ['kp_case','KIPRIS','사건자료 일괄 수집','book','출원번호 → 이력과 통지서·결정서·공보 원문 묶음','text','bundle'],
 ['kp_refs','KIPRIS','인용문헌 원문 수집','notice','문서에서 국내 공개·등록번호를 찾아 승인 후 공보 수집','text','bundle'],
 ['out_bundle','출력','사건자료 ZIP 저장','result','수집 원문과 성공·누락 목록을 함께 저장','bundle','end'],
 ['in_excel','입력','Excel 입력','csv','XLSX 시트 이름과 열 문자 지정 · 탭 구분 텍스트','none','text'],
 ['out_excel','출력','Excel 출력','csv','탭 구분 표를 필터가 있는 XLSX로 저장','text','end'],
 ['variable','명령','변수 저장·불러오기','book','이번 실행에서 이름으로 텍스트 보관 또는 복원','text','text'],
 ['merge_text','명령','결과 합치기','branch','저장한 변수와 현재 결과를 순서대로 합치기','text','text'],
 ['claim_parts','명령','청구항 구성요소 분해','claims','청구항별 문장과 구분 기호로 구성 후보 분리','text','text'],
 ['claim_chart','명령','구성요소 대비표','compare','구성별 인용문헌 공통어와 원문 후보 찾기','text','text'],
 ['claim_diff','명령','보정 전후 비교','compare','보정 전 입력과 보정 후 보조자료를 항 번호별 비교','text','text'],
 ['kp_history','KIPRIS','행정처리 이력','book','출원번호로 발송·접수 문서와 일자 조회','text','text'],
 ['kp_claims','KIPRIS','청구항 조회','claims','공보 서비스의 청구항 텍스트 · 판본 대조 필요','text','text'],
 ['kp_version','KIPRIS','통지 직전 청구항','conveyor','기준일 이전의 신규·수정·삭제 이력으로 판본 복원','text','text'],
 ['kp_list','KIPRIS','원문 목록 조회','notice','통지서·거절/등록결정서·공개/등록공보 중 상품 선택','text','kipris'],
 ['kp_download','KIPRIS','원문 PDF 받기','pdf','조회 목록에서 한 건 선택 → PDF 출력 또는 텍스트 추출','kipris','pdf'],
 ['branch','제어','분기','branch','같은 입력을 여러 경로로 전달하거나 조건에 따라 선택','text','text'],
 ['loop','제어','반복','conveyor','문단·줄마다 처리하거나 결과를 정한 횟수만큼 재처리','text','text'],
 ['gate','제어','검토 후 계속','check','산출물을 확인하고 승인 또는 중단','text','text'],
 ['out_screen','출력','화면 출력','result','텍스트와 PDF·HWPX의 생성 내용을 화면에서 확인','any','end'],
 ['out_txt','출력','TXT 파일 출력','txt','완성 텍스트를 UTF-8 파일로 내려받기','text','end'],
 ['out_pdf','출력','PDF 출력','pdf','PDF 미리보기와 파일 다운로드','pdf','end'],
 ['out_hwpx','출력','HWPX 출력','book','HWPX 본문 미리보기와 편집용 파일 다운로드','hwpx','end'],
 ['out_csv','출력','CSV 출력','csv','표 파일 다운로드','csv','end']
].map(([id,cat,name,img,desc,input,output])=>({id,cat,name,img,desc,input,output,llm:id.startsWith('llm_')})).concat(Quality.cards).map(c=>({...c,role:roleByCategory[c.cat],domain:c.cat==='심사품질'?'quality':'general',processing:roleModes[roleByCategory[c.cat]]}));
const byId=Object.assign(Object.create(null),Object.fromEntries(cards.map(c=>[c.id,c])));
const defaults={
 ...Quality.defaults,
 variable:{mode:'save',variableName:'원문'},merge_text:{variableName:'원문'},
 in_excel:{sheetName:'',columns:''},
 in_keyboard:{text:''}, llm_translate:{targetLanguage:'영어'}, llm_polish:{tone:'명확하고 간결한 공문체'},
 llm_custom:{instruction:''}, txt_clean:{removeBlankLines:false},
 txt_bundle:{documentLabel:'기준 문서',documentDate:'',referenceLabel:'보조 문서',referenceDate:'',referenceText:''},
 txt_template:{template:'업무 검토 결과\n\n{{text}}'},
 branch:{mode:'all',operator:'contains',value:''},
 loop:{mode:'items',separator:'paragraph',delimiter:'---',count:2,maxItems:20}
};
let serial=0;
function newId(prefix='n'){return prefix+'_'+Date.now().toString(36)+'_'+(++serial).toString(36);}
function finite(value,min,max,label){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error(label+' 값이 허용 범위를 벗어났습니다.');return value;}
function sanitizePosition(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('카드 위치 형식이 올바르지 않습니다.');
 return {x:finite(value.x,-50000,50000,'카드 X 위치'),y:finite(value.y,-50000,50000,'카드 Y 위치')};
}
function sanitizeSketchbook(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('스케치북 설정 형식이 올바르지 않습니다.');
 const c=value.camera===undefined?{x:60,y:60,zoom:1}:value.camera;
 if(!c||typeof c!=='object'||Array.isArray(c))throw Error('화면 위치 형식이 올바르지 않습니다.');
 const camera={x:finite(c.x,-500000,500000,'화면 X 위치'),y:finite(c.y,-500000,500000,'화면 Y 위치'),zoom:finite(c.zoom,.001,2.5,'화면 배율')};
 const frames=value.frames===undefined?[]:value.frames;
 if(!Array.isArray(frames)||frames.length>12)throw Error('작업 영역은 최대 12개입니다.');
 const ids=new Set();
 const cleanFrames=frames.map((f,i)=>{
  if(!f||typeof f!=='object'||Array.isArray(f))throw Error('작업 영역 형식이 올바르지 않습니다.');
  const id=f.id===undefined?'frame_'+(i+1):f.id;
  if(typeof id!=='string'||!/^[-\w]{1,80}$/.test(id)||ids.has(id))throw Error('작업 영역 ID를 확인하세요.');ids.add(id);
  if(f.title!==undefined&&typeof f.title!=='string')throw Error('작업 영역 이름을 확인하세요.');
  const color=f.color===undefined?'teal':f.color;
  if(!['teal','blue','violet','amber'].includes(color))throw Error('작업 영역 색상을 확인하세요.');
  return {id,title:(f.title||'작업 영역 '+(i+1)).trim().slice(0,80)||'작업 영역 '+(i+1),...sanitizePosition(f),width:finite(f.width,240,12000,'작업 영역 너비'),height:finite(f.height,180,12000,'작업 영역 높이'),color};
 });
 if(value.snap!==undefined&&typeof value.snap!=='boolean')throw Error('격자 맞춤 설정을 확인하세요.');
 return {camera,frames:cleanFrames,snap:value.snap===true};
}
function buildNode(spec,state,depth){
 if(depth>6)throw Error('분기·반복 중첩은 최대 6단계입니다.');
 if(++state.count>64)throw Error('설계도는 최대 64개 카드까지 지원합니다.');
 if(typeof spec==='string')spec={card:spec};
 if(!spec||typeof spec!=='object'||Array.isArray(spec))throw Error('카드 형식이 올바르지 않습니다.');
 if(state.seen.has(spec))throw Error('순환하거나 중복된 카드 객체입니다.');state.seen.add(spec);
 const card=spec.card;
 if(!Object.hasOwn(byId,card))throw Error('알 수 없는 카드: '+String(card));
 if(spec.config!==undefined&&(!spec.config||typeof spec.config!=='object'||Array.isArray(spec.config)))throw Error('카드 설정 형식이 올바르지 않습니다.');
 const n={id:newId(),card,config:{...(defaults[card]||{}),...(spec.config||{})}};
 if(spec.position!==undefined)n.position=sanitizePosition(spec.position);
 function children(list){if(!Array.isArray(list))throw Error('하위 카드 목록이 올바르지 않습니다.');return list.map(x=>buildNode(x,state,depth+1));}
 if(card==='branch'){
  const branches=spec.branches||[{name:'분기 1',steps:[]},{name:'분기 2',steps:[]}];
  if(!Array.isArray(branches)||branches.length<2||branches.length>6)throw Error('분기는 2~6개 경로가 필요합니다.');
  n.branches=branches.map((b,i)=>{if(!b||typeof b!=='object')throw Error('분기 형식이 올바르지 않습니다.');return {id:newId('b'),name:String(b.name||'분기 '+(i+1)).slice(0,60),steps:children(b.steps||[])};});
 }
 if(card==='loop')n.children=children(spec.children||[]);
 return n;
}
function createNode(card,overrides={}){return buildNode({...overrides,card},{count:0,seen:new Set()},0);}
function cloneNodes(specs){if(!Array.isArray(specs))throw Error('카드 목록이 올바르지 않습니다.');const state={count:0,seen:new Set()};return specs.map(s=>buildNode(s,state,0));}
const samples={patent:{name:'연습용_특허청구범위.pdf',text:'연습용 특허문서 (가상 사례)\n발명의 명칭: 문서 분류 장치\n\n[청구항 1]\n문서를 수신하는 입력부; 상기 문서를 적절한 방식으로 분류하는 처리부; 및 분류 결과를 출력하는 출력부를 포함하는 문서 분류 장치.\n[청구항 2]\n청구항 1에 있어서, 처리부는 필요에 따라 분류 기준을 변경하는 문서 분류 장치.\n[청구항 3]\n청구항 1에 있어서, 처리부는 약 10 이상의 분류 점수를 이용하는 장치.\n\n[발명의 설명]\n입력부는 텍스트를 수신하며 처리부는 분류 규칙을 적용한다.\n이 문서는 실제 출원 또는 법률 판단과 무관한 가상 연습 자료입니다.'},meeting:{name:'연습용_업무회의록.txt',text:'업무 개선 회의 (가상 사례)\n일시: 2026-11-24\n참석: 기획팀, 운영팀, 정보화팀\n결정사항: 신규 업무 양식을 시범 적용한다.\n기획팀은 11월 30일까지 개선안 초안을 작성한다.\n운영팀은 12월 4일까지 사용자 의견을 취합한다.\n정보화팀은 12월 8일까지 보안 검토 결과를 제출한다.\n다음 회의: 12월 10일.\n미결사항: 적용 범위 및 담당자 최종 확정.'},notice:{name:'연습용_수신공문.txt',text:'업무 개선 사례 제출 요청 (가상 공문)\n각 부서는 업무 개선 사례 1건을 선정하여 제출하시기 바랍니다.\n제출기한: 12월 4일 18:00\n담당: 각 부서 업무 혁신 담당자\n제출서식: 사례 제목, 현황, 개선내용, 기대효과\n첨부: 사례 작성 양식 1부.\n문의: 기획팀.\n개인정보 및 비공개 자료는 포함하지 마십시오.'},complaint:{name:'연습용_민원.txt',text:'민원 접수 (가상 사례)\n온라인 신청 후 처리 현황을 확인하기 어렵습니다.\n처리 예정일과 안내 방법을 개선해 주시기 바랍니다.\n신청 절차와 담당 부서에 대한 안내를 요청합니다.\n실제 접수번호 및 개인 정보는 포함하지 않은 예제입니다.'},stats:{name:'연습용_월간실적.csv',text:'부서,처리건수,미결건수\n기획팀,24,3\n운영팀,57,8\n정보화팀,31,2'}};

// Invented training documents only. A version label is supplied by the user,
// never inferred from a publication date or a later grant.
const qualityExamples={
 claims:'가상 연습 자료 · 실제 출원이 아닙니다.\n문서: 심사대상 청구범위 · 기준일 2026-10-01\n[청구항 1]\n문서를 수신하는 입력부; 문서를 분류하는 처리부; 및 분류 결과를 표시하는 표시부를 포함하며, 처리부는 10 내지 30개, 바람직하게는 15 내지 20개의 분류 규칙을 적용하는 문서 분류 장치.\n[청구항 2]\n청구항 1에 있어서, 상기 처리부가 결과를 저장부에 전송하는 문서 분류 장치.\n[청구항 3]\n청구항 1 또는 2에 있어서, 표시부가 분류 점수를 표시하는 문서 분류 장치.\n[청구항 4]\n청구항 2 또는 3에 있어서, 분류 규칙을 갱신하는 문서 분류 장치.\n[발명의 설명 · 발췌]\n입력부는 문서를 수신한다. 처리부는 분류 규칙에 따라 분류한다. 도면과 나머지 설명은 이 예제에 제공하지 않았다.',
 notice:'가상 연습 자료 · 실제 의견제출통지서가 아닙니다.\n문서 N1 · 의견제출통지서 · 발송일 2026-10-05\n심사대상: 2026-10-01 청구범위 제1~4항\n[주문 · 1쪽]\n제1~4항: 특허법 제29조제2항\n[인용발명 정의 · 1쪽]\n인용발명 1: 가상 문헌 D1, 문서 분류 장치\n인용발명 2: 가상 문헌 D2, 규칙 갱신 장치\n[세부 이유 · 2쪽]\n제1항은 D1의 입력부·처리부·표시부에 대응한다. 규칙 수의 차이는 통상의 조정이라고 판단한다.\n제2항의 저장부에 관한 추가 구성은 D2에 개시되어 있으므로 인용발명 1과 2의 결합으로 쉽게 도출할 수 있다.\n제3항의 점수 표시도 D1에 있으므로 제1항과 같은 이유가 적용된다.\n제4항에 관한 별도 설명은 이 예제에 없다.\n[첨부목록 · 3쪽]\n인용발명 1 D1, 인용발명 2 D2. 인용문헌 원문은 이 예제에 제공하지 않았다.',
 final:'가상 연습 자료 · 실제 최후통지가 아닙니다.\n문서 N2 · 최후 의견제출통지서 · 발송일 2026-11-10\n[이유 · 1쪽]\n제3항은 존재하지 않는 제9항을 인용하므로 인용항 번호를 확인하여야 한다. 해당 사항은 이 통지에서 처음 지적한다.',
 amendment:'가상 연습 자료\n[문서 N1 · 최초통지 · 2026-10-05]\n제1~3항에 문헌 D1을 근거로 진보성 거절이유를 통지하였다. 인용번호 관련 지적은 없다.\n[보정 전 청구범위 C1 · 2026-10-01]\n청구항 1: 문서 분류 장치.\n청구항 2: 청구항 1에 있어서 표시부를 포함하는 장치.\n청구항 3: 청구항 9에 있어서 저장부를 포함하는 장치.\n[보정서 A1 · 접수일 2026-10-20]\n제1항에 유선 입력부를 추가한다. 제2·3항은 변경하지 않는다.\n[최후통지 직전 청구범위 C2 · 2026-10-20]\n청구항 1: 유선 입력부를 갖는 문서 분류 장치.\n청구항 2: 청구항 1에 있어서 표시부를 포함하는 장치.\n청구항 3: 청구항 9에 있어서 저장부를 포함하는 장치.\n예제의 청구항은 총 3항이다. 실제 사건의 절차 이력이나 법령 적용 시점을 증명하는 자료가 아니다.',
 rejection:'가상 연습 자료 · 실제 거절결정서가 아닙니다.\n문서 R1 · 거절결정서 · 2026-11-20 · 1쪽\n제1항: 특허법 제29조제2항.\n문서 수신·분류 구성은 가상 문헌 D1에, 결과 표시 구성은 가상 문헌 D3에 있으므로 D1과 D3의 결합으로 쉽게 발명할 수 있다.\n청구항 보정 여부와 출원인의 의견서 원문은 제공되지 않았다.',
 priorNotices:'가상 연습 자료\n[선행 통지 N1 · 2026-10-05 · 1쪽]\n제1항은 가상 문헌 D1의 단독 구성으로 쉽게 발명할 수 있다. 제29조제2항.\n[선행 통지 N2 · 2026-11-01 · 2쪽]\n제1항의 표시 구성은 가상 문헌 D2에 있으므로 D1과 D2를 결합할 수 있다. 제29조제2항.\n[자료 확보 상태]\n위 두 문서는 예제에서 제공하는 선행 통지 목록이다. 실제 행정처리 이력의 완전성, 청구범위 판본 및 보정 내용은 확인되지 않았다.'
};
Object.assign(samples,{
 quality_notice:{name:'가상_의견제출통지서와_청구범위.txt',text:qualityExamples.notice+'\n\n--- 통지 당시 청구범위 ---\n'+qualityExamples.claims},
 quality_claims:{name:'가상_심사대상_청구범위.txt',text:qualityExamples.claims},
 quality_final:{name:'가상_최후통지.txt',text:qualityExamples.final},
 quality_rejection:{name:'가상_거절결정서.txt',text:qualityExamples.rejection}
});
const qualityNode=(card,documentLabel,documentStage='unknown',extra={})=>({card,config:{documentLabel,documentStage,...extra}});
const qualityRecipes=[
 {id:'quality_notice_parallel',cat:'심사품질',name:'통지서 다각도 진단',desc:'같은 원문을 4개 관점으로 검토 → 통합 → 확인',img:'notice',sample:'quality_notice',llm:true,steps:[
  {card:'in_keyboard',config:{text:samples.quality_notice.text}},
  {card:'branch',config:{mode:'all'},branches:[
   {name:'자료·판본',steps:[qualityNode('quality_sources','가상 통지 N1 및 청구범위 C1','office_action')]},
   {name:'주문·이유',steps:[qualityNode('quality_consistency','가상 통지 N1','office_action')]},
   {name:'문헌·조합',steps:[qualityNode('quality_citations','가상 통지 N1','office_action')]},
   {name:'명확성 오지적',steps:[qualityNode('quality_clarity','가상 통지 N1 및 청구범위 C1','office_action')]}
  ]},qualityNode('quality_report','분기별 검토 초안','office_action'),'gate','out_screen']},
 {id:'quality_claims_parallel',cat:'심사품질',name:'청구범위 다각도 점검',desc:'인용관계·용어·이중한정·뒷받침 → 확인',img:'claims',sample:'quality_claims',llm:true,steps:[
  {card:'in_keyboard',config:{text:samples.quality_claims.text}},
  {card:'branch',config:{mode:'all'},branches:[
   {name:'종속·다중인용',steps:[qualityNode('quality_dependencies','심사대상 청구범위')]},
   {name:'선행기재·용어',steps:[qualityNode('quality_terms','심사대상 청구범위')]},
   {name:'이중한정',steps:[qualityNode('quality_preferences','심사대상 청구범위')]},
   {name:'뒷받침·실시가능성',steps:[qualityNode('quality_support','청구범위 및 설명 발췌')]}
  ]},qualityNode('quality_report','분기별 검토 초안'),'gate','out_screen']},
 {id:'quality_final_check',cat:'심사품질',name:'최후통지·보정 대조',desc:'전후 판본 묶기 → 발생 원인 검토 → 확인',img:'compare',sample:'quality_final',llm:true,steps:[
  {card:'in_keyboard',config:{text:samples.quality_final.text}},
  {card:'txt_bundle',config:{documentLabel:'최후통지 N2',documentDate:'2026-11-10',referenceLabel:'선행통지 및 보정 전후 판본',referenceText:qualityExamples.amendment}},
  qualityNode('quality_final_notice','최후통지와 선행 자료 묶음','final_notice'),'gate','out_screen']},
 {id:'quality_rejection_check',cat:'심사품질',name:'거절결정 사전통지 대조',desc:'결정의 핵심 이유 ↔ 모든 선행통지 → 확인',img:'review',sample:'quality_rejection',llm:true,steps:[
  {card:'in_keyboard',config:{text:samples.quality_rejection.text}},
  qualityNode('quality_rejection','가상 거절결정 R1','rejection',{documentDate:'2026-11-20',referenceText:qualityExamples.priorNotices}),'gate','out_screen']},
 {id:'quality_registration_check',cat:'심사품질',name:'등록청구항 최종 점검',desc:'최종 유효 청구항의 기재요건·이중한정 확인',img:'policy',llm:true,steps:[
  {card:'in_keyboard',config:{text:qualityExamples.claims.replace('심사대상 청구범위 · 기준일 2026-10-01','가상 등록공보의 최종 유효 청구범위 · 기준일 2026-11-20')}},
  qualityNode('quality_registration','가상 등록공보 최종 청구범위','grant',{documentDate:'2026-11-20'}),'gate','out_screen']}
];
const recipes=[
 {id:'branch_files',name:'PDF · HWPX 함께 만들기',desc:'키보드 입력 → 2개 분기 → 문서 2종',img:'branch',sample:'meeting',steps:[{card:'in_keyboard',config:{text:samples.meeting.text}},{card:'branch',config:{mode:'all'},branches:[{name:'PDF 문서',steps:['txt_pdf','out_pdf']},{name:'HWPX 문서',steps:['txt_hwpx','out_hwpx']}]}]},
 ...qualityRecipes,
 {id:'case_files',kp:true,name:'사건자료 일괄 내려받기',desc:'출원번호 → 이력과 원문 수집 → ZIP',img:'book',steps:['in_keyboard','kp_case','out_bundle']},
 {id:'citation_files',kp:true,name:'인용문헌 공보 내려받기',desc:'통지서 PDF → 국내 번호 확인 → 원문 ZIP',img:'notice',steps:['in_pdf','pdf_txt','kp_refs','out_bundle']},
 {id:'excel_view',name:'Excel 시트·열 추출',desc:'시트와 열 선택 → 표 확인',img:'csv',steps:['in_excel','out_screen']},
 {id:'parts_table',name:'청구항 구성 목록',desc:'청구항 원문 → 구성 후보 → Excel',img:'claims',steps:['in_keyboard','claim_parts','out_excel']},
 {id:'citation_chart',name:'인용문헌 구성대비표',desc:'청구항 입력 + 보조 인용문헌 → 근거 후보 Excel',img:'compare',steps:['in_keyboard','claim_parts','claim_chart','out_excel']},
 {id:'amendment_table',name:'보정 전후 비교표',desc:'보정 전 입력 + 보정 후 보조자료 → 변경표 Excel',img:'compare',steps:['in_keyboard','claim_diff','out_excel']},
 {id:'combined_parts',name:'원문과 구성 목록 합치기',desc:'원문 저장 → 구성 분해 → 원문과 함께 출력',img:'book',steps:['in_keyboard','variable','claim_parts','merge_text','out_txt']},
 {id:'restore_original',name:'구성 검토 후 원문 복원',desc:'원문 저장 → 구성 검토 승인 → 원문 불러오기',img:'review',steps:['in_keyboard','variable','claim_parts','gate',{card:'variable',config:{mode:'load'}},'out_screen']},
 {id:'kp_map',name:'진단번호 변환',desc:'진단번호 입력 → CSV 대조 → 출원번호 확인',img:'csv',steps:['in_keyboard','diagnostic_lookup','out_screen']},
 {id:'kp_history',kp:true,name:'KIPRIS · 사건 이력',desc:'출원번호 → 행정처리 이력 → TXT 저장',img:'book',steps:['in_keyboard','kp_history','out_txt']},
 {id:'kp_pdf',kp:true,name:'KIPRIS · 원문 내려받기',desc:'출원번호 → 상품과 발송 건 선택 → PDF 저장',img:'pdf',steps:['in_keyboard','kp_list','kp_download','out_pdf']},
 {id:'kp_version',kp:true,name:'KIPRIS · 통지 전 판본',desc:'출원번호 → 통지일 지정 → 청구항 복원 → TXT 저장',img:'claims',steps:['in_keyboard','kp_version','out_txt']},
 {id:'kp_claims',kp:true,name:'KIPRIS · 청구항 대조 준비',desc:'출원번호 → 공보 청구항 → 화면 확인',img:'claims',steps:['in_keyboard','kp_claims','out_screen']},
 ...[['op','의견제출통지서','quality_notice'],['re','거절결정서','quality_rejection'],['ann','등록공보','quality_registration']].map(([product,label,review])=>({
   id:'kp_'+product,kp:true,llm:true,name:'KIPRIS · '+label+' 진단',desc:'출원번호 → '+label+' 원문 → 추출문 검토 → AI 진단 초안',img:'review',
   steps:['in_keyboard',{card:'kp_list',config:{product}},'kp_download','pdf_txt','gate',review,'out_screen']
 })),
 {id:'translate',name:'LLM 번역',desc:'직접 입력 → 번역 → 화면 출력',img:'compose',llm:true,steps:[{card:'in_keyboard',config:{text:'업무 개선 사례를 다음 주 금요일까지 제출해 주시기 바랍니다.'}},'llm_translate','out_screen']},
 {id:'loop_polish',name:'문단별 문장 다듬기',desc:'문단마다 LLM 실행 → 결과 모아 보기',img:'conveyor',llm:true,steps:[{card:'in_keyboard',config:{text:'각 부서 담당자는 자료를 제출 바람.\n\n검토 결과는 다음 회의 때 공유할 예정임.'}},{card:'loop',config:{mode:'items',separator:'paragraph',maxItems:20},children:['llm_polish']},'out_screen']},
 {id:'patent_llm',name:'LLM 특허 검토',desc:'PDF → 청구항 → 기재불비 검토 → 확인',img:'claims',sample:'patent',llm:true,steps:['in_pdf','pdf_txt','claims','llm_review','gate','out_screen']},
 {id:'patent',name:'특허 표현 점검',desc:'PDF → 청구항 → 규칙 점검 → PDF',img:'policy',sample:'patent',steps:['in_pdf','pdf_txt','claims','review','txt_pdf','out_pdf']},
 {id:'meeting',name:'회의 후속 업무',desc:'회의록 → 업무 발췌 → 보고서 틀',img:'meeting',sample:'meeting',steps:['in_txt','tasks','report','out_txt']},
 {id:'condition',name:'조건에 따라 처리',desc:'‘긴급’ 포함 여부에 따라 경로 선택',img:'check',steps:[{card:'in_keyboard',config:{text:'긴급: 제출기한을 오늘 18시로 변경합니다.'}},{card:'branch',config:{mode:'condition',operator:'contains',value:'긴급'},branches:[{name:'조건 충족 · 긴급',steps:[{card:'txt_template',config:{template:'[긴급 처리]\n{{text}}'}},'out_screen']},{name:'조건 불충족 · 일반',steps:[{card:'txt_template',config:{template:'[일반 처리]\n{{text}}'}},'out_screen']}]}]},
 {id:'notice',name:'공문 처리',desc:'공문 → 담당·기한 → 보고서 PDF',img:'notice',sample:'notice',steps:['in_txt','tasks','report','txt_pdf','out_pdf']},
 {id:'complaint',name:'민원 검토',desc:'민원 → 검토 초안 틀 → 확인 → 출력',img:'complaint',sample:'complaint',steps:['in_txt','complaint','gate','out_txt']},
 {id:'stats',name:'실적 자료 정리',desc:'CSV → 텍스트 → 보고서 PDF',img:'stats',sample:'stats',steps:['in_csv','csv_txt','report','txt_pdf','out_pdf']}
];
// Source provenance is part of an in-memory practice workflow, never a saved approval.
const sourceKeys=Object.freeze(['text','referenceText','reference','sampleKey','sourceMode','documentLabel','documentDate','documentStage','referenceLabel','referenceDate']);
function sourceNodes(nodes){
 const out=[],seen=new Set();
 function visit(list,depth){if(!Array.isArray(list)||depth>6)return;for(const n of list){
  if(!n||typeof n!=='object'||seen.has(n)||out.length>=64)continue;seen.add(n);out.push(n);
  if(Array.isArray(n.branches))for(const b of n.branches)visit(b?.steps,depth+1);
  visit(n.children,depth+1);
 }}visit(nodes,0);return out;
}
function hasQualitySources(nodes){return sourceNodes(nodes).some(n=>byId[n.card]?.cat==='심사품질');}
function hasDemoSources(nodes){return sourceNodes(nodes).some(n=>n.config?.demoRecipe!==undefined||n.config?.demoNode!==undefined);}
function demoOriginal(node){
 const cfg=node.config||{},recipe=qualityRecipes.find(r=>r.id===cfg.demoRecipe);
 const original=recipe&&sourceNodes(recipe.steps)[Number(cfg.demoNode)];
 return original&&String(Number(cfg.demoNode))===cfg.demoNode&&original.card===node.card?{...defaults[node.card],...original.config}:null;
}
function sampleForInput(node,sampleKey){
 if(node.card==='in_excel')return null;
 const cfg=node.config||{};
 // An actual or missing actual file must never fall back to a remembered example.
 if(cfg.sourceMode!==undefined&&cfg.sourceMode!=='sample')return null;
 const key=cfg.sampleKey||sampleKey,sample=Object.hasOwn(samples,key)?samples[key]:null;
 if(!sample)return null;
 if(node.card==='in_keyboard')return cfg.sourceMode==='sample'&&cfg.text===sample.text?sample:null;
 const type=byId[node.card]?.output;
 if(byId[node.card]?.cat!=='입력'||type==='docx'||(['csv','text'].includes(type)&&(type==='csv')!==sample.name.endsWith('.csv')))return null;
 return sample;
}
function isPracticeSources(nodes,{sampleKey=null,hasFile=()=>false}={}){
 const list=sourceNodes(nodes),inputs=list.filter(n=>byId[n.card]?.cat==='입력');
 if(!inputs.length||demoSourceErrors(nodes).length)return false;
 for(const n of list){
  const cfg={...defaults[n.card],...n.config},original=demoOriginal(n);
  if(byId[n.card]?.cat==='입력'){
   if(hasFile(n.id)||['file','text'].includes(cfg.sourceMode))return false;
   if(!(original&&n.card==='in_keyboard'&&cfg.text===original.text)&&!sampleForInput(n,sampleKey))return false;
  }
  // References and version context in any branch count, including general LLM cards.
  if(!original&&sourceKeys.some(key=>!['text','sourceMode','sampleKey'].includes(key)&&cfg[key]!==undefined&&cfg[key]!==''&&cfg[key]!==defaults[n.card]?.[key]))return false;
 }
 return true;
}
function clearPracticeSources(nodes,{sampleKey=null,hasFile=()=>false}={}){
 for(const n of sourceNodes(nodes)){
  const cfg=n.config||(n.config={}),original=demoOriginal(n),sample=sampleForInput(n,sampleKey);
  // Clear only values still matching their known example. Keep already entered real evidence.
  if(original)for(const key of sourceKeys){
   if(['sourceMode','sampleKey'].includes(key))continue;
   if(key==='text'&&(hasFile(n.id)||['text','file'].includes(cfg.sourceMode)))continue;
   if((cfg[key]??'')===(original[key]??''))delete cfg[key];
  }
  if(n.card==='in_keyboard'&&sample&&!hasFile(n.id)&&cfg.text===sample.text)delete cfg.text;
  delete cfg.sampleKey;delete cfg.demoRecipe;delete cfg.demoNode;
  if(byId[n.card]?.cat==='입력')cfg.sourceMode=n.card==='in_keyboard'?'text':'file';
  else delete cfg.sourceMode;
 }
 return nodes;
}
function clearSourceData(nodes){
 for(const n of sourceNodes(nodes)){
  const cfg=n.config||(n.config={});
  for(const key of sourceKeys)delete cfg[key];
  delete cfg.demoRecipe;delete cfg.demoNode;
  if(byId[n.card]?.cat==='입력')cfg.sourceMode=n.card==='in_keyboard'?'text':'file';
 }
 return nodes;
}
for(const recipe of qualityRecipes){
 sourceNodes(recipe.steps).forEach((n,i)=>{
  if(byId[n.card]?.cat==='입력'||byId[n.card]?.cat==='심사품질'||n.card==='txt_bundle'){
   n.config={...n.config,demoRecipe:recipe.id,demoNode:String(i)};
  }
 });
}
function demoSourceErrors(nodes){
 const list=sourceNodes(nodes);if(!hasDemoSources(nodes))return [];
 const errors=[],recipeIds=new Set(list.map(n=>n.config?.demoRecipe).filter(Boolean));
 for(const n of list){
  const cfg={...defaults[n.card],...n.config};let invalid=false;
  if(cfg.demoRecipe!==undefined||cfg.demoNode!==undefined){
   const recipe=qualityRecipes.find(r=>r.id===cfg.demoRecipe);
   const original=recipe&&sourceNodes(recipe.steps)[Number(cfg.demoNode)];
   const expected=original&&{...defaults[original.card],...original.config};
   invalid=!expected||String(Number(cfg.demoNode))!==cfg.demoNode||original.card!==n.card||recipeIds.size!==1||sourceKeys.some(key=>(cfg[key]??'')!==(expected[key]??''));
  }else{
   // Replacing an input card or adding real material cannot leave old demo companions active.
   invalid=byId[n.card]?.cat==='입력'||sourceKeys.some(key=>!['sourceMode','documentStage'].includes(key)&&cfg[key]!==undefined&&cfg[key]!==''&&(cfg[key]!==defaults[n.card]?.[key]));
  }
  if(invalid)errors.push({id:n.id??null,msg:'가상 연습자료가 변경되었거나 실제 자료와 섞였습니다. 실제 업무로 전환하여 자료·판본을 다시 확인하세요.'});
 }
 return errors;
}
const api={cards,byId,roleLabels,roleModes,samples,recipes,defaults,createNode,cloneNodes,sanitizePosition,sanitizeSketchbook,sourceKeys,sourceNodes,hasQualitySources,hasDemoSources,sampleForInput,isPracticeSources,clearPracticeSources,clearSourceData,demoSourceErrors,format:{bundle:'사건자료',xlsx:'Excel',zip:'ZIP',kipris:'원문 목록',none:'시작',any:'문서',pdf:'PDF',text:'TXT',csv:'CSV',hwpx:'HWPX',docx:'DOCX',end:'완료'}};
root.WC=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
