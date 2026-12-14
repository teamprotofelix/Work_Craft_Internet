/* Optional local verification. Requires Playwright and Chromium. The app itself has no build dependencies. */
const assert = require('node:assert/strict');
const {readFile, mkdtemp, writeFile, rm} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join,resolve,extname,sep} = require('node:path');
const {chromium} = require('playwright');
const LLM = require('../llm.js');
const root = resolve(__dirname,'..');
const mime = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json',
  '.webmanifest':'application/manifest+json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png',
  '.webp':'image/webp','.ico':'image/x-icon'};

async function serve(handler) {
  const server=createServer((request,response)=>{void handler(request,response);});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const origin='http://127.0.0.1:'+server.address().port;
  return {server,origin};
}

function llmContract() {
  const settings=LLM.normalizeSettings();
  assert.equal(settings.model,'gpt-6-luna');
  assert.equal(settings.apiKey,'');
  assert.equal(settings.rememberKey,false);
  assert.equal(LLM.needsDirectConsent(settings),true);
  const {url,body}=LLM.buildRequest(settings,{system:'System',user:'Mock content'});
  assert.equal(url,'https://api.openai.com/v1/responses');
  assert.equal(body.instructions,'System');
  assert.equal(body.store,false);
  assert.equal(body.max_output_tokens,30000);
  for(const key of ['messages','max_tokens','max_completion_tokens','reasoning','temperature'])assert(!Object.hasOwn(body,key));
  assert.equal(LLM.buildRequest(LLM.INSTITUTION,{user:'Mock'}).body.max_tokens,30000);
  assert.equal(LLM.parseResponse({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'OK'}]}]},settings).text,'OK');
  const partial=LLM.parseResponse({status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output_text:'draft'},settings);
  assert.equal(partial.complete,false);
  assert.throws(()=>LLM.parseResponse({status:'completed',output:[{type:'message',content:[{type:'refusal'}]}]},settings),{code:'REFUSAL'});
}

async function touch(page) {
  const client=await page.context().newCDPSession(page);
  const send=(type,touchPoints=[])=>client.send('Input.dispatchTouchEvent',{type,touchPoints});
  const viewport=page.locator('#boardViewport');
  const first=page.locator('.sketch-node').first();
  const box=await first.boundingBox(),bounds=await viewport.boundingBox();
  const state=()=>page.locator('#boardWorld').evaluate(el=>{
    const {a,e,f}=new DOMMatrix(getComputedStyle(el).transform);return {zoom:a,x:e,y:f};
  });
  const before=await state(),initialCSS=await first.getAttribute('style');
  const a={x:box.x+box.width*.42,y:box.y+box.height*.45,id:1};
  const b={x:a.x+92,y:a.y,id:2};
  await send('touchStart',[a]);
  await send('touchMove',[{...a,x:a.x+10}]);
  await send('touchStart',[{...a,x:a.x+10},b]);
  const midpoint=(a.x+10+b.x)/2-bounds.x;
  await send('touchMove',[{...a,x:a.x-20},{...b,x:b.x+30}]);
  await page.waitForFunction(zoom=>new DOMMatrix(getComputedStyle(document.querySelector('#boardWorld')).transform).a>zoom, before.zoom);
  await send('touchEnd');
  const after=await state();
  assert(after.zoom>before.zoom);
  assert(Math.abs((midpoint-before.x)/before.zoom-(midpoint-after.x)/after.zoom)<3,'pinch anchor drift');
  assert.equal(await first.getAttribute('style'),initialCSS,'pinch promotion should roll back card drag');
  assert.equal(await page.locator('#undoBtn').isEnabled(),false);
  await page.locator('[data-board-action="fit"]').click();
  const hold=await first.boundingBox();
  const point={x:hold.x+hold.width*.45,y:hold.y+hold.height*.4,id:3};
  await send('touchStart',[point]);
  await page.locator('#cardActionMenu [data-card-action="input"]').waitFor();
  await send('touchEnd');
  await page.locator('#cardActionMenu [data-card-action="close"]').click();
  assert.equal(await page.locator('#inputStudio').isVisible(),false);
  const current=await first.boundingBox();
  const from={x:current.x+current.width*.45,y:current.y+current.height*.4,id:4};
  await send('touchStart',[from]);
  await send('touchMove',[{...from,x:from.x+50,y:from.y+24}]);
  await send('touchEnd');
  const moved=await first.getAttribute('style');
  assert.notEqual(moved,initialCSS);
  await page.locator('#undoBtn').click();
  assert.equal(await first.getAttribute('style'),initialCSS);
  await page.locator('#redoBtn').click();
  assert.equal(await first.getAttribute('style'),moved);
  await page.locator('[data-board-action="fit"]').click();
}

async function recipeRuns(page) {
  const tested=await page.evaluate(async()=>{
    window.WCLLM.request=async()=>({text:'합성 검토 응답',engine:'Mock API',complete:true,usage:{output_tokens:5},warnings:[]});
    const results=[];
    for(const recipe of WC.recipes){
      const nodes=WC.cloneNodes(recipe.steps);
      const execution=await WCEngine.execute(nodes,{
        confirm:async()=>true,
        getInput:async(type,node)=>{
          const text=node.config.text||WC.samples[recipe.sample]?.text;
          const blob=type==='pdf'?await WCPDF.create(text):undefined;
          return {type,text,blob,engine:'테스트 입력',sourceKind:node.config.demoRecipe?'demo':'user-text'};
        }
      });
      results.push([recipe.id,execution.status,execution.outputs.length]);
    }
    return results;
  });
  assert.equal(tested.length,15);
  assert(tested.every(([,status,count])=>status==='completed'&&count>0),JSON.stringify(tested));
  return tested.length;
}

async function boardLoad(page) {
  return page.evaluate(async()=>{
    const report=[];
    for (const count of [20,50,100]) {
      const element=document.createElement('div');
      element.style.cssText='position:fixed;left:-110vw;top:0;width:1000px;height:600px';
      document.body.append(element);
      const board=new WCSketchbook.Board({container:element,summary:()=>'',art:()=>''});
      const steps=Array.from({length:count},(_,index)=>({
        id:'perf_'+index,card:'txt_clean',config:{},position:{x:index%10*350,y:Math.floor(index/10)*180}
      }));
      const start=performance.now();
      board.update({steps,selected:null,bad:new Set(),running:false,sketchbook:{camera:{x:0,y:0,zoom:1},frames:[],snap:true},autoFit:true});
      const mount=Math.round(performance.now()-start);
      if(element.querySelectorAll('.sketch-node').length!==count)throw Error('Renderer lost cards');
      const paint=[];
      for(let index=0;index<12;index++){
        const frame=await new Promise(requestAnimationFrame);
        board.setCamera({x:index*10,y:index*4,zoom:.4+index*.02});
        paint.push(frame);
      }
      const maxFrame=Math.round(Math.max(...paint.slice(1).map((time,index)=>time-paint[index])));
      report.push({count,mount,maxFrame});
      board.destroy();element.remove();
    }
    return report;
  });
}

async function presentationControls(browser,origin) {
  const context=await browser.newContext({
    viewport:{width:360,height:800},hasTouch:true,colorScheme:'dark',reducedMotion:'reduce',serviceWorkers:'block'
  });
  try{
    const page=await context.newPage();
    const theme=()=>page.locator('html').getAttribute('data-studio-theme');
    const viewport=page.locator('#boardViewport');
    const overflow=page.locator('.board-more summary');
    const map=page.locator('#boardMinimap');
    const minimap=page.locator('[data-board-action="toggle-minimap"]');
    await page.goto(origin+'/workcraft/');
    assert.equal(await theme(),'light');
    assert.equal(await map.isVisible(),false);
    const bounds=await viewport.boundingBox();
    const primary=await page.locator('.board-toolbar').evaluate(toolbar=>{
      const visible=[...toolbar.querySelectorAll('button,summary')].filter(button=>button.offsetWidth);
      return {rows:new Set(visible.map(button=>button.offsetTop)).size,right:Math.max(...visible.map(button=>button.getBoundingClientRect().right))};
    });
    assert.equal(primary.rows,1);
    assert(primary.right<=360,'primary tools must fit without wrapping');
    await overflow.press('Enter');
    await minimap.click();
    assert.equal(await map.isVisible(),true);
    assert(await map.locator('.map-viewport').count());
    assert.deepEqual(await viewport.boundingBox(),bounds,'minimap must not resize camera');
    await overflow.press('Enter');
    assert.equal(await minimap.getAttribute('aria-expanded'),'true');
    await minimap.press('Escape');
    assert.equal(await minimap.isVisible(),false);
    assert.equal(await overflow.evaluate(el=>el===document.activeElement),true);

    await page.locator('#menuBtn').click();
    await page.locator('#themeChoice').selectOption('system');
    assert.equal(await theme(),'dark');
    await page.emulateMedia({colorScheme:'light'});
    await page.waitForFunction(()=>document.documentElement.dataset.studioTheme==='light');
    await page.locator('#themeChoice').selectOption('dark');
    await page.reload();
    assert.equal(await theme(),'dark');
    await page.locator('#menuBtn').click();
    assert.equal(await page.locator('#themeChoice').inputValue(),'dark');
    await page.locator('#themeChoice').selectOption('light');
    await page.locator('[data-close-drawer="toolDrawer"]').click();

    await page.setViewportSize({width:1024,height:768});
    await minimap.waitFor();
    assert.equal(await overflow.isVisible(),false);
    await page.locator('#toolsBtn').click();
    const deck=page.locator('#cardList');
    assert.equal(await deck.locator('.tool').count(),57);
    assert.equal(await deck.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
    const drawer=page.locator('#toolDrawer');
    await drawer.evaluate(el=>el.scrollTop=el.scrollHeight);
    assert(await drawer.evaluate(el=>el.scrollTop>0));
    await page.locator('[data-filter="변환"]').click();
    assert(await deck.locator('.tool').count()<57);
    await page.locator('#cardSearch').fill('텍스트 정리');
    const card=deck.locator('[data-card="txt_clean"]');
    assert.equal(await deck.locator('.tool').count(),1);
    await card.locator('img').evaluate(img=>img.decode());
    const grip=await card.locator('.touch-card-grip').boundingBox();
    const client=await context.newCDPSession(page);
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:grip.x+22,y:grip.y+22}]});
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:710,y:270}]});
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.locator('.sketch-node.selected .sketch-card-title strong',{hasText:'텍스트 정리'}).waitFor();
    assert.equal(await drawer.isVisible(),false);

    await page.locator('#saveBtn').click();
    await page.locator('#designName').fill('프레젠테이션 검증');
    await page.locator('#confirmSave').click();
    assert.equal(await page.locator('#pipelineTitle').textContent(),'프레젠테이션 검증');
    await page.locator('#newBtn').click();
    await page.locator('#toolsBtn').click();
    await page.locator('[data-tool-tab="designs"]').click();
    await page.locator('#savedBtn').click();
    await page.locator('[data-load="0"]').click();
    assert.equal(await page.locator('#pipelineTitle').textContent(),'프레젠테이션 검증');
    assert.equal(await page.locator('.sketch-node strong',{hasText:'텍스트 정리'}).count(),1);
    console.log('Presentation controls: light first visit, dark/system restore, compact overflow, minimap, deck and touch placement passed.');
  }finally{
    await context.close();
  }
}

async function interactiveStudio(browser,origin) {
  const context=await browser.newContext({
    viewport:{width:1440,height:900},reducedMotion:'reduce',acceptDownloads:true,serviceWorkers:'block'
  });
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8000);
  const board=page.locator('#boardViewport');
  const menu=page.locator('#cardActionMenu');
  const action=name=>menu.locator('[data-card-action="'+name+'"]');
  const node=name=>page.locator('.sketch-node').filter({has:page.getByText(name,{exact:true})}).first();
  const openMenu=entry=>entry.locator('[data-card-menu]').click();
  const fullscreen=()=>page.evaluate(()=>document.fullscreenElement?.id||'');
  const checkFullscreen=async()=>assert.equal(await fullscreen(),'studioRoot');
  const positions=()=>page.locator('.sketch-node').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('style')));
  const fit=()=>page.locator('[data-board-action="fit"]').click();
  const waitForCount=n=>page.waitForFunction(n=>document.querySelectorAll('.sketch-node').length===n,n);
  try {
    await page.goto(origin+'/workcraft/');
    await board.waitFor();
    const input=node('키보드 입력');
    const originalPositions=await positions();
    const storedBefore=await page.evaluate(()=>localStorage.getItem('workcraft.pipeline.v3'));
    await openMenu(input);
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(await input.evaluate(el=>el.classList.contains('selected')),true);
    const anchor=await input.boundingBox(),popup=await menu.boundingBox();
    assert(popup.x>=anchor.x+anchor.width-1||popup.y>=anchor.y+anchor.height-1||
      popup.x+popup.width<=anchor.x+1||popup.y+popup.height<=anchor.y+1);
    assert.equal(await action('duplicate').count(),0);
    await action('close').click();
    assert.deepEqual(await positions(),originalPositions);
    assert.equal(await page.evaluate(()=>localStorage.getItem('workcraft.pipeline.v3')),storedBefore);
    assert.equal(await page.locator('#undoBtn').isEnabled(),false);

    const branch=node('분기');
    await branch.locator('.node-select').click({button:'right'});
    assert.equal(await menu.locator('h2').textContent(),'분기');
    const font=await action('duplicate').evaluate(el=>getComputedStyle(el).fontSize);
    await page.keyboard.press('Escape');
    assert.equal(await menu.isVisible(),false);
    await branch.locator('.node-select').press('Shift+F10');
    assert.equal(await menu.locator('h2').textContent(),'분기');
    await page.keyboard.press('Escape');
    assert.equal(await branch.locator('.node-select').evaluate(el=>el===document.activeElement),true);
    await page.locator('[data-board-action="zoom-in"]').click();
    await branch.locator('.node-select').press('ContextMenu');
    assert.equal(await action('duplicate').evaluate(el=>getComputedStyle(el).fontSize),font);
    await page.locator('#pipelineTitle').click();
    assert.equal(await menu.isVisible(),false);
    await fit();

    await page.locator('[data-board-action="fullscreen"]').click();
    await page.waitForFunction(()=>document.fullscreenElement?.id==='studioRoot');
    await page.locator('#designsBtn').click();
    await checkFullscreen();
    assert.equal(await page.locator('#toolsBtn').getAttribute('aria-expanded'),'false');
    await page.locator('#saveDesignBtn').click();
    await page.locator('#designName').fill('전체 화면 검증');
    await page.locator('#confirmSave').click();
    await page.locator('[data-close-drawer="toolDrawer"]').click();
    await checkFullscreen();

    await page.locator('#toolsBtn').click();
    await page.locator('[data-filter="변환"]').click();
    await page.locator('#cardSearch').fill('텍스트 정리');
    await page.locator('[data-card="txt_clean"]').click();
    await waitForCount(7);
    await page.locator('#toolsBtn').click();
    await page.locator('[data-card="txt_clean"]').dragTo(board,{targetPosition:{x:800,y:280}});
    await waitForCount(8);
    await checkFullscreen();
    await page.locator('#designsBtn').click();
    await page.locator('#savedBtn').click();
    await page.locator('[data-load="0"]').click();
    await waitForCount(6);
    await checkFullscreen();
    await fit();

    const output=node('PDF 출력');
    await openMenu(output);
    assert.equal(await action('after').count(),0);
    assert.equal(await action('connect').count(),0);
    await action('settings').click();
    await page.locator('#workspaceDrawer').waitFor();
    await page.locator('#cfg_outputTitle').fill('발표용 결과');
    await page.locator('#returnToCard').click();
    await checkFullscreen();

    await fit();
    await openMenu(input);
    await action('after').click();
    await page.locator('#cardSearch').fill('텍스트 정리');
    await page.locator('[data-card="txt_clean"]').click();
    await waitForCount(7);
    const transform=node('텍스트 정리');
    await openMenu(transform);
    await action('duplicate').click();
    await waitForCount(8);
    await page.locator('.sketch-node.selected .node-select').press('Shift+F10');
    await action('remove').click();
    await page.locator('#dialog [data-close]').click();
    await waitForCount(8);
    await page.locator('.sketch-node.selected .node-select').press('Shift+F10');
    await action('remove').click();
    await page.locator('#confirmCardDelete').click();
    await waitForCount(7);
    await page.locator('#undoBtn').click();
    await waitForCount(8);
    await page.locator('#redoBtn').click();
    await waitForCount(7);
    await checkFullscreen();

    await fit();
    await input.locator('.node-select').press('Shift+F10');
    await action('connect').click();
    assert.equal(await page.locator('#boardViewport').evaluate(el=>el.classList.contains('is-connecting')),true);
    await input.locator('.node-select').press('Shift+F10');
    await action('disconnect').click();
    assert.equal(await page.locator('#boardViewport').evaluate(el=>el.classList.contains('is-connecting')),false);
    await input.locator('.node-select').press('Shift+F10');
    await action('connect').click();
    await branch.locator('[data-port-in]').click();
    assert.equal(await page.locator('#boardViewport').evaluate(el=>el.classList.contains('is-connecting')),false);
    await page.locator('#undoBtn').click();
    await branch.locator('.node-select').press('Shift+F10');
    await action('before').click();
    await page.locator('[data-filter="명령"]').click();
    await page.locator('#cardSearch').fill('문서 분량 확인');
    await page.locator('[data-card="txt_stats"]').click();
    await waitForCount(8);
    await page.locator('#undoBtn').click();
    await waitForCount(7);

    await input.locator('.node-select').press('Shift+F10');
    await action('input').click();
    await page.locator('#cfg_text').fill('전체 화면 로컬 합성 문서');
    await page.locator('#closeInputStudio').click();
    await page.locator('#designsBtn').click();
    await page.locator('#saveDesignBtn').click();
    await page.locator('#confirmSave').click();
    const jsonEvent=page.waitForEvent('download');
    await page.locator('#exportDesignsBtn').click();
    const json=await jsonEvent;
    const bytes=await readFile(await json.path());
    assert(!bytes.toString().includes('전체 화면 로컬 합성 문서'));
    const chooser=page.waitForEvent('filechooser');
    await page.locator('#importDesignBtn').click();
    await (await chooser).setFiles({name:'design.json',mimeType:'application/json',buffer:bytes});
    await page.locator('#dialog [data-load]').first().waitFor();
    await page.locator('#dialog [data-load]').first().click();
    await page.locator('#replaceWorkBtn').waitFor();
    await page.locator('#dialog [data-close]').click();
    await page.locator('[data-close-drawer="toolDrawer"]').click();
    await checkFullscreen();

    await page.locator('#runBtn').click();
    assert.equal(await page.locator('#cfg_text').inputValue(),'전체 화면 로컬 합성 문서');
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    await checkFullscreen();
    const pdfEvent=page.waitForEvent('download');
    await page.locator('#downloadStep').click();
    assert.match((await pdfEvent).suggestedFilename(),/\.pdf$/);
    await page.locator('#closeOutputStudio').click();
    await output.locator('.node-select').press('Shift+F10');
    await action('download').waitFor();
    const actionDownload=page.waitForEvent('download');
    await action('download').click();
    assert.match((await actionDownload).suggestedFilename(),/\.pdf$/);
    await page.locator('#workspaceBtn').click();
    await page.locator('[data-work-tab="execution"]').click();
    await page.locator('[data-view="log"]').click();
    assert.match(await page.locator('#monitorContent').textContent(),/완료/);
    await page.locator('[data-close-drawer="workspaceDrawer"]').click();
    await page.locator('#designsBtn').click();
    await page.locator('[data-recipe="branch_files"]').click();
    await page.locator('#replaceWorkBtn').click();
    await waitForCount(6);
    await checkFullscreen();
    await page.locator('#menuBtn').click();
    await page.locator('#newMenuBtn').click();
    await waitForCount(0);
    await checkFullscreen();
    await page.locator('#exitStudioBtn').click();
    await page.waitForFunction(()=>!document.fullscreenElement);

    await page.evaluate(()=>Object.defineProperty(document.getElementById('studioRoot'),'requestFullscreen',{
      configurable:true,value:()=>Promise.reject(new DOMException('denied','NotAllowedError'))
    }));
    await page.locator('[data-board-action="fullscreen"]').click();
    await page.locator('#studioRoot.studio-focus').waitFor();
    assert.equal(await fullscreen(),'');
    await page.locator('#toolsBtn').click();
    assert.equal(await page.locator('#toolDrawer').isVisible(),true);
    await page.locator('[data-close-drawer="toolDrawer"]').click();
    await page.locator('#exitStudioBtn').click();
    assert.equal(await page.locator('#studioRoot.studio-focus').count(),0);
    await page.evaluate(()=>Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
    await page.locator('[data-board-action="fullscreen"]').click();
    await page.locator('#studioRoot.studio-focus').waitFor();
    assert.equal(await fullscreen(),'');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#studioRoot.studio-focus').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Context menu, edits and native fullscreen studio passed.');
  }finally{
    await context.close();
  }
}

async function runningStudio(browser,origin) {
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  try{
    const page=await context.newPage();
    await page.addInitScript(()=>{
      const last={name:'실행 중 조작 검증',steps:[{card:'in_keyboard'},{card:'gate'},{card:'out_screen'}]};
      localStorage.setItem('workcraft.pipeline.v3',JSON.stringify({last}));
    });
    await page.goto(origin+'/workcraft/');
    await page.locator('[data-board-action="fullscreen"]').click();
    await page.waitForFunction(()=>document.fullscreenElement?.id==='studioRoot');
    await page.locator('#runBtn').click();
    await page.locator('#cfg_text').fill('승인 전 실행 중단 검증');
    await page.locator('#continueRun').click();
    await page.locator('#approveGate').waitFor();
    assert.equal(await page.locator('#runLabel').innerText(),'검토 승인 대기');
    assert.equal(await page.locator('#runBtn').isVisible(),false);
    if(process.env.WORKCRAFT_CAPTURES)await page.screenshot({path:join(process.env.WORKCRAFT_CAPTURES,'review.jpg')});
    const target=page.locator('.sketch-node').first().locator('.node-select');
    await target.press('Shift+F10');
    const menu=page.locator('#cardActionMenu');
    await menu.waitFor();
    assert.equal(await menu.locator('[data-card-action="duplicate"],[data-card-action="remove"],[data-card-action="before"],[data-card-action="after"],[data-card-action="connect"]').count(),0);
    await page.locator('#stopBtn').click();
    await page.locator('#stopBtn').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>document.fullscreenElement?.id),'studioRoot');
    await page.locator('#exitStudioBtn').click();
    await page.waitForFunction(()=>!document.fullscreenElement);
    console.log('Running edits stayed restricted and native fullscreen survived Stop.');
  }finally{
    await context.close();
  }
}

async function localPDFInput(page) {
  await page.locator('#toolsBtn').click();
  await page.locator('[data-tool-tab="designs"]').click();
  await page.locator('[data-recipe="patent"]').click();
  if(await page.locator('#replaceWorkBtn').isVisible())await page.locator('#replaceWorkBtn').click();
  await page.locator('#runBtn').click();
  const buffer=await page.evaluate(async()=>{
    const blob=await WCPDF.create(WC.samples.patent.text);
    const bytes=new Uint8Array(await blob.arrayBuffer());
    // Keep the PDF byte offsets intact while selecting the general PDF.js extractor.
    const marker=new TextEncoder().encode('%External PDF v03');
    bytes.set(marker,9);
    return Array.from(bytes);
  });
  const chooserEvent=page.waitForEvent('filechooser');
  await page.locator('#chooseFile').click();
  await (await chooserEvent).setFiles({name:'local-fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from(buffer)});
  await page.waitForFunction(()=>document.querySelector('#sourceInputStatus')?.dataset.state==='review-required');
  assert.match(await page.locator('#sourceCoverage').textContent(),/텍스트 확인 [1-9]/);
  await page.locator('#sourcePreview').click();
  assert.match(await page.locator('#dialogBody').innerText(),/PDF\.js/);
  await page.locator('#dialog [data-close]').click();
  await page.locator('#sourcePages').fill('999');
  await page.locator('#retrySource').click();
  await page.waitForFunction(()=>document.querySelector('#sourceInputStatus')?.dataset.state==='failed');
  assert.equal(await page.locator('#continueRun').isEnabled(),false);
  await page.locator('#sourcePages').fill('1');
  await page.locator('#retrySource').click();
  await page.waitForFunction(()=>document.querySelector('#sourceInputStatus')?.dataset.state==='review-required');
  await page.locator('#closeInputStudio').click();
  assert.equal(await page.locator('#inputStudio').isVisible(),false);
  await page.locator('#runBtn').click();
  assert.equal(await page.locator('#sourcePages').inputValue(),'1');
  await page.locator('#continueRun').click();
  await page.locator('#outputStudio').waitFor();
  await page.locator('#closeOutputStudio').click();
}

async function conditionalInputs(browser,origin) {
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  const llmURL='https://mock-llm.invalid/v1/chat/completions';
  const sent=[];
  await context.route('https://**/*',async route=>{
    if(route.request().url()!==llmURL)return route.abort();
    sent.push(route.request().postDataJSON());
    await route.fulfill({json:{choices:[{message:{content:'모의 LLM 결과'},finish_reason:'stop'}]}});
  });
  const plan=(card,mode='condition')=>({name:'조건 분기 회귀',steps:['in_keyboard',{
    card:'branch',config:{mode,operator:'contains',value:'AI 경로'},
    branches:[{name:'보조자료·LLM',steps:[card,'out_screen']},{name:'로컬 전용',steps:['out_screen']}]
  }]});
  let fixture=0;
  async function open(plan,settings){
    const query='?branch-fixture='+ ++fixture;
    await page.addInitScript(({plan,settings,query})=>{
      if(location.search!==query)return;
      localStorage.setItem('workcraft.pipeline.v3',JSON.stringify({last:plan}));
      if(settings)localStorage.setItem('workcraft.llm.v3',JSON.stringify(settings));
      else localStorage.removeItem('workcraft.llm.v3');
    },{plan,settings,query});
    await page.goto(origin+'/'+query);
    assert.equal(await page.locator('#pipelineTitle').textContent(),plan.name);
    await page.locator('#runBtn').click();
  }
  const expectFailure=async pattern=>{
    const failed=page.locator('#vaultList [data-run-status="failed"]').first();
    await failed.waitFor({state:'attached'});
    assert.match(await failed.textContent(),pattern);
    assert.equal(sent.length,0);
  };
  try{
    await open(plan('quality_claims'));
    await context.setOffline(true);
    await page.waitForFunction(()=>!navigator.onLine&&!document.querySelector('#offlineStatus').hidden);
    await page.locator('#cfg_text').fill('심사품질 분기를 건너뛰는 로컬 업무');
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    assert.match(await page.locator('.delivery-details').textContent(),/로컬 전용/);
    assert.equal(sent.length,0);
    await context.setOffline(false);

    await open(plan('llm_compare'));
    await context.setOffline(true);
    await page.waitForFunction(()=>!navigator.onLine&&!document.querySelector('#offlineStatus').hidden);
    await page.locator('#cfg_text').fill('오프라인 로컬 업무');
    assert.equal(await page.locator('#continueRun').isEnabled(),true);
    assert.match(await page.locator('#inputChoices').textContent(),/경로 진입 시 확인/);
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    assert.match(await page.locator('.delivery-details').textContent(),/로컬 전용/);
    assert.equal(sent.length,0);
    await page.locator('#closeOutputStudio').click();

    await page.locator('#runBtn').click();
    await page.locator('#cfg_text').fill('AI 경로');
    await page.locator('#continueRun').click();
    await expectFailure(/필요한 보조 문서 원문/);
    await page.locator('#runBtn').click();
    await page.locator('#cfg_referenceText').fill('합성 참조 문서');
    await page.locator('#continueRun').click();
    await page.waitForFunction(()=>document.querySelector('#vaultList [data-run-status="failed"]')?.textContent.includes('오프라인'));
    await expectFailure(/오프라인/);
    await page.locator('#runAction').click();
    await page.locator('#workspaceDrawer .log-list').waitFor();
    await page.locator('[data-close-drawer="workspaceDrawer"]').click();
    await context.setOffline(false);
    await page.waitForFunction(()=>navigator.onLine&&document.querySelector('#offlineStatus').hidden);
    await page.locator('#runBtn').click();
    await page.locator('#continueRun').click();
    await page.waitForFunction(()=>document.querySelector('#vaultList [data-run-status="failed"]')?.textContent.includes('OpenAI 직접 연결'));
    await expectFailure(/OpenAI 직접 연결/);
    assert.equal(await page.locator('#runAction').innerText(),'연결 설정');
    await page.locator('#runAction').click();
    await page.locator('#setting_model').waitFor();
    await page.locator('#dialog [data-close]').click();

    await open(plan('txt_bundle'));
    await page.locator('#cfg_text').fill('로컬 업무');
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    assert.match(await page.locator('.delivery-details').textContent(),/로컬 전용/);
    await page.locator('#closeOutputStudio').click();

    await open(plan('compare','all'));
    await page.locator('#cfg_text').fill('전체 실행');
    assert.equal(await page.locator('#continueRun').isEnabled(),false);
    assert.match(await page.locator('#inputDestination').textContent(),/필요한 보조 문서 원문/);

    await open(plan('llm_compare'),{baseUrl:'https://mock-llm.invalid/v1',model:'mock-model',apiMode:'chat'});
    async function waitForApproval(){
      await page.locator('#continueRun').click();
      await page.locator('#confirmSourcesBtn').waitFor();
      assert.equal(sent.length,0);
      assert.match(await page.locator('#dialogBody').textContent(),/mock-llm\.invalid\/v1\/chat\/completions/);
      assert.equal(await page.locator('#confirmSourcesBtn').isEnabled(),false);
    }
    await page.locator('#cfg_text').fill('AI 경로');
    await page.locator('#inputChoices [data-input-card]').last().click();
    await page.locator('#cfg_referenceText').fill('합성 참조 문서');
    await waitForApproval();
    await page.keyboard.press('Escape');
    await page.locator('#vaultList [data-run-status="cancelled"]').waitFor({state:'attached'});
    assert.equal(sent.length,0);

    await page.locator('#runBtn').click();
    await waitForApproval();
    await page.locator('#sourceAcknowledgement').check();
    await page.locator('#confirmSourcesBtn').click();
    await page.locator('#outputStudio').waitFor();
    assert.equal(sent.length,1);
    assert.match(JSON.stringify(sent[0]),/합성 참조 문서/);

    await open(plan('quality_claims'),{baseUrl:'https://mock-llm.invalid/v1',model:'mock-model',apiMode:'chat'});
    await page.locator('#cfg_text').fill('AI 경로\n[청구항 1] 합성 입력');
    await page.locator('#continueRun').click();
    await page.locator('#confirmSourcesBtn').waitFor();
    assert.match(await page.locator('#dialogTitle').textContent(),/실제 업무 자료 확인/);
    assert.match(await page.locator('#dialogBody').textContent(),/판본/);
    assert.equal(sent.length,1);
    await page.locator('#sourceAcknowledgement').check();
    await page.locator('#confirmSourcesBtn').click();
    await page.locator('#outputStudio').waitFor();
    assert.equal(sent.length,2);
    console.log('Conditional Input Studio: offline local path, reached source/config checks, denied/approved transfer and quality review passed.');
  }finally{
    await context.close();
  }
}

async function deliveryStudio(browser,origin) {
  const context=await browser.newContext({serviceWorkers:'block',permissions:['clipboard-read','clipboard-write']});
  try{
    const page=await context.newPage();
    page.setDefaultTimeout(20000);
    const short='11월 업무 개선 회의\n\n기획팀은 30일까지 새 양식 초안을 작성합니다.\n운영팀은 다음 회의에서 적용 범위를 제안합니다.';
    const long='# 회의 결과\n'+('검토할 자료를 정리합니다.\n'.repeat(1100))+'마지막 문단';
    for(const [width,height,type,text,theme] of [
      [1440,900,'screen',short,'light'],[360,800,'screen',long,'dark'],
      [390,844,'pdf',short,'light'],[800,600,'hwpx',short,'dark'],
      [360,800,'txt',long,'light'],[1280,800,'pdf',short,'light']
    ]){
      const screen=type==='screen';
      const plan={name:'업무 개선 회의',steps:['in_keyboard',...(['pdf','hwpx'].includes(type)?['txt_'+type]:[]),'out_'+type]};
      await page.setViewportSize({width,height});
      await page.addInitScript(({plan,theme,width,type})=>{
        if(location.search!=='?'+type+width)return;
        localStorage.setItem('workcraft.pipeline.v3',JSON.stringify({last:plan}));
        localStorage.setItem('workcraft.studio.v1',JSON.stringify({theme}));
      },{plan,theme,width,type});
      await page.goto(origin+'/?'+type+width);
      await page.locator('#runBtn').click();
      await page.locator('#cfg_text').fill(text);
      await page.locator('#continueRun').click();
      await page.locator('#outputStudio').waitFor();
      assert.equal(await page.locator('#runAction').textContent(),'결과 보기');
      const main=page.locator('.delivery-primary');
      assert.equal(await main.getAttribute('id'),screen?'copyOutput':'downloadStep');
      assert(await main.evaluate(b=>b===document.activeElement&&b.getBoundingClientRect().top>=0&&
        b.getBoundingClientRect().bottom<=document.querySelector('#outputViewer').getBoundingClientRect().bottom));
      assert(await page.locator('#outputViewer').evaluate(v=>v.scrollWidth<=v.clientWidth+1));
      assert.equal(await page.locator('#outputViewer .run-origin').isVisible(),false);
      assert.equal(await page.locator('.delivery-review').count(),0);
      assert.equal(await page.locator('html').getAttribute('data-studio-theme'),theme);
      assert.doesNotMatch(await page.locator('#outputViewer').innerText(),/run-[a-z0-9]+-/);
      if(process.env.WORKCRAFT_CAPTURES)await page.locator('#outputStudio').screenshot({path:join(process.env.WORKCRAFT_CAPTURES,type+width+'.png')});
      if(screen){
        assert(await page.locator('#outputViewer .preview-text').first().evaluate(p=>parseFloat(getComputedStyle(p).fontSize)>=18));
        assert.equal(await page.locator('#outputViewer .preview-text').textContent(),text);
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.querySelector('#outputFeedback').textContent.includes('복사했어요'));
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),text);
      }else{
        const event=page.waitForEvent('download');
        await page.keyboard.press('Enter');
        const file=await event;
        assert(file.suggestedFilename().endsWith('.'+type));
        const bytes=await readFile(await file.path());
        if(type==='txt')assert.equal(bytes.toString(),text);
        else assert(bytes.toString('ascii',0,2)===(type==='pdf'?'%P':'PK'));
      }
      await page.locator('.delivery-details > summary').press('Enter');
      assert(await page.locator('#outputViewer .run-origin').isVisible());
      await page.keyboard.press('Escape');
      await page.locator('#outputStudio').waitFor({state:'hidden'});
    }
    await page.addInitScript(()=>{
      localStorage.setItem('workcraft.pipeline.v3',JSON.stringify({last:{name:'표 전달',steps:['in_csv','out_csv']}}));
    });
    await page.goto(origin+'/?csv');
    await page.locator('#runBtn').click();
    const csv='팀,건수\n기획,3\n운영,8';
    const chooser=page.waitForEvent('filechooser');
    await page.locator('#chooseFile').click();
    await (await chooser).setFiles({name:'result.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await page.locator('#continueRun').click();
    await page.locator('.studio-table').waitFor();
    assert.equal(await page.locator('.studio-table tr').count(),3);
    const event=page.waitForEvent('download');
    await page.locator('#downloadStep').click();
    const csvFile=await event;
    assert(csvFile.suggestedFilename().endsWith('.csv'));
    assert.equal((await readFile(await csvFile.path())).toString(),csv);
    console.log('Result Studio: reading, copy, TXT/PDF/HWPX/CSV delivery, focus, details and mobile layouts passed.');
  }finally{await context.close();}
}

async function reviewedDelivery(browser,origin) {
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  const heading='기획팀은 새 양식 초안을 작성합니다.';
  let scenario;
  try{
    await context.route('https://mock-llm.invalid/v1/chat/completions',async route=>{
      const prompt=route.request().postDataJSON().messages.at(-1).content;
      const source=['match','issues'].includes(scenario)?JSON.parse(prompt.split('\n').at(-1)).citationSources[0].sourceId:'unknown-source';
      const cite=(quote,sourceId=source)=>'WC-CITE '+JSON.stringify({sourceId,quote});
      const lines=scenario==='match'?[cite(heading)]:scenario==='issues'?
        [cite('원문에서 발견되지 않는 인용'),cite(heading,'unknown-source'),...Array.from({length:40},()=>cite(heading))]:scenario==='unchecked'?[cite(heading)]:[];
      await route.fulfill({json:{choices:[{message:{content:['모의 검토 본문',...lines].join('\n')},finish_reason:scenario==='partial'?'length':'stop'}]}});
    });
    async function open(name,steps,viewport,theme='light'){
      await page.setViewportSize(viewport);
      await page.addInitScript(({name,steps,theme})=>{
        if(location.search!=='?'+name)return;
        localStorage.setItem('workcraft.pipeline.v3',JSON.stringify({last:{name:'결과 검토',steps}}));
        localStorage.setItem('workcraft.studio.v1',JSON.stringify({theme}));
        localStorage.setItem('workcraft.llm.v3',JSON.stringify({baseUrl:'https://mock-llm.invalid/v1',model:'mock-model',apiMode:'chat'}));
      },{name,steps,theme});
      await page.goto(origin+'/?'+name);
      if(name==='routes'){
        const output=page.locator('.sketch-node').filter({has:page.getByText('TXT 파일 출력',{exact:true})}).first();
        await output.locator('.node-select').press('Shift+F10');
        await page.locator('#cardActionMenu [data-card-action="settings"]').click();
        await page.locator('#cfg_outputTitle').fill('문단 결과');
        await page.locator('#returnToCard').click();
      }
      await page.locator('#runBtn').click();
      await page.locator('#cfg_text').fill(name==='routes'?'첫 번째 문단\n\n두 번째 문단':heading);
      await page.locator('#continueRun').click();
    }
    const pdf=['txt_pdf','out_pdf'];
    for(const name of ['match','issues','plain','unchecked','partial']){
      scenario=name;
      const steps=name==='partial'?['in_keyboard',{card:'branch',config:{mode:'all'},branches:[
        {name:'배포용 PDF',steps:pdf},{name:'검토 경로',steps:['llm_summary','out_screen']}
      ]}]:['in_keyboard',['plain','unchecked'].includes(name)?'llm_translate':'llm_summary',...(name==='plain'?pdf:['out_screen'])];
      await open(name,steps,name==='match'?{width:1440,height:900}:{width:390,height:844},name==='issues'?'dark':'light');
      await page.locator('#sourceAcknowledgement').check();
      await page.locator('#confirmSourcesBtn').click();
      await page.locator('#outputStudio').waitFor();
      if(name==='partial')await page.locator('#outputChoices').selectOption({index:1});
      const review=page.locator('.delivery-review');
      await review.waitFor();
      assert.match(await review.innerText(),/AI 초안.*사람 검토 필요/);
      assert.match(await review.innerText(),/법률적·기술적 판단/);
      if(name==='match')assert.match(await review.innerText(),/문구 일치 1건/);
      if(name==='issues'){
        assert.match(await review.innerText(),/해당 문구 없음/);
        assert.match(await review.innerText(),/자료 ID 없음/);
        assert.match(await review.innerText(),/검사 한도 초과/);
        assert.equal(await page.locator('#outputViewer details.run-sources').first().getAttribute('open'),null);
        if(process.env.WORKCRAFT_CAPTURES)await page.locator('#outputStudio').screenshot({path:join(process.env.WORKCRAFT_CAPTURES,'citation-mobile.png')});
      }
      if(name==='unchecked')assert.match(await review.innerText(),/이 카드에서 검사하지 않음/);
      if(name==='plain')assert.match(await review.innerText(),/구조화 인용 없음/);
      if(name==='partial'){
        assert.match(await page.locator('.delivery-hero').innerText(),/미완료/);
        await page.locator('#outputChoices').selectOption({label:(await page.locator('#outputChoices option').allTextContents()).find(label=>label.includes('배포용 PDF'))});
        const event=page.waitForEvent('download');
        await page.locator('#downloadStep').click();
        const file=await event;
        assert.match(file.suggestedFilename(),/확인사항\.zip$/);
        const bytes=await readFile(await file.path());
        assert.equal(bytes.toString('ascii',0,2),'PK');
        assert(bytes.includes(Buffer.from('EXTRACTION_WARNINGS.txt')));
      }
    }
    await open('routes',['in_keyboard',{card:'branch',config:{mode:'all'},branches:[
      {name:'문단 나누기',steps:[{card:'loop',config:{mode:'items',separator:'paragraph'},children:[{card:'out_txt',config:{outputTitle:'문단 결과'}}]}]},
      {name:'전체 자료',steps:['out_txt']}
    ]}],{width:800,height:600},'dark');
    await page.locator('#outputStudio').waitFor();
    const options=page.locator('#outputChoices option');
    assert.equal(await options.count(),3);
    if(process.env.WORKCRAFT_CAPTURES)await page.locator('#outputStudio').screenshot({path:join(process.env.WORKCRAFT_CAPTURES,'routes-tablet.png')});
    for(const [route,expected] of [['항목 1회/2회','첫 번째 문단'],['항목 2회/2회','두 번째 문단'],['전체 자료','첫 번째 문단\n\n두 번째 문단']]){
      const label=(await options.allTextContents()).find(text=>text.includes(route));
      assert(label&&!label.includes('run-'));
      if(route.startsWith('항목'))assert.match(label,/문단 결과.*문단 나누기/);
      await page.locator('#outputChoices').selectOption({label});
      assert.equal(await page.locator('#outputViewer .preview-text').textContent(),expected);
      const event=page.waitForEvent('download');
      await page.locator('#downloadStep').click();
      assert.equal(await readFile(await (await event).path(),'utf8'),expected);
    }
    console.log('Review states, warning ZIP and same-format branch/iteration downloads passed.');
  }finally{await context.close();}
}

async function connectionFailure(browser,origin){
  const context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});
  try{
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    await page.addInitScript(()=>{
      const last={name:'검토 의견 요약',steps:['in_keyboard','llm_summary','out_screen']};
      localStorage.setItem('workcraft.pipeline.v3',JSON.stringify({last}));
      localStorage.setItem('workcraft.llm.v3',JSON.stringify({baseUrl:'https://mock-llm.invalid/v1',model:'mock-model',apiMode:'chat'}));
    });
    let rejectRequest;
    const response=new Promise(resolve=>{rejectRequest=resolve;});
    await context.route('https://mock-llm.invalid/**',async route=>{
      await response;
      await route.fulfill({status:503,json:{error:{message:'서비스 일시 중단'}}});
    });
    await page.goto(origin+'/workcraft/');
    await page.locator('#runBtn').click();
    await page.locator('#cfg_text').fill('검토 회의 자료');
    await page.locator('#continueRun').click();
    await page.locator('#sourceAcknowledgement').check();
    const request=page.waitForRequest('https://mock-llm.invalid/**');
    await page.locator('#confirmSourcesBtn').click();
    await request;
    assert.match(await page.locator('#runLabel').innerText(),/실행 중/);
    assert(await page.locator('#stopBtn').isVisible());
    const capture=async name=>{
      if(process.env.WORKCRAFT_CAPTURES)await page.screenshot({path:join(process.env.WORKCRAFT_CAPTURES,name+'.jpg'),quality:85});
    };
    await capture('running');
    rejectRequest();
    await page.locator('#runAction').waitFor();
    assert.equal(await page.locator('#runAction').innerText(),'원인 확인');
    await capture('failure');
    await page.locator('#runAction').click();
    assert.match(await page.locator('#workspaceDrawer .log-list').innerText(),/503/);
    console.log('Approved mock request, running controls, HTTP 503 and execution log passed.');
  }finally{await context.close();}
}

async function creativeToolbar(browser,origin){
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  try{
    await page.goto(origin+'/workcraft/');
    assert.equal(await page.locator('.pipeline-controls').isVisible(),false);
    assert.equal(await page.locator('#saveState').isVisible(),false);
    assert.doesNotMatch(await page.locator('.studio-header').innerText(),/자동 저장|gpt-|로컬 문서/);
    const camera=()=>page.locator('#boardWorld').evaluate(el=>el.style.transform);
    await page.locator('[data-board-action="pan"]').press('Enter');
    assert.equal(await page.locator('[data-board-action="pan"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-board-action="select"]').press('Enter');
    const initial=await camera();
    await page.evaluate(()=>{
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key==='workcraft.pipeline.v3'&&window.blockSave)throw new DOMException('Full','QuotaExceededError');
        return write.call(this,key,value);
      };
      window.blockSave=true;
    });
    const snap=page.locator('[data-board-action="snap"]');
    await snap.click();
    await page.locator('#saveState').waitFor();
    assert.equal(await camera(),initial);
    const event=page.waitForEvent('download');
    await page.locator('#rescueDesign').click();
    const exported=JSON.parse(await readFile(await (await event).path(),'utf8'));
    assert(exported.designs[0].steps.length);
    await page.evaluate(()=>window.blockSave=false);
    await snap.click();
    await page.locator('#saveState').waitFor({state:'hidden'});
    assert.equal(await camera(),initial);
    assert(await page.evaluate(()=>JSON.parse(localStorage.getItem('workcraft.pipeline.v3')).last.steps.length));
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>document.documentElement.dataset.studioTheme=theme,theme);
      for(const [width,height] of [[360,800],[390,844],[800,600],[800,1280],[1024,768],[1280,800],[1440,900],[1920,1080]]){
        await page.setViewportSize({width,height});
        const result=await page.evaluate(()=>{
          const buttons=[...document.querySelectorAll('.studio-commands button,.board-toolbar :is(button,summary),.sketchbook-tools button')].filter(b=>b.offsetWidth);
          return buttons.filter(button=>{
            const rect=button.getBoundingClientRect();
            const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
            return rect.left<0||rect.right>innerWidth||!button.contains(hit)||(innerWidth<=800&&(rect.width<44||rect.height<44));
          }).map(button=>button.title||button.id);
        });
        assert.deepEqual(result,[],theme+' '+width+' '+result);
        const fullscreen=page.locator('[data-board-action="fullscreen"]');
        if(width<880)await page.locator('.board-more summary').press('Enter');
        await fullscreen.click();
        await page.waitForFunction(()=>document.fullscreenElement?.id==='studioRoot');
        assert(await page.locator('#exitStudioBtn').isVisible());
        await page.locator('#exitStudioBtn').click();
        await page.waitForFunction(()=>!document.fullscreenElement);
        if(process.env.WORKCRAFT_CAPTURES&&[360,800,1440].includes(width)){
          await page.screenshot({path:join(process.env.WORKCRAFT_CAPTURES,theme+width+'x'+height+'.jpg'),quality:85});
        }
      }
    }
    console.log('Creative toolbar, keyboard, 8 sizes × 2 themes, save failure/export/recovery passed.');
  }finally{await context.close();}
}

async function tutorialStudio(browser,origin){
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true,viewport:{width:1440,height:900}});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  const click=selector=>page.locator(selector).first().click();
  const shot=async name=>{
    if(process.env.TUTORIAL_SHOTS)await page.screenshot({path:join(process.env.TUTORIAL_SHOTS,name+'.jpg'),quality:83});
  };
  const message=async text=>page.locator('#coach').filter({hasText:text}).waitFor();
  const start=async id=>{
    await click('#tutorialBtn');
    assert.equal(await page.locator('[data-lesson]').count(),8);
    await click('[data-lesson="'+id+'"]');
    await click('#beginLesson');
    await page.locator('#coach').waitFor();
    console.log('Lesson',id,await page.locator('#pipelineTitle').textContent());
  };
  const leave=async()=>{
    await click('[data-guide="end"]');
    await click('#returnLesson');
    assert.equal(await page.locator('#coach').isVisible(),false);
    assert.equal(await page.locator('#lessonRing').isVisible(),false);
  };
  const add=async card=>{
    if(!await page.locator('#cardList').isVisible())await click('#toolsBtn');
    await click('[data-card="'+card+'"]');
  };
  const run=async text=>{
    await click('#runBtn');
    if(text)await page.locator('#cfg_text').fill(text);
    await click('#continueRun');
  };
  const result=async()=>{
    await page.locator('#outputStudio').waitFor();
    await click('#closeOutputStudio');
  };
  const learning=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('workcraft.learning.v1')));
  const lessonStatus=id=>page.locator('[data-lesson="'+id+'"]').locator('..').innerText();
  const persisted=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('workcraft.pipeline.v3')).last);
  try{
    await page.goto(origin+'/workcraft/');
    await click('#runBtn');
    await page.locator('#cfg_text').fill('ordinary-private-input');
    await click('#closeInputStudio');
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('workcraft.pipeline.v3')).last.sample===null);
    const original=await persisted();
    await click('#tutorialBtn');
    await shot('library');
    await click('[data-lesson="1"]');
    await click('#dialog [data-close]');
    await click('[data-close-drawer="toolDrawer"]');
    await start(1);
    await message('카드 보관함');
    await add('in_keyboard');
    await add('txt_clean');
    await message('순서가 달라요');
    await click('#undoBtn');
    await add('txt_pdf');
    await add('out_pdf');
    await message('오른쪽 점');
    await page.waitForTimeout(500);
    await shot('connect');
    await click('[data-board-action=zoom-in]');
    await page.waitForFunction(()=>{
      const port=document.querySelector('[data-port-out]').getBoundingClientRect();
      const ring=document.querySelector('#lessonRing').getBoundingClientRect();
      return Math.abs(port.left-ring.left-3)<1&&Math.abs(port.top-ring.top-3)<1;
    });
    await click('[data-port-out]');
    await message('왼쪽 연결점');
    await click('[data-port-in]');
    await message('설정');
    await page.locator('[data-card-menu]').last().click();
    await click('[data-card-action=settings]');
    await page.locator('#cfg_outputTitle').fill('학습 문서');
    await click('#returnToCard');
    await run('튜토리얼 원문');
    await result();
    await message('학습 완료');
    const earned=(await learning())[1];
    assert.deepEqual(earned,{complete:true,attempt:null});
    await click('[data-guide=save]');
    await message('설계도 이름');
    assert.deepEqual((await learning())[1],earned);
    await click('#dialog [data-close]');
    await message('학습 완료');
    await click('#menuBtn');
    await click('#settingsBtn');
    await message('모델과 연결');
    await click('#dialog [data-close]');
    await message('학습 완료');
    assert.deepEqual((await learning())[1],earned);
    await leave();
    assert.deepEqual(await persisted(),original);
    await click('#runBtn');
    assert.equal(await page.locator('#cfg_text').inputValue(),'ordinary-private-input');
    await click('#closeInputStudio');
    await start(2);
    await click('#designsBtn');
    await click('[data-recipe="branch_files"]');
    await run();
    for(const index of [0,1]){
      await page.locator('#outputChoices').selectOption({index});
      const event=page.waitForEvent('download');
      await click('#downloadStep');
      assert((await event).suggestedFilename().endsWith(index?'.hwpx':'.pdf'));
    }
    await click('#closeOutputStudio');
    await message('학습 완료');
    await leave();
    await start(3);
    await page.locator('[data-card-open]').nth(1).click();
    await page.locator('#cfg_value').fill('긴급:');
    await click('#returnToCard');
    for(const text of ['긴급: 회의','회의']){
      await run(text);
      await result();
    }
    await message('학습 완료');
    await leave();
    for(const id of [4,5,7]){
      await start(id);
      await message('LLM 설정');
      await leave();
    }
    await start(6);
    await run();
    await page.locator('#approveGate').waitFor();
    await click('#rejectGate');
    await page.locator('#stopBtn').waitFor({state:'hidden'});
    await run();
    await click('#approveGate');
    await result();
    await message('학습 완료');
    await leave();
    await start(8);
    await page.locator('[data-card-menu]').last().click();
    await click('[data-card-action=remove]');
    await click('#confirmCardDelete');
    await add('out_screen');
    await add('txt_clean');
    await click('#saveBtn');
    await page.evaluate(()=>{
      window.realSetItem=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key==='workcraft.pipeline.v3')throw new DOMException('Full','QuotaExceededError');
        return window.realSetItem.call(this,key,value);
      };
    });
    await click('#confirmSave');
    await message('저장에 실패');
    await page.evaluate(()=>Storage.prototype.setItem=window.realSetItem);
    await click('#saveBtn');
    await page.locator('#designName').fill('재사용할 설계도');
    await click('#confirmSave');
    await click('#designsBtn');
    const json=page.waitForEvent('download');
    await click('#exportDesignsBtn');
    assert.doesNotMatch(await readFile(await (await json).path(),'utf8'),/ordinary-private-input/);
    await click('[data-close-drawer="toolDrawer"]');
    await message('학습 완료');
    assert.deepEqual(await persisted(),original);
    await leave();
    await start(1);
    for(const [width,height] of [[360,800],[390,844],[800,600],[800,1280],[1024,768],[1280,800],[1440,900],[1920,1080]]){
      await page.setViewportSize({width,height});
      await page.evaluate(dark=>document.documentElement.dataset.studioTheme=dark?'dark':'light',width===800||width===390);
      await page.waitForFunction(()=>{
        const t=document.querySelector('#toolsBtn').getBoundingClientRect();
        const ring=document.querySelector('#lessonRing').getBoundingClientRect();
        return Math.abs(t.top-ring.top-3)<1&&Math.abs(t.left-ring.left-3)<1;
      });
      assert(await page.locator('.sketchbook-tools button').evaluateAll(buttons=>buttons.length===3&&buttons.every(b=>{
        const box=b.getBoundingClientRect();
        return box.width>=44&&box.height>=44&&b.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      })));
      if([360,800,1440].includes(width))await shot('guide-'+width+'-'+height);
    }
    await click('[data-board-action="fullscreen"]');
    await page.waitForFunction(()=>document.fullscreenElement?.id==='studioRoot');
    await click('#toolsBtn');
    await message('키보드 입력');
    await click('[data-close-drawer="toolDrawer"]');
    await click('#exitStudioBtn');
    await page.waitForFunction(()=>!document.fullscreenElement);
    await page.evaluate(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false,configurable:true}));
    await click('[data-board-action="fullscreen"]');
    await page.locator('#studioRoot.studio-focus').waitFor();
    await click('[data-guide=hide]');
    await click('[data-guide=show]');
    await click('#exitStudioBtn');
    await click('[data-guide=skip]');
    await message('TXT');
    assert.equal((await learning())[1].complete,true);
    assert.deepEqual((await learning())[1].attempt.skipped,[0]);
    await click('[data-guide=back]');
    await click('[data-guide=now]');
    await click('[data-guide=restart]');
    await click('#beginLesson');
    await page.locator('#toolsBtn').tap();
    await page.locator('[data-card="in_keyboard"]').tap();
    await message('카드 보관함');
    await page.locator('[data-guide=hint]').press('Enter');
    await message('강조된 도구');
    assert.doesNotMatch(await page.evaluate(()=>localStorage.getItem('workcraft.learning.v1')),/ordinary-private-input|튜토리얼 원문|apiKey/);
    await page.reload();
    assert.deepEqual(await persisted(),original);
    assert.equal(await page.locator('#coach').isVisible(),false);
    await click('#tutorialBtn');
    assert.match(await lessonStatus(1),/학습 완료.*재시작 필요/);
    assert.match(await lessonStatus(8),/학습 완료/);
    await click('#resetLearning');
    assert.equal(await page.evaluate(()=>localStorage.getItem('workcraft.learning.v1')),'{}');
    assert.deepEqual(errors,[]);
    let calls=0;
    await context.route('https://mock-llm.invalid/**',async route=>{
      calls++;
      await new Promise(resolve=>setTimeout(resolve,180));
      await route.fulfill({json:{choices:[{message:{content:'가상 검토 결과 '+calls},finish_reason:'stop'}]}});
    });
    await page.evaluate(()=>localStorage.setItem('workcraft.llm.v3',JSON.stringify({baseUrl:'https://mock-llm.invalid/v1',model:'mock-model',apiMode:'chat'})));
    await page.reload();
    for(const id of [4,5,7]){
      await start(id);
      if(id===4){
        await click('#menuBtn');
        await click('#settingsBtn');
        await click('#testConnection');
        await page.locator('#settingsStatus').filter({hasText:'연결 성공'}).waitFor();
        await click('#saveSettings');
        await run();
        await page.locator('#dialog button').filter({hasText:'전송 취소'}).click();
        await page.locator('#stopBtn').waitFor({state:'hidden'});
        assert.equal(calls,1);
      }
      const initial=calls;
      await run();
      for(let i=0;i<(id===7?5:1);i++){
        await page.locator('#sourceAcknowledgement').check();
        await click('#confirmSourcesBtn');
      }
      if(id===7)await click('#approveGate');
      await page.locator('#outputStudio').waitFor();
      assert.equal(calls-initial,id===7?5:id===5?2:1);
      if(id===7)await shot('quality');
      await result();
      await message('학습 완료');
      if(id===4){
        await context.setOffline(true);
        await page.waitForFunction(()=>!navigator.onLine);
        await page.waitForTimeout(350);
        assert.deepEqual((await learning())[4],{complete:true,attempt:null});
        await message('학습 완료');
        await context.setOffline(false);
      }
      await leave();
    }
    // Exercise both import entry points through Chromium's file chooser.
    const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('workcraft.pipeline.v3')).saved);
    const upload=async(button,names)=>{
      const picker=page.waitForEvent('filechooser');
      await click(button);
      const designs=names.map(name=>({name,steps:['in_keyboard','out_txt']}));
      await (await picker).setFiles({name:'lesson.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify({version:4,designs}))});
    };
    const closeSaved=async()=>{
      await click('#dialog [data-close]');
      await click('[data-close-drawer="toolDrawer"]');
    };
    const baseline=await saved();
    assert.deepEqual(baseline.map(d=>d.name),['재사용할 설계도']);
    await start(1);
    await click('#designsBtn');
    await click('#savedBtn');
    assert(await page.locator('[data-delete-design]').isDisabled());
    await upload('#importDesign',[baseline[0].name]);
    await page.locator('#importCopies').waitFor();
    await click('#dialog [data-close]');
    assert.deepEqual(await saved(),baseline);
    await upload('#importDesignBtn',[baseline[0].name]);
    await click('#importCopies');
    await page.locator('.saved-row').nth(1).waitFor();
    const renamed=await saved();
    assert.equal(renamed[0].name,baseline[0].name+' (학습 1)');
    assert.deepEqual(renamed.slice(1),baseline);
    await page.evaluate(()=>{
      window.realSetItem=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key==='workcraft.pipeline.v3')throw new DOMException('Full','QuotaExceededError');
        return window.realSetItem.call(this,key,value);
      };
    });
    await upload('#importDesign',['용량 오류 시험']);
    await page.locator('#dialogTitle').filter({hasText:'실패'}).waitFor();
    await page.evaluate(()=>Storage.prototype.setItem=window.realSetItem);
    await click('#dialog [data-close]');
    await click('#savedBtn');
    assert.equal(await page.locator('.saved-row').count(),2);
    assert.deepEqual(await saved(),renamed);
    await upload('#importDesign',Array.from({length:38},(_,i)=>'보존 '+i));
    await page.locator('.saved-row').nth(39).waitFor();
    const full=await saved();
    assert.deepEqual(full.slice(-2),renamed);
    await upload('#importDesign',['초과 시험']);
    await page.locator('#dialogBody').filter({hasText:'최대 40개'}).waitFor();
    await closeSaved();
    await leave();
    assert.deepEqual(await saved(),full);
    await click('#designsBtn');
    await click('#savedBtn');
    assert(await page.locator('[data-delete-design]').first().isEnabled());
    await closeSaved();
    await page.reload();
    assert.deepEqual(await saved(),full);
    await click('#tutorialBtn');
    assert.match(await lessonStatus(4),/학습 완료/);
    assert.match(await lessonStatus(1),/재시작 필요/);
    await click('[data-lesson="1"]');
    await click('#beginLesson');
    await message('카드 보관함');
    await click('#tutorialBtn');
    await click('#resetLearning');
    await click('[data-lesson="1"]');
    await message('카드 보관함');
    await page.waitForTimeout(300);
    assert.deepEqual(await learning(),{});
    await click('[data-guide=restart]');
    await click('#beginLesson');
    await message('카드 보관함');
    assert.deepEqual((await learning())[1],{complete:false,attempt:{step:1,skipped:[]}});
    await leave();
    console.log('Tutorial import, deletion, rollback, offline completion, replay and reset passed.');
    assert.deepEqual(errors,[]);
    console.log('Tutorial controls, protection, 8 lessons and viewports passed.');
  }catch(error){
    console.log(errors,await page.locator('#coach').textContent(),await page.locator('#dialogBody').innerText().catch(()=>''));
    await page.screenshot({path:'/tmp/tutorial-error.jpg'});throw error;
  }finally{await context.close();}
}

async function main() {
  llmContract();
  const temporary=await mkdtemp(join(tmpdir(),'workcraft-release-'));
  let release=0,networkUnavailable=false;
  const service=await serve(async(req,res)=>{
    if(networkUnavailable){res.writeHead(503).end();return;}
    const path=new URL(req.url,'http://test.invalid').pathname.replace(/^\/workcraft(?=\/)/,'');
    const base=['/sw.js','/precache.js'].includes(path)&&release?temporary:root;
    const file=resolve(base,'.'+(path==='/'?'/index.html':path));
    if(!file.startsWith(base+sep)){res.writeHead(404).end();return;}
    try{
      const data=await readFile(file);
      res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
      res.end(req.method==='HEAD'?undefined:data);
    }catch{res.writeHead(404).end();}
  });
  const browser=await chromium.launch({executablePath:process.env.WORKCRAFT_CHROMIUM,args:['--no-sandbox']});
  try{
    await tutorialStudio(browser,service.origin);
    await connectionFailure(browser,service.origin);
    await creativeToolbar(browser,service.origin);
    await reviewedDelivery(browser,service.origin);
    await deliveryStudio(browser,service.origin);
    await conditionalInputs(browser,service.origin);
    await presentationControls(browser,service.origin);
    await interactiveStudio(browser,service.origin);
    await runningStudio(browser,service.origin);
    const ctx=await browser.newContext({viewport:{width:1280,height:800},hasTouch:true, acceptDownloads:true});
    const page=await ctx.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto(service.origin+'/workcraft/');
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
    const manifest=await page.evaluate(async()=>({scope:(await navigator.serviceWorker.ready).scope,data:await (await fetch('./manifest.webmanifest')).json()}));
    assert(manifest.scope.endsWith('/workcraft/'));
    assert.equal(manifest.data.display,'standalone');
    await touch(page);
    for(const [width,height] of [[360,800],[390,844],[800,600],[800,1280],[1024,768],[1280,800],[1440,900],[1920,1080]]){
      await page.setViewportSize({width,height});
      const bounds=await page.locator('#boardViewport').boundingBox();
      assert(bounds.width<=width&&bounds.height>height*.4,JSON.stringify({width,height,bounds}));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    await page.setViewportSize({width:800,height:1280});
    await page.locator('#menuBtn').click();
    await page.locator('#settingsBtn').click();
    assert.equal(await page.locator('#setting_model').inputValue(),'gpt-6-luna');
    await page.locator('#setting_apiKey').fill('fixture-never-transmitted');
    await page.locator('[data-preset="moip"]').click();
    assert.equal(await page.locator('#setting_apiKey').inputValue(),'');
    assert.equal(await page.locator('#setting_model').inputValue(),'gpt-oss-120b');
    await page.locator('#dialog [data-close]').click();
    await page.locator('[data-close-drawer="toolDrawer"]').click();
    await page.locator('#runBtn').click();
    await page.locator('#cfg_text').fill('합성 업무 문서 <img src=x onerror="throw 1">');
    await page.setViewportSize({width:1280,height:800});
    assert.match(await page.locator('#cfg_text').inputValue(),/합성 업무 문서/);
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    assert.equal(await page.locator('[data-output-id]').count(),2);
    assert.equal(await page.locator('#outputViewer img[src=x]').count(),0);
    await page.locator('#previewPDF').click();
    await page.locator('#pdfFrame canvas').waitFor();
    await page.locator('[data-pdf-zoom="1"]').click();
    await page.waitForFunction(()=>document.querySelector('.pdf-page')?.textContent.includes('125%'));
    const pdfEvent=page.waitForEvent('download');
    await page.locator('#downloadStep').click();
    const pdf=await pdfEvent;
    assert.match(pdf.suggestedFilename(),/\.pdf$/);
    const bytes=await readFile(await pdf.path());
    assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    await page.locator('#outputChoices').selectOption({index:1});
    assert.equal(await page.locator('.delivery-name b').textContent(),'HWPX');
    assert.equal(await page.locator('#outputViewer').evaluate(el=>el.scrollTop),0);
    await page.locator('#outputZip').click();
    const zipEvent=page.waitForEvent('download');
    await page.locator('#confirmZipBtn').click();
    const zip=await zipEvent;
    assert.equal((await readFile(await zip.path())).subarray(0,2).toString(),'PK');
    if(await page.locator('#dialog').isVisible())await page.locator('#dialog [data-close]').last().click();
    await page.locator('#closeOutputStudio').click();
    const caches=await page.evaluate(async()=>{
      const names=await window.caches.keys();
      return (await (await window.caches.open(names.find(k=>k.includes('workcraft-shell')))).keys()).map(r=>r.url);
    });
    assert(caches.some(url=>url.endsWith('/vendor/pdfjs/legacy/build/pdf.worker.min.mjs')));
    assert(caches.every(url=>url.startsWith(service.origin+'/workcraft/')&&!url.includes('/api/')));
    await ctx.setOffline(true);
    await page.waitForFunction(()=>!navigator.onLine&&!document.querySelector('#offlineStatus').hidden);
    networkUnavailable=true;
    await page.reload();
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
    await page.locator('#runBtn').click();
    assert.equal(await page.locator('#continueRun').isEnabled(),false);
    await page.locator('#cfg_text').fill('오프라인 문서');
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    await page.locator('#previewPDF').click();
    await page.locator('#pdfFrame canvas').waitFor();
    await page.locator('#closeOutputStudio').click();
    networkUnavailable=false;
    await ctx.setOffline(false);
    await writeFile(join(temporary,'sw.js'),await readFile(join(root,'sw.js'),'utf8'));
    const precache=await readFile(join(root,'precache.js'),'utf8');
    await writeFile(join(temporary,'precache.js'),precache.replace(/WC_RELEASE = "([^"]+)"/,'WC_RELEASE = "$1-test"'));
    release++;
    await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update();});
    await page.locator('#pwaUpdate').waitFor();
    await page.locator('#pwaApply').click();
    assert.match(await page.locator('#pwaUpdateMessage').textContent(),/원문이나 결과/);
    await page.reload();
    await page.locator('#pwaUpdate').waitFor();
    await Promise.all([page.waitForEvent('load'),page.locator('#pwaApply').click()]).catch(async error=>{
      const message=await page.locator('#pwaUpdateMessage').textContent();
      throw Error(message,{cause:error});
    });
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.state),'activated');
    networkUnavailable=true;
    await localPDFInput(page);
    networkUnavailable=false;
    assert.deepEqual(errors,[]);
    console.log('Synthetic renderer measurements:',JSON.stringify(await boardLoad(page)));
    console.log('Touch, history, eight viewports, output, offline PDF, scope and update checks passed.');
    console.log('Built-in designs executed with mock LLM:',await recipeRuns(page));
  }finally{
    await browser.close();
    service.server.close();
    await rm(temporary,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
