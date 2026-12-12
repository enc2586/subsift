<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import FormatSplit from './FormatSplit.svelte'
  import Icon from './Icon.svelte'
  import { onMount } from 'svelte'
  import { loadEvents } from '../lib/db'
  import type { ImportMeta } from '../lib/db'
  import { computeInsights, LATE_NIGHT_END_HOUR } from '../lib/insights'
  import type { ChannelCount, Insights } from '../lib/insights'
  import { count, formatDuration, pct, ymd } from '../lib/format'
  import type { ChannelReport } from '../lib/types'
  import Header from './Header.svelte'

  interface Props {
    /** Subscribed channels (for names and the subscribed flag). */
    channels: ChannelReport[]
    meta: ImportMeta
    onback: () => void
  }

  let { channels, meta, onback }: Props = $props()

  let ins = $state.raw<Insights | null>(null)
  let loading = $state(true)
  let error = $state('')

  onMount(() => {
    void (async () => {
      try {
        const events = await loadEvents()
        ins = computeInsights(events, channels, {
          tzOffsetMinutes: -new Date().getTimezoneOffset(),
          videoDurations: meta.videoDurations,
        })
      } catch (e) {
        error = e instanceof Error ? e.message : String(e)
      } finally {
        loading = false
      }
    })()
  })

  const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
  const day = (s: string) => s.replaceAll('-', '. ')
  const hourLabel = (h: number) => `${h}시`

  /** Text shown under a chart for the mark the user pointed at or tapped. */
  let heatTip = $state('')
  let monthTip = $state('')

  const heatMax = $derived(ins ? Math.max(1, ...ins.heatmap.flat()) : 1)
  const monthMax = $derived(ins ? Math.max(1, ...ins.monthly.map((m) => m.watches)) : 1)
  const peak = $derived.by(() => {
    if (!ins) return null
    let best = { wd: 0, h: 0, n: -1 }
    ins.heatmap.forEach((row, wd) =>
      row.forEach((n, h) => {
        if (n > best.n) best = { wd, h, n }
      }),
    )
    return best
  })
  const peakHour = $derived(ins ? ins.byHour.indexOf(Math.max(...ins.byHour)) : 0)
  const peakWeekday = $derived(ins ? ins.byWeekday.indexOf(Math.max(...ins.byWeekday)) : 0)
  const topMax = $derived(ins?.topChannels365d[0]?.watches ?? 1)
  const unsubMax = $derived(ins?.unsubscribedTop365d[0]?.watches ?? 1)

  const name = (c: ChannelCount) => c.title ?? '(이름 없음)'
  const channelUrl = (id: string) => `https://www.youtube.com/channel/${encodeURIComponent(id)}`
  const monthLabel = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`
</script>

<main class="screen">
  <Header title="내 시청 통계" back={onback} backLabel="요약으로" />

  {#if loading}
    <p class="muted">계산하는 중…</p>
  {:else if error}
    <p class="err">통계를 계산하지 못했어요: {error}</p>
  {:else if !ins}
    <p class="muted">시청 기록이 없어요.</p>
  {:else}
    <p class="muted period">
      {ymd(ins.firstAt)} ~ {ymd(ins.lastAt)} · {count(ins.days)}일 · 구독 채널 외 시청도 포함
    </p>

    <section class="tiles panel" aria-label="요약">
      <div class="tile">
        <span class="label">총 시청</span>
        <b class="num tnum">{count(ins.watches)}회</b>
        <span class="sub">영상 {count(ins.uniqueVideos)}개 · 채널 {count(ins.channels)}개</span>
      </div>
      <div class="tile">
        <span class="label">시청한 날 하루 평균</span>
        <b class="num tnum">{count(ins.watches / ins.activeDays)}회</b>
        <span class="sub">{count(ins.activeDays)}일 중 {pct(ins.activeDays / ins.days)} 시청</span>
      </div>
      <div class="tile">
        <span class="label">구독 채널 비중</span>
        <b class="num tnum">{pct(ins.subscribedShare)}</b>
      </div>
      <div class="tile">
        <span class="label">다시 본 비율</span>
        <b class="num tnum">{pct(ins.rewatches / ins.watches)}</b>
        <span class="sub">{count(ins.rewatches)}회는 본 영상을 또 봄</span>
      </div>
      <div class="tile">
        <span class="label">심야 시청 (0~{LATE_NIGHT_END_HOUR}시)</span>
        <b class="num tnum">{pct(ins.lateNightShare)}</b>
        <span class="sub">주말 비중 {pct(ins.weekendShare)}</span>
      </div>
      <div class="tile">
        <span class="label">최장 연속 시청</span>
        <b class="num tnum">{count(ins.longestStreak?.days ?? 0)}일</b>
        <span class="sub">
          {#if ins.longestStreak}{day(ins.longestStreak.endDay)}까지{/if}
          {#if ins.currentStreak > 1}· 지금 {count(ins.currentStreak)}일째{/if}
        </span>
      </div>
      <div class="tile">
        <span class="label">한 번에 보는 양</span>
        <b class="num tnum">평균 {ins.sessions.avgVideos.toFixed(1)}개</b>
        <span class="sub">
          세션 {count(ins.sessions.count)}번 · 10개 이상 몰아보기 {count(ins.sessions.binges)}번
        </span>
      </div>
      {#if ins.sessions.longest}
        <div class="tile">
          <span class="label">가장 길게 본 날</span>
          <b class="num tnum">연속 {count(ins.sessions.longest.videos)}개</b>
          <span class="sub">
            {ymd(ins.sessions.longest.start)} · 약 {formatDuration(
              (ins.sessions.longest.end - ins.sessions.longest.start) / 1000,
            )}
          </span>
        </div>
      {/if}
      {#if ins.busiestDay}
        <div class="tile">
          <span class="label">가장 많이 본 하루</span>
          <b class="num tnum">{count(ins.busiestDay.watches)}회</b>
          <span class="sub">{day(ins.busiestDay.day)}</span>
        </div>
      {/if}
      <div class="tile">
        <span class="label">새로 본 채널 (90일)</span>
        <b class="num tnum">{count(ins.newChannels90d)}개</b>
        <span class="sub">1년 시청의 {pct(ins.top10Share365d)}가 상위 10개 채널</span>
      </div>
      {#if ins.durations}
        <div class="tile">
          <span class="label">1년 시청 시간 (추정)</span>
          <b class="num tnum">약 {formatDuration(ins.durations.watchSec365d)}</b>
          <span class="sub">길이를 아는 {pct(ins.durations.coverage)}만, 영상 길이 합계</span>
        </div>
      {/if}
    </section>

    <section class="section">
      <h2>숏폼 · 롱폼</h2>
      <div class="panel">
        <FormatSplit
          rows={[
            {
              label: '지난 1년',
              ...ins.formats.last365d,
              total: ins.watches365d,
            },
            { label: '전체', ...ins.formats.all, total: ins.watches },
          ]}
        />
      </div>
    </section>

    <section class="section">
      <h2>언제 보나요</h2>
      <div class="panel">
        {#if peak}
          <p class="muted lead">
            {`가장 많이 보는 요일은 ${WEEKDAYS[peakWeekday]}요일, 시간대는 ${hourLabel(peakHour)}예요.`}
          </p>
        {/if}
        <div class="heat" role="img" aria-label="요일과 시간대별 시청 횟수">
          <span></span>
          {#each Array.from({ length: 24 }, (_, h) => h) as h (h)}
            <span class="hx">{h % 6 === 0 ? h : ''}</span>
          {/each}
          {#each ins.heatmap as row, wd (wd)}
            <span class="wd">{WEEKDAYS[wd]}</span>
            {#each row as n, h (h)}
              <button
                type="button"
                class="cell"
                tabindex="-1"
                style:--v={n / heatMax}
                aria-label="{WEEKDAYS[wd]}요일 {hourLabel(h)} {count(n)}회"
                onpointerenter={() =>
                  (heatTip = `${WEEKDAYS[wd]}요일 ${hourLabel(h)}: ${count(n)}회`)}
                onclick={() => (heatTip = `${WEEKDAYS[wd]}요일 ${hourLabel(h)}: ${count(n)}회`)}
              ></button>
            {/each}
          {/each}
        </div>
        <div class="legend muted" aria-hidden="true">
          <span>적음</span>
          {#each [0, 0.25, 0.5, 0.75, 1] as v (v)}<i style:--v={v}></i>{/each}
          <span>많음 ({count(heatMax)}회)</span>
        </div>
        <p class="tip muted" aria-live="polite">{heatTip || '칸을 누르면 횟수가 나와요.'}</p>
      </div>
    </section>

    <section class="section">
      <h2>달마다</h2>
      <div class="panel">
        <div class="bars" role="img" aria-label="월별 시청 횟수">
          {#each ins.monthly as m (m.month)}
            <button
              type="button"
              class="bar"
              tabindex="-1"
              style:--h={m.watches / monthMax}
              aria-label="{monthLabel(m.month)} {count(m.watches)}회"
              onpointerenter={() =>
                (monthTip = `${monthLabel(m.month)}: ${count(m.watches)}회 · 구독 채널 ${pct(m.watches ? m.subscribedWatches / m.watches : 0)} · 채널 ${count(m.channels)}개 (새 채널 ${count(m.newChannels)}개)`)}
              onclick={() =>
                (monthTip = `${monthLabel(m.month)}: ${count(m.watches)}회 · 구독 채널 ${pct(m.watches ? m.subscribedWatches / m.watches : 0)} · 채널 ${count(m.channels)}개 (새 채널 ${count(m.newChannels)}개)`)}
            ></button>
          {/each}
        </div>
        <div class="axis muted">
          <span>{monthLabel(ins.monthly[0].month)}</span>
          <span>최대 {count(monthMax)}회</span>
          <span>{monthLabel(ins.monthly[ins.monthly.length - 1].month)}</span>
        </div>
        <p class="tip muted" aria-live="polite">{monthTip || '막대를 누르면 자세히 나와요.'}</p>
        <details>
          <summary>
            표로 보기
            <Icon name="chevron-down" size={16} class="chev" />
          </summary>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>월</th><th>시청</th><th>구독 채널</th><th>채널</th><th>새 채널</th>
                  {#if ins.formats.all.short + ins.formats.all.long > 0}<th>숏폼</th><th>
                      롱폼
                    </th>{/if}
                </tr>
              </thead>
              <tbody>
                {#each ins.monthly as m, i (m.month)}
                  <tr>
                    <td>{m.month}</td>
                    <td>{count(m.watches)}</td>
                    <td>{pct(m.watches ? m.subscribedWatches / m.watches : 0)}</td>
                    <td>{count(m.channels)}</td>
                    <td>{count(m.newChannels)}</td>
                    {#if ins.formats.all.short + ins.formats.all.long > 0}
                      <td>{count(ins.formatsByMonth[i].short)}</td>
                      <td>{count(ins.formatsByMonth[i].long)}</td>
                    {/if}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </section>

    <section class="section">
      <h2>1년 동안 많이 본 채널</h2>

      <ol class="list rank">
        {#each ins.topChannels365d as c (c.channelId)}
          <li>
            <a href={channelUrl(c.channelId)} target="_blank" rel="noopener noreferrer">
              {name(c)}
            </a>
            {#if !c.subscribed}<span class="badge">구독 안 함</span>{/if}
            <span class="n tnum">{count(c.watches)}회</span>
            <span class="meter" style:--w={c.watches / topMax}></span>
          </li>
        {/each}
      </ol>
    </section>

    {#if ins.unsubscribedTop365d.length > 0}
      <section class="section">
        <h2>구독 안 했는데 자주 보는 채널</h2>

        <ol class="list rank">
          {#each ins.unsubscribedTop365d as c (c.channelId)}
            <li>
              <a href={channelUrl(c.channelId)} target="_blank" rel="noopener noreferrer">
                {name(c)}
              </a>
              <span class="n tnum">{count(c.watches)}회</span>
              <span class="meter" style:--w={c.watches / unsubMax}></span>
            </li>
          {/each}
        </ol>
      </section>
    {/if}

    {#if ins.topVideos.length > 0}
      <section class="section">
        <h2>여러 번 본 영상</h2>

        <ol class="list videos">
          {#each ins.topVideos as v (v.videoId)}
            <li>
              <a
                href="https://www.youtube.com/watch?v={encodeURIComponent(v.videoId)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                {v.title || '(제목 없음)'}
              </a>
              <span class="muted">{v.channelTitle ?? ''} · {count(v.watches)}번</span>
            </li>
          {/each}
        </ol>
      </section>
    {/if}

    <p class="muted note">시청 시간은 영상 길이를 더한 추정치예요. 30분 넘게 쉬면 세션을 나눠요.</p>
  {/if}
  <AdSlot placement="insights" />
</main>

<style>
  .period {
    margin: -0.5rem 0 0;
    font-size: 0.8125rem;
  }
  .err {
    color: var(--unsub);
  }
  .lead {
    margin: 0 0 1rem;
    font-size: 0.875rem;
  }

  /* Headline numbers: one surface, label/value rows split by hairlines. */
  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 2rem;
    padding: 0 1.25rem;
  }
  .tile {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: 1rem;
    padding: 0.875rem 0;
    border-bottom: 1px solid var(--border);
  }
  .tile .label {
    grid-column: 1;
    grid-row: 1;
    font-size: 0.875rem;
    color: var(--muted);
  }
  .tile .num {
    grid-column: 2;
    grid-row: 1;
    font-size: 1.0625rem;
    font-weight: 650;
    letter-spacing: -0.01em;
    text-align: right;
    white-space: nowrap;
  }
  .tile .sub {
    grid-column: 1 / -1;
    grid-row: 2;
    margin-top: 0.125rem;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .tile .sub:empty {
    display: none;
  }
  /* The last row of each column has no rule under it. */
  .tile:nth-last-child(1),
  .tile:nth-last-child(2):nth-child(odd) {
    border-bottom: 0;
  }
  @media (max-width: 34rem) {
    .tiles {
      grid-template-columns: minmax(0, 1fr);
    }
    .tile:nth-last-child(2):nth-child(odd) {
      border-bottom: 1px solid var(--border);
    }
  }

  /* 7 x 24 heatmap: one hue, light to dark. */
  .heat {
    display: grid;
    grid-template-columns: 1.25rem repeat(24, minmax(0, 1fr));
    gap: 3px;
    font-size: 0.6875rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .hx {
    text-align: left;
    line-height: 1.6;
    overflow: visible;
    white-space: nowrap;
  }
  .wd {
    display: grid;
    place-items: center start;
  }
  .cell {
    aspect-ratio: 1;
    min-height: 0;
    padding: 0;
    border-radius: 4px;
    background: color-mix(in oklab, var(--accent) calc(var(--v) * 100%), var(--surface-2));
  }
  .cell:hover {
    outline: 2px solid var(--fg);
    outline-offset: -1px;
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 3px;
    margin-top: 0.75rem;
    font-size: 0.6875rem;
  }
  .legend span {
    margin: 0 0.25rem;
  }
  .legend span:first-child {
    margin-left: 0;
  }
  .legend i {
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 3px;
    background: color-mix(in oklab, var(--accent) calc(var(--v) * 100%), var(--surface-2));
  }
  .tip {
    margin: 0.75rem 0 0;
    font-size: 0.8125rem;
    min-height: 1.3em;
  }

  .bars {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 8rem;
    border-bottom: 1px solid var(--border);
  }
  .bar {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .bar::before {
    content: '';
    width: min(100%, 10px);
    height: calc(var(--h) * 100%);
    min-height: 1px;
    border-radius: 3px 3px 0 0;
    background: var(--accent);
  }
  @media (hover: hover) {
    .bar:hover::before {
      opacity: 0.7;
    }
  }
  .axis {
    display: flex;
    justify-content: space-between;
    font-size: 0.6875rem;
    margin-top: 0.375rem;
    font-variant-numeric: tabular-nums;
  }
  details {
    margin-top: 0.5rem;
    border-top: 1px solid var(--border);
  }
  summary {
    cursor: pointer;
    min-height: 48px;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.875rem;
    font-weight: 550;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  details :global(.chev) {
    color: var(--muted);
    transition: transform var(--dur-fast) ease-out;
  }
  details[open] :global(.chev) {
    transform: rotate(180deg);
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    text-align: right;
    padding: 0.5rem 0.375rem;
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  th {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--muted);
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
  tbody tr:last-child td {
    border-bottom: 0;
  }

  /* Rankings: name and count on one line, a thin proportion rule under it. */
  .rank > li,
  .videos > li {
    min-height: 0;
  }
  .rank > li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    column-gap: 0.75rem;
    row-gap: 0.375rem;
    padding: 0.75rem 1rem;
  }
  .rank a,
  .videos a {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--fg);
    text-decoration: none;
    font-size: 0.9375rem;
  }
  .rank a:hover,
  .videos a:hover {
    text-decoration: underline;
  }
  .rank li:not(:has(.badge)) .n {
    grid-column: 3;
  }
  .n {
    font-size: 0.875rem;
    color: var(--muted);
  }
  .meter {
    grid-column: 1 / -1;
    height: 3px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--accent) 65%, transparent);
    width: calc(var(--w) * 100%);
    min-width: 2px;
  }
  .videos > li {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.125rem;
    padding: 0.75rem 1rem;
  }
  .videos .muted {
    font-size: 0.8125rem;
  }
  .note {
    font-size: 0.8125rem;
    padding: 0 0.25rem;
  }
</style>
