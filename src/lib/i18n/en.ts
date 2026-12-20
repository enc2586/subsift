/**
 * English messages. Same keys as ko.ts (a missing or extra key is a type error). Counts use
 * plural forms chosen by the `n` param: `{ one: '{n} channel', other: '{n} channels' }`.
 */
import type { Catalog } from './core'

const en = {
  // ---- time ----
  'time.today': 'today',
  'time.yesterday': 'yesterday',
  'time.daysAgo': { one: '{n} day ago', other: '{n} days ago' },
  'time.weeksAgo': { one: '{n} week ago', other: '{n} weeks ago' },
  'time.monthsAgo': { one: '{n} month ago', other: '{n} months ago' },
  'time.yearsAgo': { one: '{n} year ago', other: '{n} years ago' },
  'time.minutes': '{n} min',
  'time.hours': { one: '{n} hour', other: '{n} hours' },
  'time.hoursShort': '{n} hr',
  'time.hoursMinutes': '{h} hr {m} min',
  'time.underMinute': 'under 1 min',

  // ---- unit ----
  'unit.watches': { one: '{n} watch', other: '{n} watches' },
  'unit.days': { one: '{n} day', other: '{n} days' },
  'unit.channels': { one: '{n} channel', other: '{n} channels' },

  // ---- verdict ----
  'verdict.keep': 'Keep',
  'verdict.unsub': 'Unsubscribe',
  'verdict.hold': 'Undecided',

  // ---- assess ----
  'assess.noWatches': 'No videos from this channel in your history',
  'assess.gone': 'Not found on YouTube · may be deleted or terminated',
  'assess.lastWatched': 'Last watched {ago}',
  'assess.watches90d': {
    one: 'Watched once in the last 90 days',
    other: 'Watched {n} times in the last 90 days',
  },
  'assess.none90d': 'Not watched in the last 90 days',
  'assess.rare365d': {
    one: 'Watched only once in the past year',
    other: 'Watched only {n} times in the past year',
  },
  'assess.rank': '#{rank} of your {subs} subscriptions by watches (top {pct})',
  'assess.drop': 'Down {drop}% from the year before ({prev} → {cur})',
  'assess.rise': 'Up from the year before ({prev} → {cur})',
  'assess.passionThisMonth': 'Watched {min}+ times this month too',
  'assess.passionLastMonth': 'Watched {min}+ times last month too',
  'assess.passionEnded': {
    one: 'Last busy month was {month} (over a year ago)',
    other: 'Last busy month was {month} (over {n} years ago)',
  },
  'assess.activeDays': 'Watched on {n} days in the past year',
  'assess.watchTime': 'About {time} watched in the past year',
  'assess.noVideos': 'The channel has no public videos',
  'assess.lastUpload': 'Channel last uploaded {ago}',
  'assess.recentNone': 'Watched none of the channel’s {n} latest videos',
  'assess.recentSome': 'Watched {n} of the channel’s {total} latest videos',
  'assess.shorts': '{pct} of your watches are Shorts (3 min or less)',
  'assess.goneAlert': 'Deleted or terminated channel',
  'assess.dormantNoVideos': 'No videos, or all of them deleted',
  'assess.dormantLastUpload': 'Last upload {ago}',

  // ---- tile ----
  'tile.90d': 'Last 90 days',
  'tile.365d': 'Past year',
  'tile.last': 'Last watched',
  'tile.all': 'All time',
  'tile.first': 'First watched',
  'tile.never': 'Never',

  // ---- hl ----
  'hl.never': 'Watch history',
  'hl.trend': 'vs. a year ago',
  'hl.rank': 'Rank in your subs',
  'hl.rankValue': '#{n}',
  'hl.share': 'Share of watching',
  'hl.passion': 'Streak',
  'hl.passionValue': { one: '{n} month', other: '{n} months' },
  'hl.passionEnded': 'Last busy month',
  'hl.uploads': 'Channel uploads',
  'hl.uploadsNone': 'No videos',
  'hl.uploadsYears': { one: 'None in {n} yr', other: 'None in {n} yrs' },
  'hl.uploadsMonths': { one: 'None in {n} mo', other: 'None in {n} mos' },
  'hl.recent': 'Recent uploads',
  'hl.recentValue': '{w}/{total} seen',
  'hl.peak': 'Busiest month',
  'hl.shorts': 'Shorts share',
  'hl.watchTime': 'Total watch time (est.)',
  'hl.tenure': 'Since first watch',
  'hl.tenureValue': { one: '{n} year', other: '{n} years' },
  'hl.year': 'Past year',
  'hl.total': 'All time',

  // ---- archive ----
  'archive.truncated': 'The archive is damaged or was cut off.',
  'archive.unknownFormat': 'Unsupported archive format. Use .zip, .tgz or .tar.',

  // ---- parse ----
  'parse.fileError': '{name}: {reason}',
  'parse.fileCorrupt': '{name}: The archive is damaged or was cut off. ({detail})',
  'parse.gzipRetry': '{name}: It didn’t unzip on the first try, so it was read another way.',
  'parse.badJson': '{path} is not valid JSON.',
  'parse.noHistory':
    'Couldn’t find your watch history (watch-history.json or watch-history.html). Check that the Takeout export includes “history” under “YouTube and YouTube Music”.',
  'parse.noSubs':
    'Couldn’t find your subscriptions (subscriptions.csv). Check that the Takeout export includes “subscriptions”.',
  'parse.unknownDateFormat':
    'Couldn’t read the dates in your watch history. Only Korean and English dates can be read for now. In Takeout, switch “history” to JSON and export again.',
  'parse.bothFormats':
    'Your watch history came in both JSON and HTML, so only the JSON was used (to avoid counting twice).',

  // ---- common ----
  'common.networkError': 'Network error',
  'common.networkErrorDetail': 'Network error: {detail}',
  'common.withDetail': '{message} ({detail})',
  'common.unexpectedError':
    'Something went wrong. Your last change may not have been saved. Reload to check.',

  // ---- import ----
  'import.notJson': 'This isn’t a JSON file.',
  'import.notSubsift': 'This isn’t a decisions file exported from Subsift.',
  'import.badVersion': 'This file version isn’t supported.',
  'import.noDecisions': 'The file has no decisions.',
  'import.badRow': 'Decision #{n} is malformed.',
  'import.badChannelId': 'Decision #{n} has an invalid channel ID.',
  'import.badDecision': 'Decision #{n} has an invalid value.',
  'import.badTime': 'Decision #{n} has an invalid time.',

  // ---- auth ----
  'auth.accessDenied': 'YouTube access wasn’t granted, so Subsift can’t unsubscribe for you.',
  'auth.scopeMissing': 'The YouTube permission wasn’t checked. Sign in again and allow it.',
  'auth.failed': 'Google sign-in failed.',

  // ---- unsub ----
  'unsub.notSubscribed': 'Already unsubscribed',
  'unsub.quotaStop': {
    one: 'Today’s unsubscribe limit is used up with {n} channel left. Try again after the daily reset (around 5 PM KST).',
    other:
      'Today’s unsubscribe limit is used up with {n} channels left. Try again after the daily reset (around 5 PM KST).',
  },
  'unsub.limitStop': {
    one: 'This account has done all it can unsubscribe today, with {n} channel left. Try again after the daily reset (around 5 PM KST).',
    other:
      'This account has done all it can unsubscribe today, with {n} channels left. Try again after the daily reset (around 5 PM KST).',
  },
  'unsub.authStop':
    'Your sign-in expired. The remaining channels are still queued; sign in again to continue.',
  'unsub.rateLimited': 'Too many requests ({status})',
  'unsub.backendError': 'YouTube server error ({status})',
  'unsub.forbidden': 'Not allowed to unsubscribe ({reason})',
  'unsub.aborted': {
    one: 'Stopped. {n} channel is still queued.',
    other: 'Stopped. {n} channels are still queued.',
  },
  'unsub.retriesFailed': '{message}; failed after {n} tries',
  'unsub.doneWithFailures': 'Unsubscribed from {done}; {failed} failed.',
  'unsub.done': { one: 'Unsubscribed from {n} channel.', other: 'Unsubscribed from {n} channels.' },

  // ---- cloud ----
  'cloud.quota': 'Today’s lookup limit is reached. The rest will load tomorrow',
  'cloud.rateLimited': "That's all for today. The rest loads next time you open Subsift.",
  'cloud.unavailable': 'Channel details aren’t available right now. Your stats still work',
  'cloud.saveFailed': 'Couldn’t save channel details',
  'cloud.unreachable':
    'Couldn’t reach the server. Opened without channel details or bulk unsubscribe',

  // ---- since ----
  'since.now': 'just now',
  'since.minutes': '{n} min ago',
  'since.hours': { one: '{n} hour ago', other: '{n} hours ago' },

  // ---- onboarding ----
  'onboarding.tipIos':
    'Tip: tap Share in Safari, then “Add to Home Screen”, to open it in one tap next time.',
  'onboarding.tipAndroid':
    'Tip: in the Chrome menu (⋮), tap “Add to Home screen” to open it in one tap next time.',

  // ---- format ----
  'format.leanShort': 'mostly Shorts',
  'format.leanLong': 'mostly long-form videos',
  'format.leanEven': 'Shorts and long-form about equally',

  // ---- common ----
  'common.back': 'Back',

  // ---- ad ----
  'ad.label': 'Ad',

  // ---- spark ----
  'spark.empty': 'No watches in the last {n} months',
  'spark.label':
    'Monthly watches over the last {n} months: {total} in total, {active} months with any, busiest month {max}, this month {current}',
  'spark.max': 'Max {n}/mo',
  'spark.thisMonth': 'This month',

  // ---- split ----
  'split.headline': '{label}: {lean}',
  'split.short': 'Shorts {n}',
  'split.long': 'Long-form {n}',
  'split.unknown': 'Unknown length {n}',
  'split.ratio': 'Shorts share {pct}',
  'split.noLengths': 'Video lengths unknown, so no Shorts / long-form split',

  // ---- app ----
  'app.loading': 'Loading…',
  'app.loadingWait': 'Just a moment, please',
  'app.loadError': 'Couldn’t read the saved data: {error}',
  'app.dataCleared': 'All data was deleted. Import your watch history again.',
  'app.clearedElsewhere': 'All data was deleted in another tab.',

  // ---- common ----
  'common.shorts': 'Shorts',
  'common.longForm': 'Long-form',

  // ---- timeline ----
  'timeline.timeLabel':
    'Monthly watch time (sum of video lengths) since {from}. Shorts {short}, long-form {long}. Longest month {peak}, {peakTime}.',
  'timeline.empty': 'No watches since {from}',
  'timeline.countLabel': 'Monthly watches since {from}. Busiest month: {peak}.',
  'timeline.peakValue': { one: '{month}, {n} watch', other: '{month}, {n} watches' },
  'timeline.passionLabel': {
    one: '{n} month with {min}+ watches, last in {month}.',
    other: '{n} months with {min}+ watches, last in {month}.',
  },
  'timeline.noPassionLabel': 'No month with {min}+ watches.',
  'timeline.best': 'Peak {month}: {value}',
  'timeline.passionKey': '{min}+/mo, last {month}',
  'timeline.noPassion': 'No month with more than {min} watches',

  // ---- suggest ----
  'suggest.never': 'Never watched',
  'suggest.stale': 'Not lately',
  'suggest.inactive': 'No uploads in a year',
  'suggest.rare': 'Rarely',
  'suggest.neutral': 'Sometimes',
  'suggest.frequent': 'Often',

  // ---- nav ----
  'nav.insights': 'My watch stats',
  'nav.result': 'Results',
  'nav.home': 'Home',
  'nav.settings': 'Settings',
  'nav.privacy': 'Privacy Policy',

  // ---- summary ----
  'summary.subtitle': 'Overview',
  'summary.cloudLoading': 'Loading thumbnails and video lengths',
  'summary.continue': 'Continue',
  'summary.start': 'Start',
  'summary.importOther': 'Import another file',
  'summary.sift': 'Subscription cleanup',
  'summary.insightsDesc': 'When and what you watch most',
  'summary.siftQuestion': 'How many do you really watch?',
  'summary.subsUnit': 'subscriptions',
  'summary.progressOf': '/ {total} done',
  'summary.soonShort': 'Opens soon',
  'summary.settingsLabel': 'Open settings',
  'summary.compare': 'Compare with others',
  'summary.soonTitle': 'Coming soon',
  'summary.soonNote': 'Once it’s ready, it opens right from this tile.',

  // ---- card ----
  'card.uploadMeta': '{views} views · {ago}',
  'card.noHistory': 'Your watch history has no videos from this channel.',
  'card.leanShort': 'Mostly Shorts',
  'card.leanLong': 'Mostly long-form',
  'card.leanEven': 'Half Shorts, half long-form',
  'card.recommendKeep': 'Suggest: Keep',
  'card.recommendUnsub': 'Suggest: Unsubscribe',
  'card.tag.never': 'Never watched',
  'card.tag.stale': 'Not watched lately',
  'card.tag.inactive': 'No uploads in a year',
  'card.tag.rare': 'Watched rarely',
  'card.tag.neutral': 'Watched sometimes',
  'card.tag.frequent': 'Watched often',
  'card.subscribersSr': '',
  'card.subscribers': '{n} subscribers',
  'card.statsLabel': 'Watch stats',
  'card.chipsLabel': 'Recommendation and reasons',
  'card.reasonKeep': 'For keeping:',
  'card.reasonUnsub': 'For unsubscribing:',
  'card.uploads': 'Recent uploads',
  'card.descMore': 'more',
  'card.descLess': 'Show less',
  'card.watched': 'Recently watched',

  // ---- common ----
  'common.close': 'Close',
  'common.untitled': '(untitled)',
  'common.about': '~{value}',
  'common.newTab': '(opens in a new tab)',

  // ---- unit ----
  'unit.videos': { one: '{n} video', other: '{n} videos' },

  // ---- detail ----
  'detail.recentWatched': 'Recently watched',
  'detail.noneWatched': 'No videos watched.',
  'detail.facts': 'Details',
  'detail.totalWatches': 'Total watches',
  'detail.uniqueVideos': 'Videos watched',
  'detail.last90': 'Last 90 days',
  'detail.last365': 'Past year',
  'detail.share': 'Share of my watching (1 yr)',
  'detail.rank': 'Rank in subscriptions (1 yr)',
  'detail.timeAll': 'Watch time (all)',
  'detail.time365': 'Watch time (1 yr)',
  'detail.openChannel': 'Open channel',

  // ---- insight ----
  'insight.recommendation': 'Recommendation',
  'insight.score': 'Score {score}',
  'insight.scoreLabel': 'Recommendation score',
  'insight.cut': '+{n} or more: Keep · −{n} or less: Unsubscribe',
  'insight.formats': 'Shorts (3 min or less) · long-form',
  'insight.flow': 'Over time',
  'insight.byYear': 'By year',
  'insight.otherFacts': 'More numbers',
  'insight.share': 'Share of my watching (1 yr)',
  'insight.activeDays': 'Days watched (1 yr)',
  'insight.videoCount': 'Videos on the channel',

  // ---- common ----
  'common.toSummary': 'Overview',
  'common.cancel': 'Cancel',

  // ---- result ----
  'result.copied': { one: 'Copied {n} link', other: 'Copied {n} links' },
  'result.copyFailed': 'Couldn’t copy. Save it as TXT instead.',
  'result.saved': 'File saved',
  'result.saveFailed': 'Couldn’t save the file',
  'result.readFailed': 'Couldn’t read the file',
  'result.imported': '{applied} applied, {ignored} ignored',
  'result.importFailed': 'Import failed',
  'result.pilesLabel': '{unsub} to unsubscribe, {keep} to keep',
  'result.remaining': { one: '{n} card left', other: '{n} cards left' },
  'result.continue': 'Continue with the rest',
  'result.listTitle': {
    one: '{n} channel to unsubscribe yourself',
    other: '{n} channels to unsubscribe yourself',
  },
  'result.empty': 'You haven’t picked any channel to unsubscribe from yet.',
  'result.tools': 'Export and settings',
  'result.copyText': 'Copy the link list',
  'result.downloadText': 'Save the link list (TXT)',
  'result.downloadCsv': 'Save the link list (CSV)',
  'result.howTo': 'How to unsubscribe on YouTube',
  'result.howTo1': 'Tap “Open next channel” to open it on YouTube.',
  'result.howTo2': 'Tap “Subscribed” → “Unsubscribe”, then come back here.',

  // ---- manual ----
  'manual.next': 'Open next channel',
  'manual.openLabel': 'Open {title} on YouTube',
  'manual.reopenLabel': 'Open {title} on YouTube again',
  'manual.opened': 'Opened',
  'manual.progress': '{done} of {total} opened',
  'manual.allOpened': 'All opened.',
  'manual.allOpenedBulk':
    'All opened. Tap “Unsubscribe” later to check which ones really went and finish only the rest.',

  // ---- result ----
  'result.support': 'Support Subsift',
  'result.share': 'Tell a friend',
  'result.shareText':
    'I cleared {unsub} of my {total} YouTube subscriptions. Subsift uses your watch history to find the ones you never watch.',
  'result.shareCopied': 'Link copied',
  'result.exportJson': 'Back up decisions (JSON)',
  'result.importJson': 'Restore a backup (JSON)',
  'result.importMode': 'Choose how to import',
  'result.importPrompt': {
    one: 'Importing {n} decision. What about your existing decisions?',
    other: 'Importing {n} decisions. What about your existing decisions?',
  },
  'result.merge': 'Merge (add to current)',
  'result.replace': 'Replace (delete existing)',

  // ---- common ----
  'common.ok': 'OK',

  // ---- unsubPanel ----
  'unsubPanel.resume': 'Unsubscribe from the remaining {n}',
  'unsubPanel.expired': 'Your sign-in expired. Tap again to sign in.',
  'unsubPanel.forbidden': 'No YouTube permission. Sign in again and allow access.',
  'unsubPanel.listFailed': 'Couldn’t get your subscriptions: {error}',
  'unsubPanel.nothing': 'No channels to unsubscribe from.',
  'unsubPanel.crashed': 'Stopped by an error: {error}',
  'unsubPanel.stopping': 'Stopping after the current request…',
  'unsubPanel.stop': 'Stop',
  'unsubPanel.listing': 'Checking your subscriptions…',
  'unsubPanel.running': 'Unsubscribing {done} / {total}',
  'unsubPanel.progress': 'Unsubscribe progress {pct}%',
  'unsubPanel.failedTitle': 'Not unsubscribed: {n}',
  'unsubPanel.failed': 'Failed',
  'unsubPanel.retry': 'Retry {n} failed',
  'unsubPanel.doneTitle': 'Unsubscribed on YouTube: {n}',
  'unsubPanel.doneHint': 'To resubscribe, open the channel and subscribe on YouTube.',
  'unsubPanel.resubscribeLabel': 'Open {title} on YouTube',
  'unsubPanel.confirmTitle': {
    one: 'Unsubscribe from {n} channel',
    other: 'Unsubscribe from {n} channels',
  },
  'unsubPanel.more': '+{n}',
  'unsubPanel.quotaLine': 'You can do about {perDay} today. Anything past that continues tomorrow.',
  'unsubPanel.quotaHow': 'How this is counted',
  'unsubPanel.accountLimit': {
    one: 'Up to {n} unsubscribe per account a day',
    other: 'Up to {n} unsubscribes per account a day',
  },
  'unsubPanel.quota':
    'This run: about {quota} units ({list} for the list + {deletes} unsubscribes × {cost}) · default quota {daily} units a day',
  'unsubPanel.irreversible':
    'This really unsubscribes you on YouTube. It can’t be undone in this app.',
  'unsubPanel.quotaOutTitle': 'Today’s unsubscribe limit is used up',
  'unsubPanel.quotaOutBody': {
    one: 'Continue the remaining {n} channel tomorrow, or unsubscribe on YouTube yourself now.',
    other: 'Continue the remaining {n} channels tomorrow, or unsubscribe on YouTube yourself now.',
  },
  'unsubPanel.manual': 'Unsubscribe myself',
  'unsubPanel.todayLeft': {
    one: 'About {n} channel can be unsubscribed today.',
    other: 'About {n} channels can be unsubscribed today.',
  },
  'unsubPanel.todayPartial': 'About {n} can be done today. Continue the other {rest} after {time}.',
  'unsubPanel.todayNone': 'Today’s unsubscribe limit is nearly used up. It refills at {time}.',
  'unsubPanel.etaSoon': 'Almost done',
  'unsubPanel.etaSeconds': 'About {n} sec left',
  'unsubPanel.etaTime': 'About {time} left',

  // ---- picks ----
  'picks.title': { one: '{n} channel to unsubscribe', other: '{n} channels to unsubscribe' },
  'picks.hint': 'Tap a channel to keep it instead.',
  'picks.startYt': { one: 'Unsubscribe {n} on YouTube', other: 'Unsubscribe {n} on YouTube' },
  'picks.note': 'You sign in with Google, then confirm once more',
  'picks.manualOpen': 'Open them one by one',
  'picks.auto': 'Sorting choice',
  'picks.rowSub': { one: '{n} watch in the past year', other: '{n} watches in the past year' },

  // ---- result ----
  'result.stageTitle': 'All sorted',
  'result.stageDone': { one: '{n} card, all swiped', other: 'All {n} cards swiped' },
  'result.stagePartial': { one: '{n} card swiped', other: '{n} cards swiped' },
  'result.replay': 'Replay',
  'result.fact': '{n} to unsubscribe, watched {watches} times in the past year combined',

  // ---- flow ----
  'flow.label': 'Unsubscribe on YouTube',
  'flow.authTitle': 'Sign in with Google',
  'flow.authBody':
    'Pick the account you exported the Takeout from and allow YouTube access. If it has several channels, pick the one to sort.',
  'flow.testerTitle': 'One-time setup',
  'flow.testerBody':
    'We’re still testing among friends, so only registered Google accounts can sign in. Send the email of the account you want to sort, plus your invite code.',
  'flow.testerEmail': 'Google account email',
  'flow.testerCode': 'Invite code',
  'flow.testerCodeMissing': 'Enter the code from your invite.',
  'flow.testerCodeWrong': "That invite code isn't right. Try again in a moment.",
  'flow.testerLocked': 'Too many wrong invite codes. Try again in {wait}.',
  'flow.testerNote':
    'Your email goes only to the person who invited you, just to add you. The server doesn’t keep it.',
  'flow.testerAsk': 'Register',
  'flow.testerSending': 'Sending…',
  'flow.testerDone': "I'm already registered",
  'flow.testerInvalid': 'Check the email address.',
  'flow.testerTooMany': 'Too many requests. Try again in a while.',
  'flow.testerOffline': "Couldn't send the request. Try again in a while.",
  'flow.testerChange': 'Use another email',
  'flow.testerSentTitle': 'Request sent',
  'flow.testerSentBody':
    'We’ll message you once you’re added, then tap “Sign in with Google”. You can close this.',
  'flow.testerWarning':
    'If Google says it hasn’t verified this app, tap “Continue” (or “Advanced” → “Go to Subsift”).',
  'flow.testerSignIn': 'Sign in with Google',
  'flow.signedInAs': 'Signed in as',
  'flow.noChannel': 'Account without a YouTube channel',
  'flow.match':
    '{found} of the {kept} subscriptions you are not unsubscribing from are on this account.',
  'flow.matchTargets': '{found} of the {n} channels to unsubscribe from are on this account.',
  'flow.targetsFound':
    '{found} of the {n} channels to unsubscribe from are on this account’s list.',
  'flow.autoPicked': {
    one: '{n} of them was added by your sorting choice, not picked by hand.',
    other: '{n} of them were added by your sorting choice, not picked by hand.',
  },
  'flow.missingTitle': {
    one: '{n} channel to unsubscribe from is not on this account’s list',
    other: '{n} channels to unsubscribe from are not on this account’s list',
  },
  'flow.missingBody':
    'Channels not on the list are recorded as “Already unsubscribed” without a request. Unless you unsubscribed from them yourself, check that this is the account you exported the Takeout from.',
  'flow.mismatchTitle': 'This looks like another account',
  'flow.mismatchBody':
    'Only {found} of the {kept} subscriptions you are not unsubscribing from are on this account. Sign in again with the account you exported the Takeout from.',
  'flow.mismatchTargets':
    'Only {found} of the {n} channels to unsubscribe from are on this account. Sign in again with the account you exported the Takeout from.',
  'flow.emptyTitle': 'This account has no subscriptions',
  'flow.emptyBody':
    'Check that it is the account you exported the Takeout from, then sign in again.',
  'flow.switchAccount': 'Use another account',
  'flow.confirm': { one: 'Unsubscribe {n}', other: 'Unsubscribe {n}' },
  'flow.runningTitle': 'Unsubscribing',
  'flow.keepOpen': 'Keep this screen open until it finishes.',
  'flow.successTitle': 'All done',
  'flow.allDoneTitle': 'Your subscriptions are all sorted',
  'flow.allDoneBody': {
    one: 'The {n} channel you picked is unsubscribed on YouTube.',
    other: 'All {n} channels you picked are unsubscribed on YouTube.',
  },
  'flow.successBody': {
    one: 'Unsubscribed from {n} channel on YouTube.',
    other: 'Unsubscribed from {n} channels on YouTube.',
  },
  'flow.sorryTitle': {
    one: "{n} channel couldn't be unsubscribed",
    other: "{n} channels couldn't be unsubscribed",
  },
  'flow.sorryDone': { one: '{n} was unsubscribed.', other: '{n} were unsubscribed.' },
  'flow.reasonQuota':
    'Today’s unsubscribe limit is used up. Please unsubscribe from the rest on YouTube yourself.',
  'flow.reasonLimit':
    'This account has done all it can unsubscribe today. Continue tomorrow, or unsubscribe from the rest on YouTube yourself.',
  'flow.reasonAuth': 'Your sign-in expired. Try again, or unsubscribe on YouTube yourself.',
  'flow.reasonErrors':
    "YouTube didn't accept some requests. Try again, or unsubscribe on YouTube yourself.",
  'flow.continueManual': {
    one: 'Unsubscribe from the last {n} yourself',
    other: 'Unsubscribe from the last {n} yourself',
  },
  'flow.stoppedTitle': 'Stopped',
  'flow.back': 'Go back',
  'flow.stoppedBody': 'Unsubscribed {done}, {left} left.',
  'flow.save': 'Save',
  'flow.saveListTitle': {
    one: 'List of the {n} channel you unsubscribed from',
    other: 'List of the {n} channels you unsubscribed from',
  },
  'flow.saveListHint': 'Links to find them again if you want to resubscribe',
  'flow.shareFailed': "Couldn't share",
  'export.doneTitle': {
    one: '{n} channel unsubscribed with Subsift',
    other: '{n} channels unsubscribed with Subsift',
  },
  'export.doneHowTo': 'To resubscribe, open a link and subscribe on YouTube.',
  'flow.errorTitle': "Couldn't reach YouTube",
  'flow.errorHint':
    'Nothing was unsubscribed. Try again in a moment, or unsubscribe on YouTube yourself.',

  // ---- decision ----
  'decision.skip': 'Later',
  'decision.saveFailed': 'Couldn’t save. Storage may be full. Close other tabs and try again.',

  // ---- common ----
  'common.gotIt': 'Got it',

  // ---- deck ----
  'deck.autosaved': 'Saved',
  'deck.saveFailed': 'Couldn’t save',
  'deck.announceSaveFailed': 'Couldn’t save, so the card is back: {title}',
  'deck.undoFailed': 'Couldn’t undo',
  'deck.undone': 'Undone: {title}',
  'deck.holdHint': 'Not sure? Swipe up to decide later.',
  'deck.undo': 'Undo',
  'deck.showDetail': 'Details',
  'deck.keyClose': 'Close details or help',
  'deck.keyHelp': 'Open or close this help',
  'deck.fullscreen': 'Enter full screen',
  'deck.exitFullscreen': 'Exit full screen',
  'deck.label': 'Card deck',
  'deck.tally': 'Decisions so far',
  'deck.tallyKeep': 'Keep: {n}',
  'deck.tallyUnsub': 'Unsubscribe: {n}',
  'deck.tallySkip': 'Later: {n}',
  'deck.progress': 'Channels decided',
  'deck.progressText': '{n} of {total} decided',
  'deck.ariaUnsub': 'Unsubscribe (left arrow)',
  'deck.ariaUndo': 'Undo (Z)',
  'deck.ariaSkip': 'Later (up arrow)',
  'deck.ariaKeep': 'Keep (right arrow)',
  'deck.analysis': 'Channel analysis',
  'deck.detailShort': 'Details',
  'deck.help': 'Help',
  'deck.howTo': 'How it works',
  'deck.coachTitle': 'Swipe the cards to sort',
  'deck.swipeLeft': 'Swipe left',
  'deck.swipeRight': 'Swipe right',
  'deck.swipeUp': 'Swipe up',
  'deck.tap': 'Tap',
  'deck.coachImportant':
    'Swiping left doesn’t unsubscribe right away. You confirm once more on the results screen.',
  'deck.coachKeys': 'Keyboard: ← Unsubscribe · → Keep · ↑ Later · Enter Details · ? Help',
  'deck.srHint':
    'Tap for details. Swipe right to keep, left to unsubscribe, up to decide later. Keyboard: right arrow keeps, left arrow unsubscribes, up arrow is later, Z undoes, Enter or I opens details, question mark shows the shortcuts.',
  'deck.keysTitle': 'Keyboard shortcuts',
  'deck.replayCoach': 'Show the intro again',
  'deck.milestoneHalf': 'Halfway there',
  'deck.milestoneLast': 'Last card',

  // ---- insights ----
  'insights.hour': '{h}:00',
  'insights.cell': { one: '{day} {hour}: {n} watch', other: '{day} {hour}: {n} watches' },
  'insights.monthTip':
    '{month}: {n} watches · subscriptions {subs} · {channels} channels ({newChannels} new)',
  'insights.noName': '(no name)',
  'insights.computing': 'Crunching the numbers…',
  'insights.error': 'Couldn’t compute your stats: {error}',
  'insights.empty': 'No watch history.',
  'insights.includesAll': 'includes channels you don’t subscribe to',
  'insights.videosChannels': '{videos} videos · {channels} channels',
  'insights.perDay': 'Per day you watched',
  'insights.activeDays': 'Watched on {n} days ({pct})',
  'insights.subscribedShare': 'From subscriptions',
  'insights.rewatchRate': 'Rewatches',
  'insights.rewatches': { one: '{n} watch was a repeat', other: '{n} watches were repeats' },
  'insights.lateNight': 'Late night (0–{h} h)',
  'insights.weekend': 'Weekends {pct}',
  'insights.longestStreak': 'Longest streak',
  'insights.until': 'until {day}',
  'insights.currentStreak': 'now day {n}',
  'insights.perSession': 'Per sitting',
  'insights.avgVideos': '{n} videos avg.',
  'insights.sessions': '{n} sessions · {binges} binges of 10+',
  'insights.longestSession': 'Longest sitting',
  'insights.inARow': '{n} in a row',
  'insights.busiestDay': 'Busiest day',
  'insights.newChannels': 'New channels (90 days)',
  'insights.top10': 'Top 10 channels: {pct} of the past year',
  'insights.yearTime': 'Watch time, past year (est.)',
  'insights.coverage': 'Sum of known lengths ({pct} of videos)',
  'insights.when': 'When you watch',
  'insights.heatLabel': 'Watches by weekday and hour',
  'insights.less': 'Less',
  'insights.more': 'More ({n})',
  'insights.heatHint': 'Tap a cell for the count',
  'insights.monthly': 'Month by month',
  'insights.monthlyLabel': 'Watches per month',
  'insights.barHint': 'Tap a bar for details',
  'insights.asTable': 'Show as table',
  'insights.colMonth': 'Month',
  'insights.colWatches': 'Watches',
  'insights.colSubs': 'Subscribed',
  'insights.colChannels': 'Channels',
  'insights.colNew': 'New',
  'insights.topChannels': 'Most watched this past year',
  'insights.notSubscribed': 'Not subscribed',
  'insights.unsubscribedTop': 'Watched often, not subscribed',
  'insights.topVideos': 'Watched more than once',
  'insights.times': { one: '{n} time', other: '{n} times' },
  'insights.footnote':
    'Watch time is a Subsift estimate from the lengths of the videos you watched, not the time you actually watched. Shorts: 3 minutes or less. Session: ends after a 30-minute break.',
  'insights.peakLine': 'You watch the most on {day} at {time}',
  'insights.timeMidnight': '{h} AM',
  'insights.timeDawn': '{h} AM',
  'insights.timeMorning': '{h} AM',
  'insights.timeAfternoon': '{h} PM',
  'insights.timeEvening': '{h} PM',
  'insights.timeNight': '{h} PM',
  'insights.streakNow': 'Right now',
  'insights.unitDaysNow': { one: '{n} day', other: '{n} days' },
  'insights.unitHours': { one: '{n} hour', other: '{n} hours' },
  'insights.aboutPrefix': 'about',

  // ---- settings ----
  'settings.back': 'Back',
  'settings.sortSuggestion': 'Unsubscribe first',
  'settings.sortName': 'Name',
  'settings.sortMost': 'Most watched',
  'settings.sortRandom': 'Random',
  'settings.themeSystem': 'Auto',
  'settings.themeLight': 'Light',
  'settings.themeDark': 'Dark',
  'settings.saveFailed': 'Couldn’t save',
  'settings.updateFailed': 'Couldn’t update',
  'settings.thresholdsSaved': 'Thresholds saved',
  'settings.reshuffled': 'Cards reshuffled',
  'settings.wipeConfirm': 'Delete all Subsift data on this device? This can’t be undone.',
  'settings.thresholds': 'Suggestion thresholds',
  'settings.staleDays': 'More than {n} days since the last watch',
  'settings.rareMax': '{n} or fewer watches in the past year',
  'settings.frequent90d': '{n} or more watches in the last 90 days',
  'settings.topPercent': 'Top {n}% of your subscriptions by watches',
  'settings.save': 'Save',
  'settings.defaults': 'Reset to defaults',
  'settings.unitDays': 'days',
  'settings.unitTimes': 'times',
  'settings.unitPercent': '%',
  'settings.value': 'Threshold',
  'settings.typeValue': 'Type a threshold',
  'settings.defaultMark': 'Default {v}',
  'settings.sheetTitle': '“{group}” threshold',
  'settings.measureStale': 'Time since you last watched',
  'settings.measureRare': 'Watches in the past year',
  'settings.measureFrequent90d': 'Watches in the last 90 days',
  'settings.measureTop': 'Rank among your subscriptions by watches (top %)',
  'settings.lower': 'Lower',
  'settings.higher': 'Higher',
  'settings.more': 'More channels in “{group}”',
  'settings.fewer': 'Fewer channels in “{group}”',
  'settings.impactLabel': 'Channels in “{group}”',
  'settings.impactSame': 'Same as now',
  'settings.impactMore': '{n} more than now',
  'settings.impactFewer': '{n} fewer than now',
  'settings.sorting': 'Sorting',
  'settings.deck': 'Sorting cards',
  'settings.cardOrder': 'Card order',
  'settings.reshuffle': 'Reshuffle',
  'settings.display': 'Display',
  'settings.theme': 'Theme',
  'settings.language': 'Language / 언어',
  'settings.languageAuto': 'Automatic',
  'settings.design': 'Design',
  'settings.designNote': 'Reloads the app',
  'settings.designArcade': 'Arcade',
  'settings.designClassic': 'Classic',
  'settings.vibrateOnSwipe': 'Vibrate when swiping',
  'settings.checking': 'Checking…',
  'settings.version': 'App version',
  'settings.currentVersion': 'Current version',
  'settings.updating': 'Updating…',
  'settings.updateNow': 'Update to the new version',
  'settings.checkUpdate': 'Check for updates',
  'settings.updateAvailable': 'New version {version} · saved data stays',
  'settings.upToDate': 'Up to date',
  'settings.updateUnknown': 'Couldn’t check for updates · offline or server down',
  'settings.privacy': 'Privacy',
  'settings.privacyNote':
    'Watch history files and decisions stay in this browser · only channel and video IDs are sent for lookups',
  'settings.wipe': 'Delete all Subsift data on this device',

  // ---- common ----
  'common.retry': 'Try again',
  'common.next': 'Next',

  // ---- upload ----
  'upload.stageRead': 'Reading the file',
  'upload.stageHistory': 'Analyzing watch history',
  'upload.stageSubs': 'Analyzing subscriptions',
  'upload.stageDone': 'Computing stats',
  'upload.saving': 'Saving',
  'upload.title': 'Choose your Takeout file',
  'upload.musicTitle': 'Include YouTube Music history?',
  'upload.musicNote': 'If included, songs you played also count as views of their channels.',
  'upload.musicInclude': 'Include',
  'upload.musicExclude': 'Leave out',
  'upload.failed': 'Couldn’t import',
  'upload.pick': 'Choose file',
  'upload.pickFine': 'or drop it here',
  'upload.hint1': 'It’s the .zip file from Google whose name starts with ',
  'upload.hint2': '.',
  'upload.types': '.tgz or unzipped .json, .html and .csv work too',
  'upload.privacy': 'The file is opened only on this device.',
  'upload.where': 'Can’t find the file?',
  'upload.whereAndroid': 'It’s in the Downloads folder of the “My Files” or “Files” app.',
  'upload.whereIphone': 'It’s in the Downloads folder of the Files app.',
  'upload.noFile': 'I don’t have the file yet',
  'upload.howToGet': 'How to get it',
  'upload.elapsed': '{n}s elapsed',
  'upload.slow': 'Large files can take over a minute. Keep the screen on.',
  'upload.done': 'Import complete',
  'upload.statWatches': 'Watches',
  'upload.statSubs': 'Subscriptions',
  'upload.doneCounts': '{events} watches, {subs} subscriptions',
  'upload.excluded':
    'Excluded: Music {music} · ads {ads} · non-watch activity {nonWatch} · unknown channel {unknown}',
  'upload.unreadableTitle': 'Almost none of your watch history could be read',
  'upload.unreadableBody':
    'Only {kept} of {total} entries were read, so most channels would show as never watched. In Takeout, switch “history” to JSON and export again.',
  'upload.unreadableGuide': 'See how to export',
  'upload.continueAnyway': 'Continue anyway',
  'upload.pickAnother': 'Choose another file',

  // ---- consent ----
  'consent.terms': 'Terms of Service',
  'consent.privacy': 'Privacy Policy',

  // ---- privacy ----
  'privacy.intro':
    'Here’s the short version. The full Privacy Policy and Terms of Service are linked below.',
  'privacy.linkTerms': 'YouTube Terms of Service',
  'privacy.linkPolicy': 'Google Privacy Policy',
  'privacy.linkPermissions': 'Manage Google account access',
  'privacy.contact': 'Contact the operator',
  'privacy.localTitle': 'Your watch history stays on this device',
  'privacy.local':
    'The Takeout file you choose is read right in the browser, and the results are stored only in this device’s browser storage. The file, video titles and watch times are never sent. Only channel and video IDs are sent to look up thumbnails and lengths. “Delete all Subsift data on this device” in Settings erases everything stored.',
  'privacy.serverTitle': 'What the server receives',
  'privacy.server':
    'To show thumbnails, channel activity and video lengths, only channel IDs and video IDs from your watch history are sent to the server — never when or how often you watched. The server looks up what YouTube makes public for those IDs, returns it, and caches only that public information for up to 30 days. It doesn’t record who asked for which ID.',
  'privacy.serverIp':
    'To prevent abuse, a transformed version of your IP address is kept briefly in server memory, never on disk or in logs.',
  'privacy.hostingTitle': 'Server (Oracle Cloud, Korea)',
  'privacy.hosting':
    'The app’s files and the server run on a virtual machine at Oracle Cloud in Chuncheon, Korea, operated directly by the operator. No other relay service sits in between. Access logs on the server’s front end are off; connection error records may include an IP address and are deleted oldest first once they reach a size cap.',
  'privacy.imagesTitle': 'Thumbnail images',
  'privacy.images':
    'Channel pictures and video thumbnails are loaded by your browser straight from YouTube’s (Google’s) image servers, so Google can see the IP address and browser information of that request.',
  'privacy.googleTitle': 'Google sign-in (optional)',
  'privacy.google':
    'To unsubscribe in bulk from inside the app, you sign in with Google. Google then gives the server a permission (an access token), and the server uses it only to read your subscriptions and unsubscribe from the channels you picked. The token and your subscription list stay in the server’s memory, never on disk or in logs, and the token is revoked when the run ends or you leave the screen. This device keeps only a cookie that says you are signed in. Nothing is unsubscribed until you approve it in the confirmation dialog. To hold each account to its daily share, the server stores a transformed version of the account’s channel ID and how many channels it unsubscribed that day, for one day.',
  'privacy.googleTester':
    'For now sign-in is in testing, so only Google accounts added as test users in Google Cloud can sign in. The email you enter to be added is not stored by the server; it is passed on only to the operator’s Discord channel and used only to add you to that list. It is removed from the list and from the messages received when the test ends or when you ask.',
  'privacy.googleLimitedUse':
    'Subsift’s use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements.',
  'privacy.adsTitle': 'Ads',
  'privacy.ads':
    'If you see ads, they load only inside a separate frame (iframe) isolated from the app. The ad provider may use cookies inside that frame but can’t access the app or your stored watch history. No visitor analytics are used.',
  'privacy.ytTitle': 'YouTube API Services',
  'privacy.yt':
    'Subsift uses YouTube API Services. By using Subsift, you agree to be bound by the YouTube Terms of Service. Subsift is not made or endorsed by YouTube or Google.',

  // ---- welcome ----
  'welcome.mailTitle': 'Got the email?',
  'welcome.requestedJustNow': 'You just requested your Takeout export.',
  'welcome.requested': 'You requested your Takeout export {since}.',
  'welcome.pickReceived': 'Choose the file',
  'welcome.guideAgain': 'See the guide again',
  'welcome.noMail': 'No email yet',
  'welcome.noMailBody': 'Small exports usually arrive within minutes. Check your spam folder too.',
  'welcome.restart': 'Start over',
  'welcome.title': 'How many do you really watch?',
  'welcome.privacy': 'Your watch history opens only on this device',
  'welcome.haveFile': 'I already have the file',
  'welcome.demoReplay': 'Replay the demo',
  'welcome.body': 'Find subscriptions you don’t watch from your history, and swipe to sort them.',

  // ---- demo ----
  'demo.channel1': 'Weekend Kitchen Lab',
  'demo.channel2': 'Retro Game Reviews',
  'demo.channel3': 'Spanish in 10 Minutes',
  'demo.channel4': 'Late Night Coding Live',
  'demo.year': 'Past year',

  // ---- guide ----
  'guide.openTitle': 'Open Google Takeout',
  'guide.chooseTitle': 'Pick only subscriptions and history',
  'guide.formatTitle': 'Choose the history format',
  'guide.createTitle': 'Create the export',
  'guide.emailTitle': 'Download it from the email',
  'guide.home': 'Start',
  'guide.haveFile': 'I have the file',
  'guide.progress': 'Guide progress',
  'guide.progressText': 'Step {n} of {total}',
  'guide.slide': 'slide',
  'guide.steps': 'Guide steps',
  'guide.stepRole': 'step',
  'guide.stepLabel': 'Step {n}: {title}',
  'guide.openBody': 'Sign in with the Google account you use for YouTube.',
  'guide.openButton': 'Open Takeout',
  'guide.openNote': 'It opens in a new tab. Switch back and forth as you go.',
  'guide.chooseBody':
    'Tap [[list:All YouTube data included]], then “Deselect all”. Check only **subscriptions** and **history**, then tap “OK”.',
  'guide.formatBody':
    'Near the bottom, tap [[file:Multiple formats]], switch “history” to **JSON**, then tap “OK”.',
  'guide.createBody': 'Tap “Next step”, leave the rest as it is, and tap “Create export”.',
  'guide.emailBody':
    'Google emails you in a few minutes to a few hours. In the email, tap “Manage exports”, then “Download”.',
  'guide.emailNote': 'You can close this while you wait. Open it again to pick up here.',
  'guide.nav': 'Guide navigation',
  'guide.prev': 'Previous step',
  'guide.gotFile': 'I got the file',

  // ---- art ----
  'art.newExport': 'Create a new export',
  'art.selectData': 'Select data to include',
  'art.youtube': 'YouTube and YouTube Music',
  'art.contentOptions': 'Content options',
  'art.deselectAll': 'Deselect all',
  'art.subscriptions': 'subscriptions',
  'art.history': 'history',
  'art.watchHistory': 'history',
  'art.videos': 'videos',
  'art.playlists': 'playlists',
  'art.cancel': 'Cancel',
  'art.ok': 'OK',
  'art.multipleFormats': 'Multiple formats',
  'art.allData': 'All YouTube data included',
  'art.twoTypes': '2 types selected',
  'art.jsonFormat': 'JSON format',
  'art.destination': 'Transfer to',
  'art.sendLink': 'Send download link via email',
  'art.frequency': 'Frequency',
  'art.exportOnce': 'Export once',
  'art.everyTwoMonths': 'Every 2 months for 1 year',
  'art.fileType': 'File type & size',
  'art.createExport': 'Create export',
  'art.inProgress': 'Export in progress…',
  'art.inbox': 'Inbox',
  'art.ready': 'Your Google data is ready to download',
  'art.manageRequests': 'Manage exports',
  'art.done': 'Complete',
  'art.download': 'Download',
  'art.downloaded': 'Downloaded · Files › Downloads',

  // ---- plan ----
  'plan.title': 'How should we sort?',
  'plan.presetLabel': 'Sorting',
  'plan.recommended': 'Suggested',
  'plan.all': 'Swipe all',
  'plan.custom': 'Custom',
  'plan.recommendedHint': 'Swipe only the unclear ones. We’ll sort the rest.',
  'plan.allHint': 'Swipe every channel, one card at a time.',
  'plan.customHint': 'Choose what happens to each group.',
  'plan.shortHistory': {
    one: 'Your watch history covers {n} day. Channels were judged only within that time, so the recommendation lets you sift “Never watched” and “Not lately” yourself.',
    other:
      'Your watch history covers {n} days. Channels were judged only within that time, so the recommendation lets you sift “Never watched” and “Not lately” yourself.',
  },
  'plan.of': 'Out of {n} subscriptions',
  'plan.heroSome': { one: 'Just {n} card to swipe', other: 'Just {n} cards to swipe' },
  'plan.heroAll': { one: '{n} card to swipe', other: 'All {n} cards to swipe' },
  'plan.heroNone': 'No cards to swipe',
  'plan.sift': 'Swipe',
  'plan.siftShort': 'Swipe',
  'plan.barLabel': '{unsub} to unsubscribe, {sift} to swipe, {keep} to keep',
  'plan.groups': 'Groups',
  'plan.order': 'Card order',
  'plan.firstCards': 'First up',
  'plan.count': '{n}',
  'plan.actionFor': 'What to do with “{name}”',
  'plan.criteriaOf': 'How “{name}” is decided',
  'plan.reassure': 'You confirm once more before anything is unsubscribed.',
  'plan.start': { one: 'Swipe {n} card', other: 'Swipe {n} cards' },
  'plan.startNone': 'See result',

  // ---- crit ----
  'crit.never': 'Not a single video from this channel in your watch history',
  'crit.stale': 'Last watched more than {days} days ago',
  'crit.inactive':
    'Watched rarely or sometimes, with no public video in more than {days} days. Includes channels with no public videos or an unreadable list. Applies only once channel details are fetched.',
  'crit.rare': 'Watched 1 to {n} times in the past year',
  'crit.neutral': 'Watched now and then, without fitting another group',
  'crit.frequent':
    'Watched {n} or more times in the last 90 days, or in the top {p}% of your subscriptions over the last year',
  'crit.asOf': 'As of the last day of your watch history ({date})',
  'crit.edit': 'Change in Settings',
  'crit.now': 'Now',
  'crit.daysAgo': '{n}d ago',
  'crit.noWatch': 'No watches',
  'crit.zero': '0 watches',
  'crit.atMost': '≤ {n}',
  'crit.uploads': 'Uploads',
  'crit.watches': 'Watches',

  // ---- result ----
  'result.autoNote': {
    one: '{n} channel was added by your sorting choice.',
    other: '{n} channels were added by your sorting choice.',
  },

  // ---- classic: only the previous design (src/classic/) uses these ----
  'classic.summary.progress': '{done} / {total} done',
  'classic.summary.siftDesc': 'Swipe through cards to tidy up your subscriptions fast',
  'classic.summary.siftReady': { one: '{n} subscription to go', other: '{n} subscriptions to go' },
  'classic.result.title': 'Results',
  'classic.result.pileCount': { one: '{n} channel', other: '{n} channels' },
  'classic.picks.view': 'View',
  'classic.picks.grid': 'Grid',
  'classic.picks.list': 'List',
  'classic.picks.start': {
    one: 'Unsubscribe from {n} channel',
    other: 'Unsubscribe from {n} channels',
  },
  'classic.insights.peak': 'You watch most on {day}s, around {hour}.',
  'classic.insights.max': 'Max {n}',
  'classic.plan.toUnsub': 'Unsubscribe',
  'classic.plan.toKeep': 'Keep',
  'classic.plan.heroSome': { one: 'Just {n} card to swipe', other: 'Just {n} cards to swipe' },
  'classic.plan.heroAll': { one: '{n} card to swipe', other: 'All {n} cards to swipe' },
  'classic.app.loadingWait': 'Just a moment, please',
  'classic.welcome.title': 'Swipe away the\nsubscriptions you never watch',
  'classic.welcome.haveFile': 'I already have a Takeout file',
} satisfies Catalog

export default en
