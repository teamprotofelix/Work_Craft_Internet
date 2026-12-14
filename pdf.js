/* Self-contained PDF writer: A4 raster appearance + selectable Unicode text layer.
   PDF extraction: verified own text layers, local Poppler, or bundled PDF.js. */
window.WCPDF = (()=>{
const enc = new TextEncoder();
const checkAbort=signal=>{if(signal?.aborted)throw new DOMException('사용자가 PDF 처리를 중단했습니다.','AbortError');};
const checkedText=text=>{if(text.length>500000)throw Object.assign(Error('PDF 텍스트 추출 한도는 500,000자입니다.'),{code:'PDF_LIMIT'});return text;};
const bytes=s=>enc.encode(s), dec=new TextDecoder('latin1');
const hex=s=>Array.from(s.split(''),c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('').toUpperCase();
const fromHex=s=>{let a='';for(let i=0;i+3<s.length;i+=4)a+=String.fromCharCode(parseInt(s.slice(i,i+4),16));return a;};
function wrap(text,ctx,max){const result=[];for(const line of text.replace(/\r/g,'').replace(/\t/g,'    ').split('\n')){let part='';for(const c of line){if(part&&ctx.measureText(part+c).width>max){result.push(part);part='';}part+=c;}result.push(part);}return result;}
async function create(text,{signal}={}){
 checkAbort(signal);
 if(typeof text!=='string'||!text.trim())throw Error('PDF로 만들 텍스트가 비어 있습니다.');
 if(text.length>150000)throw Error('PDF 출력 한도는 150,000자입니다. TXT 출력으로 바꾸세요.');
 const appVersion=window.WORKCRAFT_VERSION;
 const canvas=document.createElement('canvas');canvas.width=1240;canvas.height=1754;const ctx=canvas.getContext('2d');
 ctx.font='27px "Malgun Gothic", "Noto Sans CJK KR", sans-serif';const lines=wrap(text,ctx,1100),per=43;
 if(lines.length>150*per)throw Error('PDF 출력 한도는 150페이지입니다. 문서를 나누거나 TXT로 출력하세요.');
 const objs=[null,null,null,null];const pages=[];
 const add=x=>{objs.push(x);return objs.length-1;};
 const font=add(bytes('<< /Type /Font /Subtype /Type0 /BaseFont /HYSMyeongJo-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [ << /Type /Font /Subtype /CIDFontType2 /BaseFont /HYSMyeongJo-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /DW 1000 /FontDescriptor << /Type /FontDescriptor /FontName /HYSMyeongJo-Medium /Flags 6 /FontBBox [0 -148 1001 880] /Ascent 752 /Descent -271 /CapHeight 737 /StemV 58 >> >> ] >>'));
 const stream=(dict,body)=>[bytes(`<< ${dict} /Length ${body.length} >>\nstream\n`),body,bytes('\nendstream')];
 for(let start=0;start<lines.length;start+=per){
  checkAbort(signal);
  let rows=lines.slice(start,start+per);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1240,1754);ctx.fillStyle='#192c3a';ctx.font='bold 27px "Malgun Gothic", "Noto Sans CJK KR", sans-serif';ctx.fillText('WorkCraft · 업무 문서',70,75);ctx.fillStyle='#c8d4db';ctx.fillRect(70,100,1100,2);ctx.font='27px "Malgun Gothic", "Noto Sans CJK KR", sans-serif';ctx.fillStyle='#14232c';rows.forEach((line,i)=>ctx.fillText(line,70,145+i*34));ctx.font='20px sans-serif';ctx.fillStyle='#677985';ctx.fillText(`WorkCraft v${appVersion} / ${pages.length+1}`,70,1690);
  const raw=atob(canvas.toDataURL('image/jpeg',.88).split(',')[1]);const jpg=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const im=add(stream('/Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',jpg));
  // Actual glyph codes, invisible because the image supplies appearance. No sidecar text used.
  const body=bytes('q 595 0 0 842 0 0 cm /Im0 Do Q\nBT /F1 12.95 Tf 3 Tr\n'+rows.map((line,i)=>`/Span << /ActualText <FEFF${hex(line)}> >> BDC\n${Math.min(100,Math.floor(100*520/Math.max(1,line.length*12.95)))} Tz\n1 0 0 1 34 ${772-i*16.32} Tm <${hex(line)}> Tj\nEMC`).join('\n')+'\nET');
  const co=add(stream('',body));const pg=add(bytes(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${im} 0 R >> /Font << /F1 ${font} 0 R >> >> /Contents ${co} 0 R >>`));pages.push(pg);
  await new Promise(r=>setTimeout(r,0));
 }
 checkAbort(signal);
 objs[1]=bytes('<< /Type /Catalog /Pages 2 0 R >>');objs[2]=bytes(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(x=>x+' 0 R').join(' ')}] >>`);
 objs[3]=bytes(`<< /Producer (WorkCraft PDF v${appVersion}) /Creator (WorkCraft Pipeline) >>`);
 // The marker identifies the internal PDF text format, independently of the app version.
 const chunks=[bytes('%PDF-1.4\n%WorkCraft PDF v3\n')],offsets=[0];let size=chunks[0].length;function push(b){chunks.push(b);size+=b.length;}
 for(let i=1;i<objs.length;i++){offsets[i]=size;push(bytes(`${i} 0 obj\n`));for(const b of Array.isArray(objs[i])?objs[i]:[objs[i]])push(b);push(bytes('\nendobj\n'));}
 const xref=size;push(bytes(`xref\n0 ${objs.length}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`));return new Blob(chunks,{type:'application/pdf'});
}
const PDFJS_VERSION='6.5.438';
const LIMITS=Object.freeze({bytes:15*1024*1024,pages:500,textChars:500000,timeoutMs:25000});
const scriptURL=typeof document!=='undefined'?(document.currentScript?.src||document.baseURI):'';
const pdfError=(code,message,extraction)=>Object.assign(new Error(message),{code,...(extraction?{extraction}:{} )});
const env=()=>typeof location==='undefined'?{protocol:'file:',hostname:'',href:'file:///'}:location;
const bundledBase=()=>new URL('./vendor/pdfjs/',scriptURL||env().href).href;
function requested(total,selection){
 if(!Number.isSafeInteger(total)||total<1)throw pdfError('PDF_INVALID','PDF의 전체 페이지 수를 확인하지 못했습니다. 원본 파일을 확인하세요.');
 if(total>LIMITS.pages)throw pdfError('PDF_LIMIT','PDF 추출은 최대 500페이지입니다. 파일을 나누어 입력하세요.');
 if(selection===undefined)return Array.from({length:total},(_,i)=>i+1);
 if(!Array.isArray(selection)||!selection.length||selection.some(x=>!Number.isSafeInteger(x)||x<1||x>total))throw pdfError('PDF_RANGE','요청 페이지 범위가 PDF의 전체 페이지 수와 맞지 않습니다.');
 return [...new Set(selection)].sort((a,b)=>a-b);
}
function summarize(pages,total,selection,engine,engineVersion){
 const wanted=requested(total,selection),included=new Set(wanted),review=pages.filter(x=>x.status!=='text-found').map(x=>x.pageNumber);
 const text=checkedText(pages.map(x=>x.text).join('\n\n'));
 const warnings=['PDF의 그림·수식·표 배치와 읽기 순서는 텍스트만으로 보존되지 않을 수 있습니다. 원문과 추출 결과를 함께 확인하세요.'];
 for(const page of pages)warnings.push(...page.warnings);
 const excluded=Array.from({length:total},(_,i)=>i+1).filter(x=>!included.has(x));
 if(excluded.length)warnings.push('사용자가 제외한 페이지: '+excluded.join(', ')+'. 해당 페이지는 읽지 않았습니다.');
 const result={text,engine,engineVersion,pages,coverage:{scope:selection===undefined?'all':'selected',requestedPages:wanted,processedPages:pages.filter(x=>x.status!=='extraction-error').map(x=>x.pageNumber),excludedPages:excluded,totalPages:total,pagesWithText:pages.filter(x=>x.status==='text-found').length,pagesNeedingReview:review,status:review.length?'review-required':'checked'},warnings:[...new Set(warnings)],complete:review.length===0};
 if(!text.trim())throw pdfError('PDF_NO_TEXT','요청한 모든 페이지에서 텍스트가 검출되지 않았습니다. 빈 페이지·그림·스캔 여부를 원문에서 확인하세요. OCR은 지원하지 않습니다.',result);
 return result;
}
function pageRecord(pageNumber,text,status){
 const found=!!text.trim();status=status||(found?'text-found':'no-text-found');
 return {pageNumber,text,textChars:text.length,status,warnings:status==='text-found'?[]:[status==='extraction-error'?`${pageNumber}쪽 텍스트 추출 오류: 이 페이지는 후속 처리에 포함되지 않습니다. 원문을 확인하세요.`:`${pageNumber}쪽 텍스트 미검출·확인 필요: 빈 페이지 또는 그림·스캔 여부는 확정할 수 없습니다. OCR은 실행하지 않았습니다.`]};
}
async function readBytes(blob,signal){
 checkAbort(signal);
 if(typeof WCDocuments!=='undefined'&&WCDocuments.readArrayBuffer)return WCDocuments.readArrayBuffer(blob,{signal});
 if(typeof FileReader!=='undefined')return new Promise((resolve,reject)=>{
  const reader=new FileReader();const cleanup=()=>signal?.removeEventListener('abort',abort);const abort=()=>reader.abort();
  reader.onload=()=>{cleanup();resolve(reader.result);};reader.onerror=()=>{cleanup();reject(pdfError('PDF_READ','PDF 파일을 읽지 못했습니다. 다시 선택하세요.'));};reader.onabort=()=>{cleanup();reject(new DOMException('사용자가 PDF 처리를 중단했습니다.','AbortError'));};
  signal?.addEventListener('abort',abort,{once:true});reader.readAsArrayBuffer(blob);if(signal?.aborted)abort();
 });
 if(blob.stream){
  const reader=blob.stream().getReader(),chunks=[];let size=0;
  const abort=()=>reader.cancel().catch(()=>{});signal?.addEventListener('abort',abort,{once:true});
  try{while(true){checkAbort(signal);const next=await reader.read();checkAbort(signal);if(next.done)break;size+=next.value.length;if(size>LIMITS.bytes)throw pdfError('PDF_LIMIT','PDF 입력 한도는 15MB입니다.');chunks.push(next.value);}const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}return bytes.buffer;}
  finally{signal?.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 const buffer=await blob.arrayBuffer();checkAbort(signal);return buffer;
}
function ownPDF(src,selection){
 // A marker alone is not a PDF: validate the writer's xref/object/page structure.
 const tail=/startxref\s+(\d+)\s+%%EOF\s*$/.exec(src),at=Number(tail?.[1]);
 if(!tail||!src.slice(at).startsWith('xref\n'))throw pdfError('PDF_INVALID','WorkCraft PDF의 구조가 손상되었습니다. 원본 PDF를 다시 선택하세요.');
 const xref=/^xref\n0 (\d+)\n([\s\S]*?)trailer\s+/.exec(src.slice(at));
 if(!xref)throw pdfError('PDF_INVALID','PDF의 교차참조 표를 읽지 못했습니다.');
 const records=xref[2].trimEnd().split(/\r?\n/);if(records.length!==Number(xref[1]))throw pdfError('PDF_INVALID','PDF의 교차참조 표가 손상되었습니다.');
 const objects=new Map();
 for(let i=1;i<records.length;i++){const entry=/^(\d{10}) 00000 n\s*$/.exec(records[i]);if(!entry)throw pdfError('PDF_INVALID','PDF의 객체 참조가 손상되었습니다.');const start=Number(entry[1]),end=i+1<records.length?Number(records[i+1].slice(0,10)):at;if(start>=end||end>at||!src.slice(start).startsWith(i+' 0 obj\n'))throw pdfError('PDF_INVALID','PDF의 객체 위치가 올바르지 않습니다.');objects.set(i,src.slice(start,end));}
 const root=objects.get(2)||'',count=/\/Count (\d+)/.exec(root),kids=/\/Kids \[([^\]]*)\]/.exec(root);
 if(!count||!kids)throw pdfError('PDF_INVALID','PDF의 페이지 목록을 읽지 못했습니다.');
 const refs=[...kids[1].matchAll(/(\d+) 0 R/g)].map(x=>Number(x[1])),total=Number(count[1]);if(refs.length!==total)throw pdfError('PDF_INVALID','PDF의 페이지 수와 목록이 일치하지 않습니다.');
 const wanted=requested(total,selection),pages=[];
 for(const number of wanted){const page=objects.get(refs[number-1])||'',content=/\/Contents (\d+) 0 R/.exec(page),body=objects.get(Number(content?.[1]));if(!content||!body)throw pdfError('PDF_INVALID','PDF 페이지의 본문 객체가 없습니다.');const rows=[...body.matchAll(/1 0 0 1 34 [\d.]+ Tm <([0-9A-F]*)> Tj/g)].map(m=>fromHex(m[1]));pages.push(pageRecord(number,rows.join('\n')));}
 return summarize(pages,total,selection,'WorkCraft 내장 PDF 텍스트 레이어','v'+(/^%PDF-1.4\n%WorkCraft PDF v([23])\n/.exec(src)?.[1]||'3'));
}
async function localStatus(signal){
 if(!/^https?:$/.test(env().protocol)||!['127.0.0.1','localhost'].includes(env().hostname))return null;
 try{const response=await fetch(new URL('/api/pdf-status',env().href).href,{signal,cache:'no-store',credentials:'same-origin',redirect:'error'});if(!response.ok)return null;const data=await response.json();checkAbort(signal);return data;}
 catch(e){checkAbort(signal);return null;}
}
let libraryPromise;
async function library(base,signal){
 checkAbort(signal);
 if(!libraryPromise||libraryPromise.base!==base){const promise=import(base+'legacy/build/pdf.min.mjs');libraryPromise={base,promise};promise.catch(()=>{if(libraryPromise?.promise===promise)libraryPromise=null;});}
 const lib=await libraryPromise.promise;checkAbort(signal);
 if(lib.version!==PDFJS_VERSION)throw pdfError('PDF_ENV','PDF.js 본체와 고정 버전이 일치하지 않습니다. 앱의 vendor 폴더를 다시 설치하세요.');
 lib.GlobalWorkerOptions.workerSrc=base+'legacy/build/pdf.worker.min.mjs';return lib;
}
async function pdfjsBase(allowNet,signal){
 const base=bundledBase();
 try{const response=await fetch(base+'manifest.json',{signal,cache:'no-store',redirect:'error'});if(response.ok){const manifest=await response.json();if(manifest.version===PDFJS_VERSION&&manifest.build==='legacy')return base;}}
 catch(e){checkAbort(signal);}
 if(allowNet)return 'https://cdn.jsdelivr.net/npm/pdfjs-dist@'+PDFJS_VERSION+'/';
 throw pdfError('PDF_ENV','일반 PDF 처리기가 준비되지 않았습니다. 앱과 함께 제공된 vendor/pdfjs 폴더를 확인하거나 로컬 실행기를 시작하세요. 외부 서버로 PDF를 보내지 않았습니다.');
}
async function readiness({allowNet=false,signal}={}){
 checkAbort(signal);const mode=env().protocol==='file:'?'file':['localhost','127.0.0.1'].includes(env().hostname)?'local':'http';
 if(mode==='file')return {ready:false,available:false,mode,engine:'',version:'',message:'file://에서는 일반 PDF 처리기를 불러올 수 없습니다. 로컬 실행기(node serve.cjs) 또는 HTTP 주소로 열어 주세요. WorkCraft 생성 PDF의 내장 텍스트는 별도로 읽을 수 있습니다.'};
 const local=await localStatus(signal);if(local?.available)return {ready:true,available:true,mode,engine:'로컬 Poppler',version:local.version,message:'로컬 Poppler 준비됨 · PDF 내용은 이 PC에서 처리합니다.'};
 try{const base=await pdfjsBase(allowNet,signal);await library(base,signal);const response=await fetch(base+'legacy/build/pdf.worker.min.mjs',{method:'HEAD',signal,redirect:'error'});if(!response.ok||typeof Worker==='undefined')throw Error('worker unavailable');return {ready:true,available:true,mode,engine:'PDF.js',version:PDFJS_VERSION,message:'PDF.js '+PDFJS_VERSION+' 준비됨 · 브라우저에서 처리합니다.'};}
 catch(e){checkAbort(signal);return {ready:false,available:false,mode,engine:'',version:'',message:e.code==='PDF_ENV'?e.message:'이 브라우저에서 PDF.js를 준비하지 못했습니다. 최신 Chrome/Edge 또는 로컬 실행기를 사용하세요.'};}
}
async function extractDocument(blob,{allowNet=false,signal,pages:selection,processor='auto'}={}){
 checkAbort(signal);if(!blob||!Number.isFinite(blob.size)||blob.size===0)throw pdfError('PDF_EMPTY','PDF 파일이 비어 있습니다. 내용이 있는 PDF를 선택하세요.');
 if(blob.size>LIMITS.bytes)throw pdfError('PDF_LIMIT','PDF 입력 한도는 15MB입니다.');
 if(!['auto','pdfjs','poppler'].includes(processor))throw pdfError('PDF_OPTIONS','지원하지 않는 PDF 처리기입니다.');
 const buf=await readBytes(blob,signal),src=dec.decode(buf);checkAbort(signal);
 if(!src.startsWith('%PDF-'))throw pdfError('PDF_INVALID','유효한 PDF 파일이 아닙니다. 확장자만 바꾼 파일은 읽을 수 없습니다.');
 if(/^%PDF-1.4\n%WorkCraft PDF v[23]\n/.test(src)&&processor==='auto')return ownPDF(src,selection);
 if(!/startxref\s+\d+\s+%%EOF\s*$/.test(src))throw pdfError('PDF_INVALID','PDF 구조가 손상되었거나 파일 다운로드가 끝나지 않았습니다. 원본 PDF를 다시 선택하세요.');
 const local=processor==='pdfjs'?null:await localStatus(signal);
 if(local?.available||processor==='poppler'){
  if(!local?.available)throw pdfError('PDF_ENV','로컬 Poppler가 준비되지 않았습니다. pdfinfo와 pdftotext 설치를 확인하세요.');
  const headers={'Content-Type':'application/pdf'};if(selection!==undefined)headers['X-WorkCraft-Pages']=JSON.stringify(selection);
  const res=await fetch(new URL('/api/pdf-text',env().href).href,{method:'POST',headers,body:blob,signal,redirect:'error',credentials:'same-origin'});const value=await res.json();checkAbort(signal);
  if(!res.ok)throw pdfError(value.code||'PDF_INVALID',value.error||'PDF를 읽지 못했습니다. 원본과 처리 범위를 확인하세요.',value.extraction);
  if(!value.coverage||!Array.isArray(value.pages))throw pdfError('PDF_ENV','로컬 PDF 처리기의 계약이 앱 버전과 다릅니다. 로컬 실행기를 다시 시작하세요.');
  checkedText(value.text);return value;
 }
 if(env().protocol==='file:')throw pdfError('PDF_ENV',(await readiness({signal})).message);
 const base=await pdfjsBase(allowNet,signal);let task,timer,timedOut=false;
 try{
  const lib=await library(base,signal);checkAbort(signal);
  task=lib.getDocument({data:new Uint8Array(buf),cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',isEvalSupported:false,enableScripting:false,enableXfa:false,useWasm:false,useSystemFonts:false,stopAtErrors:true});
  const abort=()=>{task.destroy().catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>{timedOut=true;abort();},LIMITS.timeoutMs);
  try{
   const pdf=await task.promise;checkAbort(signal);const wanted=requested(pdf.numPages,selection),records=[];let textLength=0;
   for(const number of wanted){
    checkAbort(signal);if(timedOut)throw pdfError('PDF_TIMEOUT','PDF 처리 제한시간을 초과했습니다. 파일을 나누어 다시 선택하세요.');let page;
    try{page=await pdf.getPage(number);const content=await page.getTextContent();checkAbort(signal);const text=content.items.filter(x=>typeof x.str==='string').map(x=>x.str+(x.hasEOL?'\n':' ')).join('').trim();textLength+=text.length+(records.length?2:0);if(textLength>LIMITS.textChars)throw pdfError('PDF_LIMIT','PDF 텍스트 추출 한도는 500,000자입니다. 파일을 나누어 입력하세요.');records.push(pageRecord(number,text));}
    catch(e){checkAbort(signal);if(timedOut||e.code==='PDF_LIMIT')throw e;records.push(pageRecord(number,'','extraction-error'));}
    finally{page?.cleanup();}
   }
   checkAbort(signal);if(timedOut)throw pdfError('PDF_TIMEOUT','PDF 처리 제한시간을 초과했습니다.');return summarize(records,pdf.numPages,selection,'PDF.js',PDFJS_VERSION);
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);await task.destroy().catch(()=>{});}
 }catch(e){
  checkAbort(signal);if(timedOut)throw pdfError('PDF_TIMEOUT','PDF 처리 제한시간을 초과했습니다. 파일을 나누어 다시 선택하세요.');if(e.code)throw e;
  if(e.name==='PasswordException')throw pdfError('PDF_PASSWORD','암호로 보호된 PDF입니다. 비밀번호를 해제한 사본을 선택하세요.');
  if(e.name==='InvalidPDFException')throw pdfError('PDF_INVALID','손상되었거나 지원하지 않는 PDF 구조입니다. 원본 파일을 확인하세요.');
  throw pdfError('PDF_READ','PDF 추출에 실패했습니다. 원본 구조와 PDF.js 자원·브라우저 지원을 확인하세요.');
 }
}
async function preview(blob,signal){
 const base=await pdfjsBase(false,signal);
 const lib=await library(base,signal);
 const bytes=await readBytes(blob,signal);
 checkAbort(signal);
 const task=lib.getDocument({data:new Uint8Array(bytes),cMapUrl:base+'cmaps/',cMapPacked:true,
  standardFontDataUrl:base+'standard_fonts/',isEvalSupported:false,enableScripting:false,
  enableXfa:false,useWasm:false,useSystemFonts:false,maxImageSize:16000000});
 const destroy=()=>{task.destroy().catch(()=>{});};
 signal.addEventListener('abort',destroy,{once:true});
 try{return await task.promise;}
 catch(error){signal.removeEventListener('abort',destroy);destroy();throw error;}
}
async function extract(blob,options={}){
 checkAbort(options.signal);const controller=new AbortController();let timedOut=false,timer;
 const forward=()=>controller.abort();options.signal?.addEventListener('abort',forward,{once:true});
 const stopped=new Promise((resolve,reject)=>{controller.signal.addEventListener('abort',()=>reject(timedOut?pdfError('PDF_TIMEOUT','PDF 처리 제한시간을 초과했습니다. 파일을 나누어 다시 선택하세요.'):new DOMException('사용자가 PDF 처리를 중단했습니다.','AbortError')),{once:true});});
 timer=setTimeout(()=>{timedOut=true;controller.abort();},LIMITS.timeoutMs);
 try{return await Promise.race([extractDocument(blob,{...options,signal:controller.signal}),stopped]);}
 finally{clearTimeout(timer);options.signal?.removeEventListener('abort',forward);controller.abort();}
}
return {create,extract,readiness,preview,version:PDFJS_VERSION,LIMITS};})();
