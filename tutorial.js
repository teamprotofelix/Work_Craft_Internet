/* Guided learning reads the live studio. Only progress codes leave this tab. */
window.WCTutorial = function (app) {
  'use strict';
  const $ = id => document.getElementById(id);
  const find = selector => document.querySelector(selector);
  const book = $('lessons'), coach = $('coach'), ring = $('lessonRing');
  const courses = [
    ['첫 번째 업무 만들기','compose',5,null,'세 카드를 연결해 직접 쓴 글을 PDF로 만들어요.'],
    ['하나의 자료로 여러 결과물 만들기','branch',3,'branch_files','분기로 회의록을 PDF와 한글 문서로 한 번에 받아요.'],
    ['상황에 따라 다른 업무 처리하기','check',4,'condition','조건을 바꾸고 긴급·일반 경로의 차이를 확인해요.'],
    ['AI를 업무에 연결하기','robot-work',4,'translate','전송 범위를 확인하고 가상 공문을 번역해요.',true],
    ['반복되는 업무 자동화하기','conveyor',5,'loop_polish','문단마다 같은 지시를 적용하고 한 번에 모아요.',true],
    ['중요한 순간에는 사람이 판단하기','complaint',3,'complaint','민원 초안을 읽고 출력 전에 승인하거나 중단해요.'],
    ['심사품질 다각도 진단','notice',8,'quality_notice_parallel','자료·판본, 주문·이유, 문헌·조합, 명확성을 차례로 검토하고 초안을 합쳐요.',true],
    ['나만의 설계도 완성하기','blueprint',4,'editable','문서 흐름을 수정하고 저장해 다른 업무에 재사용해요.']
  ].map(([title,image,minutes,recipe,description,ai],index)=>({title,image,minutes,recipe,description,ai,id:index+1}));
  const key='workcraft.learning.v1';
  let history={}, active=null, frame=0, lastCheck=0, target=null, signature='';
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    for(const {id} of courses){
      const item=saved?.[id];
      // Older v1 entries stored the current step alongside the completion flag.
      const attempt=item?.attempt??(item?.complete===false?item:null);
      if(item?.complete===true||Number.isInteger(attempt?.step)){
        history[id]={complete:item.complete===true,attempt:Number.isInteger(attempt?.step)?{
          step:attempt.step,skipped:Array.isArray(attempt.skipped)?attempt.skipped.filter(Number.isInteger):[]
        }:null};
      }
    }
  }catch{}
  function persist(){
    try{localStorage.setItem(key,JSON.stringify(history));}catch{app.toast('학습 기록은 이 창에서만 유지됩니다.');}
  }
  function library(){
    book.innerHTML='<div class="lesson-intro"><img src="assets/robot-happy.webp" alt="큐리" width="64"><h2>작은 업무부터 하나씩<br>만들어 볼까요?</h2></div>'+
      courses.map(c=>{
        const record=history[c.id];
        const current=active?.course===c;
        const attempt=record?.attempt;
        const state=[record?.complete?'학습 완료':'',attempt?.skipped.length?'건너뜀':'',
          attempt?(current?'진행 중 · '+attempt.step+'단계':'재시작 필요'):''].filter(Boolean).join(' · ');
        return '<article><img src="assets/'+c.image+'.webp" alt=""><div><h3>'+c.id+'. '+c.title+'</h3><p>'+c.description+'</p>'+
          '<small>약 '+c.minutes+'분 · '+(c.ai?'실제 AI 필요 · 응답 시간 별도':'로컬 처리')+'</small></div>'+
          '<footer><span>'+state+'</span><button class="quiet" data-lesson="'+c.id+'">'+(current?'안내로 돌아가기':record?.complete?'다시 학습하기':attempt?'다시 시작':'시작하기')+'</button></footer></article>';
      }).join('')+'<button class="quiet" id="resetLearning">학습 기록 초기화</button>';
    book.closest('aside').scrollTop=0;
    book.querySelector('button').focus({preventScroll:true});
  }
  function closeLibrary(){find('[data-close-drawer="toolDrawer"]').click();}
  book.onclick=e=>{
    if(e.target.id==='resetLearning'){
      history={};
      if(active)active.recording=false;
      persist();library();
      app.toast(active?'기록을 초기화했습니다. 새 실습부터 다시 기록합니다.':'학습 기록을 초기화했습니다.');return;
    }
    const course=courses[Number(e.target.dataset.lesson)-1];
    if(!course)return;
    if(active?.course===course){closeLibrary();active.hidden=false;refresh();return;}
    start(course);
  };
  function busy(){
    if(!app.blocked())return false;
    app.toast('진행 중인 작업을 마치거나 중단한 뒤 다시 선택해 주세요.');return true;
  }
  function start(course){
    if(busy())return;
    const ai=course.ai?'<p>실제 AI 사용량과 비용이 발생할 수 있어요. 가상 자료만 사용하고 전송 전에 직접 확인하세요. '+
      (app.read().ready()?'설정이 준비됐어요. 통신은 실행할 때 확인합니다.':'인터넷 연결과 API 연결 설정을 확인해 주세요.')+'</p>':'';
    app.dialog('<h2 id="dialogTitle">'+course.title+'</h2><p>'+course.description+'</p>'+ai+
      '<p>일반 작업은 이 창에 보관됩니다. 새로고침하면 원문·첨부·결과와 학습 중 편집은 사라집니다. 설계도 JSON은 구조와 설정만 담습니다.</p>'+
      (active?'<p>현재 학습 작업은 새 과정으로 교체됩니다.</p>':'')+
      '<div class="actions"><button class="quiet" data-close autofocus>취소</button><button id="backupLesson" class="quiet">설계도 내보내기</button><button class="primary" id="beginLesson">처음부터 시작</button></div>');
    $('backupLesson').onclick=()=>$('exportDesignsBtn').click();
    $('beginLesson').onclick=()=>{
      if(busy())return;
      app.closeDialog();clear();
      app.changeLesson(course.id===2?null:course.recipe);
      active={course,recording:true,completed:false,work:app.read().workId,loaded:course.id!==2,skipped:new Set(),choices:new Set(),
        received:new Set(),history:[],hidden:false,back:0,hint:false};
      $('studioRoot').classList.add('learning');
      refresh();frame=requestAnimationFrame(track);
    };
  }
  function clear(){
    cancelAnimationFrame(frame);
    $('studioRoot').classList.remove('learning');
    $('studioRoot').append(coach,ring);
    coach.hidden=ring.hidden=true;coach.replaceChildren();
    target=null;active=null;signature='';
  }
  function leave(){
    if(busy())return;
    app.dialog('<h2 id="dialogTitle">학습을 마칠까요?</h2><p>돌아가면 학습 작업은 닫힙니다. 계속 편집을 선택하면 원래 작업과 그 원문·첨부·결과를 학습 작업으로 교체합니다.</p>'+
      '<div class="actions"><button class="quiet" data-close>취소</button><button class="quiet" id="saveLesson">나의 설계도로 저장</button>'+
      '<button class="quiet" id="keepLesson">학습 작업으로 계속 편집</button><button class="primary" id="returnLesson">이전 일반 작업으로 돌아가기</button></div>');
    $('saveLesson').onclick=()=>{app.closeDialog();app.saveDesign();};
    for(const id of ['returnLesson','keepLesson'])$(id).onclick=()=>{
      app.closeDialog();clear();app.endLesson(id==='returnLesson');
    };
  }

  const guide=(target,message,hint='강조된 도구를 직접 조작해 보세요.')=>({target,message,hint});
  const visible=el=>el&&el.getClientRects().length>0;
  function cardStep(card){
    const name=WC.byId[card].name;
    if(!visible(find('[data-tool-pane="cards"]')))return guide('#toolsBtn','카드 보관함을 열어 '+name+' 카드를 찾아보세요.');
    const selector='[data-card="'+card+'"]';
    return visible(find(selector))?guide(selector,name+' 카드를 눌러 흐름에 추가하세요.','원하는 위치에 끌어 놓아도 돼요.'):
      guide('#cardSearch','검색어를 지우고 전체 분류에서 '+name+'을 찾아보세요.');
  }
  function saveStep(){
    if(visible($('saveBtn')))return guide('#saveBtn','설계도 저장을 눌러 다시 쓸 이름을 정하세요.');
    if(visible($('saveMenuBtn')))return guide('#saveMenuBtn','설계도 저장을 선택하세요.');
    return guide('#menuBtn','메뉴에서 설계도 저장을 열어 주세요.');
  }
  function next(s){
    const a=active,c=a.course,id=c.id;
    if(a.completed)return guide('#tutorialBtn',c.description+' 이제 직접 활용해 보세요.');
    const [first,second,third]=s.steps;
    const todo=[];
    function step(done,action){todo.push({done,action});}
    if(id===2)step(a.loaded,()=>visible($('recipes'))?
      guide('[data-recipe="branch_files"]','PDF · HWPX 함께 만들기를 선택하세요. 분기마다 같은 회의록을 사용해요.'):
      guide('#designsBtn','설계도 보관함에서 두 문서를 만드는 흐름을 열어 보세요.'));
    if(id===1){
      for(const [i,card] of ['in_keyboard','txt_pdf','out_pdf'].entries()){
        step(s.steps[i]?.card===card,()=>s.steps[i]?guide(visible($('undoBtn'))?'#undoBtn':'.board-more summary','순서가 달라요. 잘못 추가한 카드를 취소하거나 다시 연결하세요.','키보드 입력 → TXT → PDF → PDF 출력 순서입니다.'):cardStep(card));
      }
      step(a.pair===first?.id+'-'+second?.id,()=>!first||!second?guide('#toolsBtn','입력과 변환 카드를 먼저 추가해 주세요.'):s.pending?.id===first.id?
        guide('[data-port-in="'+second.id+'"]','변환 카드의 왼쪽 연결점을 눌러 입력을 확인하세요.'):
        guide('[data-port-out="'+first.id+'"]','카드가 순서대로 연결됐어요. 입력 카드 오른쪽 점을 눌러 연결을 확인해 볼까요?'));
      step(!!third?.config.outputTitle?.trim(),()=>!third?cardStep('out_pdf'):visible($('cfg_outputTitle'))&&s.selected===third.id?
        guide('#cfg_outputTitle','문서 제목을 입력하고 작업대로 돌아가세요.'):
        visible($('cardActionMenu'))&&s.selected===third.id?guide('[data-card-action="settings"]','설정을 눌러 문서 제목을 정하세요.'):
        guide('[data-card-menu="'+third.id+'"]','PDF 출력 카드의 더보기에서 설정을 여세요.'));
    }
    if(id===1)step(!!first?.config.text?.trim(),()=>guide('#runBtn','실행을 누르고 PDF로 만들 글을 직접 입력하세요.'));
    if(id===8){
      const old=s.steps.find(n=>n.card==='out_txt');
      step(!old,()=>visible($('cardActionMenu'))&&s.selected===old.id?
        guide('[data-card-action="remove"]','삭제를 누르고 확인하세요. 다음에는 화면 출력으로 교체할 거예요.'):
        guide('[data-card-menu="'+old.id+'"]','TXT 출력 카드의 더보기를 열고 삭제하세요. 화면 출력으로 교체해 볼게요.'));
      step(s.steps.some(n=>n.card==='out_screen'),()=>cardStep('out_screen'));
      step(s.steps.some(n=>n.card==='txt_clean'),()=>cardStep('txt_clean'));
      if(a.saved&&(!s.valid()||a.saved!==s.shape())){a.saved=null;a.exported=false;}
      step(a.saved,saveStep);
      step(a.exported,()=>visible($('exportDesignsBtn'))?guide('#exportDesignsBtn','JSON 내보내기로 구조를 받아 다른 업무에 가져올 수 있어요.'):guide('#designsBtn','설계도 보관함에서 JSON 내보내기를 찾아보세요.'));
    }
    if(id===3){
      const branch=s.nodes.find(n=>n.card==='branch');
      step(branch?.config.value==='긴급:'&&branch.config.operator==='contains',()=>visible($('cfg_value'))?
        guide('#cfg_value','비교 문구를 “긴급:”으로 바꾸세요. 콜론까지 넣어 주세요.'):
        guide('[data-card-open="'+branch?.id+'"]','분기 설정에서 문구 포함 조건을 바꿔 보세요.'));
      step(a.choices.has(0),()=>guide('#runBtn','실행을 눌러 “긴급:”이 포함된 글로 첫 경로를 확인하세요.'));
      step(a.choices.has(1),()=>guide('#runBtn','다시 실행하고 입력에서 “긴급:”을 지워 일반 경로를 확인하세요.'));
    }else if(id!==8){
      if(c.ai)step(s.ready(),()=>!navigator.onLine?guide('#tutorialBtn','인터넷에 연결하거나 보관함에서 로컬 과정을 선택하세요.'):
        visible($('settingsBtn'))?guide('#settingsBtn','실제 AI를 사용해요. 연결을 설정하고 필요하면 직접 테스트하세요.'):
        guide('#menuBtn','메뉴에서 API 연결 설정을 열어 주세요. 실제 API 비용이 발생할 수 있어요.'));
      const approved=card=>s.currentRun?.reviews.some(r=>r.card===card&&r.decision==='approved');
      if(c.ai)step(approved({4:'llm_translate',5:'llm_polish',7:'quality_sources'}[id]),
        ()=>guide('#runBtn',id===5?'실행을 누르고 빈 줄로 나눈 두 문단을 확인하세요.':id===7?'실행을 눌러 가상 통지서와 청구범위의 판본을 확인하세요.':'번역 카드가 공문에 번역 지시를 적용해요. 실행을 눌러 전송할 내용을 확인하세요.'));
      if(id===6||id===7)step(approved('gate'),()=>guide('#runBtn','실행 후 검토 카드에서 잠시 멈춰요. 초안을 읽고 승인 또는 중단을 선택하세요.'));
      step(a.seen===s.currentRun?.runId&&!!a.seen,()=>guide('#runBtn',c.description+' 실행을 눌러 입력을 확인하세요.'));
      if(id===2)for(const type of ['pdf','hwpx'])step(a.received.has(type),()=>guide('#runAction','결과 보기에서 '+type.toUpperCase()+' 파일을 선택해 받으세요.'));
    }
    const index=todo.findIndex((t,i)=>!t.done&&!a.skipped.has(i));
    a.index=index;a.total=todo.length;
    if(index===-1)return guide('#tutorialBtn',a.skipped.size?'건너뛴 단계가 있어요. 다시 시작해 직접 해보세요.':c.description+' 이제 직접 활용해 보세요.');
    return todo[index].action();
  }
  function situation(s,base,modal){
    const a=active,id=a.course.id;
    if(modal===$('dialog')){
      if($('confirmSourcesBtn'))return guide($('confirmSourcesBtn').disabled?'#sourceAcknowledgement':'#confirmSourcesBtn','전송할 자료와 비용을 확인하세요. 동의할 때만 직접 승인하세요.');
      if($('confirmSave'))return guide('#designName','설계도 이름을 정하고 저장하세요. 원문과 결과는 저장되지 않아요.');
      if($('setting_model'))return guide('#setting_model','모델과 연결 정보를 확인하고 설정을 저장하세요.');
      return null;
    }
    if(modal===$('inputStudio')){
      const field=$('cfg_text');
      if(id===3&&field&&field.value.includes('긴급:')===a.choices.has(0))
        return guide('#cfg_text',a.choices.has(0)?'“긴급:”을 지우면 두 번째 경로로 진행해요.':'본문에 “긴급:”을 넣어 주세요.');
      if(visible(field)&&!field.value.trim())return guide('#cfg_text',id===1?'PDF로 만들 문장을 직접 입력하세요.':'가상 자료를 입력하세요.');
      if(id===5&&field&&!/\n\s*\n/.test(field.value.trim()))return guide('#cfg_text','빈 줄을 사이에 두고 두 문단 이상 입력해 주세요.');
      if(!s.inputFlow?.run)return guide('#closeInputStudio','입력을 마쳤다면 닫고 상단 실행을 누르세요.');
      if($('continueRun').disabled)return guide('#inputChoices','준비가 필요한 원문이나 보조자료를 먼저 확인하세요.');
      return guide('#continueRun',a.course.ai?'가상 자료와 판본을 확인한 뒤 실행하세요. 전송은 직접 승인합니다.':'자료를 확인하고 실행하세요.');
    }
    if(modal===$('outputStudio')){
      if(!s.outputFlow?.item)return guide('#closeOutputStudio','아직 결과가 없어요. 닫고 실행을 준비하세요.');
      if(s.currentRun?.status!=='completed')return guide('#closeOutputStudio','미완료 결과입니다. 경고를 읽고 실행 기록을 확인하세요.');
      if(id===2&&a.received.size<2){
        const type=s.outputFlow.item?.r.type;
        return a.received.has(type)?guide('#outputChoices','다른 형식을 선택해 두 번째 문서도 받아 보세요.'):guide('#downloadStep','파일 받기를 눌러 다운로드를 요청하세요.');
      }
      return guide('#closeOutputStudio',id===7?'인용 미확인 항목과 AI 초안을 검토한 뒤 닫으세요.':id===3?'선택된 경로의 처리 문구를 읽은 뒤 닫으세요.':'결과를 확인하고 닫으면 안내로 돌아가요.');
    }
    if(s.pendingApproval)return visible($('approveGate'))?guide('#approveGate','초안과 인용을 읽고 직접 승인하거나 중단하세요.'):guide('#workspaceBtn','작업 정보의 실행 탭에서 승인 또는 중단을 선택하세요.');
    if(s.running){
      const event=WCEngine.executionLocation(s.currentRun.trace);
      const round=event?.iterationPath?.at(-1);
      return guide('#stopBtn',(round?'문단 '+round.index+' / '+round.total+' · ':'')+s.runText+' · 중단할 수 있어요.');
    }
    if(visible($('saveState')))return guide('#rescueDesign','저장에 실패했어요. 설계도를 내보내고 저장 공간을 확인하세요.');
    if(['failed','partial','cancelled'].includes(s.currentRun?.status))
      return guide('#runAction',s.currentRun.errorCode==='OFFLINE'?'인터넷 연결을 확인하거나 로컬 과정을 선택하세요.':
        '실행이 끝나지 않았어요. 기록과 연결 설정을 확인한 후 직접 다시 실행하세요.','서버 오류가 계속되면 잠시 후 재시도하거나 로컬 과정을 선택하세요.');
    if(a.work!==s.workId)return guide('#tutorialBtn','다른 작업을 열었어요. 이 과정을 다시 시작하거나 종료하세요.');
    if(id===5&&s.currentRun?.status==='completed'&&!a.seen)return guide('#runBtn','반복 카드에서 문단을 선택하고 두 문단 이상으로 다시 실행하세요.');
    if(a.loaded&&id!==1&&!(id===8&&a.index<3)&&!s.valid())return guide('#runBtn','연결을 확인하세요. 실행 버튼에서 문제 카드를 찾을 수 있어요.');
    return base;
  }
  function refresh(){
    if(!active)return;
    const s=app.read(),a=active,c=a.course;
    const modal=find('#dialog[open]')||find('dialog[open]');
    let base=next(s);
    let instruction=situation(s,base,modal);
    const host=modal||$('studioRoot');
    if(coach.parentNode!==host){host.append(coach,ring);signature='';}
    if(visible(book)||!instruction){
      coach.hidden=ring.hidden=true;target=null;signature='';return;
    }
    const finished=a.index<0&&instruction===base&&!modal;
    const step=a.index<0?a.total:a.index+1;
    // A completed attempt remains closed. Modals, connectivity and later edits
    // may affect guidance, but only a new attempt can record progress again.
    if(!a.completed&&a.recording&&!modal){
      const record=history[c.id]??={complete:false,attempt:null};
      if(finished&&!a.skipped.size){
        a.completed=true;
        record.complete=true;
        record.attempt=null;
        persist();
      }else if(record.attempt?.step!==step||record.attempt.skipped.length!==a.skipped.size){
        record.attempt={step,skipped:[...a.skipped]};
        persist();
      }
    }
    if(!modal&&!a.back&&a.history.at(-1)?.message!==instruction.message){
      a.history.push(instruction);if(a.history.length>40)a.history.shift();
    }
    if(a.back&&!modal)instruction=a.history.at(-1-a.back)||instruction;
    let el=find(instruction.target);
    if(!modal&&el&&!el.closest('.studio-drawer')&&visible($('toolDrawer'))){
      instruction=guide('[data-close-drawer="toolDrawer"]','닫기를 눌러 스케치북으로 돌아가세요.');
      el=find(instruction.target);
    }
    if(!modal&&visible($('workspaceDrawer'))&&!s.pendingApproval&&!el?.closest('#workspaceDrawer')){
      instruction=guide('#workspaceBtn','작업 정보를 닫고 스케치북으로 돌아가세요.');el=$('workspaceBtn');
    }
    if(el!==target){
      target=el;
      if(visible(el)&&!a.hidden){
        const node=el.closest('.sketch-node');
        if(node){
          const box=node.getBoundingClientRect(),bounds=$('boardViewport').getBoundingClientRect();
          if(box.left<bounds.left+60||box.right>bounds.right||box.top<bounds.top||box.bottom>bounds.bottom-120)s.focus(node.dataset.step);
        }else if(el.closest('.studio-drawer')&&!el.matches('input,textarea'))el.scrollIntoView({block:'nearest'});
      }
    }
    const state=[step,instruction.message,a.hint,a.hidden,a.back,finished,modal?.id,s.running].join('|');
    if(signature===state)return;
    signature=state;
    coach.hidden=false;
    coach.className=modal?'lesson-inline':'';
    const button=(key,label)=>'<button type="button" data-guide="'+key+'">'+label+'</button>';
    if(a.hidden){coach.innerHTML=button('show','큐리 안내 열기');return;}
    const art=finished?'happy':s.running?'work':s.currentRun?.error?'idle':'builder';
    const title=finished?(a.skipped.size?'연습 종료':'학습 완료'):c.title+' · '+step+'/'+a.total;
    const actions=finished?button('save','저장')+button('keep','계속 편집')+button('next','다음 과정')+button('library','목록'):
      (a.history.length>a.back+1?button('back','이전'):'')+(a.back?button('now','현재 단계'):button('hint','힌트'))+
      (!s.running&&a.index>=0?button('skip','건너뛰기'):'');
    coach.innerHTML='<img alt="큐리" width="54" height="54" src="assets/robot-'+art+'.webp"><div class="lesson-text" role="status"><strong>'+title+'</strong><p></p></div>'+
      '<div class="lesson-controls">'+(modal?'':actions+(!s.running?button('restart','처음부터'):'')+button('end','종료'))+button('hide','접기')+'</div>';
    coach.querySelector('p').textContent=instruction.message+(a.hint?' '+instruction.hint:'');
  }
  function track(now){
    if(!active)return;
    if(now-lastCheck>100){lastCheck=now;refresh();}
    const show=!coach.hidden&&!active.hidden&&visible(target);
    ring.hidden=!show;
    if(show){
      const box=target.getBoundingClientRect();
      const rect=[box.left,box.top,box.width,box.height].join(',');
      if(ring.dataset.rect!==rect){
        ring.dataset.rect=rect;
        ring.style.cssText='left:'+Math.max(2,box.left-3)+'px;top:'+(box.top-3)+'px;width:'+(box.width+6)+'px;height:'+(box.height+6)+'px';
      }
      if(!coach.closest('dialog')){
        const below=innerHeight-box.bottom;
        coach.classList.toggle('lesson-above',below<coach.offsetHeight+28&&box.top>coach.offsetHeight+Math.min(126,innerHeight*.2)+10);
      }
    }
    frame=requestAnimationFrame(track);
  }
  coach.onclick=e=>{
    const a=active,cmd=e.target.dataset.guide;
    if(!cmd||!a)return;
    if(cmd==='hide'||cmd==='show')a.hidden=cmd==='hide';
    if(cmd==='hint')a.hint=!a.hint;
    if(cmd==='back')a.back++;
    if(cmd==='now')a.back=0;
    if(cmd==='skip'&&a.index>=0){a.skipped.add(a.index);a.hint=false;a.back=0;}
    if(cmd==='end'||cmd==='keep')return leave();
    if(cmd==='restart')return start(a.course);
    if(cmd==='next')return start(courses[a.course.id%courses.length]);
    if(cmd==='library')return $('tutorialBtn').click();
    if(cmd==='save')return app.saveDesign();
    refresh();
  };
  return {
    library,
    loaded(id){
      if(active&&active.course.recipe===id){
        active.loaded=true;active.work=app.read().workId;active.choices.clear();active.received.clear();active.seen=null;
      }
    },
    connected(source,id){if(active)active.pair=source+'-'+id;},
    saved(){
      if(active?.course.id!==8)return;
      const s=app.read();
      if(active.work===s.workId&&s.valid()&&s.steps.some(n=>n.card==='txt_clean')&&s.steps.at(-1)?.card==='out_screen'){
        active.saved=s.shape();active.exported=false;
      }
    },
    downloaded(name){
      if(!active)return;
      const s=app.read(),item=s.outputFlow?.item;
      if(active.work!==s.workId)return;
      if(item&&item.r.runId===active.seen&&item.name===name)active.received.add(item.r.type);
      if(active.saved&&active.saved===s.shape()&&name==='workcraft-design-v4.json')active.exported=true;
    },
    viewed(record,item){
      if(!active||!item||record?.status!=='completed')return;
      const s=app.read(),id=active.course.id;
      if(!active.loaded||s.workId!==active.work||record!==s.currentRun||!s.valid())return;
      if(id===1&&(item.r.type!=='pdf'||item.nodeId!==s.steps[2]?.id))return;
      if(id===3){
        const branch=s.nodes.find(n=>n.card==='branch');
        const which=branch?.branches.findIndex(b=>b.steps.some(n=>n.id===item.nodeId));
        if(branch?.config.value==='긴급:'&&branch.config.operator==='contains'&&which===(s.steps[0]?.config.text?.includes('긴급:')?0:1))active.choices.add(which);
      }
      if(active.course.ai){
        if(!item.r.aiDraft)return;
        const completed=[...record.trace.invocations.values()].filter(event=>event.event==='completed')
          .map(event=>s.nodes.find(n=>n.id===event.nodeId)?.card);
        if(id===4&&!completed.includes('llm_translate'))return;
        if(id===5&&(!completed.includes('loop')||completed.filter(card=>card==='llm_polish').length<2))return;
        if(id===7&&!['quality_sources','quality_consistency','quality_citations','quality_clarity','quality_report'].every(card=>completed.includes(card)))return;
      }
      if([6,7].includes(id)&&!record.reviews.some(r=>r.card==='gate'&&r.decision==='approved'))return;
      if(active.seen!==record.runId)active.received.clear();
      active.seen=record.runId;
    }
  };
};
