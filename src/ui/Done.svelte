<script lang="ts">
  import type { DeckState } from '../lib/deck.svelte'

  let { deck, onback }: { deck: DeckState; onback: () => void } = $props()
  const c = $derived(deck.counts)
</script>

<main class="screen">
  <div class="panel">
    <h2>정리 완료</h2>
    <p class="muted">모든 채널을 살펴봤습니다.</p>
    <dl>
      <div>
        <dt>유지</dt>
        <dd class="keep">{c.keep}</dd>
      </div>
      <div>
        <dt>구독 취소</dt>
        <dd class="unsub">{c.unsub}</dd>
      </div>
      <div>
        <dt>나중에</dt>
        <dd class="skip">{c.skip}</dd>
      </div>
    </dl>
    <p class="muted">구독 취소 목록 내보내기는 다음 업데이트에서 제공됩니다.</p>
  </div>
  <button class="btn btn-primary" onclick={onback}>요약으로 돌아가기</button>
</main>

<style>
  dl {
    display: flex;
    gap: 1rem;
    margin: 1rem 0;
  }
  dl div {
    flex: 1;
    background: var(--surface-2);
    border-radius: 12px;
    padding: 0.75rem;
    text-align: center;
  }
  dt {
    color: var(--muted);
    font-size: 0.85rem;
  }
  dd {
    margin: 0;
    font-size: 1.75rem;
    font-weight: 700;
  }
  .keep {
    color: var(--keep);
  }
  .unsub {
    color: var(--unsub);
  }
  .skip {
    color: var(--skip);
  }
</style>
