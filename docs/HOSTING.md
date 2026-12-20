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
- 지인 테스트(`OAUTH_TESTING=1`)에서는 **테스트 사용자 등록을 요청한 Google 계정 이메일**을 받는다. 디스크와 로그에는 남기지 않고 운영자의 Discord 채널(`DISCORD_WEBHOOK_URL`)로만 보낸다. 같은 요청을 두 번 보내지 않으려고 이메일의 SHA-256만 1시간 메모리에 둔다. Discord가 이전받는 자가 되므로 처리방침에 적는다([OAUTH.md "지인 테스트용"](OAUTH.md#지인-테스트용-테스트-모드로-공개-주소에-올리기)).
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
| `OAUTH_TESTING` | `0` | `1`이면 OAuth 동의 화면이 "테스트" 상태라고 앱에 알리고, 테스트 사용자 등록 요청(`api/v1/testers`)을 받아 Discord로 보낸다. 추가는 운영자가 콘솔에서 한다([OAUTH.md](OAUTH.md) "지인 테스트용") |
| `TESTER_PASSCODE` | | `OAUTH_TESTING`일 때 등록 요청에 필요한 참여 코드(링크와 함께 지인에게 준다). 없으면 등록 요청을 받지 않는다. 틀리면 그 클라이언트를 5초부터 두 배씩, 최대 하루 막는다. 비밀 |
| `DISCORD_WEBHOOK_URL` | | `OAUTH_TESTING`일 때 등록 요청(이메일과 콘솔에서 추가하는 에이전트용 프롬프트)을 보낼 Discord 웹후크. 없으면 등록 요청을 받지 않는다. 비밀 |
| `GCP_PROJECT_ID` | | `OAUTH_TESTING`일 때 프롬프트에 넣을 Google Cloud 프로젝트 ID(선택) |
| `UNSUB_PER_DAY` | `30` | Google 계정 하나가 하루(태평양 시간)에 구독 취소할 수 있는 채널 수. `UNSUB_PER_DAY × 50`이 `UNSUB_DAILY_UNITS`보다 크면 시작할 때 경고한다 |
| `SUPPORT_URL` | 없음 | 결과 화면의 후원 링크(`https:`만). 없으면 숨긴다 |
| `DATA_DIR` | `./data` | SQLite 파일(`cloud.sqlite`) 위치. 쓰기 권한이 필요하다 |
| `DIST_DIR` | `dist` | 빌드한 앱 |
| `DAILY_QUOTA` | `7000` | 조회(썸네일·영상 길이·채널 활동)가 서버 전체에서 하루(태평양 시간)에 쓰는 할당량 |
| `UNSUB_DAILY_UNITS` | `PROJECT_QUOTA − DAILY_QUOTA` | 일괄 구독 취소(로그인 확인, 구독 목록, 구독 취소)가 모든 계정을 합쳐 하루에 쓰는 할당량. 앱이 보여 주는 "오늘 약 n개까지 구독 취소할 수 있어요"의 출발점 |
| `PROJECT_QUOTA` | `10000` | YouTube 프로젝트의 하루 할당량 전체(조회 + 구독 취소). 두 쪽을 합쳐 이 값에 닿으면 조회도 구독 취소도 멈춘다. `DAILY_QUOTA + UNSUB_DAILY_UNITS`가 이보다 크면 경고한다. 증설을 받았으면 그 값으로 |
| `CLIENT_DAILY_UNITS` | `1500` | 클라이언트 하나가 하루에 쓰는 할당량 |
| `RATE_PER_MINUTE` | `60` | 클라이언트 하나의 분당 API 요청 수. 넘으면 429. 1 이상만 받고, `0`처럼 틀린 값은 경고하고 60을 쓴다 |
| `TRUST_PROXY` | `0` | 클라이언트 주소를 어디서 읽을지. `0`은 연결 주소, `1`은 `X-Forwarded-For`의 **마지막** 값(Fly.io에서는 `Fly-Client-IP`), `cloudflare`는 `CF-Connecting-IP`(Cloudflare Tunnel 뒤에서만, 아래 "Cloudflare Pages + 백엔드 VM") |
| `PUBLIC_ORIGIN` | 없음 | 브라우저가 **이 서버**를 부르는 주소(경로 없이). 로그인 리디렉션 URI, 쿠키의 `Secure`, `Origin` 검사에 쓴다. 앱과 API가 한 서버면 앱 주소와 같다 |
| `APP_ORIGIN` | 없음 | 앱을 이 서버가 아닌 곳(Cloudflare Pages)에서 내려줄 때 그 앱의 주소. 이 원본 하나에만 CORS 헤더(쿠키 포함)를 주고 POST를 받으며, 로그인 뒤 여기로 돌려보낸다. 광고 프레임을 품는 쪽도 이것이다. 있으면 이 서버는 API만 내려준다. 없으면 CORS 헤더를 보내지 않는다 |
| `HSTS` | `0` | `1`이면 `Strict-Transport-Security`를 보낸다 |
| `YT_FAKE` | `0` | `1`이면 가짜 데이터로 답한다. 캐시는 메모리에만 둔다. **운영에 쓰지 않는다**: `NODE_ENV=production`이면 서버가 시작하지 않는다 |
| `NODE_ENV` | 없음 | `production`이면 운영 설정 검사를 한다(아래 "VM + 리버스 프록시"의 운영 필수 값). Docker 이미지가 설정한다 |
| `ADS_PROVIDER` | 없음 | `adsense`, `adfit`, `none` |
| `ADS_CLIENT` | 없음 | AdSense 게시자 ID(`ca-pub-…`) |
| `ADS_FRAME_ORIGIN` | 없음 | 광고 프레임의 원본. `https`이고 앱과 다른 호스트여야 한다 |
| `ADS_SLOTS` | 없음 | 위치별 광고 단위 JSON. 위치는 `summary`, `result`, `insights` |

광고 설정이 하나라도 잘못되면 광고만 끄고 시작하면서 이유를 로그에 남긴다.

### 빌드할 때 넣는 값

| 변수 | 예 | 설명 |
| --- | --- | --- |
| `SUBSIFT_PUBLIC_ORIGIN` | `https://subsift.example.com` | 링크 미리보기(`og:image`, `og:url`, canonical)를 절대 주소로 넣는다. 없으면 미리보기 이미지가 빠진다 |
| `SUBSIFT_API_ORIGIN` | `https://api.app.example.com` | API가 앱과 다른 호스트일 때 그 원본. 앱이 `api/v1/*`를 그 원본으로 CORS(쿠키 포함) 요청하고, CSP `connect-src`에 그 원본이 더해진다. `https://` 원본이 아니면 빌드가 실패한다. 없으면 같은 출처 |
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

- 구독 300개, 시청한 영상 1만 개인 사용자가 처음 오면 약 `6 + 300 + 36 + 200 = 540` units이다. 캐시에 없는 사용자는 **하루 13명 정도**면 기본 `DAILY_QUOTA` 7,000을 다 쓴다. 인기 채널과 영상은 캐시가 겹쳐 점점 늘어난다.
- 다 쓰면 캐시에 있는 것만 답하고 `error: "quota"`를 돌려준다. 앱은 길이·활동 정보 없이 계속 동작한다.
- **구독 취소도 같은 프로젝트의 할당량을 쓴다.** 채널 하나 취소가 50 units이다. 그래서 서버는 프로젝트 할당량을 두 몫으로 나눈다: 조회는 `DAILY_QUOTA`까지, 일괄 구독 취소는 모든 계정을 합쳐 `UNSUB_DAILY_UNITS`(기본 `PROJECT_QUOTA − DAILY_QUOTA`)까지 쓴다. 어느 쪽이든 두 쪽을 합친 양이 `PROJECT_QUOTA`에 닿으면 멈춘다. 더 필요하면 공개하기 전에 [할당량 증설](https://support.google.com/youtube/contact/yt_api_form)을 신청한다. 할당량을 늘리려고 프로젝트를 나누는 것은 YouTube API 정책 위반이다.
- 값을 정할 때 지킬 것: `DAILY_QUOTA + UNSUB_DAILY_UNITS ≤ PROJECT_QUOTA`, `UNSUB_PER_DAY × 50 ≤ UNSUB_DAILY_UNITS`. 어긋나면 서버가 시작할 때 경고한다.
- `CLIENT_DAILY_UNITS`와 분당 제한은 IP 단위다. 통신사 NAT처럼 여러 사람이 한 IP를 쓰면 몫을 함께 쓰므로, 휴대폰 사용자가 많으면 값을 올린다.
- 구독 취소도 서버가 부르므로 서버가 쓴 양을 직접 센다. `GET api/v1/quota`의 `unitsLeft`는 `UNSUB_DAILY_UNITS − 구독 취소에 쓴 양`과 `PROJECT_QUOTA − 조회에 쓴 양 − 구독 취소에 쓴 양` 중 작은 값이다. Google이 `quotaExceeded`를 돌려주면(조회든 구독 취소든) 그날은 0으로 보고 조회도 멈춘다. 서버는 남은 양이 50 units보다 적으면 구독 취소를 더 보내지 않고, 계정마다 `UNSUB_PER_DAY`개에서 멈춘다. 앱은 이 값으로 구독 취소 전에 오늘 처리할 수 있는 채널 수를 보여 준다.
- 클라이언트 ID는 공개된 값이라 누군가 OAuth 주소를 직접 만들어 받은 토큰으로 서버를 거치지 않고 할당량을 쓸 수는 있다. Cloud Console의 `subscriptions.delete` 호출 수가 서버의 `unsub_quota`보다 많으면 그런 사용이 있다는 뜻이다([OAUTH.md](OAUTH.md) "남는 위험").
- 서버는 **한 대만** 띄운다. 할당량 장부와 캐시가 로컬 SQLite에 있어서 여러 대면 각자 자기 몫을 다 쓰려고 한다.
- **같은 API 프로젝트를 쓰는 서버는 하루 10,000 units 하나를 나눠 쓴다.** 개인용 Mac의 `cloud/`([DEPLOY.md](DEPLOY.md))가 운영 VM과 같은 키·OAuth 클라이언트를 쓰면 두 서버의 사용량이 한 프로젝트에 쌓이지만, 장부는 서버마다 따로라서 서로의 사용량을 모른다. 그래서 서버마다 `DAILY_QUOTA + UNSUB_DAILY_UNITS`를 자기 몫으로 정하고, 모든 서버의 몫을 더해 10,000 이하로 둔다. 예: 운영 VM `DAILY_QUOTA=6000`·`UNSUB_DAILY_UNITS=2000`(8,000), 개인용 `DAILY_QUOTA=1500`·`UNSUB_DAILY_UNITS=500`·`UNSUB_PER_DAY=10`(2,000). 다른 서버가 쓴 양은 `PROJECT_QUOTA` 검사에 잡히지 않으므로 이 나눔이 유일한 안전장치다.

계정 n명이 하루에 구독 취소할 수 있는 양(로그인·목록 조회 몇 units는 뺀 대략값):

| 설정 | 구독 취소 몫 | 계정 하나 | 몫을 다 쓰는 계정 수 |
| --- | --- | --- | --- |
| 기본값(`PROJECT_QUOTA=10000`, `DAILY_QUOTA=7000`, `UNSUB_PER_DAY=30`) | 3,000 units(약 60개) | 30개(1,500 units) | 2명 |
| 운영 VM(`deploy/env.example`: `DAILY_QUOTA=6000`, `UNSUB_DAILY_UNITS=2000`, `UNSUB_PER_DAY=30`) | 2,000 units(약 40개) | 30개(1,500 units) | 2명(둘째 계정은 약 10개) |

몫을 다 쓴 뒤 온 계정은 남은 채널이 "대기"로 남고, 다음 날(태평양 시간) 이어서 한다.

## 배포

HTTPS가 꼭 필요하다(PWA, Google 로그인). 운영에서는 `PUBLIC_ORIGIN`, `HSTS=1`, `TRUST_PROXY`(리버스 프록시 한 겹이면 `1`, Cloudflare Tunnel이면 `cloudflare`)를 설정한다.

`TRUST_PROXY=1`은 **프록시가 정확히 한 겹**이고 서버에 직접 접속할 길이 없을 때만 쓴다. CDN을 프록시 앞에 하나 더 두면 모든 사용자가 CDN 주소 하나로 묶인다. 프록시는 `Host` 헤더를 그대로 넘겨야 한다(출처 검사와 광고 호스트 구분에 쓴다).

### VM + 리버스 프록시 (지금 운영)

지인 테스트는 이 구성으로 연다. 앱과 API를 VM 한 대의 `cloud/`가 같은 출처로 내려주고, 그 VM에 이미 있는 Caddy가 HTTPS를 맡는다. DNS 레코드는 Cloudflare에 두되 프록시를 끈다(DNS only, 회색 구름).

```
브라우저 ── https://subsift.example.com (DNS only) ── VM의 Caddy :443 ── subsift 컨테이너 :8787 (cloud/ + dist/)
```

**Cloudflare를 앞에 두지 않는 이유.** 무료 요금제 zone은 KT(AS4766)에서 서울(ICN)이 아니라 미국(LAX·SEA) 에지로 가는 일이 잦다([커뮤니티 보고 1](https://community.cloudflare.com/t/routing-kr-kt-as4766-traffic-routed-to-lax-instead-of-icn-cache-hit-ttfb-1s/948054), [2](https://community.cloudflare.com/t/kt-korea-direct-https-is-fast-cloudflare-tunnel-remains-slow-follow-up/980188), [3](https://community.cloudflare.com/t/kt-as4766-reaches-my-pages-custom-domain-via-lax-but-the-same-site-via-pages-d/977635)). 2026-12-20에 KT 회선에서 새 연결 20번씩 잰 값(춘천 리전 VM):

| 경로 | 에지 | TCP | TTFB p50 | TTFB p90 |
| --- | --- | --- | --- | --- |
| VM의 Caddy로 바로 | 없음 | 10 ms | 33 ms | 37 ms |
| 사용자 도메인 zone의 에지만(`/cdn-cgi/trace`) | LAX | 120 ms | 378 ms | 386 ms |
| Pages + 사용자 도메인 | LAX | 120 ms | 443 ms | 489 ms |
| 같은 Pages의 `*.pages.dev` | ICN | 10 ms | 72 ms | 140 ms |

Tunnel 호스트도 같은 zone의 에지로 들어오므로 둘째 줄보다 빠를 수 없다. 측정은 `curl -w '%{time_connect} %{time_starttransfer}'`를 새 연결로 반복한 것이다. 다시 잴 때는 `curl -s https://<도메인>/cdn-cgi/trace | grep colo`로 에지부터 본다.

**저장소에 있는 것** (`deploy/`)

| 파일 | 역할 |
| --- | --- |
| `.github/workflows/deploy.yml` | main에서 CI가 통과하면 arm64 이미지를 만들어 `ghcr.io/enc2586/subsift:main`(과 커밋 SHA 태그)으로 올린다. 빌드 값은 저장소 변수 `SUBSIFT_PUBLIC_ORIGIN`·`VITE_CONTACT_URL`에서 온다. VM에 접속하는 비밀은 GitHub에 없다 |
| `deploy/compose.yml` | 컨테이너 하나. 읽기 전용 루트, 권한 없음, 데이터는 볼륨 `/data`, 리버스 프록시의 Docker 네트워크(`PROXY_NETWORK`)에만 붙고 포트를 열지 않는다. 로그는 10MB × 3 |
| `deploy/deploy.sh` | 이미지를 받아 바뀌었으면 컨테이너를 새로 띄우고 health check를 기다린다. 90초 안에 healthy가 아니면 돌던 이미지로 돌아가고 그 이미지를 `.failed-image`에 적어 다시 시도하지 않는다 |
| `deploy/subsift-deploy.{service,timer}` | 사용자 systemd 단위. 2분마다 `deploy.sh`를 돈다(바뀐 게 없으면 매니페스트 요청 하나) |
| `deploy/env.example` | VM의 `.env`에 넣는 값. 나머지 설정은 `cloud/env.example` |

**처음 한 번** (VM에서, 사용자는 `docker` 그룹)

```bash
mkdir -p ~/subsift && cd ~/subsift
# 저장소의 deploy/ 파일을 여기로 복사: compose.yml deploy.sh subsift-deploy.service subsift-deploy.timer
cp env.example .env && chmod 600 .env       # 값 채우기 (PROXY_NETWORK, PUBLIC_ORIGIN, 키, 참여 코드…)
chmod +x deploy.sh && ./deploy.sh           # 첫 실행이 이미지를 받아 띄운다
mkdir -p ~/.config/systemd/user && cp subsift-deploy.* ~/.config/systemd/user/
sudo loginctl enable-linger "$USER"         # 로그인하지 않아도 타이머가 돈다
systemctl --user daemon-reload && systemctl --user enable --now subsift-deploy.timer
```

GHCR 패키지는 공개로 둔다(GitHub → Packages → subsift → Package settings → Change visibility). 이미지에는 비밀이 없고, 공개면 VM이 로그인 없이 받는다.

Caddy 사이트 블록(`log`를 넣지 않아 접근 로그가 남지 않는다. 압축과 보안 헤더는 서버가 붙인다):

```caddy
subsift.example.com {
	reverse_proxy subsift:8787
}
```

환경 변수는 `PUBLIC_ORIGIN=https://subsift.example.com`, `TRUST_PROXY=1`(Caddy가 `X-Forwarded-For`를 새로 쓴다), `HSTS=1`. `APP_ORIGIN`은 비운다. OAuth 리디렉션 URI는 `https://subsift.example.com/api/v1/auth/callback`이다.

**운영 필수 값.** 이미지가 `NODE_ENV=production`을 설정하므로 서버가 시작할 때 아래를 검사한다. 문제는 `docker logs subsift`의 `warning:`·`error:` 줄로 보인다. `deploy/env.example`의 값은 경고 없이 통과한다(`tests/cloud/config.test.ts`).

| 값 | 운영에서 | 틀리면 |
| --- | --- | --- |
| `YT_FAKE` | 설정하지 않는다 | 시작하지 않고 종료한다(코드 1). 컨테이너가 재시작을 되풀이하므로 health check가 실패하고 `deploy.sh`가 이전 이미지로 돌아간다 |
| `PUBLIC_ORIGIN` | `https://` 원본 | 없거나 `http://`(이 기기의 `localhost`·`127.0.0.1` 말고)이면 경고하고 일괄 구독 취소를 끈다. 로그인 리디렉션 URI와 쿠키의 `Secure`가 이 값에서 나오고, 없으면 요청의 `Host`로 만들어져 설정 실수가 드러나지 않기 때문이다 |
| `HSTS` | `1` | `PUBLIC_ORIGIN`이 `https://`인데 `0`이면 경고한다 |
| `TRUST_PROXY` | `1`(Caddy 한 겹) | 검사하지 않는다. `0`이면 모든 요청이 Caddy 주소 하나로 보여 요청 제한이 서비스 전체에 걸린다 |
| `RATE_PER_MINUTE` | 1 이상(기본 60) | `0`이나 숫자가 아니면 경고하고 60을 쓴다 |
| `DAILY_QUOTA`·`UNSUB_DAILY_UNITS`·`UNSUB_PER_DAY` | 위 "할당량 계산"의 두 조건 | 경고한다 |

**평소**

- main에 합치고 push하면 끝이다. CI → Deploy 워크플로(약 3분) → VM 타이머(최대 2분) 순서로 바뀐다.
- 상태: `systemctl --user list-timers subsift-deploy.timer`, `journalctl --user -u subsift-deploy -n 50`, `docker ps --filter name=subsift`
- 되돌리기: `.env`에 `SUBSIFT_IMAGE=ghcr.io/enc2586/subsift:<이전 커밋 SHA>`를 넣고 `./deploy.sh`. 다시 따라가려면 그 줄을 지운다.
- 실패한 이미지를 다시 시도하려면 `rm .failed-image && ./deploy.sh`.
- `.env`만 바꿨으면 `docker compose up -d`로 다시 띄운다(이미지가 같으면 `deploy.sh`는 아무것도 하지 않는다).

**지인 테스트 운영**

- **등록 요청**(Discord): 둘째 메시지(프롬프트)를 Mac의 T3 Code에 붙여 넣어 테스트 사용자로 추가하고, 끝나면 지인에게 직접 알린다([OAUTH.md](OAUTH.md) "지인 테스트용" 4항). 처리한 메시지는 지운다.
- **배포 확인**: `curl https://subsift.example.com/version.json`의 `commit`이 main의 짧은 SHA인지 본다. 안 바뀌었으면 VM에서 `journalctl --user -u subsift-deploy -n 50`과 `cat ~/subsift/.failed-image`.
- **할당량**: `curl https://subsift.example.com/api/v1/quota`의 `unitsLeft`는 이 서버의 구독 취소 몫(`UNSUB_DAILY_UNITS`)에서 오늘(태평양 시간) 남은 양이다. 이 서버가 쓴 양만 센다. 같은 프로젝트를 쓰는 다른 서버(개인용 `cloud/`)의 사용량은 Google Cloud 콘솔 → API 및 서비스 → YouTube Data API v3 → 할당량에서 본다. 자주 모자라면 위 "할당량 계산"의 조건 안에서 `DAILY_QUOTA`·`UNSUB_DAILY_UNITS`·`UNSUB_PER_DAY`를 조정하고 `docker compose up -d`.
- **서버 로그**: `docker logs --tail 100 subsift`. 이메일·ID·제목은 남지 않는다.
- **끝낼 때**: 콘솔의 테스트 사용자와 Discord 메시지를 지운다([OAUTH.md](OAUTH.md) "지인 테스트용" 8항).

### Cloudflare Pages + 백엔드 VM

방문자가 KT 회선에서 미국 에지로 가는 문제가 풀리면 쓸 수 있는 구성이다(위 표). 사용자 도메인(아래 예에서 `app.example.com`)의 Cloudflare Pages가 정적 앱을 내려주고, API는 하위 도메인 `api.app.example.com`이 Cloudflare Tunnel을 거쳐 백엔드 VM의 `cloud/`로 받는다. 앱은 그 원본을 CORS로 부른다.

```
브라우저 ── https://app.example.com ── Cloudflare Pages (dist/, 보안 헤더는 dist/_headers)
   │
   └─ fetch(credentials: 'include') ── https://api.app.example.com (Tunnel 공개 호스트)
                                          └─ 백엔드 VM의 cloudflared ── 127.0.0.1:8787 (cloud/)
```

빌드 값 `SUBSIFT_API_ORIGIN=https://api.app.example.com`이 있으면 앱이 `api/v1/*`를 그 원본의 절대 주소로 부르고(`src/lib/cloud-url.ts`, `mode: 'cors'`, `credentials: 'include'`), CSP의 `connect-src`에 그 원본 하나가 더해진다(meta와 `dist/_headers` 모두). 값이 없으면 지금처럼 같은 출처의 상대 경로다. 개인용 서버, `npm run cloud`, 검토용 서버는 그대로 같은 출처로 돈다. `https://` 원본이 아닌 값이면 빌드가 실패한다.

**고른 구성과 대안**

| 안 | 구조 | 장점 | 단점 |
| --- | --- | --- | --- |
| (a) 같은 출처 프록시 | 정적은 Pages, `/api/*`는 Pages Function → Tunnel → VM | CORS가 없고 CSP가 `'self'`만이다 | 모든 API 요청이 Function 호출 한도(무료 요금제 하루 10만 건)를 쓰고 홉이 하나 늘어난다. 방문자 주소가 Function에서 한 번 바뀌어서, 서버가 믿으려면 비밀 헤더와 Access 서비스 토큰이 더 필요하다 |
| (b) Tunnel만 | Cloudflare → Tunnel → VM의 `cloud/`가 앱과 API를 함께 | 코드 변경이 가장 적다. 보안 헤더를 서버가 붙인다 | VM이 멈추면 처음 오는 사람은 앱을 못 연다. 미리보기·즉시 되돌리기가 없다 |
| **(c) 이 구성** | 앱은 Pages, API는 `api.app.example.com` → Tunnel → VM | Function 호출 한도와 홉이 없다. Cloudflare가 방문자 주소를 `CF-Connecting-IP`로 바로 넘긴다. VM이 멈춰도 앱이 열리고 기기 안 분석·덱·결과는 돈다. Pages의 미리보기와 되돌리기를 쓴다. VM에 들어오는 포트가 없다 | CORS와 프리플라이트(POST마다 한 번, 2시간 캐시)가 생긴다. CSP `connect-src`에 원본 하나가 더해진다. 로그인 뒤 돌아갈 주소와 쿠키를 API 호스트 기준으로 맞춰야 한다 |

(c)를 고른 이유는 API 요청이 Pages Function 한도를 쓰지 않고, 서버가 방문자 주소를 따로 꾸민 헤더 없이 받으며, 서버가 멈춰도 앱의 핵심(기기 안 처리)이 살아 있어서다. 대가는 아래 CORS 설정과 CSP 원본 하나다. 급하면 (b)로 먼저 열 수 있고, 그때의 VM 설정은 여기서도 거의 그대로 쓴다.

**저장소에 있는 것**

- `dist/_headers`: 빌드가 `build/security-headers.ts`로 만든다. `cloud/`가 붙이는 것과 같은 CSP(`frame-ancestors` 포함, `SUBSIFT_API_ORIGIN`을 넣은 `connect-src`), HSTS, `Referrer-Policy`, `Permissions-Policy`, COOP, `nosniff`를 모든 경로에 붙이고, Pages 기본값 `Access-Control-Allow-Origin: *`를 뗀다. `assets/*`는 1년 캐시, `*.pages.dev` 주소는 `noindex`다.
- `cloud/`의 CORS(`APP_ORIGIN`이 있을 때만, `cloud/app.ts`): `Origin`이 `APP_ORIGIN`과 정확히 같을 때만 `Access-Control-Allow-Origin: <그 원본>`, `Access-Control-Allow-Credentials: true`, `Access-Control-Expose-Headers: Retry-After`를 붙인다. 프리플라이트(`OPTIONS`)에는 `GET, POST`, `Content-Type`, `Access-Control-Max-Age: 7200`으로 답한다. `/api/*`의 모든 응답에 `Vary: Origin`이 붙고, 오류·429·500 응답에도 CORS 헤더가 붙어 앱이 이유를 읽는다. 다른 `Origin`에는 CORS 헤더를 보내지 않고, POST는 403(`forbidden_origin`)이다. `APP_ORIGIN`이 없으면 CORS 헤더는 전혀 없다(SPEC 개인정보 제약 9).
- API 호스트는 API만 내려준다. `APP_ORIGIN`이 있으면 `/`는 `APP_ORIGIN/`로 보내고, 그 밖의 `/api/*` 아닌 경로는 404다. 다른 원본에 앱이 하나 더 생기면 IndexedDB가 따로 생기기 때문이다.
- 운영 빌드(`SUBSIFT_PUBLIC_ORIGIN`이나 `SUBSIFT_API_ORIGIN`이 있는 빌드)가 `api/v1/config`를 받지 못하면 "서버에 연결하지 못했어요"를 띄운다. API 호스트가 멈췄거나 CORS 설정이 틀렸을 때 바로 보인다.

**쿠키와 로그인**

- 로그인은 페이지 이동이다. 앱이 `https://api.app.example.com/api/v1/auth/start`로 이동하고, Google이 `https://api.app.example.com/api/v1/auth/callback`으로 돌려보내고, 서버가 `https://app.example.com/?signin=…#result`로 보낸다. 돌아갈 주소는 설정 `APP_ORIGIN`에서만 만들고 요청 값(쿼리, `Referer`, `Host`)은 쓰지 않으므로 오픈 리디렉트가 없다.
- 세션 쿠키 `subsift_session`과 로그인 중 `state` 쿠키 `subsift_signin`은 API 호스트 전용이다(`Domain` 속성 없음, `Path=/api/v1/`, `HttpOnly`, `Secure`, `SameSite=Lax`). 앱 호스트(`app.example.com`)의 페이지와 스크립트는 이 쿠키를 받지도 읽지도 못한다.
- 그래도 앱의 `fetch`에 쿠키가 실린다. 사이트(site)는 스킴과 등록 도메인(eTLD+1)으로 정하므로 `https://app.example.com`과 `https://api.app.example.com`은 다른 출처(origin)지만 같은 사이트(same-site)다([web.dev "same-site와 same-origin"](https://web.dev/articles/same-site-same-origin)). `SameSite=Lax` 쿠키는 같은 사이트의 요청에 실리고, 브라우저의 서드파티 쿠키 차단(Chrome, Safari ITP)과 Firefox의 사이트별 쿠키 분리은 다른 사이트(cross-site)의 요청에만 걸린다. 다른 출처라서 `credentials: 'include'`와 서버의 `Access-Control-Allow-Credentials: true`·정확한 `Access-Control-Allow-Origin`은 필요하다. 테스트는 `tests/cloud/cors.test.ts`와 `tests/cloud/unsub.test.ts`("the app on another origin")에 있다.
- **두 호스트는 같은 등록 도메인이어야 한다.** 등록 도메인이 공개 접미사 목록(Public Suffix List)에 있는 곳(`*.pages.dev`, `*.workers.dev` 등)이면 두 호스트가 다른 사이트가 되어 쿠키가 서드파티로 막힌다. 그래서 앱은 `*.pages.dev`가 아니라 사용자 도메인으로 연다.
- Google 동의 화면에서 돌아오는 콜백은 다른 사이트(`accounts.google.com`)에서 온 최상위 GET 이동이라 `SameSite=Lax`인 `state` 쿠키가 실린다.

**Pages 프로젝트**

| 항목 | 값 |
| --- | --- |
| 빌드 명령 / 출력 폴더 | `npm run build` / `dist` |
| 빌드 환경 변수 | `NODE_VERSION=24`, `SUBSIFT_PUBLIC_ORIGIN=https://app.example.com`, `SUBSIFT_API_ORIGIN=https://api.app.example.com`, `VITE_CONTACT_URL=…` |
| Preview 빌드 | `SUBSIFT_API_ORIGIN`을 넣지 않는다. 미리보기는 `*.pages.dev`의 다른 원본이라 서버의 `APP_ORIGIN`과 달라 CORS에서 막히고, 운영 할당량을 쓰지 않는다. 넣지 않으면 같은 출처의 `api/v1/config`가 HTML이라 "서버에 연결하지 못했어요"가 뜬다 |
| 사용자 도메인 | `app.example.com`. 운영 `*.pages.dev` 주소는 사용자 도메인으로 보낸다(Bulk Redirect) |

Pages Function은 쓰지 않는다(저장소에 `functions/`가 없다).

**Tunnel**

```yaml
# 백엔드 VM의 cloudflared 설정(터널 토큰으로 설치한 경우 대시보드의 Public Hostname에 같은 값)
ingress:
  - hostname: api.app.example.com
    service: http://127.0.0.1:8787
  - service: http_status:404
```

- API 호스트는 공개 호스트다. Cloudflare Access는 걸지 않는다(브라우저가 바로 부르므로 서비스 토큰을 넣을 곳이 없다). 남용은 서버의 클라이언트별 제한과 할당량이 막는다.
- 백엔드 VM은 들어오는 포트를 열지 않는다. `cloud/`는 `127.0.0.1`에만 묶고, 관리 접속은 tailnet으로만 한다. 이것이 `TRUST_PROXY=cloudflare`의 전제다(아래).
- `cloudflared`는 `Host: api.app.example.com`을 그대로 넘긴다. 서버의 출처 검사는 `PUBLIC_ORIGIN`·`APP_ORIGIN`으로 하므로 `httpHostHeader`는 필요 없다.

**백엔드 VM의 `cloud/` 환경 변수**

```bash
HOST=127.0.0.1
PORT=8787
PUBLIC_ORIGIN=https://api.app.example.com   # 이 서버의 주소: 로그인 리디렉션 URI, 쿠키, 출처 검사
APP_ORIGIN=https://app.example.com          # 앱의 주소: CORS, POST 허용, 로그인 뒤 돌아갈 곳
TRUST_PROXY=cloudflare                      # 클라이언트 주소를 CF-Connecting-IP에서
HSTS=1
DATA_DIR=/data
```

`PUBLIC_ORIGIN`은 **이 서버**를 브라우저가 부르는 주소다. 앱과 API가 한 서버에 있을 때(개인용, Docker, Fly.io)는 앱 주소와 같고 `APP_ORIGIN`은 비워 둔다. 앱을 다른 곳(Pages)에서 내려줄 때만 `APP_ORIGIN`에 앱 주소를 넣는다. 광고를 켜면 광고 프레임을 품는 쪽도 `APP_ORIGIN`(없으면 `PUBLIC_ORIGIN`)이다.

**클라이언트 주소 (`TRUST_PROXY=cloudflare`)**

Cloudflare는 방문자 주소를 `CF-Connecting-IP`에 넣고 클라이언트가 보낸 같은 이름의 헤더를 덮어쓴다([Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)). `TRUST_PROXY=cloudflare`이면 서버가 그 값을 클라이언트 주소로 쓰고(없으면 연결 주소), `X-Forwarded-For`와 `Fly-Client-IP`는 보지 않는다. 기본값 `0`은 연결 주소, `1`은 지금처럼 `X-Forwarded-For`의 마지막 값이다. IPv6는 이전처럼 /64로 묶는다.

`TRUST_PROXY=0`으로 두면 모든 요청이 `cloudflared`의 주소(`127.0.0.1`) 하나로 보여, `RATE_PER_MINUTE`와 `CLIENT_DAILY_UNITS`가 사용자마다가 아니라 서비스 전체의 상한이 된다.

**켜면 안 되는 경우:** 서버에 Tunnel 말고 닿는 길이 있으면(`HOST=0.0.0.0`, 열린 포트, 다른 리버스 프록시) 누구나 `CF-Connecting-IP`를 마음대로 넣어 요청마다 다른 클라이언트인 척하고 클라이언트별 상한을 피할 수 있다. Cloudflare도 이 헤더를 믿으려면 Tunnel을 쓰고 직접 접속을 막으라고 한다. zone의 Managed Transform "Remove visitor IP headers"를 켜면 이 헤더가 오지 않아 모두 한 클라이언트가 되니 끈 채로 둔다.

**Cloudflare zone 설정**

- `api.app.example.com`은 캐시하지 않는다(Cache Rule로 Bypass). 서버도 `/api/*`에 `Cache-Control: no-store`를 붙인다.
- `api.app.example.com`은 봇 챌린지(Bot Fight Mode, Browser Integrity Check, Under Attack, 관리형 챌린지)에서 뺀다. 앱의 `fetch`와 프리플라이트(`OPTIONS`)가 HTML 챌린지를 받으면 연결 실패로 보인다. 대신 그 호스트에 Cloudflare Rate Limiting Rule을 하나 두면 서버 앞에서 한 번 더 거른다(선택).
- 스크립트를 넣거나 응답을 바꾸는 기능(Rocket Loader, Email Address Obfuscation, Zaraz, Web Analytics)은 끈다. CSP에 막히거나 외부 요청 허용 목록을 벗어난다.
- SSL/TLS는 Full(strict)이나 Tunnel 기본값 그대로, "Always Use HTTPS"를 켠다.

**Google OAuth**

승인된 리디렉션 URI는 `https://api.app.example.com/api/v1/auth/callback` 하나다(`PUBLIC_ORIGIN` 뒤에 붙인 값). JavaScript 원본은 비워 둔다. 동의 화면의 승인된 도메인에는 등록 도메인(`example.com`) 하나면 두 호스트가 다 들어간다.

**배포 뒤 확인**

```bash
curl -sI https://app.example.com/
# CSP에 connect-src 'self' https://api.app.example.com, frame-ancestors 'none'. HSTS, COOP 있음. Access-Control-Allow-Origin 없음

curl -s -H 'Origin: https://app.example.com' -D - https://api.app.example.com/api/v1/config
# 200 JSON, access-control-allow-origin: https://app.example.com, access-control-allow-credentials: true, vary에 Origin

curl -s -X OPTIONS -D - -o /dev/null https://api.app.example.com/api/v1/channels \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type'
# 204, access-control-allow-methods: GET, POST, access-control-allow-headers: Content-Type, access-control-max-age: 7200

curl -s -X OPTIONS -D - -o /dev/null https://api.app.example.com/api/v1/channels \
  -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: POST'
# access-control-allow-origin 없음

curl -s -X POST -H 'Origin: https://evil.example' -H 'Content-Type: application/json' \
  -d '{"ids":[]}' https://api.app.example.com/api/v1/channels
# 403 {"error":"forbidden_origin"}

curl -sI https://api.app.example.com/            # 302 → https://app.example.com/
curl -sI https://<프로젝트>.pages.dev/           # 사용자 도메인으로 리디렉션
```

브라우저에서는 앱을 열고 개발자 도구 **Network**에서 `api.app.example.com`으로 가는 요청이 200이고 Console에 CORS·CSP 오류가 없는지 본다. 일괄 구독 취소를 켰으면 로그인 뒤 결과 화면으로 돌아와 계정 이름이 보이는지 본다(세션 쿠키가 실린다는 뜻).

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
3. 앱이 요청하는 `https://www.googleapis.com/auth/youtube`는 **민감한 범위**다. 확인(verification)을 받기 전에는 "확인하지 않은 앱" 경고가 나오고 **사용자 100명**까지만 쓸 수 있다. 동의 화면 설정(범위 등록 포함), 확인 신청 체크리스트, 범위 근거와 시연 영상 대본은 [OAUTH.md "공개용"](OAUTH.md#공개용-프로덕션-oauth-확인)에 있다. 확인을 받기 전에는 `OAUTH_CLIENT_ID`를 비워 둔다. 지인에게만 열 때는 확인 없이 테스트 모드로 두고 `OAUTH_TESTING=1`을 넣는다([OAUTH.md "지인 테스트용"](OAUTH.md#지인-테스트용-테스트-모드로-공개-주소에-올리기)).

### 공개하기 전에

- 개인정보 처리방침은 `privacy.html`(`/privacy`), 이용약관은 `terms.html`(`/terms`)이다. JavaScript 없이 열리는 정적 문서이고 한국어 뒤에 영어판이 있다. `class="todo"`인 자리표시자(운영자 이름, 보호책임자, 시행일, 호스팅 업체, 서버 소재 국가, 관할 법원)를 채우고 `VITE_CONTACT_URL`을 넣어 빌드한다. 앱의 `#privacy`는 그 요약이다.
- 처리방침은 배포 구성에 맞춰 위탁·국외 이전·중간 전달을 적었다. **배포 구성(무엇을 누가 전달하고 호스팅하는지)을 바꾸면 `privacy.html`과 `src/lib/i18n`의 `privacy.*` 문구를 같이 고친다.**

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

- 프레임은 `{type: 'subsift-ad', slot, filled}`를 앱 원본(`APP_ORIGIN`, 없으면 `PUBLIC_ORIGIN`)에만 `postMessage`한다. 앱은 `filled: false`면 자리를 접는다.
- 프레임의 CSP는 광고사의 도메인만 허용한다([cloud/ads.ts](../cloud/ads.ts)). 광고사가 도메인을 바꾸면 광고가 비어 보일 수 있으니 콘솔의 CSP 오류를 보고 고친다. 실제 광고 계정으로는 아직 확인하지 않았다.
- **신청 전에 광고사 정책을 확인한다.** AdSense는 광고 코드를 iframe에 넣는 것과 콘텐츠 없는 화면의 광고를 제한하므로, 이 격리 구조가 승인되지 않을 수 있다. 승인 때문에 광고를 앱 원본에 직접 넣으면 광고 스크립트가 시청 기록을 읽을 수 있게 되므로 그렇게 하지 않는다.
- AdSense가 요구하는 `ads.txt`는 최상위 도메인에 둔다. 앱이 최상위 도메인이면 `public/ads.txt`를 만들어 빌드한다.
- 더 강하게 나누려면 광고용으로 아예 다른 도메인을 쓴다.
