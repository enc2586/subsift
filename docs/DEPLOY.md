# 배포하기

Subsift는 두 가지 방식으로 띄울 수 있습니다.

| | 서버 모드 (권장, 아래 S절) | 정적 모드 (아래 0~3절) |
| --- | --- | --- |
| Takeout 넣는 법 | Mac의 `private/inbox/` 폴더에 넣기 | 브라우저에 끌어 놓기 |
| 분석 | Mac의 로컬 서버가 자동으로 | 브라우저 안에서 |
| 상세 분석 (영상 길이·추정 시청 시간·채널 활동) | API 키가 있으면 됨 | 없음 |
| 키 넣는 곳 | `private/config.json` | 앱 설정 화면 |
| 필요한 것 | Node 24 이상, Tailscale | 아무 정적 파일 서버 |

어느 쪽이든 시청 기록은 내 기기 밖으로 나가지 않습니다. 앱은 서버 API가 없으면 자동으로 정적 모드로 동작합니다.

## S. 서버 모드: Mac에서 분석 서버 띄우기

### S-1. 처음 한 번

```bash
npm ci
npm run build                                  # dist/ (앱)
cp server/config.example.json private/config.json   # 키를 넣을 곳 (git 제외)
```

`private/config.json`:

| 키 | 기본값 | 설명 |
| --- | --- | --- |
| `apiKey` | `""` | YouTube Data API 키. 있으면 썸네일·구독자 수·영상 길이·채널 업로드를 받습니다. **브라우저로 보내지 않습니다.** |
| `oauthClientId` | `""` | OAuth 클라이언트 ID(일괄 취소용). 앱 설정에 비어 있으면 자동으로 채워집니다. |
| `port` / `host` | `4180` / `127.0.0.1` | 서버 주소. host는 바꾸지 마세요(밖에서 직접 접속 못 하게). |
| `inbox` | `private/inbox` | Takeout을 넣는 폴더 |
| `includeMusic` | `false` | YouTube Music 시청 포함 여부 |
| `dailyQuota` | `9000` | 하루에 쓸 API 할당량 상한(Google 기본 10,000) |
| `allowedHosts` | `[]` | localhost·`*.ts.net` 말고 허용할 접속 이름 |

API 키는 [README](../README.md#youtube-api-키-만들기-선택)대로 만들되, **HTTP 리퍼러 제한은 걸지 마세요**(서버가 호출하므로 리퍼러가 없습니다). 대신 API 제한을 *YouTube Data API v3*로 두세요.

### S-2. 실행

```bash
npm run serve        # → http://127.0.0.1:4180
tailscale serve --bg --https=8443 http://127.0.0.1:4180   # 한 번만. tailnet 안에서만 열림
```

- macOS 앱 버전 Tailscale이면 `tailscale` 대신 `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
- 443 포트가 비어 있으면 `--https=8443`을 빼도 됩니다. 이미 다른 앱이 쓰고 있으면 지금처럼 다른 포트를 쓰세요(원본이 달라 저장소도 따로).
- **Funnel(`tailscale funnel`)은 쓰지 마세요.** 분석 결과(시청 기록)가 인터넷에 열립니다.

이제 태블릿에서 `https://내기기.tailnet이름.ts.net:8443`을 열면 됩니다.

### S-3. Takeout 넣기

`private/inbox/`에 받은 파일(.zip/.tgz, 분할된 `-001`, `-002`도 같이)을 그대로 넣습니다. 다운로드가 끝나 파일 크기가 멈추면 서버가 알아서 분석합니다. 수동으로 돌리려면 `npm run analyze`.

1. 시청 기록 분석(수 초) → 바로 `private/out/analysis.json.gz` 저장. 앱에서 바로 볼 수 있습니다.
2. API 키가 있으면 상세 분석을 받습니다. 받는 동안에도 앱은 쓸 수 있고, 끝나면 앱 요약 화면에 "새 분석 결과가 있습니다"가 뜹니다. 결정은 그대로 남습니다.
3. 할당량이 모자라면 멈췄다가 1시간마다 다시 시도해서, 다음 날 이어서 받습니다. 받은 데이터는 `private/cache/youtube.json`에 남아 다시 요청하지 않습니다.

새 Takeout을 받으면 같은 폴더에 넣으세요. 가장 최근 파일을 씁니다. 디스크를 아끼려면 이전 파일은 지워도 됩니다.

### S-4. 항상 켜 두기 (launchd, 선택)

`~/Library/LaunchAgents/local.subsift.serve.plist` (경로는 내 환경에 맞게):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.subsift.serve</string>
  <key>WorkingDirectory</key><string>/Users/나/Developer/subsift</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/나/.nvm/versions/node/v26.15.0/bin/node</string>
    <string>--import</string><string>./server/register.ts</string>
    <string>server/cli.ts</string><string>serve</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>/tmp/subsift.log</string>
  <key>StandardOutPath</key><string>/tmp/subsift.log</string>
</dict>
</plist>
```

```bash
launchctl load ~/Library/LaunchAgents/local.subsift.serve.plist     # 켜기
launchctl unload ~/Library/LaunchAgents/local.subsift.serve.plist   # 끄기
```

로그에는 개수·크기·할당량만 찍히고 제목이나 채널명은 남지 않습니다. 앱을 업데이트하면 `npm run build`만 다시 하면 됩니다(서버가 `dist/`를 그대로 내려줌).

### S-5. 서버 모드의 보안

- 서버는 `127.0.0.1`에만 열립니다. 다른 기기는 `tailscale serve`를 거쳐서만 접속합니다.
- 접속 이름(`Host`)이 localhost나 `*.ts.net`이 아니면 403으로 거부합니다(DNS 리바인딩 방어). 다른 사이트에서 보낸 POST도 거부합니다.
- 모든 응답에 아래 CSP와 `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`가 붙습니다.
- `api/config`는 OAuth 클라이언트 ID와 "API 키 있음/없음"만 알려 주고 키 자체는 보내지 않습니다.

---

정적 모드: `npm run build`로 만든 `dist/` 폴더를 아무 정적 파일 서버에 올리면 됩니다. 서버는 HTML·JS·CSS만 내려주고, 계산과 저장은 모두 브라우저 안(IndexedDB)에서 합니다.

## 0. 먼저 알아둘 것

| 기능                         | `http://localhost` | `https://…` | `http://192.168.x.x` 같은 LAN 주소 |
| ---------------------------- | ------------------ | ----------- | ---------------------------------- |
| 불러오기·카드 덱·내보내기    | 됨                 | 됨          | 됨                                 |
| 홈 화면 추가·오프라인 (PWA)  | 됨                 | 됨          | **안 됨** (보안 컨텍스트 아님)     |
| YouTube 일괄 취소 (OAuth)    | 됨                 | 됨          | **안 됨** (Google이 원본 거부)     |

- 그래서 태블릿에서 쓰려면 **HTTPS**(S절이나 2절, Tailscale) 또는 **태블릿 자체의 localhost**(아래 3절, Termux)로 띄웁니다.
- 데이터(IndexedDB)는 **원본(origin) 단위**로 저장됩니다. `https://a.example`과 `http://localhost:4173`은 서로 다른 저장소이고, 포트가 바뀌어도 다른 저장소입니다. 주소를 바꾸기 전에 정리 결과 화면에서 **결정 JSON 내보내기**로 백업해 두세요.
- 빌드는 상대 경로(`base: './'`)라서 `https://host/`에도, `https://host/subsift/` 같은 하위 폴더에도 그대로 올릴 수 있습니다. 화면 전환은 URL hash(`#/deck`)라서 서버에 SPA 리라이트 설정이 필요 없습니다.

## 1. 빌드

```bash
npm ci
npm run build        # → dist/
```

`dist/`에 들어가는 것:

- `index.html` — CSP가 `<meta http-equiv="Content-Security-Policy">`로 이미 들어 있습니다.
- `assets/` — 해시가 붙은 JS·CSS와 파싱 Web Worker
- `sw.js` — 오프라인용 service worker (빌드할 때 앱 셸 목록과 함께 생성)
- `version.json` — 빌드마다 바뀌는 버전 기록. 설정 화면의 "앱 버전"이 이 파일로 새 버전이 있는지 확인합니다(캐시하지 않고 매번 서버에서 받습니다).
- `manifest.webmanifest`, `icons/` — 홈 화면 추가용
- `dev.html` — 개발용 통계 표 페이지입니다. 올리지 않아도 되고, service worker도 캐시하지 않습니다.

API 키나 OAuth 클라이언트 ID는 빌드에 들어가지 않습니다. 앱을 연 뒤 **설정** 화면에 입력합니다.

## 2. 홈서버 + Tailscale HTTPS

홈서버(리눅스 PC, NAS, 라즈베리파이 등)에 `dist/`를 두고, Tailscale MagicDNS 이름(`내기기.tailnet이름.ts.net`)에 인증서를 붙여 태블릿에서 HTTPS로 접속하는 방법입니다. 인터넷에는 열리지 않고 내 tailnet 안에서만 보입니다.

### 2-1. Tailscale 준비

1. [Tailscale 관리 콘솔](https://login.tailscale.com/admin/dns)의 **DNS**에서 **MagicDNS**와 **HTTPS Certificates**를 켭니다.
2. 홈서버와 태블릿 모두 같은 tailnet에 로그인합니다.
3. 홈서버의 MagicDNS 이름을 확인합니다: `tailscale status --json | jq -r .Self.DNSName` (끝의 `.`은 뺍니다)

> 인증서는 Let's Encrypt에서 발급되므로 **기기 이름과 tailnet 이름이 공개 인증서 투명성(CT) 로그에 남습니다.** 실명이나 개인 정보가 들어간 기기 이름은 피하세요.

### 2-2. 가장 간단한 방법: `tailscale serve`

인증서 발급·갱신을 Tailscale이 알아서 합니다.

```bash
sudo mkdir -p /srv/subsift && sudo cp -r dist/. /srv/subsift/
sudo tailscale serve --bg /srv/subsift
# → https://내기기.tailnet이름.ts.net/ 에서 열림
tailscale serve status     # 확인
sudo tailscale serve reset # 끄기
```

이 방법은 응답 헤더를 바꿀 수 없지만, CSP는 `index.html`의 meta 태그로 이미 적용되므로 개인 용도로는 충분합니다. `frame-ancestors` 같은 헤더 전용 보호까지 원하면 2-3의 nginx를 쓰세요.

### 2-3. nginx + `tailscale cert`

```bash
# 인증서 발급 (90일 유효). 파일은 현재 폴더에 생깁니다.
cd /etc/ssl/private
sudo tailscale cert 내기기.tailnet이름.ts.net
# → 내기기.tailnet이름.ts.net.crt, 내기기.tailnet이름.ts.net.key
```

보안 헤더는 따로 파일로 둡니다. nginx는 `location` 안에 `add_header`가 하나라도 있으면 바깥의 `add_header`를 상속하지 않기 때문에, 각 `location`에서 이 파일을 다시 include합니다.

`/etc/nginx/snippets/subsift-headers.conf`:

```nginx
# index.html의 meta CSP와 같은 정책 + 헤더에서만 되는 frame-ancestors.
# 값은 `node build/print-csp.ts` 출력과 같아야 합니다.
add_header Content-Security-Policy "default-src 'self'; script-src 'self' https://accounts.google.com; connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com; img-src 'self' data: https://yt3.ggpht.com https://*.googleusercontent.com https://i.ytimg.com; style-src 'self' 'unsafe-inline'; font-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'" always;
add_header Referrer-Policy "no-referrer" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
```

`/etc/nginx/sites-available/subsift`:

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name 내기기.tailnet이름.ts.net;

    ssl_certificate     /etc/ssl/private/내기기.tailnet이름.ts.net.crt;
    ssl_certificate_key /etc/ssl/private/내기기.tailnet이름.ts.net.key;

    root /srv/subsift;
    index index.html;
    include snippets/subsift-headers.conf;

    # 해시가 붙은 파일은 영구 캐시
    location /assets/ {
        include snippets/subsift-headers.conf;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
    }

    # 새 배포가 바로 보이도록 HTML과 service worker는 매번 확인 (`/` 요청도 여기로 옴)
    location = /index.html {
        include snippets/subsift-headers.conf;
        add_header Cache-Control "no-cache" always;
    }
    location = /sw.js {
        include snippets/subsift-headers.conf;
        add_header Cache-Control "no-cache" always;
    }

    location = /dev.html { return 404; }
}
```

`.webmanifest`의 MIME 타입(`application/manifest+json`)은 최근 nginx의 `mime.types`에 들어 있습니다. 오래된 버전이면 `/etc/nginx/mime.types`에 `application/manifest+json webmanifest;` 한 줄을 추가하세요(server 블록에 `types {}`를 새로 쓰면 기본 목록 전체가 사라지니 주의).

```bash
sudo ln -s /etc/nginx/sites-available/subsift /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

인증서 갱신: `tailscale cert`는 만료가 가까울 때만 새로 발급하므로 주 1회 돌리면 됩니다.

```cron
# /etc/cron.d/subsift-cert
0 4 * * 1 root cd /etc/ssl/private && tailscale cert 내기기.tailnet이름.ts.net && systemctl reload nginx
```

Caddy를 쓴다면 `*.ts.net` 이름의 인증서를 tailscaled에서 자동으로 받아 오므로 `tailscale cert`와 cron이 필요 없습니다.

```caddy
내기기.tailnet이름.ts.net {
    root * /srv/subsift
    file_server
    header Content-Security-Policy "…node build/print-csp.ts 출력값…"
    header Referrer-Policy no-referrer
    header /sw.js Cache-Control no-cache
    header /index.html Cache-Control no-cache
}
```

### 2-4. 업데이트

`dist/`를 새로 빌드해 같은 폴더에 덮어씁니다. 앱은 HTML을 네트워크에서 먼저 받으므로(오프라인일 때만 캐시) 새로고침하면 새 버전이 뜹니다. 새 service worker는 열려 있는 Subsift 탭을 모두 닫은 뒤 활성화되고, 그때 이전 캐시를 지웁니다.

탭을 닫지 않고 바로 받으려면 앱의 **설정 → 앱 버전**에서 "업데이트 확인" 후 "새 버전으로 업데이트"를 누릅니다. service worker와 앱 셸 캐시를 지우고 다시 불러오며, 저장된 결정과 설정(IndexedDB)은 그대로입니다. 화면에 보이는 버전이 서버의 `version.json`과 다르면 새 버전이 있는 것입니다. 확인하지 못했다고 나오면 서버가 꺼져 있어서 저장된 사본을 보고 있을 수 있습니다.

## 3. Termux에서 localhost로 쓰기 (태블릿 단독)

홈서버 없이 태블릿 안에서만 쓰는 방법입니다. `http://localhost`는 보안 컨텍스트라서 PWA와 OAuth가 모두 됩니다.

1. PC에서 빌드하고 `dist/`를 태블릿으로 옮깁니다 (USB, `adb push dist /sdcard/Download/subsift`, Syncthing 등). Termux 안에서 직접 빌드할 수도 있지만 Vite의 네이티브 바이너리가 Android를 지원하지 않을 수 있어 PC 빌드를 권장합니다.
2. Termux:

   ```bash
   pkg install python
   termux-setup-storage                 # /sdcard 접근 허용 (한 번만)
   cp -r /sdcard/Download/subsift ~/subsift
   cd ~/subsift
   termux-wake-lock                     # 백그라운드에서 종료되지 않게
   python -m http.server 4173 --bind 127.0.0.1
   ```

   `--bind 127.0.0.1`을 꼭 붙이세요. 빼면 같은 Wi-Fi의 다른 기기에서도 접속할 수 있습니다.

3. Chrome에서 `http://localhost:4173`을 열고, 메뉴 → **홈 화면에 추가**(또는 **앱 설치**)를 누릅니다.
4. 한 번 설치하면 service worker가 앱 셸을 캐시하므로, 다음부터는 Termux 서버가 꺼져 있어도 홈 화면 아이콘으로 열립니다. 새 버전을 올릴 때만 서버를 다시 켜면 됩니다.

**포트를 바꾸지 마세요.** `localhost:4173`과 `localhost:8080`은 서로 다른 원본이라 저장된 결정이 보이지 않고, OAuth에 등록한 원본과도 달라집니다.

## 4. OAuth·API 키 원본 등록

배포 주소가 정해지면 GCP 콘솔에 그 주소를 등록해야 합니다. 자세한 절차와 오류 대처는 [docs/OAUTH.md](OAUTH.md)에 있습니다. 요약:

| 배포 방식          | 승인된 JavaScript 원본 (OAuth)          | API 키 HTTP 리퍼러 제한 (선택)            |
| ------------------ | --------------------------------------- | ----------------------------------------- |
| 개발 서버          | `http://localhost:5173`                 | `http://localhost:5173/*`                 |
| Tailscale HTTPS    | `https://내기기.tailnet이름.ts.net`     | `https://내기기.tailnet이름.ts.net/*`     |
| Termux             | `http://localhost:4173`                 | `http://localhost:4173/*`                 |

- 원본에는 경로와 끝의 `/`를 넣지 않습니다. 443이 아닌 포트를 쓰면 포트까지 넣습니다.
- 하위 폴더(`https://host/subsift/`)에 올려도 원본은 `https://host`입니다.
- 원본을 바꾸면 반영까지 몇 분 걸릴 수 있습니다. `origin_mismatch`가 나면 주소창의 원본과 등록값을 비교하세요.

## 5. 배포 후 확인

1. 주소를 열고 Chrome 개발자 도구(또는 데스크톱에서 원격 디버깅) **Console**에 `Content Security Policy` 오류가 없는지 봅니다.
2. **Application → Manifest**에 아이콘과 이름이 보이고, **Service workers**에 `sw.js`가 activated 상태인지 봅니다.
3. **Network**를 **Offline**으로 바꾸고 새로고침해도 불러오기 화면이 뜨는지 봅니다.
4. Takeout을 넣고 덱을 넘기는 동안 **Network** 탭에 내 주소 외의 요청이 없는지 봅니다. (API 키를 넣었으면 `www.googleapis.com`과 썸네일 이미지 서버만 보여야 합니다.)

## 오프라인 캐시가 담는 것

service worker(`sw.js`)는 **앱 셸만** 캐시합니다: `index.html`, `assets/`의 JS·CSS·Worker, `manifest.webmanifest`, 아이콘, `favicon.svg`.

- 다른 출처의 요청(`www.googleapis.com`, `oauth2.googleapis.com`, `accounts.google.com`, 썸네일 이미지)은 service worker가 **가로채지도 캐시하지도 않습니다.** 브라우저가 평소대로 처리합니다.
- 시청 기록, 통계, 결정은 캐시가 아니라 IndexedDB에 있고, 설정의 **이 기기의 Subsift 데이터 모두 삭제**로 지워집니다. 앱 셸 캐시에는 개인 데이터가 없습니다. 캐시까지 지우려면 Chrome **사이트 설정 → 데이터 삭제**를 쓰세요.
