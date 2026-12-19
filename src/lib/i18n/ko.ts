/**
 * Korean messages: the source of truth. Keys are grouped by screen; every other locale must
 * have exactly these keys (see `Catalog` in core.ts). UI copy is 해요체. A `{name}` is a
 * placeholder; the param names here are the ones `t()` accepts for that key.
 */
const ko = {
  // ---- time ----
  'time.today': '오늘',
  'time.yesterday': '어제',
  'time.daysAgo': '{n}일 전',
  'time.weeksAgo': '{n}주 전',
  'time.monthsAgo': '{n}개월 전',
  'time.yearsAgo': '{n}년 전',
  'time.minutes': '{n}분',
  'time.hours': '{n}시간',
  'time.hoursShort': '{n}시간',
  'time.hoursMinutes': '{h}시간 {m}분',
  'time.underMinute': '1분 미만',

  // ---- unit ----
  'unit.watches': '{n}회',
  'unit.days': '{n}일',
  'unit.channels': '{n}개',

  // ---- verdict ----
  'verdict.keep': '유지',
  'verdict.unsub': '구독 취소',
  'verdict.hold': '판단 보류',

  // ---- assess ----
  'assess.noWatches': '시청 기록에 이 채널 영상이 없어요',
  'assess.gone': 'YouTube에서 찾을 수 없어요. 삭제됐거나 정지된 채널일 수 있어요',
  'assess.lastWatched': '마지막 시청 {ago}',
  'assess.watches90d': '지난 90일 {n}회 시청',
  'assess.none90d': '지난 90일 시청 0회',
  'assess.rare365d': '지난 1년 시청 {n}회뿐',
  'assess.rank': '구독 {subs}개 중 시청 {rank}위 (상위 {pct})',
  'assess.drop': '1년 전보다 {drop}% 줄었어요 ({prev}회 → {cur}회)',
  'assess.rise': '1년 전보다 늘었어요 ({prev}회 → {cur}회)',
  'assess.passionThisMonth': '이번 달에도 월 {min}회 이상 시청',
  'assess.passionLastMonth': '지난달에도 월 {min}회 이상 시청',
  'assess.passionEnded': '열심히 본 마지막 달 {month} ({n}년 넘게 지남)',
  'assess.activeDays': '지난 1년 중 {n}일 시청',
  'assess.watchTime': '지난 1년 약 {time} 시청',
  'assess.noVideos': '공개 영상이 없어 활동을 멈춘 채널 같아요',
  'assess.lastUpload': '채널 마지막 업로드 {ago}',
  'assess.recentNone': '채널 최근 영상 {n}개 중 본 영상이 없어요',
  'assess.recentSome': '채널 최근 영상 {total}개 중 {n}개 시청',
  'assess.shorts': '시청의 {pct}가 숏폼',
  'assess.goneAlert': '삭제됐거나 정지된 채널',
  'assess.dormantNoVideos': '영상이 없거나 모두 삭제된 채널',
  'assess.dormantLastUpload': '마지막 업로드가 {ago}인 채널',

  // ---- tile ----
  'tile.90d': '지난 90일 시청',
  'tile.365d': '지난 1년 시청',
  'tile.last': '마지막 시청',
  'tile.all': '전체 시청',
  'tile.first': '첫 시청',
  'tile.never': '없음',
  'tile.noUploads': '업로드 없음',
  'tile.uploaded': '업로드 {ago}',

  // ---- hl ----
  'hl.never': '시청 기록',
  'hl.neverSub': '한 번도 안 봄',
  'hl.trend': '1년 전 대비 시청',
  'hl.trendSub': '{prev}회 → {cur}회',
  'hl.rank': '구독 중 시청 순위',
  'hl.rankValue': '{n}위',
  'hl.rankSub': '상위 {pct}',
  'hl.share': '내 시청 비중',
  'hl.shareSub': '지난 1년 전체 중',
  'hl.passion': '열정 시청',
  'hl.passionValue': '{n}개월째',
  'hl.passionSub': '월 {min}회 이상',
  'hl.passionEnded': '열심히 본 마지막 달',
  'hl.uploads': '채널 업로드',
  'hl.uploadsNone': '영상 없음',
  'hl.uploadsYears': '{n}년째 없음',
  'hl.uploadsMonths': '{n}개월째 없음',
  'hl.uploadsLast': '마지막 {ago}',
  'hl.recent': '최근 업로드 시청',
  'hl.recentValue': '{w}/{total} 시청',
  'hl.recentSub': '최근 영상 중',
  'hl.peak': '가장 많이 본 달',
  'hl.shorts': '숏폼 시청 비중',
  'hl.shortsSub': '대부분 짧은 영상',
  'hl.watchTime': '누적 시청',
  'hl.tenure': '함께한 기간',
  'hl.tenureValue': '{n}년',
  'hl.tenureSub': '지금도 시청 중',
  'hl.year': '지난 1년',
  'hl.total': '전체',

  // ---- archive ----
  'archive.truncated': '압축 파일이 손상됐거나 중간에 잘렸어요.',
  'archive.unknownFormat': '지원하지 않는 압축 형식이에요. (.zip, .tgz, .tar만 지원)',

  // ---- parse ----
  'parse.fileError': '{name}: {reason}',
  'parse.fileCorrupt': '{name}: 압축 파일이 손상됐거나 중간에 잘렸어요. ({detail})',
  'parse.gzipRetry': '{name}: 기본 gzip 해제에 실패해 다른 방식으로 다시 읽었어요.',
  'parse.badJson': '{path} 파일이 올바른 JSON이 아니에요.',
  'parse.noHistory':
    '시청 기록 파일(watch-history.json 또는 시청 기록.html)을 찾지 못했어요. Takeout에서 "YouTube 및 YouTube Music"의 "기록"을 포함해 내보냈는지 확인하세요.',
  'parse.noSubs':
    '구독 정보 파일(subscriptions.csv 또는 구독정보.csv)을 찾지 못했어요. Takeout에서 "구독정보"를 포함해 내보냈는지 확인하세요.',
  'parse.bothFormats':
    '시청 기록이 JSON과 HTML 두 형식으로 들어 있어 JSON만 사용했어요. (중복 집계 방지)',

  // ---- common ----
  'common.networkError': '네트워크 오류',
  'common.networkErrorDetail': '네트워크 오류: {detail}',
  'common.withDetail': '{message} ({detail})',
  'common.unexpectedError':
    '문제가 생겼어요. 방금 한 일이 저장되지 않았을 수 있어요. 새로고침해서 확인해 보세요.',

  // ---- import ----
  'import.notJson': 'JSON 형식이 아니에요.',
  'import.notSubsift': 'Subsift에서 내보낸 결정 파일이 아니에요.',
  'import.badVersion': '지원하지 않는 파일 버전이에요.',
  'import.noDecisions': '결정 목록이 없어요.',
  'import.badRow': '{n}번째 결정의 형식이 올바르지 않아요.',
  'import.badChannelId': '{n}번째 결정의 채널 ID가 올바르지 않아요.',
  'import.badDecision': '{n}번째 결정의 값이 올바르지 않아요.',
  'import.badTime': '{n}번째 결정의 시각이 올바르지 않아요.',

  // ---- auth ----
  'auth.accessDenied': 'YouTube 권한을 허용하지 않아 구독 취소할 수 없어요.',
  'auth.scopeMissing': 'YouTube 관리 권한에 체크하지 않았어요. 다시 로그인해 권한을 허용해 주세요.',
  'auth.failed': 'Google 로그인에 실패했어요.',

  // ---- unsub ----
  'unsub.notSubscribed': '이미 구독 중이 아니에요',
  'unsub.quotaStop':
    '오늘 할당량을 다 써서 {n}개가 남았어요. 내일(태평양 시간 자정 이후) 이어서 하세요.',
  'unsub.limitStop':
    '이 계정으로 오늘 구독 취소할 수 있는 만큼 다 해서 {n}개가 남았어요. 내일(태평양 시간 자정 이후) 이어서 하세요.',
  'unsub.authStop':
    '로그인이 만료됐어요. 남은 채널은 대기 중으로 두었으니 다시 로그인해 이어서 하세요.',
  'unsub.rateLimited': '요청이 너무 많아 실패했어요 ({status})',
  'unsub.backendError': 'YouTube 서버 오류 ({status})',
  'unsub.forbidden': '권한이 없어 구독 취소하지 못했어요 ({reason})',
  'unsub.aborted': '중단했어요. {n}개는 대기 중이에요.',
  'unsub.retriesFailed': '{message}, {n}번 시도 후 실패',
  'unsub.doneWithFailures': '{done}개 구독 취소, {failed}개 실패했어요.',
  'unsub.done': '{n}개 채널 구독을 취소했어요.',

  // ---- cloud ----
  'cloud.quota': '오늘 조회할 수 있는 양을 다 썼어요. 내일 이어서 받아요',
  'cloud.rateLimited': '오늘 받을 수 있는 만큼 받았어요. 나머지는 다음에 열면 이어서 받아요',
  'cloud.unavailable': '채널 정보를 지금은 받을 수 없어요. 통계는 그대로 볼 수 있어요',
  'cloud.saveFailed': '채널 정보를 저장하지 못했어요',
  'cloud.unreachable': '서버에 연결하지 못했어요. 채널 정보와 일괄 구독 취소 없이 열었어요',

  // ---- since ----
  'since.now': '방금',
  'since.minutes': '{n}분 전',
  'since.hours': '{n}시간 전',

  // ---- onboarding ----
  'onboarding.tipIos': 'Safari 공유 버튼에서 ‘홈 화면에 추가’를 눌러 두면 다음에 바로 열려요.',
  'onboarding.tipAndroid': 'Chrome 메뉴(⋮)에서 ‘홈 화면에 추가’를 눌러 두면 다음에 바로 열려요.',

  // ---- format ----
  'format.leanShort': '숏폼을 더 많이 봤어요',
  'format.leanLong': '롱폼을 더 많이 봤어요',
  'format.leanEven': '숏폼과 롱폼을 비슷하게 봤어요',

  // ---- common ----
  'common.back': '뒤로',

  // ---- ad ----
  'ad.label': '광고',

  // ---- spark ----
  'spark.empty': '지난 {n}개월 동안 시청 기록이 없어요',
  'spark.label':
    '지난 {n}개월 월별 시청: 합계 {total}회, 시청한 달 {active}개, 가장 많은 달 {max}회, 이번 달 {current}회',
  'spark.max': '최대 {n}회/월',
  'spark.thisMonth': '이번 달',

  // ---- split ----
  'split.headline': '{label}에는 {lean}',
  'split.short': '숏폼 {n}회',
  'split.long': '롱폼 {n}회',
  'split.unknown': '모름 {n}회',
  'split.ratio': '숏폼 비율 {pct}',
  'split.noLengths': '영상 길이를 몰라서 숏폼과 롱폼을 나눌 수 없어요.',

  // ---- app ----
  'app.loading': '불러오는 중…',
  'app.loadingWait': '조금만 기다려 주세요',
  'app.loadError': '저장된 데이터를 읽지 못했어요: {error}',
  'app.dataCleared': '데이터를 모두 지웠어요. 시청 기록을 다시 불러와 주세요.',
  'app.clearedElsewhere': '다른 탭에서 데이터를 모두 지웠어요.',

  // ---- common ----
  'common.shorts': '숏폼',
  'common.longForm': '롱폼',

  // ---- timeline ----
  'timeline.timeLabel':
    '{from}부터 월별 시청 시간(영상 길이 합계). 숏폼 {short}, 롱폼 {long}. 가장 오래 본 달 {peak} {peakTime}.',
  'timeline.empty': '{from}부터 시청 기록이 없어요',
  'timeline.countLabel': '{from}부터 월별 시청. 가장 많이 본 달 {peak}.',
  'timeline.peakValue': '{month} {n}회',
  'timeline.passionLabel': '월 {min}회 이상 본 달 {n}개, 마지막 {month}.',
  'timeline.noPassionLabel': '월 {min}회 이상 본 달이 없어요.',
  'timeline.best': '최고 {month} {value}',
  'timeline.passionKey': '월 {min}회↑ 마지막 {month}',
  'timeline.noPassion': '월 {min}회 넘게 본 달이 없어요',

  // ---- suggest ----
  'suggest.never': '본 적 없음',
  'suggest.stale': '오래 안 봄',
  'suggest.inactive': '채널 활동 중단',
  'suggest.rare': '뜸함',
  'suggest.neutral': '보통',
  'suggest.frequent': '자주 봄',

  // ---- nav ----
  'nav.insights': '내 시청 통계',
  'nav.result': '결과 보기',
  'nav.home': '홈으로',
  'nav.settings': '설정',
  'nav.privacy': '개인정보 처리방침',

  // ---- summary ----
  'summary.subtitle': '요약',
  'summary.cloudLoading': '썸네일과 영상 길이를 받는 중',
  'summary.continue': '이어하기',
  'summary.start': '시작하기',
  'summary.importOther': '다른 파일 불러오기',
  'summary.sift': '구독 정리',
  'summary.insightsDesc': '언제, 뭘 많이 보는지',
  'summary.siftQuestion': '진짜 보는 건 몇 개일까요?',
  'summary.subsUnit': '개 구독',
  'summary.progressOf': '/ {total} 완료',
  'summary.soonShort': '곧 열려요',
  'summary.settingsLabel': '설정 열기',
  'summary.compare': '다른 사람과 비교',
  'summary.soonTitle': '준비 중이에요',
  'summary.soonNote':
    '다른 사람과 비교는 아직 만들고 있어요. 준비되면 이 타일에서 바로 열 수 있어요.',

  // ---- attribution ----
  'attribution.label': 'YouTube에서 보기',

  // ---- card ----
  'card.uploadMeta': '조회수 {views}회 · {ago}',
  'card.noHistory': '시청 기록에 이 채널 영상이 한 번도 없어요.',
  'card.leanShort': '숏폼 위주',
  'card.leanLong': '롱폼 위주',
  'card.leanEven': '반반',
  'card.recommendKeep': '유지 추천',
  'card.recommendUnsub': '구독 취소 추천',
  'card.subscribersSr': '구독자 ',
  'card.subscribers': '{n}명',
  'card.statsLabel': '시청 통계',
  'card.reasonKeep': '유지 근거:',
  'card.reasonUnsub': '구독 취소 근거:',
  'card.formatsYear': '지난 1년 숏폼 {short}회 · 롱폼 {long}회',
  'card.formatsAll': '전체 숏폼 {short}회 · 롱폼 {long}회',
  'card.uploads': '최근 업로드',
  'card.descMore': '더보기',
  'card.descLess': '접기',
  'card.watched': '최근 본 영상',

  // ---- common ----
  'common.close': '닫기',
  'common.untitled': '(제목 없음)',
  'common.about': '약 {value}',
  'common.newTab': '(새 탭)',

  // ---- unit ----
  'unit.videos': '{n}개',

  // ---- detail ----
  'detail.recentWatched': '최근 본 영상',
  'detail.noneWatched': '본 영상이 없어요.',
  'detail.facts': '세부 수치',
  'detail.totalWatches': '총 시청',
  'detail.uniqueVideos': '본 영상 수',
  'detail.last90': '지난 90일',
  'detail.last365': '지난 365일',
  'detail.share': '내 시청 비율 (365일)',
  'detail.rank': '구독 중 순위 (365일)',
  'detail.timeAll': '시청 시간 (전체)',
  'detail.time365': '시청 시간 (365일)',
  'detail.openChannel': '채널 열기',

  // ---- insight ----
  'insight.recommendation': '추천',
  'insight.score': '점수 {score}',
  'insight.scoreLabel': '추천 점수',
  'insight.cut': '+{n} 이상 유지 · −{n} 이하 구독 취소',
  'insight.formats': '숏폼 · 롱폼',
  'insight.flow': '시청 흐름',
  'insight.byYear': '연도별',
  'insight.otherFacts': '그 밖의 수치',
  'insight.share': '내 시청 비중 (1년)',
  'insight.activeDays': '본 날 (1년)',
  'insight.uploads': '채널 업로드 (90일 / 1년)',
  'insight.videoCount': '채널 영상 수',

  // ---- common ----
  'common.toSummary': '요약으로',
  'common.cancel': '취소',

  // ---- result ----
  'result.copied': '{n}개 링크를 복사했어요',
  'result.copyFailed': '복사하지 못했어요. 대신 TXT로 저장해 주세요.',
  'result.saved': '파일을 저장했어요',
  'result.saveFailed': '파일을 저장하지 못했어요',
  'result.readFailed': '파일을 읽지 못했어요',
  'result.imported': '{applied}개 적용, {ignored}개 무시',
  'result.importFailed': '가져오기에 실패했어요',
  'result.pilesLabel': '구독 취소 {unsub}개, 유지 {keep}개',
  'result.remaining': '남은 카드 {n}개',
  'result.continue': '남은 카드 계속하기',
  'result.listTitle': '직접 구독 취소할 채널 {n}개',
  'result.empty': '아직 구독 취소로 고른 채널이 없어요.',
  'result.tools': '내보내기와 설정',
  'result.copyText': '링크 목록 복사',
  'result.downloadText': '링크 목록 저장 (TXT)',
  'result.downloadCsv': '링크 목록 저장 (CSV)',
  'result.howTo': 'YouTube에서 구독 취소하는 법',
  'result.howTo1': '"다음 채널 열기"를 누르면 YouTube 앱이나 새 탭에서 채널이 열려요.',
  'result.howTo2': '"구독중"을 누르고 "구독 취소"를 고른 다음 이 화면으로 돌아오세요.',
  'result.howTo3': '연 채널은 "열어 봤어요"로 표시되고, 다음 채널로 넘어가요.',

  // ---- manual ----
  'manual.next': '다음 채널 열기',
  'manual.openLabel': '{title} YouTube에서 열기',
  'manual.reopenLabel': '{title} YouTube에서 다시 열기',
  'manual.opened': '열어 봤어요',
  'manual.progress': '{total}개 중 {done}개 열어 봄',
  'manual.allOpened': '모두 열어 봤어요.',
  'manual.allOpenedBulk':
    '모두 열어 봤어요. 할당량이 다시 차면 "구독 취소하기"가 실제로 취소됐는지 확인하고, 빠진 채널은 마저 구독 취소해요.',

  // ---- result ----
  'result.support': '도움이 됐다면 후원하기',
  'result.share': '친구에게 알려 주기',
  'result.shareText':
    '유튜브 구독 {total}개 중 {unsub}개를 정리했어요. 내 시청 기록으로 안 보는 구독을 찾아 줘요.',
  'result.shareCopied': '링크를 복사했어요',
  'result.exportJson': '결정 백업 저장 (JSON)',
  'result.importJson': '백업 불러오기 (JSON)',
  'result.importMode': '가져오기 방식 선택',
  'result.importPrompt': '{n}개 결정을 가져와요. 기존 결정과 어떻게 할까요?',
  'result.merge': '합치기 (지금 결정에 더하기)',
  'result.replace': '바꾸기 (기존 삭제)',

  // ---- common ----
  'common.ok': '확인',

  // ---- unsubPanel ----
  'unsubPanel.resume': '남은 {n}개 이어서 구독 취소하기',
  'unsubPanel.expired': '로그인이 만료됐어요. 다시 눌러 로그인해 주세요.',
  'unsubPanel.forbidden': 'YouTube 권한이 없어요. 다시 로그인하고 권한을 허용해 주세요.',
  'unsubPanel.listFailed': '구독 목록을 받지 못했어요: {error}',
  'unsubPanel.nothing': '구독 취소할 채널이 없어요.',
  'unsubPanel.crashed': '오류로 중단했어요: {error}',
  'unsubPanel.stopping': '현재 요청이 끝나면 멈춰요…',
  'unsubPanel.stop': '멈추기',
  'unsubPanel.listing': '내 구독 목록을 확인하는 중…',
  'unsubPanel.running': '구독 취소 중 {done} / {total}',
  'unsubPanel.progress': '구독 취소 진행률 {pct}%',
  'unsubPanel.failedTitle': '구독 취소하지 못한 채널 {n}개',
  'unsubPanel.failed': '실패',
  'unsubPanel.retry': '실패한 {n}개 다시 시도',
  'unsubPanel.doneTitle': 'YouTube에서 구독 취소한 채널 {n}개',
  'unsubPanel.doneHint': '다시 구독하려면 채널을 열어 YouTube에서 구독하면 돼요.',
  'unsubPanel.resubscribeLabel': '{title} YouTube에서 열기',
  'unsubPanel.confirmTitle': '{n}개 채널 구독을 취소해요',
  'unsubPanel.more': '+{n}',
  'unsubPanel.quotaLine': '오늘 약 {perDay}개까지 할 수 있어요. 넘으면 내일 이어서 해요.',
  'unsubPanel.quotaHow': '계산 방법',
  'unsubPanel.quota':
    '이번에 쓰는 할당량은 약 {quota} units예요(목록 조회 {list} + 구독 취소 {deletes}개 × {cost}). 기본 할당량은 하루 {daily} units예요.',
  'unsubPanel.accountLimit': '한 계정은 하루에 {n}개까지 구독 취소할 수 있어요.',
  'unsubPanel.irreversible': 'YouTube에서 실제로 구독 취소되며 이 앱에서 되돌릴 수 없어요.',
  'unsubPanel.quotaOutTitle': '오늘 쓸 수 있는 YouTube 할당량을 다 썼어요',
  'unsubPanel.quotaOutBody':
    '남은 {n}개는 내일 이어서 하거나, 지금 YouTube에서 직접 구독 취소할 수 있어요. 직접 하면 할당량을 쓰지 않아요.',
  'unsubPanel.manual': '직접 구독 취소하기',
  'unsubPanel.todayLeft': '오늘은 약 {n}개까지 구독 취소할 수 있어요.',
  'unsubPanel.todayPartial':
    '오늘은 약 {n}개까지 할 수 있어요. 나머지 {rest}개는 {time} 이후에 이어서 하면 돼요.',
  'unsubPanel.todayNone': '오늘 쓸 수 있는 할당량이 거의 남지 않았어요. {time}에 다시 채워져요.',
  'unsubPanel.etaSoon': '곧 끝나요',
  'unsubPanel.etaSeconds': '약 {n}초 남았어요',
  'unsubPanel.etaTime': '약 {time} 남았어요',

  // ---- picks ----
  'picks.title': '구독 취소할 채널 {n}개',
  'picks.hint': '누르면 유지로 바뀌어요.',
  'picks.startYt': 'YouTube에서 {n}개 구독 취소하기',
  'picks.note': 'Google 로그인 후 한 번 더 확인해요',
  'picks.manualOpen': '하나씩 직접 열기',
  'picks.rowSub': '지난 1년 {n}회',

  // ---- result ----
  'result.stageTitle': '정리 끝',
  'result.stageDone': '{n}장 다 넘겼어요',
  'result.stagePartial': '{n}장 넘겼어요',
  'result.replay': '다시 보기',
  'result.fact': '구독 취소할 {n}개, 지난 1년 동안 다 합쳐 {watches}번 봤어요',

  // ---- flow ----
  'flow.label': 'YouTube에서 구독 취소',
  'flow.authTitle': 'Google 계정으로 로그인해 주세요',
  'flow.authBody':
    'Takeout을 받은 계정을 고르고 YouTube 권한을 허용해 주세요. 그 계정에 채널이 여러 개면 정리하려는 채널을 골라 주세요.',
  'flow.signedInAs': '로그인한 채널',
  'flow.noChannel': 'YouTube 채널이 없는 계정',
  'flow.match': '내보낸 구독 {takeout}개 중 {overlap}개가 이 계정에 있어요.',
  'flow.mismatchTitle': '다른 계정 같아요',
  'flow.mismatchBody':
    '내보낸 구독 {takeout}개 중 {overlap}개만 이 계정에 있어요. Takeout을 받은 계정으로 다시 로그인해 주세요.',
  'flow.emptyTitle': '이 계정에는 구독이 없어요',
  'flow.emptyBody': 'Takeout을 받은 계정이 맞는지 확인하고 다시 로그인해 주세요.',
  'flow.switchAccount': '다른 계정으로 로그인',
  'flow.confirm': '{n}개 구독 취소',
  'flow.runningTitle': '구독 취소하는 중',
  'flow.keepOpen': '끝날 때까지 이 화면을 열어 두세요.',
  'flow.successTitle': '구독 취소를 마쳤어요',
  'flow.allDoneTitle': '구독 정리를 모두 마쳤어요',
  'flow.allDoneBody': '고른 채널 {n}개를 YouTube에서 모두 구독 취소했어요.',
  'flow.successBody': '{n}개 채널을 YouTube에서 구독 취소했어요.',
  'flow.sorryTitle': '죄송해요, {n}개는 구독 취소하지 못했어요',
  'flow.sorryDone': '{n}개는 구독 취소했어요.',
  'flow.reasonQuota':
    '오늘 쓸 수 있는 YouTube 할당량을 다 썼어요. 남은 채널은 YouTube에서 직접 구독 취소해 주세요.',
  'flow.reasonLimit':
    '이 계정으로 오늘 구독 취소할 수 있는 만큼 다 했어요. 남은 채널은 내일 이어서 하거나 YouTube에서 직접 구독 취소해 주세요.',
  'flow.reasonAuth': '로그인이 만료됐어요. 다시 시도하거나 YouTube에서 직접 구독 취소해 주세요.',
  'flow.reasonErrors':
    'YouTube가 일부 요청을 받아 주지 않았어요. 다시 시도하거나 YouTube에서 직접 구독 취소해 주세요.',
  'flow.continueManual': '남은 {n}개 직접 구독 취소하기',
  'flow.stoppedTitle': '멈췄어요',
  'flow.back': '돌아가기',
  'flow.stoppedBody': '{done}개를 구독 취소했고 {left}개가 남았어요.',
  'flow.save': '저장',
  'flow.saveListTitle': '취소한 채널 {n}개 목록',
  'flow.saveListHint': '다시 구독하고 싶을 때 링크로 찾아갈 수 있어요',
  'flow.shareFailed': '공유하지 못했어요',
  'export.doneTitle': 'Subsift에서 구독 취소한 채널 {n}개',
  'export.doneHowTo': '다시 구독하려면 링크를 열어 YouTube에서 구독하세요.',
  'flow.errorTitle': 'YouTube에 연결하지 못했어요',
  'flow.errorHint':
    '아무 채널도 구독 취소하지 않았어요. 잠시 뒤 다시 시도하거나 직접 구독 취소해 주세요.',

  // ---- decision ----
  'decision.skip': '나중에',
  'decision.saveFailed':
    '저장하지 못했어요. 저장 공간이 모자랄 수 있어요. 다른 탭을 닫고 다시 해 보세요.',

  // ---- common ----
  'common.gotIt': '알겠어요',

  // ---- deck ----
  'deck.autosaved': '자동 저장됨',
  'deck.saveFailed': '저장 실패',
  'deck.announceSaveFailed': '저장하지 못해서 카드를 되돌렸어요: {title}',
  'deck.undoFailed': '되돌리지 못했어요',
  'deck.undone': '되돌림: {title}',
  'deck.holdHint': "고민되면 위로 올려서 '나중에' 정해도 돼요",
  'deck.undo': '되돌리기',
  'deck.showDetail': '상세 보기',
  'deck.keyClose': '상세·도움말 닫기',
  'deck.keyHelp': '이 도움말 열기·닫기',
  'deck.fullscreen': '전체화면으로 보기',
  'deck.exitFullscreen': '전체화면 끄기',
  'deck.label': '카드 덱',
  'deck.tally': '결정 현황',
  'deck.tallyKeep': '유지 {n}개',
  'deck.tallyUnsub': '구독 취소 {n}개',
  'deck.tallySkip': '나중에 {n}개',
  'deck.progress': '결정한 채널',
  'deck.progressText': '{total}개 중 {n}개 결정',
  'deck.ariaUnsub': '구독 취소 (왼쪽 화살표)',
  'deck.ariaUndo': '되돌리기 (Z)',
  'deck.ariaSkip': '나중에 (위쪽 화살표)',
  'deck.ariaKeep': '유지 (오른쪽 화살표)',
  'deck.analysis': '채널 분석',
  'deck.detailShort': '상세',
  'deck.help': '도움말',
  'deck.howTo': '사용 방법',
  'deck.coachTitle': '카드를 밀어서 정리해요',
  'deck.swipeLeft': '왼쪽으로 밀기',
  'deck.swipeRight': '오른쪽으로 밀기',
  'deck.swipeUp': '위로 밀기',
  'deck.tap': '누르기',
  'deck.coachImportant':
    '왼쪽으로 넘겨도 바로 취소되지 않아요. 다 고른 뒤 결과 화면에서 YouTube 구독을 정리해요.',
  'deck.coachKeys': '키보드: ← 구독 취소 · → 유지 · ↑ 나중에 · Enter 상세 · ? 도움말',
  'deck.srHint':
    '누르면 상세 보기. 오른쪽으로 밀면 유지, 왼쪽은 구독 취소, 위는 나중에. 키보드: 오른쪽 화살표 유지, 왼쪽 화살표 구독 취소, 위쪽 화살표 나중에, Z로 되돌리기, Enter나 I로 상세 보기, 물음표로 단축키 도움말.',
  'deck.keysTitle': '키보드 단축키',
  'deck.replayCoach': '처음 안내 다시 보기',
  'deck.milestoneHalf': '반 왔어요',
  'deck.milestoneLast': '마지막 한 장',

  // ---- insights ----
  'insights.hour': '{h}시',
  'insights.cell': '{day} {hour}: {n}회',
  'insights.monthTip':
    '{month}: {n}회 · 구독 채널 {subs} · 채널 {channels}개 (새 채널 {newChannels}개)',
  'insights.noName': '(이름 없음)',
  'insights.computing': '계산하는 중…',
  'insights.error': '통계를 계산하지 못했어요: {error}',
  'insights.empty': '시청 기록이 없어요.',
  'insights.includesAll': '구독 채널 외 시청도 포함',
  'insights.videosChannels': '영상 {videos}개 · 채널 {channels}개',
  'insights.perDay': '시청한 날 하루 평균',
  'insights.activeDays': '{n}일 중 {pct} 시청',
  'insights.subscribedShare': '구독 채널 비중',
  'insights.rewatchRate': '다시 본 비율',
  'insights.rewatches': '{n}회는 본 영상을 또 봄',
  'insights.lateNight': '심야 시청 (0~{h}시)',
  'insights.weekend': '주말 비중 {pct}',
  'insights.longestStreak': '최장 연속 시청',
  'insights.until': '{day}까지',
  'insights.currentStreak': '지금 {n}일째',
  'insights.perSession': '한 번에 보는 양',
  'insights.avgVideos': '평균 {n}개',
  'insights.sessions': '세션 {n}번 · 10개 이상 몰아보기 {binges}번',
  'insights.longestSession': '가장 길게 본 날',
  'insights.inARow': '연속 {n}개',
  'insights.busiestDay': '가장 많이 본 하루',
  'insights.newChannels': '새로 본 채널 (90일)',
  'insights.top10': '1년 시청의 {pct}가 상위 10개 채널',
  'insights.yearTime': '1년 시청 시간 (추정)',
  'insights.coverage': '길이를 아는 {pct}만, 영상 길이 합계',
  'insights.when': '언제 보나요',
  'insights.heatLabel': '요일과 시간대별 시청 횟수',
  'insights.less': '적음',
  'insights.more': '많음 ({n}회)',
  'insights.heatHint': '칸을 누르면 횟수가 나와요.',
  'insights.monthly': '달마다',
  'insights.monthlyLabel': '월별 시청 횟수',
  'insights.barHint': '막대를 누르면 자세히 나와요.',
  'insights.asTable': '표로 보기',
  'insights.colMonth': '월',
  'insights.colWatches': '시청',
  'insights.colSubs': '구독 채널',
  'insights.colChannels': '채널',
  'insights.colNew': '새 채널',
  'insights.topChannels': '1년 동안 많이 본 채널',
  'insights.notSubscribed': '구독 안 함',
  'insights.unsubscribedTop': '구독 안 했는데 자주 보는 채널',
  'insights.topVideos': '여러 번 본 영상',
  'insights.times': '{n}번',
  'insights.footnote': '시청 시간은 영상 길이를 더한 추정치예요. 30분 넘게 쉬면 세션을 나눠요.',
  'insights.peakLine': '{day} {time}에 가장 많이 봐요',
  'insights.timeMidnight': '밤 {h}시',
  'insights.timeDawn': '새벽 {h}시',
  'insights.timeMorning': '오전 {h}시',
  'insights.timeAfternoon': '오후 {h}시',
  'insights.timeEvening': '저녁 {h}시',
  'insights.timeNight': '밤 {h}시',
  'insights.streakNow': '지금',
  'insights.unitDaysNow': '{n}일째',
  'insights.unitHours': '{n}시간',
  'insights.aboutPrefix': '약',

  // ---- settings ----
  'settings.back': '돌아가기',
  'settings.sortSuggestion': '구독 취소 가능성 높은 순',
  'settings.sortName': '이름순',
  'settings.sortMost': '시청 많은 순',
  'settings.sortRandom': '랜덤',
  'settings.themeSystem': '자동',
  'settings.themeLight': '라이트',
  'settings.themeDark': '다크',
  'settings.saveFailed': '저장하지 못했어요',
  'settings.updateFailed': '업데이트하지 못했어요',
  'settings.thresholdsSaved': '기준값을 저장했어요',
  'settings.reshuffled': '카드 순서를 다시 섞었어요',
  'settings.wipeConfirm': '이 기기에 저장된 Subsift 데이터를 모두 삭제할까요? 되돌릴 수 없어요.',
  'settings.thresholds': '제안 기준값',
  'settings.staleDays': '마지막 시청 후 {n}일 넘게 안 봄',
  'settings.rareMax': '지난 365일 동안 {n}회 이하',
  'settings.frequent90d': '지난 90일 동안 {n}회 이상',
  'settings.topPercent': '구독 중 시청 상위 {n}%',
  'settings.save': '저장',
  'settings.defaults': '기본값으로',
  'settings.unitDays': '일',
  'settings.unitTimes': '회',
  'settings.unitPercent': '%',
  'settings.value': '기준값',
  'settings.typeValue': '기준값 직접 입력',
  'settings.defaultMark': '기본 {v}',
  'settings.sheetTitle': '{group} 기준값',
  'settings.measureStale': '마지막 시청 후 지난 시간',
  'settings.measureRare': '지난 365일 동안 본 횟수',
  'settings.measureFrequent90d': '지난 90일 동안 본 횟수',
  'settings.measureTop': '구독 중 시청 횟수 순위 (상위 %)',
  'settings.lower': '낮추면',
  'settings.higher': '높이면',
  'settings.more': '‘{group}’ 채널이 늘어요',
  'settings.fewer': '‘{group}’ 채널이 줄어요',
  'settings.impactLabel': '‘{group}’ 채널',
  'settings.impactSame': '지금과 같아요',
  'settings.impactMore': '지금보다 {n}개 늘어요',
  'settings.impactFewer': '지금보다 {n}개 줄어요',
  'settings.sorting': '정렬',
  'settings.deck': '카드 정리',
  'settings.cardOrder': '카드 순서',
  'settings.reshuffle': '다시 섞기',
  'settings.display': '화면',
  'settings.theme': '테마',
  'settings.language': '언어 / Language',
  'settings.languageAuto': '자동',
  'settings.design': '디자인',
  'settings.designNote': '바꾸면 앱을 다시 불러와요.',
  'settings.designArcade': '아케이드',
  'settings.designClassic': '클래식',
  'settings.vibrateOnSwipe': '카드 넘길 때 진동',
  'settings.vibrationNote': '무음 모드에서는 작동하지 않아요.',
  'settings.checking': '확인 중…',
  'settings.version': '앱 버전',
  'settings.currentVersion': '현재 버전',
  'settings.updating': '업데이트 중…',
  'settings.updateNow': '새 버전으로 업데이트',
  'settings.checkUpdate': '업데이트 확인',
  'settings.updateAvailable':
    '새 버전이 있어요 ({version}). 업데이트하면 앱이 다시 시작돼요. 저장된 데이터는 그대로예요.',
  'settings.upToDate': '최신 버전이에요.',
  'settings.updateUnknown':
    '최신 버전을 확인하지 못했어요. 오프라인이거나 서버가 꺼져 있을 수 있어요. 지금 화면이 저장된 사본일 수도 있어요.',
  'settings.privacy': '개인정보',
  'settings.privacyNote':
    '모든 데이터는 이 브라우저(IndexedDB)에만 저장되고 서버로 전송되지 않아요.',
  'settings.wipe': '이 기기의 Subsift 데이터 모두 삭제',

  // ---- common ----
  'common.retry': '다시 시도',
  'common.next': '다음',

  // ---- upload ----
  'upload.stageRead': '파일 읽는 중',
  'upload.stageHistory': '시청 기록 분석 중',
  'upload.stageSubs': '구독 목록 분석 중',
  'upload.stageDone': '통계 계산 중',
  'upload.saving': '저장 중',
  'upload.title': '테이크아웃 파일 고르기',
  'upload.musicTitle': 'YouTube Music 기록도 넣을까요?',
  'upload.musicNote': '넣으면 음악을 들은 것도 채널 시청 횟수에 더해요.',
  'upload.musicInclude': '넣기',
  'upload.musicExclude': '빼기',
  'upload.failed': '불러오지 못했어요',
  'upload.pick': '파일 고르기',
  'upload.pickFine': '또는 파일을 여기에 끌어다 놓아도 돼요',
  'upload.hint1': 'Google에서 받은 ',
  'upload.hint2': '으로 시작하는 .zip 파일이에요.',
  'upload.types': '.zip · .tgz, 압축을 푼 .json · .html · .csv도 돼요',
  'upload.privacy': '파일은 이 기기에서만 열어요. 어디에도 올리지 않아요.',
  'upload.where': '파일이 어디 있는지 모르겠어요',
  'upload.whereAndroid': '‘내 파일’이나 ‘파일’ 앱의 다운로드 폴더에 있어요.',
  'upload.whereIphone': '‘파일’ 앱의 다운로드 폴더나, Safari 다운로드 목록에서 찾을 수 있어요.',
  'upload.noFile': '아직 파일이 없어요',
  'upload.howToGet': '받는 방법',
  'upload.elapsed': '{n}초 경과',
  'upload.slow': '큰 파일은 1분 넘게 걸리기도 해요. 그동안 화면을 켜 두세요.',
  'upload.done': '불러오기 완료',
  'upload.statWatches': '시청 기록',
  'upload.statSubs': '구독 채널',
  'upload.doneCounts': '시청 {events}건, 구독 {subs}개',
  'upload.excluded':
    '제외: Music {music} · 광고 {ads} · 시청 외 활동 {nonWatch} · 채널 불명 {unknown}',
  'upload.pickAnother': '다른 파일 고르기',

  // ---- consent ----
  'consent.line': '시작하면 {terms}과 {privacy}에 동의하는 것으로 봐요(YouTube 서비스 약관 포함).',
  'consent.terms': '이용약관',
  'consent.privacy': '개인정보 처리방침',
  'consent.signin': 'Google 로그인 뒤 구독 목록을 다루는 방법은 {privacy}에 있어요.',

  // ---- privacy ----
  'privacy.intro':
    '이 화면은 요약이에요. 전체 내용은 아래의 개인정보 처리방침과 이용약관 문서에 있어요.',
  'privacy.linkTerms': 'YouTube 서비스 약관',
  'privacy.linkPolicy': 'Google 개인정보처리방침',
  'privacy.linkPermissions': 'Google 계정 접근 권한 관리',
  'privacy.contact': '운영자에게 문의',
  'privacy.localTitle': '시청 기록은 이 기기에서만 열어요',
  'privacy.local':
    '올린 Takeout 파일은 브라우저 안에서 바로 읽고 결과는 이 기기의 브라우저 저장소에만 저장해요. 파일도, 시청 기록도, 영상 제목도 서버로 보내지 않아요. 설정의 "이 기기의 Subsift 데이터 모두 삭제"를 누르면 저장된 내용이 모두 지워져요.',
  'privacy.serverTitle': '서버가 받는 것',
  'privacy.server':
    '썸네일, 채널 활동, 영상 길이를 보여 주려고 채널 ID와 영상 ID만 서버에 보내요. 언제 봤는지, 몇 번 봤는지는 보내지 않아요. 서버는 이 ID로 YouTube에 공개된 정보를 찾아서 돌려주고 그 공개 정보만 최대 30일 동안 캐시해요. 누가 어떤 ID를 물었는지는 기록하지 않아요.',
  'privacy.serverIp':
    '과도한 요청을 막으려고 접속 IP를 변형한 값을 서버 메모리에 잠시 두고 디스크나 로그에는 남기지 않아요.',
  'privacy.relayTitle': '중간 전달 (Cloudflare)',
  'privacy.relay':
    '앱 파일과 서버로 가는 요청은 Cloudflare를 거쳐 전달돼요. Cloudflare는 요청을 전달하고 공격을 막으려고 접속 IP, 요청 주소, 브라우저 정보를 처리해요. 운영자는 요청 내용을 따로 쌓아 두는 Cloudflare 로그 기능을 켜지 않아요.',
  'privacy.imagesTitle': '썸네일 이미지',
  'privacy.images':
    '채널 프로필과 영상 썸네일은 브라우저가 YouTube(Google)의 이미지 서버에서 바로 불러와요. 그래서 Google은 이미지를 요청한 접속 IP와 브라우저 정보를 볼 수 있어요.',
  'privacy.googleTitle': 'Google 로그인 (선택)',
  'privacy.google':
    '"구독 취소"를 앱 안에서 한 번에 하려면 Google 계정으로 로그인해야 해요. 로그인하면 Google이 서버에 권한(액세스 토큰)을 주고, 서버가 내 구독 목록을 읽고 내가 고른 채널의 구독을 취소해요. 그 밖에는 쓰지 않아요. 토큰과 구독 목록은 서버 메모리에만 두고 디스크나 로그에는 남기지 않으며, 구독 취소가 끝나거나 화면을 떠나면 토큰을 폐기해요. 이 기기에는 로그인 상태를 알리는 쿠키만 남아요. 구독 취소는 확인 창에서 직접 승인해야만 실행돼요. 한 계정이 하루에 쓸 수 있는 양을 지키려고, 계정의 채널 ID를 변형한 값과 그날 구독 취소한 개수만 서버에 하루 동안 저장해요.',
  'privacy.googleLimitedUse':
    'Subsift가 Google API에서 받은 정보를 쓰고 다른 앱으로 넘기는 방식은 제한적 사용(Limited Use) 요구사항을 포함한 Google API 서비스 사용자 데이터 정책을 따라요.',
  'privacy.adsTitle': '광고',
  'privacy.ads':
    '광고가 보인다면 앱과 분리된 별도 창(iframe) 안에서만 불러와요. 광고 제공자는 그 창 안에서 쿠키를 쓸 수 있지만 앱 화면이나 저장된 시청 기록에는 접근할 수 없어요. 방문 분석 도구는 쓰지 않아요.',
  'privacy.ytTitle': 'YouTube API 서비스',
  'privacy.yt':
    'Subsift는 YouTube API 서비스를 사용해요. Subsift를 쓰면 YouTube 서비스 약관에 동의하는 것으로 봐요. Subsift는 YouTube나 Google이 만들거나 보증하는 서비스가 아니에요.',

  // ---- welcome ----
  'welcome.mailTitle': '메일이 왔나요?',
  'welcome.requestedJustNow':
    '방금 테이크아웃 내보내기를 요청했어요. Google 메일에서 ‘파일 다운로드’를 눌러 받은 파일을 골라 주세요.',
  'welcome.requested':
    '{since}에 테이크아웃 내보내기를 요청했어요. Google 메일에서 ‘파일 다운로드’를 눌러 받은 파일을 골라 주세요.',
  'welcome.pickReceived': '받은 파일 고르기',
  'welcome.guideAgain': '가이드 다시 보기',
  'welcome.noMail': '아직 메일이 안 왔어요',
  'welcome.noMailBody':
    '작은 내보내기는 보통 몇 분이면 와요. 스팸함도 한번 확인해 보세요. 메일이 오면 이 화면에서 바로 이어서 할 수 있어요.',
  'welcome.restart': '처음부터 다시 하기',
  'welcome.title': '진짜 보는 건 몇 개일까요?',
  'welcome.body': '시청 기록으로 채널마다 얼마나 봤는지 알려 드려요.',
  'welcome.privacy': '시청 기록은 이 기기에서만 열어요',
  'welcome.haveFile': '파일이 이미 있어요',
  'welcome.demoReplay': '데모 다시 보기',
  'welcome.about':
    'Subsift는 Google Takeout의 YouTube 기록으로 구독 채널을 정리하는 앱이에요. 원하면 Google 계정으로 로그인해 고른 채널의 YouTube 구독을 한 번에 취소할 수 있어요(YouTube 권한 사용).',

  // ---- demo ----
  'demo.channel1': '주말 요리 연구소',
  'demo.channel2': '옛날 게임 리뷰',
  'demo.channel3': '하루 10분 영어',
  'demo.channel4': '새벽 코딩 라이브',
  'demo.year': '1년 시청',

  // ---- guide ----
  'guide.openTitle': 'Google 테이크아웃 열기',
  'guide.chooseTitle': '구독정보와 시청 기록만 고르기',
  'guide.formatTitle': '기록 형식 고르기',
  'guide.createTitle': '내보내기 만들기',
  'guide.emailTitle': '메일이 오면 파일 받기',
  'guide.home': '처음으로',
  'guide.haveFile': '파일이 이미 있어요',
  'guide.progress': '가이드 진행',
  'guide.progressText': '{total}단계 중 {n}단계',
  'guide.slide': '슬라이드',
  'guide.steps': '가이드 단계',
  'guide.stepRole': '단계',
  'guide.stepLabel': '{n}단계: {title}',
  'guide.openBody':
    'Google 테이크아웃을 열고 YouTube를 볼 때 쓰는 Google 계정으로 로그인하세요. 보통은 이미 로그인되어 있어요.',
  'guide.openButton': '테이크아웃 열기',
  'guide.openNote': '새 탭에서 열려요. 이 탭은 그대로 두고 오가며 따라 하세요.',
  'guide.chooseBody':
    '[[list:모든 YouTube 데이터 포함됨]]을 누르고 ‘모두 선택 해제’를 누른 다음, **구독정보**와 **시청 기록**만 체크하고 ‘확인’을 누르세요.',
  'guide.chooseNote': '동영상을 빼면 파일이 몇 MB로 작아져요.',
  'guide.formatBody':
    '[[file:여러 형식]]을 누르고 ‘기록’을 **JSON**으로 바꾼 다음 ‘확인’을 누르세요. 목록 맨 아래쪽에 있어요. 기본값인 HTML은 계정 언어에 따라 날짜를 읽지 못할 수 있어요.',
  'guide.createBody':
    '아래 ‘다음 단계’를 누르세요. ‘한 번 내보내기’와 파일 형식 **.zip**은 그대로 두고 ‘내보내기 생성’을 누르면 끝이에요.',
  'guide.emailBody':
    '파일이 준비되면 Google이 메일을 보내요. 보통 몇 분 안에 오지만 몇 시간 걸리기도 해요. 메일에서 ‘Google 테이크아웃 요청 관리’를 누르고, 열린 화면에서 ‘다운로드’를 누르면 휴대폰 다운로드 폴더에 저장돼요.',
  'guide.emailNote': '기다리는 동안 이 화면을 닫아도 돼요. 다시 열면 여기서 이어져요.',
  'guide.nav': '가이드 이동',
  'guide.prev': '이전 단계',
  'guide.gotFile': '파일 받았어요',

  // ---- art ----
  'art.newExport': '새 내보내기 만들기',
  'art.selectData': '포함할 데이터 선택',
  'art.youtube': 'YouTube 및 YouTube Music',
  'art.contentOptions': '콘텐츠 옵션',
  'art.deselectAll': '모두 선택 해제',
  'art.subscriptions': '구독정보',
  'art.history': '기록',
  'art.watchHistory': '시청 기록',
  'art.videos': '동영상',
  'art.playlists': '재생목록',
  'art.cancel': '취소',
  'art.ok': '확인',
  'art.multipleFormats': '여러 형식',
  'art.allData': '모든 YouTube 데이터 포함됨',
  'art.twoTypes': '유형 2개 선택됨',
  'art.jsonFormat': 'JSON 형식',
  'art.destination': '전송 방법',
  'art.sendLink': '이메일로 다운로드 링크 전송',
  'art.frequency': '빈도',
  'art.exportOnce': '한 번 내보내기',
  'art.everyTwoMonths': '2개월마다 1년간',
  'art.fileType': '파일 형식 및 크기',
  'art.createExport': '내보내기 생성',
  'art.inProgress': '내보내기 진행 중…',
  'art.inbox': '받은편지함',
  'art.ready': 'Google 데이터 다운로드 가능',
  'art.manageRequests': 'Google 테이크아웃 요청 관리',
  'art.done': '완료됨',
  'art.download': '다운로드',
  'art.downloaded': '다운로드 완료 · 내 파일 › 다운로드',

  // ---- plan ----
  'plan.title': '어떻게 정리할까요?',
  'plan.presetLabel': '정리 방식',
  'plan.recommended': '추천',
  'plan.all': '전부 넘기기',
  'plan.custom': '직접 설정',
  'plan.recommendedHint': '애매한 채널만 넘겨 보고, 나머지는 알아서 나눠 둘게요.',
  'plan.allHint': '구독한 채널을 모두 한 장씩 넘겨요.',
  'plan.customHint': '분류마다 어떻게 할지 골라 주세요.',
  'plan.of': '구독 {n}개 중',
  'plan.heroSome': '{n}장만 넘기면 돼요',
  'plan.heroAll': '{n}장을 모두 넘겨요',
  'plan.heroNone': '넘길 카드가 없어요',
  'plan.sift': '직접 고르기',
  'plan.siftShort': '직접',
  'plan.barLabel': '구독 취소 {unsub}개, 직접 고르기 {sift}개, 유지 {keep}개',
  'plan.groups': '분류',
  'plan.order': '카드 순서',
  'plan.firstCards': '처음 나올 카드',
  'plan.count': '{n}개',
  'plan.actionFor': "'{name}' 채널을 어떻게 할까요?",
  'plan.criteriaOf': "'{name}' 기준 보기",
  'plan.reassure': '구독 취소로 넣은 채널은 마지막에 한 번 더 보여 드려요.',
  'plan.start': '카드 {n}장 넘기기',
  'plan.startNone': '결과 보기',

  // ---- crit ----
  'crit.never': '시청 기록에 이 채널 영상이 한 번도 없어요.',
  'crit.stale': '마지막으로 본 지 {days}일이 넘었어요.',
  'crit.inactive':
    '뜸하게 보거나 가끔 보는 채널인데, {days}일 넘게 새 영상이 올라오지 않았어요. 채널 정보를 받아 온 경우에만 나눠요.',
  'crit.rare': '지난 365일 동안 1~{n}번 봤어요.',
  'crit.neutral': '다른 분류에 들지 않는, 가끔 보는 채널이에요.',
  'crit.frequent':
    '최근 90일에 {n}번 이상 봤거나, 지난 1년 시청 수가 구독 채널 중 상위 {p}% 안에 들어요.',
  'crit.asOf': '기준일은 시청 기록의 마지막 날({date})이에요.',
  'crit.edit': '설정에서 기준 바꾸기',
  'crit.now': '지금',
  'crit.daysAgo': '{n}일 전',
  'crit.noWatch': '시청 없음',
  'crit.zero': '시청 0회',
  'crit.atMost': '{n}회 이하',
  'crit.uploads': '새 영상',
  'crit.watches': '시청',

  // ---- result ----
  'result.autoNote':
    '{n}개는 정리 방식에 따라 미리 넣었어요. 아니다 싶으면 그 채널을 눌러 유지로 바꾸세요.',

  // ---- classic: the previous design (src/classic/). Its own copy of keys the arcade design dropped
  // or reworded, under the original key with `classic.` in front. ----
  'classic.summary.progress': '{done} / {total} 완료',
  'classic.summary.siftDesc': '카드를 넘기면서 빠르게 구독 목록을 정리해요',
  'classic.summary.siftReady': '{n}개 구독이 기다려요',
  'classic.summary.compareDesc': '다른 사람들과 내 시청 패턴을 비교해요',
  'classic.summary.insightsDesc': '언제, 어떤 채널을 많이 보는지 봐요',
  'classic.result.title': '정리 결과',
  'classic.result.pileCount': '{n}개',
  'classic.picks.view': '보기 방식',
  'classic.picks.grid': '격자',
  'classic.picks.list': '목록',
  'classic.picks.start': '{n}개 구독 취소하기',
  'classic.insights.peak': '가장 많이 보는 요일은 {day}, 시간대는 {hour}예요.',
  'classic.insights.max': '최대 {n}회',
  'classic.guide.step': '{n}단계',
  'classic.plan.toUnsub': '구독 취소에 넣기',
  'classic.plan.toKeep': '유지에 넣기',
  'classic.plan.heroSome': '카드 {n}장만 넘기면 돼요',
  'classic.plan.heroAll': '카드 {n}장을 모두 넘겨요',
  'classic.plan.reassure':
    '구독 취소에 넣은 채널은 마지막에 한 번 더 보여 드려요. 실제 취소는 그때 직접 해요.',
  'classic.app.loadingWait': '조금만 기다려주세요!',
  'classic.welcome.title': '안 보는 구독,\n넘기면서 정리해요',
  'classic.welcome.body':
    '내 시청 기록으로 채널마다 얼마나 봤는지 보여 드려요. 오른쪽으로 넘기면 유지, 왼쪽으로 넘기면 구독 취소예요.',
  'classic.welcome.privacy': '시청 기록 파일은 이 기기에서만 열어요. 어디에도 올리지 않아요.',
  'classic.welcome.haveFile': '이미 테이크아웃 파일이 있어요',
} as const

export default ko
