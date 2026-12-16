<script lang="ts">
  /**
   * Schematic, looping illustrations of Google Takeout on a phone, one per guide step. Neutral
   * mock screens (no logos, not pixel copies) where a tap indicator moves to the control that
   * matters and taps it. Inline SVG scales with the frame, so the indicator always lands on its
   * target. CSS keyframes on transform and opacity only; paused when hidden; a still frame with
   * the target marked when `playing` is false (inactive page, reduced motion).
   */
  import type { GuideStep } from '../../lib/onboarding'
  import { pauseWhenHidden } from './motion.svelte'
  import { locale, t } from '../../lib/i18n.svelte'

  let { step, playing = true }: { step: GuideStep; playing?: boolean } = $props()

  /** Checkbox tick inside a 14px box whose top-left is (x, y). */
  const tick = (x: number, y: number) => `M${x + 3.5} ${y + 7.2}l2.6 2.6 4.6-5.2`

  /** English labels run longer than Korean; these spots get wider boxes or a fitted length. */
  const en = $derived(locale() === 'en')
  const CHOOSE = ['art.subscriptions', 'art.watchHistory', 'art.videos', 'art.playlists'] as const

  /**
   * Chip labels' measured widths in Pretendard (ko 10px, en 9.5px), pinned with textLength so a
   * fallback font can't overflow the chip. A chip is 22 (padding + icon) + label + 9 wide.
   */
  const W = $derived(
    en
      ? { formats: 70, json: 55, all: 102, two: 71, size: 9.5 }
      : { formats: 37, json: 46, all: 116, two: 63, size: 10 },
  )
  const chipW = (label: number) => label + 31
  /** Second chip's x: after the first one and a 4px gap. */
  const chip2X = $derived(42 + chipW(W.formats) + 4)
</script>

{#snippet checkbox(x: number, y: number, cls: string)}
  <rect class="box" {x} {y} width="14" height="14" rx="3.5" />
  <g class="on {cls}">
    <rect {x} {y} width="14" height="14" rx="3.5" />
    <path d={tick(x, y)} />
  </g>
{/snippet}

<!-- One of the YouTube row's outlined pill chips, 24px tall from y=54, with Takeout's icon. -->
{#snippet chip(x: number, label: string, width: number, icon: 'file' | 'list')}
  <rect class="chip-btn" {x} y="54" width={chipW(width)} height="24" rx="12" />
  {#if icon === 'file'}
    <path class="chip-file" d="M{x + 9} 60.5h5.5l3.5 3.5v7.5h-9z" />
    <path class="chip-fold" d="M{x + 14.5} 60.5v3.5h3.5" />
  {:else}
    <g class="chip-list">
      {#each [62.5, 66, 69.5] as y (y)}
        <circle cx={x + 9.5} cy={y} r="1" />
        <path d="M{x + 12.5} {y}h6" />
      {/each}
    </g>
  {/if}
  <text
    class="link"
    x={x + 22}
    y="70"
    font-size={W.size}
    font-weight="500"
    textLength={width}
    lengthAdjust="spacingAndGlyphs"
  >
    {label}
  </text>
{/snippet}

<!-- The YouTube row in 포함할 데이터 선택, above two dimmed rows; the chips go in between. -->
{#snippet product()}
  {@render checkbox(42, 30, '')}
  <text class="fg" x="64" y="41" font-size="11.5" font-weight="600">
    {t('art.youtube')}
  </text>
  <g class="dim">
    <line class="hair" x1="42" x2="278" y1="94" y2="94" />
    <rect class="box" x="42" y="106" width="14" height="14" rx="3.5" />
    <rect class="ph" x="64" y="109" width="96" height="8" rx="4" />
    <line class="hair" x1="42" x2="278" y1="134" y2="134" />
    <rect class="box" x="42" y="146" width="14" height="14" rx="3.5" />
    <rect class="ph" x="64" y="149" width="128" height="8" rx="4" />
  </g>
{/snippet}

{#snippet finger(cls: string)}
  <g class="tap {cls}">
    <circle class="tap-ring" r="13" />
    <circle class="dot" r="11" />
  </g>
{/snippet}

<div class="frame" class:still={!playing} data-step={step} {@attach pauseWhenHidden}>
  <svg class="art" viewBox="0 0 320 224" aria-hidden="true" focusable="false">
    <!-- A phone screen whose bottom runs off the frame -->
    <rect class="scr" x="28" y="14" width="264" height="240" rx="16" />

    {#if step === 'open'}
      <rect class="ph" x="42" y="26" width="236" height="22" rx="11" />
      <text class="mut" x="56" y="41" font-size="10">takeout.google.com</text>
      <text class="fg" x="42" y="76" font-size="14" font-weight="700">{t('art.newExport')}</text>
      <circle class="avatar" cx="262" cy="71" r="10" />
      <circle class="mark open-acct" cx="262" cy="71" r="15" />
      <text class="mut" x="42" y="95" font-size="10">{t('art.selectData')}</text>
      <line class="hair" x1="42" x2="278" y1="108" y2="108" />
      <rect class="mark-box open-row" x="36" y="112" width="248" height="30" rx="8" />
      {@render checkbox(46, 120, 'lit')}
      <text class="fg" x="70" y="131" font-size="11.5" font-weight="600">
        {t('art.youtube')}
      </text>
      <line class="hair" x1="42" x2="278" y1="146" y2="146" />
      <g class="dim">
        <rect class="box" x="46" y="156" width="14" height="14" rx="3.5" />
        <rect class="ph" x="70" y="159" width="112" height="8" rx="4" />
        <line class="hair" x1="42" x2="278" y1="182" y2="182" />
        <rect class="box" x="46" y="192" width="14" height="14" rx="3.5" />
        <rect class="ph" x="70" y="195" width="84" height="8" rx="4" />
      </g>
      {@render finger('tap-open')}
    {:else if step === 'choose'}
      {@render product()}
      {@render chip(42, t('art.multipleFormats'), W.formats, 'file')}
      <g class="press choose-chip">
        <g class="choose-all">{@render chip(chip2X, t('art.allData'), W.all, 'list')}</g>
        <g class="choose-two">{@render chip(chip2X, t('art.twoTypes'), W.two, 'list')}</g>
      </g>
      <g class="sheet choose-sheet">
        <rect class="scrim" x="28" y="14" width="264" height="240" rx="16" />
        <rect class="dialog" x="36" y="20" width="248" height="200" rx="12" />
        <text class="fg" x="50" y="41" font-size="12.5" font-weight="700">
          {t('art.contentOptions')}
        </text>
        <text class="mut" x="50" y="56" font-size="9.5">{t('art.youtube')}</text>
        <text class="link choose-clear" x="50" y="77" font-size="10.5" font-weight="600">
          {t('art.deselectAll')}
        </text>
        {#each CHOOSE as label, i (label)}
          {@const y = 86 + i * 23}
          {@render checkbox(50, y + 4, i === 0 ? 'keep' : i === 1 ? 'keep2' : 'drop')}
          <text class="fg" x="72" y={y + 15} font-size="11" font-weight={i < 2 ? 600 : 400}>
            {t(label)}
          </text>
        {/each}
        <text class="link" x="210" y="205" font-size="11" font-weight="600" text-anchor="end">
          {t('art.cancel')}
        </text>
        <g class="press choose-ok">
          <rect class="btn" x="222" y="190" width="50" height="22" rx="6" />
          <text class="btn-label" x="247" y="205" font-size="11" text-anchor="middle">
            {t('art.ok')}
          </text>
        </g>
      </g>
      {@render finger('tap-choose')}
    {:else if step === 'format'}
      {@render product()}
      <g class="format-multi">{@render chip(42, t('art.multipleFormats'), W.formats, 'file')}</g>
      <g class="format-json-chip">{@render chip(42, t('art.jsonFormat'), W.json, 'file')}</g>
      <g class="format-shift" style:--shift="{W.json - W.formats}px">
        {@render chip(chip2X, t('art.twoTypes'), W.two, 'list')}
      </g>
      <g class="sheet format-sheet">
        <rect class="scrim" x="28" y="14" width="264" height="240" rx="16" />
        <rect class="dialog" x="48" y="92" width="224" height="122" rx="12" />
        <text class="fg" x="64" y="116" font-size="12" font-weight="700">
          {t('art.multipleFormats')}
        </text>
        <text class="fg" x="64" y="147" font-size="11">{t('art.history')}</text>
        <rect class="select" x="166" y="132" width="90" height="22" rx="6" />
        <text class="fg format-html" x="176" y="147" font-size="10.5">HTML</text>
        <text class="fg format-json" x="176" y="147" font-size="10.5" font-weight="600">JSON</text>
        <path class="caret" d="M238 141l4 4 4-4" />
        <g class="press format-ok">
          <rect class="btn" x="214" y="180" width="42" height="22" rx="6" />
          <text class="btn-label" x="235" y="195" font-size="11" text-anchor="middle">
            {t('art.ok')}
          </text>
        </g>
      </g>
      {@render finger('tap-format')}
    {:else if step === 'create'}
      <text class="mut" x="42" y="38" font-size="9.5">{t('art.destination')}</text>
      <text class="fg" x="42" y="54" font-size="11">{t('art.sendLink')}</text>
      <text class="mut" x="42" y="78" font-size="9.5">{t('art.frequency')}</text>
      <circle class="radio" cx="49" cy="93" r="6" />
      <circle class="radio-on" cx="49" cy="93" r="3" />
      <text class="fg" x="62" y="97" font-size="11" font-weight="600">{t('art.exportOnce')}</text>
      <circle class="radio" cx="49" cy="113" r="6" />
      <text class="mut" x="62" y="117" font-size="11">{t('art.everyTwoMonths')}</text>
      <text class="mut" x="42" y="142" font-size="9.5">{t('art.fileType')}</text>
      <rect class="select" x="42" y="150" width="62" height="22" rx="6" />
      <text class="fg" x="52" y="165" font-size="10.5" font-weight="600">.zip</text>
      <path class="caret" d="M88 159l4 4 4-4" />
      <rect class="select" x="110" y="150" width="62" height="22" rx="6" />
      <text class="fg" x="120" y="165" font-size="10.5">2GB</text>
      <path class="caret" d="M156 159l4 4 4-4" />
      <g class="press create-go">
        <rect class="btn create-btn" x="160" y="188" width="118" height="26" rx="6" />
        <text class="btn-label create-label" x="219" y="205" font-size="11" text-anchor="middle">
          {t('art.createExport')}
        </text>
        <rect class="chip-btn create-busy" x="160" y="188" width="118" height="26" rx="6" />
        <text class="mut create-busy" x="219" y="205" font-size="10.5" text-anchor="middle">
          {t('art.inProgress')}
        </text>
      </g>
      {@render finger('tap-create')}
    {:else}
      <g class="email-inbox">
        <text class="fg" x="42" y="42" font-size="13" font-weight="700">{t('art.inbox')}</text>
        <g class="email-new">
          <rect class="mark-box lit-row" x="34" y="54" width="252" height="40" rx="8" />
          <circle class="avatar" cx="54" cy="74" r="10" />
          <text class="fg" x="72" y="70" font-size="10.5" font-weight="700">Google</text>
          <text class="fg" x="72" y="85" font-size="9.5">{t('art.ready')}</text>
        </g>
        <g class="dim email-rest">
          {#each [0, 1, 2] as i (i)}
            {@const y = 104 + i * 40}
            <line class="hair" x1="42" x2="278" y1={y - 4} y2={y - 4} />
            <circle class="ph" cx="54" cy={y + 16} r="10" />
            <rect class="ph" x="72" y={y + 6} width={70 + i * 18} height="7" rx="3.5" />
            <rect class="ph" x="72" y={y + 19} width={150 - i * 22} height="7" rx="3.5" />
          {/each}
        </g>
      </g>
      <g class="email-open">
        <rect class="scr-fill" x="29" y="15" width="262" height="238" rx="15" />
        <text
          class="fg"
          x="42"
          y="44"
          font-size={en ? 11 : 12}
          font-weight="700"
          textLength={en ? 226 : undefined}
          lengthAdjust="spacingAndGlyphs"
        >
          {t('art.ready')}
        </text>
        <rect class="ph" x="42" y="62" width="220" height="7" rx="3.5" />
        <rect class="ph" x="42" y="76" width="188" height="7" rx="3.5" />
        <rect class="ph" x="42" y="90" width="204" height="7" rx="3.5" />
        <g class="press email-btn">
          <rect class="btn" x="66" y="110" width="188" height="26" rx="6" />
          <text class="btn-label" x="160" y="127" font-size="11" text-anchor="middle">
            {t('art.manageRequests')}
          </text>
        </g>
        <rect class="ph" x="42" y="154" width="228" height="7" rx="3.5" />
        <rect class="ph" x="42" y="168" width="172" height="7" rx="3.5" />
      </g>
      <!-- The button in the mail opens Takeout's page for the finished export: 다운로드 there. -->
      <g class="takeout-page">
        <rect class="scr-fill" x="29" y="15" width="262" height="238" rx="15" />
        <path class="back" d="M50 34l-5 5 5 5m-5-5h12" />
        <text class="fg" x="66" y="43" font-size="12" font-weight="700">{t('art.youtube')}</text>
        <text class="fg" x="42" y="74" font-size="12" font-weight="700">{t('art.done')}</text>
        <rect class="ph" x="42" y="84" width="212" height="7" rx="3.5" />
        <rect class="ph" x="42" y="97" width="120" height="7" rx="3.5" />
        <line class="hair" x1="42" x2="278" y1="116" y2="116" />
        <rect class="ph" x="42" y="128" width="104" height="7" rx="3.5" />
        <rect class="ph" x="42" y="142" width="176" height="7" rx="3.5" />
        <g class="press takeout-dl">
          <rect class="chip-btn" x="190" y="158" width="88" height="26" rx="13" />
          <path class="dl-link" d="M206 164v9m-3.5-3.5 3.5 3.5 3.5-3.5m-7 7h7" />
          <text class="link" x="217" y="175" font-size="11" font-weight="600">
            {t('art.download')}
          </text>
        </g>
        <g class="email-done">
          <rect class="dialog" x="36" y="190" width="248" height="30" rx="9" />
          <path class="dl" d="M52 197v8m-3.5-3.5 3.5 3.5 3.5-3.5m-7 6h7" />
          <text class="fg" x="66" y="202" font-size="9.5" font-weight="600">takeout-….zip</text>
          <text class="mut" x="66" y="214" font-size="8.5">{t('art.downloaded')}</text>
        </g>
      </g>
      {@render finger('tap-email')}
    {/if}
  </svg>
</div>

<style>
  .frame {
    position: relative;
    overflow: hidden;
    border: 2px solid var(--line);
    border-radius: var(--radius-2xl);
    background: var(--tint);
  }
  .art {
    display: block;
    width: 100%;
    height: auto;
    font-family: inherit;
  }
  .art text {
    font-family: inherit;
    letter-spacing: var(--tracking-normal);
  }

  /* ---- palette (tokens only) ---- */
  .scr,
  .scr-fill {
    fill: var(--surface);
  }
  .scr {
    stroke: var(--line);
    stroke-width: 2;
  }
  .fg {
    fill: var(--fg);
  }
  .mut {
    fill: var(--muted);
  }
  .link {
    fill: var(--accent);
  }
  .ph {
    fill: var(--line);
  }
  .hair {
    stroke: var(--line);
    stroke-width: 1.5;
  }
  .avatar {
    fill: var(--border-strong);
  }
  .dim {
    opacity: 0.6;
  }
  .box,
  .radio,
  .select,
  .chip-btn {
    fill: var(--surface);
    stroke: var(--border-strong);
    stroke-width: 1.5;
  }
  .on rect,
  .radio-on {
    fill: var(--accent);
  }
  .on path,
  .dl,
  .dl-link,
  .back,
  .caret {
    fill: none;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .on path {
    stroke: var(--accent-fg);
  }
  .caret,
  .dl {
    stroke: var(--muted);
  }
  .dl,
  .back {
    stroke: var(--fg);
  }
  .dl-link {
    stroke: var(--accent);
  }
  .btn,
  .chip-file,
  .chip-list circle {
    fill: var(--accent);
  }
  .chip-fold {
    fill: none;
    stroke: var(--surface);
    stroke-width: 1;
    stroke-linejoin: round;
  }
  .chip-list path {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.4;
    stroke-linecap: round;
  }
  .btn-label {
    fill: var(--accent-fg);
    font-weight: 600;
  }
  .scrim {
    fill: var(--scrim);
  }
  .dialog {
    fill: var(--surface);
    stroke: var(--line);
    stroke-width: 1.5;
  }
  /* Marks drawn around the thing to look at */
  .mark,
  .mark-box {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.75;
    opacity: 0;
  }
  .mark-box.lit-row {
    fill: var(--blue-soft);
    stroke-width: 1.25;
    opacity: 1;
  }

  /* ---- the tap indicator: a dot that presses and leaves a ring ---- */
  .dot {
    fill: color-mix(in srgb, var(--accent) 24%, transparent);
    stroke: var(--accent);
    stroke-width: 2;
  }
  .tap-ring {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    opacity: 0;
  }
  .tap {
    opacity: 0;
  }
  .press,
  .dot,
  .tap-ring {
    transform-box: fill-box;
    transform-origin: center;
  }

  /* Shared loop length and curves */
  .frame {
    --loop: 7.5s;
    --move: cubic-bezier(0.77, 0, 0.175, 1);
  }
  /* Five taps instead of four: a longer loop keeps the same 1.35s between taps. */
  .frame[data-step='choose'] {
    --loop: 9s;
  }
  /* Three screens (inbox, mail, Takeout) need room to read each one before the next tap. */
  .frame[data-step='email'] {
    --loop: 10s;
  }
  .tap,
  .dot,
  .tap-ring,
  .on,
  .mark,
  .mark-box,
  .press,
  .sheet,
  .format-html,
  .format-json,
  .create-label,
  .create-btn,
  .create-busy,
  .email-new,
  .email-open,
  .email-done,
  .takeout-page,
  .choose-clear,
  .choose-all,
  .choose-two,
  .format-multi,
  .format-json-chip,
  .format-shift {
    animation-duration: var(--loop);
    animation-iteration-count: infinite;
    animation-timing-function: linear;
  }
  .frame:global([data-paused]) * {
    animation-play-state: paused;
  }

  /* Taps happen at the same moments in every step: 12%, 30%, 48%, 64%. Not every step uses all. */
  .dot {
    animation-name: press-dot;
  }
  .tap-ring {
    animation-name: press-ring;
  }
  @keyframes press-dot {
    0%,
    10.5%,
    13.5%,
    28.5%,
    31.5%,
    46.5%,
    49.5%,
    62.5%,
    65.5%,
    100% {
      transform: scale(1);
    }
    12%,
    30%,
    48%,
    64% {
      transform: scale(0.72);
    }
  }
  @keyframes press-ring {
    0%,
    11.9%,
    19%,
    29.9%,
    37%,
    47.9%,
    55%,
    63.9%,
    71%,
    100% {
      opacity: 0;
      transform: scale(0.8);
    }
    12%,
    30%,
    48%,
    64% {
      opacity: 0.8;
      transform: scale(0.8);
    }
    18.9%,
    36.9%,
    54.9%,
    70.9% {
      opacity: 0;
      transform: scale(2);
    }
  }
  /* A button under the finger dips with it. */
  @keyframes press-at-12 {
    0%,
    11%,
    14%,
    100% {
      transform: scale(1);
    }
    12% {
      transform: scale(0.94);
    }
  }
  @keyframes press-at-48 {
    0%,
    47%,
    50%,
    100% {
      transform: scale(1);
    }
    48% {
      transform: scale(0.94);
    }
  }

  /* ---- 1. open: tap the account, then point at the pre-selected YouTube row ---- */
  .tap-open {
    animation-name: tap-open;
  }
  @keyframes tap-open {
    0% {
      opacity: 0;
      transform: translate(300px, 230px);
      animation-timing-function: var(--move);
    }
    9%,
    30% {
      opacity: 1;
      transform: translate(262px, 71px);
      animation-timing-function: var(--move);
    }
    44%,
    78% {
      opacity: 1;
      transform: translate(53px, 127px);
    }
    86%,
    100% {
      opacity: 0;
      transform: translate(53px, 127px);
    }
  }
  .open-acct {
    animation-name: open-acct;
  }
  @keyframes open-acct {
    0%,
    12% {
      opacity: 0;
    }
    14%,
    36% {
      opacity: 1;
    }
    40%,
    100% {
      opacity: 0;
    }
  }
  .open-row {
    animation-name: open-row;
  }
  @keyframes open-row {
    0%,
    42% {
      opacity: 0;
    }
    46%,
    80% {
      opacity: 1;
    }
    86%,
    100% {
      opacity: 0;
    }
  }

  /*
   * ---- 2. choose: the 'all data' chip → 모두 선택 해제 → 구독정보 → 시청 기록 → 확인; the chip then
   * reads 유형 2개 선택됨. Its own five taps at 10%, 25%, 40%, 55%, 70% of a 9s loop (the first three
   * land at the same seconds as everyone else's 12%, 30%, 48%).
   */
  .frame[data-step='choose'] .dot {
    animation-name: press-dot-5;
  }
  .frame[data-step='choose'] .ring {
    animation-name: press-ring-5;
  }
  @keyframes press-dot-5 {
    0%,
    8.5%,
    11.5%,
    23.5%,
    26.5%,
    38.5%,
    41.5%,
    53.5%,
    56.5%,
    68.5%,
    71.5%,
    100% {
      transform: scale(1);
    }
    10%,
    25%,
    40%,
    55%,
    70% {
      transform: scale(0.72);
    }
  }
  @keyframes press-ring-5 {
    0%,
    9.9%,
    16%,
    24.9%,
    31%,
    39.9%,
    46%,
    54.9%,
    61%,
    69.9%,
    76%,
    100% {
      opacity: 0;
      transform: scale(0.8);
    }
    10%,
    25%,
    40%,
    55%,
    70% {
      opacity: 0.8;
      transform: scale(0.8);
    }
    15.9%,
    30.9%,
    45.9%,
    60.9%,
    75.9% {
      opacity: 0;
      transform: scale(2);
    }
  }
  .tap-choose {
    animation-name: tap-choose;
  }
  @keyframes tap-choose {
    0% {
      opacity: 0;
      transform: translate(300px, 230px);
      animation-timing-function: var(--move);
    }
    6.5%,
    11% {
      opacity: 1;
      transform: translate(200px, 66px);
      animation-timing-function: var(--move);
    }
    21.5%,
    26% {
      transform: translate(86px, 73px);
      animation-timing-function: var(--move);
    }
    36.5%,
    41% {
      transform: translate(57px, 97px);
      animation-timing-function: var(--move);
    }
    51.5%,
    56% {
      transform: translate(57px, 120px);
      animation-timing-function: var(--move);
    }
    66.5%,
    74% {
      opacity: 1;
      transform: translate(247px, 201px);
    }
    80%,
    100% {
      opacity: 0;
      transform: translate(247px, 201px);
    }
  }
  .choose-chip {
    animation-name: press-at-10;
  }
  @keyframes press-at-10 {
    0%,
    9%,
    12%,
    100% {
      transform: scale(1);
    }
    10% {
      transform: scale(0.94);
    }
  }
  .choose-sheet {
    animation-name: choose-sheet;
  }
  @keyframes choose-sheet {
    0%,
    10.5% {
      opacity: 0;
      transform: translateY(10px);
      animation-timing-function: var(--ease-out);
    }
    14%,
    71% {
      opacity: 1;
      transform: translateY(0);
      animation-timing-function: var(--ease-out);
    }
    75%,
    100% {
      opacity: 0;
      transform: translateY(6px);
    }
  }
  /* Back on the row, the chip shows the new selection until the loop starts over. */
  .choose-all {
    animation-name: choose-all;
  }
  .choose-two {
    animation-name: choose-two;
  }
  @keyframes choose-all {
    0%,
    72% {
      opacity: 1;
    }
    74%,
    93% {
      opacity: 0;
    }
    97%,
    100% {
      opacity: 1;
    }
  }
  @keyframes choose-two {
    0%,
    72% {
      opacity: 0;
    }
    74%,
    93% {
      opacity: 1;
    }
    97%,
    100% {
      opacity: 0;
    }
  }
  .choose-clear {
    animation-name: dim-at-25;
  }
  @keyframes dim-at-25 {
    0%,
    24.5%,
    28%,
    100% {
      opacity: 1;
    }
    25% {
      opacity: 0.5;
    }
  }
  .on.keep {
    animation-name: keep-ticks;
  }
  .on.keep2 {
    animation-name: keep-ticks-2;
  }
  .on.drop {
    animation-name: drop-ticks;
  }
  /* All on until 모두 선택 해제 (25%); 구독정보 back on at 40%, 시청 기록 at 55%. */
  @keyframes keep-ticks {
    0%,
    24.9% {
      opacity: 1;
    }
    25.4%,
    39.9% {
      opacity: 0;
    }
    40.4%,
    100% {
      opacity: 1;
    }
  }
  @keyframes keep-ticks-2 {
    0%,
    24.9% {
      opacity: 1;
    }
    25.4%,
    54.9% {
      opacity: 0;
    }
    55.4%,
    100% {
      opacity: 1;
    }
  }
  /* The rest stay off until the dialog has closed, then reset out of sight. */
  @keyframes drop-ticks {
    0%,
    24.9% {
      opacity: 1;
    }
    25.4%,
    88% {
      opacity: 0;
    }
    94%,
    100% {
      opacity: 1;
    }
  }
  @keyframes press-at-70 {
    0%,
    69%,
    72%,
    100% {
      transform: scale(1);
    }
    70% {
      transform: scale(0.94);
    }
  }
  .choose-ok {
    animation-name: press-at-70;
  }

  /* ---- 3. format: 여러 형식 → 기록 HTML → JSON → 확인; the chip then reads JSON 형식 ---- */
  .tap-format {
    animation-name: tap-format;
  }
  @keyframes tap-format {
    0% {
      opacity: 0;
      transform: translate(300px, 230px);
      animation-timing-function: var(--move);
    }
    8%,
    13% {
      opacity: 1;
      transform: translate(80px, 66px);
      animation-timing-function: var(--move);
    }
    26%,
    31% {
      transform: translate(211px, 143px);
      animation-timing-function: var(--move);
    }
    44%,
    52% {
      opacity: 1;
      transform: translate(235px, 191px);
    }
    60%,
    100% {
      opacity: 0;
      transform: translate(235px, 191px);
    }
  }
  .format-sheet {
    animation-name: format-sheet;
  }
  @keyframes format-sheet {
    0%,
    13% {
      opacity: 0;
      transform: translateY(10px);
      animation-timing-function: var(--ease-out);
    }
    17%,
    50% {
      opacity: 1;
      transform: translateY(0);
      animation-timing-function: var(--ease-out);
    }
    54%,
    100% {
      opacity: 0;
      transform: translateY(6px);
    }
  }
  .format-html {
    animation-name: format-html;
  }
  .format-json {
    animation-name: format-json;
  }
  @keyframes format-html {
    0%,
    30.5% {
      opacity: 1;
    }
    32%,
    100% {
      opacity: 0;
    }
  }
  @keyframes format-json {
    0%,
    30.5% {
      opacity: 0;
    }
    32%,
    100% {
      opacity: 1;
    }
  }
  .format-ok {
    animation-name: press-at-48;
  }
  /* After 확인 the first chip reads JSON 형식, and the second slides to stay 4px after it. */
  .format-multi {
    animation-name: format-multi;
  }
  .format-json-chip {
    animation-name: format-json-chip;
  }
  .format-shift {
    animation-name: format-shift;
  }
  @keyframes format-multi {
    0%,
    51% {
      opacity: 1;
    }
    54%,
    93% {
      opacity: 0;
    }
    97%,
    100% {
      opacity: 1;
    }
  }
  @keyframes format-json-chip {
    0%,
    51% {
      opacity: 0;
    }
    54%,
    93% {
      opacity: 1;
    }
    97%,
    100% {
      opacity: 0;
    }
  }
  @keyframes format-shift {
    0%,
    51% {
      transform: translateX(0);
      animation-timing-function: var(--ease-out);
    }
    54%,
    93% {
      transform: translateX(var(--shift));
      animation-timing-function: var(--ease-out);
    }
    97%,
    100% {
      transform: translateX(0);
    }
  }

  /* ---- 4. create: 한 번 내보내기, .zip, 내보내기 생성 ---- */
  .tap-create {
    animation-name: tap-create;
  }
  @keyframes tap-create {
    0% {
      opacity: 0;
      transform: translate(300px, 230px);
      animation-timing-function: var(--move);
    }
    8%,
    13% {
      opacity: 1;
      transform: translate(49px, 93px);
      animation-timing-function: var(--move);
    }
    26%,
    31% {
      transform: translate(70px, 161px);
      animation-timing-function: var(--move);
    }
    44%,
    70% {
      opacity: 1;
      transform: translate(219px, 201px);
    }
    78%,
    100% {
      opacity: 0;
      transform: translate(219px, 201px);
    }
  }
  .create-go {
    animation-name: press-at-48;
  }
  .create-btn,
  .create-label {
    animation-name: create-idle;
  }
  .create-busy {
    animation-name: create-busy;
  }
  @keyframes create-idle {
    0%,
    49% {
      opacity: 1;
    }
    51%,
    86% {
      opacity: 0;
    }
    92%,
    100% {
      opacity: 1;
    }
  }
  @keyframes create-busy {
    0%,
    49% {
      opacity: 0;
    }
    51%,
    86% {
      opacity: 1;
    }
    92%,
    100% {
      opacity: 0;
    }
  }

  /*
   * ---- 5. email: the mail arrives → open it → 'Google 테이크아웃 요청 관리' → Takeout's page for the
   * export → 다운로드 → the file lands. Its own three taps at 24%, 44%, 66% of a 10s loop.
   */
  .frame[data-step='email'] .dot {
    animation-name: press-dot-email;
  }
  .frame[data-step='email'] .ring {
    animation-name: press-ring-email;
  }
  @keyframes press-dot-email {
    0%,
    22.5%,
    25.5%,
    42.5%,
    45.5%,
    64.5%,
    67.5%,
    100% {
      transform: scale(1);
    }
    24%,
    44%,
    66% {
      transform: scale(0.72);
    }
  }
  @keyframes press-ring-email {
    0%,
    23.9%,
    30%,
    43.9%,
    50%,
    65.9%,
    72%,
    100% {
      opacity: 0;
      transform: scale(0.8);
    }
    24%,
    44%,
    66% {
      opacity: 0.8;
      transform: scale(0.8);
    }
    29.9%,
    49.9%,
    71.9% {
      opacity: 0;
      transform: scale(2);
    }
  }
  .tap-email {
    animation-name: tap-email;
  }
  @keyframes tap-email {
    0%,
    8% {
      opacity: 0;
      transform: translate(300px, 230px);
      animation-timing-function: var(--move);
    }
    20%,
    27% {
      opacity: 1;
      transform: translate(180px, 76px);
      animation-timing-function: var(--move);
    }
    39%,
    48% {
      transform: translate(160px, 123px);
      animation-timing-function: var(--move);
    }
    61%,
    80% {
      opacity: 1;
      transform: translate(234px, 171px);
    }
    86%,
    100% {
      opacity: 0;
      transform: translate(234px, 171px);
    }
  }
  .email-new {
    animation-name: email-new;
  }
  @keyframes email-new {
    0%,
    4% {
      opacity: 0;
      transform: translateY(-16px);
      animation-timing-function: var(--ease-out);
    }
    12%,
    100% {
      opacity: 1;
      transform: translateY(0);
    }
  }
  .email-open {
    animation-name: email-open;
  }
  @keyframes email-open {
    0%,
    25% {
      opacity: 0;
    }
    29%,
    90% {
      opacity: 1;
    }
    96%,
    100% {
      opacity: 0;
    }
  }
  .email-btn {
    animation-name: press-at-44;
  }
  @keyframes press-at-44 {
    0%,
    43%,
    46%,
    100% {
      transform: scale(1);
    }
    44% {
      transform: scale(0.94);
    }
  }
  /* Takeout opens like a new page: slides in from the right, over the mail. */
  .takeout-page {
    animation-name: takeout-page;
  }
  @keyframes takeout-page {
    0%,
    45% {
      opacity: 0;
      transform: translateX(28px);
      animation-timing-function: var(--ease-out);
    }
    50%,
    90% {
      opacity: 1;
      transform: translateX(0);
    }
    96%,
    100% {
      opacity: 0;
      transform: translateX(0);
    }
  }
  .takeout-dl {
    animation-name: press-at-66;
  }
  @keyframes press-at-66 {
    0%,
    65%,
    68%,
    100% {
      transform: scale(1);
    }
    66% {
      transform: scale(0.94);
    }
  }
  /* The browser's download notice rises from the bottom. */
  .email-done {
    animation-name: email-done;
  }
  @keyframes email-done {
    0%,
    67% {
      opacity: 0;
      transform: translateY(10px);
      animation-timing-function: var(--ease-out);
    }
    72%,
    100% {
      opacity: 1;
      transform: translateY(0);
    }
  }

  /*
   * Still frame (inactive page, reduced motion): no animation; the end state with the finger
   * resting on the control that matters and its ring showing.
   */
  .still * {
    animation: none;
  }
  .still .tap {
    opacity: 1;
  }
  .still .tap-ring {
    opacity: 0.45;
    transform: scale(1.45);
  }
  .still .tap-open {
    transform: translate(53px, 127px);
  }
  .still .open-row {
    opacity: 1;
  }
  .still .tap-choose {
    transform: translate(57px, 120px);
  }
  .still .on.drop,
  .still .choose-two,
  .still .format-json-chip {
    opacity: 0;
  }
  .still .tap-format {
    transform: translate(211px, 143px);
  }
  .still .format-html {
    opacity: 0;
  }
  .still .format-json {
    opacity: 1;
  }
  .still .tap-create {
    transform: translate(219px, 201px);
  }
  .still .create-busy {
    opacity: 0;
  }
  .still .tap-email {
    transform: translate(234px, 171px);
  }
  .still .email-done {
    opacity: 0;
  }

  /* Classic design */
  :global([data-design='classic']) .frame {
    border: 0;
    border-radius: var(--radius-xl);
  }
  :global([data-design='classic']) .scr,
  :global([data-design='classic']) .hair,
  :global([data-design='classic']) .dialog {
    stroke-width: 1;
  }
  :global([data-design='classic']) .ph {
    fill: var(--surface-2);
  }
  :global([data-design='classic']) .box,
  :global([data-design='classic']) .radio,
  :global([data-design='classic']) .select,
  :global([data-design='classic']) .chip-btn {
    stroke-width: 1.25;
  }
  :global([data-design='classic']) .mark-box.lit-row {
    fill: color-mix(in srgb, var(--accent) 7%, transparent);
  }
</style>
