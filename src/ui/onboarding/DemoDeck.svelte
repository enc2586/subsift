<script lang="ts">
  /**
   * A looping, decorative miniature of the deck: four made-up channels take turns on top and are
   * swiped right (유지) or left (구독 취소). Pure CSS keyframes on transform and opacity, so it runs
   * on the compositor; paused off screen, a still stack with reduced motion.
   */
  import Icon from '../Icon.svelte'
  import { Badge } from '$ui/primitives/badge'
  import { hueOf } from '../../lib/format'
  import { t } from '../../lib/i18n.svelte'
  import type { PlainKey } from '../../lib/i18n.svelte'
  import { pauseWhenHidden, reducedMotion } from './motion.svelte'

  interface DemoCard {
    title: PlainKey
    verdict: 'keep' | 'unsub'
    year: number
    last: () => string
    total: number
    /** Watches per month, oldest first (a tiny bar chart, like the card's). */
    months: number[]
  }

  /** Made-up channels; a keep and an unsubscribe in turn so the loop alternates sides. */
  const CARDS: DemoCard[] = [
    {
      title: 'demo.channel1',
      verdict: 'keep',
      year: 48,
      last: () => t('time.daysAgo', { n: 3 }),
      total: 212,
      months: [3, 5, 2, 4, 6, 3, 5, 7, 4, 6, 5, 8],
    },
    {
      title: 'demo.channel2',
      verdict: 'unsub',
      year: 0,
      last: () => t('time.yearsAgo', { n: 2 }),
      total: 6,
      months: [4, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
    {
      title: 'demo.channel3',
      verdict: 'keep',
      year: 31,
      last: () => t('time.yesterday'),
      total: 97,
      months: [1, 2, 2, 3, 2, 4, 3, 2, 4, 3, 2, 3],
    },
    {
      title: 'demo.channel4',
      verdict: 'unsub',
      year: 1,
      last: () => t('time.monthsAgo', { n: 11 }),
      total: 2,
      months: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
  ]
  const CHIP = { keep: 'card.recommendKeep', unsub: 'card.recommendUnsub' } as const
  const WASH = { keep: 'verdict.keep', unsub: 'verdict.unsub' } as const
</script>

<div class="demo" aria-hidden="true">
  <div class="stage" class:still={reducedMotion.current} {@attach pauseWhenHidden}>
    {#each CARDS as c, i (c.title)}
      {@const title = t(c.title)}
      <div class="card" style:--lag={(4 - i) % 4} style:--dir={c.verdict === 'keep' ? 1 : -1}>
        <div class="head">
          <span class="avatar" style:--hue={hueOf(c.title)}>{title[0]}</span>
          <div class="who">
            <span class="title">{title}</span>
            <Badge variant={c.verdict}>{t(CHIP[c.verdict])}</Badge>
          </div>
        </div>
        <div class="bars">
          {#each c.months as m, k (k)}
            <i style:height="{Math.max(4, (m / 8) * 100)}%" class:zero={m === 0}></i>
          {/each}
        </div>
        <dl class="stats">
          <div>
            <dt>{t('demo.year')}</dt>
            <dd>{t('unit.watches', { n: c.year })}</dd>
          </div>
          <div>
            <dt>{t('tile.last')}</dt>
            <dd>{c.last()}</dd>
          </div>
          <div>
            <dt>{t('hl.total')}</dt>
            <dd>{t('unit.watches', { n: c.total })}</dd>
          </div>
        </dl>
        <span class="wash {c.verdict}">
          <Icon name={c.verdict === 'keep' ? 'check' : 'x'} size={28} />
          <span>{t(WASH[c.verdict])}</span>
        </span>
      </div>
    {/each}
  </div>
  <p class="legend small muted">
    <span><Icon name="arrow-left" size={14} /> {t('verdict.unsub')}</span>
    <span>{t('verdict.keep')} <Icon name="arrow-right" size={14} /></span>
  </p>
</div>

<style>
  .demo {
    /* Cards fly past the stage; clip here so the page never scrolls sideways. */
    overflow: clip;
    margin-inline: calc(-1 * max(1rem, env(safe-area-inset-left)));
    padding: var(--space-2) max(1rem, env(safe-area-inset-left)) 0;
  }
  .stage {
    /* One phase: hold, lift, throw. Four phases make the loop. */
    --phase: 2.2s;
    position: relative;
    width: min(100%, 20rem);
    height: 13rem;
    margin: 0 auto var(--space-8);
  }
  .card {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: var(--space-4);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg);
    overflow: hidden;
    transform-origin: 50% 100%;
    animation: deal calc(var(--phase) * 4) linear infinite;
    /* Card i starts (4 - i) phases into its loop, so card 0 is on top first. */
    animation-delay: calc(var(--phase) * var(--lag) * -1);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }
  .avatar {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.75rem;
    aspect-ratio: 1;
    border-radius: 50%;
    background: light-dark(hsl(var(--hue) 22% 56%), hsl(var(--hue) 16% 34%));
    color: light-dark(#fff, hsl(var(--hue) 20% 92%));
    font-weight: 600;
    font-size: var(--text-lg);
    line-height: var(--leading-none);
  }
  .who {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
    min-width: 0;
  }
  .title {
    max-width: 100%;
    font-size: var(--text-lg);
    font-weight: 700;
    letter-spacing: var(--tracking-tight);
    line-height: var(--leading-tight);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Monthly watches, like the card's chart */
  .bars {
    display: flex;
    align-items: flex-end;
    gap: var(--space-1);
    height: 2.25rem;
    color: var(--accent);
  }
  .bars i {
    flex: 1;
    border-radius: var(--radius-2xs) var(--radius-2xs) 0 0;
    background: currentColor;
    opacity: 0.85;
  }
  .bars i.zero {
    background: var(--border);
    opacity: 1;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin: 0;
    border-top: 1px solid var(--border);
    font-variant-numeric: tabular-nums;
  }
  .stats div {
    min-width: 0;
    padding: var(--space-3) 0 0 var(--space-3);
    border-left: 1px solid var(--border);
  }
  .stats div:first-child {
    padding-left: 0;
    border-left: 0;
  }
  .stats dt {
    font-size: var(--text-2xs);
    letter-spacing: var(--tracking-wide);
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .stats dd {
    margin: var(--space-half) 0 0;
    font-size: var(--text-base);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
    white-space: nowrap;
  }
  /* The decision colour fills the card as it is thrown, as on the real deck. */
  .wash {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    color: #fff;
    font-size: var(--text-xl);
    font-weight: 700;
    letter-spacing: var(--tracking-tight);
    opacity: 0;
    animation: wash calc(var(--phase) * 4) linear infinite;
    animation-delay: calc(var(--phase) * var(--lag) * -1);
  }
  .wash.keep {
    background: var(--keep);
    color: var(--keep-fg);
  }
  .wash.unsub {
    background: var(--unsub);
    color: var(--unsub-fg);
  }
  .wash :global(svg) {
    stroke-width: 2.25;
  }
  .legend {
    display: flex;
    justify-content: space-between;
    width: min(100%, 20rem);
    margin: 0 auto;
  }
  .legend span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }

  /*
   * One card's loop, in quarters (phases). Phase 1: on top, held, lifted toward its side, thrown
   * off (the others step forward meanwhile). Phases 2-4: hidden at the back, then back, middle,
   * top again. Positions: top (0), middle (8px down, 95%), back (16px, 90%), hidden (24px, 85%).
   */
  @keyframes deal {
    0% {
      transform: translate(0, 0) scale(1);
      z-index: 4;
      animation-timing-function: linear;
    }
    11% {
      transform: translate(0, 0) scale(1);
      animation-timing-function: cubic-bezier(0.45, 0, 0.55, 1);
    }
    15% {
      transform: translateX(calc(var(--dir) * 9%)) rotate(calc(var(--dir) * 3deg));
      animation-timing-function: cubic-bezier(0.33, 0, 0.67, 0.6);
    }
    22.4% {
      transform: translateX(calc(var(--dir) * 135%)) rotate(calc(var(--dir) * 18deg));
      opacity: 1;
      z-index: 4;
    }
    22.5% {
      transform: translateY(24px) scale(0.85);
      opacity: 0;
      z-index: 1;
    }
    40% {
      transform: translateY(24px) scale(0.85);
      opacity: 0;
      z-index: 1;
      animation-timing-function: var(--ease-out);
    }
    47.5%,
    65% {
      transform: translateY(16px) scale(0.9);
      opacity: 1;
      z-index: 2;
      animation-timing-function: var(--ease-out);
    }
    72.5%,
    90% {
      transform: translateY(8px) scale(0.95);
      z-index: 3;
      animation-timing-function: var(--ease-out);
    }
    97.5%,
    100% {
      transform: translate(0, 0) scale(1);
      z-index: 4;
    }
  }
  @keyframes wash {
    0%,
    11% {
      opacity: 0;
    }
    15% {
      opacity: 0.35;
    }
    19%,
    22.4% {
      opacity: 1;
    }
    22.5%,
    100% {
      opacity: 0;
    }
  }

  /* Short screens: a shorter card without the chart, so the buttons stay in view. */
  @media (max-height: 700px) {
    .stage {
      height: 10rem;
      margin-bottom: var(--space-6);
    }
    .bars {
      display: none;
    }
  }

  .stage:global([data-paused]) .card,
  .stage:global([data-paused]) .wash {
    animation-play-state: paused;
  }

  /* Reduced motion: a still stack, top card on top. */
  .still .card,
  .still .wash {
    animation: none;
  }
  .still .card:nth-child(2) {
    transform: translateY(8px) scale(0.95);
    z-index: -1;
  }
  .still .card:nth-child(3) {
    transform: translateY(16px) scale(0.9);
    z-index: -2;
  }
  .still .card:nth-child(4) {
    opacity: 0;
  }
</style>
