# WorkCraft v4.3.3 결과 스튜디오 검증

기준은 main `44eeabe`입니다. 로컬 HTTP 서버와 Chromium 158에서 합성 자료를 사용했습니다.

`WORKCRAFT_CHROMIUM=/tmp/chromium node scripts/test-touch-studio.cjs`

| 대상 | 확인 내용 |
| --- | --- |
| 화면 결과 | 1440×900 라이트, 360×800 다크에서 짧은 문서와 1,100행 이상의 문서를 확인했습니다. 18px 이상 본문과 클립보드 내용을 원문과 대조했습니다. |
| 파일 결과 | 390×844 및 1280×800 PDF, 800×600 다크 HWPX, 360×800 TXT에서 첫 화면 버튼과 가로 넘침을 검사했습니다. PDF 및 HWPX는 파일 서명, TXT 및 CSV는 다운로드 내용, CSV는 표 행 수도 검사했습니다. |
| 조작 | 초기 포커스, Enter 복사·다운로드, 상세 정보 열기, Esc 닫기, PDF에서 HWPX로 전환, 전체 실행 ZIP을 확인했습니다. |
| 회귀 | 네이티브 전체 화면과 집중 모드, 실행 중 제한, 터치, 오프라인 PDF, 서비스워커 업데이트, 모의 LLM을 사용한 기본 설계도 15종을 확인했습니다. |
| 캐시 | `4.3.3-5602c91b860a39e1`의 259개 파일을 SHA-256으로 대조했습니다. |

[PC 화면 결과](docs/result-studio/screen1440.png) · [모바일 화면 결과](docs/result-studio/screen360.png) · [모바일 PDF](docs/result-studio/pdf390.png) · [태블릿 HWPX](docs/result-studio/hwpx800.png)

실기기, 스크린리더 음성 출력, 운영체제 공유 시트, 외부 LLM과의 실통신은 검증하지 않았습니다. 본문 미리보기 한도는 기존 40,000자입니다.

---

# WorkCraft v4.3.2 자체 검증

기준은 WorkCraft Internet `main` 커밋 `b95987747f7d18b57aeb265f9c40e2e566c01c91a11bbeb13e7c9011c7dbe183`입니다. 로컬 HTTP 서버와 헤드리스 Chromium 158을 사용했습니다.

## Chromium 결과

실행 명령은 `WORKCRAFT_CHROMIUM=/tmp/chromium node scripts/test-touch-studio.cjs`입니다. 전체 시험을 통과했습니다.

| 범위 | 확인한 동작 |
| --- | --- |
| 카드 메뉴 | ⋯, 우클릭, 길게 누르기, Shift+F10 및 Context Menu 키로 열기, 비모달 표시, 선택 카드 옆 배치, 확대 후 글자 크기 유지, Esc·바깥 클릭·돌아가기로 닫기, 키보드 포커스 복원 |
| 카드 편집 | 메뉴 열기·닫기 전후 저장값·카드 위치·Undo 상태 일치, 복사, 삭제 취소·승인, Undo·Redo, 앞·뒤에 추가, 연결과 연결 선택 취소, 완료된 출력의 메뉴에서 PDF 다운로드 |
| 실제 전체 화면 | `document.fullscreenElement.id === 'studioRoot'` 확인. 보관함에서 클릭·마우스 드래그로 카드 추가, 저장·기본 설계도 불러오기, 설정·원문 편집, 설계도 저장·JSON 내보내기·파일 선택 가져오기, 실행·중단·기록, 결과 다운로드, 새 작업, 전체 화면 종료 |
| 작업 교체 | 원문이 있는 작업에서 교체를 취소한 뒤 입력값 유지, 교체 승인 후 기본 설계 열기, 설계도 JSON에 입력 원문 없음 |
| 집중 모드 | API를 거부하거나 비활성화한 두 경우에서 집중 모드 진입 및 종료, 보관함 열기, 실제 전체 화면 요소가 비어 있는 상태 확인 |
| 입력·모바일 | 마우스와 키보드, CDP 터치로 드래그와 핀치·길게 누르기, 터치 보관함 드래그, 화면 폭 변경 후 입력값 유지. 라이트·다크·시스템 테마 복원 및 더보기·미니맵 확인 |
| 실행 및 결과 | 입력·결과 스튜디오, 승인 대기 중 편집 제한 및 중단, PDF 생성·미리보기·확대·개별 다운로드, 결과 ZIP, 파일 선택 및 PDF 페이지 범위 재시도 |
| 조건 분기와 LLM | 내부 경로를 건너뛸 때 외부 전송 0건, 선택 경로의 자료 누락 및 오프라인 확인, 승인 전 요청 차단, 모의 API 전송과 심사품질 판본 확인. 기본 설계도 15개를 모의 LLM으로 실행 |
| PWA | 하위 경로의 Manifest와 활성 서비스 워커, 네트워크가 차단된 상태의 PDF 처리, 대기 업데이트 감지, 자료나 결과가 있는 경우 업데이트 차단, 정리 후 캐시 전환 |
| 정적 배포 | 배포 파일 259개 SHA-256 일치. WebP와 PDF.js Worker·CMap·글꼴을 프리캐시에 포함. CNAME과 Manifest가 기준판과 바이트 단위로 일치. JavaScript 구문 및 diff 검사 통과 |

Chromium은 아래 7개 해상도와 800×1280에서 회귀 검사했습니다. 아래 7개 해상도에서는 툴바 가로 넘침과 메뉴가 캔버스 바깥으로 벗어나지 않는지도 확인했습니다.

## 기본 캔버스 높이 비교

| 화면 | v4.3.1 | v4.3.2 |
| --- | ---: | ---: |
| 360×800 | 656px | 656px |
| 390×844 | 700px | 700px |
| 800×600 | 407px | 407px |
| 1024×768 | 575px | 575px |
| 1280×800 | 627px | 627px |
| 1440×900 | 727px | 727px |
| 1920×1080 | 907px | 907px |

1440×900에서 두 버전을 교대로 3회씩 측정했습니다. 합성 카드 64개를 표시하고 회차마다 60회 카메라를 움직였으며 초기 6개 프레임을 제외했습니다. 카메라 프레임 간격 p95는 기준판 33.4–66.8ms, 변경판 33.5–50.0ms였습니다. 변경판의 초기 렌더링은 25–73ms, 기준판은 32–59ms로 측정 편차가 있었습니다. 터치 기기의 체감 성능을 판단할 수 있는 수치는 아닙니다.

## 화면

[변경 전 카드 메뉴](docs/interactive-sketchbook/01-before-modal.jpg) · [변경 후 카드 메뉴](docs/interactive-sketchbook/02-after-card-actions.jpg) · [PC 전체 화면 카드 보관함](docs/interactive-sketchbook/03-fullscreen-card-library.jpg) · [태블릿 전체 화면 설계도 보관함](docs/interactive-sketchbook/04-fullscreen-design-library.jpg) · [모바일 다크 테마](docs/interactive-sketchbook/05-mobile-dark-card-actions.jpg)

물리 프로젝터, Android·iPad 실기기와 설치 화면, Safari·Edge의 네이티브 전체 화면, 운영체제의 실제 공유·파일 선택 UI, 외부 LLM 실서비스는 검증 범위 밖입니다. 브라우저나 운영체제가 외부 UI를 여는 과정에서 네이티브 전체 화면을 강제로 종료할 수 있습니다. Chromium의 전체 화면 파일 선택·다운로드 흐름은 자동화로 확인했습니다.

GitHub Actions는 사용하지 않았습니다.
