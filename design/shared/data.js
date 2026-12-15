/**
 * Made-up data for the design boards. Every board shows the same numbers so the directions can
 * be compared fairly. Nothing here is real: channel names and handles are invented.
 *
 * `tone` (0–7) picks an avatar color from the direction's own avatar palette.
 * `group`: never | stale | rare | frequent (the app's 본 적 없음 / 오래 안 봄 / 뜸함 / 자주 봄)
 * `rec`:   unsub | keep | hold (구독 취소 추천 / 유지 추천 / 판단 보류)
 */

const NAMES = [
  ['주말 요리 연구소', 'weekendcooklab', 'frequent'],
  ['옛날 게임 리뷰', 'oldgamereview', 'stale'],
  ['하루 10분 영어', 'tenminenglish', 'rare'],
  ['새벽 코딩 라이브', 'dawncoding', 'never'],
  ['고양이 세 마리', 'threecats', 'frequent'],
  ['동네 빵집 탐방', 'breadwalk', 'rare'],
  ['매일 홈트', 'dailyhomefit', 'stale'],
  ['느긋한 캠핑', 'slowcamping', 'rare'],
  ['우주 이야기', 'spacetalk', 'frequent'],
  ['한입 경제', 'biteeconomy', 'frequent'],
  ['레트로 음악다방', 'retromusiccafe', 'stale'],
  ['식물 집사 일기', 'plantbutler', 'never'],
  ['자전거 출근길', 'bikecommute', 'rare'],
  ['보드게임 하는 밤', 'boardgamenight', 'frequent'],
  ['오늘의 미술관', 'todaymuseum', 'rare'],
  ['강아지 훈련소', 'pupschool', 'stale'],
  ['10분 요가', 'tenminyoga', 'never'],
  ['도시 산책', 'citywalk', 'rare'],
  ['만화 그리는 밤', 'drawingnight', 'frequent'],
  ['과학 실험실', 'sciencelab', 'frequent'],
  ['여행 가방 싸는 법', 'packinglab', 'frequent'],
  ['밤샘 라디오', 'allnightradio', 'frequent'],
  ['집밥 일기', 'homemealdiary', 'frequent'],
  ['손뜨개 교실', 'knitclass', 'stale'],
  ['축구 하이라이트', 'footballclips', 'frequent'],
  ['기타 독학', 'guitarself', 'frequent'],
  ['역사 한 컷', 'historycut', 'frequent'],
  ['카페 브이로그', 'cafevlog', 'frequent'],
  ['수학 쉽게', 'matheasy', 'frequent'],
  ['캠핑카 일주', 'campervan', 'frequent'],
  ['프라모델 공방', 'plamodelshop', 'frequent'],
  ['아침 뉴스 요약', 'morningbrief', 'frequent'],
  ['피아노 연습실', 'pianoroom', 'never'],
  ['낚시 가는 날', 'fishingday', 'stale'],
  ['일본어 한 마디', 'japaneseword', 'rare'],
  ['사진 잘 찍는 법', 'photohow', 'rare'],
  ['맛집 지도', 'foodmap', 'frequent'],
  ['운동화 수집가', 'sneakercollector', 'frequent'],
  ['별 보는 사람', 'stargazer', 'frequent'],
  ['빈티지 옷장', 'vintagecloset', 'frequent'],
]

// Small deterministic PRNG so every load shows the same numbers.
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const SUBS = ['8.2만명', '1.4만명', '23만명', '3,900명', '97만명', '5.1만명', '41만명', '12만명']
const LAST = {
  frequent: ['3일 전', '어제', '오늘', '5일 전'],
  rare: ['4개월 전', '8개월 전'],
  stale: ['1년 전', '2년 전', '3년 전'],
  never: ['없음'],
}

/** 36 months of watch counts, oldest first (2023-12 … 2026-11). */
function months(group, r) {
  return Array.from({ length: 36 }, (_, i) => {
    if (group === 'never') return 0
    if (group === 'stale') return i < 14 ? Math.round(r() * 6) : 0
    if (group === 'rare') return r() < 0.12 ? 1 : 0
    return Math.round(3 + r() * 9 + (i > 26 ? 3 : 0))
  })
}

export const channels = NAMES.map(([name, handle, group], i) => {
  const r = rng(i * 97 + 13)
  const m = months(group, r)
  const w365 = m.slice(-12).reduce((a, b) => a + b, 0)
  const w90 = m.slice(-3).reduce((a, b) => a + b, 0)
  const total = m.reduce((a, b) => a + b, 0) + (group === 'frequent' ? 40 : 0)
  return {
    id: `ch${i}`,
    name,
    handle: `@${handle}`,
    initial: [...name][0],
    tone: i % 8,
    group,
    rec: group === 'frequent' ? 'keep' : group === 'rare' ? 'hold' : 'unsub',
    subs: SUBS[i % SUBS.length],
    w90,
    w365,
    total,
    last: LAST[group][i % LAST[group].length],
    /** Of the channel's 6 most recent uploads, how many were watched. */
    recentWatched: group === 'frequent' ? 3 + (i % 3) : 0,
    months: m,
  }
})

// Hand-tuned numbers for the channels that show up big on the deck mock.
Object.assign(channels[1], {
  w90: 0,
  w365: 0,
  total: 6,
  last: '2년 전',
  recentWatched: 0,
  subs: '8.2만명',
})
Object.assign(channels[0], { w90: 31, w365: 128, total: 212, last: '3일 전', recentWatched: 5 })
Object.assign(channels[2], { w90: 0, w365: 2, total: 9, last: '8개월 전', recentWatched: 0 })
Object.assign(channels[7], { w90: 0, w365: 1, total: 4, last: '11개월 전' })

export const byId = Object.fromEntries(channels.map((c) => [c.id, c]))

/** Why the card leans the way it does: the first two reasons from assess.ts, in its words. */
export const reasons = {
  ch1: ['마지막 시청 2년 전', '채널 최근 영상 6개 중 본 영상이 없어요'],
  ch0: ['지난 90일 31회 시청', '구독 40개 중 시청 2위 (상위 5%)'],
  ch2: ['지난 1년 시청 2회뿐', '마지막 시청 8개월 전'],
  ch3: ['시청 기록에 이 채널 영상이 없어요'],
  ch4: ['지난 90일 22회 시청', '이번 달에도 월 4회 이상 시청'],
}

/** Recent uploads on the card (thumbnails are flat color blocks in the mocks). */
export const uploads = {
  ch1: [
    { title: '그때 그 게임 다시 해 봤어요', dur: '21:42', ago: '어제', views: '1.2만회', tone: 2 },
    { title: '추억의 오락실 BEST 10', dur: '10:41', ago: '2주 전', views: '4.3만회', tone: 5 },
    { title: '20년 전 게임기 수리기', dur: '20:31', ago: '1개월 전', views: '8,100회', tone: 1 },
    { title: '숨겨진 엔딩 찾기', dur: '24:07', ago: '1개월 전', views: '2.6만회', tone: 6 },
  ],
}

/** Deck order for the mock: mixed so every recommendation shows up early. */
export const deckOrder = [
  'ch1',
  'ch0',
  'ch2',
  'ch3',
  'ch4',
  'ch6',
  'ch8',
  'ch5',
  'ch10',
  'ch9',
].map((id) => byId[id])

export const totals = { subs: 40, decided: 6, keep: 3, unsub: 3, skip: 0 }

/** 정리 방식 (#plan), recommended preset. */
export const plan = {
  total: 40,
  toSift: 8,
  unsub: 10,
  keep: 22,
  groups: [
    {
      key: 'never',
      name: '본 적 없음',
      action: 'unsub',
      ids: channels.filter((c) => c.group === 'never').map((c) => c.id),
      rule: '시청 기록에 이 채널 영상이 한 번도 없어요.',
    },
    {
      key: 'stale',
      name: '오래 안 봄',
      action: 'unsub',
      ids: channels.filter((c) => c.group === 'stale').map((c) => c.id),
      rule: '마지막으로 본 지 365일이 넘었어요.',
    },
    {
      key: 'rare',
      name: '뜸함',
      action: 'sift',
      ids: channels.filter((c) => c.group === 'rare').map((c) => c.id),
      rule: '지난 365일 동안 1~2번 봤어요.',
    },
    {
      key: 'frequent',
      name: '자주 봄',
      action: 'keep',
      ids: channels.filter((c) => c.group === 'frequent').map((c) => c.id),
      rule: '최근 90일에 5번 이상 봤거나, 지난 1년 시청이 상위 20% 안이에요.',
    },
  ],
}

/** 정리 결과 (#result) after all 40 cards. */
const unsubIds = [...plan.groups[0].ids, ...plan.groups[1].ids, 'ch2', 'ch7']
export const result = {
  total: 40,
  unsub: unsubIds.length, // 12
  keep: 40 - unsubIds.length, // 28
  unsubIds,
  keepIds: channels.filter((c) => !unsubIds.includes(c.id)).map((c) => c.id),
  /** Sum of the last year's watches over the channels picked for 구독 취소. */
  unsubWatches365: unsubIds.reduce((a, id) => a + byId[id].w365, 0),
}

/** 내 시청 통계 (#insights). */
export const insights = {
  period: '2023.12 – 2026.11 · 1,096일',
  peak: { day: '일요일', hour: '밤 11시' },
  totalWatches: 2481,
  perDay: 6.2,
  subscribedShare: 64,
  yearHours: 312,
  longestStreak: 23,
  streakUntil: '2026. 11. 20.',
  currentStreak: 4,
  lateNight: 21,
  shorts: { short: 34, long: 66, lean: '롱폼을 더 많이 봤어요' },
  /** 24 months, oldest first; label every 6th. */
  monthly: Array.from({ length: 24 }, (_, i) => {
    const r = rng(500 + i)
    return Math.round(60 + 40 * Math.sin(i / 3.2) + r() * 30 + (i > 19 ? 40 : 0))
  }),
  monthLabels: ['2024.12', '2025.06', '2025.12', '2026.06'],
  /** [day 0=월 … 6=일][hour 0–23] watch counts. */
  heat: Array.from({ length: 7 }, (_, d) =>
    Array.from({ length: 24 }, (_, h) => {
      const r = rng(1000 + d * 24 + h)
      const evening = Math.max(0, Math.cos(((h - 22) / 24) * 2 * Math.PI)) ** 2
      const lunch = h >= 12 && h <= 13 ? 0.35 : 0
      const night = h <= 2 ? 0.5 : 0
      const weekend = d >= 5 ? 1.35 : 1
      const v = (evening + lunch + night) * weekend * 14 + r() * 3
      return d === 6 && h === 23 ? 26 : Math.round(v)
    }),
  ),
  days: ['월', '화', '수', '목', '금', '토', '일'],
  top: ['ch0', 'ch4', 'ch8', 'ch9', 'ch13', 'ch18', 'ch19', 'ch21', 'ch24', 'ch28'].map(
    (id, i) => ({
      ...byId[id],
      watches: [128, 104, 87, 71, 66, 52, 48, 41, 37, 30][i],
    }),
  ),
}
