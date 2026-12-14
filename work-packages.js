/* Local, user-initiated exports. Diagnostic data is constructed independently. */
(function (root) {
  'use strict';
  const WC = root.WC || require('./data.js');
  const json = value => JSON.stringify(value, null, 2);
  const version = root.WORKCRAFT_VERSION || require('./version.js');
  const states = new Set(['preparing', 'running', 'waiting-review', 'completed', 'partial', 'failed', 'cancelled', 'skipped', 'started', 'approved', 'rejected']);
  const errorCodes = new Set(['RESPONSE_LIMIT', 'RESULT_LIMIT', 'INPUT_LIMIT', 'LOCAL_INPUT_LIMIT', 'TIMEOUT', 'ABORTED', 'REVIEW_REJECTED', 'NETWORK', 'LOCAL_TRANSPORT', 'RESPONSE_FORMAT', 'INCOMPLETE_LLM', 'INCOMPLETE_REVIEW', 'PDF_LIMIT', 'PDF_TIMEOUT', 'PDF_ENV', 'PDF_INVALID', 'PDF_NO_TEXT', 'PDF_RANGE', 'TEXT_ENCODING']);
  const safeCode = code => errorCodes.has(code) || /^HTTP_[45]\d\d$/.test(String(code)) ? code : 'WORKFLOW_ERROR';
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;

  function diagnostics(records, features) {
    return {
      schemaVersion: 1, applicationVersion: version,
      features: { pdfReady: features.pdfReady === true, localRelay: features.localRelay === true },
      runs: records.filter(run => /^run-[a-z0-9]+-[a-z0-9]+-[a-z0-9]+$/.test(run.runId)).map(run => {
        const branches = new Map();
        return {
          runId: run.runId, status: states.has(run.status) ? run.status : 'failed',
          elapsedMs: count(Date.parse(run.finishedAt) - Date.parse(run.startedAt)),
          operations: count(run.trace?.completed), outputs: count(run.outputSerial),
          ...(run.errorCode ? { errorCode: safeCode(run.errorCode) } : {}),
          eventsTruncated: run.eventsTruncated === true,
          events: run.events.map(event => {
            const branchPath = event.branchPath.map(id => {
              if (!branches.has(id)) branches.set(id, branches.size + 1);
              return branches.get(id);
            });
            return {
              operation: count(Number(event.executionId.slice(event.executionId.lastIndexOf('-') + 1))),
              card: Object.hasOwn(WC.byId, event.card) ? event.card : 'unknown',
              branchPath, iterations: event.iterationPath.map(item => count(item.index)),
              state: states.has(event.event) ? event.event : 'failed', elapsedMs: count(event.elapsedMs)
            };
          })
        };
      })
    };
  }

  function sourceSummary(source) {
    const c = source.coverage || {};
    const list = value => value?.length ? value.join(', ') : '없음';
    return [
      (source.displayName || '자료') + ' · ' + (source.sourceId || 'ID 미확인'),
      '처리기 ' + (source.engine || '미확인') + (source.engineVersion ? ' ' + source.engineVersion : ''),
      ...(c.totalPages ? [
        '전체 ' + c.totalPages + '쪽 · 요청 ' + list(c.requestedPages) + ' · 처리 ' + list(c.processedPages),
        '제외 ' + list(c.excludedPages) + ' · 확인 필요 ' + list(c.pagesNeedingReview)
      ] : []),
      ...(c.processedParts?.length ? ['추출 본문 위치 ' + list(c.processedParts)] : []),
      ...source.warnings.map(warning => '• ' + warning)
    ].join('\n');
  }

  function resultEntries(record, outputs, detailed) {
    const summary = [
      'WorkCraft 실행 결과', record.runId + ' · ' + record.status,
      '시작 ' + record.startedAt + ' · 종료 ' + (record.finishedAt || '미종료'),
      ...(record.model ? ['모델 ' + record.model] : []),
      ...(record.error ? ['실행 안내 ' + record.error] : []),
      '산출물 ' + outputs.length + '개',
      ...outputs.map(item => item.path + ' · ' + item.entry + ' · ' + item.state + ' · ' + item.processor),
      '', '사용 자료', ...record.sourceCatalog.map(sourceSummary)
    ].join('\n');
    const entries = [['실행_안내.txt', summary]];
    for (const item of outputs) {
      entries.push([item.entry, item.blob]);
      if (item.notice) entries.push([item.entry + '.확인사항.txt', item.notice]);
    }
    if (detailed) entries.push(['manifest.json', json({
      schemaVersion: 1, runId: record.runId, status: record.status, startedAt: record.startedAt, finishedAt: record.finishedAt,
      model: record.model, apiMode: record.apiMode, transport: record.transport, sourceReview: record.sourceReview,
      sourceDocuments: record.sourceCatalog,
      outputs: outputs.map(({ entry, state, path, executionId, processor, sourceIds }) => ({ entry, state, path, executionId, processor, sourceIds }))
    })]);
    return entries;
  }

  const api = { diagnostics, resultEntries, safeCode, json };
  root.WCWorkPackages = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'object' ? window : globalThis);
