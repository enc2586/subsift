// node --import ./server/register.ts server/cli.ts serve | analyze
import { runFull } from './analyze.ts'
import { loadContext } from './config.ts'
import { startServer } from './serve.ts'

const log = (line: string) => console.log(`[subsift] ${line}`)
const n = (x: number) => x.toLocaleString('en-US')

async function main() {
  const cmd = process.argv[2]
  if (cmd !== 'serve' && cmd !== 'analyze') {
    console.error('사용법: cli.ts serve | analyze')
    process.exit(2)
  }
  const { config, paths, dist } = await loadContext()

  if (cmd === 'analyze') {
    let last = ''
    const a = await runFull({ config, paths, log }, (r) => {
      if (r.message !== last && (r.percent === undefined || r.percent % 10 === 0)) {
        last = r.message
        console.log(`[subsift] ${r.message}`)
      }
    })
    const e = a.enrichment
    console.log(
      [
        `구독 ${n(a.subscriptions.length)}개, 시청 ${n(a.events.length)}건 (전체 ${n(a.counts.total)}건)`,
        e.enabled
          ? `보강: 대기 채널 ${n(e.pendingChannels)}, 대기 영상 ${n(e.pendingVideos)}, 오늘 사용 ${n(e.unitsUsedToday)} 단위${e.error ? ` — ${e.error}` : ''}`
          : '보강: API 키 없음 (private/config.json의 apiKey)',
        `결과: ${paths.analysisFile}`,
      ].join('\n'),
    )
    return
  }

  const server = await startServer({ config, paths, distDir: dist, log })
  console.log(`Subsift 서버: ${server.url}`)
  console.log(`받은편지함: ${paths.inbox} (Takeout 파일을 여기에 넣으세요)`)
  console.log(
    '다른 기기에서 열기: tailscale serve --bg --https=8443 http://127.0.0.1:' + server.port,
  )
  const stop = () => void server.close().then(() => process.exit(0))
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

main().catch((e: Error) => {
  console.error(`[subsift] ${e.message}`)
  process.exit(1)
})
