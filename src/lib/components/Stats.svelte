<script lang="ts">
  import { pageTitle } from '../disguise.svelte'
  import ArrowLeft from '@lucide/svelte/icons/arrow-left'
  import { liveQuery } from 'dexie'
  import { db, type ReadingDay } from '../db'
  import { formatDuration, readingSpeed, summarize } from '../stats'

  let rows = $state.raw<ReadingDay[]>()
  let finished = $state(0)
  let span = $state<7 | 30 | 90>(30)
  let active = $state<number>()

  $effect(() => {
    const subscription = liveQuery(async () => ({
      days: await db.days.toArray(),
      finished: (await db.progress.toArray()).filter((item) => item.ratio >= 0.995).length,
    })).subscribe({
      next: (value) => {
        rows = value.days
        finished = value.finished
      },
      error: console.error,
    })
    return () => subscription.unsubscribe()
  })

  const stats = $derived(summarize(rows ?? [], span))
  const peak = $derived(Math.max(...stats.daily.map((day) => day.minutes)))
  /** Mốc trên cùng của trục, làm tròn lên số đẹp. */
  const top = $derived([10, 20, 30, 60, 90, 120, 180, 240, 360, 480, 720, 1440].find((step) => step >= peak) ?? 1440)
  const longest = $derived(stats.books[0]?.seconds ?? 1)
  const wordsPerMinute = $derived(Math.round(readingSpeed(rows ?? []) / 3.6 / 10) * 10)

  const shortDate = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`
  const longDate = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString('vi', { weekday: 'long', day: 'numeric', month: 'numeric' })
  const labelled = (index: number) => {
    const every = span === 7 ? 1 : span === 30 ? 7 : 14
    return (span - 1 - index) % every === 0
  }
  const shown = $derived(active === undefined ? undefined : stats.daily[active])
</script>

<svelte:head><title>{pageTitle('Thống kê · Jin Reader')}</title></svelte:head>

<div class="mx-auto max-w-3xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-16 sm:px-8">
  <header class="flex items-center gap-1 py-2">
    <a href="#/" class="icon-btn -ml-2" aria-label="Về tủ sách"><ArrowLeft size={21} /></a>
    <h1 class="font-serif text-2xl font-semibold">Thống kê đọc</h1>
  </header>

  {#if rows && !rows.length}
    <p class="mt-[12vh] text-center text-soft text-pretty">
      Chưa có gì để thống kê. Mở một truyện và đọc khoảng một phút, số liệu sẽ hiện ở đây.
    </p>
  {:else if rows}
    <section class="mt-6 flex flex-wrap items-end gap-x-12 gap-y-6">
      <div>
        <p class="text-soft">Hôm nay</p>
        <p class="text-5xl font-semibold">{formatDuration(stats.today)}</p>
      </div>
      <dl class="flex flex-wrap gap-x-9 gap-y-4">
        <div><dt class="text-sm text-soft">Đọc liên tiếp</dt><dd class="text-xl font-semibold">{stats.streak} ngày</dd></div>
        <div><dt class="text-sm text-soft">Tổng thời gian</dt><dd class="text-xl font-semibold">{formatDuration(stats.total)}</dd></div>
        <div><dt class="text-sm text-soft">Truyện đọc xong</dt><dd class="text-xl font-semibold">{finished}</dd></div>
        <div><dt class="text-sm text-soft">Tốc độ đọc</dt><dd class="text-xl font-semibold">~{wordsPerMinute} chữ/phút</dd></div>
      </dl>
    </section>

    <div class="mt-10 flex gap-2" role="group" aria-label="Khoảng thời gian">
      {#each [7, 30, 90] as const as days (days)}
        <button
          class={['btn', span === days && 'border-accent text-accent']}
          aria-pressed={span === days}
          onclick={() => {
            span = days
            active = undefined
          }}>{days} ngày</button
        >
      {/each}
    </div>

    <section class="mt-5" aria-labelledby="daily-title">
      <div class="flex min-h-7 items-baseline justify-between gap-4">
        <h2 id="daily-title" class="font-semibold">Số phút đọc mỗi ngày</h2>
        <p class="text-sm" aria-live="polite">
          {#if shown}<strong>{shown.minutes} phút</strong> <span class="text-soft">{longDate(shown.day)}</span>{/if}
        </p>
      </div>
      <div class="chart mt-3" role="group" aria-label="Biểu đồ số phút đọc mỗi ngày">
        <span class="tick" style="bottom:100%">{top}</span>
        <span class="tick" style="bottom:50%">{top / 2}</span>
        <span class="tick" style="bottom:0">0</span>
        <div class="plot">
          <span class="grid-line" style="bottom:100%"></span>
          <span class="grid-line" style="bottom:50%"></span>
          {#each stats.daily as day, index (day.day)}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
            <div
              class="slot"
              role="img"
              tabindex={day.minutes ? 0 : -1}
              aria-label="{longDate(day.day)}: {day.minutes} phút"
              onpointerenter={() => (active = index)}
              onpointerleave={() => (active = undefined)}
              onfocus={() => (active = index)}
              onblur={() => (active = undefined)}
            >
              <span class={['column', active === index && 'lifted']} style="height:{(day.minutes / top) * 100}%"></span>
              {#if labelled(index)}<span class="date" aria-hidden="true">{shortDate(day.day)}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
      <details class="mt-10">
        <summary class="inline-block py-2 text-sm text-soft underline underline-offset-4">Xem dạng bảng</summary>
        <table class="mt-2 w-full max-w-sm text-sm tabular-nums">
          <thead><tr class="border-b border-line text-left"><th class="py-2">Ngày</th><th class="py-2 text-right">Phút</th></tr></thead>
          <tbody>
            {#each stats.daily.filter((day) => day.minutes).toReversed() as day (day.day)}
              <tr class="border-b border-line"><td class="py-2">{longDate(day.day)}</td><td class="py-2 text-right">{day.minutes}</td></tr>
            {/each}
          </tbody>
        </table>
      </details>
    </section>

    {#if stats.books.length}
      <section class="mt-8" aria-labelledby="books-title">
        <h2 id="books-title" class="font-semibold">Đọc nhiều trong {span} ngày qua</h2>
        <ol class="mt-3 space-y-4">
          {#each stats.books.slice(0, 10) as book (book.bookId)}
            <li>
              <div class="flex items-baseline justify-between gap-4">
                <span class="min-w-0 truncate">{book.title}</span>
                <span class="flex-none text-sm text-soft">{formatDuration(book.seconds)}</span>
              </div>
              <div class="mt-1.5 h-2 rounded-r-sm bg-accent" style="width:{Math.max(1, (book.seconds / longest) * 100)}%"></div>
            </li>
          {/each}
        </ol>
      </section>
    {/if}
  {/if}
</div>

<style>
  .chart {
    position: relative;
    height: 12rem;
    margin-top: 1.25rem;
    padding-left: 2.25rem;
  }
  .tick {
    position: absolute;
    left: 0;
    width: 1.75rem;
    translate: 0 50%;
    text-align: right;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--soft);
  }
  .plot {
    position: relative;
    display: flex;
    height: 100%;
    border-bottom: 1px solid var(--soft);
  }
  .grid-line {
    position: absolute;
    inset-inline: 0;
    border-top: 1px solid var(--line);
  }
  .slot {
    position: relative;
    display: flex;
    flex: 1 1 0;
    min-width: 0;
    align-items: flex-end;
    justify-content: center;
    padding-inline: 1px;
  }
  .column {
    width: 100%;
    max-width: 1.5rem;
    border-radius: 4px 4px 0 0;
    background: var(--accent);
  }
  .column.lifted {
    background: color-mix(in oklab, var(--accent) 75%, var(--ink));
  }
  .date {
    position: absolute;
    top: calc(100% + 0.4rem);
    font-size: 0.75rem;
    white-space: nowrap;
    color: var(--soft);
  }
</style>
