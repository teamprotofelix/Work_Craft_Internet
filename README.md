# WorkCraft Internet

WorkCraft v4.2.0 기반의 브라우저용 문서·AI 워크플로 스튜디오입니다. 카드 57종과 기본 설계도 15종을 사용해 스케치북에서 입력·변환·분기·반복·출력 흐름을 설계하고 실행할 수 있습니다.

- 배포 주소는 [workcraft.moip.ai.kr](https://workcraft.moip.ai.kr/)입니다.
- API 키 없이 시작하려면 **PDF · HWPX 함께 만들기** 설계도를 선택하세요.
- PDF 텍스트 추출, TXT·MD·CSV·HWPX·DOCX 읽기와 결과 파일 생성은 브라우저에서 처리합니다. 일반 PDF에 필요한 PDF.js와 글꼴을 함께 제공합니다. 스캔 이미지를 인식하는 OCR은 지원하지 않습니다.
- LLM 카드는 **LLM 설정**에서 서버·모델·API 키를 지정한 뒤 실행하세요. 브라우저 직접 연결에는 해당 사이트의 출처를 허용하는 HTTPS API가 필요합니다. 실행하는 LLM 카드에 전달된 텍스트는 설정한 서버로 전송됩니다. 로컬 서버 경유와 Poppler는 원본의 PC 실행 환경에서 사용할 수 있습니다.
- 설계도는 사이트 주소별로 브라우저에 보관됩니다. 기존 WorkCraft의 **나의 설계도**에서 JSON을 내보내고 웹 버전에서 가져오면 설계를 옮길 수 있습니다. 입력 문서와 실행 결과는 설계도에 포함되지 않습니다.

## 로컬에서 열기

저장소 디렉터리에서 `python3 -m http.server 8000 --bind 127.0.0.1`을 실행한 뒤 [127.0.0.1:8000](http://127.0.0.1:8000/)을 여세요. 앱을 실행하는 데 npm 설치와 빌드는 필요하지 않습니다.

## GitHub Pages 배포

1. 저장소의 [Settings → Pages](https://github.com/teamprotofelix/Work_Craft_Internet/settings/pages)에서 **Deploy from a branch → main → /(root)**를 선택합니다.
2. Custom domain에 `workcraft.moip.ai.kr`을 등록합니다. 저장소의 `CNAME`에도 같은 이름을 사용합니다.
3. DNS에 `workcraft.moip.ai.kr`의 CNAME으로 `teamprotofelix.github.io`를 지정합니다. DNS 확인과 인증서 발급이 완료되면 **Enforce HTTPS**를 켭니다.

이 저장소에는 별도 CI 또는 빌드 워크플로가 없습니다. 최초 공개와 이후 갱신에는 GitHub Pages 자체 배포가 필요합니다.

## 원본

[WorkCraft main의 v4.2.0](https://github.com/teamprotofelix/WorkCraft/commit/92655f7962415fa6df62a19958b672c30baac043)을 기준으로 옮겼습니다. PDF.js와 함께 제공하는 CMap 및 표준 글꼴의 라이선스는 `vendor/pdfjs/`에 있습니다.
