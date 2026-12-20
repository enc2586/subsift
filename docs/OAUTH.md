# YouTube 일괄 구독 취소 설정 (OAuth)

정리 결과 화면의 "YouTube에서 구독 취소하기"는 `cloud/` 서버 운영자의 GCP 프로젝트에 만든 **OAuth 웹 클라이언트**로 동작합니다. 로그인은 서버 쪽 code flow입니다. 브라우저는 Google 동의 화면으로 갔다가 서버의 콜백을 거쳐 앱으로 돌아오고, 액세스 토큰은 서버 메모리에만 있습니다. 구독 목록 조회와 구독 취소도 서버가 합니다. 그래서 서버가 계정별 하루 상한과 프로젝트 할당량을 직접 지킬 수 있습니다. 한 번만 설정하면 됩니다.

## 1. GCP 프로젝트와 API

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 새로 만들거나 고릅니다 (썸네일용 API 키와 같은 프로젝트여도 됩니다).
2. **API 및 서비스 → 라이브러리**에서 **YouTube Data API v3**를 찾아 **사용**을 누릅니다.

## 2. OAuth 동의 화면

개인용(테스트 모드)과 공개용(프로덕션)이 다릅니다. 공개 서비스는 아래 [공개용](#공개용-프로덕션-oauth-확인) 절을 따릅니다.

### 개인용 (테스트 모드)

1. **API 및 서비스 → OAuth 동의 화면**(Google 인증 플랫폼)에서 사용자 유형 **외부**를 고릅니다.
2. 앱 이름과 이메일을 채웁니다. 테스트 모드에서는 범위를 등록하지 않아도 앱이 요청하는 범위(`https://www.googleapis.com/auth/youtube`)로 로그인됩니다. 등록해 두어도 됩니다.
3. 게시 상태는 **테스트(Testing)** 로 둡니다. **테스트 사용자**에 본인 Google 계정을 추가합니다. 테스트 사용자가 아니면 로그인 단계에서 `access_denied`가 납니다.

테스트 모드에서는 "Google에서 확인하지 않은 앱" 경고가 나옵니다. 본인이 만든 앱이므로 **계속**을 누르면 됩니다.

### 지인 테스트용 (테스트 모드로 공개 주소에 올리기)

공개 주소([HOSTING.md](HOSTING.md) "VM + 리버스 프록시")에 올리되, OAuth 확인을 받지 않고 운영자가 초대한 지인에게만 일괄 구독 취소를 열 때입니다. 지인이 앱에 Google 계정 이메일과 참여 코드를 적으면 서버가 그 이메일을 운영자의 Discord 채널로 보내고, 운영자가 Mac에서 Google Cloud 콘솔에 테스트 사용자로 추가한 뒤 지인에게 알립니다.

Google에는 테스트 사용자를 추가하는 공개 API가 없어서(IAP OAuth Admin API는 2026-03-19에 종료됐고 내부 브랜드만 다뤘습니다) 추가는 사람이 콘솔에서 합니다. Discord 메시지에 그 작업을 맡길 에이전트용 프롬프트가 같이 옵니다.

1. **동의 화면**: 개인용과 같이 **외부**, 게시 상태 **테스트**. 테스트 사용자는 최대 100명입니다.
2. **Discord 웹후크**: 운영자만 있는 비공개 채널에서 *채널 편집 → 연동 → 웹후크*로 만듭니다. 웹후크 주소는 비밀입니다.
3. **서버 환경 변수**(`cloud/env.example`):
   - `OAUTH_TESTING=1`: `api/v1/config`가 `"oauthTesting":true`를 알리고 `api/v1/testers`가 열립니다.
   - `TESTER_PASSCODE`: 지인에게 링크와 함께 주는 참여 코드(8자 이상). 앱은 이메일과 함께 이 코드를 보내고, 틀리면 서버가 그 클라이언트(IP)를 5초, 10초, 20초…처럼 두 배씩 최대 하루까지 막습니다(막힌 동안은 맞는 코드도 429). 맞으면 횟수를 지웁니다. 틀린 기록은 메모리에만 두고, 코드는 로그에 남기지 않습니다.
   - `DISCORD_WEBHOOK_URL`: 등록 요청이 가는 곳. `TESTER_PASSCODE`와 둘 다 있어야 요청을 받습니다(`YT_FAKE=1`이면 웹후크 없이도 받고 아무 데도 보내지 않습니다).
   - `GCP_PROJECT_ID`(선택): 프롬프트에 넣을 Google Cloud 프로젝트 ID. 있으면 대상 화면 주소에 `?project=`가 붙고, 없으면 에이전트가 프로젝트 선택기에서 subsift 프로젝트를 고릅니다.
4. **요청이 오면**: 맞는 코드로 요청하면 서버가 Discord에 메시지 두 개를 차례로 보냅니다.
   - 첫 메시지: 요청 시각과 이메일.
   - 둘째 메시지: Mac의 T3 Code에 붙여 넣을 프롬프트. 코드 블록 없이 프롬프트만 있어서 Discord의 *텍스트 복사*(모바일은 길게 누르기)로 그대로 복사됩니다. 에이전트는 ego-browser 스킬(ego lite, 운영자가 로그인해 둔 브라우저)로 콘솔의 **대상(Audience)** 화면을 열어 그 이메일 하나만 추가하고, 이미 있으면 바꾸지 않고, 로그인이나 2단계 인증이 나오면 멈춥니다. 문구는 `cloud/tester-prompt.ts`에 있습니다.
   - 추가가 끝나면 지인에게 직접 알립니다(카카오톡 등).
5. **서버가 지키는 것**: 이메일은 디스크·로그에 남기지 않고 Discord로만 보냅니다. 같은 이메일이 1시간 안에 다시 오면 다시 보내지 않습니다(메모리에 이메일의 SHA-256만). 한 클라이언트(IP)는 하루 5건까지 보냅니다. Discord가 받지 않으면 503을 돌려주고 앱은 "요청을 보내지 못했어요"를 보여 줍니다. 메시지에는 `@everyone` 같은 멘션이 걸리지 않습니다. 이메일은 영문자·숫자와 `. _ % + -`만 받아서(`EMAIL_RE`) 프롬프트에 다른 지시를 끼워 넣을 수 없습니다.
6. **앱 쪽 흐름**: 처음 "YouTube에서 구독 취소"를 누르면 Google로 보내기 전에 **"Google 계정을 등록해 주세요"** 단계가 이메일과 참여 코드를 받습니다. 보내면 **"요청을 보냈어요"**로 바뀌고, 지인은 운영자의 연락을 받은 뒤 "Google로 로그인"을 누릅니다. 그 기기는 요청을 보낸 것(localStorage `subsift-tester-sent`)과 등록된 것(`subsift-tester`)만 기억하고 이메일은 남기지 않습니다. "이미 등록돼 있어요"로 건너뛸 수 있습니다.
7. 테스트 사용자가 아닌 계정은 Google 화면에서 "액세스 차단됨"(403 `access_denied`)으로 막히고 앱으로 돌아오지 않습니다. 뒤로 가기로 돌아오면 앱이 기억을 지우고 다음에 등록 단계를 다시 보여 줍니다. 지인에게는 "Google에서 확인하지 않은 앱" 경고가 나오고, 등록 단계가 "고급 → Subsift(으)로 이동"을 안내합니다.
8. **끝낼 때**: 테스트를 끝내거나 지인이 요청하면 콘솔의 테스트 사용자 목록과 Discord 채널의 그 메시지를 지웁니다(처리방침 4항). 공개로 바꾸면 `OAUTH_TESTING`을 지우고 아래 [공개용](#공개용-프로덕션-oauth-확인) 절차를 밟습니다.

## 3. OAuth 클라이언트

1. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**.
2. 애플리케이션 유형: **웹 애플리케이션**.
3. **승인된 리디렉션 URI**에 앱을 여는 주소(원본) 뒤에 `/api/v1/auth/callback`을 붙여 넣습니다.
   - 개인용: Mac에서 열 때도 tailnet 주소로 열고 그 콜백만 등록합니다(아래). `http://localhost:4180/api/v1/auth/callback`은 Google이 받아 주지만 등록하지 않습니다. 지금 클라이언트에는 tailnet 콜백과 공개 서비스 콜백만 있습니다([DEPLOY.md](DEPLOY.md) C절).
   - 태블릿 등 다른 기기: **HTTPS 주소만** 됩니다. Google은 `http://192.168.x.x` 같은 LAN IP의 http 주소를 허용하지 않습니다 (`http://localhost`만 예외). 개인용은 `tailscale serve`가 주는 `https://내기기.tailnet이름.ts.net:8443/api/v1/auth/callback`처럼 포트까지 등록합니다([DEPLOY.md](DEPLOY.md) A절). 공개 서비스는 `PUBLIC_ORIGIN`(이 서버의 주소) 뒤에 붙입니다. 앱을 Cloudflare Pages에서 내려주고 API가 하위 도메인에 있으면 API 호스트의 주소입니다(`https://api.app.example.com/api/v1/auth/callback`, [HOSTING.md](HOSTING.md) "Cloudflare Pages + 백엔드 VM").
4. **승인된 JavaScript 원본은 비워 둡니다.** 원본을 등록하면 그 주소의 페이지에서 누구나 Google 토큰을 브라우저로 직접 받을 수 있어서, 서버의 상한을 거치지 않고 프로젝트 할당량을 쓸 수 있습니다.
5. 만들어진 **클라이언트 ID**와 **클라이언트 보안 비밀번호**를 `cloud/.env`의 `OAUTH_CLIENT_ID=`, `OAUTH_CLIENT_SECRET=`에 넣고 서버를 다시 시작합니다. `curl http://127.0.0.1:4180/api/v1/config`에서 `"bulkUnsubscribe":true`가 보이면 됩니다. 하나라도 비어 있으면 앱에 일괄 취소 버튼이 나오지 않습니다.

리디렉션 URI를 바꾸면 반영까지 몇 분 걸릴 수 있습니다. `redirect_uri_mismatch` 오류가 나면 주소창의 원본(포트 포함) 뒤에 `/api/v1/auth/callback`을 붙인 값과 등록한 값이 정확히 같은지 확인하세요. 서버는 `PUBLIC_ORIGIN`이 있으면 그 값을, 없으면 요청의 `Host`를 씁니다(`localhost`·`127.0.0.1`은 `http`, 나머지는 `https`).

보안 비밀은 서버 환경에만 둡니다. 저장소에 넣지 않습니다(`GOCSPX-…` 형식은 pre-commit guard가 막습니다).

## 공개용 (프로덕션, OAuth 확인)

공개 서비스의 일괄 구독 취소는 민감한 범위 `https://www.googleapis.com/auth/youtube`를 씁니다. Google 확인(verification)을 받기 전에는 "확인하지 않은 앱" 경고가 나오고 누적 사용자 100명에서 새 로그인이 막힙니다. **확인이 끝날 때까지 공개 서비스의 `OAUTH_CLIENT_ID`는 비워 둡니다**(일괄 취소 버튼이 숨고 링크 목록 방식만 남습니다. [MONETIZATION.md](MONETIZATION.md)의 결론과 같습니다).

### 동의 화면

1. 사용자 유형 **외부**, 게시 상태 **프로덕션**.
2. 앱 이름 `Subsift`(이름에 YouTube·Google을 넣지 않습니다), 사용자 지원 메일, 개발자 연락처. 연락처는 늘 최신으로 둡니다(Google이 확인 요청과 정책 위반을 이 메일로 알립니다).
3. **앱 도메인**: 홈페이지 `PUBLIC_ORIGIN/`, 개인정보 처리방침 `PUBLIC_ORIGIN/privacy`, 서비스 약관 `PUBLIC_ORIGIN/terms`. 세 주소 모두 JavaScript 없이 열리고(`index.html`의 `<noscript>` 설명, `privacy.html`, `terms.html`), 홈은 처리방침에 같은 주소로 링크합니다.
4. **승인된 도메인**: `PUBLIC_ORIGIN`의 도메인. [Search Console](https://search.google.com/search-console)에서 소유 확인을 먼저 합니다(GCP 프로젝트의 소유자·편집자 계정으로). `*.pages.dev`는 소유를 증명할 수 없으니 사용자 도메인을 씁니다.
5. **범위(데이터 액세스)**: `https://www.googleapis.com/auth/youtube`를 등록합니다. 코드가 요청하는 범위(`cloud/google-auth.ts`의 `YOUTUBE_SCOPE`)와 등록한 범위가 다르면 확인 중에도 "확인하지 않은 앱" 화면이 나옵니다.
6. 로고는 넣지 않아도 됩니다. 넣으면 브랜드 확인(brand verification)을 따로 받습니다.

### 확인 신청 체크리스트

- [ ] Search Console 소유 확인, 승인된 도메인
- [ ] `/`·`/privacy`·`/terms`가 운영 도메인에서 JavaScript 없이 열림. `privacy.html`·`terms.html`의 자리표시자(`[운영자 이름]` 등)를 모두 채우고 `VITE_CONTACT_URL`을 넣어 빌드함
- [ ] 처리방침에 Limited Use 문장과 Google API 서비스 사용자 데이터 정책 링크
- [ ] 동의 화면 범위에 `.../auth/youtube` 등록
- [ ] 아래 범위 근거와 시연 영상
- [ ] 확인을 받은 뒤 **리디렉션 URI·JavaScript 원본 추가, 앱 이름 변경은 재확인 대상**입니다. Pages 미리보기 주소를 리디렉션 URI로 넣지 않습니다.

### 범위 근거 (제출용 초안, 영어)

> Subsift lets a user unsubscribe, in one confirmed batch, from the YouTube channels they picked after reviewing their own Google Takeout history. The server calls `channels.list?mine=true` to show which channel is signed in, `subscriptions.list?mine=true` to map the picked channel IDs to subscription IDs, and `subscriptions.delete` for each picked channel after the user presses Confirm. `subscriptions.delete` accepts only `youtube`, `youtube.force-ssl` or `youtubepartner`; `youtube.readonly` cannot delete, so `youtube` is the narrowest scope that works. We request no refresh token (`access_type=online`), keep the access token in server memory only, and revoke it when the run ends.

`youtube.readonly`로는 구독을 취소할 수 없으므로([subscriptions.delete](https://developers.google.com/youtube/v3/docs/subscriptions/delete)) `youtube`가 동작하는 가장 좁은 범위입니다.

### 시연 영상 대본

가짜 데이터만 씁니다. 심사용 Google 계정에는 취소해도 되는 테스트 구독만 둡니다. 화면 언어는 영어로 바꿔 둡니다(환영 화면의 언어 선택).

1. 운영 도메인의 홈(`/`)을 엽니다. 앱 설명을 보여 주고, 개인정보 안내(`#privacy`)로 들어가 "Privacy Policy"·"Terms of Service" 링크를 보여 준 뒤 `/privacy`를 잠깐 엽니다.
2. "I already have a Takeout file"을 누릅니다.
3. 가짜 Takeout(`tests/fixtures/takeout-en.zip`)을 불러옵니다.
4. 요약 → 정리 방식 → 덱에서 카드 몇 장을 넘기고 결과 화면으로 갑니다.
5. 결과 화면의 일괄 구독 취소 버튼을 누릅니다.
6. Google 계정 선택 → **동의 화면 전체**(앱 이름, 요청하는 범위 "Manage your YouTube account"가 보이게) → 허용.
7. 앱으로 돌아와 확인 대화상자에 구독 취소할 채널이 나오는 것을 보여 주고 **확인**을 누릅니다.
8. 실행과 결과(취소된 채널 수)를 보여 줍니다.
9. [Google 계정 → 서드파티 연결](https://myaccount.google.com/connections)에서 Subsift의 권한을 철회할 수 있음을 보여 줍니다.

## 동작

1. "YouTube에서 구독 취소하기"를 누르면 앱이 `api/v1/auth/start`로 이동합니다. 서버는 임의의 `state`(쿠키에도 넣음)와 PKCE 값을 만들어 Google 동의 화면으로 보냅니다. 계정 선택 화면이 항상 나옵니다(`prompt=select_account`).
2. Google이 `api/v1/auth/callback`으로 돌려보내면 서버가 `state`를 확인하고, 코드를 보안 비밀과 함께 토큰으로 바꿉니다. 리프레시 토큰은 받지 않습니다(`access_type=online`, 약 1시간).
3. 서버는 `channels?mine=true`(1 unit)로 계정의 채널을 확인하고, 무작위 세션 ID를 `HttpOnly; SameSite=Lax` 쿠키로 브라우저에 줍니다. 그리고 `/?signin=ok#result`로 돌려보냅니다(앱이 다른 호스트면 `APP_ORIGIN` 앞에 붙인 절대 주소. 요청 값으로 만들지 않습니다). 앱은 정리 결과 화면에서 이어서 구독 목록을 확인합니다.
4. 앱은 `api/v1/unsub/subscriptions`로 목록을 받고(서버가 `subscriptions.list`, 50개당 1 unit), 확인 대화상자에서 **확인**을 누른 뒤에만 `api/v1/unsub/delete`로 채널을 하나씩 보냅니다(서버가 `subscriptions.delete`, 50 units).
5. 실행이 끝나거나, 대화상자를 닫거나, 페이지를 떠나면 앱이 `api/v1/auth/signout`을 부르고 서버가 토큰을 철회합니다. 서버를 다시 시작해도 세션이 사라집니다.

## 지키는 것

- 토큰, 구독 목록, 채널 ID는 서버 메모리에만 두고 디스크와 로그에 남기지 않습니다. 브라우저에는 세션 쿠키 하나만 있고, 스크립트가 읽을 수 없습니다.
- **계정별 하루 상한**(`UNSUB_PER_DAY`, 기본 30개): 계정의 채널 ID를 데이터베이스마다 만든 비밀값으로 HMAC한 값과 그날 구독 취소 호출 수만 SQLite에 둡니다. 로그아웃했다 다시 들어와도, 서버를 다시 시작해도 같은 계정이면 이어서 셉니다. 다음 날(태평양 시간) 6시간 안에 지웁니다.
- **프로젝트 할당량**: 서버가 조회와 구독 취소에 쓴 units를 직접 셉니다. 일괄 구독 취소는 모든 계정을 합쳐 자기 몫(`UNSUB_DAILY_UNITS`, 기본 `PROJECT_QUOTA − DAILY_QUOTA`)까지만 씁니다. 몫이나 프로젝트에 남은 양이 50 units보다 적거나 Google이 `quotaExceeded`를 돌려주면 그날은 더 보내지 않습니다.
- 다른 사이트의 페이지는 이 API를 쓸 수 없습니다(`Origin` 검사와 `SameSite=Lax` 쿠키). 앱이 다른 호스트(`APP_ORIGIN`)면 그 원본 하나만 CORS로 쿠키를 실어 부를 수 있습니다. 쿠키는 API 호스트 전용(`Domain` 없음)이고, 두 호스트가 같은 등록 도메인이라 같은 사이트 요청으로 실립니다. `state`가 이 브라우저의 쿠키와 다르면 콜백을 거절합니다.

## 할당량

| 호출 | 비용 |
| --- | --- |
| `channels?mine=true` (로그인마다) | 1 unit |
| `subscriptions.list` (구독 50개당 1번) | 1 unit |
| `subscriptions.delete` (1건) | 50 units |

기본 할당량은 프로젝트당 하루 10,000 units이고, 서버는 그중 구독 취소 몫(기본 3,000 units)만 구독 취소에 씁니다. 그래서 모든 계정을 합쳐 하루에 **약 60건**, 계정 하나는 `UNSUB_PER_DAY`(기본 30건)까지 취소할 수 있습니다. 같은 API 프로젝트를 쓰는 서버가 여럿이면(운영 VM과 개인용 Mac) 몫을 나눠 정합니다([HOSTING.md](HOSTING.md) "할당량 계산"). 넘으면 남은 채널은 "대기"로 남고, 다음 날(태평양 시간 자정에 초기화) **남은 n개 이어서 구독 취소하기**로 계속합니다. 계정별 상한에 닿아도 같습니다. 탭을 닫아도 진행 상태는 기기에 남습니다.

앱은 구독 취소 전에 "오늘은 약 n개까지 구독 취소할 수 있어요"를 보여 줍니다. 프로젝트에 남은 양(`api/v1/quota`)과, 로그인한 뒤에는 그 계정에 남은 몫 중 작은 쪽입니다([HOSTING.md](HOSTING.md) "할당량 계산").

## 남는 위험

클라이언트 ID는 공개된 값이라, 누군가 자기 Google 계정으로 OAuth 주소를 직접 만들어 토큰을 받으면 서버를 거치지 않고 우리 프로젝트 할당량을 쓸 수 있습니다. JavaScript 원본을 등록하지 않으면 그 길이 좁아지지만, Google이 이 클라이언트의 implicit flow(`response_type=token`)를 리디렉션 URI로 거절하는지는 콘솔에서 직접 확인해야 합니다. Cloud Console의 `subscriptions.delete` 호출 수가 서버가 센 수(`unsub_quota`)보다 많으면 앱 밖에서 쓰고 있다는 뜻입니다.

## 다시 구독하려면

실제로 취소한 채널은 앱에서 되돌릴 수 없습니다. 정리 결과의 "다시 구독하려면 채널 열기"로 채널 페이지를 열어 직접 구독하세요. 앱 권한은 [Google 계정 → 서드파티 연결](https://myaccount.google.com/connections)에서 언제든 지울 수 있습니다.
