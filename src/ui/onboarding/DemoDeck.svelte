<script lang="ts">
  /**
   * A miniature deck that shows the swipe once: three made-up channels are thrown right (유지),
   * left (구독 취소) and right again, with the decision stamp popping as each card leans. It starts
   * when it scrolls into view and again when pressed. 체리 peeks from behind and reacts. Every
   * move is a named spring (lib/motion), so under reduced motion the cards fade instead.
   */
  import { onDestroy, onMount, tick } from 'svelte'
  import Icon from '../Icon.svelte'
  import Cherry from '../Cherry.svelte'
  import type { CherryFace } from '../Cherry.svelte'
  import { avatarColor } from '../../lib/format'
  import { t } from '../../lib/i18n.svelte'
  import type { PlainKey } from '../../lib/i18n.svelte'
  import { ease, kick, play, reduced } from '../../lib/motion'

  interface DemoCard {
    title: PlainKey
    verdict: 'keep' | 'unsub'
    year: number
    /** Watches per month, oldest first (a tiny bar chart, like the card's). */
    months: number[]
  }

  /** Made-up channels; a keep and an unsubscribe in turn so the demo shows both sides. */
  const CARDS: DemoCard[] = [
    {
      title: 'demo.channel1',
      verdict: 'keep',
      year: 128,
      months: [3, 5, 2, 4, 6, 3, 5, 7, 4, 6, 5, 8],
    },
    {
      title: 'demo.channel2',
      verdict: 'unsub',
      year: 0,
      months: [4, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
    {
      title: 'demo.channel3',
      verdict: 'keep',
      year: 31,
      months: [1, 2, 2, 3, 2, 4, 3, 2, 4, 3, 2, 3],
    },
  ]
  const REC = { keep: 'card.recommendKeep', unsub: 'card.recommendUnsub' } as const
  const STAMP = { keep: 'verdict.keep', unsub: 'verdict.unsub' } as const
  const TILT = { keep: -12, unsub: 12 } as const
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

  /** Card ids from the top of the deck to the back. */
  let order = $state([0, 1, 2])
  /** A card that has just gone to the back: it is placed there without gliding. */
  let jumping = $state<number | null>(null)
  let peeked = $state(false)
  let face = $state<CherryFace>('base')
  let rise = $state(ease('rise'))
  let stage = $state<HTMLElement>()
  let peek = $state<HTMLElement>()
  let cherry = $state<Cherry>()
  let token = 0
  let running = false
  let started = false

  async function throwCard(id: number, mine: number) {
    const card = stage?.querySelector<HTMLElement>(`[data-id="${id}"] .card`)
    if (!card || mine !== token) return
    const stamp = card.querySelector<HTMLElement>('.stamp')
    const verdict = CARDS[id].verdict
    const dir = verdict === 'keep' ? 1 : -1
    const w = card.offsetWidth
    const lean = `translateX(${dir * w * 0.1}px) rotate(${dir * 4}deg) scale(1.02)`
    play(card, [{ transform: 'none' }, { transform: lean }], 'back', { fill: 'forwards' })
    if (stamp) {
      const base = `rotate(${TILT[verdict]}deg)`
      play(
        stamp,
        [
          { opacity: 0, transform: `${base} scale(0.8)` },
          { opacity: 1, transform: `${base} scale(1)` },
        ],
        'pop',
        { fill: 'forwards' },
      )
    }
    await wait(460)
    if (mine !== token) return
    if (verdict === 'keep') {
      face = 'happy'
      if (peek && !reduced()) {
        void kick('hop', -10, (v) => peek && (peek.style.transform = `translateY(${v}px)`))
      }
    } else void cherry?.wave()
    const out = play(
      card,
      [
        { transform: lean, opacity: 1 },
        { transform: `translateX(${dir * w * 1.5}px) rotate(${dir * 18}deg)`, opacity: 0 },
      ],
      'fly',
      { fill: 'forwards' },
    )
    await out.finished.catch(() => {})
    if (mine !== token) return
    // To the back of the deck. The others glide up on the `rise` spring (the slots' transition).
    jumping = id
    order = [...order.slice(1), id]
    await tick()
    for (const a of card.getAnimations()) a.cancel()
    for (const a of stamp?.getAnimations() ?? []) a.cancel()
    play(card, [{ opacity: 0 }, { opacity: 1 }], 'sheet')
    requestAnimationFrame(() => requestAnimationFrame(() => (jumping = null)))
    face = 'base'
  }

  async function run() {
    if (running || !stage) return
    running = true
    const mine = ++token
    rise = ease('rise')
    if (!peeked) await rollIn()
    await wait(260)
    // Start from the first channel, whatever order a cut-short run left.
    if (order[0] !== 0) {
      jumping = -1
      order = [0, 1, 2]
      await tick()
    }
    for (const id of [0, 1, 2]) {
      if (mine !== token) break
      await throwCard(id, mine)
      await wait(620)
    }
    if (mine === token) face = 'base'
    running = false
  }

  /** 체리 climbs from behind the deck on the `hop` spring. */
  async function rollIn() {
    if (!peek) return
    if (reduced()) {
      peeked = true
      return
    }
    const a = play(
      peek,
      [{ transform: 'translateY(4.5rem)' }, { transform: 'translateY(0)' }],
      'hop',
      { fill: 'forwards' },
    )
    await Promise.race([a.finished.catch(() => {}), wait(500)])
    peeked = true
    a.cancel()
  }

  onMount(() => {
    if (!stage || typeof IntersectionObserver !== 'function') {
      void run()
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (started || !entries.some((e) => e.isIntersecting)) return
        started = true
        void run()
        io.disconnect()
      },
      { threshold: 0.6 },
    )
    io.observe(stage)
    return () => io.disconnect()
  })
  onDestroy(() => {
    token++
  })
</script>

<div class="demo">
  <div class="wrap">
    <div class="peek" class:up={peeked} bind:this={peek}>
      <Cherry bind:this={cherry} size={92} {face} blinking />
    </div>
    <button
      class="stage"
      type="button"
      aria-label={t('welcome.demoReplay')}
      bind:this={stage}
      onclick={run}
      style:--rise-ease={rise.easing}
      style:--rise-dur="{rise.duration}ms"
    >
      {#each CARDS as c, id (c.title)}
        {@const title = t(c.title)}
        {@const d = order.indexOf(id)}
        <span class="slot" class:jump={jumping === id || jumping === -1} data-id={id} style:--d={d}>
          <span class="card">
            <span class="top">
              <span class="channel-avatar avatar" style:--av={avatarColor(c.title)}>
                {title[0]}
              </span>
              <span class="who">
                <span class="name">{title}</span>
                <span class="rec {c.verdict}">
                  <span class="rec-ic">
                    <Icon name={c.verdict === 'keep' ? 'check' : 'x'} size={14} />
                  </span>
                  {t(REC[c.verdict])}
                </span>
              </span>
            </span>
            <span class="bars">
              {#each c.months as m, k (k)}
                <i
                  style:height={m === 0 ? undefined : `${Math.max(12, (m / 8) * 100)}%`}
                  class:zero={m === 0}
                ></i>
              {/each}
            </span>
            <span class="foot">
              <span class="k">{t('demo.year')}</span>
              <span class="num">{t('unit.watches', { n: c.year })}</span>
            </span>
            <span class="stamp {c.verdict}" aria-hidden="true">{t(STAMP[c.verdict])}</span>
          </span>
        </span>
      {/each}
    </button>
  </div>
  <p class="legend" aria-hidden="true">
    <span><Icon name="arrow-left" size={18} /> {t('verdict.unsub')}</span>
    <span>{t('verdict.keep')} <Icon name="arrow-right" size={18} /></span>
  </p>
</div>

<style>
  .demo {
    display: grid;
    justify-items: center;
    /* Room above for 체리, who sits behind the deck's top edge. */
    padding-top: var(--space-12);
    /* A card thrown sideways must not travel across a wide screen. */
    overflow-x: clip;
    overflow-clip-margin: 0;
  }
  .wrap {
    position: relative;
    width: min(100%, 19.5rem);
  }
  .peek {
    position: absolute;
    top: -3.75rem;
    right: var(--space-6);
    z-index: 0;
    width: 5.75rem;
    height: 5.75rem;
    /* Hidden behind the deck until 체리 climbs up. */
    transform: translateY(4.5rem);
  }
  .peek.up {
    transform: none;
  }
  .peek :global(.cherry) {
    display: block;
    rotate: 10deg;
  }
  .stage {
    position: relative;
    z-index: 1;
    display: block;
    width: 100%;
    height: 16.375rem;
    padding: 0;
    border: 0;
    background: none;
    border-radius: var(--radius-2xl);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .stage:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: var(--space-2);
  }
  /* Depth 0 is the top card; deeper ones sit lower and smaller. */
  .slot {
    position: absolute;
    inset: 0 0 var(--space-6);
    z-index: calc(3 - var(--d));
    transform: translateY(calc(var(--d) * 0.875rem)) scale(calc(1 - var(--d) * 0.04));
    transition: transform var(--rise-dur, 0ms) var(--rise-ease, linear);
  }
  .slot.jump {
    transition: none;
  }
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: var(--space-5);
    border: 2px solid var(--line);
    border-radius: var(--radius-2xl);
    background: var(--float);
    box-shadow: var(--shadow-float);
    will-change: transform;
  }
  .top {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }
  .avatar {
    --avatar-size: 3.25rem;
  }
  .who {
    display: grid;
    gap: var(--space-half);
    min-width: 0;
  }
  .name {
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-22);
    line-height: var(--leading-snug);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rec {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-md);
    font-weight: 700;
    line-height: var(--leading-compact);
  }
  .rec-ic {
    display: grid;
    place-items: center;
    width: 1.375rem;
    height: 1.375rem;
    border-radius: 50%;
  }
  .rec.keep {
    color: var(--green-ink);
  }
  .rec.keep .rec-ic {
    background: var(--green-soft);
  }
  .rec.unsub {
    color: var(--red-ink);
  }
  .rec.unsub .rec-ic {
    background: var(--red-soft);
  }
  .bars {
    display: flex;
    align-items: flex-end;
    gap: var(--space-1);
    height: 3.5rem;
    margin-top: var(--space-4);
  }
  .bars i {
    flex: 1;
    min-width: 0;
    border-radius: var(--radius-full) var(--radius-full) var(--radius-2xs) var(--radius-2xs);
    background: var(--blue);
  }
  .bars i.zero {
    height: var(--space-1);
    border-radius: var(--radius-full);
    background: var(--line);
  }
  .foot {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-top: auto;
    padding-top: var(--space-3);
    border-top: 2px solid var(--line);
  }
  .k {
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: var(--leading-compact);
  }
  .num {
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    line-height: var(--leading-none);
    font-variant-numeric: tabular-nums;
  }
  /* The decision stamp: Jua, a 4px border, white at 90%. Shown by the lean, not by the CSS. */
  .stamp {
    position: absolute;
    top: var(--space-5);
    padding: var(--space-half) var(--space-3) 0;
    border: 4px solid currentColor;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--float) 90%, transparent);
    font-family: var(--font-display);
    font-size: var(--text-34);
    line-height: var(--leading-snug);
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
  }
  .stamp.keep {
    left: var(--space-4);
    color: var(--green-ink);
    transform: rotate(-12deg);
  }
  .stamp.unsub {
    right: var(--space-4);
    color: var(--red-ink);
    transform: rotate(12deg);
  }
  .legend {
    display: flex;
    justify-content: space-between;
    width: min(100%, 19.5rem);
    margin-top: var(--space-2);
    padding: 0 var(--space-2);
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-compact);
  }
  .legend span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  /* Tablets: a bigger deck, so it does not look lost in the column. */
  @media (min-width: 40rem) {
    .wrap,
    .legend {
      width: min(100%, 24rem);
    }
    .stage {
      height: 20rem;
    }
    .bars {
      height: 4.5rem;
    }
  }
  /* Short screens: a shorter card without the chart, so the buttons stay in view. */
  @media (max-height: 700px) {
    .stage {
      height: 12.5rem;
    }
    .bars {
      display: none;
    }
  }
</style>
