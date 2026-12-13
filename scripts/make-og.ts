// Renders the link-preview image public/og.png (1200×630): node scripts/make-og.ts
// Same approach as make-icons.ts: Playwright's Chromium, bundled Pretendard, no image tooling.
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { GLYPH, RED } from './icon-glyph.ts'

const font = (w: string) =>
  readFileSync(
    new URL(
      `../node_modules/pretendard/dist/web/static/woff2/Pretendard-${w}.woff2`,
      import.meta.url,
    ),
  ).toString('base64')

type Tile = [label: string, value: string, sub: string]

// A deck card laid out like the app's: channel on top, four numbers, the monthly chart, and the
// newest watched videos as small thumbnails. Names and numbers are made up.
const card = (
  x: number,
  rot: number,
  c: {
    title: string
    handle: string
    subs: string
    tone: string
    verdict: string
    tiles: Tile[]
    months: number[]
    thumbs: [hue: number, len: string][]
  },
) => `
  <div class="card" style="--tone:${c.tone};transform: translateX(${x}px) rotate(${rot}deg)">
    <div class="head">
      <div class="av">${c.title[0]}</div>
      <div class="who"><div class="t">${c.title}</div>
        <div class="by"><span class="chip">${c.verdict}</span><span>${c.handle}</span><span>${c.subs}</span></div></div>
    </div>
    <div class="tiles">${c.tiles
      .map(([l, v, sub]) => `<div><em>${l}</em><strong>${v}</strong><span>${sub}</span></div>`)
      .join('')}</div>
    <div class="chart"><div class="bars">${c.months
      .map(
        (m, i, a) => `<i class="${i >= a.length - 3 ? 'on' : ''}" style="height:${m * 4}px"></i>`,
      )
      .join('')}</div><div class="cap"><span>24개월 전</span><span>이번 달</span></div></div>
    <div class="vh">최근 본 영상</div>
    <div class="vids">${c.thumbs
      .map(
        ([h, len]) =>
          `<div style="background:linear-gradient(135deg,hsl(${h} 70% 90%),hsl(${h} 60% 78%))"><u>${len}</u></div>`,
      )
      .join('')}</div>
  </div>`

const html = `<!doctype html><html><head><style>
@font-face{font-family:P;font-weight:500;src:url(data:font/woff2;base64,${font('Medium')})}
@font-face{font-family:P;font-weight:800;src:url(data:font/woff2;base64,${font('ExtraBold')})}
html,body{margin:0}
body{width:1200px;height:630px;background:#fafafa;font-family:P;color:#09090b;display:flex;overflow:hidden}
.l{flex:1;padding:84px 0 0 88px}
.logo{display:flex;align-items:center;gap:18px;font-weight:800;font-size:40px;letter-spacing:-.02em}
.logo svg{width:64px;height:64px}
h1{font-weight:800;font-size:76px;line-height:1.12;letter-spacing:-.035em;margin:72px 0 28px}
p{font-weight:500;font-size:30px;color:#71717a;margin:0;letter-spacing:-.01em}
.r{width:470px;position:relative}
.card{position:absolute;top:92px;left:30px;width:380px;box-sizing:border-box;padding:22px;border-radius:24px;background:#fff;border:1px solid #e4e4e7;box-shadow:0 24px 48px -16px rgba(0,0,0,.18)}
.head{display:flex;gap:14px;align-items:center}
.av{flex:none;width:52px;height:52px;border-radius:50%;background:var(--tone);color:#fff;font-weight:800;font-size:24px;display:grid;place-items:center}
.t{font-weight:800;font-size:22px;letter-spacing:-.02em}
.by{display:flex;align-items:center;gap:8px;margin-top:5px;font-weight:500;font-size:13px;color:#71717a;white-space:nowrap}
.by span+span::before{content:"·";margin-right:8px}
.by .chip{padding:2px 9px;border-radius:999px;color:var(--tone);background:color-mix(in srgb,var(--tone) 12%,#fff)}
.by .chip+span::before{content:none}
.tiles{display:grid;grid-template-columns:1fr 1fr;margin-top:18px}
.tiles div{padding:11px 0 11px 14px;border-top:1px solid #e4e4e7}
.tiles div:nth-child(odd){padding-left:0}
.tiles div:nth-child(even){border-left:1px solid #e4e4e7}
.tiles em{display:block;font-style:normal;font-weight:500;font-size:12px;color:#71717a}
.tiles strong{display:block;margin-top:2px;font-weight:800;font-size:19px;letter-spacing:-.02em;color:var(--tone)}
.tiles span{display:block;font-weight:500;font-size:12px;color:#71717a}
.chart{margin-top:10px}
.bars{display:flex;align-items:flex-end;gap:3px;height:56px;border-bottom:1px solid #e4e4e7}
.bars i{flex:1;border-radius:2px;background:#d4d4d8}
.bars i.on{background:var(--tone)}
.cap{display:flex;justify-content:space-between;margin-top:4px;font-weight:500;font-size:11px;color:#71717a}
.vh{margin-top:14px;font-weight:800;font-size:12px;color:#71717a}
.vids{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px}
.vids div{position:relative;aspect-ratio:16/9;border-radius:8px}
.vids u{position:absolute;right:4px;bottom:4px;padding:1px 5px;border-radius:4px;background:rgba(9,9,11,.78);color:#fff;font-weight:500;font-size:10px;text-decoration:none}
</style></head><body>
<div class="l">
  <div class="logo"><svg viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${RED}"/>${GLYPH}</svg>Subsift</div>
  <h1>낡은 유튜브 구독,<br>넘기면서 정리해요</h1>
  <p>내 시청 기록으로 보는 유튜브 구독 정리</p>
</div>
<div class="r">
  ${card(-30, -7, {
    title: '옛날 게임 채널',
    handle: '@oldgames',
    subs: '8.4만명',
    tone: '#dc2626',
    verdict: '구독 취소 추천',
    tiles: [
      ['지난 1년 시청', '0회', ''],
      ['지난 90일 시청', '0회', ''],
      ['마지막 시청', '14개월 전', '업로드 없음'],
      ['전체 시청', '23회', '5시간'],
    ],
    months: [5, 9, 12, 10, 14, 8, 11, 6, 9, 4, 7, 3, 5, 2, 3, 1, 2, 0, 0, 0, 0, 0, 0, 0],
    thumbs: [
      [10, '8:12'],
      [30, '12:40'],
      [200, '5:03'],
      [330, '9:55'],
    ],
  })}
  ${card(20, 5, {
    title: '주말 요리 연구소',
    handle: '@weekendcook',
    subs: '32만명',
    tone: '#16a34a',
    verdict: '유지 추천',
    tiles: [
      ['지난 1년 시청', '48회', '21시간'],
      ['지난 90일 시청', '14회', '6시간'],
      ['마지막 시청', '어제', '업로드 3일 전'],
      ['전체 시청', '96회', '40시간'],
    ],
    months: [2, 3, 2, 4, 3, 5, 4, 6, 5, 4, 7, 6, 5, 8, 6, 7, 9, 8, 7, 10, 9, 12, 10, 13],
    thumbs: [
      [28, '12:34'],
      [140, '9:21'],
      [48, '15:08'],
      [190, '7:46'],
    ],
  })}
</div>
</body></html>`

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.setContent(html)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'public/og.png' })
  console.log('public/og.png')
} finally {
  await browser.close()
}
