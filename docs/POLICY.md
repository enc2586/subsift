# YouTube API 데이터로 만든 수치

Subsift가 화면에 보여 주는 수치 가운데 YouTube Data API 데이터가 들어가는 것과, 지인 테스트 단계에서의 처리 방식을 적는다. 공개 출시·할당량 증설 감사(YouTube API Developer Policies III.E.4.h / III.L)로 다시 전환할 때 이 표를 기준으로 심사 요구사항을 복원한다.

- <https://developers.google.com/youtube/terms/developer-policies#e.-handling-youtube-data-and-content>
- <https://developers.google.com/youtube/terms/derived-metrics-policy>

API 데이터로 새 수치(점수, 개수, 분류, 추정)를 만들거나 바꾸면 이 문서의 표를 고친다(AGENTS.md).

## 지표별 현재 동작 (지인 테스트 모드)

| 지표 | 들어가는 API 데이터 | 현재 동작 | 공개 출시 시 참고 |
| --- | --- | --- | --- |
| 추천 점수 (`assess`) | `lastUploadAt`, `recentUploads`, `found`, 공개 영상 유무 | 채널 활동 신호도 추천 점수·타일 색에 반영한다(비활동/영상 없음 −2, 삭제 채널 −4, 최근 업로드 미시청 −1 / 2회+ 시청 +1) | 공개 감사 시 API 근거를 점수에서 제외(`source: 'api'`, 0점) |
| "1년간 업로드 없음" 분류 (`inactive`) | `lastUploadAt`(null 포함) | 정리 방식 추천 프리셋에서 구독 취소로 미리 넣는 데 사용 | 감사에서 문제 삼으면 `inactive` 자동 분류 제거 |
| 채널 업로드 수 (`uploads90d/365d`) | `playlistItems` 업로드 시각 | 세지 않고 최근 업로드 목록만 표시 | — |
| 시청 시간 추정 (`watchTime*`) | `videos.contentDetails.duration` | 본 영상 길이를 더한 추정치로 표시, 통계 화면 각주에 명시 | 공개 감사 시 별도 출처 칩 검토 |
| 숏폼 구분 (`formatOf`, `shortsRatio`, `formats`) | `videos.contentDetails.duration` | 3분 이하 숏폼 / 초과 롱폼으로 구분 표시 | — |
