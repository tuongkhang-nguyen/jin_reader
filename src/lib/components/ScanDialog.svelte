<script lang="ts">
  import X from '@lucide/svelte/icons/x'
  import type { Book } from '../db'
  import { AHEAD, pauseScan, queueScan, rescan, scan, WHOLE_BOOK, type ScanJob } from '../scan.svelte'

  let { jobs }: { jobs: Record<string, ScanJob> } = $props()

  let dialog: HTMLDialogElement
  let book = $state.raw<Book>()
  let confirming = $state(false)
  const job = $derived(book && jobs[book.id])
  const long = $derived((book?.chapterChars.length ?? 0) > WHOLE_BOOK)

  export function open(next: Book) {
    book = next
    confirming = false
    dialog.showModal()
  }

  const time = (at: number) => new Date(at).toLocaleString('vi', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="scan-title"
  class="m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line bg-panel p-5"
  onclick={(event) => {
    if (event.target === dialog) dialog.close()
  }}
>
  {#if book}
    <div class="flex items-start justify-between gap-2">
      <h2 id="scan-title" class="pt-2 text-lg font-semibold text-balance">Quét AI “{book.title}”</h2>
      <button class="icon-btn -mr-2" aria-label="Đóng" onclick={() => dialog.close()}><X size={20} /></button>
    </div>
    {#if job}
      <div role="status">
        {#if job.total}
          <progress class="bar mt-4" value={job.done} max={job.total} aria-label="Tiến độ quét"></progress>
          <p class="mt-2 text-sm">Đã xong {job.done}/{job.total} chương{long ? ' tính từ chỗ đang đọc' : ''}.</p>
        {/if}
        <p class="mt-2 text-sm text-soft">
          {#if job.error}{job.error} Bấm quét tiếp để thử lại.
          {:else if job.state === 'done'}Kết quả đã lưu, các lần nghe sau không gọi AI nữa.
          {:else if job.state === 'paused'}Đang tạm dừng.
          {:else if scan.waitUntil > Date.now()}Đã hết phần lượt dành cho quét nền. App tự quét tiếp lúc {time(scan.waitUntil)} nếu đang mở, hoặc ở lần mở sau đó.
          {:else if scan.active === book.id}Đang quét. Bạn cứ đọc hoặc nghe bình thường; đóng app thì lần sau quét tiếp từ chỗ dở.
          {:else}Đang chờ tới lượt.{/if}
        </p>
      </div>
    {:else}
      <p class="mt-3">
        AI phân tích ai nói câu nào rồi lưu lại, nên lúc nghe không phải chờ và không tốn thêm lượt.
        {long ? `Truyện này dài, nên app chỉ quét ${AHEAD} chương tính từ chỗ đang đọc, rồi quét tiếp khi bạn đọc tới.` : 'App quét cả truyện, có thể mất vài ngày nếu hết lượt miễn phí.'}
      </p>
      <p class="mt-3 text-sm text-soft">
        <strong class="font-semibold text-ink">Nội dung {long ? 'các chương đó' : 'cả truyện'} sẽ được gửi tới Google,</strong> kể cả chương bạn chưa đọc.
      </p>
    {/if}
    {#if confirming}
      <p class="mt-4 text-sm font-semibold">Quét lại sẽ bỏ kết quả cũ và tốn lượt từ đầu. Bạn chắc chứ?</p>
    {/if}
    <div class="mt-5 flex flex-wrap justify-end gap-3">
      {#if confirming}
        <button class="btn" onclick={() => (confirming = false)}>Giữ kết quả cũ</button>
        <button
          class="btn text-danger"
          onclick={() => {
            confirming = false
            if (book) void rescan(book.id)
          }}>Quét lại từ đầu</button
        >
      {:else}
        {#if job?.done}<button class="btn" onclick={() => (confirming = true)}>Quét lại</button>{/if}
        {#if job?.state === 'on'}
          <button class="btn" onclick={() => book && pauseScan(book.id)}>Tạm dừng</button>
        {:else if job?.state !== 'done'}
          <button class="btn btn-primary" onclick={() => book && queueScan(book.id)}>{job ? 'Quét tiếp' : 'Bắt đầu quét'}</button>
        {/if}
      {/if}
    </div>
  {/if}
</dialog>
