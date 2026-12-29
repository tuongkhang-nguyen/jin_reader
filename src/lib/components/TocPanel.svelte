<script lang="ts">
  import Download from '@lucide/svelte/icons/download'
  import Pencil from '@lucide/svelte/icons/pencil'
  import Search from '@lucide/svelte/icons/search'
  import Trash2 from '@lucide/svelte/icons/trash-2'
  import X from '@lucide/svelte/icons/x'
  import { tick } from 'svelte'
  import type { Book, Bookmark, Highlight, HighlightColor } from '../db'
  import { downloadFile, notesToMarkdown } from '../notes-export'
  import type { Position } from '../reader/position'
  import { searchToc, toSearchable } from '../reader/toc-search'
  import { removeRecord } from '../records'

  interface Props {
    book: Book
    chapter: number
    bookmarks: Bookmark[]
    highlights: Highlight[]
    onpick: (position: Position) => void
    onedit: (highlight: Highlight) => void
  }
  let { book, chapter, bookmarks, highlights, onpick, onedit }: Props = $props()

  const TABS = { toc: 'Mục lục', bookmarks: 'Dấu trang', notes: 'Ghi chú' } as const
  type Tab = keyof typeof TABS
  let tab = $state<Tab>('toc')
  let tabList: HTMLElement

  const ROW = 46
  let dialog: HTMLDialogElement
  let list = $state<HTMLElement>()
  let query = $state('')
  let scrollTop = $state(0)
  let height = $state(600)

  const entries = $derived(toSearchable(book.toc))
  const currentEntry = $derived(entries.findLast((entry) => entry.chapter <= chapter))
  const matches = $derived(searchToc(entries, query))
  // Truyện dài có hàng nghìn chương, chỉ dựng những dòng đang hiện.
  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW) - 6))
  const rows = $derived(matches.slice(start, Math.ceil((scrollTop + height) / ROW) + 6))

  const sortedMarks = $derived([...bookmarks].sort((a, b) => a.chapter - b.chapter || a.offset - b.offset))
  const sortedNotes = $derived([...highlights].sort((a, b) => a.chapter - b.chapter || a.start - b.start))
  const chapterName = (index: number) => book.toc.findLast((entry) => entry.chapter <= index)?.title ?? ''
  const edges: Record<HighlightColor, string> = { yellow: '#facc15', green: '#4ac878', blue: '#50a0fa', pink: '#f472b6' }

  export async function open() {
    query = ''
    tab = 'toc'
    dialog.showModal()
    await tick()
    scrollToCurrent()
    list?.focus()
  }

  function scrollToCurrent() {
    if (!list) return
    const index = currentEntry ? entries.indexOf(currentEntry) : 0
    list.scrollTop = index * ROW - list.clientHeight / 2 + ROW
    scrollTop = list.scrollTop
  }

  async function choose(next: Tab) {
    tab = next
    await tick()
    if (next === 'toc') scrollToCurrent()
  }

  function onkeydown(event: KeyboardEvent) {
    const names = Object.keys(TABS) as Tab[]
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    void choose(names[(names.indexOf(tab) + step + names.length) % names.length]!)
    tabList.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.focus()
  }

  function pick(target: Position) {
    dialog.close()
    onpick(target)
  }

  const exportNotes = () =>
    downloadFile(new Blob([notesToMarkdown(book, highlights)], { type: 'text/markdown' }), `${book.title} - ghi chú.md`)
</script>

<dialog
  bind:this={dialog}
  aria-label="Mục lục"
  class="toc m-0 h-dvh max-h-none w-[min(25rem,90vw)] max-w-none border-r border-line bg-panel"
  onclick={(event) => {
    if (event.target === dialog) dialog.close()
  }}
>
  <div class="flex h-full flex-col pt-[env(safe-area-inset-top)]">
    <div class="flex flex-none items-center border-b border-line pr-1.5 pl-2">
      <!-- svelte-ignore a11y_interactive_supports_focus -->
      <div bind:this={tabList} role="tablist" class="flex min-w-0 grow" {onkeydown}>
        {#each Object.entries(TABS) as [name, label] (name)}
          <button
            role="tab"
            data-tab={name}
            aria-selected={tab === name}
            tabindex={tab === name ? 0 : -1}
            class={[
              '-mb-px h-13 border-b-2 px-3 font-semibold whitespace-nowrap focus-visible:-outline-offset-4',
              tab === name ? 'border-accent text-accent' : 'border-transparent text-soft hover:text-ink',
            ]}
            onclick={() => choose(name as Tab)}
          >
            {label}
          </button>
        {/each}
      </div>
      <button class="icon-btn" aria-label="Đóng mục lục" onclick={() => dialog.close()}><X size={20} /></button>
    </div>

    {#if tab === 'toc'}
      <form
        class="flex-none px-4 py-3"
        onsubmit={(event) => {
          event.preventDefault()
          if (query.trim() && matches[0]) pick({ chapter: matches[0].chapter, offset: 0 })
        }}
      >
        <label class="flex h-11 items-center gap-2 rounded-lg border border-line bg-bg px-3">
          <Search size={17} class="flex-none text-soft" />
          <input
            type="search"
            bind:value={query}
            onkeydown={(event) => {
              // Mặc định Esc chỉ xóa chữ trong ô tìm, phải bấm lần nữa mới đóng.
              if (event.key !== 'Escape') return
              event.preventDefault()
              dialog.close()
            }}
            oninput={() => list && (list.scrollTop = scrollTop = 0)}
            placeholder="Số hoặc tên chương"
            aria-label="Tìm chương theo số hoặc tên"
            class="w-full min-w-0 bg-transparent outline-none placeholder:text-soft"
          />
        </label>
      </form>
      <div
        bind:this={list}
        bind:clientHeight={height}
        class="min-h-0 grow overflow-y-auto overscroll-contain border-t border-line outline-none"
        tabindex="-1"
        onscroll={() => (scrollTop = list?.scrollTop ?? 0)}
      >
        <ul class="relative" style="height:{matches.length * ROW}px">
          {#each rows as entry, i (start + i)}
            <li class="absolute inset-x-0" style="top:{(start + i) * ROW}px;height:{ROW}px">
              <button
                class={[
                  'h-full w-full truncate pr-4 text-left hover:bg-bg focus-visible:-outline-offset-2',
                  entry === currentEntry && 'bg-bg font-semibold text-accent',
                ]}
                style="padding-left:{1.25 + Math.min(entry.depth, 4)}rem"
                title={entry.title}
                aria-current={entry === currentEntry ? 'location' : undefined}
                onclick={() => pick({ chapter: entry.chapter, offset: 0 })}
              >
                {entry.title}
              </button>
            </li>
          {/each}
        </ul>
        {#if !matches.length}<p class="px-5 py-8 text-soft">Không tìm thấy chương nào.</p>{/if}
      </div>
    {:else if tab === 'bookmarks'}
      <ul class="min-h-0 grow overflow-y-auto overscroll-contain">
        {#each sortedMarks as mark (mark.id)}
          <li class="flex items-start border-b border-line">
            <button
              class="min-w-0 grow py-3 pl-5 text-left hover:bg-bg focus-visible:-outline-offset-2"
              onclick={() => pick({ chapter: mark.chapter, offset: mark.offset })}
            >
              <span class="block truncate font-semibold">{chapterName(mark.chapter)}</span>
              <span class="mt-0.5 line-clamp-2 text-sm text-soft">{mark.text}</span>
            </button>
            <button class="icon-btn m-1 text-soft" aria-label="Xóa dấu trang" title="Xóa" onclick={() => removeRecord('bookmark', mark.id)}>
              <Trash2 size={16} />
            </button>
          </li>
        {:else}
          <li class="px-5 py-8 text-soft text-pretty">Chưa có dấu trang. Bấm biểu tượng dấu trang ở thanh trên để lưu chỗ đang đọc.</li>
        {/each}
      </ul>
    {:else}
      <ul class="min-h-0 grow overflow-y-auto overscroll-contain">
        {#each sortedNotes as item (item.id)}
          <li class="flex items-start border-b border-line">
            <button
              class="min-w-0 grow py-3 pl-5 text-left hover:bg-bg focus-visible:-outline-offset-2"
              onclick={() => pick({ chapter: item.chapter, offset: item.start })}
            >
              <span class="block truncate text-sm text-soft">{chapterName(item.chapter)}</span>
              <span class="mt-1 flex gap-2.5">
                <span class="w-1 flex-none rounded-full" style="background:{edges[item.color]}"></span>
                <span class="line-clamp-4 font-serif">{item.text}</span>
              </span>
              {#if item.note}<span class="mt-1.5 block whitespace-pre-line wrap-anywhere">{item.note}</span>{/if}
            </button>
            <span class="flex flex-none flex-col p-1">
              <button class="icon-btn text-soft" aria-label="Sửa ghi chú" title="Sửa ghi chú" onclick={() => onedit(item)}>
                <Pencil size={16} />
              </button>
              <button class="icon-btn text-soft" aria-label="Xóa ghi chú" title="Xóa" onclick={() => removeRecord('highlight', item.id)}>
                <Trash2 size={16} />
              </button>
            </span>
          </li>
        {:else}
          <li class="px-5 py-8 text-soft text-pretty">Chưa có ghi chú. Bôi đen một đoạn trong truyện để tô màu hoặc ghi chú.</li>
        {/each}
      </ul>
      {#if sortedNotes.length}
        <div class="flex-none border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button class="btn w-full" onclick={exportNotes}><Download size={18} /> Xuất ra file Markdown</button>
        </div>
      {/if}
    {/if}
  </div>
</dialog>

<style>
  .toc[open] {
    transition: translate 0.2s ease-out;
    @starting-style {
      translate: -100% 0;
    }
  }
</style>
