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
  const CHOOSE = ['art.subscriptions', 'art.history', 'art.videos', 'art.playlists'] as const
</script>

{#snippet checkbox(x: number, y: number, cls: string)}
  <rect class="box" {x} {y} width="14" height="14" rx="3.5" />
  <g class="on {cls}">
    <rect {x} {y} width="14" height="14" rx="3.5" />
    <path d={tick(x, y)} />
  </g>
{/snippet}

{#snippet finger(cls: string)}
  <g class="tap {cls}">
    <circle class="ring" r="13" />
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
      <text class="fg" x="42" y="42" font-size="13" font-weight="700">
        {t('art.contentOptions')}
      </text>
      <text class="mut" x="42" y="58" font-size="10">{t('art.youtube')}</text>
      <text class="link choose-clear" x="42" y="82" font-size="10.5" font-weight="600">
        {t('art.deselectAll')}
      </text>
      {#each CHOOSE as label, i (label)}
        {@const y = 94 + i * 24}
        {@render checkbox(42, y + 4, i === 0 ? 'keep' : i === 1 ? 'keep2' : 'drop')}
        <text class="fg" x="66" y={y + 15} font-size="11" font-weight={i < 2 ? 600 : 400}>
          {t(label)}
        </text>
      {/each}
      <text class="link" x="209" y="207" font-size="11" font-weight="600" text-anchor="end">
        {t('art.cancel')}
      </text>
      <g class="press choose-ok">
        <rect class="btn" x="222" y="192" width="56" height="22" rx="6" />
        <text class="btn-label" x="250" y="207" font-size="11" text-anchor="middle">
          {t('art.ok')}
        </text>
      </g>
      {@render finger('tap-choose')}
    {:else if step === 'format'}
      {@render checkbox(42, 30, '')}
      <text class="fg" x="64" y="41" font-size="11.5" font-weight="600">
        {t('art.youtube')}
      </text>
      <rect class="chip-btn" x="64" y="54" width={en ? 86 : 70} height="24" rx="6" />
      <text
        class="link"
        x={en ? 107 : 99}
        y="70"
        font-size={en ? 9.5 : 10}
        text-anchor="middle"
        textLength={en ? 76 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {t('art.multipleFormats')}
      </text>
      <rect class="chip-btn" x={en ? 156 : 140} y="54" width={en ? 122 : 138} height="24" rx="6" />
      <text
        class="link"
        x={en ? 217 : 209}
        y="70"
        font-size={en ? 9.5 : 10}
        text-anchor="middle"
        textLength={en ? 112 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {t('art.allData')}
      </text>
      <g class="dim">
        <line class="hair" x1="42" x2="278" y1="94" y2="94" />
        <rect class="box" x="42" y="106" width="14" height="14" rx="3.5" />
        <rect class="ph" x="64" y="109" width="96" height="8" rx="4" />
        <line class="hair" x1="42" x2="278" y1="134" y2="134" />
        <rect class="box" x="42" y="146" width="14" height="14" rx="3.5" />
        <rect class="ph" x="64" y="149" width="128" height="8" rx="4" />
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
          <rect class="btn" x="42" y="110" width={en ? 116 : 96} height="26" rx="6" />
          <text class="btn-label" x={en ? 100 : 90} y="127" font-size="11" text-anchor="middle">
            {t('art.download')}
          </text>
        </g>
        <g class="email-done">
          <rect class="ph" x="42" y="176" width="236" height="34" rx="9" />
          <path class="dl" d="M58 186v10m-4-4 4 4 4-4m-8 7h8" />
          <text class="fg" x="74" y="191" font-size="10" font-weight="600">takeout-….zip</text>
          <text class="mut" x="74" y="204" font-size="9">{t('art.downloaded')}</text>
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
    border-radius: var(--radius-lg);
    background: var(--surface-2);
  }
  .art {
    display: block;
    width: 100%;
    height: auto;
    font-family: inherit;
  }
  .art text {
    font-family: inherit;
    letter-spacing: 0;
  }

  /* ---- palette (tokens only) ---- */
  .scr,
  .scr-fill {
    fill: var(--surface);
  }
  .scr {
    stroke: var(--border);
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
    fill: var(--surface-2);
  }
  .hair {
    stroke: var(--border);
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
    stroke-width: 1.25;
  }
  .on rect,
  .radio-on {
    fill: var(--accent);
  }
  .on path,
  .dl,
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
  .dl {
    stroke: var(--fg);
  }
  .btn {
    fill: var(--accent);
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
    stroke: var(--border);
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
    fill: color-mix(in srgb, var(--accent) 7%, transparent);
    stroke-width: 1.25;
    opacity: 1;
  }

  /* ---- the tap indicator: a dot that presses and leaves a ring ---- */
  .dot {
    fill: color-mix(in srgb, var(--accent) 24%, transparent);
    stroke: var(--accent);
    stroke-width: 2;
  }
  .ring {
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
  .ring {
    transform-box: fill-box;
    transform-origin: center;
  }

  /* Shared loop length and curves */
  .frame {
    --loop: 7.5s;
    --move: cubic-bezier(0.77, 0, 0.175, 1);
  }
  .tap,
  .dot,
  .ring,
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
  .choose-clear {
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
  .ring {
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
  @keyframes press-at-64 {
    0%,
    63%,
    66%,
    100% {
      transform: scale(1);
    }
    64% {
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

  /* ---- 2. choose: clear all, tick 구독정보 and 기록, confirm ---- */
  .tap-choose {
    animation-name: tap-choose;
  }
  @keyframes tap-choose {
    0% {
      opacity: 0;
      transform: translate(300px, 230px);
      animation-timing-function: var(--move);
    }
    8%,
    13% {
      opacity: 1;
      transform: translate(78px, 78px);
      animation-timing-function: var(--move);
    }
    26%,
    31% {
      transform: translate(49px, 105px);
      animation-timing-function: var(--move);
    }
    44%,
    49% {
      transform: translate(49px, 129px);
      animation-timing-function: var(--move);
    }
    60%,
    76% {
      opacity: 1;
      transform: translate(250px, 203px);
    }
    84%,
    100% {
      opacity: 0;
      transform: translate(250px, 203px);
    }
  }
  .choose-clear {
    animation-name: dim-at-12;
  }
  @keyframes dim-at-12 {
    0%,
    11.5%,
    15%,
    100% {
      opacity: 1;
    }
    12% {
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
  /* 구독정보 ticks on at the 30% tap, 기록 at 48%; the rest stay off until the loop resets. */
  @keyframes keep-ticks {
    0%,
    11.9% {
      opacity: 1;
    }
    12.4%,
    29.9% {
      opacity: 0;
    }
    30.4%,
    100% {
      opacity: 1;
    }
  }
  @keyframes keep-ticks-2 {
    0%,
    11.9% {
      opacity: 1;
    }
    12.4%,
    47.9% {
      opacity: 0;
    }
    48.4%,
    100% {
      opacity: 1;
    }
  }
  @keyframes drop-ticks {
    0%,
    11.9% {
      opacity: 1;
    }
    12.4%,
    88% {
      opacity: 0;
    }
    94%,
    100% {
      opacity: 1;
    }
  }
  .choose-ok {
    animation-name: press-at-64;
  }

  /* ---- 3. format: 여러 형식 → 기록 HTML → JSON → 확인 ---- */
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
      transform: translate(99px, 66px);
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

  /* ---- 5. email: the mail arrives, open it, 파일 다운로드 ---- */
  .tap-email {
    animation-name: tap-email;
  }
  @keyframes tap-email {
    0%,
    6% {
      opacity: 0;
      transform: translate(300px, 230px);
      animation-timing-function: var(--move);
    }
    22%,
    31% {
      opacity: 1;
      transform: translate(180px, 76px);
      animation-timing-function: var(--move);
    }
    44%,
    74% {
      opacity: 1;
      transform: translate(90px, 123px);
    }
    82%,
    100% {
      opacity: 0;
      transform: translate(90px, 123px);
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
    31% {
      opacity: 0;
    }
    35%,
    88% {
      opacity: 1;
    }
    95%,
    100% {
      opacity: 0;
    }
  }
  .email-btn {
    animation-name: press-at-48;
  }
  .email-done {
    animation-name: email-done;
  }
  @keyframes email-done {
    0%,
    49% {
      opacity: 0;
      transform: translateY(8px);
      animation-timing-function: var(--ease-out);
    }
    54%,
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
  .still .ring {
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
    transform: translate(49px, 129px);
  }
  .still .on.drop {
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
    transform: translate(90px, 123px);
  }
  .still .email-open {
    opacity: 1;
  }
  .still .email-done {
    opacity: 0;
  }
</style>
