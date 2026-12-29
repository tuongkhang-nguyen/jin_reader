<script lang="ts">
  import { pageTitle } from '../disguise.svelte'
  import Archive from '@lucide/svelte/icons/archive'
  import ChartColumn from '@lucide/svelte/icons/chart-column'
  import CloudDownload from '@lucide/svelte/icons/cloud-download'
  import Download from '@lucide/svelte/icons/download'
  import Plus from '@lucide/svelte/icons/plus'
  import Sparkles from '@lucide/svelte/icons/sparkles'
  import Search from '@lucide/svelte/icons/search'
  import Trash2 from '@lucide/svelte/icons/trash-2'
  import X from '@lucide/svelte/icons/x'
  import { liveQuery } from 'dexie'
  import { untrack } from 'svelte'
  import { ai } from '../ai.svelte'
  import { allJobs, queueScan, scan, type ScanJob } from '../scan.svelte'
  import { db, type Book, type CloudBook, type Progress } from '../db'
  import { fold } from '../epub/text'
  import { describeError, importEpub } from '../importer'
  import { deleteBook, unloadBook } from '../records'
  import { downloadBook, sync } from '../sync.svelte'
  import { closeIosHint, installApp, pwa, updateApp } from '../pwa.svelte'
  import AiDialog from './AiDialog.svelte'
  import BackupDialog from './BackupDialog.svelte'
  import ScanDialog from './ScanDialog.svelte'
  import Cover from './Cover.svelte'

  interface Shelf {
    book: Book
    progress?: Progress
  }

  interface Notice {
    text: string
    bad?: boolean
  }

  let shelf = $state.raw<Shelf[]>()
  let cloud = $state.raw<CloudBook[]>([])
  let uploaded = $state.raw<string[]>([])
  let downloading = $state<Record<string, number>>({})
  let loadError = $state(false)
  let query = $state('')
  let sort = $state<'recent' | 'added' | 'title'>('recent')
  let importing = $state<{ name: string; ratio: number; index: number; total: number }>()
  let notices = $state<Notice[]>([])
  let dragging = $state(false)
  let doomed = $state.raw<Book>()

  let fileInput: HTMLInputElement
  let deleteDialog: HTMLDialogElement
  let backup: BackupDialog
  let aiDialog: AiDialog
  let scanDialog: ScanDialog
  let jobs = $state.raw<Record<string, ScanJob>>({})

  $effect(() => {
    const subscription = liveQuery(allJobs).subscribe({
      next: (rows) => (jobs = Object.fromEntries(rows.map((job) => [job.bookId, job]))),
      error: console.error,
    })
    return () => subscription.unsubscribe()
  })
  function scanLabel(job: ScanJob | undefined) {
    if (!job) return 'Quét AI'
    if (job.state === 'done') return 'Đã quét AI'
    const count = job.total ? ` ${job.done}/${job.total}` : ''
    return `${job.state === 'paused' ? 'Dừng quét' : 'Đang quét'}${count}`
  }

  $effect(() => {
    const subscription = liveQuery(async () => {
      const [books, progress, remote, sent] = await Promise.all([
        db.books.toArray(),
        db.progress.toArray(),
        db.cloud.toArray(),
        db.meta.get('uploaded'),
      ])
      const byBook = new Map(progress.map((item) => [item.bookId, item]))
      return {
        shelf: books.map((book): Shelf => ({ book, progress: byBook.get(book.id) })),
        cloud: remote.sort((a, b) => a.title.localeCompare(b.title, 'vi', { numeric: true })),
        uploaded: (sent?.value as string[] | undefined) ?? [],
      }
    }).subscribe({
      next: (value) => ({ shelf, cloud, uploaded } = value),
      error: (error) => {
        console.error(error)
        loadError = true
      },
    })
    return () => subscription.unsubscribe()
  })

  const lastTouched = ({ book, progress }: Shelf) => progress?.updatedAt ?? book.addedAt
  const current = $derived(
    shelf
      ?.filter((item) => item.progress)
      .reduce<Shelf | undefined>((best, item) => (!best || lastTouched(item) > lastTouched(best) ? item : best), undefined),
  )
  const visible = $derived.by(() => {
    const needle = fold(query.trim())
    const list = (shelf ?? []).filter(({ book }) => fold(`${book.title} ${book.author}`).includes(needle))
    if (sort === 'title') return list.sort((a, b) => a.book.title.localeCompare(b.book.title, 'vi', { numeric: true }))
    if (sort === 'added') return list.sort((a, b) => b.book.addedAt - a.book.addedAt)
    return list.sort((a, b) => lastTouched(b) - lastTouched(a))
  })

  const percent = (progress?: Progress) => Math.floor((progress?.ratio ?? 0) * 100)
  const chapterName = ({ book, progress }: Shelf) =>
    book.toc.findLast((entry) => entry.chapter <= (progress?.chapter ?? 0))?.title ?? ''

  async function importFiles(files: File[]) {
    if (importing || !files.length) return
    notices = []
    const epubs = files.filter((file) => /\.epub$/i.test(file.name))
    if (epubs.length < files.length) {
      notices.push({ text: 'Chỉ nhận file .epub, các file khác đã được bỏ qua.', bad: true })
    }
    // Xin trình duyệt không tự xóa tủ sách khi máy thiếu dung lượng.
    if (epubs.length) void navigator.storage?.persist?.()

    const added: string[] = []
    for (const [index, file] of epubs.entries()) {
      importing = { name: file.name, ratio: 0, index: index + 1, total: epubs.length }
      try {
        const result = await importEpub(file, {
          onProgress: (ratio) => {
            if (importing) importing.ratio = ratio
          },
        })
        if (result.existed) notices.push({ text: `“${result.title}” đã có trong tủ sách.` })
        else {
          added.push(result.title)
          if (ai.enabled && scan.auto) void queueScan(result.id)
        }
      } catch (error) {
        notices.push({ text: `${file.name}: ${describeError(error)}`, bad: true })
      }
    }
    importing = undefined
    if (added.length) {
      notices.unshift({ text: added.length === 1 ? `Đã thêm “${added[0]}”.` : `Đã thêm ${added.length} truyện.` })
    }
  }

  $effect(() => {
    if (!pwa.files.length || importing) return
    const files = pwa.files
    untrack(() => {
      pwa.files = []
      void importFiles(files)
    })
  })

  async function download(book: CloudBook) {
    if (book.id in downloading) return
    downloading[book.id] = 0
    try {
      await downloadBook(book, (ratio) => (downloading[book.id] = ratio))
    } catch (error) {
      notices.push({ text: `${book.title}: ${describeError(error)}`, bad: true })
    } finally {
      delete downloading[book.id]
    }
  }

  async function confirmUnload() {
    if (doomed) await unloadBook(doomed.id)
    deleteDialog.close()
  }

  function askDelete(book: Book) {
    doomed = book
    deleteDialog.showModal()
  }

  async function confirmDelete() {
    if (doomed) await deleteBook(doomed.id)
    deleteDialog.close()
  }

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
</script>

<svelte:head><title>{pageTitle('Jin Reader')}</title></svelte:head>

<svelte:window
  ondragover={(event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragging = true
  }}
  ondragleave={(event) => {
    if (!event.relatedTarget) dragging = false
  }}
  ondrop={(event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragging = false
    void importFiles([...(event.dataTransfer?.files ?? [])])
  }}
/>

<div class="mx-auto max-w-6xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-16 sm:px-8">
  <header class="flex items-center gap-1 py-2 sm:gap-2">
    <h1 class="mr-auto font-serif text-2xl font-semibold tracking-tight">Jin Reader</h1>
    <a href="#/stats" class="icon-btn" aria-label="Thống kê đọc" title="Thống kê đọc"><ChartColumn size={20} /></a>
    <button class={['icon-btn', ai.enabled && 'text-accent']} aria-label="Nhận diện bằng AI" title="Nhận diện bằng AI" onclick={() => aiDialog.open()}>
      <Sparkles size={20} />
    </button>
    <button class="icon-btn" aria-label="Sao lưu và đồng bộ" title="Sao lưu và đồng bộ" onclick={() => backup.open()}>
      <Archive size={20} />
    </button>
    {#if pwa.installable}
      <button class="icon-btn" aria-label="Cài app vào máy" title="Cài app vào máy" onclick={installApp}>
        <Download size={20} />
      </button>
    {/if}
    {#if shelf?.length}
      <button class="btn btn-primary max-sm:px-3" aria-label="Thêm truyện" disabled={!!importing} onclick={() => fileInput.click()}>
        <Plus size={18} /> <span class="max-sm:hidden">Thêm truyện</span>
      </button>
    {/if}
  </header>

  <input
    bind:this={fileInput}
    type="file"
    accept=".epub,application/epub+zip"
    multiple
    hidden
    onchange={() => {
      void importFiles([...(fileInput.files ?? [])])
      fileInput.value = ''
    }}
  />

  {#if pwa.updateReady}
    <div class="mt-4 flex items-center justify-between gap-3 rounded-lg border border-line bg-panel py-2 pr-2 pl-4">
      <p class="text-sm">Jin Reader có bản mới.</p>
      <button class="btn" onclick={updateApp}>Cập nhật</button>
    </div>
  {/if}
  {#if pwa.iosHint}
    <div class="mt-4 flex items-start gap-2 rounded-lg border border-line bg-panel py-1 pr-1 pl-4">
      <p class="grow py-2.5 text-sm text-pretty">
        Trước khi thêm truyện, hãy bấm Chia sẻ rồi chọn “Thêm vào MH chính” và mở app từ đó. Safari có thể tự xóa tủ sách
        nếu lâu ngày không mở trang.
      </p>
      <button class="icon-btn" aria-label="Đóng hướng dẫn" onclick={closeIosHint}><X size={18} /></button>
    </div>
  {/if}

  <div aria-live="polite">
    {#if importing}
      <div class="mt-4 rounded-lg border border-line bg-panel p-4">
        <p class="truncate text-sm">
          Đang xử lý {importing.total > 1 ? `${importing.index}/${importing.total}: ` : ''}{importing.name}
        </p>
        <progress class="bar mt-3" value={importing.ratio} max="1" aria-label="Tiến độ xử lý"></progress>
      </div>
    {/if}
    {#if notices.length}
      <div class="mt-4 flex items-start gap-2 rounded-lg border border-line bg-panel py-1 pr-1 pl-4">
        <ul class="grow space-y-1 py-2.5 text-sm">
          {#each notices as notice}
            <li class={['wrap-anywhere', notice.bad && 'text-danger']}>{notice.text}</li>
          {/each}
        </ul>
        <button class="icon-btn" aria-label="Đóng thông báo" onclick={() => (notices = [])}><X size={18} /></button>
      </div>
    {/if}
  </div>

  {#if loadError}
    <p class="mt-16 text-center">
      Không mở được dữ liệu trên trình duyệt này. Nếu đang ở chế độ ẩn danh, hãy mở lại bằng cửa sổ thường.
    </p>
  {:else if shelf && !shelf.length && !cloud.length}
    <section class="mx-auto mt-[12vh] max-w-md text-center">
      <h2 class="font-serif text-3xl font-semibold text-balance">Thêm truyện để bắt đầu đọc</h2>
      <p class="mt-3 text-soft text-pretty">
        Chọn file epub hoặc kéo thả vào đây. Truyện được lưu ngay trên máy này{ai.enabled && scan.auto ? ', và được gửi tới Google để quét AI như bạn đã bật.' : ' và không gửi đi đâu cả.'}
      </p>
      <button class="btn btn-primary mt-7" disabled={!!importing} onclick={() => fileInput.click()}>
        <Plus size={18} /> Chọn file epub
      </button>
    </section>
  {:else if shelf}
    {#if current?.progress}
      <a
        href="#/read/{current.book.id}"
        class="mt-6 flex items-center gap-5 rounded-xl border border-line bg-panel p-4 hover:border-soft sm:gap-7 sm:p-6"
      >
        <Cover book={current.book} class="w-24 flex-none sm:w-32" />
        <div class="min-w-0 grow">
          <h2 class="line-clamp-2 font-serif text-xl font-semibold text-balance sm:text-2xl">{current.book.title}</h2>
          <p class="mt-1 line-clamp-2 text-sm text-soft">{chapterName(current)}</p>
          <progress class="bar mt-4 max-w-sm" value={current.progress.ratio} max="1" aria-label="Tiến độ đọc"></progress>
          <span class="mt-4 inline-block font-semibold text-accent">Đọc tiếp, {percent(current.progress)}%</span>
        </div>
      </a>
    {/if}

    <div class="mt-9 flex flex-wrap items-center gap-3">
      <h2 class="mr-auto text-lg font-semibold">Tủ sách <span class="font-normal text-soft">({shelf.length})</span></h2>
      {#if !shelf.length}
        <button class="btn btn-primary" disabled={!!importing} onclick={() => fileInput.click()}><Plus size={18} /> Thêm truyện</button>
      {/if}
      {#if shelf.length > 1}
        <label class="order-last flex h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-3 sm:order-none sm:w-64">
          <Search size={17} class="flex-none text-soft" />
          <input
            type="search"
            bind:value={query}
            placeholder="Tìm tên truyện, tác giả"
            aria-label="Tìm tên truyện, tác giả"
            class="w-full min-w-0 bg-transparent outline-none placeholder:text-soft"
          />
        </label>
        <select bind:value={sort} aria-label="Sắp xếp" class="h-11 rounded-lg border border-line bg-panel px-3">
          <option value="recent">Mới đọc</option>
          <option value="added">Mới thêm</option>
          <option value="title">Tên A–Z</option>
        </select>
      {/if}
    </div>

    {#if visible.length}
      <ul class="mt-5 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-5 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
        {#each visible as item (item.book.id)}
          <li class="flex min-w-0 flex-col">
            <a href="#/read/{item.book.id}" class="group rounded-md">
              <Cover book={item.book} class="group-hover:border-soft" />
              <h3 class="mt-2.5 line-clamp-2 leading-snug font-semibold">{item.book.title}</h3>
              <p class="mt-0.5 truncate text-sm text-soft">{item.book.author || 'Không rõ tác giả'}</p>
            </a>
            <div class="flex items-center justify-between text-sm text-soft">
              <span>{item.progress ? `Đã đọc ${percent(item.progress)}%` : 'Chưa đọc'}</span>
              <button
                class="icon-btn -mr-2 text-soft"
                aria-label="Xóa {item.book.title}"
                title="Xóa"
                onclick={() => askDelete(item.book)}
              >
                <Trash2 size={16} />
              </button>
            </div>
            {#if ai.enabled}
              <button
                class="flex min-h-9 items-center gap-1.5 text-left text-sm text-soft hover:text-accent"
                aria-label="{scanLabel(jobs[item.book.id])}: {item.book.title}"
                onclick={() => scanDialog.open(item.book)}
              >
                <Sparkles size={14} class={['flex-none', scan.active === item.book.id && 'animate-pulse text-accent motion-reduce:animate-none']} />
                {scanLabel(jobs[item.book.id])}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {:else if shelf.length}
      <p class="mt-12 text-center text-soft">Không có truyện nào khớp với “{query}”.</p>
    {/if}

    {#if cloud.length && sync.enabled}
      <section class="mt-12" aria-labelledby="cloud-title">
        <h2 id="cloud-title" class="text-lg font-semibold">Chưa tải về máy này <span class="font-normal text-soft">({cloud.length})</span></h2>
        <ul class="mt-3">
          {#each cloud as book (book.id)}
            <li class="flex items-center gap-4 border-b border-line py-2.5">
              <div class="min-w-0 grow">
                <h3 class="truncate font-semibold">{book.title}</h3>
                <p class="truncate text-sm text-soft">
                  {book.author || 'Không rõ tác giả'} · {(book.size / 1024 / 1024).toLocaleString('vi', { maximumFractionDigits: 1 })} MB
                </p>
              </div>
              <button class="btn flex-none" aria-label="Tải {book.title}" disabled={book.id in downloading} onclick={() => download(book)}>
                <CloudDownload size={18} />
                {book.id in downloading ? `${Math.round((downloading[book.id] ?? 0) * 100)}%` : 'Tải về'}
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}
</div>

{#if dragging}
  <div class="pointer-events-none fixed inset-3 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-bg/90">
    <p class="font-serif text-2xl font-semibold">Thả file epub vào đây</p>
  </div>
{/if}

<dialog bind:this={deleteDialog} class="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel p-6">
  <h2 class="text-lg font-semibold text-balance">Xóa “{doomed?.title}”?</h2>
  {#if sync.enabled}
    <p class="mt-2 text-soft">
      Xóa hẳn sẽ xóa truyện, tiến độ, dấu trang và ghi chú trên mọi thiết bị đang đồng bộ.
      {#if doomed && uploaded.includes(doomed.id)}Nếu chỉ muốn giải phóng chỗ trên máy này, hãy chọn gỡ khỏi máy; lúc nào cũng tải lại được.{/if}
    </p>
  {:else}
    <p class="mt-2 text-soft">
      Truyện, tiến độ, dấu trang và ghi chú sẽ bị xóa khỏi máy này. File epub gốc của bạn không bị ảnh hưởng.
    </p>
  {/if}
  {#if ai.enabled}
    <p class="mt-2 text-sm text-soft">Kết quả quét AI vẫn được giữ, để thêm lại truyện này thì không phải quét lần nữa.</p>
  {/if}
  <div class="mt-6 flex flex-wrap justify-end gap-3">
    <button class="btn" onclick={() => deleteDialog.close()}>Giữ lại</button>
    {#if sync.enabled && doomed && uploaded.includes(doomed.id)}
      <button class="btn" onclick={confirmUnload}>Gỡ khỏi máy này</button>
    {/if}
    <button class="btn text-danger" onclick={confirmDelete}>{sync.enabled ? 'Xóa hẳn' : 'Xóa truyện'}</button>
  </div>
</dialog>

<BackupDialog bind:this={backup} />
<AiDialog bind:this={aiDialog} onenabled={() => {}} />
<ScanDialog bind:this={scanDialog} {jobs} />
