<script lang="ts">
  import { cover } from '../disguise.svelte'
  import { settings } from '../settings.svelte'
  import CoverCode from './CoverCode.svelte'
  import CoverSheet from './CoverSheet.svelte'

  let dialog: HTMLDialogElement

  // Dùng showModal để nằm trên cả các hộp thoại đang mở.
  $effect(() => {
    if (!cover.open) return dialog.close()
    dialog.showModal()
    dialog.focus() // Đừng để nút trên thanh nghe tự được chọn.
  })

  const onBar = (event: Event) => !!(event.target as Element).closest?.('[role="group"]')

  function onkeydown(event: KeyboardEvent) {
    if (settings.disguise && event.code === 'Backquote' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!event.repeat) cover.open = !cover.open
    } else if (cover.open) {
      // Phím trên thanh nghe (Tab, mũi tên, phím cách để bấm nút) thì để thanh tự xử lý.
      if (!/^(Escape|l)$/i.test(event.key) && onBar(event)) return
      // Đang nghe thì L và phím cách vẫn tạm dừng, đọc tiếp được.
      if (cover.listening && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && /^[l ]$/i.test(event.key)) {
        event.preventDefault()
        cover.listening.toggle()
      }
      // Không để phím nào khác lọt xuống trang đọc, kể cả Esc.
      event.stopImmediatePropagation()
      if (event.key === 'Escape') event.preventDefault()
    }
  }
</script>

<svelte:window onkeydowncapture={onkeydown} />

<!-- Chạm hai lần để quay lại, vì điện thoại không có phím. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  tabindex="-1"
  closedby="none"
  aria-label={settings.disguiseAs === 'code' ? 'Trình soạn mã' : 'Bảng tính'}
  class="cover"
  onclose={() => (cover.open = false)}
  ondblclick={(event) => {
    if (!onBar(event)) cover.open = false
  }}
>
  {#if cover.open}
    {#if settings.disguiseAs === 'code'}<CoverCode />{:else}<CoverSheet />{/if}
    {@render cover.listening?.bar()}
  {/if}
</dialog>

<style>
  .cover {
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    touch-action: manipulation;
    user-select: none;
    outline: none;
  }
</style>
