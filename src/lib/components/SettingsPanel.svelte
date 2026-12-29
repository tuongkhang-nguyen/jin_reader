<script lang="ts">
  import { ai } from '../ai.svelte'
  import Volume2 from '@lucide/svelte/icons/volume-2'
  import { roomy } from '../compact'
  import { contrastRatio } from '../color'
  import { canSpeak } from '../reader/speaker'
  import { DISGUISE_LOOKS, FONTS, RANGES, resetSettings, settings, THEMES } from '../settings.svelte'
  import { allVoices, autoNarrator, hasVietnameseVoice, shortName, usesOnlineVoice, voiceGroups } from '../voices.svelte'
  import AiVoiceBox from './AiVoiceBox.svelte'

  interface Props {
    id: string
    onautoscroll: () => void
    onlisten: () => void
    onpreview: () => void
    oncast: () => void
    onai: () => void
    onshortcuts: () => void
    onfullscreen: () => void
  }
  let { id, onautoscroll, onlisten, onpreview, oncast, onai, onshortcuts, onfullscreen }: Props = $props()

  const TABS = { text: 'Chữ', page: 'Trang', color: 'Màu', voice: 'Nghe' } as const
  type Tab = keyof typeof TABS
  let tab = $state<Tab>('text')
  let tabList: HTMLElement
  let panel: HTMLElement

  const decimal = (value: number) => value.toLocaleString('vi', { maximumFractionDigits: 1 })
  const paged = $derived(settings.mode === 'paged')
  const readable = $derived(contrastRatio(settings.customBg, settings.customInk) >= 4.5)
  const EXPRESSION = ['Đọc đều', 'Nhẹ', 'Vừa', 'Mạnh', 'Rất mạnh']
  const auto = $derived(autoNarrator())
  const canFullscreen = document.fullscreenEnabled

  function onkeydown(event: KeyboardEvent) {
    const names = Object.keys(TABS) as Tab[]
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    tab = names[(names.indexOf(tab) + step + names.length) % names.length]!
    tabList.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.focus()
  }

  const act = (action: () => void) => () => {
    panel.hidePopover()
    action()
  }
</script>

{#snippet slider(key: keyof typeof RANGES, label: string, show: (value: number) => string)}
  <label class="mt-3 block">
    <span class="flex justify-between text-sm">
      <span class="font-semibold">{label}</span>
      <span class="text-soft tabular-nums">{show(settings[key])}</span>
    </span>
    <input type="range" {...RANGES[key]} bind:value={settings[key]} class="mt-0.5 h-8 w-full" />
  </label>
{/snippet}

{#snippet toggle(key: 'spread' | 'compact' | 'animate' | 'indent' | 'justify' | 'clean' | 'keepAwake' | 'dramatize' | 'disguise', label: string, hint = '')}
  <label class="flex min-h-11 cursor-pointer items-center gap-4 py-1.5">
    <span class="grow">
      <span class="block text-sm font-semibold">{label}</span>
      {#if hint}<span class="mt-0.5 block text-sm text-soft">{hint}</span>{/if}
    </span>
    <input type="checkbox" bind:checked={settings[key]} class="size-5 flex-none" />
  </label>
{/snippet}

<div
  bind:this={panel}
  {id}
  popover="auto"
  role="dialog"
  aria-label="Cài đặt đọc"
  class="settings fixed border border-line bg-panel text-ink shadow-xl"
>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div bind:this={tabList} role="tablist" class="grid flex-none grid-cols-4 border-b border-line px-3" {onkeydown}>
    {#each Object.entries(TABS) as [name, label] (name)}
      <button
        role="tab"
        id="{id}-tab-{name}"
        data-tab={name}
        aria-selected={tab === name}
        aria-controls="{id}-body"
        tabindex={tab === name ? 0 : -1}
        class={[
          '-mb-px h-12 border-b-2 font-semibold focus-visible:-outline-offset-4',
          tab === name ? 'border-accent text-accent' : 'border-transparent text-soft hover:text-ink',
        ]}
        onclick={() => (tab = name as Tab)}
      >
        {label}
      </button>
    {/each}
  </div>

  <div id="{id}-body" role="tabpanel" aria-labelledby="{id}-tab-{tab}" class="min-h-0 grow overflow-y-auto overscroll-contain p-5 pt-4">
    {#if tab === 'text'}
      <label class="block">
        <span class="text-sm font-semibold">Font chữ</span>
        <select bind:value={settings.font} class="mt-2 h-11 w-full rounded-lg border border-line bg-bg px-3">
          {#each Object.entries(FONTS) as [value, font] (value)}
            <option {value} style="font-family:{font.stack}">{font.label}</option>
          {/each}
        </select>
      </label>
      {#if settings.compact && roomy.current}
        {@render slider('bookFontSize', 'Cỡ chữ khi thu gọn', (v) => `${v}px`)}
      {:else}
        {@render slider('fontSize', 'Cỡ chữ', (v) => `${v}px`)}
      {/if}
      {@render slider('fontWeight', 'Nét chữ', String)}
      {@render slider('lineHeight', 'Giãn dòng', decimal)}
      {@render slider('paragraphGap', 'Giãn đoạn', decimal)}
      {@render slider('letterSpacing', 'Giãn chữ', (v) => `${v}%`)}
      <div class="mt-2 border-t border-line pt-2">
        {@render toggle('indent', 'Thụt đầu dòng')}
        {@render toggle('justify', 'Căn đều hai bên')}
        {@render toggle('clean', 'Dọn định dạng xấu', 'Bỏ dòng trống thừa và tên chương bị lặp. Tắt nếu thấy thiếu nội dung.')}
      </div>
    {:else if tab === 'page'}
      <fieldset>
        <legend class="text-sm font-semibold">Cách đọc</legend>
        <div class="mt-2 grid grid-cols-2 gap-2">
          {#each [['scroll', 'Cuộn dọc'], ['paged', 'Lật trang']] as const as [value, label] (value)}
            <label
              class="grid h-11 cursor-pointer place-items-center rounded-lg border border-line bg-bg font-semibold has-checked:border-accent has-checked:text-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
            >
              <input type="radio" name="mode" {value} bind:group={settings.mode} class="sr-only" />
              {label}
            </label>
          {/each}
        </div>
      </fieldset>
      {#if paged}
        <p class="mt-3 text-sm text-soft">Vuốt ngang hoặc chạm mép trái, phải để lật. Chạm giữa để hiện thanh công cụ.</p>
      {/if}
      {#if roomy.current}
        <div class="mt-3 border-y border-line py-2">
          {@render toggle('compact', 'Thu gọn như cuốn sách', 'Trang đọc thu lại thành một cuốn sách nhỏ ở giữa màn hình. Kéo mép sách để đổi cỡ.')}
          {#if settings.compact}
            {@render slider('bookWidth', 'Bề rộng trang sách', (v) => `${v}px`)}
            {@render slider('bookHeight', 'Chiều cao sách', (v) => `${v}px`)}
          {/if}
        </div>
      {/if}
      {@render slider('columnWidth', 'Độ rộng cột chữ', (v) => `${v} ký tự`)}
      {@render slider('margin', 'Lề hai bên', (v) => `${v}px`)}
      {#if !paged}
        {@render slider('scrollSpeed', 'Tốc độ tự cuộn', (v) => `${v}px/giây`)}
        <button class="btn mt-2 w-full" onclick={act(onautoscroll)}>Bắt đầu tự cuộn</button>
      {/if}
      <div class="mt-4 border-t border-line pt-2">
        {#if paged}
          {@render toggle('spread', 'Hai trang trên màn hình rộng')}
          {@render toggle('animate', 'Hiệu ứng trượt trang')}
        {/if}
        {@render toggle('keepAwake', 'Giữ màn hình sáng')}
        {@render toggle('disguise', 'Ngụy trang', 'Trang đọc trông như tài liệu công việc. Bấm phím ` (dưới Esc) hoặc nút hình con mắt để che kín ngay. Bấm ` hoặc nhấp đúp để trở lại. Đang nghe thì vẫn nghe tiếp.')}
        {#if settings.disguise}
          <fieldset class="mb-2">
            <legend class="sr-only">Kiểu ngụy trang</legend>
            <div class="grid grid-cols-2 gap-2">
              {#each Object.entries(DISGUISE_LOOKS) as [value, label] (value)}
                <label
                  class="grid h-11 cursor-pointer place-items-center rounded-lg border border-line bg-bg font-semibold has-checked:border-accent has-checked:text-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
                >
                  <input type="radio" name="disguise" {value} bind:group={settings.disguiseAs} class="sr-only" />
                  {label}
                </label>
              {/each}
            </div>
          </fieldset>
        {/if}
      </div>
      {#if canFullscreen}<button class="btn mt-2 w-full" onclick={act(onfullscreen)}>Toàn màn hình</button>{/if}
      <button class="btn mt-2 w-full pointer-coarse:hidden" onclick={act(onshortcuts)}>Xem phím tắt</button>
    {:else if tab === 'voice'}
      {#if !canSpeak()}
        <p class="text-soft">Trình duyệt này không có giọng đọc. Hãy thử bằng Chrome, Edge hoặc Safari.</p>
      {:else}
        <button class="btn btn-primary w-full" onclick={act(onlisten)}>Nghe từ chỗ đang đọc</button>
        <div class="mt-4">
          <label for="{id}-narrator" class="text-sm font-semibold">Giọng người kể</label>
          <div class="mt-2 flex gap-1">
            <select
              id="{id}-narrator"
              value={allVoices().some((voice) => voice.voiceURI === settings.narrator) ? settings.narrator : ''}
              onchange={(event) => (settings.narrator = event.currentTarget.value)}
              class="h-11 min-w-0 grow rounded-lg border border-line bg-bg px-3"
            >
              <option value="">{auto ? `Tự động: ${shortName(auto)}` : 'Giọng mặc định của máy'}</option>
              {#each voiceGroups() as group (group.label)}
                <optgroup label={group.label}>
                  {#each group.list as voice (voice.voiceURI)}<option value={voice.voiceURI}>{shortName(voice)}</option>{/each}
                </optgroup>
              {/each}
            </select>
            <button class="icon-btn" aria-label="Nghe thử giọng người kể" title="Nghe thử" onclick={onpreview}><Volume2 size={19} /></button>
          </div>
        </div>
        {#if !hasVietnameseVoice()}
          <p class="mt-3 text-sm text-pretty">
            Máy này chưa có giọng tiếng Việt nên đọc sẽ sai. Hãy tải giọng AI bên dưới. Hoặc trên Windows, mở app bằng Edge là
            có sẵn giọng Việt; trên điện thoại, thêm giọng Việt trong phần chuyển văn bản thành giọng nói của máy.
          </p>
        {/if}
        <AiVoiceBox />
        {@render slider('voiceRate', 'Tốc độ đọc', (v) => `${decimal(v)}×`)}
        <div class="mt-3 border-t border-line pt-2">
          {@render toggle('dramatize', 'Đổi giọng theo nhân vật', 'Tự nhận ra lời thoại và người nói, nên đôi khi đoán nhầm.')}
        </div>
        {#if settings.dramatize}
          {@render slider('expression', 'Lên xuống giọng', (v) => EXPRESSION[v * 2] ?? '')}
          <button class="btn mt-2 w-full" onclick={act(oncast)}>Chọn giọng cho nhân vật</button>
          <button class="btn mt-2 w-full" onclick={act(onai)}>
            {ai.enabled ? 'Nhận diện bằng AI: đang bật' : 'Bật nhận diện bằng AI'}
          </button>
        {/if}
        {#if usesOnlineVoice()}
          <p class="mt-3 text-sm text-soft">Hoài My và Nam Minh của Edge gửi câu đang đọc tới Microsoft để tạo tiếng. Giọng AI thì chạy ngay trên máy.</p>
        {/if}
      {/if}
    {:else}
      <fieldset>
        <legend class="text-sm font-semibold">Màu nền</legend>
        <div class="mt-2 grid grid-cols-4 gap-2.5">
          {#each [...Object.entries(THEMES), ['custom', { label: 'Tự chọn', sample: [settings.customBg, settings.customInk] }]] as const as [value, theme] (value)}
            <label
              class="grid h-13 cursor-pointer place-items-center rounded-lg border border-line text-center text-sm leading-tight has-checked:ring-2 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-accent"
              style="background:{theme.sample[0]};color:{theme.sample[1]}"
            >
              <input type="radio" name="theme" {value} bind:group={settings.theme} class="sr-only" />
              {theme.label}
            </label>
          {/each}
        </div>
      </fieldset>
      {#if settings.theme === 'custom'}
        <div class="mt-4 grid grid-cols-2 gap-3">
          <label class="flex items-center gap-3 text-sm font-semibold">
            <input type="color" bind:value={settings.customBg} class="h-11 w-14 flex-none cursor-pointer" /> Nền
          </label>
          <label class="flex items-center gap-3 text-sm font-semibold">
            <input type="color" bind:value={settings.customInk} class="h-11 w-14 flex-none cursor-pointer" /> Chữ
          </label>
        </div>
        {#if !readable}
          <p class="mt-3 text-sm" role="status">Hai màu này quá gần nhau nên chữ sẽ khó đọc. Hãy chọn màu cách biệt hơn.</p>
        {/if}
      {/if}
      {@render slider('contrast', 'Độ đậm của màu chữ', (v) => `${v}%`)}
      <p class="mt-1 text-sm text-soft">Giảm xuống khi đọc ban đêm để chữ bớt chói.</p>
    {/if}
    <button class="btn mt-4 w-full" onclick={resetSettings}>Đặt lại, giữ màu và cách đọc</button>
  </div>
</div>

<style>
  .settings {
    inset: auto 0 0;
    width: 100%;
    max-width: none;
    max-height: 58dvh;
    border-radius: 1rem 1rem 0 0;
    padding-bottom: env(safe-area-inset-bottom);
  }
  /* Chỉ đặt display khi đang mở, nếu không panel sẽ luôn hiện. */
  .settings:popover-open {
    display: flex;
    flex-direction: column;
  }
  @media (min-width: 40rem) {
    .settings {
      inset: 4rem 1rem auto auto;
      width: 23rem;
      max-height: calc(100dvh - 5rem);
      border-radius: 0.875rem;
    }
  }
</style>
