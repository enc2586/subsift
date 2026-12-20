/**
 * The app's one-line description: the page's meta/og description (vite.config.ts) and the PWA
 * manifest's `description` (public/manifest.webmanifest, kept equal by tests/privacy-copy.test.ts).
 * Privacy claims here follow the privacy screen (`privacy.*`): the Takeout file is opened on the
 * device, and the server does receive channel and video IDs.
 */
export const SITE_DESCRIPTION =
  '내 유튜브 시청 기록으로 구독 채널마다 얼마나 봤는지 보고, 카드를 넘기면서 안 보는 구독을 정리해요. 시청 기록 파일은 기기에서만 열어요.'
