// Renders the link-preview image public/og.png (1200×630): node scripts/make-og.ts
// Same approach as make-icons.ts: Playwright's Chromium, bundled Pretendard, no image tooling.
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'

const font = (w: string) =>
  readFileSync(
    new URL(
      `../node_modules/pretendard/dist/web/static/woff2/Pretendard-${w}.woff2`,
      import.meta.url,
    ),
  ).toString('base64')

const GLYPH =
  '<path d="M14 18h36L37 34v12l-10 4V34z" fill="#fff"/>' +
  '<circle cx="22" cy="50" r="2.5" fill="#fff" opacity=".7"/>' +
  '<circle cx="31" cy="55" r="2" fill="#fff" opacity=".5"/>'

const card = (x: number, rot: number, title: string, tone: string, label: string) => `
  <div class="card" style="transform: translateX(${x}px) rotate(${rot}deg)">
    <div class="row"><div class="av" style="background:${tone}">${title[0]}</div>
    <div><div class="t">${title}</div><div class="b" style="color:${tone}">${label}</div></div></div>
    <div class="bars">${[3, 5, 2, 6, 4, 7, 5, 8, 6, 4, 7, 9].map((h) => `<i style="height:${h * 9}px;background:${tone}"></i>`).join('')}</div>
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
.card{position:absolute;top:150px;left:30px;width:380px;height:330px;box-sizing:border-box;padding:30px;border-radius:24px;background:#fff;border:1px solid #e4e4e7;box-shadow:0 24px 48px -16px rgba(0,0,0,.18)}
.row{display:flex;gap:18px;align-items:center}
.av{width:64px;height:64px;border-radius:50%;color:#fff;font-weight:800;font-size:28px;display:grid;place-items:center}
.t{font-weight:800;font-size:28px;letter-spacing:-.02em}.b{font-weight:500;font-size:20px;margin-top:4px}
.bars{display:flex;align-items:flex-end;gap:8px;height:110px;margin-top:56px}
.bars i{flex:1;border-radius:4px;opacity:.85}
</style></head><body>
<div class="l">
  <div class="logo"><svg viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#3b6cf6"/>${GLYPH}</svg>Subsift</div>
  <h1>안 보는 구독,<br>넘기면서 정리해요</h1>
  <p>내 시청 기록으로 보는 유튜브 구독 정리</p>
</div>
<div class="r">
  ${card(-30, -7, '옛날 게임 채널', '#dc2626', '구독 취소 추천')}
  ${card(20, 5, '주말 요리 연구소', '#16a34a', '유지 추천')}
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
