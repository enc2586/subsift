# YouTube 일괄 구독 취소 설정 (OAuth)

정리 결과 화면의 "YouTube에서 구독 취소하기"는 `cloud/` 서버 운영자의 GCP 프로젝트에 만든 **OAuth 웹 클라이언트**로 동작합니다. 로그인은 서버 쪽 code flow입니다. 브라우저는 Google 동의 화면으로 갔다가 서버의 콜백을 거쳐 앱으로 돌아오고, 액세스 토큰은 서버 메모리에만 있습니다. 구독 목록 조회와 구독 취소도 서버가 합니다. 그래서 서버가 계정별 하루 상한과 프로젝트 할당량을 직접 지킬 수 있습니다. 한 번만 설정하면 됩니다.

## 1. GCP 프로젝트와 API

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 새로 만들거나 고릅니다 (썸네일용 API 키와 같은 프로젝트여도 됩니다).
2. **API 및 서비스 → 라이브러리**에서 **YouTube Data API v3**를 찾아 **사용**을 누릅니다.

## 2. OAuth 동의 화면

1. **API 및 서비스 → OAuth 동의 화면**(Google 인증 플랫폼)에서 사용자 유형 **외부**를 고릅니다.
2. 앱 이름과 이메일만 채우면 됩니다. 범위(scope)는 따로 추가하지 않아도 됩니다.
3. 게시 상태는 **테스트(Testing)** 로 둡니다. **테스트 사용자**에 본인 Google 계정을 추가합니다. 테스트 사용자가 아니면 로그인 단계에서 `access_denied`가 납니다.

테스트 모드에서는 "Google에서 확인하지 않은 앱" 경고가 나옵니다. 본인이 만든 앱이므로 **계속**을 누르면 됩니다.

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
