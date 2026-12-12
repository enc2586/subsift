# Subsift

내 유튜브 **시청 기록**으로 구독 채널마다 통계를 내고, 카드를 한 장씩 스와이프해서
keep / unsubscribe를 고르는 개인용 웹앱입니다.

- 모든 처리는 **브라우저 안에서만** 합니다. 서버도, 분석 도구도 없습니다.
- 실제 구독 취소는 맨 마지막에 본인이 직접 승인할 때만 합니다.
- 상세 기획: [docs/SPEC.md](docs/SPEC.md)

기능: 카드 덱, 정리 결과, 링크·CSV 내보내기, 결정 백업, 설정, 썸네일·구독자 수(API 키 선택), YouTube 일괄 취소(OAuth 선택, [설정 방법](docs/OAUTH.md)), 홈 화면 추가·오프라인(PWA), CSP.

## 1. Takeout 받기

1. <https://takeout.google.com> → **모두 선택 해제** → **YouTube 및 YouTube Music**만 체크
2. (선택) **여러 형식** → 기록(history) 형식을 JSON으로 변경 — 기본값 HTML도 됩니다
3. **모든 YouTube 데이터 포함됨** → `기록`과 `구독정보`만 남기고 해제 (특히 `동영상`은 빼세요 — 용량이 커집니다)
4. 내보내기 → 메일로 온 파일(.zip 또는 .tgz)을 받아 **압축을 풀지 말고** 그대로 앱에 넣습니다

## 2. 실행

```bash
git clone <this repo> && cd subsift
npm install          # git pre-commit 안전장치도 같이 설치됩니다
npm run dev
```

- <http://localhost:5173> 에서 Takeout 파일을 넣으면 됩니다.
- 태블릿에서 쓰려면 `npm run dev -- --host` 후 같은 네트워크(또는 Tailscale)에서 PC 주소로 접속합니다.
- 개발용 통계 표 페이지: <http://localhost:5173/dev.html>

### 배포 (홈서버·태블릿)

`npm run build`로 만든 `dist/`를 정적 파일 서버에 올립니다. 태블릿에서 홈 화면 추가·오프라인·OAuth를 쓰려면
HTTPS나 `localhost`가 필요합니다. nginx·`tailscale serve`·`tailscale cert`·Termux 방법은
[docs/DEPLOY.md](docs/DEPLOY.md)에 있습니다.

## 3. 내 데이터는 어디에 두나요?

**저장소 안에 두려면 `private/` 폴더**에 넣으세요. 폴더 전체가 git에서 무시됩니다.

실수로 올리는 일을 막기 위해 세 겹의 안전장치가 있습니다.

| 장치                                                     | 막는 것                                                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `.gitignore`                                             | zip, `watch-history.json`, `subscriptions.csv`, `시청 기록*`, `private/`, `.env`, 앱 내보내기 파일 |
| pre-commit 훅 (`.githooks/`, `npm install` 시 자동 설정) | 위 파일 이름 + Google API 키 / OAuth 클라이언트 ID·시크릿 / 액세스 토큰처럼 보이는 문자열          |
| GitHub Actions CI                                        | 같은 검사를 저장소 전체에 대해 한 번 더                                                            |

`tests/fixtures/`에는 **스크립트로 만든 가짜 데이터만** 있습니다 (`npm run fixtures`로 재생성).
API 키와 OAuth 클라이언트 ID는 앱 설정 화면에 입력하며 브라우저(IndexedDB)에만 저장됩니다.

## 4. 개발

```bash
npm test              # Vitest (파서·통계·저장)
npm run e2e           # Playwright (불러오기→스와이프→결과 전체 흐름, 태블릿 가로·세로)
npm run check         # 타입 검사
npm run lint          # ESLint
npm run format        # Prettier
npm run fixtures      # 가짜 Takeout 샘플 재생성
npm run fixtures:big  # 10만 건 성능용 샘플 (tests/fixtures/big/, git 무시)
npm run guard -- --all  # 민감 파일 검사를 저장소 전체에 실행
```

## YouTube API 키 만들기 (선택)

키가 없어도 모든 화면이 동작합니다(글자 아바타). 키를 넣으면 채널 썸네일과 구독자 수가 보입니다.

1. [Google Cloud Console](https://console.cloud.google.com)에서 프로젝트를 만듭니다.
2. **API 및 서비스 → 라이브러리**에서 **YouTube Data API v3**를 사용 설정합니다.
3. **사용자 인증 정보 → 사용자 인증 정보 만들기 → API 키**를 만듭니다.
4. 키 **제한**: API 제한을 *YouTube Data API v3*로 하고, 원하면 *웹사이트 제한(HTTP 리퍼러)*에 앱 주소(예: `http://localhost:5173/*`)를 넣습니다.
5. 앱 **설정 → YouTube 연동**에 붙여 넣고 **키 확인** 후 저장합니다.

- 요청에는 채널 ID와 키만 담깁니다. 키는 이 브라우저(IndexedDB)에만 저장됩니다.
- 할당량: 채널 50개당 1 unit입니다(구독 300개면 6 unit). 결과는 30일간 캐시되어 다시 받지 않습니다. 설정에서 캐시를 지울 수 있습니다.
- 이미지는 `yt3.ggpht.com` 등 Google 서버에서 `no-referrer`로 불러옵니다.

## 라이선스

MIT
