<script lang="ts">
  let { subtitle = '' }: { subtitle?: string } = $props()
</script>

<header>
  <img src="/favicon.svg" alt="" width="36" height="36" />
  <div>
    <h1>Subsift</h1>
    {#if subtitle}<p class="muted">{subtitle}</p>{/if}
  </div>
</header>

<style>
  header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  img {
    border-radius: 9px;
  }
  h1 {
    font-size: 1.4rem;
  }
  p {
    margin: 0;
    font-size: 0.9rem;
  }
</style>
