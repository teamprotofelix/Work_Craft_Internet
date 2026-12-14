/* WorkCraft document IO, no network or runtime dependencies.
 * HWPX format references: https://tech.hancom.com/hwpxformat/ and
 * https://github.com/hancom-io/hwpx-owpml-model (element definitions only).
 * 본 제품은 한컴의 HWP 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
 * Generated HWPX is a plain A4 document; original layout/images are not recreated.
 */
(function (root) {
  'use strict';
  const LIMITS = Object.freeze({ fileBytes: 15 * 1024 * 1024, expandedBytes: 32 * 1024 * 1024,
    xmlBytes: 2 * 1024 * 1024, textChars: 500000, entries: 1000, paragraphs: 10000 });
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const VERSION = '1';
  const HWP = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
  const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const WORD_STRICT = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
  function aborted(signal) {
    if (signal?.aborted) throw new DOMException('사용자가 문서 처리를 중단했습니다.', 'AbortError');
  }
  async function readArrayBuffer(blob, { signal, maxBytes = LIMITS.fileBytes } = {}) {
    aborted(signal);
    if (!blob || typeof blob.arrayBuffer !== 'function') throw Error('읽을 문서 파일을 선택하세요.');
    if (blob.size > maxBytes) throw Error(`파일 크기 한도(${Math.round(maxBytes / 1024 / 1024)}MB)를 초과했습니다.`);
    // FileReader.abort stops a real browser file read. The stream path also cancels
    // its reader, instead of merely ignoring an obsolete promise result.
    if (typeof FileReader !== 'undefined') return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const cleanup = () => { signal?.removeEventListener('abort', cancel); };
      const cancel = () => { reader.abort(); cleanup(); reject(new DOMException('사용자가 문서 처리를 중단했습니다.', 'AbortError')); };
      reader.onload = () => { cleanup(); if (signal?.aborted) return cancel();
        if (reader.result.byteLength > maxBytes) return reject(Error('실제 파일 크기가 입력 한도를 초과했습니다.'));
        resolve(reader.result); };
      reader.onerror = () => { cleanup(); reject(Error('파일을 읽지 못했습니다. 파일을 다시 선택하세요.')); };
      reader.onabort = () => { cleanup(); reject(new DOMException('사용자가 문서 처리를 중단했습니다.', 'AbortError')); };
      signal?.addEventListener('abort', cancel, { once: true });
      try { aborted(signal); reader.readAsArrayBuffer(blob); } catch (error) { cleanup(); reject(error); }
    });
    if (typeof blob.stream === 'function') {
      const reader = blob.stream().getReader(), chunks = []; let size = 0;
      const cancel = () => { reader.cancel().catch(() => {}); };
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        while (true) {
          aborted(signal); const { done, value } = await reader.read(); aborted(signal);
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) { await reader.cancel(); throw Error('실제 파일 크기가 입력 한도를 초과했습니다.'); }
          chunks.push(value);
        }
        const bytes = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
        return bytes.buffer;
      } finally { signal?.removeEventListener('abort', cancel); reader.releaseLock(); }
    }
    const result = await blob.arrayBuffer(); aborted(signal);
    if (result.byteLength > maxBytes) throw Error('실제 파일 크기가 입력 한도를 초과했습니다.');
    return result;
  }
  function decodeText(value, { encoding = 'utf-8' } = {}) {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    const encodings = { 'utf-8': 'utf-8', 'utf-16le': 'utf-16le', 'utf-16be': 'utf-16be', 'euc-kr': 'euc-kr', 'cp949': 'euc-kr' };
    const selected = encodings[encoding];
    if (!selected) throw Error('지원하지 않는 인코딩입니다. UTF-8, UTF-16 LE/BE 또는 한국어(CP949)를 선택하세요.');
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 'utf-8' :
      bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
    if (bom && bom !== selected) {
      const error = Error(`파일의 BOM은 ${bom.toUpperCase()}입니다. 해당 인코딩을 선택하고 미리보기를 확인하세요.`);
      error.code = 'TEXT_ENCODING'; error.suggestedEncoding = bom; throw error;
    }
    let text;
    try { text = new TextDecoder(selected, { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
    catch { const error = Error(`${selected.toUpperCase()}로 읽을 수 없는 바이트가 있습니다. 인코딩을 선택해 다시 읽거나 원본을 UTF-8로 저장하세요.`); error.code = 'TEXT_ENCODING'; throw error; }
    if (text.includes('\uFFFD') || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
      const error = Error('깨진 문자 또는 텍스트가 아닌 제어문자를 발견했습니다. 원본 파일과 인코딩을 확인하세요.');
      error.code = 'TEXT_ENCODING'; throw error;
    }
    return { text: checkText(text), encoding: selected };
  }
  const checkText = text => {
    if (text.length > LIMITS.textChars) throw Error('문서 텍스트는 최대 500,000자까지 처리할 수 있습니다.');
    return text;
  };
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c; }
  function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function safePath(path) {
    if (!path || path.includes('\\') || path.startsWith('/') || /[:\u0000-\u001f]/.test(path) || path.split('/').some(s => s === '.' || s === '..')) {
      throw Error('문서 내부에 안전하지 않은 파일 경로가 있습니다.');
    }
    return path;
  }
  function uint16(view, pos, value) { view.setUint16(pos, value, true); }
  function uint32(view, pos, value) { view.setUint32(pos, value >>> 0, true); }
  // ZIP STORE keeps the mimetype entry first and works without a compression library.
  function makeZip(entries, mimeType = 'application/hwp+zip') {
    const chunks = [], central = []; let offset = 0;
    const date = new Date(), year = Math.min(2107, Math.max(1980, date.getFullYear()));
    const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    for (const [name, value] of entries) {
      safePath(name); const path = encoder.encode(name), data = typeof value === 'string' ? encoder.encode(value) : value;
      const crc = crc32(data), local = new Uint8Array(30 + path.length), lv = new DataView(local.buffer);
      uint32(lv, 0, 0x04034b50); uint16(lv, 4, 20); uint16(lv, 6, 0x0800);
      uint16(lv, 10, dosTime); uint16(lv, 12, dosDate); uint32(lv, 14, crc);
      uint32(lv, 18, data.length); uint32(lv, 22, data.length); uint16(lv, 26, path.length); local.set(path, 30);
      const cd = new Uint8Array(46 + path.length), cv = new DataView(cd.buffer);
      uint32(cv, 0, 0x02014b50); uint16(cv, 4, 20); uint16(cv, 6, 20); uint16(cv, 8, 0x0800);
      uint16(cv, 12, dosTime); uint16(cv, 14, dosDate); uint32(cv, 16, crc);
      uint32(cv, 20, data.length); uint32(cv, 24, data.length); uint16(cv, 28, path.length); uint32(cv, 42, offset); cd.set(path, 46);
      chunks.push(local, data); central.push(cd); offset += local.length + data.length;
    }
    const centralSize = central.reduce((n, c) => n + c.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
    uint32(ev, 0, 0x06054b50); uint16(ev, 8, entries.length); uint16(ev, 10, entries.length); uint32(ev, 12, centralSize); uint32(ev, 16, offset);
    return new Blob([...chunks, ...central, end], { type: mimeType });
  }
  async function createPackage(entries, { signal } = {}) {
    const maxBytes = 128 * 1024 * 1024;
    const names = new Set();
    let size = 22;
    const prepared = entries.map(([name, value]) => {
      safePath(name);
      if (names.has(name)) throw Error('ZIP 내부 파일 이름이 중복되었습니다.');
      names.add(name);
      const data = typeof value === 'string' ? encoder.encode(value) : value;
      size += 76 + encoder.encode(name).length * 2 + (data.size ?? data.length);
      if (size > maxBytes || names.size > LIMITS.entries) throw Error('ZIP 보관 한도(128 MiB, 1,000개 파일)를 초과했습니다. 선택 범위를 줄여 다시 받으세요.');
      return [name, data];
    });
    for (const entry of prepared) {
      aborted(signal);
      if (!ArrayBuffer.isView(entry[1])) entry[1] = new Uint8Array(await readArrayBuffer(entry[1], { signal, maxBytes }));
    }
    aborted(signal);
    return makeZip(prepared, 'application/zip');
  }
  async function createWarningPackage(blob, { filename = 'original.bin', notice = '', sourceDocuments = [], signal } = {}) {
    aborted(signal);
    if (!String(notice).trim()) throw Error('원본과 함께 받을 문서 추출 안내가 없습니다.');
    checkText(String(notice));
    const safeName = String(filename).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0,180);
    if (!safeName || ['.', '..', 'EXTRACTION_WARNINGS.txt', 'source-metadata.json'].includes(safeName)) throw Error('원본 파일 이름을 바꾸어 다시 받으세요.');
    const bytes = new Uint8Array(await readArrayBuffer(blob, { signal }));
    const metadata = JSON.stringify({ schemaVersion: 1, originalFilename: safeName, sourceDocuments }, null, 2);
    if (encoder.encode(metadata).length > LIMITS.xmlBytes) throw Error('추출 정보가 안내 파일 한도를 초과했습니다. 문서를 나누어 처리하세요.');
    aborted(signal);
    return makeZip([[safeName, bytes], ['EXTRACTION_WARNINGS.txt', String(notice)], ['source-metadata.json', metadata]], 'application/zip');
  }
  async function openZip(blob, signal) {
    aborted(signal);
    if (!blob || typeof blob.arrayBuffer !== 'function') throw Error('읽을 문서 파일을 선택하세요.');
    if (blob.size > LIMITS.fileBytes) throw Error('문서 입력 한도는 15MB입니다.');
    const bytes = new Uint8Array(await readArrayBuffer(blob, { signal })); aborted(signal);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = p => view.getUint16(p, true), u32 = p => view.getUint32(p, true);
    let end = -1;
    for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
      if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === bytes.length) { end = p; break; }
    }
    if (end < 0) throw Error('유효한 HWPX/DOCX ZIP 문서가 아닙니다. HWP·DOC는 먼저 변환하세요.');
    const count = u16(end + 10), centralSize = u32(end + 12), centralStart = u32(end + 16);
    if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== count || count === 65535 || centralStart === 0xffffffff) throw Error('분할 ZIP·ZIP64 문서는 지원하지 않습니다.');
    if (!count || count > LIMITS.entries || centralStart + centralSize !== end) throw Error('문서 ZIP 디렉터리가 손상되었거나 항목 수 제한(1,000개)을 초과했습니다.');
    const entries = new Map(); let p = centralStart, expanded = 0;
    const ranges = [];
    for (let i = 0; i < count; i++) {
      if (p + 46 > end || u32(p) !== 0x02014b50) throw Error('문서 ZIP 디렉터리가 손상되었습니다.');
      const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16), compressed = u32(p + 20), size = u32(p + 24);
      const nameLen = u16(p + 28), extraLen = u16(p + 30), commentLen = u16(p + 32), local = u32(p + 42);
      if (p + 46 + nameLen + extraLen + commentLen > end) throw Error('문서 ZIP 항목이 손상되었습니다.');
      const name = safePath(decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)));
      if (entries.has(name)) throw Error('문서에 같은 이름의 ZIP 항목이 중복되어 있습니다.');
      if (flags & 0x0041 || method === 99) throw Error('암호화된 문서는 지원하지 않습니다.');
      if (method !== 0 && method !== 8) throw Error('지원하지 않는 문서 압축 방식입니다.');
      if (u16(p + 34) || local === 0xffffffff || size === 0xffffffff || compressed === 0xffffffff) throw Error('분할 ZIP·ZIP64 문서는 지원하지 않습니다.');
      if (local + 30 > centralStart || u32(local) !== 0x04034b50) throw Error('문서 ZIP 파일 헤더가 손상되었습니다.');
      const localNameLen = u16(local + 26), dataStart = local + 30 + localNameLen + u16(local + 28);
      if (dataStart + compressed > centralStart || u16(local + 8) !== method || u16(local + 6) !== flags ||
          decoder.decode(bytes.subarray(local + 30, local + 30 + localNameLen)) !== name) throw Error('문서 ZIP 헤더와 디렉터리가 일치하지 않습니다.');
      if (!(flags & 8) && (u32(local + 14) !== crc || u32(local + 18) !== compressed || u32(local + 22) !== size)) throw Error('문서 ZIP 크기 또는 무결성 정보가 일치하지 않습니다.');
      expanded += size;
      if (expanded > LIMITS.expandedBytes || size > LIMITS.expandedBytes) throw Error('문서의 압축 해제 용량 한도(32MB)를 초과했습니다.');
      if (method === 0 && compressed !== size) throw Error('문서 ZIP 크기 정보가 일치하지 않습니다.');
      ranges.push([local, dataStart + compressed]); entries.set(name, { name, method, crc, size, compressed, dataStart });
      p += 46 + nameLen + extraLen + commentLen;
    }
    if (p !== end) throw Error('문서 ZIP 디렉터리 길이가 일치하지 않습니다.');
    ranges.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) throw Error('문서 ZIP 항목의 데이터가 겹칩니다.');
    const cache = new Map();
    async function read(name, maxBytes = LIMITS.xmlBytes) {
      aborted(signal); const e = entries.get(name);
      if (!e) throw Error('문서가 참조하는 내부 파일을 찾을 수 없습니다.');
      if (e.size > maxBytes) throw Error('문서의 XML/텍스트 파일 크기 한도(2MB)를 초과했습니다.');
      if (cache.has(name)) return cache.get(name);
      let result;
      const raw = bytes.subarray(e.dataStart, e.dataStart + e.compressed);
      if (e.method === 0) result = raw;
      else {
        let stream;
        try { stream = new DecompressionStream('deflate-raw'); }
        catch { throw Error('이 브라우저는 문서 ZIP 압축 해제를 지원하지 않습니다. 최신 Chrome 또는 Edge를 사용하세요.'); }
        const reader = new Blob([raw]).stream().pipeThrough(stream).getReader(), parts = []; let total = 0;
        const cancel = () => { reader.cancel().catch(() => {}); };
        signal?.addEventListener('abort', cancel, { once: true });
        try {
          while (true) {
            aborted(signal); const { done, value } = await reader.read(); if (done) break;
            total += value.length;
            if (total > maxBytes || total > e.size) { await reader.cancel(); throw Error('문서의 실제 압축 해제 용량이 제한 또는 ZIP 기록과 다릅니다.'); }
            parts.push(value);
          }
          aborted(signal); result = new Uint8Array(total); let at = 0;
          for (const part of parts) { result.set(part, at); at += part.length; }
        } catch (e) { if (signal?.aborted) aborted(signal); throw e; }
        finally { signal?.removeEventListener('abort', cancel); reader.releaseLock(); }
      }
      if (result.length !== e.size || crc32(result) !== e.crc) throw Error('문서 ZIP 무결성 검사에 실패했습니다. 파일을 다시 저장해 주세요.');
      cache.set(name, result); return result;
    }
    return { entries, read };
  }
  function decodeXml(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(bytes);
    return decoder.decode(bytes);
  }
  function parseXml(bytes) {
    const source = decodeXml(bytes);
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(source)) throw Error('문서 XML의 DTD/외부 엔터티는 허용하지 않습니다.');
    if (typeof DOMParser === 'undefined') throw Error('문서 본문 추출은 브라우저에서 실행하세요.');
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length || doc.getElementsByTagNameNS('*', 'parsererror').length) throw Error('문서 XML 형식이 손상되었습니다.');
    return doc;
  }
  // Enumerate by local name to retain namespace-prefix independence in both
  // browser XML documents and DOM implementations used by the offline checks.
  const elements = (node, local) => Array.from(node.getElementsByTagName('*')).filter(element => element.localName === local);
  function resolvePart(base, href, archive) {
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || /[?#\\]/.test(href)) throw Error('외부 또는 유효하지 않은 문서 참조입니다.');
    let decoded; try { decoded = decodeURIComponent(href); } catch { throw Error('문서 내부 경로 인코딩이 잘못되었습니다.'); }
    safePath(decoded);
    // Hancom writes package-root paths; standard OPC packages may use relative paths.
    if (archive.entries.has(decoded)) return decoded;
    const relative = (base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '') + decoded;
    safePath(relative); if (!archive.entries.has(relative)) throw Error('문서가 참조하는 내부 파일이 누락되었습니다.');
    return relative;
  }
  function visibleText(rootNode, kind) {
    let result = '', count = 0;
    const permitted = n => kind === 'hwpx' ? /\/(?:paragraph)$/.test(n.namespaceURI || '') : [WORD, WORD_STRICT].includes(n.namespaceURI);
    function append(s) { result += s; if (result.length > LIMITS.textChars) checkText(result); }
    function walk(n) {
      if (n.nodeType !== 1) return;
      const name = n.localName;
      if (kind === 'docx' && permitted(n) && ['del', 'instrText', 'delText'].includes(name)) return;
      if (permitted(n) && name === 't') {
        for (const child of Array.from(n.childNodes)) {
          if (child.nodeType === 3 || child.nodeType === 4) append(child.nodeValue || '');
          else walk(child);
        }
        return;
      }
      if (permitted(n) && ['lineBreak', 'br', 'cr'].includes(name)) { append('\n'); return; }
      if (permitted(n) && name === 'tab') { append('\t'); return; }
      for (const child of Array.from(n.childNodes)) walk(child);
      if (permitted(n) && name === 'p') { if (++count > LIMITS.paragraphs) throw Error('문서 문단 수 한도(10,000개)를 초과했습니다.'); append('\n'); }
      if (permitted(n) && name === 'tc') append('\t');
      if (permitted(n) && name === 'tr') append('\n');
    }
    walk(rootNode);
    return checkText(result.replace(/\n\t/g, '\t').replace(/\t\n/g, '\n').replace(/\n$/, ''));
  }
  async function extract(blob, { filename = blob?.name || '', signal, allowNet = false, encoding = 'utf-8', pages, processor } = {}) {
    aborted(signal);
    const suffix = filename.toLowerCase().split('.').pop();
    if (!['pdf', 'txt', 'md', 'csv', 'json', 'hwpx', 'docx'].includes(suffix)) throw Error('지원하는 문서는 PDF, TXT, MD, CSV, HWPX, DOCX입니다. HWP·DOC는 먼저 변환하세요.');
    if (!blob || !blob.size) throw Error('선택한 파일이 비어 있습니다. 내용이 있는 문서를 다시 선택하세요.');
    if (suffix === 'pdf') return root.WCPDF.extract(blob, { signal, allowNet, pages, processor });
    if (['txt', 'md', 'csv', 'json'].includes(suffix)) {
      if (blob.size > LIMITS.xmlBytes) throw Error('텍스트 파일 한도는 2MB입니다.');
      const decoded = decodeText(await readArrayBuffer(blob, { signal, maxBytes: LIMITS.xmlBytes }), { encoding });
      const text = decoded.text; aborted(signal);
      if (!text.trim()) throw Error('텍스트 문서가 비어 있습니다.');
      return { text, textChars: text.length, encoding: decoded.encoding, engine: `${decoded.encoding.toUpperCase()} 텍스트 읽기`, engineVersion: VERSION,
        warnings: [], complete: true, coverage: { scope: 'all', status: 'checked' } };
    }
    const archive = await openZip(blob, signal), warnings = [];
    for (const path of archive.entries.keys()) if (/encryption\.xml$|EncryptedPackage|EncryptionInfo/i.test(path)) throw Error('암호화된 문서는 지원하지 않습니다.');
    if (archive.entries.has('META-INF/manifest.xml')) {
      const xml = parseXml(await archive.read('META-INF/manifest.xml'));
      if (elements(xml, 'encryption-data').length || elements(xml, 'EncryptedData').length) throw Error('암호화된 문서는 지원하지 않습니다.');
    }
    let kind = '';
    if (archive.entries.has('mimetype')) {
      const mime = decoder.decode(await archive.read('mimetype', 128)).trim();
      if (mime === 'application/hwp+zip') kind = 'hwpx';
    }
    if (!kind && archive.entries.has('word/document.xml') && archive.entries.has('[Content_Types].xml')) kind = 'docx';
    if (!kind || (['hwpx', 'docx'].includes(suffix) && kind !== suffix)) throw Error('문서 확장자와 HWPX/DOCX 내부 형식이 일치하지 않습니다.');
    let text; const segments = [];
    if (kind === 'hwpx') {
      let packagePath = 'Contents/content.hpf';
      if (archive.entries.has('META-INF/container.xml')) {
        const container = parseXml(await archive.read('META-INF/container.xml'));
        const entry = elements(container, 'rootfile').find(n => /\.hpf$/i.test(n.getAttribute('full-path') || ''));
        if (entry) packagePath = resolvePart('', entry.getAttribute('full-path'), archive);
      }
      if (!archive.entries.has(packagePath)) throw Error('HWPX 본문 목록(content.hpf)이 없습니다. 미리보기만으로 전체 문서를 판독하지 않습니다.');
      const pkg = parseXml(await archive.read(packagePath)), manifest = new Map();
      for (const n of elements(pkg, 'item')) { const id = n.getAttribute('id'); if (manifest.has(id)) throw Error('HWPX 패키지 항목 ID가 중복되었습니다.'); manifest.set(id, n); }
      const sections = [], seen = new Set();
      for (const ref of elements(pkg, 'itemref')) {
        const item = manifest.get(ref.getAttribute('idref')); if (!item) throw Error('HWPX spine 참조가 누락되었습니다.');
        const path = resolvePart(packagePath, item.getAttribute('href'), archive);
        const doc = parseXml(await archive.read(path));
        if (doc.documentElement.localName === 'sec') {
          if (seen.has(path)) throw Error('HWPX 구역이 본문 순서에 중복되어 있습니다.'); seen.add(path); sections.push({ doc, path });
        }
      }
      if (!sections.length) throw Error('HWPX에서 본문 구역을 찾지 못했습니다. 미리보기 텍스트는 본문으로 사용하지 않습니다.');
      text = checkText(sections.map(({ doc, path }) => {
        aborted(signal); const partText = visibleText(doc.documentElement, kind);
        segments.push({ part: path, ordinal: segments.length + 1, text: partText, textChars: partText.length });
        return partText;
      }).join('\n\n'));
      if (sections.some(({ doc }) => elements(doc, 'pic').length || elements(doc, 'equation').length)) warnings.push('이미지·수식 개체의 내용은 텍스트로 추출되지 않을 수 있습니다. 원문을 확인하세요.');
      if (sections.some(({ doc }) => ['footNote', 'endNote', 'header', 'footer', 'trackChange', 'trackChangeBegin'].some(tag => elements(doc, tag).length))) warnings.push('HWPX 머리말·꼬리말·주석·변경 추적의 위치와 의미는 복원하지 않습니다. 해당 개체를 원문에서 확인하세요.');
    } else {
      const doc = parseXml(await archive.read('word/document.xml'));
      if (![WORD, WORD_STRICT].includes(doc.documentElement.namespaceURI) || doc.documentElement.localName !== 'document') throw Error('DOCX 본문 XML 형식이 올바르지 않습니다.');
      text = visibleText(doc.documentElement, kind);
      segments.push({ part: 'word/document.xml', ordinal: 1, text, textChars: text.length });
      if (elements(doc, 'drawing').length || elements(doc, 'pict').length || elements(doc, 'oMath').length) warnings.push('그림·수식 내용은 텍스트로 추출되지 않을 수 있습니다.');
      if (Array.from(archive.entries.keys()).some(p => /^word\/(?:footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(p))) warnings.push('DOCX 본문과 표를 추출했습니다. 머리말·꼬리말·각주·미주는 포함하지 않습니다.');
      if (elements(doc, 'del').length || elements(doc, 'ins').length) warnings.push('변경 추적 문서는 삽입된 내용만 포함하고 삭제 표시 내용은 제외했습니다.');
    }
    aborted(signal);
    if (!text.trim()) throw Error('문서에서 읽을 수 있는 본문 텍스트를 찾지 못했습니다. 이미지 문서는 OCR이 필요합니다.');
    return { text, textChars: text.length, engine: kind === 'hwpx' ? 'HWPX 본문 XML 추출' : 'DOCX 본문 XML 추출', engineVersion: VERSION,
      segments, warnings, complete: warnings.length === 0, coverage: { scope: 'all', status: warnings.length ? 'review-required' : 'checked',
        processedParts: segments.map(part => part.part) } };
  }
  const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  function header() {
    const attrs = n => ['hangul', 'latin', 'hanja', 'japanese', 'other', 'symbol', 'user'].map(l => `${l}="${n}"`).join(' ');
    const fonts = ['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'].map(l => `<hh:fontface lang="${l}" fontCnt="1"><hh:font id="0" face="맑은 고딕" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" serifStyle="0" weight="6" proportion="0" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font></hh:fontface>`).join('');
    const borders = ['left', 'right', 'top', 'bottom'].map(s => `<hh:${s}Border type="NONE" width="0.1 mm" color="#000000"/>`).join('') + '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>';
    const levels = Array.from({ length: 7 }, (_, i) => `<hh:paraHead start="1" level="${i + 1}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="0" checkable="0">^${i + 1}.</hh:paraHead>`).join('');
    return declaration + `<hh:head xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" version="1.4" secCnt="1">
<hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>
<hh:fontfaces itemCnt="7">${fonts}</hh:fontfaces>
<hh:borderFills itemCnt="1"><hh:borderFill id="1" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${borders}</hh:borderFill></hh:borderFills>
<hh:charProperties itemCnt="1"><hh:charPr id="0" height="1100" textColor="#172C3C" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1"><hh:fontRef ${attrs(0)}/><hh:ratio ${attrs(100)}/><hh:spacing ${attrs(0)}/><hh:relSz ${attrs(100)}/><hh:offset ${attrs(0)}/><hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#B2B2B2" offsetX="10" offsetY="10"/></hh:charPr></hh:charProperties>
<hh:tabProperties itemCnt="1"><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/></hh:tabProperties>
<hh:numberings itemCnt="1"><hh:numbering id="1" start="1">${levels}</hh:numbering></hh:numberings>
<hh:paraProperties itemCnt="1"><hh:paraPr id="0" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0"><hh:align horizontal="LEFT" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="BREAK_WORD" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="0" unit="HWPUNIT"/><hc:next value="400" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="160" unit="HWPUNIT"/><hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr></hh:paraProperties>
<hh:styles itemCnt="1"><hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/></hh:styles>
</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument><hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption></hh:head>`;
  }
  const sectionProperties = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/><hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/><hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/><hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY"><hp:margin header="2834" footer="2834" gutter="0" left="5669" right="5669" top="5669" bottom="5669"/></hp:pagePr><hp:footNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="EACH_COLUMN" beneathText="0"/></hp:footNotePr><hp:endNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="0" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="END_OF_DOCUMENT" beneathText="0"/></hp:endNotePr>${['BOTH', 'EVEN', 'ODD'].map(type => `<hp:pageBorderFill type="${type}" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>`).join('')}</hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>`;
  async function createHWPX(text, { title = 'WorkCraft 업무 문서', signal } = {}) {
    aborted(signal);
    if (typeof text !== 'string' || !text.trim()) throw Error('HWPX로 만들 텍스트가 비어 있습니다.');
    checkText(text);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(text) || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text)) throw Error('HWPX 문서에 저장할 수 없는 제어문자가 있습니다. 텍스트 정리 카드를 먼저 사용하세요.');
    text = text.replace(/\r\n?/g, '\n');
    const paragraphs = text.split('\n');
    if (paragraphs.length > LIMITS.paragraphs) throw Error('HWPX 문단 수 한도는 10,000개입니다.');
    const section = declaration + `<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="${HWP}" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core">` + paragraphs.map((line, i) => `<hp:p id="${1000000000 + i}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0">${i === 0 ? sectionProperties : ''}<hp:t xml:space="preserve">${xml(line)}</hp:t></hp:run></hp:p>`).join('') + '</hs:sec>';
    if (encoder.encode(section).length > LIMITS.xmlBytes) throw Error('HWPX 본문 XML이 2MB를 초과합니다. 문서를 나누어 출력하세요.');
    const safeTitle = Array.from(String(title).replace(/[\u0000-\u001f\ufffe\uffff]/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')).slice(0,200).join('');
    const packageXml = declaration + `<opf:package xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:dc="http://purl.org/dc/elements/1.1/" version="1.0" unique-identifier="" id=""><opf:metadata><opf:title>${xml(safeTitle)}</opf:title><opf:language>ko</opf:language><opf:meta name="creator" content="text">WorkCraft</opf:meta><opf:meta name="CreatedDate" content="text">${new Date().toISOString()}</opf:meta></opf:metadata><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/><opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`;
    const entries = [
      ['mimetype', 'application/hwp+zip'],
      // Hancom's published serializer intentionally spells this attribute "tagetApplication".
      ['version.xml', declaration + '<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="1" os="1" xmlVersion="1.4" application="WorkCraft" appVersion="' + (root.WORKCRAFT_VERSION || require('./version.js')) + '"/>'],
      ['META-INF/container.xml', declaration + '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/><ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/></ocf:rootfiles></ocf:container>'],
      ['META-INF/container.rdf', declaration + '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:pkg="http://www.hancom.co.kr/hwpml/2016/meta/pkg#"><rdf:Description rdf:about=""><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#Document"/><pkg:hasPart rdf:resource="Contents/header.xml"/><pkg:hasPart rdf:resource="Contents/section0.xml"/></rdf:Description><rdf:Description rdf:about="Contents/header.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#HeaderFile"/></rdf:Description><rdf:Description rdf:about="Contents/section0.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#SectionFile"/></rdf:Description></rdf:RDF>'],
      ['META-INF/manifest.xml', declaration + '<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>'],
      ['Contents/content.hpf', packageXml], ['Contents/header.xml', header()], ['Contents/section0.xml', section],
      ['settings.xml', declaration + '<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app"><ha:CaretPosition listIDRef="0" paraIDRef="1000000000" pos="0"/></ha:HWPApplicationSetting>'],
      ['Preview/PrvText.txt', text]
    ];
    aborted(signal); return makeZip(entries);
  }
  const api = Object.freeze({ VERSION, LIMITS, createHWPX, extract, inspectZip: openZip, readArrayBuffer, decodeText, createWarningPackage, createPackage });
  root.WCDocuments = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
