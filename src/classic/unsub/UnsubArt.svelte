<script lang="ts">
  /**
   * The ending illustrations of the bulk-unsubscribe run: a small card character (the deck's
   * card) that hops with a check when everything went through, bows with a drop of sweat when
   * some channels are left for the user, and holds an unplugged cable when YouTube could not be
   * reached, and comes to a calm stop beside a pause mark when the user stopped the run. The
   * success mark is neutral: finishing on YouTube is not a keep decision. Decorative
   * (aria-hidden), plays once on mount; reduced motion shows the last frame.
   */
  let { pose }: { pose: 'success' | 'sorry' | 'error' | 'stopped' } = $props()
</script>

<svg class="art pose-{pose}" viewBox="0 0 200 150" aria-hidden="true" focusable="false">
  <ellipse class="ground" cx="100" cy="138" rx="46" ry="5" />

  {#if pose === 'error'}
    <g class="socket">
      <rect x="176" y="98" width="16" height="28" rx="4" />
      <line x1="181" y1="107" x2="181" y2="111" />
      <line x1="187" y1="107" x2="187" y2="111" />
    </g>
  {/if}

  <g class="who">
    <g class="legs">
      <line x1="89" y1="128" x2="89" y2="137" />
      <line x1="111" y1="128" x2="111" y2="137" />
    </g>
    <g class="upper">
      <rect class="body" x="70" y="48" width="60" height="80" rx="14" />
      {#if pose === 'success'}
        <g class="face">
          <path d="M82 84 Q88 77 94 84" />
          <path d="M106 84 Q112 77 118 84" />
          <path d="M91 96 Q100 105 109 96" />
        </g>
        <g class="arms">
          <path d="M70 90 L55 72" />
          <path d="M130 90 L145 72" />
        </g>
      {:else if pose === 'sorry'}
        <g class="face">
          <path d="M82 77 L93 73" />
          <path d="M118 77 L107 73" />
          <path d="M82 85 Q88 90 94 85" />
          <path d="M106 85 Q112 90 118 85" />
          <path d="M94 101 Q100 97 106 101" />
        </g>
        <path class="sweat" d="M136 58 Q130 67 136 71 Q142 67 136 58 Z" />
        <g class="arms">
          <path d="M71 96 Q84 114 98 110" />
          <path d="M129 96 Q116 114 102 110" />
        </g>
      {:else if pose === 'stopped'}
        <g class="face">
          <circle class="dot" cx="88" cy="84" r="2.5" />
          <circle class="dot" cx="112" cy="84" r="2.5" />
          <path d="M94 99 L106 99" />
        </g>
        <g class="arms">
          <path d="M70 96 L65 116" />
          <path d="M130 96 L135 116" />
        </g>
      {:else}
        <g class="face">
          <path d="M82 76 L93 73" />
          <path d="M118 76 L107 73" />
          <circle class="dot" cx="88" cy="85" r="2.5" />
          <circle class="dot" cx="112" cy="85" r="2.5" />
          <circle cx="100" cy="99" r="4" />
        </g>
        <g class="arms">
          <path d="M70 96 L60 108" />
          <path d="M130 96 L140 104" />
        </g>
      {/if}
    </g>
  </g>

  {#if pose === 'success'}
    <g class="badge">
      <circle cx="148" cy="44" r="16" />
      <path class="check" d="M140 44 L146 50 L156 38" pathLength="1" />
    </g>
  {:else if pose === 'stopped'}
    <g class="badge pause">
      <circle cx="148" cy="44" r="16" />
      <line x1="143" y1="37" x2="143" y2="51" />
      <line x1="153" y1="37" x2="153" y2="51" />
    </g>
  {:else if pose === 'error'}
    <g class="plug">
      <path class="cable" d="M140 104 C150 122 152 112 154 112" />
      <rect x="154" y="105" width="12" height="14" rx="3" />
      <line x1="166" y1="109" x2="171" y2="109" />
      <line x1="166" y1="115" x2="171" y2="115" />
    </g>
  {/if}
</svg>

<style>
  .art {
    display: block;
    width: min(13rem, 60vw);
    height: auto;
    overflow: visible;
    fill: none;
    stroke: var(--fg);
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ground {
    fill: var(--surface-2);
    stroke: none;
  }
  .body {
    fill: var(--surface);
  }
  .dot {
    fill: var(--fg);
    stroke: none;
  }
  .sweat {
    fill: var(--surface-2);
    stroke: var(--muted);
    stroke-width: 2;
  }
  .socket rect {
    fill: var(--surface-2);
    stroke: var(--border-strong);
  }
  .socket line {
    stroke: var(--muted);
  }
  .plug rect {
    fill: var(--surface);
  }
  /* Neutral marks: done and paused are not decisions, so no keep green. */
  .badge circle {
    fill: var(--primary);
    stroke: none;
  }
  .badge .check {
    stroke: var(--primary-fg);
    stroke-width: 3;
  }
  .pause circle {
    fill: var(--surface-2);
    stroke: var(--border-strong);
    stroke-width: 2;
  }
  .pause line {
    stroke: var(--fg);
    stroke-width: 3;
  }
  .who,
  .upper,
  .face,
  .badge,
  .plug,
  .sweat {
    transform-box: view-box;
  }

  /* success: two hops, arms up, then the badge pops and its check draws in. */
  .pose-success .who {
    transform-origin: 100px 138px;
    animation: hop 1100ms var(--ease-out) both;
  }
  .pose-success .badge {
    transform-origin: 148px 44px;
    animation: pop 520ms var(--ease-out) 380ms both;
  }
  .pose-success .check {
    stroke-dasharray: 1;
    animation: draw 360ms var(--ease-out) 720ms both;
  }
  @keyframes hop {
    0%,
    100% {
      transform: none;
    }
    20% {
      transform: translateY(2px) scaleY(0.94);
    }
    38% {
      transform: translateY(-14px);
    }
    56% {
      transform: translateY(1px) scaleY(0.97);
    }
    72% {
      transform: translateY(-6px);
    }
  }
  @keyframes pop {
    0% {
      opacity: 0;
      transform: scale(0.3);
    }
    60% {
      opacity: 1;
      transform: scale(1.04);
    }
    100% {
      transform: none;
    }
  }
  @keyframes draw {
    from {
      stroke-dashoffset: 1;
    }
    to {
      stroke-dashoffset: 0;
    }
  }

  /* sorry: bows twice (the top folds down toward the viewer) and stays a little bowed. */
  .pose-sorry .upper {
    transform-origin: 100px 128px;
    animation: bow 2200ms var(--ease-in-out) 200ms both;
  }
  .pose-sorry .face {
    transform-origin: 100px 128px;
    animation: bow-face 2200ms var(--ease-in-out) 200ms both;
  }
  .pose-sorry .sweat {
    animation: sweat 2200ms var(--ease-in-out) 200ms both;
  }
  @keyframes bow {
    0% {
      transform: none;
    }
    22%,
    36% {
      transform: scaleY(0.86);
    }
    50% {
      transform: none;
    }
    72%,
    86% {
      transform: scaleY(0.86);
    }
    100% {
      transform: scaleY(0.93);
    }
  }
  @keyframes bow-face {
    0%,
    50% {
      transform: none;
    }
    22%,
    36%,
    72%,
    86% {
      transform: translateY(5px);
    }
    100% {
      transform: translateY(3px);
    }
  }
  @keyframes sweat {
    0%,
    20% {
      opacity: 0;
      transform: translateY(-4px);
    }
    40%,
    100% {
      opacity: 1;
      transform: none;
    }
  }

  /* stopped: slides in a little, comes to rest without overshoot, then the pause mark fades in. */
  .pose-stopped .who {
    transform-origin: 100px 138px;
    animation: halt 700ms var(--ease-out) both;
  }
  .pose-stopped .pause {
    transform-origin: 148px 44px;
    animation: settle 360ms var(--ease-out) 420ms both;
  }
  @keyframes halt {
    from {
      transform: translateX(-12px);
    }
  }
  @keyframes settle {
    from {
      opacity: 0;
      transform: scale(0.85);
    }
  }

  /* error: the plug reaches for the socket three times and never quite gets there. */
  .pose-error .plug {
    animation: reach 2400ms var(--ease-in-out) 200ms both;
  }
  @keyframes reach {
    0%,
    100% {
      transform: none;
    }
    15%,
    45%,
    75% {
      transform: translateX(6px);
    }
    30%,
    60%,
    90% {
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .art * {
      animation-duration: 1ms !important;
      animation-delay: 0ms !important;
    }
  }
</style>
