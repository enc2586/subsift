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

Cloudflare Pages + 백엔드 VM([HOSTING.md](HOSTING.md))에 올리되, OAuth 확인을 받지 않고 운영자가 초대한 지인에게만 일괄 구독 취소를 열 때입니다. 지인이 앱에 Google 계정 이메일을 적으면 서버가 받아 대기열에 넣고, 같은 VM의 등록기(`cloud/registrar.ts`)가 Google Cloud 콘솔에서 테스트 사용자로 추가합니다.

Google에는 테스트 사용자를 추가하는 공개 API가 없습니다(IAP OAuth Admin API는 2026-03-19에 종료됐고 내부 브랜드만 다뤘습니다). 그래서 등록기는 콘솔의 **대상(Audience)** 화면을 헤드리스 Chromium으로 조작합니다. 콘솔 화면이 바뀌면 깨질 수 있고, 운영자 Google 세션이 VM에 저장됩니다. 그 대가로 아래를 지킵니다.

1. **동의 화면**: 개인용과 같이 **외부**, 게시 상태 **테스트**. 테스트 사용자는 최대 100명입니다.
2. **등록 전용 Google 계정**: 개인 계정 대신 새 Google 계정을 하나 만들고, 이 프로젝트의 IAM에 **OAuth 구성 편집자**(`roles/oauthconfig.editor`)만 줍니다. 세션 파일이 새도 이 프로젝트의 동의 화면만 고칠 수 있습니다. 2단계 인증을 켭니다.
3. **서버 환경 변수**(`cloud/env.example`):
   - `OAUTH_TESTING=1`: `api/v1/config`가 `"oauthTesting":true`를 알리고 `api/v1/testers`·`api/v1/testers/status`가 열립니다.
   - `TESTER_PASSCODE`: 지인에게 링크와 함께 주는 참여 코드(8자 이상). 없으면 등록 요청을 받지 않습니다. 앱은 이메일과 함께 이 코드를 보내고, 틀리면 서버가 그 클라이언트(IP)를 5초, 10초, 20초…처럼 두 배씩 최대 하루까지 막습니다(막힌 동안은 맞는 코드도 429). 맞으면 횟수를 지웁니다. 틀린 기록은 메모리에만 두고, 코드는 로그에 남기지 않습니다.
   - `TESTER_LIMIT`(기본 95): 서버가 받는 요청 수 상한입니다. Google 상한 100에서 직접 넣은 계정(운영자 본인 등) 수를 뺍니다. 대기 중인 요청이 20건을 넘거나 상한에 닿으면 앱에 "테스트 자리가 다 찼어요"가 뜹니다. 한 클라이언트(IP)는 하루 5건까지 새로 요청합니다.
   - `DISCORD_WEBHOOK_URL`(선택): 새 요청, 등록 완료·실패, 세션 만료를 Discord 채널로 알립니다. 메시지에는 건수만 있고 이메일은 없습니다. 웹후크 주소는 비밀입니다.
4. **로그인(Mac에서 한 번)**: 등록 전용 계정으로 콘솔 세션을 만들어 VM으로 옮깁니다. Google 로그인은 자동화 브라우저를 막을 때가 있어서, 설치된 Chrome으로 여는 것이 낫습니다.
   ```bash
   GCP_PROJECT_ID=my-project REGISTRAR_CHANNEL=chrome DATA_DIR=/tmp/reg node cloud/registrar.ts login
   # 창에서 로그인하고 대상 화면이 열리면 /tmp/reg/registrar-state.json(600)이 생깁니다
   scp /tmp/reg/registrar-state.json <VM>:<서버 DATA_DIR>/ && rm -r /tmp/reg
   ```
5. **확인(VM에서)**: `node cloud/registrar.ts check`가 대상 화면과 "Add users" 버튼을 찾습니다(아무도 추가하지 않습니다). 화면은 `DATA_DIR/registrar-check.png`(600)에 남습니다.
6. **상시 실행(VM에서)**: 서버와 같은 `DATA_DIR`·같은 사용자로 `node cloud/registrar.ts run`을 띄웁니다. 30초(`REGISTRAR_POLL_S`)마다 대기열을 보고, 있으면 브라우저를 열어 5건씩 추가한 뒤 닫습니다. 한 건에 3번 실패하면 `failed`로 두고 Discord로 알립니다. 실패 화면은 `DATA_DIR/registrar-error.png`(600)에 남습니다.
   - Node로: `npm ci && npx playwright install --with-deps chromium` 뒤 systemd 서비스로 `node --env-file=cloud/.env cloud/registrar.ts run`.
   - Docker로: `docker build -f Dockerfile.registrar -t subsift-registrar .` 뒤 서버와 같은 볼륨을 붙여 `docker run -d --restart unless-stopped --env-file cloud/.env -v subsift-data:/data subsift-registrar`.
7. **세션 만료**: 콘솔이 Google 로그인 화면으로 보내면 등록기는 Discord로 한 번 알리고 30분마다 다시 봅니다. 4번을 다시 하고 파일을 덮어씁니다. 그 사이 요청은 대기열에 남고, 앱은 "생각보다 오래 걸려요"를 보여 줍니다.
8. **직접 처리**: `node cloud/registrar.ts list`(이메일이 나옵니다. 운영자만), `retry [이메일]`(실패를 다시 대기열로), `done <이메일>`(콘솔에서 직접 추가한 뒤 완료로 표시. 앱의 "다시 확인"이 바로 반영합니다), `remove <이메일>`(요청 삭제. 콘솔의 테스트 사용자 목록에서도 지웁니다).
9. **앱 쪽 흐름**: 처음 "YouTube에서 구독 취소"를 누르면 Google로 보내기 전에 **"Google 계정을 등록해 주세요"** 단계가 이메일과 참여 코드를 받습니다. 서버가 준 티켓(localStorage `subsift-tester-ticket`, 이메일은 기기에 남기지 않음)으로 4초마다 상태를 묻고, 등록되면 "Google로 로그인"을 보여 주며 그 기기는 기억합니다(localStorage `subsift-tester`). "이미 등록돼 있어요"로 건너뛸 수 있습니다. 실패하거나 자리가 차면 빌드 값 `VITE_CONTACT_URL`로 운영자 연락 버튼이 나옵니다.
10. 테스트 사용자가 아닌 계정은 Google 화면에서 "액세스 차단됨"(403 `access_denied`)으로 막히고 앱으로 돌아오지 않습니다. 뒤로 가기로 돌아오면 앱이 기억을 지우고 다음에 등록 단계를 다시 보여 줍니다. 지인에게는 "Google에서 확인하지 않은 앱" 경고가 나오고, 등록 완료 화면이 "고급 → Subsift(으)로 이동"을 안내합니다.
11. **끝낼 때**: 테스트를 끝내거나 지인이 요청하면 `remove`와 콘솔 목록에서 그 이메일을 지웁니다(처리방침 4항). 공개로 바꾸면 `OAUTH_TESTING`을 지우고, 등록기를 멈추고 세션 파일을 지운 뒤 아래 [공개용](#공개용-프로덕션-oauth-확인) 절차를 밟습니다.

## 3. OAuth 클라이언트

1. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**.
2. 애플리케이션 유형: **웹 애플리케이션**.
3. **승인된 리디렉션 URI**에 앱을 여는 주소(원본) 뒤에 `/api/v1/auth/callback`을 붙여 넣습니다.
   - Mac에서 `cloud/`를 직접 열 때: `http://localhost:4180/api/v1/auth/callback` (`cloud/.env`의 `PORT`)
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

1. 운영 도메인의 홈(`/`)을 엽니다. 앱 설명 단락과 "Privacy Policy"·"Terms of Service" 링크를 보여 주고, 링크를 눌러 `/privacy`를 잠깐 보여 줍니다.
2. "Get started" 위의 동의 문장을 보여 주고 "I already have a Takeout file"을 누릅니다.
3. 가짜 Takeout(`tests/fixtures/takeout-en.zip`)을 불러옵니다.
4. 요약 → 정리 방식 → 덱에서 카드 몇 장을 넘기고 결과 화면으로 갑니다.
5. 결과 화면의 일괄 구독 취소 버튼과 그 아래 처리방침 링크를 보여 주고 버튼을 누릅니다.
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
- **계정별 하루 상한**(`UNSUB_PER_DAY`, 기본 100개): 계정의 채널 ID를 데이터베이스마다 만든 비밀값으로 HMAC한 값과 그날 구독 취소 호출 수만 SQLite에 둡니다. 로그아웃했다 다시 들어와도, 서버를 다시 시작해도 같은 계정이면 이어서 셉니다. 다음 날(태평양 시간) 6시간 안에 지웁니다.
- **프로젝트 할당량**: 서버가 조회와 구독 취소에 쓴 units를 직접 셉니다. 남은 양이 50 units보다 적거나 Google이 `quotaExceeded`를 돌려주면 그날은 더 보내지 않습니다.
- 다른 사이트의 페이지는 이 API를 쓸 수 없습니다(`Origin` 검사와 `SameSite=Lax` 쿠키). 앱이 다른 호스트(`APP_ORIGIN`)면 그 원본 하나만 CORS로 쿠키를 실어 부를 수 있습니다. 쿠키는 API 호스트 전용(`Domain` 없음)이고, 두 호스트가 같은 등록 도메인이라 같은 사이트 요청으로 실립니다. `state`가 이 브라우저의 쿠키와 다르면 콜백을 거절합니다.

## 할당량

| 호출 | 비용 |
| --- | --- |
| `channels?mine=true` (로그인마다) | 1 unit |
| `subscriptions.list` (구독 50개당 1번) | 1 unit |
| `subscriptions.delete` (1건) | 50 units |

기본 할당량은 프로젝트당 하루 10,000 units라서 하루에 **약 190건**까지 취소할 수 있습니다(조회에 쓴 양을 빼면 더 적습니다). 넘으면 남은 채널은 "대기"로 남고, 다음 날(태평양 시간 자정에 초기화) **남은 n개 이어서 구독 취소하기**로 계속합니다. 계정별 상한에 닿아도 같습니다. 탭을 닫아도 진행 상태는 기기에 남습니다.

앱은 구독 취소 전에 "오늘은 약 n개까지 구독 취소할 수 있어요"를 보여 줍니다. 프로젝트에 남은 양(`api/v1/quota`)과, 로그인한 뒤에는 그 계정에 남은 몫 중 작은 쪽입니다([HOSTING.md](HOSTING.md) "할당량 계산").

## 남는 위험

클라이언트 ID는 공개된 값이라, 누군가 자기 Google 계정으로 OAuth 주소를 직접 만들어 토큰을 받으면 서버를 거치지 않고 우리 프로젝트 할당량을 쓸 수 있습니다. JavaScript 원본을 등록하지 않으면 그 길이 좁아지지만, Google이 이 클라이언트의 implicit flow(`response_type=token`)를 리디렉션 URI로 거절하는지는 콘솔에서 직접 확인해야 합니다. Cloud Console의 `subscriptions.delete` 호출 수가 서버가 센 수(`unsub_quota`)보다 많으면 앱 밖에서 쓰고 있다는 뜻입니다.

## 다시 구독하려면

실제로 취소한 채널은 앱에서 되돌릴 수 없습니다. 정리 결과의 "다시 구독하려면 채널 열기"로 채널 페이지를 열어 직접 구독하세요. 앱 권한은 [Google 계정 → 서드파티 연결](https://myaccount.google.com/connections)에서 언제든 지울 수 있습니다.
