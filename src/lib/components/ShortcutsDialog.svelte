<script lang="ts">
  import X from '@lucide/svelte/icons/x'

  let { paged }: { paged: boolean } = $props()

  let dialog: HTMLDialogElement
  export const open = () => dialog.showModal()

  const rows = $derived<[string[], string][]>([
    ...(paged
      ? ([
          [['←', '→'], 'Trang trước, trang sau'],
          [['Space'], 'Trang sau (kèm Shift để lui)'],
          [['Home', 'End'], 'Đầu chương, cuối chương'],
        ] as [string[], string][])
      : ([
          [['←', '→'], 'Chương trước, chương sau'],
          [['Space'], 'Cuộn xuống một màn hình'],
          [['A'], 'Bật hoặc dừng tự cuộn'],
        ] as [string[], string][])),
    [['P', 'N'], 'Chương trước, chương sau'],
    [['/'], 'Tìm trong truyện'],
    [['B'], 'Thêm hoặc bỏ dấu trang'],
    [['L'], 'Nghe đọc, tạm dừng'],
    [['[', ']'], 'Đọc chậm hơn, nhanh hơn'],
    [['T'], 'Mục lục, dấu trang, ghi chú'],
    [['S'], 'Cài đặt'],
    [['G'], 'Bật hoặc tắt ngụy trang'],
    [['`'], 'Khi ngụy trang: che kín màn hình'],
    [['+', '−'], 'Cỡ chữ to hơn, nhỏ hơn'],
    [['C'], 'Thu gọn như cuốn sách, mở rộng lại'],
    [['F'], 'Toàn màn hình'],
    [['?'], 'Bảng phím tắt này'],
  ])
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="shortcuts-title"
  class="m-auto max-h-[calc(100dvh-2rem)] w-[min(27rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel p-6"
  onclick={(event) => {
    if (event.target === dialog) dialog.close()
  }}
>
  <div class="flex items-center justify-between">
    <h2 id="shortcuts-title" class="text-lg font-semibold">Phím tắt</h2>
    <button class="icon-btn -mr-2" aria-label="Đóng" onclick={() => dialog.close()}><X size={20} /></button>
  </div>
  <dl class="mt-2">
    {#each rows as [keys, label]}
      <div class="flex min-h-10 items-center justify-between gap-4">
        <dt class="order-last flex gap-1.5">
          {#each keys as key}
            <kbd class="min-w-8 rounded-md border border-line bg-bg px-2 py-1 text-center font-sans text-sm">{key}</kbd>
          {/each}
        </dt>
        <dd>{label}</dd>
      </div>
    {/each}
  </dl>
</dialog>
