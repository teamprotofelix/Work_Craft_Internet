/* Serializable design boundary: no documents, API credentials, results or references. */
(function(root) {
  'use strict';
  const WC = root.WC || (typeof require === 'function' ? require('./data.js') : null);
  const stringFields = new Set(['variableName','sheetName','columns','targetLanguage','tone','instruction','template','mode','operator','value','separator','delimiter','sampleKey','sourceMode','documentLabel','documentDate','documentStage','referenceLabel','referenceDate']);
  const numberFields = new Set(['count','maxItems','maxTokens']);
  function sanitizeNodes(nodes, options = {}) {
    let count = 0;
    const seen = new Set();
    function visit(list, depth) {
      if (!Array.isArray(list) || depth > 6) throw Error('설계도의 중첩 구조를 확인하세요. 최대 깊이는 6입니다.');
      return list.map(spec => {
        if (typeof spec === 'string') spec = { card: spec };
        if (!spec || typeof spec !== 'object' || Array.isArray(spec) || !Object.hasOwn(WC.byId,spec.card)) throw Error('지원하지 않는 카드가 포함되어 있습니다.');
        if (seen.has(spec) || ++count > 64) throw Error('설계도는 순환 없이 최대 64개 카드까지 지원합니다.');
        seen.add(spec);
        const cfg = spec.config === undefined ? {} : spec.config;
        if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw Error('카드 설정 형식이 올바르지 않습니다.');
        const result = { card: spec.card, config: {} };
        if (spec.position !== undefined) result.position = WC.sanitizePosition(spec.position);
        for (const [key,value] of Object.entries(cfg)) {
          if (key === 'product' && spec.card === 'kp_list' && ['choose','op','re','rg','pub','ann'].includes(value)) result.config.product=value;
          else if (stringFields.has(key)) {
            if (typeof value !== 'string' || value.length > 20000) throw Error('설정 문자열은 최대 20,000자입니다.');
            if (key === 'sampleKey' && !Object.hasOwn(WC.samples,value)) continue;
            result.config[key] = value;
          } else if (WC.byId[spec.card].cat==='출력'&&key==='outputNaming') {
             if(!['serial','path'].includes(value))throw Error('출력 파일 구분 설정이 올바르지 않습니다.');
             result.config[key]=value;
           } else if (WC.byId[spec.card].cat==='출력'&&options.keepInput&&['outputFilename','outputTitle'].includes(key)) {
             const limit=key==='outputFilename'?80:160;
             if(typeof value!=='string'||value.length>limit)throw Error('출력 파일명 또는 제목의 허용 길이를 초과했습니다.');
             result.config[key]=value;
           } else if (numberFields.has(key)) {
            if (!(typeof value === 'number' || (typeof value === 'string' && value.trim())) || !Number.isSafeInteger(Number(value))) throw Error('숫자 설정이 올바르지 않습니다.');
            result.config[key] = Number(value);
          } else if (key === 'removeBlankLines') result.config[key] = value === true;
          else if (options.keepInput && ['demoRecipe','demoNode'].includes(key)) result.config[key] = value;
          else if (options.keepInput && (key === 'text' || key === 'referenceText')) {
            if (typeof value !== 'string' || value.length > 1000000) throw Error('입력 텍스트의 허용 길이를 초과했습니다.');
            result.config[key] = value;
          }
        }
        if (spec.card === 'branch') {
          if (!Array.isArray(spec.branches) || spec.branches.length < 2 || spec.branches.length > 6) throw Error('분기 경로는 2~6개여야 합니다.');
          result.branches = spec.branches.map((b,i) => {
            if (!b || typeof b !== 'object') throw Error('분기 경로가 올바르지 않습니다.');
            return {name: String(b.name || '분기 '+(i+1)).slice(0,60),steps:visit(b.steps,depth+1)};
          });
        } else if (spec.card === 'loop') result.children = visit(spec.children,depth+1);
        else if (spec.branches || spec.children) throw Error('일반 카드에 하위 경로가 있습니다.');
        return result;
      });
    }
    const clean=visit(nodes,0);
    // Saving a practice design must not retain example dates after its evidence is omitted.
    if(!options.keepInput && WC.hasDemoSources(nodes)) WC.clearSourceData(clean);
    return clean;
  }
  function sanitizeDesign(value) {
    if (!value || typeof value !== 'object' || typeof value.name !== 'string') throw Error('설계도 이름을 확인하세요.');
    const steps = value.steps || value.cards;
    const result = {name:value.name.slice(0,80).trim() || '나의 설계도',steps:sanitizeNodes(steps),sample:Object.hasOwn(WC.samples,value.sample) ? value.sample : null};
    if(WC.hasQualitySources(result.steps)){
      // Older v4 designs have no provenance marker, including the registration example.
      // Migrate them conservatively; the user can enter verified context again.
      if(value.sourceContext!=='work'||WC.hasDemoSources(steps))WC.clearSourceData(result.steps);
      for(const n of WC.sourceNodes(result.steps))if(WC.byId[n.card]?.cat==='입력'){
        delete n.config.sampleKey;n.config.sourceMode=n.card==='in_keyboard'?'text':'file';
      }
      result.sample=null;result.sourceContext='work';
    }
    if (value.sketchbook !== undefined) result.sketchbook = WC.sanitizeSketchbook(value.sketchbook);
    return result;
  }
  function importDesigns(text) {
    if (typeof text !== 'string' || text.length > 2000000) throw Error('설계도 파일은 최대 2MB입니다.');
    const data = JSON.parse(text);
    if (![2,3,4].includes(data?.version) || !Array.isArray(data.designs) || data.designs.length > 40) throw Error('WorkCraft v2/v3/v4 설계도 JSON을 선택하세요. 최대 40개입니다.');
    return data.designs.map(sanitizeDesign);
  }
  function exportDesigns(designs) {
    return JSON.stringify({application:'WorkCraft',version:4,designs:designs.map(sanitizeDesign)},null,2);
  }
  const api = {sanitizeNodes,sanitizeDesign,importDesigns,exportDesigns};
  root.WCDesigns = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
