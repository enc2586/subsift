<script lang="ts">
  /**
   * Step-by-step guide to exporting from Google Takeout on a phone. A horizontal pager: drag or
   * flick (1:1 tracking, then a spring that inherits the release velocity and settles on the page
   * the projected motion points at), the buttons, or the arrow keys. The step is remembered.
   */
  import { onMount } from 'svelte'
  import { advance, MOVE, releaseVelocity, rubberband } from '../../lib/spring'
  import type { Sample, SpringState } from '../../lib/spring'
  import { isDrag } from '../../lib/swipe'
  import {
    GUIDE_STEPS,
    LAST_STEP,
    TAKEOUT_URL,
    deviceHomeScreenTip,
    loadProgress,
    saveProgress,
    settlePage,
    visitStep,
  } from '../../lib/onboarding'
  import type { GuideStep } from '../../lib/onboarding'
  import Icon from '../Icon.svelte'
  import GuideArt from './GuideArt.svelte'
  import { reducedMotion } from './motion.svelte'

  let { onback, onupload }: { onback: () => void; onupload: () => void } = $props()

  const TITLES: Record<GuideStep, string> = {
    open: 'Google 테이크아웃 열기',
    choose: '구독정보와 기록만 고르기',
    format: '기록 형식 고르기',
    create: '내보내기 만들기',
    email: '메일이 오면 파일 받기',
  }

  let progress = loadProgress()
  let index = $state(progress.step)
  let width = $state(0)
  /** Track offset in px; at rest it is -index * width. */
  let pos = $state(0)
  let dragging = $state(false)
  /** Reduced motion: the page that just appeared fades in instead of sliding. */
  let fadeKey = $state(0)

  let spring: SpringState = { position: 0, velocity: 0, target: 0 }
  let raf = 0
  let lastT = 0

  function remember(i: number) {
    progress = visitStep(progress, i, Date.now())
    saveProgress(progress)
  }

  function frame(t: number) {
    const dt = lastT ? (t - lastT) / 1000 : 1 / 60
    lastT = t
    const r = advance(spring, MOVE, dt)
    spring = r.state
    pos = spring.position
    raf = r.done ? 0 : requestAnimationFrame(frame)
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  /** Settles on page `i`, starting from where the track is now with the given velocity (px/s). */
  function goTo(i: number, velocity = 0) {
    const next = Math.max(0, Math.min(LAST_STEP, i))
    const changed = next !== index
    index = next
    remember(next)
    const target = -next * width
    stop()
    if (reducedMotion.current || width === 0) {
      pos = target
      if (changed) fadeKey++
      return
    }
    spring = { position: pos, velocity, target }
    lastT = 0
    raf = requestAnimationFrame(frame)
  }

  // ---- drag -------------------------------------------------------------------------------------

  let pointerId: number | null = null
  let startX = 0
  let startY = 0
  let startPos = 0
  let fromIndex = 0
  /** null until the gesture picks an axis; false means it is a vertical scroll, not ours. */
  let horizontal: boolean | null = null
  let samples: Sample[] = []
  let suppressClick = false

  function onpointerdown(e: PointerEvent) {
    if (pointerId !== null || !e.isPrimary || e.button !== 0) return
    pointerId = e.pointerId
    startX = e.clientX
    startY = e.clientY
    // Catch the track where it is, even mid-flight.
    stop()
    startPos = pos
    fromIndex = index
    horizontal = null
    samples = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }]
  }

  function onpointermove(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    const dx = e.clientX - startX
    const dy = e.clientY - startY
    if (horizontal === null) {
      if (!isDrag(dx, dy)) return
      horizontal = Math.abs(dx) > Math.abs(dy)
      if (!horizontal) return release()
      dragging = true
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {
        // The pointer is already gone (released between events): tracking still works.
      }
    }
    if (!horizontal) return
    samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
    if (samples.length > 12) samples.shift()
    const min = -LAST_STEP * width
    let p = startPos + dx
    if (p > 0) p = rubberband(p, width)
    else if (p < min) p = min - rubberband(min - p, width)
    pos = p
  }

  function onpointerup(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    if (dragging) {
      samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
      const { vx } = releaseVelocity(samples, e.timeStamp)
      const dx = pos + fromIndex * width
      suppressClick = true
      goTo(settle(fromIndex, dx, vx), vx)
    } else if (raf === 0 && pos !== -index * width) {
      goTo(index)
    }
    release()
  }

  function onpointercancel(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    if (dragging) goTo(index)
    release()
  }

  function release() {
    pointerId = null
    dragging = false
    horizontal = null
  }

  const settle = (from: number, dx: number, vx: number) =>
    settlePage(from, dx, vx, width, GUIDE_STEPS.length)

  /** A drag that ends over a link or button must not also press it. */
  function onclickcapture(e: MouseEvent) {
    if (!suppressClick) return
    suppressClick = false
    e.preventDefault()
    e.stopPropagation()
  }

  // ---- layout and keys --------------------------------------------------------------------------

  function measure(el: HTMLElement) {
    const ro = new ResizeObserver(() => {
      width = el.clientWidth
      if (pointerId === null) {
        stop()
        pos = -index * width
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }

  onMount(() => {
    remember(index)
    const onkey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable]')) return
      if (e.key === 'ArrowRight') goTo(index + 1)
      else if (e.key === 'ArrowLeft') goTo(index - 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onkey)
    return () => {
      window.removeEventListener('keydown', onkey)
      stop()
    }
  })

  const homeTip = deviceHomeScreenTip()

  const last = $derived(index === LAST_STEP)
</script>

<main class="guide">
  <div class="top">
    <button class="back" type="button" onclick={onback}>
      <Icon name="chevron-left" />
      처음으로
    </button>
    <button class="skip" type="button" onclick={onupload}>파일이 이미 있어요</button>
  </div>

  <div
    class="steps"
    role="progressbar"
    aria-label="가이드 진행"
    aria-valuemin={1}
    aria-valuemax={GUIDE_STEPS.length}
    aria-valuenow={index + 1}
    aria-valuetext="{GUIDE_STEPS.length}단계 중 {index + 1}단계"
  >
    {#each GUIDE_STEPS as s, i (s)}
      <span class:done={i <= index}></span>
    {/each}
  </div>

  <div
    class="viewport"
    role="group"
    aria-roledescription="슬라이드"
    aria-label="가이드 단계"
    class:dragging
    {@attach measure}
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    {onpointercancel}
    onlostpointercapture={onpointercancel}
    {onclickcapture}
  >
    <div class="track" style:transform="translate3d({pos}px, 0, 0)">
      {#each GUIDE_STEPS as s, i (s)}
        {@const current = i === index}
        <section
          class="page"
          aria-roledescription="단계"
          aria-label="{i + 1}단계: {TITLES[s]}"
          inert={!current}
        >
          {#key current && reducedMotion.current ? fadeKey : 0}
            <div class="page-body" class:fade-in={current && reducedMotion.current}>
              <GuideArt step={s} playing={current && !reducedMotion.current} />
              <div class="text">
                <p class="eyebrow">
                  <span>{i + 1}단계</span>
                  {#if s === 'format'}<span class="muted optional">건너뛰어도 돼요</span>{/if}
                </p>
                <h1>{TITLES[s]}</h1>
                {#if s === 'open'}
                  <p>
                    구독한 채널이 있는 Google 계정으로 로그인하세요. 아래 버튼을 누르면 YouTube만
                    골라 둔 화면이 바로 열려요.
                  </p>
                  <a
                    class="btn btn-primary btn-block"
                    href={TAKEOUT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    테이크아웃 열기
                    <Icon name="external" size={18} />
                  </a>
                  <p class="muted small">
                    새 탭에서 열려요. 이 탭은 그대로 두고 오가며 따라 하세요.
                  </p>
                {:else if s === 'choose'}
                  <p>
                    ‘모든 YouTube 데이터 포함됨’을 누르고 ‘모두 선택 해제’를 누른 다음,
                    <b>구독정보</b>와 <b>기록</b>만 체크하고 ‘확인’을 누르세요.
                  </p>
                  <p class="muted small">동영상을 빼면 파일이 몇 MB로 작아져요.</p>
                {:else if s === 'format'}
                  <p>
                    ‘여러 형식’에서 ‘기록’을 <b>JSON</b>으로 바꿀 수 있어요. 기본값인 HTML도 잘
                    읽으니 그냥 넘어가도 괜찮아요.
                  </p>
                {:else if s === 'create'}
                  <p>
                    아래 ‘다음 단계’를 누르세요. ‘한 번 내보내기’와 파일 형식 <b>.zip</b>은 그대로
                    두고 ‘내보내기 생성’을 누르면 끝이에요.
                  </p>
                {:else}
                  <p>
                    파일이 준비되면 Google이 메일을 보내요. 보통 몇 분 안에 오지만 몇 시간 걸리기도
                    해요. 메일의 ‘파일 다운로드’를 누르면 휴대폰 다운로드 폴더에 저장돼요.
                  </p>
                  <p class="muted small">
                    기다리는 동안 이 화면을 닫아도 돼요. 다시 열면 여기서 이어져요.
                    {homeTip}
                  </p>
                {/if}
              </div>
            </div>
          {/key}
        </section>
      {/each}
    </div>
  </div>

  <nav class="nav material" aria-label="가이드 이동">
    <button
      class="btn btn-icon"
      type="button"
      aria-label="이전 단계"
      disabled={index === 0}
      onclick={() => goTo(index - 1)}
    >
      <Icon name="arrow-left" />
    </button>
    {#if last}
      <button class="btn btn-primary grow" type="button" onclick={onupload}> 파일 받았어요 </button>
    {:else}
      <button
        class="btn grow"
        class:btn-primary={index > 0}
        type="button"
        onclick={() => goTo(index + 1)}
      >
        다음
        <Icon name="arrow-right" size={18} />
      </button>
    {/if}
  </nav>
</main>

<style>
  .guide {
    max-width: 52rem;
    min-height: 100dvh;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    padding-top: env(safe-area-inset-top);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.25rem max(0.5rem, env(safe-area-inset-right)) 0
      max(0.5rem, env(safe-area-inset-left));
  }
  .back,
  .skip {
    display: inline-flex;
    align-items: center;
    min-height: 48px;
    border-radius: 10px;
    color: var(--accent);
    font-weight: 500;
  }
  .back {
    gap: 0.125rem;
    padding: 0 0.75rem 0 0.25rem;
    font-size: 1rem;
  }
  .skip {
    padding: 0 0.75rem;
    font-size: 0.9375rem;
  }
  .back:active,
  .skip:active {
    opacity: 0.55;
  }

  .steps {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 0.25rem;
    padding: 0.25rem max(1rem, env(safe-area-inset-right)) 0 max(1rem, env(safe-area-inset-left));
  }
  .steps span {
    position: relative;
    height: 3px;
    border-radius: 2px;
    background: var(--border);
    overflow: hidden;
  }
  .steps span::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--primary);
    transform: scaleX(0);
    transform-origin: left;
    transition: transform var(--dur) var(--ease-out);
  }
  .steps span.done::after {
    transform: scaleX(1);
  }

  .viewport {
    flex: 1;
    overflow: clip;
    touch-action: pan-y;
  }
  .viewport.dragging {
    user-select: none;
    -webkit-user-select: none;
    cursor: grabbing;
  }
  .track {
    display: flex;
    align-items: flex-start;
    will-change: transform;
  }
  .page {
    flex: 0 0 100%;
    min-width: 0;
    padding: 1rem max(1rem, env(safe-area-inset-right)) 1.5rem max(1rem, env(safe-area-inset-left));
  }
  .page-body {
    display: grid;
    gap: 1.25rem;
    align-items: start;
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-width: 0;
  }
  .text p {
    font-size: 1rem;
    line-height: 1.6;
    overflow-wrap: break-word;
    word-break: keep-all;
  }
  .text p.small {
    font-size: 0.875rem;
    line-height: 1.5;
  }
  .text b {
    font-weight: 650;
  }
  .text .eyebrow {
    font-size: 0.8125rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--accent);
    line-height: 1.3;
    margin-bottom: -0.375rem;
  }
  .optional {
    font-weight: 500;
  }
  .optional::before {
    content: '·';
    margin-inline: 0.125rem 0.375rem;
  }
  h1 {
    font-size: 1.5rem;
    word-break: keep-all;
  }
  .text .btn {
    margin-top: 0.25rem;
    text-decoration: none;
  }

  /* Two columns where the screen is wide, or short (phones held sideways). */
  @media (min-width: 40rem), (orientation: landscape) and (max-height: 520px) {
    .page-body {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 1.5rem;
      align-items: center;
    }
  }
  @media (orientation: landscape) and (max-height: 520px) {
    .page {
      padding-top: 0.5rem;
    }
    .page-body {
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1fr);
    }
    /* The illustration fits the height left between the top bar and the buttons. */
    .page-body > :global(.frame) {
      width: 100%;
      max-width: calc((100dvh - 11.5rem) * 320 / 224);
    }
  }

  .nav {
    position: sticky;
    bottom: 0;
    z-index: 5;
    display: flex;
    gap: 0.75rem;
    padding: 0.75rem max(1rem, env(safe-area-inset-right)) max(0.75rem, env(safe-area-inset-bottom))
      max(1rem, env(safe-area-inset-left));
    border-top: 1px solid var(--border);
  }
  .grow {
    flex: 1;
  }

  .fade-in {
    animation: fade-in var(--dur) ease-out;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .steps span::after {
      transition: none;
    }
  }
</style>
