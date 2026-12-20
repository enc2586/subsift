# 디자인 원칙 (클래식)

기본 디자인(클래식)의 기준이다. 설정의 "디자인"에서 아케이드로 바꿀 수 있다. 컴포넌트는 아케이드와 같은 `src/ui/`를 쓰고(클래식이 다른 곳은 `CLASSIC`과 `[data-design='classic']`로 나눈다, AGENTS.md "코드 규칙"), 토큰은 `src/classic/app.css`에 있다. 아래의 `src/app.css`는 `src/classic/app.css`로 읽는다. 아케이드의 기준은 [DESIGN.md](DESIGN.md)다.

Subsift 화면을 만들거나 고칠 때 따르는 기준이다. 시각 언어는 shadcn/ui(중립 zinc 팔레트, 얇은 테두리, 절제된 그림자, 버튼 변형), 움직임과 글자는 Apple HIG(_Designing Fluid Interfaces_, _The Details of UI Typography_)를 따른다. 토큰과 공통 요소는 `src/app.css`에 있고, 같은 토큰을 Tailwind 테마로도 내보낸다. 컴포넌트는 그 밖의 색·반경·그림자를 새로 만들지 않는다.

## 토큰

| 토큰                                                     | 용도                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------ |
| `--bg` `--surface` `--surface-2`                         | 바탕, 카드·리스트 면, 눌림·보조 면                           |
| `--fg` `--muted`                                         | 본문, 보조 글자                                              |
| `--border` `--border-strong`                             | 구분선(hairline), 입력·버튼 테두리                           |
| `--primary` `--primary-fg`                               | 주 동작 버튼(라이트는 거의 검정, 다크는 거의 흰색)           |
| `--accent` `--accent-fg` `--ring`                        | 링크, 포커스, 차트, 뒤로 버튼                                |
| `--short` `--long` | 숏폼·롱폼 구분(칩, 비율 막대, 월별 시청 시간 막대). 숏폼은 주황, `--long`은 `--accent`(파랑)와 같다 |
| `--keep` `--unsub` `--skip`                              | 결정 색. 결정과 직접 관련된 곳(스와이프, 결정 버튼)에만 쓴다 |
| `--keep-fg` `--unsub-fg` | 결정 색으로 채운 면 위의 아이콘·글자. 덱의 `유지`·`구독 취소` 버튼은 채운 원이다 |
| `--material` `--scrim`                                   | 떠 있는 반투명 막(`.material`), 모달 뒤 어둡게               |
| `--radius-2xs`(3) `--radius-xs`(6) `--radius-sm`(8) `--radius-md`(10) `--radius-lg`(12) `--radius-xl`(16) `--radius-full` | 막대·눈금, 배지, 입력, 버튼, 카드·리스트, 모달·스와이프 카드, 알약. 원은 `50%` |
| `--shadow-xs`(= `--shadow`) `--shadow-lg`                | 카드(거의 없음), 떠 있는 것(모달, 스와이프 카드)             |
| `--shadow-side` | 넓은 화면의 분석 패널. 카드보다 위에 있어 넘긴 카드가 그 아래로 들어간다 |
| `--ease-out` `--dur-fast` `--dur`                        | 제스처가 아닌 짧은 전환                                      |
| `--ease-in-out` | 화면 안에서 움직이는 반복 그림(홈 bento). 진입·퇴장에는 `--ease-out` |
| `--tile-sift` `--tile-insights` `--tile-compare` (+ `-ink`) | 홈 bento 타일의 옅은 바탕색과 그림 색. 홈 타일에만 쓴다 |

색 토큰은 `light-dark(라이트, 다크)`로 정의한다. 기본은 기기 설정(`prefers-color-scheme`)을 따르고, 설정의 "테마"에서 라이트·다크를 고르면 `src/lib/theme.ts`가 `<html data-theme>`로 `color-scheme`을 고정한다(localStorage에 저장, 첫 렌더 전에 적용). 컴포넌트에서 `@media (prefers-color-scheme)`를 쓰지 말고 `light-dark()`를 쓴다.

글자 크기, 행간, 자간, 간격, 반경은 아래 "스케일"의 토큰만 쓴다. 터치 대상은 48px 이상이다.

보이는 크기와 터치 대상은 따로 정한다. Material 3의 버튼은 40dp 높이에 48dp 터치 영역을 두고, Apple HIG는 보이는 크기와 상관없이 44pt 이상의 터치 영역을 요구한다. Fitts의 법칙에서 누르기 쉬움을 정하는 것은 손가락이 닿는 영역이지 그려진 상자가 아니다. 그래서 컨트롤은 8px 격자의 32·40·48px로 그리고, 터치 영역은 투명한 `::after`로 48px까지 넓힌다(`Button`). 기본은 40px다. 가로 여백은 높이의 약 0.4배, 같은 줄에 놓이는 버튼과 입력은 높이를 맞춘다. 영역끼리 겹치지 않도록 버튼 사이는 8px 이상 띄운다.

## 스케일

글자 크기, 행간, 자간, 간격, 반경은 `src/app.css`의 `@theme static`에 정의한 단계 중에서만 고른다. 단계 사이의 값(`0.8125rem` 대신 `13px`처럼 비슷한 값, `0.375rem`)은 만들지 않고 가장 가까운 단계로 맞춘다. `tests/design-tokens.test.ts`가 `<style>`과 Tailwind 클래스에서 단계 밖의 값을 찾아 실패시킨다. 단계가 모자라 보이면 값을 새로 만들지 말고 이 표에 단계를 더할지 먼저 정한다.

`<style>`에서는 `var(--text-md)`처럼 쓰고, 마크업에서는 같은 이름의 Tailwind 유틸리티(`text-md`, `leading-snug`, `tracking-wide`, `gap-3`, `rounded-lg`)를 쓴다. 둘은 같은 값이다.

**글자 크기** (`--text-*`, 유틸리티 `text-*`)

| 단계 | 크기 | 쓰는 곳 |
| --- | --- | --- |
| `2xs` | 11px | 차트 눈금, 축 이름 |
| `xs` | 12px | 캡션, 배지 |
| `sm` | 13px | 보조 글자, 메타 줄 |
| `md` | 14px | 조밀한 본문, 폼 라벨, 작은 버튼 |
| `base` | 15px | 본문, 기본 버튼 |
| `lg` | 17px | 목록 제목, 카드 이름, h2, 큰 버튼 |
| `xl` | 20px | 섹션·시트 제목 |
| `2xl` | 24px | |
| `3xl` | 28px | h1, 큰 숫자 |
| `4xl` | 32px | 첫 화면 제목 |

화면 폭이나 컨테이너에 따라 변하는 큰 글자만 `clamp()`로 쓸 수 있다(예: 환영 화면 제목, 덱 카드 이름). 그 밖에는 표의 값이다.

**행간** (`--leading-*`): `none` 1(아이콘, 한 글자, 큰 숫자), `tight` 1.15(제목, 큰 글자), `snug` 1.3(짧은 제목, 줄바꿈되는 짧은 글), `normal` 1.5(본문), `relaxed` 1.6(긴 설명). 아이콘이나 막대와 높이를 맞출 때만 `1.25rem`처럼 길이를 쓴다.

**자간** (`--tracking-*`): `tight` −0.025em(큰 제목), `snug` −0.01em(제목, 버튼), `normal` 0, `wide` 0.01em(작은 글자), `wider` 0.02em(작은 라벨).

**간격** (`--space-*`, padding·margin·gap, 유틸리티 `p-N` `gap-N`은 같은 단계): 4px 격자다.

| 토큰 | 값 | 토큰 | 값 |
| --- | --- | --- | --- |
| `--space-half` | 2px (눈으로 맞추는 미세 조정에만) | `--space-6` | 24px |
| `--space-1` | 4px | `--space-8` | 32px |
| `--space-2` | 8px | `--space-12` | 48px |
| `--space-3` | 12px | `--space-16` | 64px |
| `--space-4` | 16px | `--space-5` | 20px |

`0`, `auto`, `%`, `vw`·`dvh`, `calc()`·`clamp()`·`env()`(안전 영역)는 그대로 쓴다. 음수는 `calc(var(--space-2) * -1)`로 쓴다. 너비·높이·위치(`width`, `top`, `inset`)는 이 스케일이 아니라 레이아웃 값이다.

**반경** (`--radius-*`): 위 토큰 표를 따른다. 막대·눈금·차트 끝은 `2xs`, 알약은 `full`, 원은 `50%`다. 반경 값을 `px`로 직접 쓰지 않는다.

**자주 쓰는 배치는 유틸리티로 쓴다.** 마크업에 `flex flex-wrap gap-2`(버튼 줄), `flex flex-col gap-2`(세로 묶음), `text-sm leading-snug text-muted-foreground`(보조 글), `text-unsub`(오류 글자)를 직접 쓰고, 같은 규칙을 컴포넌트 `<style>`에 `.row`, `.actions`, `.sub`, `.err`로 다시 정의하지 않는다. 한 줄짜리 배치 때문에 클래스를 만들지 않는다.

## Tailwind와 프리미티브

Tailwind v4와 shadcn-svelte를 쓴다. `src/app.css`의 `@theme`이 위 토큰을 유틸리티 이름에 연결하고, Tailwind 기본 팔레트·반경·그림자는 지웠다. 그래서 유틸리티로도 토큰만 쓸 수 있다(`bg-red-500`, `rounded-2xl`, `shadow-2xl`, `text-5xl`은 없다). Tailwind 기본 `text-sm`(14px)은 없고 이 프로젝트의 `text-sm`은 13px다. 14px는 `text-md`다.

| 유틸리티 | 토큰 |
| --- | --- |
| `bg-background` `text-foreground` | `--bg` `--fg` |
| `bg-card` | `--surface` |
| `bg-secondary` `bg-accent` | `--surface-2`. shadcn의 accent는 눌림·hover 면이다(색이 아니다) |
| `text-muted-foreground` | `--muted` |
| `border-border` `border-input` | `--border` `--border-strong` |
| `bg-primary` `text-primary-foreground` | `--primary` `--primary-fg` |
| `text-highlight` `ring-ring` | `--accent`(파랑: 링크, 포커스, 차트) |
| `bg-destructive` `text-destructive-foreground` | `--unsub`, 흰 글자 |
| `keep` `unsub` `skip` `short` `long` (`skip`만 `-foreground`) | 결정·형식 색 |
| `text-2xs`…`text-4xl`, `leading-*`, `tracking-*` | 글자 크기, 행간, 자간("스케일") |
| `rounded-2xs`…`rounded-xl` `rounded-full`, `shadow-xs` `shadow-sm` `shadow-lg` `shadow-side`, `ease-out` | 반경, 그림자, 곡선 |

- 화면은 `src/ui/primitives/`(shadcn-svelte: `Button`, `Badge`, `Card`, `Alert`, `Input`, `NativeSelect`)와 유틸리티로 만든다. 위젯 고유의 복잡한 모양이나 스프링으로 움직이는 것은 지금처럼 `<style>`에 토큰(`var(--surface)`)으로 써도 된다.
- 클래스를 합칠 때는 `$lib/utils`의 `cn()`, 변형을 만들 때는 같은 곳의 `tv()`를 쓴다(우리 테마를 아는 tailwind-merge 설정).
- 임의 값으로 새 색·반경·그림자·글자 크기·간격을 만들지 않는다(`bg-[#…]`, `rounded-[20px]`, `text-[13px]`, `tracking-[-0.01em]`). 토큰이 `light-dark()`라서 `dark:`는 거의 필요 없다. 필요하면 `dark:`는 설정의 테마(`data-theme`)를 따른다.
- 프리미티브를 더할 때: `npx shadcn-svelte@1.8.2 add <이름>`으로 받은 뒤 이 문서에 맞춘다. `dark:`와 없는 색을 지우고, 터치 대상은 48px, `@lucide/svelte` 아이콘은 `Icon.svelte`로, `$lib/utils.js`의 `.js`는 뗀다. 클래스 순서는 Prettier(`prettier-plugin-tailwindcss`)가 정한다.
- `<style>` 안의 클래스 이름은 Tailwind 유틸리티 이름과 겹치지 않게 짓는다(`ring`, `grow`, `hidden`, `container`, `truncate` 등). 겹치면 Tailwind 규칙까지 같이 붙는다.
- 층(layer): 토큰과 요소 기본값은 `@layer base`라서 유틸리티가 이긴다. Tailwind preflight를 쓰고, 기존 화면에 필요한 브라우저 기본값(링크 밑줄, 체크박스 여백, placeholder 색 등)만 base에서 되살렸다. 그래서 `ul`·`ol`·`dl`의 여백과 글머리표는 없는 것이 기본이다. 아래 레이아웃 클래스는 층 밖에 있다.

## 공통 요소

프리미티브 (`src/ui/primitives/`, `import { Button } from '$ui/primitives/button'`):

- `Button`: `variant` default(주 동작, 화면에 하나)·outline(기본 보조)·secondary·ghost·danger(빨간 글자)·destructive(빨간 면)·link, `size` default(40px)·sm(32px, 도구 막대나 표 같은 좁은 곳)·lg(48px)·icon(40×40). 모든 크기의 터치 영역은 48×48 이상이다, `block`(가로 꽉 채움), `href`면 `<a>`. 루트에 `data-variant`·`data-size`가 붙는다. 버튼처럼 보이기만 하는 요소(파일 입력을 여는 `<label>`, 그림 속 가짜 버튼)는 요소를 바꾸지 말고 `buttonVariants({ variant })`를 class에 쓴다.
- `Badge`: `variant` default·keep·unsub·skip·short·long·outline. 한 곳에 하나만. `badgeVariants()`도 있다.
  덱 카드의 이름 아래에는 핸들 · 구독자 수를 두고, 헤더 아래 배지 줄에 판정(variant와 12px 아이콘: unsub + X, keep + 체크, 보류는 default + 시계, 말은 `구독 취소 추천` 등), 분류(`뜸하게 봄`, `card.tag.*`), 판정 쪽 근거(최대 3개, +/− 아이콘)를 차례로 둔다. 두 줄(짧은 카드는 한 줄)을 넘는 배지는 숨는다. 환영 화면 데모 카드는 이름 아래 분류 배지 하나만 둔다. 통계 칸은 라벨과 값만 두고, 숏폼·롱폼은 배지 하나로 줄인다(자세한 수치는 상세 시트).
- `Card`: 얇은 테두리 카드. **카드 안에 카드를 넣지 않는다.** 안쪽 구획은 구분선이나 여백으로 나눈다.
- `Alert` `variant` default·destructive: 경고 한 줄(아이콘 + 문장). 경고에만 쓴다. 예: 영상이 없거나 3개월 넘게 업로드가 없는 채널(상세 시트). 덱 카드에서는 같은 경고를 카드 양쪽 모서리까지 이어지는 얇은 밴드(`.dormant`, 프리미티브 아님)로 보여 준다.
- `Input`(기본 `w-full`, 너비는 class로), `NativeSelect`(기기 기본 선택기). 둘 다 높이는 버튼과 같은 40px다. `<input>`에는 `::after`를 붙일 수 없지만 가로로 넓어서 누르기 쉽다. 체크박스·파일 입력은 기본 요소를 쓴다.

`<style>`의 범위 지정(scoped) 규칙은 자식 컴포넌트의 요소에 닿지 않는다. 프리미티브의 모양을 바꿀 때는 `class`에 유틸리티를 주거나, 감싸는 요소를 둔다.

레이아웃 클래스 (`src/app.css`, shadcn에 대응하는 것이 없는 것):

- `.screen` 페이지 틀, `.section` + `.section-title` 묶음과 작은 제목
- `.list` 인셋 그룹 리스트(iOS 설정). 행은 `li`, 행 전체가 버튼·링크면 `.row-action`, 끝의 꺾쇠는 `.chevron`.
  설정 화면의 행은 앞에 중립색 아이콘 타일(32px, `--surface-2` 면, `--fg` 아이콘)을 두고, 부연은 행 안의 둘째 줄(작은 `--muted` 글자)로 쓴다. 타일이 있는 행끼리는 구분선이 타일 뒤에서 시작한다. 타일에 색을 칠하지 않는다.
- `.modal-surface` 모달. 가운데 대화상자는 `.modal-surface .modal-dialog`(좁은 폭, 안에서 스크롤)에 `.modal-inner`(안쪽 여백)와 `.modal-actions`(오른쪽 정렬 버튼 줄)을 쓴다.
- `.channel-avatar` 채널 프로필 원(없으면 이니셜). `--hue`를 주고, 크기는 `--avatar-size`, 글자는 `--avatar-font`로 바꾼다. 이미지(`<img>`)는 안에 넣으면 꽉 채운다.
- `.material` 반투명 막
- `.muted` `.small` `.tnum`(고정폭 숫자), `sr-only`(Tailwind 유틸리티)
- `ThemePicker.svelte`: 테마 선택(자동·라이트·다크). 미리보기마다 `color-scheme`을 고정해 같은 토큰으로 그 모드의 작은 화면을 그린다.
- `ThresholdSheet.svelte`: 설정의 기준값 조정 대화상자(제목 "<분류> 기준값", 그 아래 값이 재는 것). 설정 목록에는 슬라이더를 두지 않는다(스크롤하다 값이 바뀐다). 숫자 입력(슬라이더보다 넓은 범위), `Slider`, 화살표 아이콘으로 방향별 효과, 해당 채널 수를 담은 `--surface-2` 채운 카드를 보여 주고 `저장`해야 반영한다. 범위·방향·햅틱 간격은 `lib/threshold-fields.ts`.
- `Slider.svelte`: 두꺼운 슬라이더(iOS 제어 센터). 누른 곳으로 값이 뛰지 않고 끈 만큼 움직인다(4px 넘게 움직여야 시작). 위의 아래 삼각형이 기본값을 가리키고, 라벨을 누르면 기본값으로 돌아간다. 기본값 근처 8px에서 달라붙고, 양 끝을 넘기면 러버밴드로 늘어났다 스프링으로 돌아온다. 진동 설정이 켜져 있으면 끝·기본값·`detent` 배수에서 짧게 진동한다. 키보드는 화살표·PageUp/Down·Home/End.
- `plan/Segmented.svelte`: 세그먼트 컨트롤(radiogroup). 선택 표시가 스프링으로 미끄러진다. 결정 선택이면 `tone`으로 선택된 글자만 결정 색
- `lib/spring-value.svelte.ts`: 선택에 따라 바뀌는 값(막대 비율, 카운터, 세그먼트 위치)을 스프링으로 잇는 반응형 숫자
- `Header.svelte`: `title`, `subtitle`, `back`(있으면 왼쪽 위 뒤로 버튼), `backLabel`

## 차트

데이터를 보여 주는 차트는 [LayerChart](https://layerchart.com) 2로 그린다. 직접 `<svg>`를 쓰거나 `div`를 늘여 막대를 만들지 않는다. 축·스케일·크기 맞춤을 컴포넌트마다 다시 짜지 않고, 새 차트도 같은 방식으로 읽히게 하려는 것이다. `tests/charts.test.ts`가 아래 허용 목록 밖에서 `<svg>`를 쓰면 실패시킨다.

- **가져오기**: 컴포넌트는 `layerchart/svg`(SVG 전용이라 번들이 작다), HTML 겹침 글자는 `layerchart/html`의 `Html`, 스케일은 `d3-scale`(`scaleBand` 등)에서 가져온다. `layerchart` 기본 진입점과 Canvas 레이어는 쓰지 않는다.
- **구조**: 높이를 CSS로 정한 감싸개(`div`) 안에 `<Chart>`를 둔다(차트는 감싸개를 채운다). 표식은 `<Layer role="img" aria-label={…}>` 안에 두고, `aria-label`에는 차트가 말하는 내용을 문장으로 쓴다. 축 글자가 필요하면 `padding={{ bottom: 'auto' }}`처럼 `'auto'`로 자리를 맞춘다. 스케일·`context.width` 같은 값이 필요하면 `{#snippet children({ context })}`로 받는다.
- **표식**: 막대는 `Bar`(쌓을 때는 `y={[시작, 끝]}`), 칸은 `Rect`, 기준선·눈금·안내선은 `Rule`, 눈금 글자는 `Axis`(`tickMarks={false}`). 표식마다 처리기가 필요하면 `{#each}`로 직접 돌린다. 아주 작은 값도 보이게 하려면 접근자에서 최소 높이(2px에 해당하는 값)로 올린다(`Sparkline.svelte`의 `MIN_BAR`).
- **모양**: 표식에 `class`를 주고 컴포넌트 `<style>`에서 `.감싸개 :global(.class)`로 칠한다. 색은 토큰(`--accent`, `--short`·`--long`, `--muted`, `--border`, `--surface-2`)만 쓰고 `fill="#…"` 같은 색 값을 넘기지 않는다. 눈금 글자는 `tickLabelProps={{ class }}`로 `--text-2xs`·`--muted`에 맞춘다(LayerChart 기본 10px를 덮는다). 반경은 CSS `rx: var(--radius-2xs)`로 주고, `Bar`의 `radius` 숫자를 써야 할 때는 `3`(= `--radius-2xs`)만 쓴다. 클래스 이름은 Tailwind 유틸리티와 겹치지 않게 접두어를 붙인다(`tl-`, `ins-`, `spark-`).
- **누르기**: 가는 막대는 누르기 어렵다. 위에 투명한 전체 높이 막대를 하나 더 두고 거기에 `onpointerenter`·`onclick`을 단다(`Insights.svelte` 월별 막대). 고른 값은 차트 아래 `aria-live` 글자로 보여 준다. 차트 위에 떠 있는 툴팁은 쓰지 않는다(터치에서 손가락에 가린다).
- **예외**(LayerChart를 쓰지 않는 것): 한 값의 비율만 보여 주는 막대(순위의 `.meter`, `FormatSplit`의 숏폼·롱폼 비율, 정리 방식과 결과 화면 두 더미(`result/Piles`)의 비율 막대, 진행 막대)는 CSS 너비로 둔다. 실제 데이터가 아닌 설명 그림(`onboarding/GuideArt`, `plan/CriteriaArt`, `unsub/UnsubArt`, 홈 타일 그림)과 아이콘(`Icon.svelte`)은 차트가 아니다. 허용 목록을 늘릴 때는 이 목록과 테스트를 같이 고친다.

## 홈 bento

파일을 불러온 사용자의 홈(`Summary.svelte`)만 크기가 다른 타일 격자(bento)로 만든다. 다른 화면에는 쓰지 않는다. 기능 배치는 [PATTERNS.md](PATTERNS.md).

- 타일 하나가 기능 하나로 들어가는 입구이고, 타일 전체가 버튼이다. 타일 안에 따로 `Button`을 두지 않는다(카드처럼 보이게 된다). "구독 정리"는 제목(`h2`)을 지키려고 `<section>`으로 두고, 맨 아래 줄 오른쪽의 "시작하기 ›"를 버튼으로 만든 뒤 `::after`로 누르는 영역을 타일 전체로 넓힌다(`.tile-action`). 다른 타일은 `<button>` 그 자체다.
- 크기로 중요도를 나타낸다. 주 기능은 크게(휴대폰 가로 전체, 넓은 화면 2×2), 나머지는 1칸이나 가로 2칸. 같은 크기 타일을 줄지어 놓지 않는다.
- 기능마다 바탕색이 있다: 구독 정리는 붉은 기, 내 시청 통계는 파란 기, 다른 사람과 비교는 보라 기(`--tile-*`). 아주 옅은 단색만 쓰고 그라데이션은 쓰지 않는다. 테두리는 그림 색(`--tile-*-ink`)을 조금 섞은 hairline, 그림자는 `--shadow-xs`. 누를 수 있는 타일(`.tappable`)은 바탕을 더 진하게 한다. 누르는 순간 그림 색을 14% 섞은 바탕과 `scale(0.98)`로 바로 바뀌고, 놓으면 160ms `--ease-out`으로 돌아온다. 마우스가 올라가면(hover 가능한 기기만) 7% 섞는다. 새 기능 타일은 `app.css`에 `--tile-<이름>`과 `--tile-<이름>-ink`를 라이트·다크로 더한다.
- 타일 안: 제목(굵게) + 짧은 설명 한 줄 + 그 기능이 하는 일을 보여 주는 작은 그림 하나. 그림은 장식이라 `aria-hidden`이고 실제 데이터가 아니다(홈에서 시청 기록 전체를 읽지 않으려고). 숫자 타일(라벨·값·부연)은 만들지 않는다(하지 않는 것 3).
- 그림은 천천히 반복해서 움직인다(설명 목적). CSS keyframes로 `transform`·`opacity`만 움직이고, 한 주기 대부분은 멈춰 있다. 구독 정리는 작은 카드 네 장이 번갈아 오른쪽(유지)·왼쪽(구독 취소)으로 넘어간다(9.6초 주기). 카드는 가는 쪽으로 살짝 기울며 떠오르고(방향 암시, 이때 유지·구독 취소 표시가 튀어나온다), 놓인 속도 그대로 일정하게 날아가며 끝에서 사라지고, 그동안 아래 카드가 올라온다. 내 시청 통계는 히트맵 칸이 왼쪽 열부터 차례로 채워진 뒤 가장 많이 본 칸에 테두리가 내려앉고(7초), 비교는 다른 사람을 뜻하는 점이 하나씩 떨어져 종 모양으로 쌓이고 평균 점선이 선 뒤 진한 '나' 점이 평균 오른쪽에 떨어진다(8초). 점마다 지연이 달라도 루프가 이어지도록 점은 다 같이 사라지고, 보이지 않는 동안 제자리로 돌아간다. 화면 밖이거나 탭이 숨으면 멈추고(`pauseWhenHidden`), 움직임 줄이기면 정지 그림이다.
- 타일 글자와 여백은 모든 타일이 같다: 안쪽 여백은 휴대폰 16px, 넓은 화면 20px(제목 왼쪽 끝이 맞는다). 제목(`.tile-title`)은 `--text-lg` 650 `--tracking-snug`, 그 아래 설명(`.tile-desc`)은 `muted small` 한두 줄이다. 주 기능 타일만 제목이 한 단계 크다(`.lead`: `--text-xl` `--tracking-tight`). 한국어는 단어 중간에서 줄을 바꾸지 않는다(`word-break: keep-all`).
- 구독 정리 타일에는 제목 "구독 정리"와 설명, 카드 그림, 맨 아래 상태 줄만 둔다. 구독·시청 개수, 기간, 분류별 개수는 보여 주지 않는다(분류는 정리 방식 화면 `#plan`에서 본다). 상태 줄은 위젯처럼 숫자를 크게(`--text-3xl` 700, 비례 숫자) 두고 나머지 말은 작고 옅게 붙인다. 오른쪽은 버튼이다. 시작 전에는 "**40**개 구독이 기다려요"와 "시작하기 ›", 시작했으면 "**13** / 40 완료"와 "이어하기 ›"다. 그 아래 진행 막대(6px, 양 끝 둥글게)는 두 상태 모두 두고(시작 전에는 빈 막대), 홈을 열 때 한 번 0에서 채워진다(900ms `--ease-out`, `clip-path`라 둥근 끝이 찌그러지지 않는다). 숫자 강조는 카탈로그의 완성된 문장에서 첫 숫자를 찾아 나눈다. 뒤쪽 카드가 아래로 내려오는 만큼(최대 21%) 카드 묶음의 아래 여백을 비율(18%)로 둬서 상태 줄에 겹치지 않게 한다. "결과 보기"는 타일 아래 리스트의 행이다(시작한 뒤에만).
- 아직 없는 기능도 다른 타일과 똑같이 누를 수 있는 타일로 두고(배지 없음), 누르면 "준비 중이에요" 대화상자(`.modal-dialog`, `확인` 하나)를 띄운다.
- 홈에서 부수적인 이동(불러오기, 설정, 개인정보)은 타일 아래 `.list`에 둔다.

## 하지 않는 것 (AI가 만든 티가 나는 요소)

1. 왼쪽 변에만 색을 칠한 박스, 경고가 아닌 내용을 색 배경 박스에 담기(홈 bento 타일의 옅은 바탕은 예외)
2. 이모지를 아이콘으로 쓰기(🔒 등). 아이콘은 선 굵기가 같은 인라인 SVG(1.75~2px, `currentColor`)로 통일한다. ✓ ✕ 같은 글자 기호도 아이콘 자리에는 쓰지 않는다.
3. 모든 것을 그림자 진 둥근 카드에 담기, 카드 안의 카드, 라벨·값·부연 세 줄짜리 타일을 격자로 늘어놓기(홈 bento는 기능 입구라 예외, 위 "홈 bento")
4. 알약 모양(999px) 버튼, 같은 무게의 버튼을 세로로 여러 개 쌓기. 주 동작은 하나만 `Button`(default), 나머지는 리스트 행이나 보조 버튼으로.
5. 배지·칩을 두세 개씩 붙이기. 한 곳에 하나.
6. 그라데이션, 빛나는 효과, 색 그림자. 예외는 하나: 고정 높이 카드에서 내용이 넘칠 때 아래 모서리를 면 색으로 흐리는 것(`Card.svelte`), 흐르는 아바타 띠의 양 끝을 마스크로 흐리는 것(`AvatarRail.svelte`, 일괄 구독 취소 진행의 `unsub/RunRail.svelte`)
7. 굳이 없어도 되는 설명 문장, "자세히 보기 · " 같은 머리말, 같은 안내 반복
8. 채도 높은 무지개 아바타. 글자 아바타는 채도를 낮춘다.
9. 숫자마다 의미 색 칠하기. 색은 행동과 직접 이어질 때만. 예외: 덱 카드의 통계 칸은 유지 근거면 초록, 구독 취소 근거면 빨강으로 값을 칠하고 라벨 옆에 +/− 기호를 함께 둔다(색에만 기대지 않기). 중립인 칸은 칠하지 않는다.
10. 무엇이든 가운데 정렬하기. 본문과 목록은 왼쪽 정렬.

## 글자

- 글꼴은 Pretendard(번들). 큰 글자는 자간을 좁히고(h1 −0.025em), 본문은 0, 작은 글자는 살짝 넓힌다.
- 큰 글자는 행간을 좁게(1.15), 본문은 1.5.
- 위계는 크기만이 아니라 굵기·크기·행간을 함께 써서 만든다. 숫자는 `.tnum`.
- 한국어 문체(흐름 문구는 해요체, 보조 문구는 종결 어미 없는 짧은 설명이나 합니다체)는 아케이드와 같다. [DESIGN.md](DESIGN.md) "문구"를 따른다.
- 영어 문구는 한국어보다 1.3~1.5배쯤 길다. 글자가 든 요소에 고정 폭을 주지 말고 줄바꿈이나 유연한 배치를 쓴다. 새 화면은 영어로도 360px 폭에서 넘치지 않는지 본다.

## 움직임

- 누르는 순간(pointer-down) 바로 반응한다. `:active`에 전환 없이 즉시 적용.
- 손가락으로 끄는 것은 1:1로 따라가고, 잡은 위치를 지킨다.
- 제스처가 끝나면 스프링으로 이어 간다(`src/lib/spring.ts`). 손가락 속도를 그대로 넘기고, 속도로 도착 지점을 투영해 결정한다. 언제든 다시 잡을 수 있어야 하고, 현재 화면 위치에서 출발한다.
- 기본 스프링은 감쇠비 1.0(튀지 않음). 던진 동작 뒤에만 0.8 정도로 살짝 튄다.
- 들어온 길로 나간다. 메뉴·시트는 누른 자리에서 나온다.
- `prefers-reduced-motion`이면 미끄러짐·스프링 대신 짧은 페이드. `prefers-reduced-transparency`면 반투명 막을 불투명하게.
