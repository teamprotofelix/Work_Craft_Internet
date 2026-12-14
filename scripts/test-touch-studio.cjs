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
  await page.locator('#dialog [data-card-action="open"]').waitFor();
  await send('touchEnd');
  await page.locator('#dialog [data-close]').click();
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

async function localPDFInput(page) {
  await page.locator('#toolsBtn').click();
  await page.locator('[data-tool-tab="designs"]').click();
  await page.locator('[data-recipe="patent"]').click();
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
    await page.locator('#offlineStatus').waitFor();
    await page.locator('#cfg_text').fill('심사품질 분기를 건너뛰는 로컬 업무');
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    assert.match(await page.locator('#outputChoices').textContent(),/로컬 전용/);
    assert.equal(sent.length,0);
    await context.setOffline(false);

    await open(plan('llm_compare'));
    await context.setOffline(true);
    await page.locator('#offlineStatus').waitFor();
    await page.locator('#cfg_text').fill('오프라인 로컬 업무');
    assert.equal(await page.locator('#continueRun').isEnabled(),true);
    assert.match(await page.locator('#inputChoices').textContent(),/경로 진입 시 확인/);
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    assert.match(await page.locator('#outputChoices').textContent(),/로컬 전용/);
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
    await context.setOffline(false);
    await page.locator('#offlineStatus').waitFor({state:'hidden'});
    await page.locator('#runBtn').click();
    await page.locator('#continueRun').click();
    await page.waitForFunction(()=>document.querySelector('#vaultList [data-run-status="failed"]')?.textContent.includes('OpenAI 직접 연결'));
    await expectFailure(/OpenAI 직접 연결/);

    await open(plan('txt_bundle'));
    await page.locator('#cfg_text').fill('로컬 업무');
    await page.locator('#continueRun').click();
    await page.locator('#outputStudio').waitFor();
    assert.match(await page.locator('#outputChoices').textContent(),/로컬 전용/);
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
    await conditionalInputs(browser,service.origin);
    await presentationControls(browser,service.origin);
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
    for(const [width,height] of [[360,800],[800,1280],[1280,800],[1024,1366],[1366,1024],[1920,1080]]){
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
    await page.locator('#offlineStatus').waitFor();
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
    console.log('Touch, history, six viewports, output, offline PDF, scope and update checks passed.');
    console.log('Built-in designs executed with mock LLM:',await recipeRuns(page));
  }finally{
    await browser.close();
    service.server.close();
    await rm(temporary,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
