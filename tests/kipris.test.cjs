// Run with node --test tests/kipris.test.cjs (Node 22+, Python 3).
const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const WC=require('../data.js'),engine=require('../engine.js'),design=require('../designs.js');
require('../kipris.js');
const kp=global.WCKipris,id='1020240000001',diag='1126110000001';
const recipe=name=>WC.cloneNodes(WC.recipes.find(r=>r.id===name).steps);

// Translate fixture XML to the tiny DOM subset used by the adapter.
class Xml {
  constructor([tag,value,children],parent){
    this.tag=tag;
    this.textContent=value||'';
    this.parentElement=parent;
    this.children=children.map(c=>new Xml(c,this));
  }
  getElementsByTagNameNS(ns,tag){
    return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.getElementsByTagNameNS(ns,tag)]);
  }
}
global.DOMParser=class{
  parseFromString(s){
    return new Xml(JSON.parse(execFileSync('python3',['-c',
      'import json,sys,xml.etree.ElementTree as E\ndef tree(n): return [n.tag,n.text,list(map(tree,n))]\nprint(json.dumps(tree(E.fromstring(sys.stdin.read()))))'
    ],{input:s})));
  }
};
global.location={origin:'https://example.org'};
global.Option=class{};
let answers=[];
global.document={body:{append(){}},createElement(tag){
  return {append(){},add(){},setAttribute(){},close(){},remove(){},reset(){},
    value:['select','input'].includes(tag)?answers.shift():'',
    showModal(){queueMicrotask(()=>this.form.onsubmit({preventDefault(){}}));},
    ...(tag==='dialog'?{append(form){this.form=form;}}:{})
  };
}};
const row=fields=>'<item>'+Object.entries(fields).map(([k,v])=>'<'+k+'>'+v+'</'+k+'>').join('')+'</item>';
const result=s=>'<response><resultCode>00</resultCode>'+s+'</response>';
const rows=items=>kp.parse(result(items.map(row).join('')),id).children.slice(1);

test('every recipe validates and product survives design export without source data',()=>{
  for(const r of WC.recipes)assert.deepEqual(engine.validate(recipe(r.id)),[],r.id);
  const nodes=recipe('kp_re');
  nodes[0].config.text=id;
  nodes[1].config.key='secret';
  const safe=design.sanitizeNodes(nodes);
  assert.deepEqual(safe[1].config,{product:'re'});
  assert(!JSON.stringify(safe).includes(id));
  assert(WC.byId.quality_rejection.rules.includes('RD-07'));
  assert(engine.validate(WC.cloneNodes(['in_keyboard','kp_download','out_pdf'])).length);
});
test('lookup is exact and rejects ambiguous mappings',()=>{
  const csv='진단번호,출원번호\n11-2611-0000001,10-2024-0000001';
  assert.equal(kp.lookup(diag,csv),id);
  assert.throws(()=>kp.lookup(diag,csv+'\n'+diag+',2020240000001'));
  assert.throws(()=>kp.lookup('1126110000002',csv));
});
test('bad hosts, errors, DTD and unrelated records fail closed',()=>{
  for(const u of ['https://example.com/pdf','https://user@plus.kipris.or.kr/a','javascript:alert(1)',''])assert.throws(()=>kp.pdfURL(u));
  assert.equal(kp.pdfURL('http://plus.kipris.or.kr/a'),'https://plus.kipris.or.kr/a');
  for(const xml of ['<!DOCTYPE x><x/>','<r><resultCode>101</resultCode></r>',result(row({applicationNumber:'1020240000002'}))])assert.throws(()=>kp.parse(xml,id));
});
test('reconstruction keeps unchanged claims, applies edits/deletions and excludes later changes',()=>{
  const order=rows([1,2,3].map(n=>({receiptSendSerialNumber:n,receiptSendDate:'20240'+n+'01'})));
  const changes=rows([[1,1,'신규','A'],[1,2,'신규','B'],[1,3,'신규','C'],[2,1,'수정','D'],[2,2,'삭제',''],[3,3,'수정','E']].map(([receiptSendSerialNumber,petitionclauseNumber,changeTypeName,petitionclause])=>({receiptSendSerialNumber,petitionclauseNumber,changeTypeName,petitionclause})));
  const t=kp.reconstruct(order,changes,'20240220');
  assert.match(t,/제1항\nD\n\n제3항\nC$/);
  assert.throws(()=>kp.reconstruct(order,changes,'20240201'));
  assert.throws(()=>kp.reconstruct(order,changes.slice(0,3),'20240220'));
  assert.throws(()=>kp.reconstruct(order,[...changes,changes[0]],'20240220'));
});
test('full recipe selects second PDF, strips signed links, rejects invalid PDF',async()=>{
  const requests=[];
  let body='%PDF-1.4\nfixture\n%%EOF';
  global.fetch=async(url,opts)=>{
    requests.push(url);
    assert.equal(opts.redirect,'error');
    if(url.includes('pdfInfoV2'))return new Response(result([1,2].map(n=>row({applicationNumber:id,sendNumber:n,filePath:'http://plus.kipris.or.kr/'+n+'?signature=private'})).join('')));
    return new Response(body);
  };
  const nodes=recipe('kp_pdf');
  nodes[0].config.text=id;
  answers=['op','fake-key','1'];
  const r=await engine.execute(nodes);
  assert.equal(r.outputs.length,1);
  assert.equal(await r.result.blob.text(),body);
  assert.match(requests[0],/accessKey=fake-key/);
  assert.equal(requests[1],'https://plus.kipris.or.kr/2?signature=private');
  assert.doesNotMatch(JSON.stringify(r),/fake-key|signature=private/);
  answers=['op','fake-key','1'];
  body='<html>expired</html>';
  await assert.rejects(engine.execute(nodes),/PDF/);
});
test('pagination, empty results and repeated page',async()=>{
  const nodes=recipe('kp_history');
  nodes[0].config.text=id;
  const page=n=>new Response(result('<totalCount>2</totalCount>'+row({documentNumber:n,documentDate:'20240411',documentTitle:'문서'+n})));
  answers=['key','key','key'];
  global.fetch=async url=>page(url.includes('pageNo=2')?2:1);
  assert.match((await engine.execute(nodes)).result.text,/문서1\n.*문서2/);
  global.fetch=async()=>page(1);
  await assert.rejects(engine.execute(nodes),/반복/);
  global.fetch=async()=>new Response(result(''));
  await assert.rejects(engine.execute(nodes),/없습니다/);
});
test('gazette uses ServiceKey and extracted text must match the case',async()=>{
  const nodes=recipe('kp_ann').slice(0,4);
  nodes.push(WC.createNode('out_screen'));
  nodes[0].config.text=id;
  answers=['fake-key','0','fake-key','0'];
  let request;
  global.fetch=async url=>{
    if(url.includes('getAnnFullTextInfoSearch')){
      request=url;
      return new Response(result(row({path:'/pdf'})));
    }
    return new Response('%PDF-1.4\nfixture\n%%EOF');
  };
  let text='다른 사건';
  global.WCSources={extract:async file=>({sourceId:'fixture',sourceKind:'user-file',text,complete:true,displayName:file.name})};
  await assert.rejects(engine.execute(nodes),/출원번호/);
  assert.match(request,/ServiceKey=fake-key/);
  text='10-2024-0000001 등록공보';
  const output=await engine.execute(nodes);
  assert.equal(output.result.evidence[0].text,text);
});
test('invalid number or cancellation before approval never makes a request',async()=>{
  global.fetch=()=>assert.fail('unexpected network call');
  await assert.rejects(kp.run('kp_history',{text:'bad'},{}),/출원/);
  await assert.rejects(kp.run('kp_history',{text:id},{},AbortSignal.abort()),{name:'AbortError'});
});
test('claim text uses the REST accessKey operation, not the gazette PDF endpoint',async()=>{
  const nodes=recipe('kp_claims');
  nodes[0].config.text=id;
  answers=['fake-key'];
  let url;
  global.fetch=async href=>{
    url=new URL(href);
    return new Response(result(row({claim:'청구항 본문'})));
  };
  assert.match((await engine.execute(nodes)).result.text,/청구항 본문/);
  assert.equal(url.pathname,'/openapi/rest/patUtiModInfoSearchSevice/patentClaimInfo');
  assert.equal(url.searchParams.get('accessKey'),'fake-key');
  assert(!url.searchParams.has('ServiceKey'));
});
