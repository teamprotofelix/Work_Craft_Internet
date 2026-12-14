# PDF.js distribution used by WorkCraft

- Pinned package: `pdfjs-dist@6.5.438`, released 2026-11-01.
- Upstream: https://github.com/mozilla/pdf.js/releases/tag/v6.5.438
- Original npm distribution: https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz
- Included without modification: the matching `legacy/build` core and worker, all CMaps, all standard font files, and their upstream license files.
- Integrity and sizes: `manifest.json` records SHA-256 for every included upstream file. Total: 188 files / 3,841,327 bytes, plus this README and the manifest.

The legacy build is selected for the upstream documented Chrome 125+/Chromium Edge and Firefox ESR+ support. The actual tested browser versions and file cases belong in the stage-01 evidence report; this support statement does not claim Windows/Edge or every PDF has been tested.

WorkCraft calls only the document/text APIs, sets `isEvalSupported:false`, `enableScripting:false`, `enableXfa:false`, and `useWasm:false`, and never instantiates the viewer, scripting sandbox, annotation actions, or document URLs. Image/OCR rendering is outside this text-extraction path; WASM/image-decoder/viewer files are therefore not required or bundled. Text, worker, CMap, and font resources are resolved relative to the app and work on a static host with a subdirectory.

## Reproduce and verify

Obtain the exact package above in an authorized build environment and extract it. Then run:

```bash
node scripts/vendor-pdfjs.cjs /path/to/extracted/package
node scripts/vendor-pdfjs.cjs --verify
```

The script runs no installer hooks and makes no network requests. The npm tarball integrity reported by `npm pack --json` during this implementation is recorded in the stage-01 report. Do not mix a core module and worker from different versions. Do not remove the font/CMap license files when deploying.

## Primary references checked 2026-11-25

- Official distribution and file:// constraints: https://mozilla.github.io/pdf.js/getting_started/
- Compatibility and exact core/worker version requirement: https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions
- 2026 advisory, patched in 6.2.108: https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j
- Earlier eval advisory, patched in 4.2.67: https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq

The fixed version is newer than both listed fixes; this is not a claim that unknown vulnerabilities do not exist. App defaults use the bundled resources. A previously explicit CDN opt-in remains explicit and uses the same fixed version; PDF bytes are never sent to the CDN.
