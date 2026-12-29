<script lang="ts">
  import { tick } from 'svelte'
  import CoverScreen from './lib/components/CoverScreen.svelte'
  import Library from './lib/components/Library.svelte'
  import Reader from './lib/components/Reader.svelte'
  import Stats from './lib/components/Stats.svelte'
  import { applyIcon } from './lib/disguise.svelte'
  import { applySettings } from './lib/settings.svelte'

  const readRoute = () => /^#\/read\/([\w-]+)$/.exec(location.hash)?.[1] ?? null

  let bookId = $state(readRoute())
  let page = $state(location.hash)

  // Chạy trước khi giao diện con đo chiều cao chữ.
  $effect.pre(applySettings)
  $effect(applyIcon)

  function onhashchange() {
    const next = readRoute()
    if (location.hash === page) return
    const update = async () => {
      bookId = next
      page = location.hash
      await tick()
    }
    if (!document.startViewTransition) return void update()
    // Bấm nhanh sang trang khác thì hiệu ứng trước bị hủy, đó không phải lỗi.
    document.startViewTransition(update).ready.catch(() => {})
  }
</script>

<svelte:window {onhashchange} />
<CoverScreen />

{#if bookId}
  {#key bookId}
    <Reader {bookId} />
  {/key}
{:else if page === '#/stats'}
  <Stats />
{:else}
  <Library />
{/if}
