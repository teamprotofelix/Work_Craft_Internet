/* Session-only extraction cache. Contains document text, never persisted or approvals. */
(function(root){
  'use strict';
  const MAX_FILE_BYTES=15*1024*1024,MAX_CACHE_BYTES=24*1024*1024,MAX_ENTRIES=12;
  const cache=new Map();let cacheBytes=0;
  const abort=signal=>{if(signal?.aborted)throw new DOMException('문서 읽기를 중단했습니다.','AbortError');};
  const copy=value=>JSON.parse(JSON.stringify(value));
  async function readBytes(blob,signal){
    abort(signal);
    if(root.WCDocuments?.readArrayBuffer)return root.WCDocuments.readArrayBuffer(blob,{signal,maxBytes:MAX_FILE_BYTES});
    if(typeof FileReader!=='undefined')return new Promise((resolve,reject)=>{
      const reader=new FileReader(),cancel=()=>reader.abort();
      const done=(fn,value)=>{signal?.removeEventListener('abort',cancel);fn(value);};
      reader.onload=()=>done(resolve,reader.result);reader.onerror=()=>done(reject,reader.error||Error('파일을 읽지 못했습니다.'));
      reader.onabort=()=>done(reject,new DOMException('문서 읽기를 중단했습니다.','AbortError'));
      signal?.addEventListener('abort',cancel,{once:true});reader.readAsArrayBuffer(blob);if(signal?.aborted)reader.abort();
    });
    const data=await blob.arrayBuffer();abort(signal);return data;
  }
  // SHA-256 also works on non-secure static HTTP where crypto.subtle is unavailable.
  async function digest(buffer,signal){
    abort(signal);
    if(root.crypto?.subtle){const hash=await root.crypto.subtle.digest('SHA-256',buffer);abort(signal);return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');}
    const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const input=new Uint8Array(buffer),bytes=new Uint8Array(Math.ceil((input.length+9)/64)*64);bytes.set(input);bytes[input.length]=128;
    const dv=new DataView(bytes.buffer);dv.setUint32(bytes.length-8,Math.floor(input.length/0x20000000));dv.setUint32(bytes.length-4,(input.length*8)>>>0);
    const H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Uint32Array(64),r=(x,n)=>(x>>>n)|(x<<(32-n));
    for(let o=0;o<bytes.length;o+=64){if(o%65536===0)abort(signal);for(let i=0;i<16;i++)w[i]=dv.getUint32(o+i*4);for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(r(a,7)^r(a,18)^(a>>>3))+w[i-7]+(r(b,17)^r(b,19)^(b>>>10)))>>>0;}
      let [a,b,c,d,e,f,g,h]=H;for(let i=0;i<64;i++){const t1=(h+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0,t2=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))>>>0;h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}[a,b,c,d,e,f,g,h].forEach((v,i)=>H[i]=(H[i]+v)>>>0);
    }
    return H.map(v=>v.toString(16).padStart(8,'0')).join('');
  }
  async function extract(file,{type,encoding='utf-8',allowNet=false,signal,pages,processor}={}){
    abort(signal);
    const name=String(file?.name||''),ext=name.split('.').pop().toLowerCase();
    if(!file||!['txt','md','csv','pdf','hwpx','docx'].includes(ext))throw Error('TXT·MD·CSV·PDF·HWPX·DOCX 파일을 선택하세요.');
    const actualType=['txt','md'].includes(ext)?'text':ext;
    if(type&&type!==actualType)throw Error('이 카드에는 '+({text:'TXT·MD',csv:'CSV',pdf:'PDF',hwpx:'HWPX',docx:'DOCX'}[type]||type)+' 파일을 선택하세요.');
    if(!file.size)throw Error('선택한 파일이 비어 있습니다. 내용이 있는 파일을 선택하세요.');
    if(file.size>MAX_FILE_BYTES)throw Error('입력 파일은 최대 15 MiB입니다. 파일을 나누어 선택하세요.');
    if(['text','csv'].includes(actualType)&&file.size>(root.WCDocuments?.LIMITS?.xmlBytes||2*1024*1024))throw Error('텍스트 파일은 최대 2 MiB입니다. 파일을 나누어 선택하세요.');
    const bytes=await readBytes(file,signal),contentDigest=await digest(bytes,signal);
    const versions=[root.WCDocuments?.VERSION||1,root.WCPDF?.VERSION||root.WCPDF?.version||'1'];
    const key=JSON.stringify([contentDigest,actualType,encoding,pages||null,processor||'auto',allowNet,versions]);
    let data;
    if(cache.has(key)){const entry=cache.get(key);cache.delete(key);cache.set(key,entry);data=copy(entry.data);}
    else{
      if(!root.WCDocuments?.extract)throw Error('문서 추출기가 준비되지 않았습니다. 앱 파일과 설치 상태를 확인하세요.');
      data=await root.WCDocuments.extract(file,{filename:name,encoding,allowNet,signal,pages,processor});abort(signal);
      if(typeof data?.text!=='string'||!data.text.trim())throw Error('문서에서 읽을 수 있는 텍스트를 찾지 못했습니다. 원문을 확인하세요. OCR은 실행되지 않았습니다.');
      if(data.text.length>1000000)throw Error('문서 텍스트가 1,000,000자 한도를 넘습니다. 원문을 자르지 않았습니다.');
      data={...data,warnings:[...(data.warnings||[])],complete:data.complete!==false};
      if(actualType==='csv'&&root.WCEngine?.parseCSV){const rows=root.WCEngine.parseCSV(data.text);data.csv={rows:rows.length,columns:rows[0]?.length||0};}
      const size=JSON.stringify(data).length*2;
      if(size<=MAX_CACHE_BYTES){while(cache.size>=MAX_ENTRIES||cacheBytes+size>MAX_CACHE_BYTES){const oldest=cache.keys().next().value;cacheBytes-=cache.get(oldest).size;cache.delete(oldest);}cache.set(key,{data:copy(data),size});cacheBytes+=size;}
    }
    abort(signal);
    const variant = await digest(new TextEncoder().encode(JSON.stringify([name,key,data.engine,data.engineVersion])),signal);
    return {...data,sourceId:'source-user-file-'+variant,type:actualType,sourceKind:'user-file',displayName:name,contentDigest,byteSize:file.size,mimeType:file.type||'application/octet-stream'};
  }
  const api={extract,digest,clearCache(){cache.clear();cacheBytes=0;},cacheInfo(){return {entries:cache.size,bytes:cacheBytes,maxEntries:MAX_ENTRIES,maxBytes:MAX_CACHE_BYTES};}};
  root.WCSources=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis);
