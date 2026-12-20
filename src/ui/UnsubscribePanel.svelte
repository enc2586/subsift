<script lang="ts">
  /*
   * Bulk unsubscribe through the YouTube API, the first way out on the result screen.
   *
   * Inline: the channels picked for unsubscribing (grid or list, tap to keep instead) and the start
   * button, which sticks to the bottom of the screen while the list is longer than it. The run
   * itself happens in a modal: (while Google sign-in is in "Testing", a first step that sends the
   * Google account email to the server and waits until it is a test user, lib/tester.ts) → Google
   * sign-in (with the which-account hint) → the account
   * check (is this the Takeout's account?) → confirm → progress → an ending. When channels are
   * left (quota, the account's daily share, errors, expired sign-in) the ending apologises and
   * hands them to the manual steps (`onmanual`). Unsubscribe requests go out only after 확인.
   *
   * Sign-in leaves the page: the server sends the browser to Google and back to this screen
   * (lib/auth.ts), and the modal picks up at the subscription check. The server holds the token
   * and makes every YouTube call; the panel signs out after each run.
   *
   * Before a run the panel says how many channels today's quota still covers (the server's
   * estimate, api/v1/quota, and the account's daily share once signed in), the progress step
   * shows the time left, and the run that clears every pick ends in a burst of confetti.
   *
   * Motion: the modal grows from the pressed button and leaves the same way (app.css), its height
   * follows each step on a spring while the steps crossfade, and the counts and the progress bar
   * follow their values on springs. Reduced motion: fades and jumps only.
   *
   * Classic: the picks come first (a grid or a list, its own Picks), then the start button; the
   * endings draw UnsubArt instead of 체리.
   */
  /* eslint-disable svelte/prefer-svelte-reactivity -- Maps are replaced wholesale ($state.raw) */
  import { onDestroy, onMount, tick } from 'svelte'
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import { SvelteSet } from 'svelte/reactivity'
  import { scale, slide } from 'svelte/transition'
  import { Alert, AlertDescription, AlertTitle } from '$ui/primitives/alert'
  import { Button } from '$ui/primitives/button'
  import { Input } from '$ui/primitives/input'
  import { cn } from '$lib/utils'
  import Icon from './Icon.svelte'
  import LegalText from './LegalText.svelte'
  import YouTubeAttribution from './YouTubeAttribution.svelte'
  import Avatar from './unsub/Avatar.svelte'
  import Confetti from './unsub/Confetti.svelte'
  import Picks from './unsub/Picks.svelte'
  import RunRail from './unsub/RunRail.svelte'
  import EndCherry from './unsub/EndCherry.svelte'
  import Segmented from './plan/Segmented.svelte'
  // Classic-only: a grid/list review of its own, and its own ending art.
  import { classicParts } from '../lib/classic-parts'
  import { reducedMotion } from './onboarding/motion.svelte'
  import {
    AuthError,
    getAccount,
    signInError,
    signOut,
    signOutOnLeave,
    startSignIn,
    takeSignInReturn,
  } from '../lib/auth'
  import { channelInfo } from '../lib/channel-info.svelte'
  import { CLASSIC } from '../lib/design'
  import { getQuota } from '../lib/cloud'
  import type { MyChannel, QuotaStatus } from '../lib/cloud-api'
  import type { UnsubQueueItem } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import { normalizeUrl, exportFileName, unsubDoneText } from '../lib/export'
  import { downloadText, shareLink } from '../lib/download'
  import { SHEET } from '../lib/spring'
  import { SpringValue } from '../lib/spring-value.svelte'
  import { count } from '../lib/format'
  import { errorText, l, slot, t } from '../lib/i18n.svelte'
  import { appToast } from '../lib/app-toast.svelte'
  import { channelsPossible, etaSeconds, etaView } from '../lib/unsub-estimate'
  import {
    POLL_FOR_MS,
    POLL_MS,
    readTester,
    readTicket,
    requestTester,
    testerRequestHref,
    testerStatus,
    writeTester,
    writeTicket,
  } from '../lib/tester'
  import { MAX_EMAIL_LENGTH, MAX_PASSCODE_LENGTH, normalizeEmail } from '../lib/cloud-api'
  import { checkAccount, endingOf } from '../lib/unsub-flow'
  import type { AccountCheck, EndingView } from '../lib/unsub-flow'
  import {
    getQueue,
    nextQuotaReset,
    orderedIds,
    prepareQueue,
    quotaDay,
    resetFailed,
    runQueue,
  } from '../lib/unsub-queue'
  import type { RunResult } from '../lib/unsub-queue'
  import {
    DAILY_QUOTA,
    DELETE_COST,
    estimateQuota,
    listMySubscriptions,
    YouTubeApiError,
  } from '../lib/youtube-oauth'

  let {
    deck,
    onmanual,
    handedOver = false,
    testing = false,
  }: {
    deck: DeckState
    /** Hands the rest to the manual steps (quota gone, or channels the API could not do). */
    onmanual?: () => void
    /** The manual steps are showing: hide the review, keep retry and the done list. */
    handedOver?: boolean
    /** Google sign-in is in "Testing": register the account as a test user before the first sign-in. */
    testing?: boolean
  } = $props()

  /**
   * The register step's own stage: the email form, then where the request stands (the server's
   * TesterState; slow = still pending when the step stopped asking).
   */
  type Reg = 'form' | 'sending' | 'pending' | 'added' | 'failed' | 'full' | 'slow'
  let reg: Reg = $state('form')
  let regEmail = $state('')
  let regCode = $state('')
  let regError = $state('')
  /** Which field regError is about. */
  let regErrorOn: 'email' | 'code' = $state('email')
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let pollUntil = 0

  /** Operator contact, set at build time (VITE_CONTACT_URL: mailto: or https:). */
  const contact = (import.meta.env.VITE_CONTACT_URL as string | undefined)?.trim() ?? ''
  const testerHref = $derived(
    testerRequestHref(contact, {
      subject: t('flow.testerMailSubject'),
      body: t('flow.testerMailBody') + (normalizeEmail(regEmail) ?? ''),
    }),
  )

  const PREVIEW = 8
  /** localStorage: when a run last hit quotaExceeded (Unix ms). Holds for that quota day only. */
  const QUOTA_KEY = 'subsift-quota-out'
  /** localStorage (classic): the review drawn as a grid or a list. */
  const VIEW_KEY = 'subsift-picks-view'

  function readQuotaOut(): boolean {
    try {
      const at = Number(localStorage.getItem(QUOTA_KEY))
      return at > 0 && quotaDay(at) === quotaDay(Date.now())
    } catch {
      return false
    }
  }

  function setQuotaOut(on: boolean) {
    quotaOut = on
    try {
      if (on) localStorage.setItem(QUOTA_KEY, String(Date.now()))
      else localStorage.removeItem(QUOTA_KEY)
    } catch {
      // Private mode: the notice just won't survive a reload.
    }
  }

  function readView(): 'grid' | 'list' {
    try {
      return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  }

  function setView(v: 'grid' | 'list') {
    view = v
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // Not remembered; fine.
    }
  }

  type Phase = 'idle' | 'register' | 'auth' | 'listing' | 'confirm' | 'running' | 'end' | 'error'

  let loaded = $state(false)
  let phase = $state<Phase>('idle')
  let rows = $state.raw(new Map<string, UnsubQueueItem>())
  let message = $state('')
  let working = $state<string | null>(null)
  /** The run being confirmed / executed. */
  let plan = $state.raw<{ ids: string[]; retry: boolean; subsCount: number } | null>(null)
  let progress = $state({ index: 0, total: 0 })
  let cancelling = $state(false)
  let quotaOut = $state(readQuotaOut())
  let view = $state<'grid' | 'list'>(CLASSIC ? readView() : 'grid')
  let me = $state.raw<MyChannel | null>(null)
  /** The signed-in account's share left today, and the share per day (from the server). */
  let accountLeft = $state<number | null>(null)
  let accountPerDay = $state(0)
  let check = $state.raw<AccountCheck | null>(null)
  let ending = $state.raw<EndingView | null>(null)
  let failure = $state('')
  /** Today's quota estimate from the server; null when it has none (the static perDay is used). */
  let quotaStatus = $state.raw<QuotaStatus | null>(null)
  /** The run that just ended cleared every pick: confetti and the all-done words. */
  let celebrate = $state(false)
  /** Channels the run in progress (or the last one) unsubscribed, in order: the list to save. */
  let ranDone = $state.raw<string[]>([])
  /** The ending's save and share buttons say what happened in their own label. */
  let saveState = $state<'idle' | 'saved' | 'failed'>('idle')
  let shareState = $state<'idle' | 'copied' | 'failed'>('idle')
  /** Avatars in the ending's list panel before "+n". */
  const KEEP_PREVIEW = 3
  /** When the current run started, and when each of its channels finished (the time estimate). */
  let startedAt = 0
  let finishedAt = $state.raw<number[]>([])
  let clock = $state(Date.now())
  /** What "다시 시도" on the error page repeats. */
  let lastRetry = false

  /** Flipped to 유지 here: they stay in the review so they can be flipped back. */
  const flipped = new SvelteSet<string>()

  let dialog: HTMLDialogElement | undefined = $state()
  let controller: AbortController | null = null
  /** A server session exists (this page came back from sign-in); ended after every run. */
  let signedIn = false
  let subs: Set<string> | null = null

  const byId = $derived(new Map(deck.channels.map((c) => [c.channelId, c])))
  /** Channels opened by hand from the manual list stay in: a run checks them for free. */
  const unsubIds = $derived(deck.unsubscribed.map((c) => c.channelId))
  const unsubSet = $derived(new Set(unsubIds))
  /** Unsub decisions not yet done or failed: what the main button runs. */
  const targets = $derived(
    unsubIds.filter((id) => {
      const s = rows.get(id)?.status
      return s !== 'done' && s !== 'failed'
    }),
  )
  const failedIds = $derived(
    orderedIds(rows.values(), unsubIds, 'failed').filter((id) => unsubSet.has(id)),
  )
  const doneRows = $derived([...rows.values()].filter((r) => r.status === 'done'))
  const failedRows = $derived(failedIds.map((id) => rows.get(id)).filter((r) => r !== undefined))
  const resuming = $derived(orderedIds(rows.values(), unsubIds).some((id) => unsubSet.has(id)))
  const busy = $derived(phase !== 'idle')

  /** The review: open unsub decisions, plus the ones flipped to 유지 here (in deck order). */
  const picks = $derived(
    deck.channels.filter((c) => {
      const id = c.channelId
      if (deck.isUnsubscribed(id)) return false
      if (rows.get(id)?.status === 'failed') return false
      return unsubSet.has(id) || flipped.has(id)
    }),
  )

  const openCount = $derived(picks.filter((c) => unsubSet.has(c.channelId)).length)

  const titleOf = (id: string) => byId.get(id)?.title ?? id
  const thumbOf = (id: string) => channelInfo.get(id)?.thumbnailUrl
  const channelUrl = (id: string) => {
    const u = byId.get(id)?.url
    const n = u ? normalizeUrl(u) : ''
    return /^https:\/\//i.test(n) ? n : `https://www.youtube.com/channel/${encodeURIComponent(id)}`
  }
  const statusOf = (id: string) =>
    working === id ? ('working' as const) : (rows.get(id)?.status ?? 'pending')

  async function refresh() {
    rows = new Map((await getQueue()).map((r) => [r.channelId, r]))
  }

  onMount(() => {
    void (async () => {
      await refresh()
      loaded = true
      // Back from Google's page: carry on where start() left off.
      const back = takeSignInReturn()
      if (back) {
        const err = signInError(back.result)
        if (err) fail(err)
        else void signedInContinue(back.intent.retry)
      }
      await refreshQuota()
    })()
  })

  async function refreshQuota() {
    const q = await getQuota()
    if (q) quotaStatus = q
  }

  onDestroy(() => {
    stopPolling()
    controller?.abort()
    void endSession()
  })

  // Back from Google's page with the browser's back button: the page comes out of the bfcache with
  // the "sign in" step still open.
  $effect(() => {
    const onshow = (e: PageTransitionEvent) => {
      if (!e.persisted || phase !== 'auth') return
      phase = 'idle'
      // Google turns away accounts that are not test users on its own page: ask again next time.
      if (testing) writeTester(localStorage, false)
    }
    window.addEventListener('pageshow', onshow)
    return () => window.removeEventListener('pageshow', onshow)
  })

  /** Where the pointer last went down on a button that opens the modal (its transform-origin). */
  let pressedAt: { x: number; y: number } | null = null
  /** The modal is (re)opening: its first height is set, not sprung. */
  let opening = true

  // The modal is open for every phase but idle. Closing keeps the last step's content (shownPhase)
  // so the exit transition in app.css has something to fade.
  $effect(() => {
    if (!dialog) return
    if (phase === 'idle') {
      if (dialog.open) dialog.close()
      opening = true
    } else if (!dialog.open) {
      opening = true
      dialog.style.transformOrigin = ''
      dialog.showModal()
      const at = pressedAt
      pressedAt = null
      if (at) {
        const r = dialog.getBoundingClientRect()
        dialog.style.transformOrigin = `${at.x - r.left}px ${at.y - r.top}px`
      }
    }
  })

  /** Signs out at the server (which revokes the token at Google). */
  async function endSession() {
    subs = null
    if (!signedIn) return
    signedIn = false
    await signOut()
  }

  /** Remembers where the press was so the modal grows from there. */
  function preload(e?: PointerEvent) {
    if (e) pressedAt = { x: e.clientX, y: e.clientY }
  }

  function toggle(id: string) {
    if (busy) return
    const unsub = unsubSet.has(id)
    if (unsub) flipped.add(id)
    // On failure the deck has put the stored decision back; say so.
    deck.setDecision(id, unsub ? 'keep' : 'unsub').catch(() => {
      appToast.show(t('decision.saveFailed'))
    })
  }

  /** Plan, check and ending stay until the next start() so the closing modal keeps its content. */
  function closeFlow() {
    phase = 'idle'
    void endSession()
  }

  function handOver() {
    closeFlow()
    onmanual?.()
  }

  /** Errors before anything was unsubscribed. */
  function fail(err: unknown) {
    void endSession()
    if (err instanceof AuthError) {
      // The user refused on Google's page, or can fix it themselves: say so inline.
      if (err.reason !== 'failed') {
        phase = 'idle'
        message = errorText(err)
        return
      }
    }
    if (
      err instanceof YouTubeApiError &&
      (err.reason === 'quotaExceeded' || err.reason === 'accountLimit')
    ) {
      const quota = err.reason === 'quotaExceeded'
      if (quota) setQuotaOut(true)
      const n = plan?.ids.length ?? targets.length
      ending = { ending: 'sorry', done: 0, left: n, reason: quota ? 'quota' : 'limit' }
      phase = 'end'
      return
    }
    failure =
      err instanceof YouTubeApiError
        ? err.reason === 'authError'
          ? t('unsubPanel.expired')
          : err.status === 403
            ? t('unsubPanel.forbidden')
            : t('unsubPanel.listFailed', { error: err.message })
        : errorText(err)
    phase = 'error'
  }

  /**
   * Click handler: leaves for Google's sign-in (always with the account chooser). The page comes
   * back to this screen, and onMount carries on with signedInContinue().
   */
  async function start(retry: boolean) {
    if (phase !== 'idle' && phase !== 'confirm' && phase !== 'end' && phase !== 'error') return
    message = ''
    ending = null
    failure = ''
    check = null
    me = null
    plan = null
    celebrate = false
    saveState = 'idle'
    shareState = 'idle'
    lastRetry = retry
    await endSession()
    if (testing && !readTester(localStorage)) {
      phase = 'register'
      regError = ''
      const ticket = readTicket(localStorage)
      reg = ticket ? 'pending' : 'form'
      if (ticket) follow(ticket)
      return
    }
    await signIn(retry)
  }

  // ---- Test-user registration ----

  function stopPolling() {
    clearTimeout(pollTimer)
    pollTimer = undefined
  }

  // Closing the step stops asking; opening it again picks the ticket up.
  $effect(() => {
    if (phase !== 'register') stopPolling()
  })

  /** Asks how the request behind `ticket` stands until it settles or POLL_FOR_MS pass. */
  function follow(ticket: string) {
    if (!ticket) return changeEmail()
    stopPolling()
    reg = 'pending'
    pollUntil = Date.now() + POLL_FOR_MS
    void poll(ticket)
  }

  async function poll(ticket: string) {
    const r = await testerStatus(ticket)
    if (phase !== 'register' || reg !== 'pending') return
    if (r.status === 'added') {
      writeTicket(localStorage, '')
      writeTester(localStorage, true)
      reg = 'added'
      return
    }
    if (r.status === 'unknown' || r.status === 'full') {
      // Expired or removed: start over with the email.
      writeTicket(localStorage, '')
      reg = 'form'
      return
    }
    // Failed stays on the ticket: the operator may still add it by hand.
    if (r.status === 'failed') {
      reg = 'failed'
      return
    }
    // Pending, or no answer this time: ask again.
    if (Date.now() >= pollUntil) {
      reg = 'slow'
      return
    }
    pollTimer = setTimeout(() => void poll(ticket), POLL_MS)
  }

  async function submitEmail(e: SubmitEvent) {
    e.preventDefault()
    if (reg !== 'form') return
    const email = normalizeEmail(regEmail)
    const refuse = (on: 'email' | 'code', text: string) => {
      regErrorOn = on
      regError = text
    }
    if (!email) return refuse('email', t('flow.testerInvalid'))
    if (!regCode.trim()) return refuse('code', t('flow.testerCodeMissing'))
    regError = ''
    reg = 'sending'
    const r = await requestTester(email, regCode)
    if (phase !== 'register') return
    reg = 'form'
    const wait = r.retryAfter ?? 0
    if (r.status === 'invalid') refuse('email', t('flow.testerInvalid'))
    else if (r.status === 'bad_passcode' || r.status === 'locked') {
      refuse(
        'code',
        r.status === 'bad_passcode' && wait < 60
          ? t('flow.testerCodeWrong')
          : t('flow.testerLocked', { wait: l().duration(Math.ceil(wait / 60) * 60) }),
      )
    } else if (r.status === 'rate_limited') regError = t('flow.testerTooMany')
    else if (r.status === 'unavailable' || r.status === 'unknown')
      regError = t('flow.testerOffline')
    else if (r.status === 'full') reg = 'full'
    else if (r.status === 'added') {
      writeTester(localStorage, true)
      reg = 'added'
    } else if (r.ticket) {
      writeTicket(localStorage, r.ticket)
      follow(r.ticket)
    } else regError = t('flow.testerOffline')
  }

  /** Another email: forget the request in progress. */
  function changeEmail() {
    stopPolling()
    writeTicket(localStorage, '')
    regError = ''
    reg = 'form'
  }

  /** Registered (or already was): this device remembers it, then on to Google. */
  function registered() {
    if (phase !== 'register') return
    stopPolling()
    writeTester(localStorage, true)
    void signIn(lastRetry)
  }

  async function signIn(retry: boolean) {
    phase = 'auth'
    // Let the modal show "sign in with Google" before the page goes.
    await tick()
    startSignIn({ retry })
  }

  /** Back from sign-in: list the account's subscriptions → check the account → confirm. */
  async function signedInContinue(retry: boolean) {
    lastRetry = retry
    signedIn = true
    signOutOnLeave()
    try {
      phase = 'listing'
      void refreshQuota()
      const ids = retry ? [...failedIds] : [...targets]
      const [account, list] = await Promise.all([getAccount(), listMySubscriptions()])
      if (!account.signedIn) throw new YouTubeApiError('authError', 401)
      if (ids.length === 0) {
        closeFlow()
        message = t('unsubPanel.nothing')
        return
      }
      subs = list
      me = account.channel ?? null
      accountLeft = account.leftToday ?? null
      accountPerDay = account.perDay
      check = checkAccount(
        deck.channels.map((c) => c.channelId),
        list,
        ids,
      )
      plan = { ids, retry, subsCount: list.size }
      phase = 'confirm'
    } catch (err) {
      fail(err)
    }
  }

  async function confirmRun() {
    if (phase !== 'confirm' || !plan || !subs || check?.verdict !== 'match') return
    await run(plan.ids, plan.retry, subs)
  }

  async function run(ids: string[], retry: boolean, subscribed: Set<string>) {
    if (!signedIn) return
    phase = 'running'
    working = null
    await prepareQueue(unsubIds)
    if (retry) await resetFailed(ids)
    await refresh()
    progress = { index: 0, total: ids.length }
    ranDone = []
    controller = new AbortController()
    cancelling = false
    startedAt = Date.now()
    finishedAt = []
    clock = startedAt
    let result: RunResult | null = null
    try {
      result = await runQueue({
        subscribed,
        ids,
        signal: controller.signal,
        onProgress: (row, ph) => {
          if (ph === 'working') {
            working = row.channelId
            return
          }
          rows = new Map(rows).set(row.channelId, row)
          if (row.status === 'done') {
            deck.markUnsubscribed(row.channelId)
            ranDone = [...ranDone, row.channelId]
          }
          progress = { index: progress.index + 1, total: ids.length }
          clock = Date.now()
          finishedAt = [...finishedAt, clock]
        },
      })
    } catch (err) {
      failure = t('unsubPanel.crashed', { error: errorText(err) })
    } finally {
      controller = null
      working = null
      await endSession()
      await refresh()
      void refreshQuota()
    }
    if (!result) {
      phase = 'error'
      return
    }
    if (result.outcome === 'quota') setQuotaOut(true)
    else if (result.outcome === 'completed') setQuotaOut(false)
    ending = endingOf(result)
    celebrate =
      ending.ending === 'success' &&
      targets.length === 0 &&
      failedIds.length === 0 &&
      unsubIds.length > 0
    phase = 'end'
  }

  function cancelRun() {
    cancelling = true
    controller?.abort()
  }

  /** The channels this run unsubscribed, as a text file to keep in case one is missed later. */
  function saveList() {
    try {
      const items = ranDone.map((id) => ({ title: titleOf(id), url: channelUrl(id) }))
      const now = Date.now()
      downloadText(
        exportFileName('unsubscribed', now),
        unsubDoneText(items, now, l()),
        'text/plain',
      )
      saveState = 'saved'
    } catch {
      saveState = 'failed'
    }
  }

  /** Counts and the app's address only: nothing about which channels. */
  async function shareApp() {
    const url = `${location.origin}${location.pathname}`
    const text = t('result.shareText', { total: deck.counts.total, unsub: deck.counts.unsub })
    const r = await shareLink('Subsift', text, url)
    if (r === 'copied' || r === 'failed') shareState = r
  }

  /** A button's new label fades in from a slight blur, so the swap reads as one change. */
  function swapIn(node: Element) {
    void node
    if (reducedMotion.current) return { duration: 120, css: (t: number) => `opacity: ${t}` }
    return {
      duration: 200,
      easing: cubicOut,
      css: (t: number, u: number) => `opacity: ${t}; filter: blur(${u * 2}px)`,
    }
  }

  /** Esc: closes the modal except mid-run (stop is a deliberate button there). */
  function oncancel(e: Event) {
    e.preventDefault()
    if (phase === 'running' || phase === 'auth' || phase === 'listing') return
    closeFlow()
  }

  const previewIds = $derived(plan ? plan.ids.slice(0, PREVIEW) : [])
  const quota = $derived(plan ? estimateQuota(plan.subsCount, plan.ids.length) : 0)
  /** Local time of the next refill: "오후 5시", with minutes only where the offset has them. */
  function resetTime(): string {
    const at = nextQuotaReset(Date.now())
    const minutes = new Date(at).getMinutes() !== 0
    return l().date(at, minutes ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' })
  }
  /** What today's quota covers against `want` channels. */
  function quotaText(possible: number, want: number): string {
    if (possible === 0) return t('unsubPanel.todayNone', { time: resetTime() })
    if (possible < want) {
      return t('unsubPanel.todayPartial', { n: possible, rest: want - possible, time: resetTime() })
    }
    return t('unsubPanel.todayLeft', { n: possible })
  }
  /** At the confirm step: the project's quota and the account's share, whichever is smaller. */
  const confirmPossible = $derived.by(() => {
    if (!plan) return null
    const project = quotaStatus ? channelsPossible(quotaStatus.unitsLeft, plan.subsCount) : null
    if (accountLeft === null) return project
    return project === null ? accountLeft : Math.min(project, accountLeft)
  })
  /** Before sign-in the Takeout's subscription count stands in for the account's. */
  const possibleToday = $derived(
    quotaStatus ? channelsPossible(quotaStatus.unitsLeft, deck.channels.length) : null,
  )

  // The time left ticks down between channels.
  $effect(() => {
    if (phase !== 'running') return
    const id = setInterval(() => (clock = Date.now()), 1000)
    return () => clearInterval(id)
  })
  const etaText = $derived.by(() => {
    const sec = etaSeconds(startedAt, finishedAt, progress.total, clock)
    if (sec === null) return ''
    const v = etaView(sec)
    if (v.kind === 'soon') return t('unsubPanel.etaSoon')
    if (v.kind === 'seconds') return t('unsubPanel.etaSeconds', { n: v.n })
    return t('unsubPanel.etaTime', { time: l().duration(v.sec) })
  })
  const doneCount = $derived(doneRows.filter((r) => unsubSet.has(r.channelId)).length)

  /** ≈190: 10,000 / 50, minus headroom for the list calls. */
  const perDay = Math.floor(DAILY_QUOTA / DELETE_COST) - 10
  const pct = $derived(progress.total ? Math.round((progress.index / progress.total) * 100) : 0)
  /** The rail's middle: the channel being worked on, or the last one finished. */
  const railAt = $derived(
    plan
      ? Math.min(
          plan.ids.length - 1,
          working ? plan.ids.indexOf(working) : Math.max(0, progress.index - 1),
        )
      : 0,
  )
  const reasonKey = {
    quota: 'flow.reasonQuota',
    limit: 'flow.reasonLimit',
    auth: 'flow.reasonAuth',
    errors: 'flow.reasonErrors',
  } as const

  let focusTarget: HTMLElement | null = $state(null)
  $effect(() => {
    // Each step moves focus to its main button so keyboard and screen-reader users follow along.
    void phase
    void reg
    void tick().then(() => focusTarget?.focus())
  })

  // ---- Motion ----

  /** The step on screen: the last one that was not idle, so a closing modal keeps its content. */
  let lastShown: Phase = 'idle'
  const shownPhase = $derived.by(() => {
    if (phase !== 'idle') lastShown = phase
    return lastShown
  })
  /** Sign-in and listing are one waiting step: no crossfade between them. */
  const stepKey = $derived(shownPhase === 'listing' ? 'auth' : shownPhase)

  // The dialog's height follows the step on screen. Steps stack in one grid cell while they
  // crossfade, so only the newest one is measured.
  const height = new SpringValue(0, SHEET)
  let measured = $state(false)
  let currentStep: HTMLElement | null = null
  function measure(el: HTMLElement) {
    currentStep = el
    const ro = new ResizeObserver(() => {
      if (el !== currentStep) return
      const h = el.offsetHeight
      if (h === 0) return
      height.set(h, opening || !measured || reducedMotion.current)
      measured = true
      opening = false
    })
    ro.observe(el)
    return () => ro.disconnect()
  }

  /** The new step fades in rising 8px; reduced motion fades only. */
  function stepIn(node: Element) {
    void node
    if (reducedMotion.current) return { duration: 120, css: (t: number) => `opacity: ${t}` }
    return {
      delay: 60,
      duration: 200,
      easing: cubicOut,
      css: (t: number, u: number) => `opacity: ${t}; transform: translateY(${u * 8}px)`,
    }
  }
  /** The old step fades out and stops taking clicks and focus at once. */
  function stepOut(node: Element) {
    ;(node as HTMLElement).inert = true
    return {
      duration: reducedMotion.current ? 0 : 120,
      easing: cubicOut,
      css: (t: number) => `opacity: ${t}`,
    }
  }

  // Counts and the progress bar follow their values on springs (instant when a run starts).
  const shownDone = new SpringValue(0)
  const fill = new SpringValue(0)
  $effect(() => {
    const instant = reducedMotion.current || progress.index === 0
    shownDone.set(progress.index, instant)
    fill.set(progress.total ? (progress.index / progress.total) * 100 : 0, instant)
  })
  const shownTargets = new SpringValue(0)
  const shownOpen = new SpringValue(0)
  $effect(() => {
    const instant = !loaded || reducedMotion.current
    shownTargets.set(targets.length, instant)
    shownOpen.set(openCount, instant)
  })
  $effect(() => () => [height, shownDone, fill, shownTargets, shownOpen].forEach((v) => v.stop()))

  const listMove = $derived({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut })
  const listOut = $derived({
    start: 0.96,
    duration: reducedMotion.current ? 0 : 180,
    easing: cubicOut,
  })

  let doneOpen = $state(false)

  /** The start bar is stuck to the bottom of the screen (it sits at bottom: -1px when stuck). */
  let stuck = $state(false)
  function watchStuck(el: HTMLElement) {
    if (typeof IntersectionObserver !== 'function') return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e) stuck = e.intersectionRatio < 1 && e.boundingClientRect.top > 0
      },
      { threshold: [1] },
    )
    io.observe(el)
    return () => io.disconnect()
  }
  // Classic-only (src/classic): set by the classic entry, empty in the arcade design.
  const ClassicPicks = classicParts.Picks
  const UnsubArt = classicParts.UnsubArt
</script>

{#snippet credit()}
  <YouTubeAttribution />
{/snippet}

{#snippet review()}
  {#if picks.length > 0}
    {#if CLASSIC}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="unsub-panel-title" class="section-title">
          {t('picks.title', { n: Math.round(shownOpen.current) })}
        </h2>
        <Segmented
          small
          label={t('classic.picks.view')}
          value={view}
          onchange={setView}
          options={[
            { value: 'grid', label: t('classic.picks.grid') },
            { value: 'list', label: t('classic.picks.list') },
          ]}
        />
      </div>
      <p class="muted small px-1">{t('picks.hint')}</p>
      <ClassicPicks
        channels={picks}
        isUnsub={(id) => unsubSet.has(id)}
        ontoggle={toggle}
        {view}
        disabled={busy}
      />
    {:else}
      <div class="list-head">
        <h2 id="unsub-panel-title" class="sub-title">
          {t('picks.title', { n: Math.round(shownOpen.current) })}
        </h2>
        <p class="small muted">{t('picks.hint')}</p>
      </div>
      <Picks
        channels={picks}
        isUnsub={(id) => unsubSet.has(id)}
        ontoggle={toggle}
        disabled={busy}
      />
    {/if}
  {:else if failedRows.length === 0 && doneRows.length === 0}
    <h2 id="unsub-panel-title" class={CLASSIC ? 'section-title' : 'sub-title'}>
      {t('picks.title', { n: 0 })}
    </h2>
    <p class="muted px-1">{t('result.empty')}</p>
  {/if}
{/snippet}

{#snippet art(pose: 'success' | 'sorry' | 'error' | 'stopped')}
  {#if CLASSIC}<UnsubArt {pose} />{:else}<EndCherry {pose} />{/if}
{/snippet}

<section class="section unsub-panel" aria-labelledby="unsub-panel-title">
  {#if !handedOver}
    <!-- Classic reviews the picks before the start button; arcade after it. -->
    {#if CLASSIC}{@render review()}{/if}
    {#if quotaOut && targets.length + failedRows.length > 0}
      <Alert role={undefined}>
        <Icon name="alert" size={16} />
        <div class="flex flex-col gap-2">
          <AlertTitle>{t('unsubPanel.quotaOutTitle')}</AlertTitle>
          <AlertDescription>
            {t('unsubPanel.quotaOutBody', { n: targets.length + failedRows.length })}
          </AlertDescription>
          {#if onmanual}
            <div class="flex flex-wrap gap-2">
              <Button variant="outline" onclick={onmanual}>{t('unsubPanel.manual')}</Button>
            </div>
          {/if}
        </div>
      </Alert>
    {:else if targets.length > 0}
      {#if possibleToday !== null}
        <p class={CLASSIC ? 'muted small tnum px-1 break-keep' : 'note tnum break-keep'}>
          {quotaText(possibleToday, targets.length)}
        </p>
      {/if}
      <div class="start-bar" class:material={stuck} class:stuck {@attach watchStuck}>
        <Button
          variant={CLASSIC ? undefined : 'unsub'}
          block
          size="lg"
          class="tnum"
          onpointerdown={preload}
          onclick={() => void start(false)}
          disabled={!loaded || busy}
        >
          {resuming
            ? t('unsubPanel.resume', { n: Math.round(shownTargets.current) })
            : t(CLASSIC ? 'classic.picks.start' : 'picks.startYt', {
                n: Math.round(shownTargets.current),
              })}
        </Button>
      </div>
      <!-- Sign-in hands the subscription list to the server: the policy is one tap away. -->
      <p class={CLASSIC ? 'muted small px-1 break-keep' : 'note break-keep'}>
        {#if !CLASSIC}{t('picks.note')}<br />{/if}
        <LegalText text={t('consent.signin', { privacy: slot('privacy') })} />
      </p>
      {#if !CLASSIC}
        {#if onmanual}
          <Button variant="outline" block size="lg" onclick={onmanual} disabled={busy}>
            {t('picks.manualOpen')}
          </Button>
        {/if}
      {/if}
    {/if}
    {#if message}
      <p class="err small" role="status">{message}</p>
    {/if}
    {#if !CLASSIC}{@render review()}{/if}
  {/if}

  {#if failedRows.length > 0}
    <div class={CLASSIC ? 'flex flex-col gap-2' : 'flex flex-col gap-3'}>
      <h3 class={CLASSIC ? 'section-title' : 'sub-title'}>
        {t('unsubPanel.failedTitle', { n: count(failedRows.length) })}
      </h3>
      <ul class="list">
        {#each failedRows as r (r.channelId)}
          <li animate:flip={listMove} out:scale={listOut}>
            <Avatar
              id={r.channelId}
              title={titleOf(r.channelId)}
              src={thumbOf(r.channelId)}
              size="2.5rem"
            />
            <span class="name">{titleOf(r.channelId)}</span>
            <span class="small text-red-ink">{r.error ?? t('unsubPanel.failed')}</span>
          </li>
        {/each}
      </ul>
      <div class={CLASSIC ? 'flex flex-wrap gap-2' : 'flex flex-wrap gap-3'}>
        <Button
          variant="outline"
          onpointerdown={preload}
          onclick={() => void start(true)}
          disabled={busy || quotaOut}
        >
          {t('unsubPanel.retry', { n: failedRows.length })}
        </Button>
        {#if onmanual && !handedOver}
          <Button variant="ghost" onclick={onmanual} disabled={busy}>
            {t('unsubPanel.manual')}
          </Button>
        {/if}
      </div>
    </div>
  {/if}

  {#if doneRows.length > 0}
    <div class="flex flex-col">
      <button
        type="button"
        class="done-toggle"
        aria-expanded={doneOpen}
        aria-controls="unsub-done-list"
        onclick={() => (doneOpen = !doneOpen)}
      >
        {t('unsubPanel.doneTitle', { n: count(doneRows.length) })}
        <Icon name="chevron-down" class="chevron done-chevron" />
      </button>
      {#if doneOpen}
        <div
          id="unsub-done-list"
          class={CLASSIC ? 'flex flex-col gap-2' : 'flex flex-col gap-3'}
          transition:slide={{ duration: reducedMotion.current ? 0 : 220, easing: cubicOut }}
        >
          <p class="muted small px-1">{t('unsubPanel.doneHint')}</p>
          <ul class="list">
            {#each doneRows as r (r.channelId)}
              <li animate:flip={listMove} out:scale={listOut}>
                <Avatar
                  id={r.channelId}
                  title={titleOf(r.channelId)}
                  src={thumbOf(r.channelId)}
                  size="2.5rem"
                />
                <span class="name">
                  {titleOf(r.channelId)}
                  {#if r.error}<span class="muted small block">{r.error}</span>{/if}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  class="text-muted-foreground"
                  href={channelUrl(r.channelId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('unsubPanel.resubscribeLabel', { title: titleOf(r.channelId) })}
                >
                  <Icon name="external" size={18} />
                </Button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  {/if}
</section>

<dialog
  bind:this={dialog}
  class="flow modal-dialog modal-surface"
  aria-label={t('flow.label')}
  {oncancel}
>
  <div class="flow-clip" style:height={measured ? `${height.current}px` : undefined}>
    {#key stepKey}
      <div class="flow-inner" {@attach measure} in:stepIn out:stepOut>
        {#if shownPhase === 'register'}
          {@render closeIcon()}
          {#if reg === 'form' || reg === 'sending'}
            <!-- Clear of the close button in the corner. -->
            <h2 class="pr-10">{t('flow.testerTitle')}</h2>
            <p class="muted">{t('flow.testerBody')}</p>
            <form
              id="tester-form"
              class="tester-form"
              novalidate
              onsubmit={(e) => void submitEmail(e)}
            >
              <label class="small" for="tester-email">{t('flow.testerEmail')}</label>
              <Input
                id="tester-email"
                bind:ref={focusTarget}
                bind:value={regEmail}
                type="email"
                autocomplete="email"
                inputmode="email"
                autocapitalize="off"
                spellcheck={false}
                maxlength={MAX_EMAIL_LENGTH}
                placeholder="name@gmail.com"
                aria-invalid={regError && regErrorOn === 'email' ? true : undefined}
                aria-describedby="tester-note"
                disabled={reg === 'sending'}
              />
              <label class="small mt-2" for="tester-code">{t('flow.testerCode')}</label>
              <Input
                id="tester-code"
                bind:value={regCode}
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                maxlength={MAX_PASSCODE_LENGTH}
                aria-invalid={regError && regErrorOn === 'code' ? true : undefined}
                disabled={reg === 'sending'}
              />
              {#if regError}<p class="small text-red-ink" role="alert">{regError}</p>{/if}
              <p id="tester-note" class="muted small">{t('flow.testerNote')}</p>
            </form>
            <div class="modal-actions">
              <Button variant="outline" onclick={registered}>{t('flow.testerDone')}</Button>
              <Button type="submit" form="tester-form" disabled={reg === 'sending'}>
                {reg === 'sending' ? t('flow.testerSending') : t('flow.testerAsk')}
              </Button>
            </div>
          {:else if reg === 'pending'}
            <div class="flow-center" role="status" aria-live="polite">
              <span class="spinner" aria-hidden="true"></span>
              <h2>{t('flow.testerPendingTitle')}</h2>
              <p class="muted">{t('flow.testerPendingBody')}</p>
            </div>
            <div class="modal-actions">
              <Button bind:ref={focusTarget} variant="outline" onclick={changeEmail}>
                {t('flow.testerChange')}
              </Button>
            </div>
          {:else if reg === 'added'}
            <div class="flow-center" role="status">
              <h2>{t('flow.testerAddedTitle')}</h2>
              <p class="muted">{t('flow.testerWarning')}</p>
            </div>
            <div class="modal-actions">
              <Button bind:ref={focusTarget} onclick={registered}>{t('flow.testerSignIn')}</Button>
            </div>
          {:else}
            <!-- failed, full, slow -->
            <h2 class="pr-10">
              {t(
                reg === 'failed'
                  ? 'flow.testerFailedTitle'
                  : reg === 'full'
                    ? 'flow.testerFullTitle'
                    : 'flow.testerSlowTitle',
              )}
            </h2>
            <p class="muted">
              {t(
                reg === 'failed'
                  ? 'flow.testerFailedBody'
                  : reg === 'full'
                    ? 'flow.testerFullBody'
                    : 'flow.testerSlowBody',
              )}
            </p>
            <div class="modal-actions">
              {#if testerHref && reg !== 'slow'}
                <Button
                  variant="outline"
                  href={testerHref}
                  target={testerHref.startsWith('https:') ? '_blank' : undefined}
                  rel="noopener noreferrer"
                >
                  {t('flow.testerContact')}
                </Button>
              {/if}
              {#if reg === 'full'}
                <Button bind:ref={focusTarget} onclick={closeFlow}>{t('common.close')}</Button>
              {:else}
                <Button bind:ref={focusTarget} onclick={() => follow(readTicket(localStorage))}>
                  {t('flow.testerRecheck')}
                </Button>
              {/if}
            </div>
          {/if}
        {:else if shownPhase === 'auth' || shownPhase === 'listing'}
          <div class="flow-center" role="status" aria-live="polite">
            <span class="spinner" aria-hidden="true"></span>
            <h2>{shownPhase === 'auth' ? t('flow.authTitle') : t('unsubPanel.listing')}</h2>
            {#if shownPhase === 'auth'}<p class="muted">{t('flow.authBody')}</p>{/if}
          </div>
          <div class="modal-actions">
            <Button variant="outline" onclick={closeFlow}>{t('flow.back')}</Button>
          </div>
        {:else if shownPhase === 'confirm' && plan && check}
          <h2>{t('unsubPanel.confirmTitle', { n: plan.ids.length })}</h2>
          <div class="account">
            <Avatar
              id={me?.id ?? 'me'}
              title={me?.title || '?'}
              src={me?.thumbnailUrl}
              size="2.75rem"
            />
            <div class="min-w-0">
              <p class="muted small">{t('flow.signedInAs')}</p>
              <p class="name strong">{me?.title || t('flow.noChannel')}</p>
            </div>
          </div>
          {#if check.verdict === 'match'}
            <p class="ok small">
              <Icon name="check" size={16} />
              <span>{t('flow.match', { overlap: check.overlap, takeout: check.takeout })}</span>
            </p>
          {:else}
            <Alert variant="destructive">
              <Icon name="alert" size={16} />
              <div class="flex flex-col gap-1">
                <AlertTitle>
                  {check.verdict === 'empty' ? t('flow.emptyTitle') : t('flow.mismatchTitle')}
                </AlertTitle>
                <AlertDescription>
                  {check.verdict === 'empty'
                    ? t('flow.emptyBody')
                    : t('flow.mismatchBody', { overlap: check.overlap, takeout: check.takeout })}
                </AlertDescription>
              </div>
            </Alert>
          {/if}
          <div class="flex items-center justify-between gap-3">
            <div class="stack" aria-hidden="true">
              {#each previewIds as id (id)}
                <Avatar {id} title={titleOf(id)} src={thumbOf(id)} size="2.25rem" />
              {/each}
              {#if plan.ids.length > PREVIEW}
                <span class="channel-avatar stack-more tnum">
                  {t('unsubPanel.more', { n: plan.ids.length - PREVIEW })}
                </span>
              {/if}
            </div>
            {#if me?.thumbnailUrl || channelInfo.hasPicture(previewIds)}{@render credit()}{/if}
          </div>
          <div>
            <p class="muted small tnum break-keep">
              {confirmPossible !== null
                ? quotaText(confirmPossible, plan.ids.length)
                : t('unsubPanel.quotaLine', { perDay })}
            </p>
            <details class="quota-how">
              <summary class="muted small">
                {t('unsubPanel.quotaHow')}
                <Icon name="chevron-down" size={16} class="how-chevron" />
              </summary>
              <p class="muted small">
                {t('unsubPanel.quota', {
                  quota,
                  list: Math.ceil(plan.subsCount / 50) || 1,
                  deletes: plan.ids.length,
                  cost: DELETE_COST,
                  daily: quotaStatus?.dailyUnits ?? DAILY_QUOTA,
                })}
              </p>
              {#if accountPerDay > 0}
                <p class="muted small">{t('unsubPanel.accountLimit', { n: accountPerDay })}</p>
              {/if}
            </details>
          </div>
          <p class="small">{t('unsubPanel.irreversible')}</p>
          <div class="modal-actions split">
            <Button
              variant="ghost"
              onpointerdown={preload}
              onclick={() => void start(plan?.retry ?? false)}
            >
              {t('flow.switchAccount')}
            </Button>
            <div class="flex flex-wrap gap-2">
              <Button variant="outline" onclick={closeFlow}>{t('flow.back')}</Button>
              {#if check.verdict === 'match'}
                <Button
                  variant="destructive"
                  bind:ref={focusTarget}
                  onclick={() => void confirmRun()}
                >
                  {t('flow.confirm', { n: plan.ids.length })}
                </Button>
              {/if}
            </div>
          </div>
        {:else if shownPhase === 'running'}
          <div class="flex items-center justify-between gap-3">
            <h2>{t('flow.runningTitle')}</h2>
            {#if plan && channelInfo.hasPicture(plan.ids)}{@render credit()}{/if}
          </div>
          {#if plan}
            <RunRail ids={plan.ids} at={railAt} {statusOf} {titleOf} {thumbOf} />
          {/if}
          <div class="flow-center" role="status" aria-live="polite">
            <p
              class="count tnum"
              aria-label={t('unsubPanel.running', { done: progress.index, total: progress.total })}
            >
              {Math.round(shownDone.current)}<span class="muted">&nbsp;/ {progress.total}</span>
            </p>
            <p class="muted current">{working ? titleOf(working) : ''}</p>
          </div>
          <div
            class="bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total || 1}
            aria-valuenow={progress.index}
            aria-label={t('unsubPanel.progress', { pct })}
          >
            <span
              class="bar-fill"
              style:clip-path="inset(0 {100 - fill.current}% 0 0 round var(--radius-full))"
            ></span>
          </div>
          <div class="flex flex-col gap-1">
            <p class="small tnum eta">{etaText}</p>
            <p class="muted small">
              {cancelling ? t('unsubPanel.stopping') : t('flow.keepOpen')}
            </p>
          </div>
          <div class="modal-actions">
            <Button variant="danger" onclick={cancelRun} disabled={cancelling}>
              {t('unsubPanel.stop')}
            </Button>
          </div>
        {:else if shownPhase === 'end' && ending}
          {#if ending.ending === 'sorry'}
            {@render closeIcon()}
          {/if}
          {#if ending.ending === 'success' && celebrate}
            <Confetti />
          {/if}
          <div class="flow-center">
            {#if ending.ending === 'success' && celebrate}
              {@render art('success')}
              <h2>{t('flow.allDoneTitle')}</h2>
              <p class="muted">{t('flow.allDoneBody', { n: doneCount })}</p>
            {:else if ending.ending === 'success'}
              {@render art('success')}
              <h2>{t('flow.successTitle')}</h2>
              <p class="muted">{t('flow.successBody', { n: ending.done })}</p>
            {:else if ending.ending === 'sorry'}
              {@render art('sorry')}
              <h2>{t('flow.sorryTitle', { n: ending.left })}</h2>
              <p class="muted">
                {#if ending.done > 0}{t('flow.sorryDone', { n: ending.done })}{/if}
                {ending.reason ? t(reasonKey[ending.reason]) : ''}
              </p>
            {:else}
              {@render art('stopped')}
              <h2>{t('flow.stoppedTitle')}</h2>
              <p class="muted">{t('flow.stoppedBody', { done: ending.done, left: ending.left })}</p>
            {/if}
          </div>
          {#if ranDone.length > 0}
            <div class="keepsake">
              <div class="stack keep-stack" aria-hidden="true">
                {#each ranDone.slice(0, KEEP_PREVIEW) as id (id)}
                  <Avatar {id} title={titleOf(id)} src={thumbOf(id)} size="2rem" />
                {/each}
                {#if ranDone.length > KEEP_PREVIEW}
                  <span class="channel-avatar keep-more tnum">
                    {t('unsubPanel.more', { n: ranDone.length - KEEP_PREVIEW })}
                  </span>
                {/if}
              </div>
              <div class="keep-text">
                <div class="flex items-center gap-1">
                  <p id="keepsake-title" class="keep-title break-keep">
                    {t('flow.saveListTitle', { n: ranDone.length })}
                  </p>
                  {#if channelInfo.hasPicture(ranDone.slice(0, KEEP_PREVIEW))}{@render credit()}{/if}
                </div>
                {#key saveState}
                  <p
                    class={cn(
                      'small break-keep',
                      saveState === 'failed' ? 'text-red-ink' : 'muted',
                    )}
                    role={saveState === 'idle' ? undefined : 'status'}
                    in:swapIn
                  >
                    {saveState === 'saved'
                      ? t('result.saved')
                      : saveState === 'failed'
                        ? t('result.saveFailed')
                        : t('flow.saveListHint')}
                  </p>
                {/key}
              </div>
              <Button
                variant="outline"
                size={CLASSIC ? undefined : 'sm'}
                aria-describedby="keepsake-title"
                onclick={saveList}
              >
                {#key saveState === 'saved'}
                  <span class="swap" in:swapIn>
                    <Icon name={saveState === 'saved' ? 'check' : 'download'} size={16} />
                  </span>
                {/key}
                {t('flow.save')}
              </Button>
            </div>
          {/if}
          <div class="modal-actions" class:split={ending.ending === 'success'}>
            {#if ending.ending === 'success'}
              <Button variant="ghost" onclick={() => void shareApp()}>
                {#key shareState}
                  <span class="swap" in:swapIn>
                    <Icon name={shareState === 'copied' ? 'check' : 'share'} size={16} />
                    {shareState === 'copied'
                      ? t('result.shareCopied')
                      : shareState === 'failed'
                        ? t('flow.shareFailed')
                        : t('result.share')}
                  </span>
                {/key}
              </Button>
            {/if}
            {#if ending.ending === 'sorry'}
              {#if ending.reason !== 'quota' && ending.reason !== 'limit'}
                <Button
                  variant="outline"
                  onpointerdown={preload}
                  onclick={() => void start(ending?.reason === 'errors')}
                >
                  {t('common.retry')}
                </Button>
              {/if}
              <Button bind:ref={focusTarget} onclick={handOver}>
                {t('flow.continueManual', { n: ending.left })}
              </Button>
            {:else}
              <Button bind:ref={focusTarget} onclick={closeFlow}>{t('common.ok')}</Button>
            {/if}
          </div>
        {:else if shownPhase === 'error'}
          {@render closeIcon()}
          <div class="flow-center">
            {@render art('error')}
            <h2>{t('flow.errorTitle')}</h2>
            <p class="muted">{failure}</p>
            <p class="muted small">{t('flow.errorHint')}</p>
          </div>
          <div class="modal-actions">
            {#if onmanual}
              <Button variant="outline" onclick={handOver}>{t('unsubPanel.manual')}</Button>
            {/if}
            <Button
              bind:ref={focusTarget}
              onpointerdown={preload}
              onclick={() => void start(lastRetry)}
            >
              {t('common.retry')}
            </Button>
          </div>
        {/if}
      </div>
    {/key}
  </div>
</dialog>

{#snippet closeIcon()}
  <Button
    variant="ghost"
    size="icon"
    class="absolute top-2 right-2 text-muted-foreground"
    aria-label={t('common.close')}
    onclick={closeFlow}
  >
    <Icon name="x" size={20} />
  </Button>
{/snippet}

<style>
  .unsub-panel {
    gap: var(--space-3);
  }
  .unsub-panel p,
  .flow p {
    margin: 0;
  }
  /* The start button stays in reach while the picks are longer than the screen. Sticky inside the
     panel, so it follows the list down; bottom: -1px lets an observer tell when it is stuck, and
     only then does it take the material and a hairline. */
  .start-bar {
    position: sticky;
    bottom: -1px;
    z-index: 2;
    margin-inline: calc(var(--space-4) * -1);
    padding: var(--space-2) var(--space-4) calc(var(--space-2) + 1px);
    border-top: 2px solid transparent;
  }
  .start-bar.stuck {
    border-top-color: var(--line);
    padding-bottom: calc(max(var(--space-2), env(safe-area-inset-bottom)) + 1px);
  }
  /* One quiet line next to a button. */
  .note {
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: var(--leading-compact);
    text-align: center;
  }
  .sub-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-22);
    font-weight: 400;
    line-height: var(--leading-snug);
    text-wrap: balance;
  }
  .list-head {
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    margin-top: var(--space-3);
    padding: 0 var(--space-1);
  }
  .list-head p {
    color: var(--ink-3);
  }
  .ok {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    color: var(--ink-2);
    line-height: var(--leading-normal);
  }
  /* Matching the account is a fact, not a decision: neutral check. */
  .ok :global(svg) {
    flex: none;
    margin-top: var(--space-half);
    color: var(--fg);
  }
  .err {
    padding: 0 var(--space-1);
    color: var(--red-ink);
  }
  .name {
    overflow-wrap: anywhere;
    flex: 1 1 10rem;
    min-width: 0;
    font-size: var(--text-base);
    font-weight: 600;
  }
  .strong {
    font-weight: 700;
  }
  .block {
    display: block;
  }
  .done-toggle {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 48px;
    padding: 0 var(--space-1);
    color: var(--ink-2);
    font-weight: 700;
    text-align: left;
  }
  .done-toggle :global(.done-chevron) {
    transition: transform var(--dur) var(--ease-out);
  }
  .done-toggle[aria-expanded='true'] :global(.done-chevron) {
    transform: rotate(180deg);
  }
  .list > li {
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-3);
  }

  .flow {
    width: min(30rem, calc(100vw - 2rem));
  }
  /* The dialog is one step lighter than the page in dark: the profile ring follows it. */
  .flow :global(.channel-avatar) {
    box-shadow:
      0 0 0 3px var(--float),
      0 0 0 5px var(--line);
  }
  /* Steps share one grid cell so the old and new one overlap while they crossfade. */
  .flow-clip {
    display: grid;
    overflow: hidden;
  }
  .flow-inner {
    grid-area: 1 / 1;
    align-self: start;
    position: relative;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-6);
  }
  .flow h2 {
    font-family: var(--font-display);
    font-size: var(--text-26);
    font-weight: 400;
    line-height: var(--leading-snug);
    text-wrap: balance;
  }
  .tester-form {
    display: grid;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  .flow-center {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    text-align: center;
  }
  .flow .modal-actions {
    margin-top: var(--space-2);
  }
  .modal-actions.split {
    justify-content: space-between;
  }
  .account {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--tint);
  }
  /* Overlapping avatars, ending in "+n". */
  .stack {
    display: flex;
    align-items: center;
    padding-left: var(--space-2);
  }
  .stack > :global(.channel-avatar) {
    margin-left: calc(var(--space-2) * -1);
  }
  .stack-more {
    --avatar-size: 2.25rem;
    --avatar-font: var(--text-xs);
    background: var(--tint);
    color: var(--ink-2);
    font-weight: 700;
  }
  /* The ending's saved-list panel: a tinted tile (as in the threshold sheet) holding the channels
     that went, what the file is for, and its save button. It drops the avatars when narrow. */
  .keepsake {
    container-type: inline-size;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--tint);
  }
  .keep-stack {
    flex: none;
  }
  /* The profile rings take the tile's colour, so the stack reads as cut out of it. */
  .keepsake .keep-stack > :global(.channel-avatar) {
    box-shadow: 0 0 0 3px var(--tint);
  }
  .keep-more {
    --avatar-size: 2rem;
    --avatar-font: var(--text-2xs);
    background: var(--raised);
    color: var(--ink-2);
    font-weight: 800;
  }
  .keep-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-half);
    min-width: 0;
    text-align: left;
  }
  .keep-title {
    font-size: var(--text-md);
    font-weight: 800;
    line-height: var(--leading-compact);
  }
  @container (max-width: 22rem) {
    .keep-stack {
      display: none;
    }
  }
  /* A button's label and icon swap as one piece. */
  .swap {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .quota-how summary {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    width: fit-content;
    min-height: 48px;
    cursor: pointer;
    list-style: none;
  }
  .quota-how summary::-webkit-details-marker {
    display: none;
  }
  .quota-how :global(.how-chevron) {
    transition: transform var(--dur) var(--ease-out);
  }
  .quota-how[open] :global(.how-chevron) {
    transform: rotate(180deg);
  }
  .count {
    font-family: var(--font-display);
    font-size: var(--text-56);
    font-weight: 400;
    line-height: var(--leading-none);
  }
  /* Empty until two channels are done: the line keeps its height so nothing jumps. */
  .eta {
    min-height: 1.5em;
  }
  .current {
    min-height: 1.5em;
    overflow-wrap: anywhere;
  }
  /* The deck's progress bar: 16px, blue. */
  .bar {
    height: 1rem;
    border-radius: var(--radius-full);
    background: var(--tint);
    overflow: hidden;
  }
  /* Clipped, not resized: the round end keeps its shape and nothing is laid out again. */
  .bar-fill {
    display: block;
    height: 100%;
    background: var(--blue);
  }
  .spinner {
    width: 1.75rem;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 3px solid var(--line);
    border-top-color: var(--blue);
    animation: spin 800ms linear infinite;
    margin-bottom: var(--space-2);
  }
  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }
  /* Still: a full ring with a darker quarter, no rotation. The title says it is waiting. */
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
    .done-toggle :global(.done-chevron),
    .quota-how :global(.how-chevron) {
      transition: none;
    }
  }

  /* Classic design */
  :global([data-design='classic']) .start-bar {
    border-top-width: 1px;
  }
  :global([data-design='classic']) .name {
    font-size: inherit;
    font-weight: inherit;
  }
  :global([data-design='classic']) .strong {
    font-weight: 500;
  }
  :global([data-design='classic']) .done-toggle {
    color: inherit;
    font-weight: 500;
  }
  :global([data-design='classic']) .flow :global(.channel-avatar) {
    box-shadow: none;
  }
  :global([data-design='classic']) .flow h2 {
    font-family: inherit;
    font-size: var(--text-xl);
    font-weight: 700;
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
    text-wrap: wrap;
  }
  :global([data-design='classic']) .account {
    padding: 0;
    border-radius: 0;
    background: none;
  }
  /* Each avatar in a stack is ringed in the surface colour (the tile's in the keepsake). */
  :global([data-design='classic']) .stack > :global(.channel-avatar) {
    outline: 2px solid var(--surface);
  }
  :global([data-design='classic']) .keepsake .keep-stack > :global(.channel-avatar) {
    box-shadow: none;
    outline-color: var(--surface-2);
  }
  :global([data-design='classic']) .stack-more {
    color: var(--fg);
    font-weight: 500;
  }
  :global([data-design='classic']) .keep-more {
    color: var(--fg);
    font-weight: 600;
  }
  :global([data-design='classic']) .keep-text {
    text-align: inherit;
  }
  :global([data-design='classic']) .keep-title {
    font-size: inherit;
    font-weight: 600;
    line-height: var(--leading-snug);
    letter-spacing: var(--tracking-snug);
  }
  :global([data-design='classic']) .count {
    font-family: inherit;
    font-size: var(--text-4xl);
    font-weight: 700;
    letter-spacing: var(--tracking-tight);
  }
  :global([data-design='classic']) .bar {
    height: 0.375rem;
  }
  :global([data-design='classic']) .bar-fill {
    background: var(--fg);
  }
  :global([data-design='classic']) .spinner {
    border: 2px solid var(--border);
    border-top-color: var(--fg);
  }
</style>
