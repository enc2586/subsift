# 배포하기

Subsift는 `cloud/` 서버가 앱(`dist/`)과 YouTube 조회 API를 함께 내려주는 **하나의 방식**으로 동작한다. 서버는 채널·영상 ID만 받고 YouTube 공개 정보(썸네일, 영상 길이, 채널 활동)를 찾아 준다. Takeout은 브라우저에 끌어 놓아 브라우저 안에서 파싱하고, 업로드하지 않는다.

| | 개인용 (A절) | 공개 서비스 |
| --- | --- | --- |
| 서버 | Mac에서 `cloud/`를 로컬로 | `cloud/`를 호스팅에 |
| 상세 정보 (썸네일·영상 길이·채널 활동) | 내 API 키가 있으면 됨 | 운영자 키 |
| 필요한 것 | Node 24 이상, Tailscale | [HOSTING.md](HOSTING.md) |

서버 없이 `dist/`만 올리는 정적 호스팅(태블릿 단독 Termux 포함)은 2026-12-15에 지원을 끝냈다. 앱은 항상 `cloud/`를 거친다.

2026-12-13에 로컬 분석 서버(`server/`, `npm run serve`, `private/inbox/`)와 앱 설정의 API 키 입력을 없앴다. 옛 서버 모드를 쓰던 사람은 A-4를 본다.

## A. 개인용: Mac에서 `cloud/`를 띄우고 태블릿으로 보기

### A-1. 처음 한 번

```bash
npm ci
npm run build                          # dist/ (앱)
cp cloud/env.example cloud/.env        # 키를 넣을 곳 (git 제외)
```

`cloud/.env`에서 바꿀 값만 적는다. 전체 목록은 [HOSTING.md](HOSTING.md#환경-변수)에 있다.

```
PORT=4180
HOST=127.0.0.1
DATA_DIR=./private/cloud
DIST_DIR=dist
YT_API_KEY=발급받은_키
OAUTH_CLIENT_ID=내-클라이언트-ID.apps.googleusercontent.com
OAUTH_CLIENT_SECRET=발급받은_보안_비밀
```

- `HOST`는 `127.0.0.1`로 둔다. 다른 기기는 아래 `tailscale serve`로만 접속한다.
- `DATA_DIR`은 SQLite 캐시(`cloud.sqlite`)가 생기는 곳이다. `private/` 안에 두면 git에서 제외된다.
- `YT_API_KEY`가 없으면 앱은 동작하지만 썸네일·영상 길이·채널 활동이 빠진다. 키 만드는 법은 [README](../README.md#youtube-api-키-만들기-선택)에 있다. **HTTP 리퍼러 제한은 걸지 마라**(서버가 호출하므로 리퍼러가 없다). API 제한을 *YouTube Data API v3*로 둔다.
- `OAUTH_CLIENT_ID`와 `OAUTH_CLIENT_SECRET`은 일괄 구독 취소를 쓸 때만 둘 다 넣는다. 로그인과 구독 취소는 서버가 하고, 보안 비밀은 브라우저로 가지 않는다. [OAUTH.md](OAUTH.md)

### A-2. 실행

```bash
node --env-file=cloud/.env cloud/main.ts        # → http://127.0.0.1:4180
tailscale serve --bg --https=8443 http://127.0.0.1:4180   # 한 번만. tailnet 안에서만 열림
```

- macOS 앱 버전 Tailscale이면 `tailscale` 대신 `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
- 443 포트가 비어 있으면 `--https=8443`을 빼도 된다. 이미 다른 앱이 쓰고 있으면 다른 포트를 쓴다(원본이 달라 저장소도 따로).
- **Funnel(`tailscale funnel`)은 쓰지 마라.** 앱이 인터넷에 열린다.
- 서버는 `Host`와 `Origin`이 같은 요청만 받는다. `tailscale serve`는 `Host`를 그대로 넘기므로 `*.ts.net` 주소에서 추가 설정 없이 동작한다.

태블릿에서 `https://내기기.tailnet이름.ts.net:8443`을 열고, 앱에 Takeout을 끌어 놓는다. 시청 기록은 태블릿 브라우저 안에서만 처리되고, 서버로는 채널·영상 ID만 간다.

### A-3. 항상 켜 두기 (launchd, 선택)

`~/Library/LaunchAgents/local.subsift.cloud.plist` (경로는 내 환경에 맞게):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.subsift.cloud</string>
  <key>WorkingDirectory</key><string>/Users/나/Developer/subsift</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/나/.nvm/versions/node/v26.15.0/bin/node</string>
    <string>--env-file=cloud/.env</string>
    <string>cloud/main.ts</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>/tmp/subsift.log</string>
  <key>StandardOutPath</key><string>/tmp/subsift.log</string>
</dict>
</plist>
```

```bash
launchctl load ~/Library/LaunchAgents/local.subsift.cloud.plist     # 켜기
launchctl unload ~/Library/LaunchAgents/local.subsift.cloud.plist   # 끄기
```

로그는 요청마다 한 줄(메서드, 경로, 상태, 걸린 시간, ID 개수)이고 ID나 제목은 남지 않는다. 앱을 업데이트하면 `npm run build`만 다시 하면 된다(서버가 `dist/`를 그대로 내려준다). 서버 코드나 `cloud/.env`를 바꿨을 때는 서버를 다시 시작한다.

### A-4. 옛 서버 모드에서 옮기기

1. 옛 `npm run serve`(launchd면 `local.subsift.serve`)를 끈다.
2. A-1대로 `cloud/.env`를 만들고, 옛 `private/config.json`의 `apiKey`와 `oauthClientId`를 `YT_API_KEY`와 `OAUTH_CLIENT_ID`로 옮긴다. 같은 포트(4180)로 `cloud/`를 띄운다.
3. `tailscale serve` 설정은 그대로 둔다. 주소(원본)가 같으므로 태블릿에 저장된 결정(IndexedDB)이 그대로 보인다. 걱정되면 먼저 정리 결과 화면에서 **결정 JSON 내보내기**로 백업한다.
4. Takeout은 더는 `private/inbox/`에서 자동 분석되지 않는다. 앱 화면에서 직접 끌어 놓는다. 옛 `private/out/`, `private/cache/`, `private/config.json`은 지워도 된다.

### A-5. 개인용 보안

- 서버는 `127.0.0.1`에만 열린다. 다른 기기는 `tailscale serve`를 거쳐서만 접속한다.
- 다른 사이트에서 온 POST(`Origin`이 `Host`와 다른 요청)는 거부한다.
- 모든 응답에 아래 CSP와 `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`가 붙는다.
- API 키는 서버 환경에만 있고 브라우저로 보내지 않는다.

CSP 값(`index.html`의 meta CSP와 같은 정책에 헤더에서만 되는 `frame-ancestors`를 더한 것, `node build/print-csp.ts` 출력과 같다):

```
Content-Security-Policy: "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: https://yt3.ggpht.com https://*.googleusercontent.com https://i.ytimg.com; style-src 'self' 'unsafe-inline'; font-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'"
```


## B. 업데이트

앱을 고쳤으면 `npm run build`만 다시 한다. 서버가 `dist/`를 그대로 내려준다. 서버 코드나 `cloud/.env`를 바꿨으면 서버를 다시 시작한다. 앱은 HTML을 네트워크에서 먼저 받으므로(오프라인일 때만 캐시) 새로고침하면 새 버전이 뜬다. 새 service worker는 열려 있는 Subsift 탭을 모두 닫은 뒤 활성화되고, 그때 이전 캐시를 지운다.

탭을 닫지 않고 바로 받으려면 앱의 **설정 → 앱 버전**에서 "업데이트 확인" 후 "새 버전으로 업데이트"를 누른다. service worker와 앱 셸 캐시를 지우고 다시 불러오며, 저장된 결정과 설정(IndexedDB)은 그대로다.

데이터(IndexedDB)는 **원본(origin) 단위**로 저장된다. 주소나 포트가 바뀌면 다른 저장소가 되므로, 바꾸기 전에 정리 결과 화면에서 **결정 JSON 내보내기**로 백업한다.

## C. OAuth 리디렉션 URI 등록

일괄 취소를 쓰려면 앱 주소의 로그인 콜백을 GCP 콘솔의 OAuth 클라이언트에 **승인된 리디렉션 URI**로 등록하고, 클라이언트 ID와 보안 비밀을 `cloud/.env`의 `OAUTH_CLIENT_ID`·`OAUTH_CLIENT_SECRET`에 넣어야 합니다. 자세한 절차와 오류 대처는 [docs/OAUTH.md](OAUTH.md)에 있습니다. 요약:

| 여는 주소       | 승인된 리디렉션 URI                                   |
| --------------- | ----------------------------------------------------- |
| Mac에서 직접    | `http://localhost:4180/api/v1/auth/callback` (`cloud/`의 `PORT`) |
| Tailscale HTTPS | `https://내기기.tailnet이름.ts.net:8443/api/v1/auth/callback` (`serve`가 443이 아니면 포트까지) |

- 주소창의 원본(포트 포함) 뒤에 `/api/v1/auth/callback`을 붙인 값과 정확히 같아야 합니다. 다르면 Google이 `redirect_uri_mismatch`를 보여 줍니다.
- 승인된 JavaScript 원본은 등록하지 않습니다. 브라우저가 Google 토큰을 직접 받지 못하게 하려는 것입니다.
- 서버는 `PUBLIC_ORIGIN`이 있으면 그 값으로, 없으면 요청의 `Host`로 주소를 만듭니다(`localhost`·`127.0.0.1`만 `http`, 나머지는 `https`).
- Vite 개발 서버(`npm run dev`)에서는 일괄 취소를 쓸 수 없습니다. `cloud/` 서버로 엽니다.

## D. 배포 후 확인

1. 주소를 열고 Chrome 개발자 도구(또는 데스크톱에서 원격 디버깅) **Console**에 `Content Security Policy` 오류가 없는지 봅니다.
2. **Application → Manifest**에 아이콘과 이름이 보이고, **Service workers**에 `sw.js`가 activated 상태인지 봅니다.
3. **Network**를 **Offline**으로 바꾸고 새로고침해도 불러오기 화면이 뜨는지 봅니다.
4. Takeout을 넣고 덱을 넘기는 동안 **Network** 탭에 내 주소 외의 요청이 없는지 봅니다. (썸네일 이미지 서버는 더 보일 수 있습니다. Google 로그인은 요청이 아니라 페이지 이동이라 `accounts.google.com`으로 잠깐 넘어갔다 돌아옵니다.)

## 오프라인 캐시가 담는 것

service worker(`sw.js`)는 **앱 셸만** 캐시합니다: `index.html`, `assets/`의 JS·CSS·Worker, `manifest.webmanifest`, 아이콘, `favicon.svg`.

- 다른 출처의 요청(썸네일 이미지)은 service worker가 **가로채지도 캐시하지도 않습니다.** 브라우저가 평소대로 처리합니다.
- 시청 기록, 통계, 결정은 캐시가 아니라 IndexedDB에 있고, 설정의 **이 기기의 Subsift 데이터 모두 삭제**로 지워집니다. 앱 셸 캐시에는 개인 데이터가 없습니다. 캐시까지 지우려면 Chrome **사이트 설정 → 데이터 삭제**를 쓰세요.
