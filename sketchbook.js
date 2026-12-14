/* WorkCraft spatial editor. The execution tree is owned by app.js; geometry never changes its order. */
(function (root) {
  'use strict';
  const S = root.WCSpatial;
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const statusNames = {idle:'',running:'실행 중',done:'완료',waiting:'검토 대기',skipped:'건너뜀',error:'실패',partial:'부분 결과',stopped:'중단'};
  class Board {
    constructor(options) {
      this.el=options.container;this.callbacks=options;this.mode='select';this.selectedIds=new Set();this.pending=null;this.gesture=null;this.space=false;this.touches=new Map();this.tourIndex=-1;this.listeners=[];this.cameraTarget=null;this.lastSize=null;this.resizePending=false;this.cancelledClicks=new Map();this.lastPointerUp=null;this.cameraFrame=0;
      this.mount();
    }
    listen(el,type,handler,options) {el.addEventListener(type,handler,options);this.listeners.push(()=>el.removeEventListener(type,handler,options));}
    mount() {
      this.el.innerHTML=`<div class="sketchbook">
        <div class="board-toolbar" role="group" aria-label="스케치북 도구">
          <div class="board-tool-group" role="group" aria-label="조작 모드">
            <button data-board-action="select" class="active" aria-pressed="true" aria-label="선택" title="선택 · V"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3l15 10-7 1-4 7Z"/></svg><span class="board-label">선택</span></button>
            <button data-board-action="pan" aria-pressed="false" aria-label="이동" title="화면 이동 · H 또는 Space + 드래그"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 12V6a1.5 1.5 0 013 0v5-7a1.5 1.5 0 013 0v7-6a1.5 1.5 0 013 0v7-4a1.5 1.5 0 013 0v7a7 7 0 01-13 3l-3-5q0-3 3-1l2 2"/></svg><span class="board-label">이동</span></button>
          </div>
          <div class="board-tool-group board-view-tools" role="group" aria-label="배율과 보기">
            <button data-board-action="zoom-out" aria-label="축소" title="축소"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg></button>
            <button data-board-action="reset-zoom" id="boardZoom" title="100% 배율로 보기">100%</button>
            <button data-board-action="zoom-in" aria-label="확대" title="확대"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5v14"/></svg></button>
            <button data-board-action="fit" aria-label="전체 보기" title="전체 흐름 맞춤 · 0"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M7 9h10v6H7Z"/></svg><span class="board-label">전체 보기</span></button>
          </div>
          <details class="board-more">
            <summary aria-label="스케치북 도구 더보기" title="스케치북 도구 더보기">⋯</summary>
            <div class="board-more-tools">
              <div class="board-tool-group" role="group" aria-label="배치">
                <button data-board-action="add-frame" title="선택한 카드를 둘러싼 작업 영역 만들기" aria-label="영역"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v20M18 2v20M2 6h20M2 18h20M9 10h6v4H9Z"/></svg><span class="board-label">영역</span></button>
                <button data-board-action="arrange" title="실행 순서에 따라 카드를 다시 정렬" aria-label="자동 배치"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6v5H9ZM3 16h6v5H3Zm12 0h6v5h-6ZM12 8v4M6 16v-4h12v4"/></svg><span class="board-label">자동 배치</span></button>
                <button data-board-action="snap" aria-pressed="true" title="20 단위 격자에 맞추기" aria-label="격자 맞춤"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h6v6H3Zm12 0h6v6h-6ZM3 15h6v6H3Zm9-3 9 3-4 2-2 4Z"/></svg><span class="board-label">격자 맞춤</span></button>
                <button data-board-action="focus" title="선택 카드로 이동 · F" aria-label="선택 보기"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v5m0 10v5M2 12h5m10 0h5M4 12a8 8 0 1016 0 8 8 0 10-16 0M11 12h2"/></svg><span class="board-label">선택 보기</span></button>
              </div>
              <div class="board-tool-group" role="group" aria-label="편집 이력">
                <button id="undoBtn" data-board-action="undo" aria-label="되돌리기" title="되돌리기"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l-6 6 6 6M3 11h10q8 0 8 8"/></svg></button>
                <button id="redoBtn" data-board-action="redo" aria-label="다시 적용" title="다시 적용"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l6 6-6 6m6-6H11q-8 0-8 8"/></svg></button>
              </div>
              <div class="board-tool-group" role="group" aria-label="작업 공간">
                <button data-board-action="toggle-minimap" aria-controls="boardMinimap" aria-expanded="false" aria-label="미니맵" title="미니맵"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5l7-2 6 3 7-2v15l-7 2-6-3-7 2ZM9 3v15m6-12v15"/></svg><span class="board-label">미니맵</span></button>
                <button data-board-action="fullscreen" class="board-expand" title="스케치북을 화면 전체로 보기" aria-label="스케치북 전체 화면"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></svg></button>
              </div>
            </div>
          </details>
        </div>
        <div class="board-stage">
        <div class="board-status" hidden><div class="board-connection-banner" role="status">연결할 카드의 왼쪽 점을 누르세요 · Esc 취소</div></div>
          <div id="boardViewport" class="board-viewport" tabindex="0" role="region" aria-label="자유 배치 스케치북" aria-describedby="boardHelp">
            <div id="boardWorld" class="board-world"><div class="board-frames"></div><svg class="board-wires" aria-hidden="true"><defs><marker id="boardArrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1 L7 4 L1 7" fill="none" stroke="context-stroke" stroke-width="1.8"/></marker></defs><g class="wire-paths"></g><path class="wire-preview"/></svg><div class="board-insertions"></div><div class="board-nodes"></div></div>`+
        '<div class="board-empty" hidden><span class="studio-sprite sprite-canvas" aria-hidden="true"></span><h3>아이디어를 펼칠 준비가 됐어요.</h3><p>카드를 원하는 곳에 놓고, 연결점을 이어<br>나만의 업무 흐름을 만들어 보세요.</p><button data-board-action="add-input">＋ 입력 카드로 시작</button></div>'+
        '<div class="board-marquee" hidden></div></div>'+
        '<button class="board-minimap" id="boardMinimap" hidden title="미니맵에서 이동할 위치를 누르세요" aria-label="미니맵 · 전체 흐름 중앙으로 이동"><span>미니맵</span><svg viewBox="0 0 172 96" aria-hidden="true"></svg></button></div>'+

        '<div class="board-navigation"><div class="board-frames-nav" aria-label="작업 영역 바로가기"></div><div class="board-tour"><button data-board-action="tour-prev" aria-label="이전 카드로 이동">‹</button><span id="boardTourLabel"></span><button data-board-action="tour-next" aria-label="다음 카드로 이동">›</button></div></div>'+
        '<div id="boardHelp" class="board-help">드래그로 배치 · 휠로 확대 · Space + 드래그로 이동 · 연결점 클릭으로 순서 변경</div><div class="sr-only board-announcement" aria-live="polite"></div></div>';
      this.viewport=this.el.querySelector('#boardViewport');this.world=this.el.querySelector('#boardWorld');
      const more=this.el.querySelector('.board-more'),compact=root.matchMedia('(width < 880px)');
      const syncTools=()=>{more.open=!compact.matches;};
      const dismissTools=restoreFocus=>{
        if(!compact.matches||!more.open)return;
        more.open=false;
        if(restoreFocus)more.querySelector('summary').focus();
      };
      syncTools();
      this.listen(compact,'change',syncTools);
      this.listen(root,'pointerdown',event=>{if(!more.contains(event.target))dismissTools(false);});
      this.listen(this.el,'focusout',event=>{if(event.relatedTarget&&!more.contains(event.relatedTarget))dismissTools(false);});
      this.listen(this.el,'click',event=>{
        const action=event.target.closest('.board-more button:not(:disabled)');
        if(action)dismissTools(true);
        this.click(event);
      });
      this.listen(more,'keydown',event=>{
        if(event.key==='Escape'&&compact.matches&&more.open){event.stopPropagation();dismissTools(true);}
      });
      // A fresh press may start on a toolbar, minimap or frame navigation button,
      // or outside the board. Observe it before viewport-specific early returns.
      this.listen(root,'pointerdown',e=>this.startPointer(e),true);
      this.listen(root,'pointerup',e=>this.trackPointerEnd(e),true);
      this.listen(root,'pointercancel',e=>this.trackPointerEnd(e),true);
      this.listen(this.viewport,'pointerdown',e=>this.pointerDown(e));
      this.listen(this.viewport,'pointermove',e=>this.pointerMove(e));
      this.listen(this.viewport,'pointerup',e=>this.pointerUp(e));
      this.listen(this.viewport,'pointercancel',e=>this.pointerUp(e,true));
      this.listen(this.viewport,'lostpointercapture',e=>{if(this.gesture?.pointer===e.pointerId||(this.gesture?.type==='pinch'&&this.touches.has(e.pointerId)))this.pointerUp(e,true);});
      this.listen(this.viewport,'wheel',e=>this.wheel(e),{passive:false});
      this.listen(this.world,'transitionend',e=>{if(e.propertyName==='transform')this.callbacks.onCameraChange?.();});
      this.listen(this.el,'keydown',e=>this.keyDown(e));
      this.listen(this.el,'keyup',e=>{if(e.code==='Space'){this.space=false;this.viewport.classList.remove('is-panning');}});
      this.listen(root,'blur',()=>{this.space=false;this.cancelGesture();});
      this.listen(this.el,'dragover',e=>{if(this.model?.running)return;const types=Array.from(e.dataTransfer?.types||[]);if(types.includes('text/plain')){e.preventDefault();e.dataTransfer.dropEffect='copy';}});
      this.listen(this.el,'drop',e=>this.drop(e));
      this.listen(this.viewport,'dblclick',e=>{if(Date.now()<(this.ignoreDoubleUntil||0)){e.preventDefault();return;}const node=e.target.closest('[data-step]');if(node&&!e.target.closest('.node-port,.lane-port,.sketch-node-actions')){e.preventDefault();this.select(node.dataset.step);this.callbacks.onOpen?.(node.dataset.step);return;}if(e.target.closest('.board-frame,button'))return;e.preventDefault();this.callbacks.onInsert?.(null,this.worldPoint(e));});
      this.listen(this.viewport,'contextmenu',e=>{
        const card=e.target.closest('[data-step]');
        if(!card||e.pointerType==='touch'||Date.now()<(this.ignoreDoubleUntil||0))return;
        e.preventDefault();this.callbacks.onMenu?.(card.dataset.step,e.target);
      });
      if(root.ResizeObserver){this.observer=new root.ResizeObserver(()=>{if(this.model)this.resizeCamera();});this.observer.observe(this.viewport);}
    }
    update(model) {
      const changed=this.model?.sketchbook!==model.sketchbook;
      if(changed&&this.model)this.cancelGesture(false);
      if(model.running&&!this.model?.running)this.cancelGesture(false);
      this.model=model;this.state=model.sketchbook;this.description=S.layout(model.steps);
      const structure=S.structureKey(this.description);
      if(this.structure!==undefined&&this.structure!==structure&&(this.pending||this.gesture)){
        const connecting=this.pending||this.gesture?.type==='connect';
        this.cancelGesture(false);
        if(connecting)this.callbacks.onToast?.('실행 구조가 변경되어 연결 준비를 취소했습니다. 출발점을 다시 선택하세요.');
      }
      this.structure=structure;
      const valid=new Set(this.description.nodes.map(n=>n.id));
      if(changed){this.selectedIds.clear();this.pending=null;this.tourIndex=-1;this.cameraTarget=null;this.resizePending=false;}
      for(const id of this.selectedIds)if(!valid.has(id))this.selectedIds.delete(id);
      if(!model.selected)this.selectedIds.clear();
      else if(!this.selectedIds.has(model.selected)){this.selectedIds.clear();this.selectedIds.add(model.selected);}
      if(this.pending?.id&&!valid.has(this.pending.id))this.pending=null;
      if(model.running)this.pending=null;
      this.render();
      if(model.autoFit){if(this.size().width<600&&model.selected)this.focus([model.selected],false);else this.fit(false);this.callbacks.onFitted?.();}
      else this.flushDeferredResize();
    }
    render() {
      const {nodes}=this.description,disabled=this.model.running?'disabled':'';
      this.el.querySelector('.board-empty').hidden=!!nodes.length;
      this.el.querySelector('.board-nodes').innerHTML=nodes.map(({node:n,lane,index},i)=>{
        const c=root.WC.byId[n.card],needsInput=this.model.needsInput?.has(n.id),invalid=this.model.bad?.has(n.id);
        const state=needsInput?'입력 필요':invalid?'확인 필요':statusNames[n.status||'idle'];
        const summary=esc(this.callbacks.summary(n));
        const primaryAction=this.callbacks.primaryAction?.(n);
        const openLabel=c.cat==='입력'?'자료 입력':c.cat==='출력'?'결과 보기':'카드 설정';
        const mode=esc(c.domain==='quality'?'심사품질 · '+c.processing:c.processing);
        const type=esc(root.WC.format[c.input])+' → '+esc(root.WC.format[c.output]);
        const ports=n.branches?n.branches.map((b,j)=>'<button class="lane-port" data-lane-connect="'+esc('branch:'+n.id+':'+b.id)+'" data-index="0" '+disabled+' title="'+esc(b.name)+' 첫 카드 연결"><span class="lane-port-label">'+esc(n.config.mode==='condition'?(j===0?'참':'거짓'):b.name)+'</span> <span class="lane-port-arrow" aria-hidden="true">↗</span></button>').join(''):n.children?'<button class="lane-port" data-lane-connect="'+esc('loop:'+n.id)+'" data-index="0" '+disabled+' title="반복 내부 첫 카드 연결"><span class="lane-port-label">반복 내부</span> <span class="lane-port-arrow" aria-hidden="true">↗</span></button>':'';
        return '<article class="sketch-node step '+esc(n.status||'idle')+(this.selectedIds.has(n.id)?' selected':'')+(needsInput?' needs-input':invalid?' invalid':'')+'" data-step="'+esc(n.id)+'" data-cat="'+esc(c.cat)+'" data-role="'+esc(c.role)+'" style="left:'+n.position.x+'px;top:'+n.position.y+'px" aria-label="'+esc(c.name)+' 카드">'+
          (c.cat!=='입력'?'<button class="node-port port-in" data-port-in="'+esc(n.id)+'" aria-label="'+esc(c.name)+' 입력 연결점" title="출력 연결점을 누른 뒤 여기를 눌러 연결" '+disabled+'></button>':'')+
          '<button class="node-select" data-select="'+esc(n.id)+'" aria-pressed="'+this.selectedIds.has(n.id)+'">'+
          '<span class="sketch-card-top"><span class="card-stage"><span class="wc-stage-number">'+String(i+1).padStart(2,'0')+'</span><span class="wc-role-label">'+esc(root.WC.roleLabels[c.role])+'</span></span><span class="state">'+esc(state)+'</span></span>'+
          '<span class="sketch-card-title" title="'+esc(c.name)+'">'+this.callbacks.art(c)+'<strong>'+esc(c.name)+'</strong></span>'+
          (primaryAction?'<span class="wc-primary-action">'+esc(primaryAction)+'</span>':'')+
          '<span class="node-description" title="'+summary+'">'+summary+'</span>'+
          '<span class="format"><span class="wc-mode">'+mode+'</span><span class="wc-type">'+type+'</span></span></button>'+
          '<div class="sketch-node-actions"><button data-card-open="'+esc(n.id)+'" aria-label="'+esc(c.name)+' '+openLabel+'" title="'+openLabel+'">'+(c.cat==='입력'?'▤':c.cat==='출력'?'↗':'⚙')+'</button>'+
          '<button data-card-menu="'+esc(n.id)+'" aria-controls="cardActionMenu" aria-expanded="false" title="카드 메뉴" aria-label="'+esc(c.name)+' 카드 조작 메뉴">⋯</button></div>'+
          (c.cat!=='출력'?'<button class="node-port port-out" data-port-out="'+esc(n.id)+'" data-lane="'+esc(lane)+'" data-index="'+(index+1)+'" aria-label="'+esc(c.name)+' 출력 연결점" title="다음 카드를 연결 · 클릭 또는 드래그" '+disabled+'></button>':'')+
          (ports?'<div class="sketch-lane-ports" style="--lane-port-top:'+S.LANE_PORT_TOP+'px;--lane-port-height:'+S.LANE_PORT_HEIGHT+'px;--lane-port-gap:'+S.LANE_PORT_GAP+'px;--lane-port-columns:'+S.LANE_PORT_COLUMNS+'">'+ports+'</div>':'')+'</article>';
      }).join('');
      this.renderInsertions();
      this.renderFrames();this.renderWires();this.applyCamera();this.renderPending();
      for(const action of ['arrange','add-frame','snap','add-input'])this.el.querySelector('[data-board-action="'+action+'"]').disabled=this.model.running;
      const snap=this.el.querySelector('[data-board-action="snap"]');snap.setAttribute('aria-pressed',String(this.state.snap));snap.classList.toggle('active',this.state.snap);
      this.viewport.classList.toggle('is-pan-mode',this.mode==='pan');this.viewport.classList.toggle('is-locked',this.model.running);
      this.callbacks.onRendered?.();
    }
    renderInsertions() {
      const {targets}=this.description,disabled=this.model.running?'disabled':'';
      this.el.querySelector('.board-insertions').innerHTML=targets.filter(t=>t.index===0&&!this.description.lanes.find(l=>l.key===t.key)?.steps.length).map(t=>'<button class="board-insert" data-board-insert="'+esc(t.key)+'" data-index="'+t.index+'" style="left:'+t.x+'px;top:'+t.y+'px" '+disabled+' title="'+esc(t.label)+'"><span>＋</span> '+esc(t.key==='root'?'카드 추가':this.description.lanes.find(l=>l.key===t.key)?.title||'경로')+'</button>').join('');
    }
    renderFrames() {
      const disabled=this.model.running?'disabled':'';
      this.el.querySelector('.board-frames').innerHTML=this.state.frames.map((f,i)=>'<section class="board-frame frame-'+f.color+'" data-frame-id="'+esc(f.id)+'" style="left:'+f.x+'px;top:'+f.y+'px;width:'+f.width+'px;height:'+f.height+'px"><div class="board-frame-header"><button data-frame-focus="'+esc(f.id)+'" title="이 영역으로 이동">'+String(i+1).padStart(2,'0')+' <b>'+esc(f.title)+'</b></button><button data-frame-edit="'+esc(f.id)+'" aria-label="'+esc(f.title)+' 영역 이름과 색상 편집" '+disabled+'>···</button></div><button class="frame-resize" data-frame-resize="'+esc(f.id)+'" aria-label="'+esc(f.title)+' 영역 크기 조절" '+disabled+'></button></section>').join('');
      this.el.querySelector('.board-frames-nav').hidden=!this.state.frames.length;
      this.el.querySelector('.board-navigation').hidden=!this.description.nodes.length&&!this.state.frames.length;
      this.el.querySelector('.board-frames-nav').innerHTML='<span class="frame-nav-label">작업 영역</span>'+this.state.frames.map((f,i)=>'<button data-frame-focus="'+esc(f.id)+'" title="'+esc(f.title)+'">'+(i+1)+' '+esc(f.title)+'</button>').join('');
    }
    wirePath(from,to) {
      const dx=to.x-from.x,curve=Math.max(55,Math.abs(dx)*.45);
      return 'M '+from.x+' '+from.y+' C '+(from.x+curve)+' '+from.y+', '+(to.x-curve)+' '+to.y+', '+to.x+' '+to.y;
    }
    renderWires() {
      const nodes=this.description.nodeMap;
      this.el.querySelector('.wire-paths').innerHTML=this.description.edges.map(edge=>{
        const a=nodes.get(edge.from),b=nodes.get(edge.to);if(!a||!b)return '';
        const from={x:a.position.x+S.NODE_WIDTH,y:a.position.y+S.NODE_HEIGHT/2},to={x:b.position.x,y:b.position.y+S.NODE_HEIGHT/2};
        const mid={x:(from.x+to.x)/2,y:(from.y+to.y)/2-10},color=edge.kind==='branch'?'branch':edge.kind==='loop'?'loop':edge.kind==='join'?'join':'';
        return '<g class="wire '+color+(b.status==='skipped'?' skipped':b.status==='running'||b.status==='waiting'?' current':a.status==='done'?' done':'')+'"><path d="'+this.wirePath(from,to)+'" marker-end="url(#boardArrow)"/>'+(edge.label?'<text x="'+mid.x+'" y="'+mid.y+'" text-anchor="middle">'+esc(edge.label)+'</text>':'')+'</g>';
      }).join('');
    }
    // Fit and gesture math use the same viewport rectangle.
    size(){return {width:this.viewport.clientWidth||800,height:this.viewport.clientHeight||560};}
    syncMinimap(){
      const button=this.el.querySelector('[data-board-action="toggle-minimap"]'),map=this.el.querySelector('#boardMinimap');
      button.setAttribute('aria-expanded',String(!map.hidden));
    }
    resizeCamera(){
      const size=this.size(),last=this.lastSize;this.lastSize=size;
      const changed=!last||size.width!==last.width||size.height!==last.height;
      if(!changed&&!this.resizePending){this.renderMap();return;}
      // Remember the deferred work independently of the last measured size.
      // A click-armed connection alone is not a gesture: the ports must remain visible.
      const target=this.cameraTarget;
      this.callbacks.onCameraChange?.();
      if(this.gesture&&target){this.resizePending=true;this.renderMap();return;}
      this.resizePending=false;
      if(target){
        if(target.type==='all'){this.fit(false);return;}
        if(target.type==='nodes'&&this.description.nodes.some(n=>target.ids.includes(n.id))){this.focus(target.ids,false);return;}
        if(target.type==='frame'&&this.state.frames.some(f=>f.id===target.id)){this.focusFrame(target.id,false);return;}
        this.cameraTarget=null;
      }
      this.renderMap();
    }
    flushDeferredResize(){
      // Hit testing and model edits must finish in the old camera before we refit.
      if(this.resizePending&&!this.gesture&&this.model)this.resizeCamera();
    }
    point(e){const r=this.viewport.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
    worldPoint(e){return S.screenToWorld(this.point(e),this.state.camera);}
    applyCamera(animate=false) {
      this.callbacks.onCameraChange?.();
      const c=this.state.camera;c.zoom=clamp(c.zoom,S.MIN_ZOOM,S.MAX_ZOOM);c.x=clamp(c.x,-500000,500000);c.y=clamp(c.y,-500000,500000);
      this.world.classList.toggle('camera-animate',animate&&!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      this.world.style.transform='translate('+c.x+'px,'+c.y+'px) scale('+c.zoom+')';
      const grid=20*Math.pow(5,Math.max(0,Math.ceil(Math.log(12/(20*c.zoom))/Math.log(5))));
      this.viewport.style.setProperty('--port-hit',Math.max(9,Math.min(33,24/c.zoom-8))+'px');
      this.viewport.style.backgroundSize=(grid*c.zoom)+'px '+(grid*c.zoom)+'px';this.viewport.style.backgroundPosition=c.x+'px '+c.y+'px';
      this.viewport.classList.toggle('zoom-overview',c.zoom<.7);this.el.querySelector('#boardZoom').textContent=(c.zoom<.01?(c.zoom*100).toFixed(1):Math.round(c.zoom*100))+'%';this.renderMap();
    }
    queueCamera() {
      if(this.cameraFrame)return;
      this.cameraFrame=root.requestAnimationFrame(()=>{this.cameraFrame=0;this.applyCamera();});
    }
    setCamera(camera,animate=false,target=null){this.cameraTarget=target;this.resizePending=false;this.lastSize=this.size();this.state.camera=camera;this.applyCamera(animate);this.callbacks.onChange?.();}
    zoom(factor,point){const size=this.size();this.setCamera(S.zoomAt(this.state.camera,point||{x:size.width/2,y:size.height/2},this.state.camera.zoom*factor));}
    fitBox(box,padding,animate,target){
      const z=this.size(),margin=Math.min(padding,z.width*.13,z.height*.13);
      this.setCamera(S.fitCamera(box,z.width,z.height,margin),animate,target);
    }
    fit(animate=true){this.fitBox(S.bounds(this.description.nodes,this.state.frames,28),65,animate,{type:'all'});}
    focus(ids,animate=true){const nodes=this.description.nodes.filter(n=>ids.includes(n.id));if(!nodes.length)return;const z=this.size();this.fitBox(S.bounds(nodes,[],24),Math.min(65,Math.max(24,(z.width-S.NODE_WIDTH)/4)),animate,{type:'nodes',ids:nodes.map(n=>n.id)});}
    focusFrame(id,animate=true){const f=this.state.frames.find(f=>f.id===id);if(!f)return;this.fitBox({x:f.x-12,y:f.y-12,width:f.width+24,height:f.height+24},55,animate,{type:'frame',id});if(animate)this.announce(f.title+' 영역');}
    renderMap() {
      const minimap=this.el.querySelector('#boardMinimap');
      if(!this.model||minimap.hidden)return;
      const svg=minimap.querySelector('svg'),size=this.size(),cam=this.state.camera;
      const box=S.bounds(this.description.nodes,this.state.frames,80),v={x:-cam.x/cam.zoom,y:-cam.y/cam.zoom,width:size.width/cam.zoom,height:size.height/cam.zoom};
      const left=Math.min(box.x,v.x),top=Math.min(box.y,v.y),right=Math.max(box.x+box.width,v.x+v.width),bottom=Math.max(box.y+box.height,v.y+v.height),scale=Math.min(160/(right-left),84/(bottom-top));
      const ox=(172-(right-left)*scale)/2-left*scale,oy=(96-(bottom-top)*scale)/2-top*scale;this.map={scale,ox,oy};
      svg.innerHTML=this.state.frames.map(f=>'<rect x="'+(f.x*scale+ox)+'" y="'+(f.y*scale+oy)+'" width="'+(f.width*scale)+'" height="'+(f.height*scale)+'" class="map-frame"/>').join('')+this.description.nodes.map(({node:n})=>'<rect x="'+(n.position.x*scale+ox)+'" y="'+(n.position.y*scale+oy)+'" width="'+(S.NODE_WIDTH*scale)+'" height="'+(S.nodeHeight(n)*scale)+'" rx="2" class="map-node'+(this.selectedIds.has(n.id)?' selected':'')+'"/>').join('')+'<rect x="'+(v.x*scale+ox)+'" y="'+(v.y*scale+oy)+'" width="'+(v.width*scale)+'" height="'+(v.height*scale)+'" class="map-viewport"/>';
    }
    announce(text){this.el.querySelector('.board-announcement').textContent=text;}
    renderPending() {
      this.el.querySelector('.board-status').hidden=!this.pending;
      this.viewport.classList.toggle('is-connecting',!!this.pending);
      this.el.querySelectorAll('[data-port-out],[data-lane-connect]').forEach(el=>el.classList.toggle('connecting',!!this.pending&&(el.dataset.portOut===this.pending.id||el.dataset.laneConnect===this.pending.key)));
      if(!this.pending)this.el.querySelector('.wire-preview').setAttribute('d','');
    }
    beginConnection(el,force=false) {
      if(this.model.running)return;
      const key=el.dataset.laneConnect||el.dataset.lane,id=el.dataset.portOut||null;
      const source={key,id};
      if(!S.resolveConnectionSource(this.description,source))this.pending=null;
      else if(!force&&this.pending?.id===id&&this.pending?.key===key)this.pending=null;
      else this.pending=source;
      this.renderPending();
      if(this.pending)this.announce(this.el.querySelector('.board-connection-banner').textContent);
    }
    completeConnection(id) {
      if(!this.pending||this.model.running)return;
      // Resolve the current tree, never the index from the original port DOM.
      const source=S.resolveConnectionSource(S.describe(this.model.steps),this.pending);
      this.pending=null;this.renderPending();
      if(!source){this.callbacks.onToast?.('연결 출발점이 변경되었습니다. 다시 선택하세요.');return;}
      this.callbacks.onConnect?.({key:source.key,index:source.index},id,source.id);
    }
    startPointer(e) {
      // Pointer IDs (especially the mouse ID) are reused. Only held pointers
      // from other canceled gestures still need protection against a late click.
      for(const [id,guard] of this.cancelledClicks||[])if(id===e.pointerId||guard.ended)this.cancelledClicks.delete(id);
      this.lastPointerUp=null;this.suppressClick=false;
      if(e.pointerType==='touch'&&this.gesture?.pointerType==='pen'&&this.viewport.contains(e.target))
        this.cancelledClicks.set(e.pointerId,{ended:false});
    }
    trackPointerEnd(e) {
      const guard=this.cancelledClicks?.get(e.pointerId);
      if(guard)guard.ended=true;
      // Older browsers expose click as MouseEvent. Associate that click with a
      // real pointerup, never with an arbitrary canceled pointer on the board.
      this.lastPointerUp=e.type==='pointerup'?e.pointerId:null;
    }
    consumeCancelledClick(e) {
      // Keyboard and assistive-technology activation is independent of pointers.
      if(e.detail===0)return false;
      const id=e.pointerId==null?this.lastPointerUp:e.pointerId;
      this.lastPointerUp=null;
      if(!this.cancelledClicks?.has(id))return false;
      this.cancelledClicks.delete(id);e.preventDefault();return true;
    }
    click(e) {
      // A residual click on blank canvas also consumes its own guard.
      if(this.consumeCancelledClick(e))return;
      const b=e.target.closest('button');if(!b||b.disabled)return;
      if(this.suppressClick&&e.detail!==0){this.suppressClick=false;e.preventDefault();return;}
      if(b.dataset.boardAction){this.action(b.dataset.boardAction);return;}
      if(b.dataset.portOut||b.dataset.laneConnect){this.beginConnection(b);return;}
      if(b.dataset.portIn){if(this.pending)this.completeConnection(b.dataset.portIn);else this.callbacks.onToast?.('먼저 출발 카드의 오른쪽 연결점을 선택하세요.');return;}
      if(b.dataset.boardInsert){this.callbacks.onInsert?.({key:b.dataset.boardInsert,index:Number(b.dataset.index)});return;}
      if(b.dataset.frameFocus){this.focusFrame(b.dataset.frameFocus);return;}
      if(b.dataset.frameEdit){if(!this.model.running)this.callbacks.onFrameEdit?.(b.dataset.frameEdit);return;}
      if(b.dataset.cardMenu){this.callbacks.onMenu?.(b.dataset.cardMenu,b);return;}
      if(b.dataset.cardOpen){
        const id=b.dataset.cardOpen;
        this.select(id);
        this.callbacks.onOpen?.(id);
        return;
      }
      if(b.dataset.remove){this.callbacks.onRemove?.(b.dataset.remove);return;}
      if(b.dataset.duplicate){this.callbacks.onDuplicate?.(b.dataset.duplicate);return;}
      if(b.dataset.select){if(this.pending){this.completeConnection(b.dataset.select);return;}this.select(b.dataset.select,{extend:e.shiftKey,openSettings:false});return;}
      if(b.classList.contains('board-minimap')){
        if(!e.detail){this.fit();return;}
        const r=b.querySelector('svg').getBoundingClientRect(),size=this.size(),p={x:((e.clientX-r.left)*172/(r.width||172)-this.map.ox)/this.map.scale,y:((e.clientY-r.top)*96/(r.height||96)-this.map.oy)/this.map.scale};
        this.setCamera({x:size.width/2-p.x*this.state.camera.zoom,y:size.height/2-p.y*this.state.camera.zoom,zoom:this.state.camera.zoom},true);
      }
    }
    select(id,{extend=false,openSettings=false}={}) {
      if(extend){
        if(this.selectedIds.has(id))this.selectedIds.delete(id);else this.selectedIds.add(id);
        this.callbacks.onSelect?.([...this.selectedIds].at(-1)||null,false);
        this.render();
        this.el.querySelector('[data-select="'+id+'"]')?.focus({preventScroll:true});
        return;
      }
      this.selectedIds.clear();this.selectedIds.add(id);this.callbacks.onSelect?.(id,openSettings);this.render();
    }
    action(action) {
      if(['select','pan'].includes(action)){this.mode=action;for(const a of ['select','pan']){const el=this.el.querySelector('[data-board-action="'+a+'"]');el.classList.toggle('active',a===action);el.setAttribute('aria-pressed',String(a===action));}this.viewport.classList.toggle('is-pan-mode',action==='pan');return;}
      if(action==='undo'||action==='redo')return (action==='undo'?this.callbacks.onUndo:this.callbacks.onRedo)?.();
      if(action==='toggle-minimap'){
        const map=this.el.querySelector('#boardMinimap');
        map.hidden=!map.hidden;
        this.syncMinimap();
        if(!map.hidden)this.renderMap();
        return;
      }
      if(action==='fit'){
        this.fit();
        this.viewport.scrollIntoView({block:'nearest',inline:'nearest'});
        return;
      }
      if(action==='zoom-in')return this.zoom(1.2);
      if(action==='zoom-out')return this.zoom(1/1.2);
      if(action==='reset-zoom')return this.zoom(1/this.state.camera.zoom);
      if(action==='focus')return this.focus([...this.selectedIds]);
      if(action==='fullscreen')return this.callbacks.onFullscreen?.();
      if(action==='tour-next'||action==='tour-prev'){
        const nodes=this.description.nodes;if(!nodes.length)return;
        this.tourIndex=(this.tourIndex+(action==='tour-next'?1:-1)+nodes.length)%nodes.length;const n=nodes[this.tourIndex];
        this.select(n.id);this.focus([n.id]);this.el.querySelector('#boardTourLabel').textContent=(this.tourIndex+1)+' / '+nodes.length+' · '+root.WC.byId[n.node.card].name;return;
      }
      if(this.model.running)return;
      if(action==='snap'){this.callbacks.onEditStart?.();this.state.snap=!this.state.snap;this.render();this.callbacks.onChange?.();}
      if(action==='arrange'){this.callbacks.onEditStart?.();S.layout(this.model.steps,{force:true});this.description=S.describe(this.model.steps);this.render();this.fit();this.callbacks.onToast?.('실행 순서에 맞춰 배치했습니다. 되돌리기로 복구할 수 있습니다.');}
      if(action==='add-input'){const z=this.size();this.callbacks.onAdd?.('in_keyboard',null,S.screenToWorld({x:z.width/2-S.NODE_WIDTH/2,y:z.height/2-S.NODE_HEIGHT/2},this.state.camera));}
      if(action==='add-frame'){
        if(this.state.frames.length>=12)return this.callbacks.onToast?.('작업 영역은 최대 12개까지 만들 수 있습니다.');
        const nodes=this.description.nodes.filter(n=>this.selectedIds.has(n.id)),size=this.size();let box;
        if(nodes.length)box=S.bounds(nodes,[],60);else {const p=S.screenToWorld({x:size.width/2,y:size.height/2},this.state.camera);box={x:p.x-250,y:p.y-175,width:500,height:350};}
        const frame={id:'frame_'+Date.now().toString(36)+'_'+this.state.frames.length,title:'작업 영역 '+(this.state.frames.length+1),x:clamp(box.x,-50000,50000),y:clamp(box.y-24,-50000,50000),width:clamp(box.width,300,12000),height:clamp(box.height+24,240,12000),color:['teal','violet','blue','amber'][this.state.frames.length%4]};
        this.callbacks.onEditStart?.();this.state.frames.push(frame);this.renderFrames();this.renderMap();this.callbacks.onChange?.();this.callbacks.onFrameEdit?.(frame.id,true);
      }
    }
    pointerDown(e) {
      if(e.button!==0&&e.button!==1)return;
      if(e.pointerType==='touch'&&this.gesture?.pointerType==='pen')return;
      if(e.pointerType==='pen'&&this.gesture?.pointerType==='touch')this.cancelGesture();
      // Only a second touch may replace an active gesture with a pinch.
      if(this.gesture&&(e.pointerType!=='touch'||this.touches.size!==1))return;
      if(e.pointerType==='touch'&&this.touches.size>=2)return;
      this.suppressClick=false;
      if(e.pointerType==='touch'){
        this.touches.set(e.pointerId,this.point(e));
        if(this.touches.size===2){
          this.finishGesture({cancel:true,refit:false,keepTouches:true});
          const pts=[...this.touches.values()],center={x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2};
          this.gesture={type:'pinch',pointerType:'touch',distance:Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y),world:S.screenToWorld(center,this.state.camera),zoom:this.state.camera.zoom};for(const id of this.touches.keys()){try{this.viewport.setPointerCapture?.(id);}catch{}}e.preventDefault();return;
        }
      }
      const button=e.target.closest('button'),node=e.target.closest('[data-step]'),frame=e.target.closest('[data-frame-id]'),point=this.point(e);
      const pan=e.button===1||this.space||this.mode==='pan';
      if(button&&!button.dataset.select&&!button.dataset.portOut&&!button.dataset.laneConnect&&!button.dataset.frameResize&&!button.dataset.frameFocus&&!pan)return;
      this.viewport.focus({preventScroll:true});this.world.classList.remove('camera-animate');
      if(button?.dataset.portOut||button?.dataset.laneConnect){if(this.model.running)return;this.gesture={type:'connect',pointer:e.pointerId,start:point,button,changed:false};}
      else if(pan||(!node&&!frame&&!e.shiftKey)){this.gesture={type:'pan',pointer:e.pointerId,start:point,camera:{...this.state.camera},changed:false};this.viewport.classList.add('is-panning');}
      else if(node&&!this.model.running){
        if(this.pending)return;
        const id=node.dataset.step,beforeSelection=new Set(this.selectedIds);
        if(!this.selectedIds.has(id)){if(!e.shiftKey)this.selectedIds.clear();this.selectedIds.add(id);}
        this.gesture={type:'nodes',pointer:e.pointerId,start:point,origins:this.description.nodes.filter(n=>this.selectedIds.has(n.id)).map(({node:n})=>({node:n,x:n.position.x,y:n.position.y})),id,changed:false,extend:e.shiftKey,beforeSelection};
      }else if(frame&&!this.model.running){
        const f=this.state.frames.find(x=>x.id===frame.dataset.frameId);
        if(button?.dataset.frameFocus){this.gesture={type:'frame',pointer:e.pointerId,start:point,frame:f,original:{...f},origins:this.description.nodes.filter(({node:n})=>n.position.x>=f.x&&n.position.x+S.NODE_WIDTH<=f.x+f.width&&n.position.y>=f.y&&n.position.y+S.NODE_HEIGHT<=f.y+f.height).map(({node:n})=>({node:n,x:n.position.x,y:n.position.y})),changed:false};}
        else if(button?.dataset.frameResize){this.gesture={type:'resize',pointer:e.pointerId,start:point,frame:f,original:{...f},changed:false};}
        else return;
      }else if(e.shiftKey&&!this.model.running){this.gesture={type:'marquee',pointer:e.pointerId,start:point,changed:false};}
      else return;
      this.gesture.pointerType=e.pointerType;
      if(this.gesture.type==='nodes'&&e.pointerType!=='mouse'){
        const gesture=this.gesture;
        gesture.hold=setTimeout(()=>{
          if(this.gesture!==gesture||gesture.changed)return;
          this.finishGesture({cancel:true});
          this.ignoreDoubleUntil=Date.now()+350;
          this.lastTap=null;
          this.callbacks.onMenu?.(gesture.id);
        },500);
      }
      this.viewport.setPointerCapture?.(e.pointerId);if(this.gesture.type!=='connect')e.preventDefault();
    }
    pointerMove(e) {
      const point=this.point(e);if(this.touches.has(e.pointerId))this.touches.set(e.pointerId,point);
      const g=this.gesture;
      if(g?.type==='pinch'){
        const pts=[...this.touches.values()];if(pts.length<2)return;
        const center={x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2},zoom=clamp(g.zoom*Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y)/Math.max(1,g.distance),S.MIN_ZOOM,S.MAX_ZOOM);
        this.cameraTarget=null;this.resizePending=false;this.state.camera={x:center.x-g.world.x*zoom,y:center.y-g.world.y*zoom,zoom};this.queueCamera();g.changed=true;e.preventDefault();return;
      }
      if(!g){if(this.pending)this.previewWire(point);return;}
      if(g.pointer!==e.pointerId)return;
      const dx=point.x-g.start.x,dy=point.y-g.start.y;
      if(!g.changed&&Math.hypot(dx,dy)<(g.pointerType==='touch'?8:4))return;
      if(!g.changed){clearTimeout(g.hold);if(['nodes','frame','resize'].includes(g.type))this.callbacks.onGeometryStart?.();g.changed=true;}
      if(g.type==='pan'){this.cameraTarget=null;this.resizePending=false;this.state.camera={...g.camera,x:g.camera.x+dx,y:g.camera.y+dy};this.queueCamera();}
      if(g.type==='connect'){if(!g.connectionStarted){this.beginConnection(g.button,true);g.connectionStarted=true;}this.previewWire(point);}
      if(['nodes','frame','resize'].includes(g.type)){
        const snap=v=>this.state.snap?Math.round(v/20)*20:v,wx=dx/this.state.camera.zoom,wy=dy/this.state.camera.zoom;
        if(g.type==='resize'){g.frame.width=clamp(snap(g.original.width+wx),240,12000);g.frame.height=clamp(snap(g.original.height+wy),180,12000);}
        else {
          const anchor=g.type==='frame'?g.original:g.origins[0],mx=snap(anchor.x+wx)-anchor.x,my=snap(anchor.y+wy)-anchor.y;
          // Clamp the shared delta, so dragging a group preserves its shape at the canvas bounds.
          const positions=g.type==='frame'?[g.original,...g.origins]:g.origins;
          const moveX=clamp(mx,Math.max(...positions.map(o=>-50000-o.x)),Math.min(...positions.map(o=>50000-o.x))),moveY=clamp(my,Math.max(...positions.map(o=>-50000-o.y)),Math.min(...positions.map(o=>50000-o.y)));
          if(g.type==='frame'){g.frame.x=g.original.x+moveX;g.frame.y=g.original.y+moveY;}
          for(const o of g.origins){o.node.position={x:o.x+moveX,y:o.y+moveY};const el=this.el.querySelector('[data-step="'+o.node.id+'"]');if(el){el.style.left=o.node.position.x+'px';el.style.top=o.node.position.y+'px';el.classList.add('selected');}}
        }
        if(g.frame){const el=this.el.querySelector('[data-frame-id="'+g.frame.id+'"]');el.style.left=g.frame.x+'px';el.style.top=g.frame.y+'px';el.style.width=g.frame.width+'px';el.style.height=g.frame.height+'px';}
        // Targets are coordinate snapshots, unlike the live node references.
        this.description=S.describe(this.model.steps);this.renderInsertions();this.renderWires();this.renderMap();
      }
      if(g.type==='marquee'){const el=this.el.querySelector('.board-marquee');el.hidden=false;el.style.left=Math.min(g.start.x,point.x)+'px';el.style.top=Math.min(g.start.y,point.y)+'px';el.style.width=Math.abs(dx)+'px';el.style.height=Math.abs(dy)+'px';g.end=point;}
      e.preventDefault();
    }
    previewWire(point){
      if(!this.pending)return;const p=this.pending,n=this.description.nodeMap.get(p.id||this.description.lanes.find(l=>l.key===p.key)?.parentId);
      if(!n)return;this.el.querySelector('.wire-preview').setAttribute('d',this.wirePath({x:n.position.x+S.NODE_WIDTH,y:n.position.y+S.NODE_HEIGHT/2},S.screenToWorld(point,this.state.camera)));
    }
    pointerUp(e,cancel=false) {
      const g=this.gesture;
      if(!g){this.touches.delete(e.pointerId);return;}
      if(g.type==='pinch'?!this.touches.has(e.pointerId):g.pointer!==e.pointerId){this.touches.delete(e.pointerId);return;}
      this.finishGesture({event:e,cancel});
    }
    // Detach first, resolve model/selection, refresh geometry, persist, then refit.
    // Cancel restores the geometry before the gesture. Model replacement renders in
    // update(), never against a superseded model here.
    finishGesture({event=null,cancel=false,refit=true,replacingModel=false,keepTouches=false}={}){
      const g=this.gesture,ids=new Set(this.touches.keys());
      if(g?.pointer!=null)ids.add(g.pointer);
      if(event?.pointerId!=null)ids.add(event.pointerId);
      this.gesture=null;
      clearTimeout(g?.hold);
      if(!keepTouches)this.touches.clear();
      this.viewport.classList.remove('is-panning');this.el.querySelector('.board-marquee').hidden=true;
      if(cancel){
        this.pending=null;this.renderPending();
        if(g){
          this.lastTap=null;
          // Pinch promotion continues the same held touches. For an actual
          // cancellation, keep one guard per pointer and originating gesture.
          if(!keepTouches){
            this.cancelledClicks??=new Map();
            for(const id of ids)this.cancelledClicks.set(id,{gesture:g,ended:event?.pointerId===id&&['pointerup','pointercancel'].includes(event.type)});
          }
        }
      }
      if(!keepTouches)for(const id of ids){try{if(this.viewport.hasPointerCapture?.(id))this.viewport.releasePointerCapture(id);}catch{}}
      const geometry=g&&['nodes','frame','resize'].includes(g.type);
      if(geometry&&g.changed){
        const changed=g.origins?.some(o=>o.node.position.x!==o.x||o.node.position.y!==o.y)||
          (g.frame&&['x','y','width','height'].some(key=>g.frame[key]!==g.original[key]));
        if(cancel){
          for(const origin of g.origins||[])origin.node.position={x:origin.x,y:origin.y};
          if(g.frame)Object.assign(g.frame,g.original);
        }
        this.callbacks.onGeometryEnd?.(!cancel&&!!changed);
      }
      if(g?.type==='pinch'){
        this.lastTap=null;
        this.ignoreDoubleUntil=Date.now()+350;
        for(const id of ids)this.cancelledClicks.set(id,{ended:event?.pointerId===id});
      }
      try{
        if(!g)return;
        if(cancel&&g.type==='nodes'&&g.beforeSelection)this.selectedIds=g.beforeSelection;
        if(g.changed){
          if(!cancel){this.suppressClick=true;setTimeout(()=>{this.suppressClick=false;},0);}
          if(g.type==='connect'){
            // Never hit-test a canceled pointer. Resolve under the old camera.
            if(!cancel&&event){
              const hit=root.document?.elementFromPoint?.(event.clientX,event.clientY);
              const target=hit?.closest?.('[data-port-in],[data-step]');
              if(target)this.completeConnection(target.dataset.portIn||target.dataset.step);
            }
          }else if(g.type==='marquee'){
            if(!cancel){
              const a=S.screenToWorld(g.start,this.state.camera),b=S.screenToWorld(g.end||g.start,this.state.camera);this.selectedIds.clear();
              this.description.nodes.forEach(({node:n})=>{if(n.position.x+S.NODE_WIDTH>=Math.min(a.x,b.x)&&n.position.x<=Math.max(a.x,b.x)&&n.position.y+S.NODE_HEIGHT>=Math.min(a.y,b.y)&&n.position.y<=Math.max(a.y,b.y))this.selectedIds.add(n.id);});
              this.callbacks.onSelect?.([...this.selectedIds].at(-1)||null,false);
              this.render();this.announce(this.selectedIds.size+'개 카드 선택');
            }
          }else{
            if(geometry&&!replacingModel){this.description=S.describe(this.model.steps);this.render();}
            this.callbacks.onChange?.();
            if(!cancel&&g.type==='nodes')this.callbacks.onSelect?.(g.id,false);
          }
        }else if(!cancel){
          if(g.type==='nodes'){
            const now=Date.now(),double=!g.extend&&this.lastTap?.id===g.id&&now-this.lastTap.time<500;
            this.selectedIds=g.beforeSelection;this.suppressClick=true;this.select(g.id,{extend:g.extend});
            this.lastTap={id:g.id,time:now};
            if(double){this.ignoreDoubleUntil=now+350;this.lastTap=null;this.callbacks.onOpen?.(g.id);}
          }
          if(g.type==='pan'&&this.mode==='select'){
            this.selectedIds.clear();this.pending=null;this.lastTap=null;this.callbacks.onSelect?.(null,false);
          }
          if(g.type==='connect'){this.suppressClick=true;this.beginConnection(g.button);}
          if(g.type==='frame'){this.suppressClick=true;this.focusFrame(g.frame.id);}
          setTimeout(()=>{this.suppressClick=false;},0);
        }else if(g.type==='nodes'&&!replacingModel&&g.beforeSelection){this.render();}
      }finally{
        if(refit)this.flushDeferredResize();
      }
    }
    cancelGesture(refit=true){this.finishGesture({cancel:true,refit,replacingModel:!refit});}
    wheel(e){
      e.preventDefault();
      if(e.shiftKey&&!e.ctrlKey&&!e.metaKey){this.setCamera({...this.state.camera,x:this.state.camera.x-(e.deltaX||e.deltaY),y:this.state.camera.y-(e.deltaX?e.deltaY:0)});return;}
      const delta=e.deltaMode===1?e.deltaY*16:e.deltaMode===2?e.deltaY*this.size().height:e.deltaY;
      this.zoom(Math.exp(-clamp(delta,-200,200)*.0025),this.point(e));
    }
    keyDown(e){
      if(e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
      if(e.key==='Escape'){if(this.pending||this.gesture)e.preventDefault();this.cancelGesture();return;}
      if(e.code==='Space'&&e.target===this.viewport){this.space=true;this.viewport.classList.add('is-panning');e.preventDefault();return;}
      if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){
        e.preventDefault();
        (e.shiftKey||e.key.toLowerCase()==='y'?this.callbacks.onRedo:this.callbacks.onUndo)?.();
        return;
      }
      if(e.shiftKey&&e.key==='F10'||e.key==='ContextMenu'){
        const id=e.target.closest('[data-step]')?.dataset.step||
          (this.selectedIds.size===1?[...this.selectedIds][0]:null);
        if(id){e.preventDefault();this.callbacks.onMenu?.(id,e.target);}
        return;
      }
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      if(e.target.closest('button')&&[' ','Enter'].includes(e.key))return;
      const key=e.key.toLowerCase();
      if(['+','=','-','0','f','h','v'].includes(key)){
        e.preventDefault();if(key==='+'||key==='=')this.zoom(1.2);if(key==='-')this.zoom(1/1.2);if(key==='0')this.fit();if(key==='f')this.focus([...this.selectedIds]);if(key==='h')this.action('pan');if(key==='v')this.action('select');return;
      }
      if(this.model.running)return;
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)&&this.selectedIds.size){
        e.preventDefault();this.callbacks.onEditStart?.();const delta=e.shiftKey?50:10;
        for(const {node:n} of this.description.nodes.filter(n=>this.selectedIds.has(n.id))){n.position.x=clamp(n.position.x+(e.key==='ArrowLeft'?-delta:e.key==='ArrowRight'?delta:0),-50000,50000);n.position.y=clamp(n.position.y+(e.key==='ArrowUp'?-delta:e.key==='ArrowDown'?delta:0),-50000,50000);}this.description=S.describe(this.model.steps);this.render();this.callbacks.onChange?.();
      }
      if((e.key==='Delete'||e.key==='Backspace')&&this.selectedIds.size===1){e.preventDefault();this.callbacks.onRemove?.([...this.selectedIds][0]);}
    }
    drop(e){
      if(this.model.running||!e.target.closest('#boardViewport'))return;
      let data;try{data=JSON.parse(e.dataTransfer.getData('text/plain'));}catch{return;}
      if(!data.card||!Object.hasOwn(root.WC.byId,data.card))return;
      e.preventDefault();e.stopPropagation();const target=e.target.closest('[data-board-insert]'),p=this.worldPoint(e);
      this.callbacks.onAdd?.(data.card,target?{key:target.dataset.boardInsert,index:Number(target.dataset.index)}:null,{x:p.x-S.NODE_WIDTH/2,y:p.y-S.NODE_HEIGHT/2});
    }
    destroy(){root.cancelAnimationFrame(this.cameraFrame);this.cancelGesture(false);this.cancelledClicks.clear();this.lastPointerUp=null;this.resizePending=false;this.listeners.forEach(fn=>fn());this.observer?.disconnect();this.el.innerHTML='';}
  }
  root.WCSketchbook={Board};
})(typeof window!=='undefined'?window:globalThis);
