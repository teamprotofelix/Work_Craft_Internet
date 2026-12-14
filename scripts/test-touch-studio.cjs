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
