<script lang="ts">
  import Header from './Header.svelte'
  import Icon from './Icon.svelte'

  let { onback }: { onback: () => void } = $props()

  /** Operator contact, set at build time (VITE_CONTACT_URL: mailto: or https:). */
  const contact = (import.meta.env.VITE_CONTACT_URL as string | undefined)?.trim() ?? ''
  const safeContact = /^(mailto:|https:\/\/)/.test(contact) ? contact : ''

  const LINKS = [
    ['YouTube 서비스 약관', 'https://www.youtube.com/t/terms'],
    ['Google 개인정보처리방침', 'https://policies.google.com/privacy'],
    ['Google 계정 접근 권한 관리', 'https://myaccount.google.com/permissions'],
  ] as const
</script>

<main class="screen">
  <Header title="개인정보와 이용 안내" back={onback} />

  <section class="section prose">
    <h2>시청 기록은 이 기기에서만 열어요</h2>
    <p>
      올린 Takeout 파일은 브라우저 안에서 바로 읽고, 결과는 이 기기의 브라우저 저장소에만 저장해요.
      파일도, 시청 기록도, 영상 제목도 서버로 보내지 않아요. 설정의 "이 기기의 Subsift 데이터 모두
      삭제"를 누르면 저장된 내용이 모두 지워져요.
    </p>
  </section>

  <section class="section prose">
    <h2>서버가 받는 것</h2>
    <p>
      썸네일, 채널 활동, 영상 길이를 보여 주려고 채널 ID와 영상 ID만 서버에 보내요. 언제 봤는지, 몇
      번 봤는지는 보내지 않아요. 서버는 이 ID로 YouTube에 공개된 정보를 찾아서 돌려주고, 그 공개
      정보만 최대 30일 동안 캐시해요. 누가 어떤 ID를 물었는지는 기록하지 않아요.
    </p>
    <p>
      과도한 요청을 막으려고 접속 IP를 변형한 값을 서버 메모리에 잠시 두고, 디스크나 로그에는 남기지
      않아요.
    </p>
  </section>

  <section class="section prose">
    <h2>Google 로그인 (선택)</h2>
    <p>
      "구독 취소"를 앱 안에서 한 번에 하려면 Google 계정으로 로그인해야 해요. 이때 받는 권한은 내
      구독 목록을 읽고 내가 고른 채널의 구독을 취소하는 데에만 써요. 로그인 정보(액세스 토큰)는 이
      탭의 메모리에만 두고 저장하지 않아요. 구독 취소는 확인 창에서 직접 승인해야만 실행돼요.
    </p>
    <p>
      Subsift가 Google API에서 받은 정보를 쓰고 다른 앱으로 넘기는 방식은 제한적 사용(Limited Use)
      요구사항을 포함한 Google API 서비스 사용자 데이터 정책을 따라요.
    </p>
  </section>

  <section class="section prose">
    <h2>광고</h2>
    <p>
      광고가 보인다면 앱과 분리된 별도 창(iframe) 안에서만 불러와요. 광고 제공자는 그 창 안에서
      쿠키를 쓸 수 있지만, 앱 화면이나 저장된 시청 기록에는 접근할 수 없어요. 방문 분석 도구는 쓰지
      않아요.
    </p>
  </section>

  <section class="section prose">
    <h2>YouTube API 서비스</h2>
    <p>
      Subsift는 YouTube API 서비스를 사용해요. Subsift를 쓰면 YouTube 서비스 약관에 동의하는 것으로
      봐요. Subsift는 YouTube나 Google이 만들거나 보증하는 서비스가 아니에요.
    </p>
  </section>

  <ul class="list">
    {#each LINKS as [label, href] (href)}
      <li>
        <a class="row-action" {href} target="_blank" rel="noopener noreferrer">
          <span>{label}</span>
          <Icon name="external" size={16} class="chevron" />
        </a>
      </li>
    {/each}
    {#if safeContact}
      <li>
        <a class="row-action" href={safeContact} target="_blank" rel="noopener noreferrer">
          <span>운영자에게 문의</span>
          <Icon name="external" size={16} class="chevron" />
        </a>
      </li>
    {/if}
  </ul>
</main>

<style>
  .prose h2 {
    margin: 0;
    padding: 0 0.25rem;
    font-size: 1.0625rem;
    font-weight: 650;
    letter-spacing: -0.01em;
    line-height: 1.3;
  }
  .prose p {
    margin: 0;
    padding: 0 0.25rem;
    color: var(--muted);
    font-size: 0.9375rem;
    line-height: 1.6;
  }
  .row-action span {
    flex: 1;
  }
</style>
