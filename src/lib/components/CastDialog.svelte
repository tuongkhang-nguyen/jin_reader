<script lang="ts">
  import Sparkles from '@lucide/svelte/icons/sparkles'
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal'
  import Volume2 from '@lucide/svelte/icons/volume-2'
  import X from '@lucide/svelte/icons/x'
  import { fold } from '../epub/text'
  import { ai, aiReady } from '../ai.svelte'
  import type { Cast } from '../reader/people'
  import type { Roster } from '../reader/roster'
  import { isReading } from '../reader/pronounce'
  import { autoStyle, mainCharacters, STYLES, TWEAK_LIMIT, type StyleId, type VoiceTweak } from '../reader/voice-plan'
  import { allVoices, shortName } from '../voices.svelte'

  interface Props {
    cast: Cast | undefined
    styles: Record<string, StyleId>
    /** Kiểu giọng AI gợi ý. */
    aiStyles: Record<string, StyleId>
    /** Người chỉ AI nhận ra, không có trong danh sách quét bằng quy tắc. */
    extra: readonly string[]
    /** Bảng nhân vật AI đã lập cho cả truyện. */
    roster: Roster | undefined
    onclassify: () => Promise<void>
    progress: number
    failed: boolean
    tweaks: Record<string, VoiceTweak>
    /** Cách app tự đọc một tên. */
    readingOf: (name: string) => string
    onchoose: (name: string, style: StyleId | undefined) => void
    ontweak: (name: string, change: VoiceTweak) => void
    onpreview: (name: string) => void
    onclose: () => void
  }
  let { cast, styles, aiStyles, extra, roster, onclassify, progress, failed, tweaks, readingOf, onchoose, ontweak, onpreview, onclose }: Props = $props()

  const LIMIT = 100
  let dialog: HTMLDialogElement
  let query = $state('')
  let editing = $state<string>()
  let badReading = $state(false)
  let sorting = $state(false)
  const others = (name: string) => Object.entries(roster?.aliases ?? {}).flatMap(([alias, main]) => (main === name ? [alias] : []))

  async function classify() {
    sorting = true
    await onclassify().finally(() => (sorting = false))
  }

  /** Mở kèm tên thì lọc sẵn nhân vật đó. */
  export function open(name?: string) {
    query = name && !name.startsWith('*') ? name : ''
    editing = query || undefined
    badReading = false
    dialog.showModal()
  }

  const everyone = $derived([
    ...[...(cast?.people ?? [])].map(([name, person]): [string, number] => [name, person.lines]),
    ...extra.filter((name) => !cast?.people.has(name)).map((name): [string, number] => [name, 0]),
  ])
  const found = $derived(everyone.filter(([name]) => [name, ...others(name)].some((item) => fold(item).includes(fold(query.trim())))).slice(0, LIMIT))
  const leads = $derived(new Set(mainCharacters(cast)))
  const groups = $derived(
    [
      { title: 'Nhân vật chính', people: found.filter(([name]) => leads.has(name)) },
      { title: 'Nhân vật khác', people: found.filter(([name]) => !leads.has(name)) },
    ].filter(({ people }) => people.length),
  )
  const voices = $derived(allVoices())
  const step = (value: number) => (value > 0 ? `+${value}` : String(value))

  const autoLabel = (name: string) => {
    const style = aiStyles[name] ?? autoStyle(name, cast?.people.get(name))
    return style ? `Tự động: ${STYLES[style].label}` : 'Tự động: chưa rõ nam nữ'
  }

  function saveReading(name: string, input: HTMLInputElement) {
    const reading = input.value.trim().replace(/\s+/g, ' ')
    badReading = !!reading && !isReading(reading)
    if (!badReading) ontweak(name, { reading: reading || undefined })
  }
</script>

{#snippet slider(name: string, key: 'pitch' | 'rate', label: string)}
  <label class="block">
    <span class="flex justify-between text-sm">
      <span class="font-semibold">{label}</span><span class="text-soft tabular-nums">{step(tweaks[name]?.[key] ?? 0)}</span>
    </span>
    <input
      type="range"
      min={-TWEAK_LIMIT}
      max={TWEAK_LIMIT}
      step="1"
      value={tweaks[name]?.[key] ?? 0}
      onchange={(event) => ontweak(name, { [key]: event.currentTarget.valueAsNumber })}
      class="h-9 w-full"
    />
  </label>
{/snippet}

<dialog
  bind:this={dialog}
  aria-labelledby="cast-title"
  class="m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel"
  {onclose}
  onclick={(event) => {
    if (event.target === dialog) dialog.close()
  }}
>
  <div class="flex max-h-[calc(100dvh-2.2rem)] flex-col p-5">
    <div class="flex items-center justify-between">
      <h2 id="cast-title" class="text-lg font-semibold">Giọng nhân vật</h2>
      <button class="icon-btn -mr-2" aria-label="Đóng" onclick={() => dialog.close()}><X size={20} /></button>
    </div>
    {#if cast}
      <input
        type="search"
        bind:value={query}
        placeholder="Tìm nhân vật"
        aria-label="Tìm nhân vật"
        class="mt-2 h-11 w-full flex-none rounded-lg border border-line bg-bg px-3"
      />
      <div class="mt-2 min-h-0 overflow-y-auto overscroll-contain">
        {#if ai.enabled && !query}
          <div class="flex items-center gap-4 border-b border-line py-3">
            <p class="grow">
              <span class="flex items-center gap-1.5 text-sm font-semibold"><Sparkles size={15} class="flex-none text-accent" />AI phân loại nhân vật</span>
              <span class="mt-0.5 block text-sm text-soft" role="status">
                {#if sorting}Đang phân loại, thường mất dưới một phút.
                {:else if ai.error}{ai.error}
                {:else if roster}Đã phân loại cho cả truyện. Giọng bạn tự chọn vẫn được giữ.
                {:else}Gộp các tên của cùng một người, xác định nam nữ và nhân vật chính. Tốn một lượt Gemini.{/if}
              </span>
            </p>
            <button class="btn flex-none" disabled={sorting || !aiReady()} onclick={classify}>{roster ? 'Phân loại lại' : 'Phân loại'}</button>
          </div>
        {/if}
        {#each groups as { title, people } (title)}
          <h3 class="mt-4 text-sm font-semibold text-accent">{title}</h3>
          <ul>
            {#each people as [name, lines] (name)}
              <li class="border-b border-line py-2 last:border-0">
                <div class="flex flex-wrap items-center gap-2">
                  <div class="min-w-0 grow basis-full sm:basis-0">
                    <p class="truncate font-semibold">{name}</p>
                    <p class="text-sm text-soft tabular-nums">{lines ? `${lines.toLocaleString('vi')} câu thoại` : 'AI nhận ra'}</p>
                    {#if others(name).length}<p class="truncate text-sm text-soft">Còn gọi: {others(name).join(', ')}</p>{/if}
                  </div>
                  <select
                    aria-label="Giọng của {name}"
                    value={styles[name] ?? ''}
                    onchange={(event) => onchoose(name, (event.currentTarget.value || undefined) as StyleId | undefined)}
                    class="h-11 min-w-0 grow rounded-lg border border-line bg-bg px-2 text-sm sm:w-48 sm:flex-none"
                  >
                    <option value="">{autoLabel(name)}</option>
                    {#each Object.entries(STYLES) as [id, style] (id)}<option value={id}>{style.label}</option>{/each}
                  </select>
                  <button class="icon-btn flex-none" aria-label="Nghe thử giọng của {name}" title="Nghe thử" onclick={() => onpreview(name)}>
                    <Volume2 size={19} />
                  </button>
                  <button
                    class={['icon-btn flex-none', tweaks[name] && 'text-accent']}
                    aria-label="Tinh chỉnh giọng của {name}"
                    aria-expanded={editing === name}
                    title="Tinh chỉnh"
                    onclick={() => {
                      editing = editing === name ? undefined : name
                      badReading = false
                    }}
                  >
                    <SlidersHorizontal size={19} />
                  </button>
                </div>
                {#if editing === name}
                  <div class="mt-2 mb-1 grid gap-x-5 gap-y-3 rounded-lg bg-bg p-3 sm:grid-cols-2">
                    <label class="block">
                      <span class="text-sm font-semibold">Cách đọc tên</span>
                      <input
                        value={tweaks[name]?.reading ?? ''}
                        placeholder={readingOf(name)}
                        spellcheck="false"
                        autocomplete="off"
                        aria-invalid={badReading}
                        onchange={(event) => saveReading(name, event.currentTarget)}
                        class="mt-1 h-11 w-full rounded-lg border border-line bg-panel px-3"
                      />
                      <span class="mt-1 block text-sm text-soft">
                        {badReading ? 'Chỉ dùng chữ, dấu cách và gạch ngang.' : 'Viết như đọc tiếng Việt, ví dụ Ca-du-ma.'}
                      </span>
                    </label>
                    <label class="block">
                      <span class="text-sm font-semibold">Giọng</span>
                      <select
                        value={voices.some((voice) => voice.voiceURI === tweaks[name]?.voice) ? tweaks[name]?.voice : ''}
                        onchange={(event) => ontweak(name, { voice: event.currentTarget.value || undefined })}
                        class="mt-1 h-11 w-full rounded-lg border border-line bg-panel px-2 text-sm"
                      >
                        <option value="">Tự động</option>
                        {#each voices as voice (voice.voiceURI)}<option value={voice.voiceURI}>{shortName(voice)}</option>{/each}
                      </select>
                    </label>
                    {@render slider(name, 'pitch', 'Cao độ')}
                    {@render slider(name, 'rate', 'Tốc độ nói')}
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="py-6 text-soft">{query ? 'Không có nhân vật nào khớp.' : 'Không tìm thấy lời thoại nào trong truyện này.'}</p>
        {/each}
      </div>
      {#if everyone.length > LIMIT && found.length === LIMIT}
        <p class="mt-2 text-sm text-soft">Đang hiện {LIMIT} người nói nhiều nhất. Gõ tên để tìm người khác.</p>
      {/if}
    {:else if failed}
      <p class="mt-3">Không quét được truyện này. Hãy đóng hộp này rồi mở lại để thử lần nữa.</p>
    {:else}
      <p class="mt-3" role="status">Đang tìm nhân vật trong truyện. Chỉ cần làm một lần.</p>
      <progress class="bar mt-4 mb-2 block" value={progress} max="1" aria-label="Tiến độ tìm nhân vật"></progress>
    {/if}
  </div>
</dialog>
