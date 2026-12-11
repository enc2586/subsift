# Subsift 명세서

Dec 11, 2026

## 개요

Subsift는 내 유튜브 시청 기록(watch history)으로 구독 채널마다 통계를 내고, 카드를 한 장씩 스와이프해서 keep / unsubscribe를 고르는 개인용 웹앱이다. 모든 데이터는 브라우저 안에서만 처리하고, 실제 구독 취소는 맨 마지막에 사용자가 직접 승인할 때만 한다.

### 목표 (Goals)

- Google Takeout 파일만으로 구독 채널별 시청 통계를 계산한다.
- Slack unreads처럼 카드 한 장에 채널명, 썸네일, 내 통계를 보여주고 스와이프로 결정한다.
- 결정은 기기에 저장되어, 중간에 닫아도 이어서 할 수 있다.
- 마지막에 unsubscribe 목록을 (a) 링크 목록으로 내보내거나 (b) 본인 OAuth로 일괄 취소한다.
- 갤럭시탭 S10 Ultra의 브라우저에서 터치로 편하게 쓸 수 있다.

### 비목표 (Non-goals)

- 여러 사용자용 서비스, 회원가입, 서버 DB.
- 시청 기록을 서버로 보내는 분석, 외부 분석 도구(analytics), 광고.
- 추천 알고리즘이나 새 채널 추천.
- 구독 추가, 재생목록 관리, 댓글 등 구독 정리 외의 YouTube 기능.
- 유튜브 페이지를 자동으로 클릭하는 확장 프로그램이나 스크래핑.

## 데이터 입력과 형식

시청 기록은 Google Takeout에서만 얻을 수 있다. YouTube Data API v3는 2016년 9월부터 시청 기록(HL 재생목록)을 돌려주지 않는다 ([revision history](https://developers.google.com/youtube/v3/revision_history)).

### Takeout 파일 (필수)

Takeout에서 "YouTube 및 YouTube Music"만 고른다. 기록(history) 형식은 JSON을 권장하지만 기본값인 HTML도 지원한다. 앱은 Takeout 압축 파일(.zip 또는 .tgz, 분할된 -001/-002 여러 개 가능) 전체 또는 아래 두 파일을 받는다. 압축 파일은 스트리밍으로 읽고 필요한 파일만 꺼내므로, 동영상이 들어 있는 수 GB짜리 파일도 메모리에 올리지 않는다.

| 파일 | 내용 | 앱에서 쓰는 필드 |
| --- | --- | --- |
| `history/watch-history.json` | 시청 1회 = 배열 원소 1개 | `title`, `titleUrl`, `subtitles[0].name`, `subtitles[0].url`, `time`, `header`, `details` |
| `history/watch-history.html` (HTML로 받은 경우) | 시청 1회 = `outer-cell` 블록 1개 | 위와 같은 정보를 HTML에서 추출 (날짜는 계정 언어·시간대 표기) |
| `subscriptions/subscriptions.csv` | 구독 채널 1개 = 1행 | Channel Id, Channel Url, Channel Title ([schema](https://developers.google.com/data-portability/schema-reference/youtube)) |

파싱 규칙:

1. 채널 키는 채널 ID(`UC…`)다. 시청 기록에서는 `subtitles[0].url`의 `/channel/` 뒤를 잘라 쓴다.
2. `header`가 `YouTube Music`인 항목은 기본으로 뺀다 (설정에서 포함 가능).
3. `details`에 `From Google Ads`가 있는 항목(광고)은 뺀다.
4. `subtitles`가 없는 항목(삭제되거나 비공개된 영상)은 "채널 불명"으로 세고 통계에서는 뺀다.
5. `title`은 계정 언어에 따라 앞뒤 문구가 붙는다 (예: 한국어는 "…을(를) 시청했습니다."). 영상 제목이 필요하면 `titleUrl`의 영상 ID를 기준으로 하고, 문구 제거는 영어·한국어 두 가지만 처리한다.
6. `titleUrl`에 `/shorts/`가 있으면 Shorts로 표시한다.
7. CSV 머리글은 계정 언어로 바뀔 수 있으니 열 이름이 아니라 열 순서(0, 1, 2)로 읽는다. 빈 줄은 무시한다.
8. 수만 건 JSON도 버벅이지 않게 Web Worker에서 파싱한다.
9. 커뮤니티 게시물 조회("목록을 확인함", `/post/` 링크)나 검색처럼 영상 시청이 아닌 활동은 "시청 외 활동"으로 세고 통계에서는 뺀다.
10. zip·tgz 안의 폴더·파일 이름은 계정 언어로 바뀐다 (예: `YouTube 및 YouTube Music/시청 기록/시청 기록.html`, `구독정보/구독정보.csv`). 이름으로 먼저 찾고, 모르는 이름은 내용으로 판별한다. 검색 기록과 내 채널 CSV는 쓰지 않는다.

#### 실제 Takeout 확인 메모 (2026-12, 한국어 계정, HTML 형식)

- HTML 시각 표기: `2026. 12. 11. 오후 11:43:26 KST` (12시간제, 0 채움 없음). 시간대 약어로 UTC로 바꾼다.
- 제목 뒤 문구는 NBSP가 붙은 `\u00a0을(를) 시청했습니다.`
- **Shorts도 `watch?v=` 링크로 기록되어 `/shorts/`가 한 건도 없었다.** 규칙 6으로는 Shorts를 구분할 수 없으므로 `shortsRatio`는 사실상 쓸 수 없다 (JSON 형식도 같을 가능성이 높음).
- 광고 항목(`세부정보`)은 한 건도 없었다. 광고 판별은 영어·한국어 문구를 느슨하게 맞추는 수준으로 둔다.
- 채널 링크가 없는 시청(삭제·비공개 영상)이 전체의 10% 정도였다.

### YouTube Data API (선택)

| 용도 | 호출 | 인증 | 비용 |
| --- | --- | --- | --- |
| 썸네일, 구독자 수, 최근 업로드일 | `channels.list` (`part=snippet,statistics,contentDetails`, `id`에 최대 50개) | API 키 | 요청당 1 unit |
| 구독 ID 찾기 | `subscriptions.list` (`mine=true`, `maxResults=50`) | OAuth | 요청당 1 unit |
| 구독 취소 | `subscriptions.delete` (`id`=구독 ID, 채널 ID 아님) | OAuth, `youtube` 범위 | 1건당 50 units |

기본 할당량은 하루 10,000 units라서 취소는 하루 약 190건까지다 ([quota](https://developers.google.com/youtube/v3/determine_quota_cost)). API 키와 OAuth 클라이언트는 사용자의 GCP 프로젝트에서 만들고, 앱 설정 화면에 붙여 넣는다.

## 채널별 통계 정의

모든 통계는 구독 채널 기준으로, 위 파싱 규칙을 거친 시청 기록만 센다. 기준 시점(now)은 시청 기록의 가장 최근 시각으로 해서, 오래된 Takeout을 넣어도 통계가 일관되게 한다.

| 이름 | 정의 | 카드 표시 |
| --- | --- | --- |
| `totalWatches` | 이 채널 영상의 시청 횟수 전체 | "총 128회" |
| `watches90d` | 최근 90일 시청 횟수 | "최근 90일 12회" |
| `watches365d` | 최근 365일 시청 횟수 | 상세 보기 |
| `uniqueVideos` | 본 영상 수 (같은 영상 반복 제외) | 상세 보기 |
| `lastWatchedAt` | 마지막 시청 시각 | "마지막 시청 3주 전" |
| `firstWatchedAt` | 첫 시청 시각 | 상세 보기 |
| `share365d` | 최근 365일 전체 시청 중 이 채널 비율 | "내 시청의 2.1%" |
| `rank365d` | 구독 채널 중 `watches365d` 순위 | "구독 중 7위" |
| `monthly` | 최근 24개월 월별 시청 횟수 배열 | 스파크라인(sparkline) |
| `shortsRatio` | 시청 중 Shorts 비율 | 50% 이상일 때만 표시 |

### 제안 라벨 (suggestion)

각 카드에 앱이 제안을 붙인다. 결정은 항상 사용자가 한다. 기준값은 설정에서 바꿀 수 있게 상수로 둔다.

1. **본 적 없음:** `totalWatches = 0` → 취소 제안.
2. **오래 안 봄:** `lastWatchedAt`이 365일보다 전 → 취소 제안.
3. **뜸함:** `watches365d` 1\~2회 → 판단 보류.
4. **자주 봄:** `watches90d ≥ 5` 또는 `rank365d` 상위 20% → keep 제안.

### 카드 순서

기본 순서는 취소 가능성이 높은 순서다: 본 적 없음 → 오래 안 봄 → 뜸함 → 자주 봄. 같은 그룹 안에서는 `lastWatchedAt`이 오래된 순서. 정렬은 설정에서 이름순, 시청 많은 순으로 바꿀 수 있다.

## UI와 상호작용

화면은 네 개다: 불러오기, 요약, 카드 덱, 정리 결과. 기준 기기는 갤럭시탭 S10 Ultra의 Chrome(가로·세로 모두)이고, 데스크톱에서도 키보드로 쓸 수 있어야 한다.

1. **불러오기:** Takeout zip 또는 두 파일을 드래그·선택한다. "파일은 이 기기 밖으로 나가지 않습니다" 문구를 보여준다. 파싱 진행률과 결과(시청 n건, 구독 n개, 제외된 광고·Music n건)를 표시한다.
2. **요약:** 제안 라벨별 채널 수, 시청 기록 기간(처음\~마지막 날짜), "시작하기" 버튼.
3. **카드 덱:** 한 번에 카드 한 장.
   - 카드 내용: 썸네일(없으면 채널명 첫 글자), 채널명, 제안 라벨, 통계 3줄(총 시청, 최근 90일, 마지막 시청), 24개월 스파크라인, 구독자 수(API 키가 있을 때).
   - 오른쪽 스와이프 = keep, 왼쪽 = unsubscribe, 위 = 나중에(skip, 덱 끝으로).
   - 드래그 거리가 카드 너비의 30%를 넘으면 확정하고, 넘지 않으면 제자리로 돌아온다. 드래그 중 카드가 기울고 KEEP / UNSUB 도장이 비친다.
   - 버튼도 같이 둔다: ✕ 취소, ↺ 되돌리기, ✓ keep. 키보드는 ← → ↑, 되돌리기는 Z 또는 Backspace.
   - 카드를 탭하면 상세: 최근 본 영상 5개(제목, 날짜), `uniqueVideos`, `share365d`, 채널 열기 링크(새 탭).
   - 위쪽에 진행 막대("84 / 312")와 keep·unsub 개수.
4. **정리 결과:** unsubscribe로 고른 목록(썸네일, 이름, 결정 취소 버튼).
   - "링크 목록 내보내기": 채널 URL 목록을 텍스트·CSV로 복사·다운로드.
   - "YouTube에서 취소하기": OAuth 로그인 → 확인 대화상자("n개 채널 구독을 취소합니다") → 진행 상황과 성공·실패 목록. 할당량을 넘으면 남은 건은 대기로 두고 다음 날 이어서 하게 한다.
   - 결정 전체를 JSON으로 내보내기·가져오기.

되돌리기는 마지막 결정부터 차례로 제한 없이 할 수 있다. 실제 취소를 한 채널은 되돌리기 대상이 아니고, 결과 화면에서 "다시 구독하려면 채널 열기" 링크만 준다.

## 아키텍처

서버 코드 없는 정적 웹앱(static SPA)이다. 빌드 결과물을 홈서버에 올리고 Tailscale로 접속하거나, Termux에서 `localhost`로 띄워 쓴다.

### 기술 선택

- Vite + TypeScript. UI는 Svelte를 권장한다 (작고 빠름). React를 쓰려면 바꿔도 된다.
- zip 해제: `fflate`. 저장: IndexedDB (`idb` 또는 `idb-keyval`).
- 스와이프: Pointer Events로 직접 구현한다 (제스처 라이브러리 없이).
- OAuth: Google Identity Services의 token client(브라우저 전용, 액세스 토큰만). 리프레시 토큰은 받지 않는다.
- 테스트: Vitest(파서·통계), Playwright(카드 스와이프 1개 시나리오).

### 데이터 흐름

1. 파일 입력 → Web Worker가 zip/JSON/CSV 파싱 → 정규화된 시청 이벤트 `{videoId, channelId, watchedAt, isShorts}` 와 구독 목록.
2. 통계 모듈이 이벤트와 구독을 합쳐 채널별 `ChannelStats`를 만든다 (순수 함수).
3. 결과를 IndexedDB에 저장하고 원본 파일은 메모리에서 버린다.
4. API 키가 있으면 `channels.list`로 썸네일·구독자 수를 50개씩 받아 캐시한다.
5. 카드 덱에서 결정이 생길 때마다 바로 저장한다.
6. 실제 취소: OAuth 토큰 → `subscriptions.list`로 채널 ID → 구독 ID 매핑 → `subscriptions.delete`를 순서대로 호출하고, 결과를 큐에 기록한다.

### IndexedDB 저장소

| store | 키 | 내용 |
| --- | --- | --- |
| `channels` | channelId | 제목, URL, 썸네일 URL, 구독자 수, `ChannelStats` |
| `events` | 자동 증가 | 정규화된 시청 이벤트 (통계 재계산용, 삭제 가능) |
| `decisions` | channelId | `keep` / `unsub` / `skip`, 결정 시각 |
| `history` | 자동 증가 | 되돌리기용 결정 기록 |
| `unsubQueue` | channelId | 구독 ID, 상태(`pending`/`done`/`failed`), 오류 메시지 |
| `settings` | 고정 키 | API 키, OAuth 클라이언트 ID, 제안 기준값, Music 포함 여부 |

### 폴더 구조 (제안)

```
src/
  workers/parse.worker.ts   # zip/JSON/CSV 파싱
  lib/takeout.ts            # 파싱 규칙 (순수 함수)
  lib/stats.ts              # ChannelStats 계산 (순수 함수)
  lib/db.ts                 # IndexedDB 래퍼
  lib/youtube.ts            # channels.list, subscriptions.list/delete
  lib/auth.ts               # GIS token client
  ui/Import.svelte, Summary.svelte, Deck.svelte, Card.svelte, Result.svelte, Settings.svelte
tests/fixtures/             # 가짜 Takeout 샘플 (실제 기록 금지)
```

### 배포 메모

OAuth의 JavaScript origin은 `http://localhost` 또는 HTTPS 주소여야 한다. 홈서버에서 쓰려면 Tailscale MagicDNS 이름에 `tailscale cert`로 HTTPS를 붙이고 그 주소를 GCP OAuth 클라이언트에 등록한다. OAuth 앱은 testing 모드로 두고 본인 계정만 테스트 사용자로 넣는다.

## 개인정보 제약

시청 기록은 어떤 경우에도 기기 밖으로 나가지 않는다. 앱이 외부로 보내는 요청은 Google API 호출뿐이고, 거기에도 채널 ID와 구독 ID만 담긴다.

1. **외부 전송 금지:** 분석 도구, 에러 리포팅(Sentry 등), 폰트·아이콘 CDN을 쓰지 않는다. 모든 의존성은 번들에 포함한다.
2. **CSP:** `connect-src`는 `'self'`, `https://www.googleapis.com`, `https://oauth2.googleapis.com`만 허용한다. `script-src`는 `'self'`와 GIS 스크립트(`https://accounts.google.com`)만 허용한다. 이미지는 `'self'`, `https://yt3.ggpht.com`, `https://*.googleusercontent.com`, `data:`.
3. **최소 권한:** 통계와 썸네일은 API 키만 쓴다. OAuth는 사용자가 "YouTube에서 취소하기"를 누를 때만 요청하고, 범위는 `https://www.googleapis.com/auth/youtube` 하나다.
4. **토큰:** 액세스 토큰은 메모리에만 두고 IndexedDB·localStorage에 저장하지 않는다. 취소가 끝나면 `google.accounts.oauth2.revoke`로 철회한다.
5. **확인 없는 쓰기 금지:** `subscriptions.delete`는 확인 대화상자에서 개수를 보여주고 사용자가 승인한 뒤에만 호출한다. 자동 실행이나 백그라운드 실행은 없다.
6. **삭제 기능:** 설정에 "이 기기의 Subsift 데이터 모두 삭제" 버튼을 둔다 (IndexedDB 전체 삭제).
7. **키 보관:** API 키와 클라이언트 ID는 사용자가 설정에 입력한다. 저장소나 빌드 결과물에 넣지 않는다.
8. **테스트 데이터:** 저장소에는 가짜 Takeout 샘플만 둔다. 실제 시청 기록 파일은 `.gitignore`로 막는다.

## 마일스톤

마일스톤은 순서대로 진행하고, 각 단계가 끝나면 인수 조건의 해당 항목을 통과해야 다음으로 넘어간다. M1\~M3만 있어도 링크 내보내기로 쓸 수 있는 제품이다.

1. **M0 준비:** Vite + TS + Svelte 프로젝트, 린트·포맷터, Vitest, 가짜 Takeout 샘플(시청 300건, 구독 40개, 광고·Music·삭제된 영상·Shorts 포함, 한국어·영어 제목 각각).
2. **M1 파서와 통계:** `takeout.ts`, `stats.ts`, Web Worker, 단위 테스트. UI 없이 콘솔에 채널별 통계 표를 찍는 개발용 페이지.
3. **M2 카드 덱:** 불러오기·요약·카드 덱 화면, 스와이프·버튼·키보드, 되돌리기, IndexedDB 저장과 이어하기.
4. **M3 결과와 내보내기:** 정리 결과 화면, 링크 목록·CSV·결정 JSON 내보내기와 가져오기, 설정(기준값, Music 포함, 데이터 삭제).
5. **M4 썸네일:** 설정에 API 키 입력, `channels.list` 50개 단위 조회와 캐시, 키가 없으면 글자 아바타.
6. **M5 OAuth 일괄 취소:** GIS token client, 구독 ID 매핑, 확인 대화상자, 순차 삭제와 재시도, 할당량 초과(`quotaExceeded`) 시 대기 후 다음 날 이어하기, 토큰 철회.
7. **M6 마무리:** CSP 헤더, PWA(홈 화면 추가, 오프라인), README(Takeout 받는 법, GCP 키 만드는 법, 홈서버 배포).

## 인수 조건

각 항목은 자동 테스트나 손으로 확인할 수 있는 결과로 판단한다.

### 파서와 통계 (M1)

- [ ] 가짜 샘플에서 광고, YouTube Music, 채널 불명 항목이 각각 정확한 개수만큼 제외된다.
- [ ] 한국어·영어 계정 샘플 모두 같은 채널 ID로 묶인다.
- [ ] CSV 머리글을 다른 언어로 바꿔도 구독 목록이 똑같이 읽힌다.
- [ ] 통계 표의 모든 값이 손으로 계산한 기대값과 일치한다 (Vitest).
- [ ] 시청 10만 건 JSON을 파싱하는 동안 UI가 멈추지 않고, 탭에서 10초 안에 끝난다.

### 카드 덱 (M2\~M3)

- [ ] 오른쪽·왼쪽·위 스와이프, 버튼, 키보드가 모두 같은 결정을 기록한다.
- [ ] 30% 미만 드래그는 결정 없이 제자리로 돌아온다.
- [ ] 되돌리기를 연속으로 눌러 첫 결정까지 되돌릴 수 있다.
- [ ] 탭을 닫았다 다시 열면 마지막 카드부터 이어진다.
- [ ] 링크 내보내기 결과가 unsubscribe로 고른 채널과 정확히 같다.
- [ ] 갤럭시탭 S10 Ultra Chrome의 가로·세로 화면에서 카드가 잘리지 않는다.

### API와 OAuth (M4\~M5)

- [ ] API 키가 없어도 모든 화면이 동작한다.
- [ ] 썸네일 조회는 채널 50개당 요청 1번이다.
- [ ] 확인 대화상자에서 취소하면 `subscriptions.delete`가 한 번도 호출되지 않는다 (네트워크 로그로 확인).
- [ ] 할당량 초과 시 남은 채널이 `pending`으로 남고, 다음 실행에서 이어진다.
- [ ] 새로고침 후 액세스 토큰이 어디에도 남아 있지 않다.

### 개인정보 (M6)

- [ ] 파일을 불러와 덱을 끝까지 넘기는 동안 네트워크 요청이 같은 출처(self)와 googleapis.com 외에는 없다.
- [ ] "데이터 모두 삭제" 후 IndexedDB가 비어 있다.
- [ ] 저장소에 실제 시청 기록, API 키, 클라이언트 ID가 없다.

## 참고

- [YouTube Data API quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)
- [YouTube Data API revision history](https://developers.google.com/youtube/v3/revision_history)
- [Data Portability schema: YouTube subscriptions](https://developers.google.com/data-portability/schema-reference/youtube)
- [Takeout YouTube export guide](https://takeoutday.org/guides/how-to-export-youtube-data)
