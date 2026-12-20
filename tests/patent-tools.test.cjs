const test=require('node:test'),assert=require('node:assert/strict');
const wc=require('../data'),engine=require('../engine');
require('../documents');require('../patent-tools');
const text='청구항 1\n센서; 제어기\n청구항 2\n제1항에 있어서, 장치';
function recipe(id){
 const n=wc.cloneNodes(wc.recipes.find(r=>r.id===id).steps);
 n[0].config.text=text;
 return n;
}
test('variables restore, merge and stay within one run',async()=>{
 const result=await engine.execute(recipe('restore_original'),{confirm:()=>true});
 assert.equal(result.result.text,text);
 assert.match((await engine.execute(recipe('combined_parts'))).result.text,/구성 후보/);
 const n=recipe('restore_original');n.splice(1,3);
 await assert.rejects(engine.execute(n),/먼저/);
});
test('chart includes source line and unmatched components',async()=>{
 const n=recipe('citation_chart');n[2].config.referenceText='온도 측정\n센서 제어기';
 const r=(await engine.execute(n)).result;
 assert.match(r.text,/센서\t2/);
 assert.match(r.text,/일치 어휘 없음/);
 assert.equal(r.type,'xlsx');
});
test('claim changes are aligned by number',async()=>{
 const n=recipe('amendment_table');n[1].config.referenceText='청구항 1 안테나\n청구항 3 장치';
 const r=(await engine.execute(n)).result;
 for(const v of ['신규','수정','삭제'])assert(r.text.includes(v));
});
test('xlsx stores formula-like cells as text',async()=>{
 const r=await WCPatent.run('out_excel',{text:'=1+1\t<값>'},{});
 const xml=new TextDecoder().decode(await (await WCDocuments.inspectZip(r.blob)).read('xl/worksheets/sheet1.xml'));
 assert(!xml.includes('<f>'));assert.match(xml,/&lt;값&gt;/);
});
test('ZIP keeps evidence and collection log together',async()=>{
 const r=await WCPatent.run('out_bundle',{text:'확인',files:[['case.pdf',new Blob(['%PDF-'])]],warnings:['누락']},{});
 const zip=await WCDocuments.inspectZip(r.blob);
 assert(zip.entries.has('case.pdf'));
 assert.match(new TextDecoder().decode(await zip.read('수집목록.txt')),/누락/);
});
