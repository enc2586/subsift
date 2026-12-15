# YouTube 일괄 구독 취소 설정 (OAuth)

정리 결과 화면의 "YouTube에서 구독 취소하기"는 `cloud/` 서버 운영자의 GCP 프로젝트에 만든 **OAuth 클라이언트**로 동작합니다. 클라이언트 ID는 서버 환경 변수 `OAUTH_CLIENT_ID`에 두고, 앱이 `api/v1/config`로 받아 씁니다. 토큰을 받고 구독을 취소하는 요청은 서버를 거치지 않고 브라우저가 Google에 직접 보냅니다. 한 번만 설정하면 됩니다.

## 1. GCP 프로젝트와 API

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 새로 만들거나 고릅니다 (썸네일용 API 키와 같은 프로젝트여도 됩니다).
2. **API 및 서비스 → 라이브러리**에서 **YouTube Data API v3**를 찾아 **사용**을 누릅니다.

## 2. OAuth 동의 화면

1. **API 및 서비스 → OAuth 동의 화면**(Google 인증 플랫폼)에서 사용자 유형 **외부**를 고릅니다.
2. 앱 이름과 이메일만 채우면 됩니다. 범위(scope)는 따로 추가하지 않아도 됩니다.
3. 게시 상태는 **테스트(Testing)** 로 둡니다. **테스트 사용자**에 본인 Google 계정을 추가합니다. 테스트 사용자가 아니면 로그인 단계에서 `access_denied`가 납니다.

테스트 모드에서는 "Google에서 확인하지 않은 앱" 경고가 나옵니다. 본인이 만든 앱이므로 **계속**을 누르면 됩니다.

## 3. OAuth 클라이언트 ID

1. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**.
2. 애플리케이션 유형: **웹 애플리케이션**.
3. **승인된 JavaScript 원본**에 앱을 여는 주소를 그대로 넣습니다 (경로 없이, 끝에 `/` 없이).
   - 개발: `http://localhost:5173`
   - Mac에서 `cloud/`를 직접 열 때: `http://localhost:4180` (`cloud/.env`의 `PORT`)
   - 태블릿 등 다른 기기: **HTTPS 주소만** 됩니다. Google은 `http://192.168.x.x` 같은 LAN IP의 http 원본을 허용하지 않습니다 (`http://localhost`만 예외). 개인용은 `tailscale serve`가 주는 `https://내기기.tailnet이름.ts.net:8443` 같은 주소를 포트까지 등록합니다([DEPLOY.md](DEPLOY.md) A절). 공개 서비스는 `PUBLIC_ORIGIN`과 같은 주소를 등록합니다.
4. 승인된 리디렉션 URI는 비워 둡니다 (팝업 방식 token client라 필요 없음). 클라이언트 보안 비밀번호(secret)도 쓰지 않습니다.
5. 만들어진 **클라이언트 ID**(`….apps.googleusercontent.com`)를 `cloud/.env`의 `OAUTH_CLIENT_ID=`에 넣고 서버를 다시 시작합니다. `curl http://127.0.0.1:4180/api/v1/config`의 `oauthClientId`에 값이 보이면 됩니다. 비워 두면 앱에 일괄 취소 버튼이 나오지 않습니다.

원본을 바꾸면 반영까지 몇 분 걸릴 수 있습니다. `origin_mismatch` 오류가 나면 주소창의 원본과 등록한 값이 정확히 같은지(포트 포함) 확인하세요.

## 앱이 하는 일

- 범위는 `https://www.googleapis.com/auth/youtube` 하나입니다 (구독 목록 조회와 취소에 필요).
- Google Identity Services 스크립트(`accounts.google.com/gsi/client`)는 버튼을 누를 때만 불러옵니다.
- 액세스 토큰은 화면의 메모리에만 두고, IndexedDB·localStorage·sessionStorage·URL에 저장하지 않습니다. 실행이 끝나거나(성공·할당량 중단·사용자 중단) 페이지를 떠나면 철회(revoke)합니다. 리프레시 토큰은 받지 않습니다.
- Google로 보내는 것은 토큰과 구독·채널 ID뿐입니다. 시청 기록은 보내지 않습니다.
- 확인 대화상자에서 **확인**을 누른 뒤에만 취소 요청을 보냅니다. 자동·백그라운드 실행은 없습니다.

## 할당량

| 호출 | 비용 |
| --- | --- |
| `subscriptions.list` (구독 50개당 1번) | 1 unit |
| `subscriptions.delete` (1건) | 50 units |

기본 할당량은 프로젝트당 하루 10,000 units라서 하루에 **약 190건**까지 취소할 수 있습니다. 넘으면 남은 채널은 "대기"로 남고, 다음 날(태평양 시간 자정에 초기화) **남은 n개 이어서 구독 취소하기**로 계속합니다. 탭을 닫아도 진행 상태는 기기에 남습니다.

앱은 구독 취소 전에 "오늘은 약 n개까지 구독 취소할 수 있어요"를 보여 줍니다. 같은 프로젝트를 쓰는 모든 사용자의 사용량을 서버가 추산한 값입니다([HOSTING.md](HOSTING.md) "할당량 계산", `PROJECT_QUOTA`). 진행 중에는 최근 처리 속도로 남은 시간을 보여 주고, 고른 채널을 모두 구독 취소하면 축하 화면이 나옵니다.

## 다시 구독하려면

실제로 취소한 채널은 앱에서 되돌릴 수 없습니다. 정리 결과의 "다시 구독하려면 채널 열기"로 채널 페이지를 열어 직접 구독하세요. 앱 권한은 [Google 계정 → 서드파티 연결](https://myaccount.google.com/connections)에서 언제든 지울 수 있습니다.
