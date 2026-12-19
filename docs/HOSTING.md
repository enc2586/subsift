# 공개 서비스로 올리기 (`cloud/`)

누구나 휴대폰에서 자기 Takeout을 넣어 쓰는 웹앱으로 띄우는 방법이다. 내 Mac에서 혼자 쓰는 설정은 [DEPLOY.md](DEPLOY.md)를 본다. 둘 다 같은 `cloud/` 서버를 쓴다.

## 구조와 개인정보 모델

```
브라우저 ── Takeout을 직접 파싱 (파일은 업로드하지 않는다, IndexedDB에 저장)
   │
   ├─ 채널 ID·영상 ID만 ──▶ cloud/ 서버 ──▶ YouTube Data API (운영자 키)
   │                          └─ SQLite 캐시 (공개 데이터만, 모두가 함께 씀)
   ├─ 구독 취소(채널 ID, 세션 쿠키) ──▶ cloud/ 서버 ──▶ YouTube Data API (사용자의 OAuth 토큰, 서버 메모리에만)
   └─ 광고(선택) ──▶ 별도 원본의 iframe
```

- 서버가 받는 것은 ID 목록뿐이다. 시청 시각, 제목, 기록 파일은 오지 않는다. 다만 **ID 목록만으로도 어떤 채널을 구독하고 어떤 영상을 봤는지 알 수 있으므로** 개인정보 처리방침에 적는다.
- 일괄 구독 취소를 쓰면 서버가 Google 로그인(code flow)을 맡는다. 액세스 토큰, 그 계정의 구독 목록, 취소할 채널 ID는 서버 메모리에만 있고 실행이 끝나면 토큰을 철회한다. 디스크에는 계정 채널 ID의 HMAC과 그날 취소한 개수만 하루 동안 둔다([OAUTH.md](OAUTH.md)). 이것도 처리방침에 적는다.
- 로그는 API 요청마다 한 줄(메서드, 경로, 상태, 걸린 시간, ID 개수)이다. ID, IP, 본문은 남기지 않는다. YouTube 오류는 종류와 이유 코드만 남긴다.
- 클라이언트별 제한은 IP를 프로세스마다 새로 만드는 비밀값으로 HMAC한 값을 메모리에만 둔다. 재시작하면 사라진다. (IPv6는 /64 단위로 묶는다.)
- **앞단의 로그는 서버가 통제하지 못한다.** 리버스 프록시나 호스팅의 접근 로그에는 IP가 남을 수 있으니 설정을 확인한다.
- 캐시한 데이터는 30일을 넘겨 두지 않는다(YouTube API 정책). 채널 정보는 7일마다, 영상 길이는 30일마다 다시 받고, 오래된 행은 6시간마다 지운다.

## 실행

```bash
npm ci && npm run build
YT_FAKE=1 npm run cloud                         # 키 없이 가짜 데이터로 화면 확인
node --env-file=cloud/.env cloud/main.ts        # 설정 파일로 실행 (cloud/env.example 참고)
npm run cloud:dev                               # 서버 코드를 고치면 다시 시작
```

Node 24 이상이 필요하다. 빌드 단계 없이 TypeScript를 바로 실행한다.

## 환경 변수

| 이름 | 기본값 | 설명 |
| --- | --- | --- |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | 듣는 주소. 컨테이너에서는 `0.0.0.0` (Dockerfile에 설정됨) |
| `YT_API_KEY` | 없음 | YouTube Data API 키. 없으면 상세 정보만 꺼지고 앱은 동작한다. 브라우저로 보내지 않는다 |
| `OAUTH_CLIENT_ID` / `OAUTH_CLIENT_SECRET` | 없음 | 일괄 구독 취소용 OAuth 웹 클라이언트. 둘 다 있어야 켜지고, 보안 비밀은 브라우저로 보내지 않는다([OAUTH.md](OAUTH.md)) |
| `UNSUB_PER_DAY` | `100` | Google 계정 하나가 하루(태평양 시간)에 구독 취소할 수 있는 채널 수 |
| `SUPPORT_URL` | 없음 | 결과 화면의 후원 링크(`https:`만). 없으면 숨긴다 |
| `DATA_DIR` | `./data` | SQLite 파일(`cloud.sqlite`) 위치. 쓰기 권한이 필요하다 |
| `DIST_DIR` | `dist` | 빌드한 앱 |
| `DAILY_QUOTA` | `9000` | 서버 전체가 하루(태평양 시간)에 쓰는 할당량 |
| `PROJECT_QUOTA` | `10000` | YouTube 프로젝트의 하루 할당량 전체(조회 + 구독 취소). 앱이 보여 주는 "오늘 약 n개까지 구독 취소할 수 있어요"의 출발점. 증설을 받았으면 그 값으로 |
| `CLIENT_DAILY_UNITS` | `1500` | 클라이언트 하나가 하루에 쓰는 할당량 |
| `RATE_PER_MINUTE` | `60` | 클라이언트 하나의 분당 API 요청 수. 넘으면 429 |
| `TRUST_PROXY` | `0` | `1`이면 `X-Forwarded-For`의 **마지막** 값을 클라이언트 주소로 쓴다. Fly.io에서는 `Fly-Client-IP`를 쓴다 |
| `PUBLIC_ORIGIN` | 없음 | 사용자가 여는 주소(경로 없이). `Origin` 검사와 광고 프레임에 쓴다 |
| `HSTS` | `0` | `1`이면 `Strict-Transport-Security`를 보낸다 |
| `YT_FAKE` | `0` | `1`이면 가짜 데이터로 답한다. 캐시는 메모리에만 둔다. **운영에 쓰지 않는다** |
| `ADS_PROVIDER` | 없음 | `adsense`, `adfit`, `none` |
| `ADS_CLIENT` | 없음 | AdSense 게시자 ID(`ca-pub-…`) |
| `ADS_FRAME_ORIGIN` | 없음 | 광고 프레임의 원본. `https`이고 앱과 다른 호스트여야 한다 |
| `ADS_SLOTS` | 없음 | 위치별 광고 단위 JSON. 위치는 `summary`, `result`, `insights` |

광고 설정이 하나라도 잘못되면 광고만 끄고 시작하면서 이유를 로그에 남긴다.

### 빌드할 때 넣는 값

| 변수 | 예 | 설명 |
| --- | --- | --- |
| `SUBSIFT_PUBLIC_ORIGIN` | `https://subsift.example.com` | 링크 미리보기(`og:image`, `og:url`, canonical)를 절대 주소로 넣는다. 없으면 미리보기 이미지가 빠진다 |
| `VITE_CONTACT_URL` | `mailto:hello@example.com` | 운영자 문의처. 앱의 개인정보 화면과 `/privacy`·`/terms` 문서에 들어간다(`mailto:`나 `https://`만). **`SUBSIFT_PUBLIC_ORIGIN`이 있는 빌드에서 비어 있거나 형식이 틀리면 빌드가 실패한다**(`build/legal.ts`) |

Docker에서는 `docker build --build-arg SUBSIFT_PUBLIC_ORIGIN=… --build-arg VITE_CONTACT_URL=… .`로 넣는다. 링크 미리보기 이미지는 `node scripts/make-og.ts`로 다시 만든다.

## 할당량 계산

YouTube Data API 기본 할당량은 **프로젝트당 하루 10,000 units**이고, 태평양 시간 자정(한국 시간 오후 4시, 겨울에는 5시)에 초기화된다.

| 작업 | 비용 |
| --- | --- |
| 채널 정보 (`channels.list`) | 채널 50개당 1 |
| 최근 업로드 (`playlistItems.list`) | 채널 1개당 1 |
| 최근 업로드의 길이·조회수 (`videos.list`) | 채널 약 8개당 1 |
| 시청한 영상 길이 (`videos.list`) | 영상 50개당 1 |
| 로그인한 계정 확인 / 구독 목록 조회 / 구독 취소 (사용자 OAuth) | 1 / 50개당 1 / **50** |

- 구독 300개, 시청한 영상 1만 개인 사용자가 처음 오면 약 `6 + 300 + 36 + 200 = 540` units이다. 캐시에 없는 사용자는 **하루 16명 정도**면 9,000을 다 쓴다. 인기 채널과 영상은 캐시가 겹쳐 점점 늘어난다.
- 다 쓰면 캐시에 있는 것만 답하고 `error: "quota"`를 돌려준다. 앱은 길이·활동 정보 없이 계속 동작한다.
- **구독 취소도 같은 프로젝트의 할당량을 쓴다.** 채널 100개 취소가 5,000 units이다. 취소 기능을 켜면 `DAILY_QUOTA`를 낮춰 몫을 남기거나, 공개하기 전에 [할당량 증설](https://support.google.com/youtube/contact/yt_api_form)을 신청한다. 할당량을 늘리려고 프로젝트를 나누는 것은 YouTube API 정책 위반이다.
- `CLIENT_DAILY_UNITS`와 분당 제한은 IP 단위다. 통신사 NAT처럼 여러 사람이 한 IP를 쓰면 몫을 함께 쓰므로, 휴대폰 사용자가 많으면 값을 올린다.
- 구독 취소도 서버가 부르므로 서버가 쓴 양을 직접 센다. `GET api/v1/quota`는 `PROJECT_QUOTA − 조회에 쓴 양 − 구독 취소에 쓴 양`이다. Google이 `quotaExceeded`를 돌려주면(조회든 구독 취소든) 그날은 0으로 본다. 서버는 남은 양이 50 units보다 적으면 구독 취소를 더 보내지 않고, 계정마다 `UNSUB_PER_DAY`개에서 멈춘다. 앱은 이 값으로 구독 취소 전에 오늘 처리할 수 있는 채널 수를 보여 준다.
- 클라이언트 ID는 공개된 값이라 누군가 OAuth 주소를 직접 만들어 받은 토큰으로 서버를 거치지 않고 할당량을 쓸 수는 있다. Cloud Console의 `subscriptions.delete` 호출 수가 서버의 `unsub_quota`보다 많으면 그런 사용이 있다는 뜻이다([OAUTH.md](OAUTH.md) "남는 위험").
- 서버는 **한 대만** 띄운다. 할당량 장부와 캐시가 로컬 SQLite에 있어서 여러 대면 각자 9,000까지 쓰려고 한다.

## 배포

HTTPS가 꼭 필요하다(PWA, Google 로그인). 운영에서는 `PUBLIC_ORIGIN`, `HSTS=1`, `TRUST_PROXY=1`을 설정한다.

`TRUST_PROXY=1`은 **프록시가 정확히 한 겹**이고 서버에 직접 접속할 길이 없을 때만 쓴다. CDN을 프록시 앞에 하나 더 두면 모든 사용자가 CDN 주소 하나로 묶인다. 프록시는 `Host` 헤더를 그대로 넘겨야 한다(출처 검사와 광고 호스트 구분에 쓴다).

### Cloudflare Pages + 백엔드 VM

공개 서비스는 이 구성으로 올린다. 사용자 도메인(아래 예에서 `app.example.com`)의 Cloudflare Pages가 정적 앱을 내려주고, `/api/*`만 Pages Function이 Cloudflare Tunnel을 거쳐 백엔드 VM의 `cloud/`로 넘긴다.

```
브라우저 ── https://app.example.com
   ├─ 정적 파일(index.html, assets/, sw.js …) ── Cloudflare Pages (dist/, 보안 헤더는 dist/_headers)
   └─ /api/* ── Pages Function (functions/api/[[path]].ts)
                  └─ https://api-origin.example.com (Tunnel 공개 호스트, Cloudflare Access 서비스 토큰으로 막음)
                       └─ 백엔드 VM의 cloudflared ── 127.0.0.1:8787 (cloud/)
```

앱은 상대 경로 `api/v1/*`만 부르고 CSP가 `connect-src 'self'`라서 API는 앱과 같은 원본에 있어야 한다. Pages의 `_redirects`는 다른 호스트로 프록시하지 못하므로 Function이 넘긴다. Function이 없으면 Pages가 `api/v1/config`에 `index.html`을 돌려주고, 운영 빌드의 앱은 "서버에 연결하지 못했어요"를 띄운다.

**고른 구성과 대안**

| 안 | 구조 | 장점 | 단점 |
| --- | --- | --- | --- |
| **(a) 이 구성** | 정적은 Pages, `/api/*`는 Pages Function → Tunnel → VM | VM이 멈춰도 앱이 열리고 기기 안 분석·덱·결과는 돈다. Pages의 미리보기와 되돌리기를 쓴다. VM에 들어오는 포트가 없다 | 프록시 Function과 `_headers`가 필요하다. Function 호출 수 한도(무료 요금제 하루 10만 건)를 API 요청이 쓴다. 클라이언트 주소는 Function이 따로 넘겨야 한다 |
| (b) Tunnel만 | Cloudflare → Tunnel → VM의 `cloud/`가 앱과 API를 함께 | 코드 변경이 가장 적다. 보안 헤더를 서버가 붙인다 | VM이 멈추면 처음 오는 사람은 앱을 못 연다. 미리보기·즉시 되돌리기가 없다 |
| (c) API를 다른 원본에 | 앱은 Pages, API는 `api.example.com` | Pages와 VM이 완전히 나뉜다 | CORS, `credentials`, CSP `connect-src`, 로그인 뒤 돌아올 절대 주소, 쿠키 정책을 다 바꿔야 하고 같은 출처만 부른다는 개인정보 제약(SPEC)과 어긋난다 |

(a)를 고른 이유는 서버가 멈춰도 앱의 핵심(기기 안 처리)이 살아 있고, 배포를 Pages에서 되돌릴 수 있어서다. 급하면 (b)로 먼저 열 수 있고, 그때의 VM 설정은 (a)에서도 거의 그대로 쓴다.

**저장소에 있는 것**

- `functions/api/[[path]].ts`: `/api/*` 프록시. 경로와 쿼리만 `API_ORIGIN`으로 옮기고, 리디렉션을 따라가지 않으며(로그인의 302는 브라우저가 따라간다), `Set-Cookie`·`Location`을 그대로 돌려준다. 브라우저가 보낸 주소 헤더(`X-Forwarded-For`, `X-Real-IP`, `Forwarded`, `True-Client-IP`, `cf-*`)와 `x-subsift-*`를 지우고, Cloudflare가 준 `CF-Connecting-IP`를 `x-subsift-client-ip`로, `PROXY_SECRET`을 `x-subsift-proxy`로, Access 서비스 토큰을 `cf-access-client-id`·`cf-access-client-secret`으로 붙인다. `API_ORIGIN`이 없으면 503(JSON)이다. 동작은 `tests/pages-proxy.test.ts`가 확인한다.
- `dist/_headers`: 빌드가 `build/security-headers.ts`로 만든다. `cloud/`가 붙이는 것과 같은 CSP(`frame-ancestors` 포함), HSTS, `Referrer-Policy`, `Permissions-Policy`, COOP, `nosniff`를 모든 경로에 붙이고, Pages 기본값 `Access-Control-Allow-Origin: *`를 뗀다. `assets/*`는 1년 캐시, `*.pages.dev` 주소는 `noindex`다. Function 응답에는 `_headers`가 붙지 않으므로 API 응답 헤더는 `cloud/`가 붙인 그대로다.

**Pages 프로젝트**

| 항목 | 값 |
| --- | --- |
| 빌드 명령 / 출력 폴더 | `npm run build` / `dist` (저장소 루트의 `functions/`는 Pages가 알아서 올린다) |
| 빌드 환경 변수 | `NODE_VERSION=24`, `SUBSIFT_PUBLIC_ORIGIN=https://app.example.com`, `VITE_CONTACT_URL=…` |
| Production 변수 | `API_ORIGIN=https://api-origin.example.com` |
| Production 비밀(Secret) | `PROXY_SECRET`, `ACCESS_CLIENT_ID`, `ACCESS_CLIENT_SECRET` |
| Preview | `API_ORIGIN`을 넣지 않는다. 미리보기가 운영 서버와 할당량을 쓰지 않고 API에 503을 준다 |
| 사용자 도메인 | `app.example.com`. 운영 `*.pages.dev` 주소는 사용자 도메인으로 보낸다(Bulk Redirect) |

`PROXY_SECRET`은 충분히 긴 임의 값(`openssl rand -hex 32`)이고 VM의 `PROXY_SECRET`과 같아야 한다. 비밀 값은 저장소, 이슈, 로그에 넣지 않는다.

**Tunnel과 Access**

```yaml
# 백엔드 VM의 cloudflared 설정(터널 토큰으로 설치한 경우 대시보드의 Public Hostname에 같은 값)
ingress:
  - hostname: api-origin.example.com
    service: http://127.0.0.1:8787
    originRequest:
      httpHostHeader: app.example.com
  - service: http_status:404
```

- `api-origin.example.com`에 Cloudflare Access 애플리케이션을 만들고 정책은 Service Auth(서비스 토큰 하나)만 둔다. 그 토큰의 ID와 비밀이 Pages의 `ACCESS_CLIENT_ID`·`ACCESS_CLIENT_SECRET`이다.
- `httpHostHeader`는 서버의 출처 검사와 광고 호스트 구분이 사용자 도메인을 보게 한다(`PUBLIC_ORIGIN`을 넣으면 출처 검사는 그것으로도 통과한다).
- 백엔드 VM은 들어오는 포트를 열지 않는다. `cloud/`는 `127.0.0.1`에만 묶고, 관리 접속은 tailnet으로만 한다.

**백엔드 VM의 `cloud/` 환경 변수**

```bash
HOST=127.0.0.1
PORT=8787
PUBLIC_ORIGIN=https://app.example.com
HSTS=1
TRUST_PROXY=0
DATA_DIR=/data
```

**클라이언트 주소는 아직 서버가 읽지 않는다.** 서버는 지금 `x-subsift-client-ip`와 `x-subsift-proxy`를 보지 않는다. `TRUST_PROXY=0`이면 모든 요청이 `cloudflared`의 주소(`127.0.0.1`) 하나로 보여, `RATE_PER_MINUTE`와 `CLIENT_DAILY_UNITS`가 사용자마다가 아니라 서비스 전체의 상한이 된다. `TRUST_PROXY=1`로 바꿔도 `X-Forwarded-For`는 Function이 지운 뒤 Cloudflare가 Tunnel 앞에서 다시 채우는 값이라, 터널 호스트가 앱과 같은 zone인지 등 구성에 따라 Worker 주소 하나가 되거나 달라지고 믿을 근거가 없다. 서버가 `PROXY_SECRET`을 확인하고 그때만 `x-subsift-client-ip`를 믿게 바꾸기 전에는 공개하지 않는다.

**Google OAuth**

승인된 리디렉션 URI는 `https://app.example.com/api/v1/auth/callback` 하나다. JavaScript 원본은 비워 둔다.

**배포 뒤 확인**

```bash
curl -sI https://app.example.com/                   # CSP(frame-ancestors 포함), HSTS, COOP, Permissions-Policy 있음, Access-Control-Allow-Origin 없음
curl -s https://app.example.com/api/v1/config       # JSON (HTML이면 Function이나 Tunnel 설정을 본다)
curl -sI https://api-origin.example.com/api/v1/health   # 서비스 토큰 없이는 Access가 막음(403 또는 로그인 화면)
curl -sI https://<프로젝트>.pages.dev/              # 사용자 도메인으로 리디렉션
```

Cloudflare zone에서 스크립트를 넣거나 응답을 바꾸는 기능(Rocket Loader, Email Address Obfuscation, Zaraz, Web Analytics)은 끈다. CSP에 막히거나 외부 요청 허용 목록을 벗어난다. `/api/*`는 캐시하지 않고 봇 챌린지에서 뺀다(앱의 `fetch`가 HTML 챌린지를 받으면 연결 실패로 보인다).

### Docker + 리버스 프록시 (VPS)

```bash
docker build -t subsift .
docker run -d --name subsift --restart unless-stopped \
  -p 127.0.0.1:8787:8787 -v subsift-data:/data \
  --env-file cloud/.env -e HOST=0.0.0.0 -e DATA_DIR=/data -e DIST_DIR=/app/dist subsift
```

`env.example`에서 복사한 파일에는 `HOST`, `DATA_DIR`, `DIST_DIR`가 로컬용 값으로 들어 있어서 위처럼 `-e`로 덮어쓴다(또는 파일에서 지운다).

Caddy (인증서는 자동):

```caddy
subsift.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

nginx를 쓰면 `proxy_set_header Host $host;`와 `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`를 넣는다. 보안 헤더와 압축, 캐시 헤더는 서버가 붙이므로 프록시에서 다시 붙이지 않는다.

### Fly.io

```bash
fly launch --no-deploy                      # Dockerfile을 그대로 쓴다
fly volumes create subsift_data --size 1 --region nrt
fly secrets set YT_API_KEY=발급받은_키
```

`fly.toml`:

```toml
[env]
  PUBLIC_ORIGIN = "https://앱이름.fly.dev"
  TRUST_PROXY = "1"
  HSTS = "1"

[http_service]
  internal_port = 8787
  force_https = true
  min_machines_running = 1

[[mounts]]
  source = "subsift_data"
  destination = "/data"
```

```bash
fly deploy
fly scale count 1
```

서버는 `node` 사용자로 돈다. 시작할 때 `Cannot open the cache`가 나오면 볼륨 소유자를 한 번 바꾼다: `fly ssh console -C "chown -R node:node /data"`.

### Cloud Run

```bash
gcloud run deploy subsift --source . --region asia-northeast3 \
  --allow-unauthenticated --port 8787 --max-instances 1 \
  --set-env-vars TRUST_PROXY=1,HSTS=1,PUBLIC_ORIGIN=https://subsift.example.com \
  --set-secrets YT_API_KEY=subsift-yt-key:latest
```

디스크가 인스턴스와 함께 사라지므로 새로 뜰 때마다 캐시와 할당량 장부가 비어 있다(실제 할당량은 Google이 막고, 서버는 그 오류를 보면 그날을 마감한다). 할당량을 아끼려면 볼륨이 있는 곳이 낫다.

### 확인

```bash
curl https://subsift.example.com/api/v1/health     # {"ok":true}
curl https://subsift.example.com/api/v1/config     # enrichment, bulkUnsubscribe, ads
```

## Google Cloud 설정

### API 키

1. 프로젝트를 만들고 **YouTube Data API v3**를 켠다.
2. **사용자 인증 정보 → API 키**를 만든다.
3. **API 제한**을 *YouTube Data API v3* 하나로 건다. 서버가 호출하므로 HTTP 리퍼러 제한은 걸지 않는다. 고정 IP가 있으면 IP 제한을 더한다.
4. 키는 비밀 저장소나 `cloud/.env`(git 제외)에만 둔다.

### OAuth 클라이언트 (일괄 구독 취소)

1. **OAuth 동의 화면**: 사용자 유형 *외부*, 앱 이름, 지원 메일, 홈페이지, 개인정보 처리방침 URL, 승인된 도메인을 채운다.
2. **OAuth 클라이언트 ID → 웹 애플리케이션**. **승인된 리디렉션 URI**에 `PUBLIC_ORIGIN/api/v1/auth/callback`을 넣는다. **승인된 JavaScript 원본은 비워 둔다**(브라우저가 토큰을 직접 받지 못하게). 클라이언트 ID와 보안 비밀을 `OAUTH_CLIENT_ID`·`OAUTH_CLIENT_SECRET`에 넣는다(보안 비밀은 `fly secrets set` 같은 비밀 저장소에).
3. 앱이 요청하는 `https://www.googleapis.com/auth/youtube`는 **민감한 범위**다. 확인(verification)을 받기 전에는 "확인하지 않은 앱" 경고가 나오고 **사용자 100명**까지만 쓸 수 있다. 동의 화면 설정(범위 등록 포함), 확인 신청 체크리스트, 범위 근거와 시연 영상 대본은 [OAUTH.md "공개용"](OAUTH.md#공개용-프로덕션-oauth-확인)에 있다. 확인을 받기 전에는 `OAUTH_CLIENT_ID`를 비워 둔다.

### 공개하기 전에

- 개인정보 처리방침은 `privacy.html`(`/privacy`), 이용약관은 `terms.html`(`/terms`)이다. JavaScript 없이 열리는 정적 문서이고 한국어 뒤에 영어판이 있다. `class="todo"`인 자리표시자(운영자 이름, 보호책임자, 시행일, 호스팅 업체, 서버 소재 국가, 관할 법원)를 채우고 `VITE_CONTACT_URL`을 넣어 빌드한다. 앱의 `#privacy`는 그 요약이다.
- 처리방침은 "Cloudflare Pages(정적 앱) + 같은 출처 Pages Function 프록시 → Cloudflare Tunnel → VM의 `cloud/`" 배포를 가정해 위탁·국외 이전·중간 전달을 적었다. **배포 구성(무엇을 누가 전달하고 호스팅하는지)을 바꾸면 `privacy.html`과 `src/lib/i18n`의 `privacy.*` 문구를 같이 고친다.**
- 두 문서의 내용을 바꾸면 `src/lib/consent.ts`의 `CONSENT_VERSION`과 문서의 `data-consent-version`을 올린다. 앱이 다음 실행 때 다시 동의를 묻는다.

## 광고 프레임 (선택)

광고 스크립트가 앱의 IndexedDB(시청 기록)와 화면을 읽지 못하도록, 광고는 **다른 원본**의 iframe 안에서만 돈다. 같은 서버가 `Host`를 보고 광고 호스트에는 `/frame?slot=위치` 페이지만 내려준다.

1. 서브도메인(`ads.example.com`)을 같은 서버로 연결하고 인증서를 붙인다(Caddy라면 `subsift.example.com, ads.example.com { … }`, Fly는 `fly certs add ads.example.com`).
2. 환경 변수:

   ```
   PUBLIC_ORIGIN=https://subsift.example.com
   ADS_PROVIDER=adfit
   ADS_FRAME_ORIGIN=https://ads.example.com
   ADS_SLOTS={"summary":{"unit":"DAN-발급받은값","width":320,"height":100}}
   ```

3. 서버가 앱 페이지의 CSP(헤더와 meta)에 `frame-src`를 넣으므로 다시 빌드할 필요는 없다.
4. `curl -H 'Host: ads.example.com' http://127.0.0.1:8787/frame?slot=summary`로 확인한다.

알아 둘 것:

- 프레임은 `{type: 'subsift-ad', slot, filled}`를 `PUBLIC_ORIGIN`에만 `postMessage`한다. 앱은 `filled: false`면 자리를 접는다.
- 프레임의 CSP는 광고사의 도메인만 허용한다([cloud/ads.ts](../cloud/ads.ts)). 광고사가 도메인을 바꾸면 광고가 비어 보일 수 있으니 콘솔의 CSP 오류를 보고 고친다. 실제 광고 계정으로는 아직 확인하지 않았다.
- **신청 전에 광고사 정책을 확인한다.** AdSense는 광고 코드를 iframe에 넣는 것과 콘텐츠 없는 화면의 광고를 제한하므로, 이 격리 구조가 승인되지 않을 수 있다. 승인 때문에 광고를 앱 원본에 직접 넣으면 광고 스크립트가 시청 기록을 읽을 수 있게 되므로 그렇게 하지 않는다.
- AdSense가 요구하는 `ads.txt`는 최상위 도메인에 둔다. 앱이 최상위 도메인이면 `public/ads.txt`를 만들어 빌드한다.
- 더 강하게 나누려면 광고용으로 아예 다른 도메인을 쓴다.
