# Subsift 명세서

Dec 11, 2026 (Dec 12 개정: 로컬 분석 서버와 상세 분석 추가. Dec 13 개정: 누구나 쓰는 공개 웹 앱으로 전환)

## 개요

Subsift는 내 유튜브 시청 기록(watch history)으로 구독 채널마다 통계를 내고, 카드를 한 장씩 스와이프해서 유지 / 구독 취소를 고르는 웹앱이다. 처음에는 저장소를 받아 직접 돌리는 개인용 도구였고, 지금은 **누구나 휴대폰 브라우저에서 Takeout 파일만 올려 쓰는 공개 서비스**가 기본이다.

시청 기록 파일은 **브라우저 안에서만** 연다. 서버는 채널 ID와 영상 ID로 YouTube의 공개 정보(썸네일, 채널 활동, 영상 길이)만 찾아 준다. 실제 구독 취소는 맨 마지막에 사용자가 직접 승인할 때만 한다.

세 가지 방식으로 쓸 수 있다.

- **공개 서비스(기본):** `cloud/` 서버가 앱을 내려주고 `api/v1/*`로 공개 정보를 조회해 준다. 운영자의 API 키를 쓰고 결과는 모든 사용자가 같이 쓰는 캐시에 둔다. 사용자는 API 키나 GCP 프로젝트가 필요 없다. 배포는 [HOSTING.md](HOSTING.md).
- **로컬 분석 서버:** Takeout 파일을 Mac의 `private/inbox/` 폴더에 넣으면 로컬 서버가 분석하고 결과를 태블릿 브라우저에 내려준다(저장소 주인의 개인 사용 방식). 배포는 [DEPLOY.md](DEPLOY.md).
- **정적 호스팅:** 빌드 결과물만 올리고 브라우저에 파일을 올린다. 썸네일은 설정에 본인 API 키를 넣어야 보이고, 영상 길이·채널 활동은 없다.

### 목표 (Goals)

- Google Takeout 파일만으로 구독 채널별 시청 통계를 계산한다.
- Takeout을 처음 들어 보는 휴대폰 사용자도 온보딩만 따라 하면 파일을 받아 올 수 있다(그림 안내, 기다리는 동안 돌아와도 이어지는 진행 상태).
- 서버는 공개 정보만 ID로 조회하고, 할당량이 떨어져도 앱은 그 정보 없이 동작한다.
- Slack unreads처럼 카드 한 장에 채널명, 썸네일, 내 통계를 보여주고 스와이프로 결정한다.
- 결정은 기기에 저장되어, 중간에 닫아도 이어서 할 수 있다.
- 마지막에 구독 취소 목록을 (a) 채널 링크로 하나씩 열거나 내보내고, (b) 운영자가 OAuth를 열어 두었으면 본인 계정으로 일괄 취소한다.
- 휴대폰(360px~)부터 태블릿·데스크톱까지 터치와 키보드로 편하게 쓸 수 있다. 한국어와 영어를 지원한다.

### 비목표 (Non-goals)

- 회원가입, 서버에 시청 기록 저장, 사용자 간 공유.
- 시청 기록을 기기 밖으로 보내는 분석, 외부 분석 도구(analytics), 에러 리포팅.
- 결정 버튼 근처나 직접 띄우는 팝업의 광고. 광고는 앱과 다른 출처의 sandbox iframe에서만, 통계 화면 끝과 쉬는 창에만 둔다([MONETIZATION.md](MONETIZATION.md)).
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

### Takeout에 들어 있는 것 (실제 한국어 계정 내보내기, 2026-12)

"YouTube 및 YouTube Music"을 모든 항목 포함으로 내보냈을 때의 구성이다. 앱이 쓰는 것은 굵게 표시한 두 파일뿐이고, 나머지는 읽지 않는다(동영상은 스트리밍 중 건너뛴다).

| 폴더/파일 | 내용 | 열(머리글) | 앱 |
| --- | --- | --- | --- |
| **`시청 기록/시청 기록.html`** | 시청·조회 1건 = `outer-cell` 1개. 제목 링크(`watch?v=`), 채널 링크(`/channel/UC…`), 시각, "제품: YouTube / YouTube Music" | — | 사용 |
| **`구독정보/구독정보.csv`** | 구독 채널 1개 = 1행 | 채널 ID, 채널 URL, 채널 제목 | 사용 |
| `재생목록/재생목록.csv` | 내 재생목록 목록 | 재생목록 ID, 제목·설명, 공개 상태, 생성·수정 시각 등 | — |
| `재생목록/<재생목록 제목>.csv` | 재생목록마다 담긴 영상 | 동영상 ID, 추가 시각 | — |
| `댓글/댓글.csv` | 내가 쓴 댓글 | 댓글 ID, 채널 ID, 동영상 ID, 댓글 텍스트, 작성 시각 | — |
| `실시간 채팅/실시간 채팅.csv` | 내가 쓴 실시간 채팅 | 채널 ID, 동영상 ID, 채팅 텍스트, 시각 | — |
| `동영상/…mp4`, `동영상 메타데이터/*.csv` | 내가 올린 영상 파일과 메타데이터(길이, 위치 등) | — | — (수 GB, 건너뜀) |
| `채널/*.csv` | 내 채널 설정(제목, URL, 이미지, 기본값) | — | — |
| `music (library and uploads)/music library songs.csv` | YouTube Music 보관함 노래 | 동영상 ID, 노래·앨범·아티스트 | — |

시청 기록에 **없는** 것: 실제로 몇 초를 봤는지(시청 시간), 영상 길이, 구독한 날짜, 좋아요, 검색 기록(따로 고르지 않으면). 그래서 영상 길이는 API로 받고, "시청 시간"은 영상 길이 합계로 추정한다(상한값).

### YouTube Data API (선택)

| 용도 | 호출 | 인증 | 비용 |
| --- | --- | --- | --- |
| 썸네일, 핸들, 채널 소개, 구독자 수, 영상 수, 채널 개설일 | `channels.list` (`part=snippet,statistics`, `id`에 최대 50개) | API 키 | 요청당 1 unit |
| 채널 최근 업로드(마지막 업로드일, 지난 90·365일 업로드 수, 최근 영상 6개의 제목·썸네일·날짜) | `playlistItems.list` (`part=snippet,contentDetails`, `playlistId`=업로드 재생목록 `UU…`, `maxResults=50`) | API 키 (서버) | 채널당 1 unit |
| 최근 영상 6개의 조회수·길이 | `videos.list` (`part=contentDetails,statistics`, `id`에 최대 50개) | API 키 (서버) | 요청당 1 unit (채널 약 8개당 1) |
| 영상 길이 | `videos.list` (`part=contentDetails`, `id`에 최대 50개) | API 키 (서버) | 요청당 1 unit |
| 구독 ID 찾기 | `subscriptions.list` (`mine=true`, `maxResults=50`) | OAuth | 요청당 1 unit |
| 구독 취소 | `subscriptions.delete` (`id`=구독 ID, 채널 ID 아님) | OAuth, `youtube` 범위 | 1건당 50 units |

기본 할당량은 하루 10,000 units라서 취소는 하루 약 190건까지다 ([quota](https://developers.google.com/youtube/v3/determine_quota_cost)). 상세 분석은 구독 채널의 영상만 받는다. 구독 500개, 그 채널들에서 본 영상 5만 개라면 약 10 + 500 + 60 + 1,000 = 1,570 units로 하루 안에 끝난다. 서버는 하루 사용량을 `dailyQuota`(기본 9,000) 아래로 지키고, 넘으면 다음 날(태평양 시간 기준) 이어서 받는다. 결과는 캐시해서 다시 받지 않는다(채널 정보는 7일마다 갱신).

API 키와 OAuth 클라이언트는 사용자의 GCP 프로젝트에서 만든다. 서버 모드에서는 `private/config.json`에, 정적 모드에서는 앱 설정 화면에 넣는다.

## 채널별 통계 정의

모든 통계는 구독 채널 기준으로, 위 파싱 규칙을 거친 시청 기록만 센다. 기준 시점(now)은 시청 기록의 가장 최근 시각으로 해서, 오래된 Takeout을 넣어도 통계가 일관되게 한다.

| 이름 | 정의 | 카드 표시 |
| --- | --- | --- |
| `totalWatches` | 이 채널 영상의 시청 횟수 전체 | "총 128회" |
| `watches90d` | 지난 90일 시청 횟수 | "지난 90일 12회" |
| `watches365d` | 지난 365일 시청 횟수 | 상세 보기 |
| `uniqueVideos` | 본 영상 수 (같은 영상 반복 제외) | 상세 보기 |
| `lastWatchedAt` | 마지막 시청 시각 | "마지막 시청 3주 전" |
| `firstWatchedAt` | 첫 시청 시각 | 상세 보기 |
| `share365d` | 지난 365일 전체 시청 중 이 채널 비율 | "내 시청의 2.1%" |
| `rank365d` | 구독 채널 중 `watches365d` 순위 | "구독 중 7위" |
| `monthly` | 지난 24개월 월별 시청 횟수 배열 | 스파크라인(sparkline) |
| `shortsRatio` | 시청 중 Shorts 비율. 영상 길이를 알면 3분(180초) 이하 영상의 비율, 모르면 `/shorts/` 링크 비율 | 50% 이상일 때만 표시 |
| `formats` | 숏폼과 롱폼을 따로 센 시청 횟수(전체·365일). 3분 이하면 숏폼, 길이가 더 길거나 라이브(0초)면 롱폼, `/shorts/` 링크는 길이와 무관하게 숏폼. 길이를 모르면 어느 쪽에도 넣지 않는다 | 카드 "롱폼 위주 · 지난 1년 숏폼 3회 · 롱폼 12회", 상세·분석 패널 |
| `watchTimeSec` | (서버, API 키) 본 영상 길이의 합. 같은 영상을 다시 보면 다시 더한다. Takeout에 실제 시청 시간이 없으므로 **상한값** | "약 12시간 시청" |
| `watchTime365dSec` | (서버, API 키) 지난 365일 기준 같은 값 | 상세 보기 |
| `durationCoverage` | (서버, API 키) 시청 중 영상 길이를 아는 비율 (삭제·비공개 영상은 모름) | 화면에 표시하지 않음 (내부 값) |
| `activity.lastUploadAt` | (서버, API 키) 채널의 마지막 업로드 시각 (없으면 "업로드 없음") | "마지막 업로드 2년 전" |
| `activity.uploads90d/365d` | (서버, API 키) 분석 시점 기준 지난 90·365일 업로드 수 (최신 50개 기준) | 상세 보기 |

### 제안 라벨 (suggestion)

각 카드에 앱이 제안을 붙인다. 결정은 항상 사용자가 한다. 기준값은 설정에서 바꿀 수 있게 상수로 둔다.

1. **본 적 없음:** `totalWatches = 0` → 구독 취소 제안.
2. **오래 안 봄:** `lastWatchedAt`이 365일보다 전 → 구독 취소 제안.
3. **뜸함:** `watches365d` 1\~2회 → 판단 보류.
4. **자주 봄:** `watches90d ≥ 5` 또는 `rank365d` 상위 20% → keep 제안.
5. **채널 활동 중단:** (서버, API 키) 채널의 마지막 업로드가 `staleDays`(365일)보다 전이거나 업로드가 없음 → 구독 취소 제안. 3·4번이 아닌 경우(뜸함·보통)에만 붙고, 1·2·4번을 덮어쓰지 않는다.

### 카드 순서

기본 순서는 취소 가능성이 높은 순서다: 본 적 없음 → 오래 안 봄 → 채널 활동 중단 → 뜸함 → 보통 → 자주 봄. 같은 그룹 안에서는 `lastWatchedAt`이 오래된 순서. 정렬은 설정에서 이름순, 시청 많은 순으로 바꿀 수 있다.

## 내 시청 통계 (`#insights`)

요약 화면의 "내 시청 통계"에서 연다. 구독 채널만이 아니라 **남은 시청 기록 전체**(모든 채널)를 쓴다. 계산은 `src/lib/insights.ts`(순수 함수), 시간대는 기기 시간대 기준이고 "지난 365일"의 기준 시각은 마지막 시청이다.

| 항목 | 정의 |
| --- | --- |
| 요약 타일 | 총 시청·영상·채널 수, 시청한 날 하루 평균과 시청한 날 비율, 구독 채널 비중, 다시 본 비율, 심야(0\~5시)·주말 비중, 최장 연속 시청 일수와 현재 연속 일수, 가장 많이 본 하루, 새로 본 채널(90일), 상위 10개 채널 집중도(365일) |
| 세션 | 30분 넘게 쉬면 새 세션. 세션당 평균 영상 수, 10개 이상 몰아보기 횟수, 가장 긴 세션(영상 수, 첫 시청\~마지막 시청 시간) |
| 언제 보나요 | 요일 × 시간대 7×24 히트맵(한 색의 진하기), 칸을 누르면 횟수 |
| 달마다 | 월별 시청 막대, 막대를 누르면 구독 채널 비중·채널 수·새 채널 수. 표로 보기 제공 |
| 많이 본 채널 | 지난 365일 상위 10개, 구독하지 않은 채널 표시 |
| 구독 안 했는데 자주 보는 채널 | 지난 365일 3회 이상, 구독하지 않은 채널 상위 10개 |
| 여러 번 본 영상 | 2회 이상 본 영상 상위 10개 |
| 숏폼 · 롱폼 | 지난 365일·전체의 숏폼 횟수와 롱폼 횟수(따로 셈), 어느 쪽을 더 봤는지 한 줄, 길이를 모르는 횟수. 월별 표에도 두 열. 하나도 모르면 안내 문구 |
| 시청 시간 (서버 분석, 영상 길이를 아는 경우) | 지난 365일 영상 길이 합계(상한값)와 길이 확인 비율 |

채널 이름은 시청 기록 HTML·JSON의 채널 이름(가장 최근 것)을 쓰고, 없으면 구독 목록의 제목을 쓴다. 이 값을 담기 위해 `WatchEvent.channelTitle`이 생겼고, 서버는 `PARSER_REVISION`이 바뀌면 같은 Takeout도 다시 분석한다.

## UI와 상호작용

화면은 네 개다: 불러오기, 요약, 카드 덱, 정리 결과. 기준 기기는 갤럭시탭 S10 Ultra의 Chrome(가로·세로 모두)이고, 데스크톱에서도 키보드로 쓸 수 있어야 한다.

1. **불러오기:** 서버 모드에서는 앱을 열면 서버의 분석 결과를 자동으로 불러온다. 아직 없으면 "`private/inbox` 폴더에 Takeout을 넣으면 자동으로 분석해요" 안내와 서버의 진행률을 보여준다. 정적 모드(또는 "파일 직접 불러오기")에서는 Takeout zip 또는 두 파일을 드래그·선택하고 "파일은 이 기기 밖으로 나가지 않아요" 문구를 보여준다. 파싱 진행률과 결과(시청 n건, 구독 n개, 제외된 광고·Music n건)를 표시한다.
2. **요약:** 제안 라벨별 채널 수, 시청 기록 기간(처음\~마지막 날짜), "시작하기" 버튼. 서버 모드에서는 분석한 파일과 시각, 상세 분석 상태(완료 / 할당량 때문에 남은 영상·채널 수 / 오류)를 보여주고, 서버에 새 분석이 생기면 "새 분석 결과가 있어요 · 불러오기" 배너를 띄운다(결정은 유지).
3. **카드 덱:** 한 번에 카드 한 장.
   - 카드 내용: 썸네일(없으면 채널명 첫 글자), 채널명, 제안 라벨, 통계 3줄(총 시청, 지난 90일, 마지막 시청), 24개월 스파크라인, 구독자 수(API 키가 있을 때). 상세 분석이 있으면 추정 시청 시간과 마지막 업로드도 보인다.
   - 오른쪽 스와이프 = keep, 왼쪽 = unsubscribe, 위 = 나중에(skip, 덱 끝으로).
   - 드래그 거리가 카드 너비의 30%를 넘으면 확정하고, 넘지 않으면 제자리로 돌아온다. 드래그 중 카드가 기울고, 드래그 거리에 비례해 카드 전체가 선택한 동작의 색으로 채워지며 가운데에 아이콘과 라벨(Keep / 구독 취소 / 나중에)이 보인다.
   - 버튼도 같이 둔다: ✕ 구독 취소, ↺ 되돌리기, ✓ keep. 키보드는 ← → ↑, 되돌리기는 Z 또는 Backspace.
   - 카드를 탭하면 상세: 최근 본 영상 5개(제목, 날짜, `/shorts/` 링크이거나 길이가 3분 이하면 `숏폼` 칩), `uniqueVideos`, `share365d`, 채널 열기 링크(새 탭). 상세 분석이 있으면 시청 시간(전체·365일, 상한값이라는 설명).
   - 위쪽에 진행 막대("84 / 312")와 keep·unsub 개수.
4. **정리 결과:** unsubscribe로 고른 목록(썸네일, 이름, 결정 취소 버튼).
   - "링크 목록 내보내기": 채널 URL 목록을 텍스트·CSV로 복사·다운로드.
   - "YouTube에서 구독 취소하기": OAuth 로그인 → 확인 대화상자("n개 채널 구독을 취소해요") → 진행 상황과 성공·실패 목록. 할당량을 넘으면 남은 건은 대기로 두고 다음 날 이어서 하게 한다.
   - 결정 전체를 JSON으로 내보내기·가져오기.

되돌리기는 마지막 결정부터 차례로 제한 없이 할 수 있다. 실제 취소를 한 채널은 되돌리기 대상이 아니고, 결과 화면에서 "다시 구독하려면 채널 열기" 링크만 준다.

## 아키텍처

브라우저 앱(static SPA)과, 선택적인 **로컬 분석 서버**(Node, 의존성 없음)로 이루어진다.

- 서버 모드: 내 Mac에서 `npm run serve`가 `127.0.0.1:4180`에 앱(`dist/`)과 분석 API를 함께 띄우고, `tailscale serve`로 tailnet 안에서만 HTTPS로 연다. 태블릿은 그 주소로 접속한다.
- 정적 모드: 빌드 결과물만 아무 정적 서버(nginx, `tailscale serve <폴더>`, Termux)에 올린다. 앱은 서버 API가 없으면 자동으로 정적 모드로 동작한다.

### 기술 선택

- Vite + TypeScript. UI는 Svelte를 권장한다 (작고 빠름). React를 쓰려면 바꿔도 된다.
- zip 해제: `fflate`. 저장: IndexedDB (`idb` 또는 `idb-keyval`).
- 스와이프: Pointer Events로 직접 구현한다 (제스처 라이브러리 없이).
- OAuth: Google Identity Services의 token client(브라우저 전용, 액세스 토큰만). 리프레시 토큰은 받지 않는다.
- 서버: Node 내장 모듈만 쓴다(`node:http`, `node:zlib`, `fs.watch`). TypeScript는 Node의 타입 스트리핑으로 바로 실행하고, 파서는 브라우저와 같은 `src/lib` 코드를 쓴다.
- 테스트: Vitest(파서·통계·서버), Playwright(카드 스와이프, 서버 모드는 API를 흉내 내서).

### 데이터 흐름

1. 파일 입력 → Web Worker가 zip/JSON/CSV 파싱 → 정규화된 시청 이벤트 `{videoId, channelId, watchedAt, isShorts}` 와 구독 목록.
2. 통계 모듈이 이벤트와 구독을 합쳐 채널별 `ChannelStats`를 만든다 (순수 함수).
3. 결과를 IndexedDB에 저장하고 원본 파일은 메모리에서 버린다.
4. API 키가 있으면 `channels.list`로 썸네일·구독자 수를 50개씩 받아 캐시한다.
5. 카드 덱에서 결정이 생길 때마다 바로 저장한다.
6. 실제 취소: OAuth 토큰 → `subscriptions.list`로 채널 ID → 구독 ID 매핑 → `subscriptions.delete`를 순서대로 호출하고, 결과를 큐에 기록한다.

서버 모드의 흐름:

1. `private/inbox/`에 Takeout(.zip/.tgz, 분할 파일 가능)을 넣는다. 서버가 폴더를 감시하다가 파일 크기가 더 이상 바뀌지 않으면 분석을 시작한다.
2. 같은 파서로 시청 이벤트와 구독 목록을 만들고, 곧바로 `private/out/analysis.json.gz`로 저장한다(캐시된 상세 데이터 포함). 앱은 이때부터 쓸 수 있다.
3. API 키가 있으면 `channels.list` → `playlistItems.list` → `videos.list`(최근 영상 조회수, 그다음 본 영상 길이: 구독 채널 먼저, 이어서 구독하지 않은 채널의 영상까지 전부) 순서로 상세 데이터를 받아 `private/cache/youtube.json`에 쌓고, 새 데이터가 생기면 분석 파일을 다시 쓴다(분석 `id`가 바뀜). 할당량이 다하면 멈추고 1시간마다 다시 시도한다.
4. 앱은 `api/status`로 상태를 보고, `api/analysis`를 받아 브라우저에서 통계를 계산해 IndexedDB에 저장한다(결정은 브라우저에 남는다).

| 서버 API (상대 경로) | 내용 |
| --- | --- |
| `GET api/status` | 상태(idle/analyzing/enriching/error), 진행률, 분석 id, 상세 분석 상태 |
| `GET api/analysis` | 분석 결과 JSON(gzip). 타입은 `src/lib/analysis.ts` |
| `GET api/config` | OAuth 클라이언트 ID와 API 키 유무. **API 키 자체는 보내지 않는다** |
| `POST api/analyze` | 폴더를 다시 읽고 분석을 다시 실행 |

### IndexedDB 저장소

| store | 키 | 내용 |
| --- | --- | --- |
| `channels` | channelId | 제목, URL, 썸네일 URL, 구독자 수, `ChannelStats` |
| `events` | 자동 증가 | 정규화된 시청 이벤트 (통계 재계산용, 삭제 가능) |
| `decisions` | channelId | `keep` / `unsub` / `skip`, 결정 시각 |
| `history` | 자동 증가 | 되돌리기용 결정 기록 |
| `unsubQueue` | channelId | 구독 ID, 상태(`pending`/`done`/`failed`), 오류 메시지 |
| `settings` | 고정 키 | API 키, OAuth 클라이언트 ID, 제안 기준값, Music 포함 여부 |

### `private/` 폴더 (git 제외)

| 경로 | 내용 |
| --- | --- |
| `private/inbox/` | Takeout 파일을 넣는 곳 |
| `private/config.json` | API 키, OAuth 클라이언트 ID, 포트 등 (예시: `server/config.example.json`) |
| `private/out/analysis.json.gz` | 분석 결과 |
| `private/cache/youtube.json` | API 응답 캐시와 하루 할당량 사용량 |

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

시청 기록은 어떤 경우에도 내 기기 밖으로 나가지 않는다. 공개 서비스에서 내 기기란 내 브라우저다. 로컬 분석 서버 방식에서는 내 Mac과, 내 tailnet으로 그 서버에 접속하는 내 브라우저다. 앱이 보내는 요청은 같은 출처의 서버(`api/v1/*`, 채널 ID·영상 ID만)와 Google API뿐이고, Google API에도 채널 ID·영상 ID·구독 ID와 키·토큰만 담긴다.

1. **외부 전송 금지:** 분석 도구, 에러 리포팅(Sentry 등), 폰트·아이콘 CDN을 쓰지 않는다. 모든 의존성은 번들에 포함한다.
2. **CSP:** `connect-src`는 `'self'`, `https://www.googleapis.com`, `https://oauth2.googleapis.com`만 허용한다. `script-src`는 `'self'`와 GIS 스크립트(`https://accounts.google.com`)만 허용한다. 이미지는 `'self'`, `https://yt3.ggpht.com`, `https://*.googleusercontent.com`(채널 썸네일), `https://i.ytimg.com`(영상 썸네일), `data:`.
3. **최소 권한:** 통계와 썸네일은 API 키만 쓴다. OAuth는 사용자가 "YouTube에서 구독 취소하기"를 누를 때만 요청하고, 범위는 `https://www.googleapis.com/auth/youtube` 하나다.
4. **토큰:** 액세스 토큰은 메모리에만 두고 IndexedDB·localStorage에 저장하지 않는다. 취소가 끝나면 `google.accounts.oauth2.revoke`로 철회한다.
5. **확인 없는 쓰기 금지:** `subscriptions.delete`는 확인 대화상자에서 개수를 보여주고 사용자가 승인한 뒤에만 호출한다. 자동 실행이나 백그라운드 실행은 없다.
6. **삭제 기능:** 설정에 "이 기기의 Subsift 데이터 모두 삭제" 버튼을 둔다 (IndexedDB 전체 삭제).
7. **키 보관:** 서버 모드에서는 `private/config.json`(git 제외)에, 정적 모드에서는 앱 설정(IndexedDB)에 넣는다. 저장소나 빌드 결과물에 넣지 않는다. 서버는 API 키를 브라우저로 보내지 않는다(OAuth 클라이언트 ID는 공개 값이라 보내서 설정에 미리 채운다).
8. **테스트 데이터:** 저장소에는 가짜 Takeout 샘플만 둔다. 실제 시청 기록 파일은 `.gitignore`로 막는다.
9. **로컬 서버:** `127.0.0.1`에만 바인드하고, 다른 기기에서는 `tailscale serve`(tailnet 전용, Funnel 금지)로만 연다. `Host` 헤더는 localhost·`*.ts.net`·설정한 이름만 허용하고(DNS 리바인딩 방어), CORS 헤더는 보내지 않으며, 다른 출처의 POST는 거부한다. 모든 응답에 같은 CSP를 붙인다.
10. **로그:** 서버는 영상 제목·채널명·시각을 로그에 남기지 않는다. 개수, 크기, 할당량만 출력한다.
11. **공개 서비스 서버(`cloud/`):** 요청 본문은 `{ ids }`뿐이다. ID·IP·본문을 로그와 디스크에 남기지 않는다. 사용자별 한도는 IP를 프로세스마다 바뀌는 비밀값으로 HMAC한 값으로 메모리에서만 센다. YouTube에서 받은 데이터는 30일 안에 새로 받거나 지운다(앱 쪽 캐시도 같다). 다른 출처의 POST는 거부한다.
12. **광고:** 켜져 있을 때만, 앱과 다른 출처의 sandbox iframe에서만 돈다. 앱 CSP는 그 출처를 `frame-src`에만 더한다. 광고 스크립트는 앱 DOM과 IndexedDB에 접근할 수 없다.

## 마일스톤

마일스톤은 순서대로 진행하고, 각 단계가 끝나면 인수 조건의 해당 항목을 통과해야 다음으로 넘어간다. M1\~M3만 있어도 링크 내보내기로 쓸 수 있는 제품이다.

1. **M0 준비:** Vite + TS + Svelte 프로젝트, 린트·포맷터, Vitest, 가짜 Takeout 샘플(시청 300건, 구독 40개, 광고·Music·삭제된 영상·Shorts 포함, 한국어·영어 제목 각각).
2. **M1 파서와 통계:** `takeout.ts`, `stats.ts`, Web Worker, 단위 테스트. UI 없이 콘솔에 채널별 통계 표를 찍는 개발용 페이지.
3. **M2 카드 덱:** 불러오기·요약·카드 덱 화면, 스와이프·버튼·키보드, 되돌리기, IndexedDB 저장과 이어하기.
4. **M3 결과와 내보내기:** 정리 결과 화면, 링크 목록·CSV·결정 JSON 내보내기와 가져오기, 설정(기준값, Music 포함, 데이터 삭제).
5. **M4 썸네일:** 설정에 API 키 입력, `channels.list` 50개 단위 조회와 캐시, 키가 없으면 글자 아바타.
6. **M5 OAuth 일괄 취소:** GIS token client, 구독 ID 매핑, 확인 대화상자, 순차 삭제와 재시도, 할당량 초과(`quotaExceeded`) 시 대기 후 다음 날 이어하기, 토큰 철회.
7. **M6 마무리:** CSP 헤더, PWA(홈 화면 추가, 오프라인), README(Takeout 받는 법, GCP 키 만드는 법, 홈서버 배포).
8. **M7 로컬 분석 서버와 상세 분석:** 폴더 감시와 자동 분석, `private/config.json`, 서버 API, 영상 길이·채널 활동 보강과 캐시·할당량 관리, 앱의 자동 불러오기·새 분석 배너, 시청 시간·채널 활동 표시와 "채널 활동 중단" 제안.

9. **M8 내 시청 통계:** `insights.ts`와 `#insights` 화면(위 "내 시청 통계" 표), 채널 이름 보존과 서버 재분석.
10. **M9 공개 웹 앱:** `cloud/` 서버(Hono, SQLite 캐시, 전체·사용자별 할당량, 요청 속도 제한, Docker), 앱의 공개 서비스 모드(ID 조회와 통계 재계산, 다음 방문 때 이어 받기), 휴대폰 우선 온보딩(`#welcome` `#guide` `#upload`, 그림 안내), 개인정보 안내(`#privacy`), 광고 자리(기본 꺼짐), 한국어·영어.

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
- [ ] API 데이터가 있으면 카드에 핸들·구독자 수·채널 소개(2줄)와 최근 업로드(썸네일, 제목, 조회수, "3일 전" 같은 상대 날짜, 길이)가 한 줄로 보인다. 카드 높이가 모자라면 최근 업로드, 소개 순서로 숨긴다. 상세 보기에는 소개 전문과 최근 업로드 6개(YouTube 링크)가 나온다.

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

### 로컬 분석 서버와 상세 분석 (M7)

- [ ] Takeout을 `private/inbox/`에 넣으면 손대지 않아도 분석이 시작되고, 태블릿에서 앱을 열면 결과가 자동으로 보인다.
- [ ] 서버 API가 없는 환경(정적 배포, 개발 서버)에서는 지금처럼 파일 끌어 놓기로 동작한다.
- [ ] `api/config` 응답과 분석 파일에 API 키가 없다.
- [ ] 허용하지 않은 `Host` 헤더는 403, 다른 출처의 POST는 거부된다.
- [ ] 할당량을 넘으면 남은 영상·채널 수가 요약에 보이고, 다음 날 저절로 이어서 받는다. 이미 받은 데이터는 다시 요청하지 않는다.
- [ ] 새 분석을 불러와도 내린 결정이 유지된다.
- [ ] 시청 시간은 같은 영상을 다시 본 횟수만큼 더해지고, 상세 보기에서 상한값이라는 설명이 보인다.

### 내 시청 통계 (M8)

- [ ] 실데이터(시청 약 12만 건)에서 화면이 1초 안에 뜨고, 외부 요청이 없다.
- [ ] 히트맵 칸과 월별 막대를 누르면 값이 글로 나온다(터치에서도).
- [ ] 태블릿 가로·세로에서 가로 스크롤이 생기지 않는다.
- [ ] 구독하지 않은 채널도 이름으로 나온다.

## 참고

- [YouTube Data API quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)
- [YouTube Data API revision history](https://developers.google.com/youtube/v3/revision_history)
- [Data Portability schema: YouTube subscriptions](https://developers.google.com/data-portability/schema-reference/youtube)
- [Takeout YouTube export guide](https://takeoutday.org/guides/how-to-export-youtube-data)
