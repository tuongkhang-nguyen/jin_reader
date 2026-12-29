<script lang="ts">
  import Search from '@lucide/svelte/icons/search'
  import X from '@lucide/svelte/icons/x'
  import { onDestroy } from 'svelte'
  import type { Book } from '../db'
  import type { SearchHit } from '../reader/search-core'
  import type { SearchRequest, SearchUpdate } from '../reader/search.worker'

  let { book, onpick }: { book: Book; onpick: (hit: SearchHit) => void } = $props()

  let dialog: HTMLDialogElement
  let input: HTMLInputElement
  let query = $state('')
  let hits = $state.raw<SearchHit[]>([])
  let status = $state<'idle' | 'searching' | 'done' | 'capped' | 'failed'>('idle')
  let worker: Worker | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  export function open() {
    dialog.showModal()
    input.select()
  }

  function stop() {
    clearTimeout(timer)
    worker?.terminate()
    worker = undefined
  }
  onDestroy(stop)

  function search() {
    stop()
    hits = []
    const text = query.trim()
    if (text.length < 2) {
      status = 'idle'
      return
    }
    status = 'searching'
    worker = new Worker(new URL('../reader/search.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<SearchUpdate>) => {
      if (data.hits.length) hits = [...hits, ...data.hits]
      if (!data.done) return
      status = data.capped ? 'capped' : 'done'
      stop()
    }
    worker.onerror = () => {
      status = 'failed'
      stop()
    }
    worker.postMessage({ bookId: book.id, query: text, chapters: book.chapterChars.length } satisfies SearchRequest)
  }

  const chapterName = (chapter: number) => book.toc.findLast((entry) => entry.chapter <= chapter)?.title ?? ''
  const message = $derived.by(() => {
    const count = hits.length.toLocaleString('vi')
    if (status === 'searching') return hits.length ? `Đang tìm, đã thấy ${count} chỗ…` : 'Đang tìm…'
    if (status === 'capped') return `Có rất nhiều kết quả, chỉ hiện ${count} chỗ đầu tiên. Hãy gõ thêm chữ để thu hẹp.`
    if (status === 'failed') return 'Không tìm được trong truyện này. Hãy thử lại.'
    if (status === 'done') return hits.length ? `Tìm thấy ${count} chỗ` : 'Không tìm thấy trong truyện này.'
    return 'Gõ ít nhất hai ký tự. Gõ không dấu vẫn tìm ra chữ có dấu.'
  })
</script>

<dialog
  bind:this={dialog}
  aria-label="Tìm trong truyện"
  class="mx-auto mt-[max(1rem,env(safe-area-inset-top))] mb-auto w-[min(42rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-panel sm:mt-16"
  onclick={(event) => {
    if (event.target === dialog) dialog.close()
  }}
>
  <div class="flex max-h-[min(44rem,85dvh)] flex-col">
    <form
      class="flex flex-none items-center gap-1 border-b border-line py-1.5 pr-1.5 pl-4"
      onsubmit={(event) => {
        event.preventDefault()
        search()
      }}
    >
      <Search size={18} class="flex-none text-soft" />
      <input
        bind:this={input}
        bind:value={query}
        type="search"
        placeholder="Tìm trong truyện"
        aria-label="Tìm trong truyện"
        class="h-11 min-w-0 grow bg-transparent px-2 outline-none placeholder:text-soft"
        onkeydown={(event) => {
          // Mặc định Esc chỉ xóa chữ trong ô tìm, phải bấm lần nữa mới đóng.
          if (event.key !== 'Escape') return
          event.preventDefault()
          dialog.close()
        }}
        oninput={() => {
          clearTimeout(timer)
          timer = setTimeout(search, 350)
        }}
      />
      <button type="button" class="icon-btn" aria-label="Đóng tìm kiếm" onclick={() => dialog.close()}><X size={20} /></button>
    </form>
    <p class="flex-none px-5 py-3 text-sm text-soft" role="status">{message}</p>
    {#if hits.length}
      <ul class="min-h-0 grow overflow-y-auto overscroll-contain border-t border-line">
        {#each hits as hit}
          <li class="hit border-b border-line last:border-0">
            <button
              class="w-full px-5 py-3 text-left hover:bg-bg focus-visible:-outline-offset-2"
              onclick={() => {
                dialog.close()
                onpick(hit)
              }}
            >
              <span class="block truncate text-sm text-soft">{chapterName(hit.chapter)}</span>
              <span class="mt-0.5 line-clamp-2 font-serif wrap-anywhere">
                {hit.before}<mark class="rounded-sm bg-accent px-0.5 text-on-accent">{hit.match}</mark>{hit.after}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</dialog>

<style>
  .hit {
    content-visibility: auto;
    contain-intrinsic-size: auto 5rem;
  }
</style>
