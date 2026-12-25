# AGENTS.md

AI 코딩 에이전트가 이 저장소에서 작업할 때 지켜야 할 규칙과 맥락이다. 제품 명세는 [docs/SPEC.md](docs/SPEC.md)에 있다. 홈 배치와 앞으로 넣을 시청 패턴 분석·비교 계획은 [docs/PATTERNS.md](docs/PATTERNS.md)에 있다.

## 파일을 고치기 전에 (모든 에이전트, 매 작업)

여러 에이전트가 같은 Mac에서 동시에 돈다. 루트 체크아웃(`~/Developer/subsift`)에서 고치면 다른 스레드의 미커밋 변경과 섞여서 누구의 변경인지 가를 수 없게 된다. 그래서 첫 편집 전에 지금 위치를 확인한다.

```bash
git rev-parse --show-toplevel                                          # 지금 체크아웃
dirname "$(git rev-parse --path-format=absolute --git-common-dir)"      # 루트 체크아웃
```

- **두 값이 다르면** worktree다. 그대로 작업한다.
- **두 값이 같으면** 루트다. 읽기, 조사, 질문에 답하기만 하고 파일을 고치지 않는다. 고쳐야 하면 먼저 worktree를 만들고 그 안에서만 고친다.
  ```bash
  git fetch origin
  git worktree add ~/.t3/worktrees/subsift/<짧은-이름> -b t3/<짧은-이름> origin/main
  cd ~/.t3/worktrees/subsift/<짧은-이름> && npm run worktree:setup
  ```
  사용자에게 worktree 경로를 알리고, 이후의 편집, 빌드, 테스트는 모두 그 폴더에서 한다. 루트에 이미 미커밋 변경이 있어도 그것을 이어서 고치지 않는다.
- 예외는 사용자가 **그 스레드에서** 루트에서 고치라고 분명히 말한 경우뿐이다. 그때는 `.git/allow-agent-root-edits` 파일을 만들어야 편집 가드(아래)가 풀린다. 끝나면 지운다. 에이전트가 스스로 판단해 만들지 않는다.
- 루트에서 편집하면 Claude Code 훅(`.claude/settings.json` → `scripts/guard-root-edit.ts`)이 Edit/Write를 막는다. 셸(`sed -i`, `>`)로 우회하지 않는다. 다른 도구(Kiro 등)에는 이 훅이 없으니 위 확인을 직접 한다.
- 자기 worktree 브랜치 안의 커밋과 그 브랜치의 push는 언제든 해도 된다. 작업은 PR로 내고(아래 "작업을 마칠 때"), main에 합치기는 사용자가 요청할 때만 한다.
- **태블릿에서 보여 줄 때**: 루트 `dist/`는 태블릿용 4180 서버가 내려주는 것이다. worktree 작업을 보여 주려고 루트에서 빌드하지 않는다(루트의 남의 미커밋 변경까지 섞인다). 합치기 전에는 아래 "검토용 서버"를 쓴다. 합친 뒤 루트 갱신은 아래 "합치기"를 따른다.

## 작업을 마칠 때: PR로 내기

파일을 고친 작업은 크기와 상관없이(문서 한 줄도) 검사를 모두 통과시키고 worktree 브랜치에 커밋한 뒤 **PR을 만들어 링크를 준다**. 사용자는 PR을 보고 마음에 안 들면 고치라고 하거나 직접 고친다. 그래서 합칠지 미리 묻지 않는다. 서브에이전트는 PR을 만들지 않고 메인 세션이 한다.

### 보여 주기

- **화면에 보이는 변경**(배치, 문구, 색, 아이콘): 바뀐 화면의 스크린샷을 PR 본문에 넣고(아래 "PR의 스크린샷") 답변에도 붙인다(`![설명](/절대/경로.png)`). 영향을 받는 방향(태블릿 세로·가로, 폰)과 라이트·다크를 고르고, 고친 것이면 전후를 함께 보인다. 저장소 밖(scratch)의 Playwright 스크립트로 찍는다.
- **직접 만져 봐야 아는 변경**(제스처, 애니메이션, 화면 흐름, 입력, PWA): 검토용 서버를 띄우고 `tailscale serve` 링크를 대화에 준다(PR 본문에는 넣지 않는다). 링크에는 무엇을 눌러 보면 되는지 한두 줄을 붙인다. 움직이지 않는 부분은 스크린샷도 함께 준다.
- **화면에 변화가 없는 작업**(문서, 테스트, 리팩터링, 서버 로직): 스크린샷을 억지로 만들지 말고 PR 본문에 무엇을 어떻게 확인했는지 적는다.
- 스크린샷이 복잡하면(실제 데이터가 있어야 보이거나, 화면까지 가는 흐름이 길어 스크립트가 커지는 경우) 건너뛰고 PR 본문에 이유와 확인 방법을 적는다.
- 스크린샷과 검토용 서버에는 **가짜 데이터**(`tests/fixtures/`)만 쓴다. 실제 데이터로 봐야 하면 먼저 묻는다.

### 검토용 서버

4180과 tailnet의 443·8443은 이미 쓰고 있으니 건드리지 않는다. 포트는 체크아웃 경로에서 정한 번호(`scripts/review-port.ts`)로 하고, 로컬과 tailnet에 같은 번호를 쓴다. 원본이 달라 태블릿에 쌓인 실제 결정(IndexedDB)과 섞이지 않는다.

```bash
# worktree에서. SP는 이 세션의 scratch 폴더
npm run build
PORT=$(node scripts/review-port.ts)
mkdir -p "$SP/review"
YT_FAKE=1 PORT=$PORT nohup node cloud/main.ts > "$SP/review/server.log" 2>&1 &   # 가짜 데이터, 캐시는 메모리. DIST_DIR 기본값 dist/를 worktree에서 내려준다
echo $!   # 나중에 끌 PID
tailscale serve --bg --https=$PORT http://127.0.0.1:$PORT   # 링크: tailscale serve status
```

- Takeout은 서버 폴더에 넣지 않고 앱 화면에서 끌어 놓아 불러온다. 태블릿에서 보게 하려면 가짜 zip(`tests/fixtures/takeout-ko.zip`)을 태블릿으로 옮겨 달라고 안내한다(첫 실행 화면을 보일 때는 불러오지 않는다).

- macOS 앱 버전이면 `tailscale`은 `/Applications/Tailscale.app/Contents/MacOS/Tailscale`이다.
- 링크는 대화에만 쓰고 저장소(커밋 메시지 포함)에는 tailnet 이름을 넣지 않는다.
- PR이 합쳐지거나 닫힌 뒤(더 볼 것이 없으면) `tailscale serve --https=$PORT off`와 `kill <PID>`로 끈다. `tailscale serve reset`은 태블릿 서버까지 끊으니 쓰지 않는다. `tailscale funnel`도 쓰지 않는다.

### PR 만들기

```bash
# worktree에서, 검사를 모두 통과시키고 커밋한 뒤
git fetch origin && git rebase origin/main   # 뒤처졌으면. 다시 검사
git push -u origin t3/<짧은-이름>
gh pr create --base main --title "<커밋 제목처럼 영어 한 줄>" --body-file "$SP/pr-body.md"
```

- 기준은 `origin/main`이다. 로컬 main에 push하지 않은 커밋이 있어도 PR에 섞지 않는다.
- 본문은 한국어로 쓴다: 무엇을 왜 바꿨는지, 돌린 검사, 스크린샷(또는 건너뛴 이유), 직접 만져 볼 것. tailnet 이름, 실제 데이터, 개인 메일은 넣지 않는다(저장소가 public이다).
- 답변에는 PR 링크, 한두 줄 요약, 스크린샷, 검토용 서버 링크(띄웠으면)를 준다.
- 고칠 게 있다고 하면 같은 브랜치에 커밋을 더해 push한다. PR이 따라 바뀐다. 새 PR을 만들지 않는다. 스크린샷이 달라졌으면 다시 찍어 본문을 고친다(`gh pr edit --body-file`).

### PR의 스크린샷

GitHub CLI로는 PR에 이미지를 바로 올릴 수 없다. 그래서 PR마다 이미지 전용 고아 브랜치 `pr-assets-<짧은-이름>`에 올리고 본문에서 그 주소를 쓴다.

```bash
git worktree add --orphan -b pr-assets-<짧은-이름> "$SP/pr-assets"
cp "$SP"/shots/*.png "$SP/pr-assets/"
cd "$SP/pr-assets" && git add *.png && git commit -m "Screenshots for <짧은-이름>" && git push -u origin pr-assets-<짧은-이름>
# 본문: ![설명](https://raw.githubusercontent.com/<owner>/<repo>/pr-assets-<짧은-이름>/<파일>.png)
```

- 가짜 데이터로 찍은 것만 올린다. public 저장소라 누구나 볼 수 있다.
- CI는 PR과 main에서만 돌아서 `pr-assets-*` 브랜치에는 돌지 않는다(`.github/workflows/ci.yml`).
- PR이 합쳐지거나 닫히면 `git worktree remove "$SP/pr-assets"`, `git branch -d pr-assets-<짧은-이름>`(거부되면 사용자에게 알린다), `git push origin --delete pr-assets-<짧은-이름>`으로 지운다.

### 합치기

- PR은 사용자가 GitHub에서 합치거나, 합치라고 하면 에이전트가 합친다. 에이전트는 스스로 판단해 합치지 않는다.
- 에이전트가 합칠 때는 브랜치를 `origin/main` 위로 rebase하고 검사를 다시 돌린 뒤 `git push origin t3/<짧은-이름>:main`으로 fast-forward한다(PR은 merged로 닫힌다). 충돌을 풀어야 했으면 push하고 다시 보여 준다.
- 합친 뒤 루트 main이 `origin/main`의 조상이고 루트에 미커밋 변경이 없을 때만 루트에서 `git pull --ff-only`와 `npm run build`를 한다(태블릿 4180 서버). 아니면 건드리지 말고 알린다.

## 프로젝트

Subsift는 Google Takeout의 YouTube 시청 기록으로 구독 채널별 통계를 내고, 카드를 스와이프해서 keep / unsubscribe를 고르는 개인용 웹앱이다. 브라우저 앱과 `cloud/` 서버(Hono, SQLite)로 이루어진다. 앱은 Takeout을 브라우저 안에서만 파싱하고, `cloud/`는 채널·영상 ID를 받아 YouTube API로 썸네일·영상 길이·채널 활동을 조회해 `api/v1/*`로 내려준다(운영자 키, 공개 서비스와 개인용이 같은 서버). 개인용은 Mac에서 `cloud/`를 `127.0.0.1:4180`에 띄우고 `tailscale serve`로 태블릿에 연다([docs/DEPLOY.md](docs/DEPLOY.md)). 앱은 항상 `cloud/`를 거친다. 일괄 구독 취소도 `cloud/`를 거친다: Google 로그인은 서버 쪽 code flow(`cloud/.env`의 `OAUTH_CLIENT_ID`·`OAUTH_CLIENT_SECRET`)이고, 토큰은 서버 메모리에만 두며 계정별 하루 상한(`UNSUB_PER_DAY`)을 서버가 지킨다([docs/OAUTH.md](docs/OAUTH.md)). 주 사용 기기는 갤럭시탭 S10 Ultra의 Chrome(터치, 가로·세로)이고, 데스크톱 키보드도 지원한다. 저장소는 **public**이다.

- 스택: Vite 8, TypeScript (strict), Svelte 5 (runes), Tailwind CSS v4 + shadcn-svelte, LayerChart 2(차트), `fflate`, `idb`
- 테스트: Vitest (`tests/`, `design-tokens.test.ts`는 디자인 스케일 밖의 값을 막는다). 브라우저 e2e(Playwright 테스트)는 두지 않는다. 2026-12-14에 없앴다: 에이전트 작업 시간의 약 3분의 1을 쓰면서 실제 버그는 거의 잡지 못했고, 실패 대부분이 문구 변경·타이밍·세션 충돌이었다. 화면은 스크린샷과 검토용 서버로 사람이 확인한다. 사용자가 요청하지 않으면 다시 만들지 않는다.
- 진행 상황: M0~M8 완료. 마일스톤과 인수 조건은 SPEC에, 배포 방법은 [docs/DEPLOY.md](docs/DEPLOY.md)에 있다.

## 명령

```bash
npm run dev          # 개발 서버. 태블릿에서 접속하려면: npm run dev -- --host
npm test             # Vitest
npm run worktree:setup  # 새 worktree 준비(node_modules 복제 또는 npm ci)
npm run check        # svelte-check + tsc (tsconfig.node.json: vite.config.ts, build, scripts, cloud, tests)
npm run lint         # ESLint
npm run format:check # Prettier 검사
npm run verify       # PR 전 전체 검사 (guard · format:check · lint · check · test · build)
npm run fixtures     # 가짜 Takeout 샘플 재생성 (결정적 출력)
npm run guard -- --all   # 민감 파일·키 검사를 저장소 전체에 실행
node build/print-csp.ts  # 서버 헤더용 CSP 값 출력
npm run cloud        # 앱 + 조회 API 서버 (cloud/, 8787). YT_FAKE=1이면 키 없이 가짜 데이터. 먼저 npm run build
node --env-file=cloud/.env cloud/main.ts   # 개인용: cloud/.env에 PORT=4180 (docs/DEPLOY.md)
```

- **작업 중**: 고친 모듈의 Vitest(`npx vitest run tests/<파일>`).
- **작업을 끝냈다고 하기 전**: `npm run verify`(guard, format:check, lint, check, test, `npm run build`). 화면을 고쳤으면 "보여 주기"대로 스크린샷이나 검토용 서버로 확인한다. PR과 main push에서는 CI(`.github/workflows/ci.yml`)가 민감 파일 검사, format:check, lint, check, build, test를 돌린다(PR이 없는 브랜치 push에서는 돌지 않는다).
- e2e·Playwright 테스트를 쓰거나 돌리지 않는다. 브라우저는 스크린샷을 찍을 때만 쓴다. 로직은 순수 모듈로 빼서 Vitest로 확인한다.
- 내 변경과 무관해 보이는 실패는 다시 돌리기 전에 main에서 같은 테스트를 돌려 원래 깨져 있는지 본다(`git worktree add <scratch 경로> main`).

## 코드 규칙

- Prettier 설정을 따른다: 세미콜론 없음, 작은따옴표, 2칸 들여쓰기, printWidth 100. Tailwind 클래스 순서는 `prettier-plugin-tailwindcss`가 정한다.
- TypeScript strict에 `erasableSyntaxOnly`를 쓴다. enum과 namespace는 쓰지 않는다. 타입은 `import type`으로 가져온다. `src/` 안의 상대 경로 import에는 확장자를 붙이지 않는다. `src/ui/primitives/`와 이를 쓰는 컴포넌트만 별칭 `$lib`·`$ui`(vite.config.ts, tsconfig paths)로 import한다.
- `scripts/*.ts`는 plain `node`로 실행한다(타입 스트리핑). 상대 경로 import에는 `.ts`를 붙이고, 가능하면 `src/`를 import하지 않는다.
- Svelte 5 runes(`$props`, `$state`, `$derived`, `$effect`)를 쓰고, 이벤트는 `onclick=` 형식으로 단다.
- 채널명과 영상 제목은 신뢰할 수 없는 텍스트다. `{@html}`이나 `innerHTML`에 넣지 않는다.
- 파서와 통계는 순수 함수로 둔다(`takeout.ts`, `stats.ts`, `deck-logic.ts`, `export.ts`). DOM이나 IndexedDB에 의존하지 않게 해서 Node에서 테스트한다.
- API 데이터로 새 수치(점수, 개수, 분류, 추정)를 만들거나 바꾸면 [docs/POLICY.md](docs/POLICY.md)를 고친다.
- 디자인은 [docs/DESIGN.md](docs/DESIGN.md)를 따른다(A안 "말랑 아케이드": 4px 턱, 결정 색, Jua + Pretendard, 스프링 프리셋, 체리, 하지 않을 것 목록). 토큰과 레이아웃 클래스(`.screen .section .list .modal-* .material`)는 `src/app.css`에 있고, 같은 토큰이 Tailwind 테마(`@theme`)로도 연결돼 있다(기본 팔레트는 지웠다). 버튼·배지·카드·경고·입력은 `src/ui/primitives/`(shadcn-svelte `Button` `Badge` `Card` `Alert` `Input` `NativeSelect`)를 쓰고, 나머지는 유틸리티로 만들며, 클래스는 `$lib/utils`의 `cn()`·`tv()`로 합친다. 컴포넌트에서 색·반경·그림자·글자 크기·행간·자간·간격을 새로 만들지 않는다(임의 값 `bg-[#…]`, `text-[13px]` 포함). 글자·행간·자간·간격·반경은 `src/app.css`의 스케일 토큰(`--text-*` `--leading-*` `--tracking-*` `--space-*` `--radius-*`, 단계는 docs/DESIGN.md "스케일")에서만 고르고, 단계가 모자라면 값을 만들지 말고 스케일에 단계를 더할지 먼저 정한다. `tests/design-tokens.test.ts`가 지킨다. `.row`·`.actions`·`.sub`처럼 한 줄짜리 배치 클래스를 `<style>`에 다시 만들지 말고 `flex flex-wrap gap-2` 같은 유틸리티를 마크업에 쓴다. 채널 프로필 원은 `.channel-avatar`, 가운데 대화상자는 `.modal-dialog`를 쓴다. `<style>`의 클래스 이름은 Tailwind 유틸리티 이름과 겹치지 않게 짓는다. 누를 수 있는 것에는 `data-press`로 턱을 달고(`Button`이 이미 한다) 읽기만 하는 카드에는 달지 않는다. 결정 색(초록 유지, 빨강 구독 취소, 노랑 나중에)은 결정과 결과에만 쓴다. Jua는 제목과 숫자에만 쓰고 버튼에는 쓰지 않는다. 클래식 디자인은 설정의 "디자인"(`src/lib/design.ts`, 기본은 클래식)으로 고르고, 기준은 [docs/DESIGN-classic.md](docs/DESIGN-classic.md)다. 두 디자인은 `src/ui/`·`src/App.svelte` 컴포넌트를 같이 쓰고 스타일시트만 따로다(`src/app.css`, `src/classic/app.css`). 클래식이 다른 곳은 컴포넌트 안에서 상수 `CLASSIC`(`src/lib/design.ts`)으로 나누고(`CLASSIC ? a : b`, 작게 `{#if CLASSIC}`), `<style>`에서는 아케이드 규칙 뒤 `/* Classic design */` 칸에 `:global([data-design='classic']) .x { … }`로 다른 선언만 적는다. 같은 토큰 이름은 디자인마다 값이 다르고(`--text-base`, `rounded-lg` 등), `src/classic/app.css`가 아케이드 이름(`--ink-2` `--tint` `--line` …)을 클래식 토큰으로 이어 준다. 빌드는 `[data-design='classic']` 규칙을 클래식 입구의 CSS로 옮긴다(`build/split-classic-css.ts`). 거의 공유할 게 없는 클래식 전용 컴포넌트만 `src/classic/`에 두고, `src/lib/classic-parts.ts`를 거쳐 쓴다(아케이드가 내려받지 않게 직접 import하지 않는다). 동작이나 기능을 바꾸면 두 디자인에서 모두 확인한다. 클래식에만 있거나 문구가 다른 번역은 `classic.` 키로 둔다. 라이트·다크 모드를 모두 지원한다. 터치 대상은 48px 이상으로 한다. 아이콘은 `src/ui/Icon.svelte`에 추가해서 쓰고, 화면에 SVG를 직접 넣지 않는다.
- 데이터 차트(막대, 선, 히트맵, 축이 있는 그림)는 LayerChart(`layerchart/svg`의 `Chart` `Layer` `Bar` `Rect` `Rule` `Axis`, 스케일은 `d3-scale`)로 그린다. `<svg>`나 `div` 막대로 차트를 직접 만들지 않는다. 쓰는 법과 예외(한 값짜리 비율 막대, 장식 그림)는 docs/DESIGN.md "차트"에 있고, 참고 구현은 `Sparkline.svelte`·`Timeline.svelte`·`Insights.svelte`다. `tests/charts.test.ts`가 `<svg>`를 직접 쓰는 파일을 막는다.
- 제스처로 움직이는 것은 CSS transition 대신 `src/lib/spring.ts`의 스프링(감쇠비·response, 속도 이어받기, 투영)으로 움직인다. 스프링 값은 `SPRINGS`의 이름(`press` `pop` `back` `fly` `rise` `hop` `fill` `sheet` `count`)으로만 고르고 컴포넌트에서 새로 만들지 않는다. 끝이 정해진 움직임은 `lib/motion.ts`·`lib/spring-css.ts`(CSS `linear()` 샘플링)를 쓴다. `prefers-reduced-motion`이면 튀는 스프링은 `sheet`로, 이동은 페이드로 바꾼다(`springFor`, `reduced()`).
- 이용약관·개인정보 처리방침 정적 문서(`terms.html`, `privacy.html`)는 유지하고 설정·개인정보 화면에서 링크한다. 지인 테스트 단계에서는 첫 화면 동의 게이트를 두지 않는다.
- UI 문구의 문체는 두 갈래다(docs/DESIGN.md "문구").
  - **흐름 문구**(사용자에게 말을 거는 곳: 환영·안내·불러오기 단계, 덱 코치, 대화상자 질문·확인, 토스트, 오류·빈 상태 안내, 버튼)는 해요체로 쓴다. 예: "카드를 밀어서 정리해요", "저장하지 못했어요".
  - **보조 문구**(흐름 밖의 설명: 설정 항목의 설명·상태 줄, 칩·도움말 팝오버, 표·차트의 각주·범례, 기준 시트의 정의 설명, 통계 화면 각주, 추천 근거 같은 수치 설명)는 종결 어미 없는 짧은 설명(명사형·개조식)이 기본이고, 문장이 꼭 필요하면 합니다체로 쓴다. 예: "시청 기록과 결정은 이 브라우저에만 저장", "최신 버전", "시청 시간은 본 영상 길이를 더한 추정치로, 실제 본 시간과 다릅니다."
  - 한 화면 안에서 같은 종류의 문구(같은 목록의 근거, 같은 상태 줄)는 같은 문체로 맞춘다.
- 결정 이름은 `유지`와 `구독 취소`로 통일한다(`keep`, `해지`를 화면에 쓰지 않는다). 버튼 이름 뒤에 조사를 붙일 때는 이름을 따옴표로 감싼다.
- 화면 문구는 한국어와 영어를 지원한다. 새 문구는 컴포넌트에 직접 쓰지 않고 `src/lib/i18n/ko.ts`에 한국어로 먼저 넣은 뒤 `en.ts`에 같은 키로 영어를 넣는다(키가 빠지면 타입 오류). 컴포넌트는 `t('key', { n })`, 날짜·숫자·상대 시간은 `l()`의 포매터(`relative`, `duration`, `compact`, `month`, `date`)를 쓴다. 문구를 이어 붙이지 말고 `{name}` 자리표시자를 쓰고, 개수는 `{ one, other }` 복수형으로 쓴다. 영어 결정 이름은 `Keep`과 `Unsubscribe`다.
- 순수 모듈(`assess`, `stats`, `export`, `parse-files` 등)은 완성된 문장 대신 `Msg`(`msg('key', params)`)를 돌려주거나 `LocalizedError`를 던지고, 포매터가 필요하면 `l: I18n = KO` 인자를 받는다. 화면에서는 `tm(msg)`, `errorText(e)`로 보여 준다. Takeout 파싱 규칙(한국어 날짜·문구)과 `cloud/` 로그는 번역하지 않는다. `index.html`과 `manifest.webmanifest`는 한국어 기본값 그대로 둔다(첫 렌더 전에 `<html lang>`만 바꾼다).

## 구조

| 경로                                                                         | 역할                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/archive.ts`                                                         | tgz·tar·zip 스트리밍 리더. 필요한 파일만 버퍼에 담고 동영상은 건너뛴다. tar는 PAX·GNU 긴 이름을, zip은 Zip64와 data descriptor를 처리한다.                                                                                                                                                                                                                                                               |
| `src/lib/parse-files.ts`                                                     | 입력(압축 파일이나 낱개 파일, 분할 압축 포함)을 받아 `ParsedTakeout`을 만든다. 파일 종류는 이름으로 먼저 판별하고, 모르면 내용으로 판별한다.                                                                                                                                                                                                                                                             |
| `src/lib/takeout.ts`                                                         | 파싱 규칙: JSON 시청 기록, HTML 시청 기록(`parseHistoryHtml`), CSV, 제목 문구 제거, 날짜·시간대 처리                                                                                                                                                                                                                                                                                                     |
| `src/lib/onboarding.ts`, `src/ui/onboarding/`                                | 첫 실행: `#welcome`(앱 소개, 데모 카드), `#guide`(Takeout 받는 5단계, 스와이프 페이저, 반복 일러스트 `GuideArt`), `#upload`(`Import.svelte`). 진행 단계와 내보내기 요청 시각은 localStorage `subsift-onboarding`에 두고, 메일을 기다리다 돌아오면 "메일이 왔나요?"를 보여 준다. 불러오기에 성공하면 지운다.                                                                                              |
| `src/lib/i18n/`                                                              | 번역. `core.ts`(순수: 카탈로그 타입, `createI18n`, 복수형·자리표시자, 언어별 포매터, `KO`, `detectLocale`), `msg.ts`(카탈로그 없이 `Msg`·`LocalizedError`; 파싱 워커용), `ko.ts`(기준), `en.ts`(같은 키, 처음 쓸 때 따로 불러옴). 언어를 더하려면 `LOCALES`·`LOCALE_NAMES`에 넣고 카탈로그와 `i18n.svelte.ts`의 loader를 추가한다.                                                                       |
| `src/lib/i18n.svelte.ts`                                                     | 반응형 현재 언어(`t`, `tm`, `l`, `locale`, `errorText`). 선택은 localStorage `subsift-locale`(없으면 `navigator.languages`: ko* → 한국어, 그 밖 → 영어). `main.ts`가 마운트 전에 `initLocale()`을 기다린다. 설정과 환영 화면에서 바꾼다.                                                                                                                                                                 |
| `src/lib/insights.ts`, `src/ui/Insights.svelte`                              | "내 시청 통계"(`#insights`): 전체 시청 기록 기준 요일·시간대, 월별, 세션, 연속 일수, 구독 안 한 채널 순위                                                                                                                                                                                                                                                                                                |
| `src/lib/stats.ts`                                                           | `computeStats`, `suggest`, `sortChannels`                                                                                                                                                                                                                                                                                                                                                                |
| `src/lib/sift-plan.ts`, `src/ui/plan/`                                       | 정리 방식(`#plan`): 덱 시작 전에 분류마다 구독 취소/직접/유지를 고른다(추천: 뜸하게 봄·가끔 봄만 직접). `planDecisions`가 미리 넣을 결정을 `auto: true`로 만들고 `DeckState.applyPlan`이 저장한다(되돌리기 기록 밖). `Plan`(비율 막대·카드 수), `AvatarRail`(겹쳐 흐르는 프로필 띠), `CriteriaSheet`·`CriteriaArt`(기준 설명 그림), `Segmented`.                                                         |
| `src/lib/assess.ts`, `src/ui/Timeline.svelte`                                | 유지/구독 취소 추천: 근거마다 점수를 더해 판정(`assess`), 가장 많이 본 달·월 4회 이상 본 기간·연도별 합계. 카드와 상세 시트가 `DeckState.assess`로 쓴다.                                                                                                                                                                                                                                                 |
| `src/workers/`                                                               | 파싱 Web Worker와 메시지 타입. UI는 `src/lib/parse-client.ts`를 통해 쓴다.                                                                                                                                                                                                                                                                                                                               |
| `src/lib/db.ts`                                                              | IndexedDB(`subsift` v2). 저장소: channels, events(5000건 단위 청크), decisions, history, unsubQueue, settings, meta, channelInfo. 다른 모듈은 `getDb()`를 쓴다.                                                                                                                                                                                                                                          |
| `src/lib/tab-sync.ts`                                                        | 탭 사이 맞추기(설치한 앱 포함). 저장 뒤 `BroadcastChannel`로 알리고, 받은 탭은 `App.svelte`에서 덱·가져오기를 다시 읽거나 비운다(순수 `actionFor`). 되돌리기는 자기 탭 기록만(닫힌 탭 기록은 Web Locks로 넘겨받음). 모두 삭제 뒤 `db.ts`는 새 가져오기(`reopenDb`) 전까지 DB를 다시 만들지 않는다.                                                                                                       |
| `src/lib/fullscreen.svelte.ts`                                               | 덱 전체화면(선택): 덱 상단 버튼으로만 켜고, 덱을 벗어나면 `App.svelte`가 끈다. 자동으로 켜지 않고, 터치 화면에서는 덱에 들어갈 때마다 첫 결정 전까지 권한다.                                                                                                                                                                                                                                             |
| `src/lib/spring.ts`, `src/lib/swipe.ts`                                      | 스프링 물리(감쇠비·response), 모멘텀 투영, 러버밴드. 스와이프 판정(`resolveRelease`)은 놓은 속도로 도착 지점을 투영해 정한다. DOM에 의존하지 않는다.                                                                                                                                                                                                                                                     |
| `src/lib/deck.svelte.ts`                                                     | `DeckState`: 카드 큐, 결정, 되돌리기(제한 없음, 새로고침 후에도 유지), 결정 가져오기, 기준값 재적용. YouTube에서 실제로 취소한 채널은 되돌리거나 바꿀 수 없다.                                                                                                                                                                                                                                           |
| `src/lib/channel-info*.ts`, `cloud/youtube.ts`, `cloud/channel-cache.ts`     | 앱은 서버 `api/v1/*`로 채널·영상 ID를 보내 조회 결과를 받아 캐시한다(`channel-info*.ts`). 서버 쪽 YouTube 호출(`channels`·`playlistItems`·`videos`, 할당량 계산)과 SQLite 캐시 계산은 `cloud/youtube.ts`·`cloud/channel-cache.ts`.                                                                                                                                                                       |
| `src/lib/auth.ts`, `youtube-oauth.ts`, `unsub-queue.ts`, `unsub-estimate.ts` | M5: 서버 로그인으로 오가기(`?signin=`, sessionStorage)와 세션, 서버 `api/v1/unsub/*`로 구독 목록과 취소, 저장되는 취소 큐. `unsub-estimate.ts`는 오늘 처리 가능한 채널 수(서버 `api/v1/quota` 추정)·남은 시간                                                                                                                                                                                            |
| `cloud/main.ts`, `app.ts`, `config.ts`, `store.ts`, `lookup.ts`              | 서버 입구와 조회 계층: 환경 변수 해석(`config.ts`), Hono 라우팅·정적 앱 서빙(`app.ts`), SQLite 캐시·할당량 장부(`store.ts`), 캐시 만료·YouTube 조회 조합(`lookup.ts`).                                                                                                                                                                                                                                   |
| `cloud/unsub.ts`, `cloud/google-auth.ts`                                     | 서버 쪽 일괄 구독 취소: Google 로그인 code flow(PKCE, 세션 쿠키, 토큰 철회), 구독 목록·취소 호출, 계정별 하루 상한(SQLite에 계정 채널 ID의 HMAC)과 할당량 장부. `YT_FAKE=1`이면 Google 화면 없이 가짜 계정으로 로그인한다(`cloud/fake.ts`).                                                                                                                                                              |
| `src/ui/`                                                                    | 화면: Import, Summary, Deck(Card, CardDetail, Sparkline), Result(UnsubscribePanel), Settings. 화면 전환은 `App.svelte`의 상태 기계와 URL hash로 한다.                                                                                                                                                                                                                                                    |
| `src/lib/design.ts`, `src/arcade.ts`, `src/classic/`                         | 디자인 선택(localStorage `subsift-design`, 기본 `classic`). `main.ts`가 `<html data-design>`을 달고 고른 쪽의 입구(`src/arcade.ts` 또는 `src/classic/index.ts`)만 불러와서 그 디자인의 CSS만 내려받는다. 컴포넌트는 같이 쓴다. 바꾸면 다시 불러온다. `src/classic/`에는 클래식 `app.css`와 클래식 전용 컴포넌트(홈 타일, 데모 덱, 결과 더미, 고르기 목록, 완료 그림)만 있고 `classic-parts.ts`로 넘긴다. |
| `src/ui/primitives/`, `src/lib/utils.ts`, `components.json`                  | shadcn-svelte 프리미티브(우리 토큰에 맞춤, 48px 터치), `cn()`·`tv()`(우리 테마를 아는 tailwind-merge), CLI 설정. 추가는 `npx shadcn-svelte@1.8.2 add <이름>` 뒤 docs/DESIGN.md의 "Tailwind와 프리미티브"대로 고친다.                                                                                                                                                                                     |
| `build/csp.ts`, `build/pwa.ts`                                               | CSP 정책(단일 출처: `vite.config.ts`가 모든 HTML에 meta로 넣고 `docs/DEPLOY.md`의 헤더 예시와 테스트로 맞춘다), 빌드 후 `dist/sw.js` 생성(앱 셸만 캐시, 다른 출처 요청은 가로채지 않음).                                                                                                                                                                                                                 |
| `build/hosting.ts`, `legal.ts`, `security-headers.ts`                        | 공개 빌드 플러그인: API·공개 원본 주입과 Cloudflare Pages `_headers`(`hosting.ts`, `security-headers.ts`), 정적 `terms.html`·`privacy.html` 빌드·연락처 검증(`legal.ts`).                                                                                                                                                                                                                                |
| `build/version.ts`, `src/lib/app-update.ts`                                  | 빌드마다 바뀌는 id를 앱에 넣고(`__BUILD__`) `dist/version.json`으로 내보낸다. 설정의 "앱 버전"이 이 파일로 새 버전을 찾고, 업데이트는 service worker와 `subsift-shell-*` 캐시를 지운 뒤 다시 불러온다(IndexedDB는 건드리지 않는다). `version.json`은 앱 셸 캐시에 넣지 않는다.                                                                                                                           |
| `public/manifest.webmanifest`, `public/icons/`, `public/og.png`              | PWA manifest와 아이콘(`node scripts/make-icons.ts`), 링크 미리보기 이미지(`node scripts/make-og.ts`).                                                                                                                                                                                                                                                                                                    |
| `src/lib/analysis.ts`, `cloud-api.ts`                                        | 서버와 앱 사이의 계약. `analysis.ts`는 조회 결과(보강) 타입이고 `cloud/`와 앱이 같이 쓴다. `cloud-api.ts`는 `api/v1/*` 요청·응답. 바꿀 때는 양쪽을 같이 고친다.                                                                                                                                                                                                                                          |
| `dev.html`, `src/dev.ts`                                                     | 개발용 통계 표 페이지. 개발 서버(`npm run dev`) 전용이고 빌드 입력에 넣지 않는다(`tests/build-inputs.test.ts`).                                                                                                                                                                                                                                                                                          |
| `scripts/make-fixtures.ts`                                                   | 가짜 Takeout 생성기. 결과물은 `tests/fixtures/`(ko·en, JSON·HTML, zip, `expected.json`). `--big` 옵션은 10만 건 샘플을 git에서 제외된 `tests/fixtures/big/`에 만든다.                                                                                                                                                                                                                                    |
| `scripts/check-sensitive.mjs`, `.githooks/pre-commit`                        | 개인 데이터와 Google 키·토큰이 커밋되는 것을 막는다(`npm install` 시 `core.hooksPath` 설정).                                                                                                                                                                                                                                                                                                             |
| `scripts/guard-root-edit.ts`, `.claude/settings.json`                        | Claude Code PreToolUse 훅. 루트 체크아웃 안의 파일을 Edit/Write하면 막고 worktree를 만들라고 안내한다(`.git/allow-agent-root-edits`가 있으면 통과).                                                                                                                                                                                                                                                      |

## 개인정보와 보안 (반드시 지킬 것)

- `private/`는 앱과 서버가 읽지 않는다. 주인이 받아 둔 실제 Takeout과 개인용 `cloud/`의 `DATA_DIR`(SQLite 캐시)을 둔다. 모두 실데이터로 취급한다. API 키는 `cloud/.env`(git 제외)에 있다.
- 개인용 `cloud/`는 `127.0.0.1`에만 바인드하고 다른 기기는 `tailscale serve`로만 접속한다(Funnel 금지). API 키를 브라우저로 보내지 않고, 로그에 제목·채널명·시각을 남기지 않는다.
- **실제 Takeout 데이터는 `private/`에 있다(git 제외).** 서브에이전트에게 그 폴더를 읽히지 않는다. 직접 확인할 때도 개수, 마스킹한 구조, 집계만 출력한다. 영상 제목, 채널명, 시각 같은 원본 내용은 출력하지 않는다. 확인용 스크립트는 저장소 밖(scratch)에 두고, 저장소 안에 만들었으면 지운다.
- 저장소에 실제 시청 기록, API 키, OAuth 클라이언트 ID·시크릿, 토큰을 넣지 않는다. 테스트에는 `test-key`, `test-client.apps.googleusercontent.com`처럼 누가 봐도 가짜인 값을 쓴다. guard가 잡는 형식(`AIza…`, `숫자-…apps.googleusercontent.com`, `ya29.…`, `GOCSPX-…`)은 쓰지 않는다.
- 브라우저의 외부 요청은 썸네일 이미지(`yt3.ggpht.com`, `*.googleusercontent.com`, 영상 썸네일 `i.ytimg.com`)와 운영자의 API 원본(공개 서비스 빌드의 `SUBSIFT_API_ORIGIN` 하나, `connect-src`)만 허용한다. Google API는 서버(`cloud/`)만 부르고(`www.googleapis.com`, `oauth2.googleapis.com`), Google 로그인(`accounts.google.com`)은 페이지 이동으로만 간다. 외부 폰트, CDN, 분석 도구, 에러 리포팅은 쓰지 않는다(글꼴 Pretendard와 Jua는 npm 패키지 `pretendard`·`@fontsource/jua`를 번들해 같은 출처에서 내려준다).
- 공개 서비스 서버(`cloud/`, [docs/HOSTING.md](docs/HOSTING.md))는 채널·영상 ID만 받는다(일괄 구독 취소 때는 세션 쿠키와 함께). ID, IP, 요청 본문, 토큰을 로그나 디스크에 남기지 않고(계정별 상한은 계정 채널 ID의 HMAC과 개수만 하루 동안), YouTube 데이터는 30일을 넘겨 두지 않는다. 광고는 앱과 다른 원본의 프레임에서만 돌린다.
- 액세스 토큰은 서버 메모리에만 둔다. 브라우저로 보내지 않는다(세션은 `HttpOnly` 쿠키). OAuth 클라이언트에 JavaScript 원본을 등록하지 않는다. 구독 취소 요청은 확인 대화상자에서 사용자가 승인한 뒤에만 보낸다.
- 공개 커밋에 개인 메일이나 호스트 이름을 넣지 않는다. git 작성자는 저장소 로컬 설정(이름 + GitHub noreply 주소)을 그대로 쓴다. 작성자 이름은 공개돼도 된다.

## 실제 Takeout에서 확인한 사실 (한국어 계정, 2026-12)

- 기본 내보내기 형식은 **HTML**이다(`시청 기록/시청 기록.html`). 파일 앞부분에 CSS가 약 140KB 붙어 있고, 항목은 `outer-cell` 블록 단위다. 날짜는 `2026. 12. 11. 오후 11:43:26 KST` 형식이다. 제목 뒤에는 NBSP가 붙은 `을(를) 시청했습니다.`가 온다.
- zip·tgz 안의 경로는 계정 언어로 바뀐다(`YouTube 및 YouTube Music/구독정보/구독정보.csv`). 구독 CSV 머리글은 `채널 ID,채널 URL,채널 제목`이고, URL은 `http://`로 시작한다.
- **Shorts도 `watch?v=` 링크로 기록된다.** 그래서 `/shorts/`로 Shorts를 판별할 수 없다. 광고 항목은 없었다. 커뮤니티 게시물 조회(`/post/`, "목록을 확인함")는 `nonWatch`로 센다.
- 동영상이 포함되면 압축 파일이 수 GB가 될 수 있다. 그래서 압축 파일은 항상 스트리밍으로 읽는다.

## 에이전트 운용

- 큰 작업은 서브에이전트에게 나눠 맡긴다. 기본은 Sonnet이고, 까다로운 파싱이나 제스처 UI처럼 복잡한 작업만 Opus를 쓴다. 공유하는 타입·API 계약은 먼저 정하고, 에이전트마다 겹치지 않는 파일을 맡긴 뒤 통합 검증은 메인 세션이 직접 한다.
- 작은 수정이나 한두 파일짜리 작업은 서브에이전트 없이 직접 한다(에이전트는 매번 맥락을 처음부터 다시 읽느라 비싸다).
- 에이전트 스레드는 worktree에서 작업한다(`~/.t3/worktrees/subsift/…`, 맨 위 "파일을 고치기 전에"). T3 프로젝트 기본값은 worktree 모드이고 worktree를 만들면 `npm run worktree:setup`이 자동으로 돈다. 그래도 local 모드로 만든 스레드는 루트에서 시작하니 위치 확인을 건너뛰지 않는다. 루트 체크아웃(`~/Developer/subsift`)은 사람이 쓰고, 태블릿용 4180 서버가 그 `dist/`를 내려준다. 저장소 안(`.claude/worktrees/` 등)에 worktree를 만들지 않는다. 새 worktree에서는 먼저 `npm run worktree:setup`을 실행한다. `node_modules`를 심링크로 공유하지 않는다(`node_modules/.vite`의 Vite 캐시와 프로세스 락은 체크아웃마다 따로 있어야 한다).
- 작업이 main에 합쳐지면 그 worktree와 브랜치를 바로 지운다(`git worktree remove <경로>`, `git branch -d <브랜치>`, `git push origin --delete <브랜치>`). 미커밋 변경이 남았거나 main에 없는 커밋이 있으면 지우지 말고 사용자에게 알린다. `--force`와 `git branch -D`는 쓰지 않는다.
- 여러 세션이 같은 Mac과 같은 저장소를 쓴다. 그래서 다음은 하지 않는다.
  - `git stash`: stash 스택은 worktree끼리도 하나를 같이 쓴다. 루트에서는 다른 세션의 미커밋 변경까지 가져가서, 실제로 두 번 작업이 사라졌다. 변경 전 기준선과 비교하려면 `git worktree add <scratch 경로> HEAD`로 깨끗한 폴더를 따로 만든다.
  - `git add -A`, `git add .`, `git commit -a`: 자기가 고친 경로만 지정해서 올린다. 내가 만들지 않은 변경이나 untracked 파일은 고치지도 커밋하지도 않는다.
  - `pkill -f`·`killall`처럼 이름으로 프로세스를 끄는 것: 다른 세션의 브라우저와 서버까지 끈다. 자기가 띄운 PID만 끈다.
- 서브에이전트는 맡은 범위의 Vitest, `npm run check`, lint만 돌린다. 통합 검증은 메인 세션이 한다.
- 확인용 임시 스크립트(스크린샷용 Playwright 스크립트 포함)는 저장소 밖(scratch)에 둔다.
- main에 커밋하기·합치기와 main push는 사용자가 요청할 때만 한다. 자기 worktree 브랜치의 커밋·push와 PR 만들기는 요청 없이 한다(미커밋 변경을 남겨 두지 않고, 사용자가 PR로 검토하기 위해서다). 커밋 메시지 끝에는 attribution 줄을 붙인다.
