<script lang="ts">
  import AlarmClock from '@lucide/svelte/icons/alarm-clock'
  import ArrowLeft from '@lucide/svelte/icons/arrow-left'
  import BookmarkIcon from '@lucide/svelte/icons/bookmark'
  import ChevronLeft from '@lucide/svelte/icons/chevron-left'
  import ChevronRight from '@lucide/svelte/icons/chevron-right'
  import EyeOff from '@lucide/svelte/icons/eye-off'
  import GripVertical from '@lucide/svelte/icons/grip-vertical'
  import List from '@lucide/svelte/icons/list'
  import Maximize2 from '@lucide/svelte/icons/maximize-2'
  import Minimize2 from '@lucide/svelte/icons/minimize-2'
  import Minus from '@lucide/svelte/icons/minus'
  import Pause from '@lucide/svelte/icons/pause'
  import Play from '@lucide/svelte/icons/play'
  import Plus from '@lucide/svelte/icons/plus'
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw'
  import Search from '@lucide/svelte/icons/search'
  import Settings2 from '@lucide/svelte/icons/settings-2'
  import SkipBack from '@lucide/svelte/icons/skip-back'
  import SkipForward from '@lucide/svelte/icons/skip-forward'
  import Sparkles from '@lucide/svelte/icons/sparkles'
  import X from '@lucide/svelte/icons/x'
  import { liveQuery } from 'dexie'
  import { untrack } from 'svelte'
  import { ai, aiReady, anyScript, classifyCast, directChapters, finishedChapters, hasAiCast, loadAiCast, onDirected, savedScript, type AiCast } from '../ai.svelte'
  import { db, getMeta, setMeta, type Book, type Bookmark, type Highlight, type HighlightColor } from '../db'
  import { autoScroll } from '../reader/auto-scroll'
  import { ReadingClock } from '../reader/clock'
  import { ChapterFlow } from '../reader/flow'
  import { MarkPainter } from '../reader/marks'
  import { PagedView, type PageInfo } from '../reader/pages'
  import { formatMinutes, readingStats, type Position } from '../reader/position'
  import { offsetAt, rangeBetween } from '../reader/range'
  import type { ReaderView, ViewOptions } from '../reader/render'
  import type { SearchHit } from '../reader/search-core'
  import { loadCast } from '../cast'
  import { quickCast } from '../reader/dialogue'
  import type { Cast } from '../reader/people'
  import { textParagraphs } from '../reader/search-core'
  import { canSpeak, chapterSentences, Speaker, type Sentence } from '../reader/speaker'
  import { applyDirections } from '../reader/script'
  import { makePronouncer } from '../reader/pronounce'
  import { mergeCast, resolveName } from '../reader/roster'
  import { castRoles, planVoice, STYLES, takeSeats, trimSeats, type Seats, type Line, type StyleId, type VoiceTweak } from '../reader/voice-plan'
  import { listenSwipe } from '../reader/swipe'
  import { keepScreenOn } from '../reader/wake-lock'
  import { barPlace, draggable } from '../bar-place.svelte'
  import { EDGES, resizeBook } from '../book-size'
  import { roomy } from '../compact'
  import { cover, DISGUISES, pageTitle } from '../disguise.svelte'
  import { countChars, squash } from '../epub/text'
  import { newId, removeRecord, saveRecord } from '../records'
  import { RANGES, settings } from '../settings.svelte'
  import { DEFAULT_SPEED, readingSpeed } from '../stats'
  import { chosenVoice, usableVoices } from '../voices.svelte'
  import { hush, speak } from '../speech'
  import { aiVoice, failAiVoice, isAiVoice, prepareAiVoice, releaseAiVoice, wakeAiVoice, type AppVoice } from '../ai-voice/player.svelte'
  import AiDialog from './AiDialog.svelte'
  import CastDialog from './CastDialog.svelte'
  import NoteDialog from './NoteDialog.svelte'
  import SearchDialog from './SearchDialog.svelte'
  import SelectionBar from './SelectionBar.svelte'
  import SettingsPanel from './SettingsPanel.svelte'
  import ShortcutsDialog from './ShortcutsDialog.svelte'
  import TocPanel from './TocPanel.svelte'

  // App tạo lại component này cho mỗi cuốn, nên bookId không đổi trong suốt vòng đời.
  let { bookId }: { bookId: string } = $props()

  const fake = $derived(settings.disguise ? DISGUISES[settings.disguiseAs] : undefined)
  const SETTINGS_ID = 'reader-settings'

  let book = $state.raw<Book>()
  let missing = $state(false)
  let position = $state.raw<Position>({ chapter: 0, offset: 0 })
  let pageInfo = $state.raw<PageInfo>({ page: 1, pages: 1 })
  let bars = $state(true)
  let rolling = $state(false)
  let viewport: HTMLElement
  let container: HTMLElement
  let toc = $state<TocPanel>()
  let shortcuts = $state<ShortcutsDialog>()
  let search = $state<SearchDialog>()
  let noteDialog = $state<NoteDialog>()
  let speechBar = $state<HTMLElement>()
  let bookmarks = $state.raw<Bookmark[]>([])
  let highlights = $state.raw<Highlight[]>([])
  let visibleEnd = $state(0)
  let speed = $state(DEFAULT_SPEED)
  /** Đoạn đang bôi đen, hoặc đoạn đã tô vừa được chạm vào. */
  let selection = $state.raw<{ chapter: number; start: number; end: number; text: string }>()
  let editing = $state.raw<Highlight>()
  let speech = $state<'playing' | 'paused' | 'stopped'>('stopped')
  let sleepMinutes = $state(0)
  let choosingRate = $state(false)
  let castDialog = $state<CastDialog>()
  let aiDialog = $state<AiDialog>()
  /** Danh sách nhân vật của cả truyện, có sau khi quét xong. */
  let scannedCast = $state.raw<Cast>()
  let castProgress = $state(0)
  let castFailed = $state(false)
  let styles = $state.raw<Record<string, StyleId>>({})
  let tweaks = $state.raw<Record<string, VoiceTweak>>({})
  let speaking = $state.raw<string>()
  /** Chương đang nghe đã có kịch bản của AI hay chưa. */
  let directed = $state(false)
  let aiCast = $state.raw<AiCast>()
  const aiStyles = $derived(aiCast?.styles ?? {})
  const aiReadings = $derived(aiCast?.readings ?? {})
  /** Danh sách quét bằng quy tắc, đã gộp tên theo bảng nhân vật của AI. */
  const cast = $derived(scannedCast && mergeCast(scannedCast, aiCast?.roster))
  let aiNames = $state.raw<string[]>([])
  let notice = $state.raw<{ text: string; action?: { label: string; run: () => void } }>()
  const painter = new MarkPainter()
  let speaker: Speaker | undefined
  let clock: ReadingClock | undefined
  let view: ReaderView | undefined
  let pages: PagedView | undefined

  const paged = $derived(settings.mode === 'paged')
  const compact = $derived(settings.compact && roomy.current && !missing)
  const stats = $derived(book ? readingStats(book.chapterChars, position, speed) : undefined)
  const chapterCount = $derived(book?.chapterChars.length ?? 0)
  const chapterTitle = $derived(book?.toc.findLast((entry) => entry.chapter <= position.chapter)?.title ?? '')
  const currentMark = $derived(
    bookmarks.find(
      (mark) => mark.chapter === position.chapter && mark.offset >= position.offset - 1 && mark.offset < Math.max(visibleEnd, position.offset + 1),
    ),
  )
  const percent = (ratio = 0) =>
    (Math.floor(ratio * 1000) / 10).toLocaleString('vi', { maximumFractionDigits: 1 }) + '%'

  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let savedAt = 0

  function saveNow() {
    if (saveTimer === undefined) return
    clearTimeout(saveTimer)
    saveTimer = undefined
    if (!stats) return
    savedAt = Date.now()
    const row = {
      bookId,
      chapter: position.chapter,
      offset: Math.round(position.offset),
      ratio: stats.bookRatio,
      updatedAt: savedAt,
    }
    saveRecord('progress', row).catch(console.error)
  }

  function onMove(next: Position) {
    const before = stats?.read ?? 0
    // Mở truyện hay dàn lại chữ không phải là đọc, không được ghi đè tiến độ mới hơn từ thiết bị khác.
    const moved = next.chapter !== position.chapter || Math.abs(next.offset - position.offset) >= 1
    position = next
    visibleEnd = view?.visibleEnd() ?? next.offset
    if (!moved) return
    clock?.moved((stats?.read ?? 0) - before)
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveNow, 400)
  }

  $effect(() => {
    let closed = false
    untrack(async () => {
      const [found, progress, days] = await Promise.all([
        db.books.get(bookId),
        db.progress.get(bookId),
        db.days.toArray(),
      ])
      if (closed) return
      speed = readingSpeed(days)
      savedAt = progress?.updatedAt ?? 0
      if (progress) position = { chapter: progress.chapter, offset: progress.offset }
      if (!found) {
        missing = true
        return
      }
      clock = new ReadingClock(found, () => rolling || speech === 'playing')
      book = found
    })
    return () => {
      closed = true
      saveNow()
      clock?.stop()
      speaker?.stop()
      gone = true
      castScan?.cancel()
      releaseAiVoice(false)
      painter.destroy()
    }
  })

  $effect(() => {
    const query = <T,>(read: () => Promise<T>, next: (value: T) => void) =>
      liveQuery(read).subscribe({ next, error: console.error })
    const subscriptions = [
      query(() => db.casts.get(bookId), (row) => {
        styles = row?.styles ?? {}
        tweaks = row?.tweaks ?? {}
      }),
      query(() => db.bookmarks.where({ bookId }).toArray(), (rows) => (bookmarks = rows)),
      query(
        () => db.highlights.where({ bookId }).toArray(),
        (rows) => {
          highlights = rows
          painter.setSaved(rows)
        },
      ),
      query(
        () => db.progress.get(bookId),
        (row) => {
          if (!book || !row || row.updatedAt <= savedAt) return
          savedAt = row.updatedAt
          const { chapter, offset } = row
          if (chapter === position.chapter && Math.abs(offset - position.offset) < 300) return
          const name = book.toc.findLast((entry) => entry.chapter <= chapter)?.title ?? `phần ${chapter + 1}`
          notice = {
            text: `Bạn đã đọc tới “${name}” trên thiết bị khác.`,
            action: { label: 'Tới đó', run: () => void view?.goTo({ chapter, offset }) },
          }
        },
      ),
    ]
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe())
  })

  // Dựng phần hiển thị, và dựng lại khi chuyển giữa cuộn và lật trang.
  $effect(() => {
    if (!book) return
    const { chapterChars } = book
    const isPaged = paged
    return untrack(() => {
      const options: ViewOptions = {
        viewport,
        container,
        chapterChars,
        loadChapter: (index) => db.chapters.get([bookId, index]),
        loadImage: async (path) => (await db.images.get([bookId, path]))?.blob,
        clean: () => settings.clean,
        onMove,
        onAttach: (chapter, body) => painter.attach(chapter, body),
        onDetach: (chapter, body) => painter.detach(chapter, body),
      }
      let stopSwipe = () => {}
      if (isPaged) {
        rolling = false
        pages = new PagedView({
          ...options,
          spread: () => settings.spread,
          compact: () => compact,
          animate: () => settings.animate,
          margin: () => settings.margin,
          onPage: (info) => (pageInfo = info),
        })
        const current = pages
        stopSwipe = listenSwipe(viewport, {
          onDrag: (distance) => current.drag(distance),
          onRelease: async (distance, velocity) => {
            if (await current.release(distance, velocity)) bars = false
          },
          onTap: tapAt,
        })
        view = pages
      } else {
        view = new ChapterFlow(options)
      }
      const created = view
      void created.goTo(position).then(() => {
        if (document.activeElement === document.body) viewport.focus({ preventScroll: true })
      })
      return () => {
        stopSwipe()
        created.destroy()
        view = pages = undefined
      }
    })
  })

  // Những setting làm chữ dàn lại: giữ nguyên đoạn đang đọc trên màn hình.
  let layoutReady = false
  $effect(() => {
    void [
      settings.font, settings.fontSize, settings.bookFontSize, settings.fontWeight, settings.lineHeight, settings.letterSpacing,
      settings.paragraphGap, settings.columnWidth, settings.margin, settings.indent, settings.justify, settings.spread,
    ]
    if (layoutReady) view?.reflow()
    layoutReady = true
  })

  let cleanReady = false
  $effect(() => {
    void settings.clean
    if (cleanReady) void view?.goTo(view.position)
    cleanReady = true
  })

  $effect(() => (settings.keepAwake || rolling || speech === 'playing' ? keepScreenOn() : undefined))
  $effect(() => {
    if (rolling) return autoScroll(viewport, () => settings.scrollSpeed, () => (rolling = false))
  })

  // ---------- Dấu trang, tô sáng, ghi chú ----------

  async function toggleBookmark() {
    if (currentMark) return removeRecord('bookmark', currentMark.id)
    const { chapter } = position
    const offset = Math.round(position.offset)
    const body = container.querySelector<HTMLElement>(`article[data-chapter="${chapter}"] .chapter-body`)
    const text = squash((body && rangeBetween(body, offset, offset + 100)?.toString()) ?? '')
    const now = Date.now()
    await saveRecord('bookmark', { id: newId(), bookId, chapter, offset, text, createdAt: now, updatedAt: now })
  }

  let selectionTimer: ReturnType<typeof setTimeout> | undefined
  function onselectionchange() {
    clearTimeout(selectionTimer)
    selectionTimer = setTimeout(readSelection, 200)
  }

  function readSelection() {
    const current = getSelection()
    const range = current && !current.isCollapsed && current.rangeCount ? current.getRangeAt(0) : undefined
    const place = range && painter.bodyOf(range.startContainer)
    if (!range || !place) {
      selection = undefined
      return
    }
    const { chapter, body } = place
    const start = offsetAt(body, range.startContainer, range.startOffset)
    // Bôi đen lấn sang chương sau thì chỉ tính tới hết chương này.
    const end = body.contains(range.endContainer)
      ? offsetAt(body, range.endContainer, range.endOffset)
      : countChars(body.textContent ?? '')
    const text = rangeBetween(body, start, end)?.toString().trim() ?? ''
    selection = end > start && text ? { chapter, start, end, text: text.slice(0, 5000) } : undefined
    if (selection) editing = undefined
  }

  async function addHighlight(color: HighlightColor): Promise<Highlight | undefined> {
    if (!selection) return
    const now = Date.now()
    const row: Highlight = { id: newId(), bookId, ...selection, note: '', color, createdAt: now, updatedAt: now }
    selection = undefined
    getSelection()?.removeAllRanges()
    await saveRecord('highlight', row)
    return row
  }

  async function updateHighlight(row: Highlight, change: Partial<Pick<Highlight, 'color' | 'note'>>) {
    const next = { ...row, ...change, updatedAt: Date.now() }
    if (editing?.id === row.id) editing = next
    await saveRecord('highlight', next)
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      notice = { text: 'Đã chép.' }
    } catch {
      notice = { text: 'Trình duyệt không cho chép. Hãy dùng menu chép của máy.' }
    }
    selection = editing = undefined
    getSelection()?.removeAllRanges()
  }

  function openHit(hit: SearchHit) {
    painter.setSpan('found', hit)
    void view?.goTo({ chapter: hit.chapter, offset: hit.start })
  }

  $effect(() => {
    if (!notice) return
    const timer = setTimeout(() => (notice = undefined), notice.action ? 15_000 : 5_000)
    return () => clearTimeout(timer)
  })

  // ---------- Nghe đọc ----------

  let castScan: ReturnType<typeof loadCast> | undefined
  /** Đã rời trang đọc. */
  let gone = false
  /** Danh sách tạm lấy từ vài chương, dùng trong lúc chờ quét cả truyện. */
  let draftCast = $state.raw<Cast>()
  /** Chỗ ngồi của từng nhân vật trong dàn giọng, lưu theo truyện để lần sau và chương sau không đổi. */
  let seats = $state.raw<Seats>({})
  let seatsLoaded = $state(false)
  const extraNames = $derived(aiNames.filter((name) => cast && !cast.people.has(name)))
  const roles = $derived(castRoles(seats, cast ?? draftCast ?? { people: new Map() }, extraNames, styles, aiStyles))
  $effect(() => {
    if (!cast || !seatsLoaded) return
    const next = takeSeats(seats, cast, extraNames, styles, aiStyles)
    if (next !== seats) keepSeats(next)
  })
  function keepSeats(next: Seats) {
    seats = next
    setMeta(`seats:${bookId}`, next).catch(console.error)
  }
  const ownReadings = $derived(Object.fromEntries(Object.entries(tweaks).flatMap(([name, { reading }]) => (reading ? [[name, reading]] : []))))
  const pronounce = $derived(makePronouncer(cast ?? draftCast, ownReadings, aiReadings))
  /** Cách app tự đọc tên, để gợi ý trong ô sửa. */
  const autoReading = $derived(makePronouncer(cast ?? draftCast, {}, aiReadings))
  /** Giọng đang lỗi, thường là giọng online khi mất mạng, và lúc được thử lại. */
  const brokenVoices = new Map<string, number>()
  /** Giọng hỏng nhiều lần thì nghỉ lâu dần, để người nghe không phải chờ nó thử lại mãi. */
  const failures = new Map<string, number>()
  const isBroken = (voice: AppVoice) => (brokenVoices.get(voice.voiceURI) ?? 0) > Date.now()

  let castReady: Promise<void> | undefined
  const prepareCast = () => (castReady ??= scanCast().finally(() => (castReady = undefined)))

  async function scanCast() {
    if (scannedCast && seatsLoaded) return
    castFailed = false
    aiCast ??= await loadAiCast(bookId)
    seats = (await getMeta<Seats>(`seats:${bookId}`)) ?? {}
    seatsLoaded = true
    castScan = loadCast(bookId, chapterCount, (ratio) => (castProgress = ratio))
    try {
      scannedCast = await castScan.result
      if (cast && settings.dramatize) void speaker?.reload()
    } catch (error) {
      console.error(error)
      castFailed = true
    }
    castScan = undefined
  }

  async function castFor(chapter: number): Promise<Cast> {
    void prepareCast()
    // Đã quét từ trước thì chỉ mất vài mili giây, khỏi phải dùng danh sách tạm.
    await Promise.race([castReady, new Promise((done) => setTimeout(done, 150))])
    if (cast) return cast
    if (!draftCast) {
      const from = Math.max(0, chapter - 1)
      const rows = await db.chapters.where('[bookId+index]').between([bookId, from], [bookId, from + 4]).toArray()
      draftCast = quickCast(rows.map((row) => textParagraphs(row.html)))
    }
    return cast ?? draftCast
  }

  const directedChapters = new Set<number>()
  const listening = () => speech !== 'stopped'
  /** Mỗi lần gọi AI gom chừng này chương. */
  const AHEAD = 3

  /** Nhờ AI phân tích từ một chương trở đi. Trong lúc chờ, việc nghe vẫn chạy bằng bộ quy tắc. */
  async function direct(from: number) {
    if (from >= chapterCount || !aiReady() || gone) return
    await prepareCast()
    if (scannedCast && !aiCast?.roster) await classify()
    const next = Array.from({ length: AHEAD + 1 }, (_, i) => from + i).filter((chapter) => chapter < chapterCount)
    const finished = await finishedChapters(bookId, next)
    // Còn sẵn một chương phía trước thì chưa cần gọi, chờ gom đủ vài chương cho đỡ tốn lượt.
    const first = next.slice(0, 2).find((chapter) => !finished.has(chapter))
    if (first === undefined || !cast || !book || gone) return
    const chapters = []
    for (const chapter of next) {
      if (chapter < first || chapter >= first + AHEAD || finished.has(chapter)) continue
      const row = await db.chapters.get([bookId, chapter])
      if (row) chapters.push({ chapter, sentences: chapterSentences(row, settings.clean, cast) })
    }
    if (chapters.length) await directChapters({ bookId, title: book.title, cast, chapters }, () => listening() && !gone)
  }
  $effect(() =>
    onDirected((id, chapters) => {
      if (id === bookId && settings.dramatize && listening() && speaker && chapters.includes(speaker.chapter)) void speaker.reload()
    }))

  /** Nhờ AI lập bảng nhân vật của cả truyện: ai là ai, nam hay nữ, ai là nhân vật chính. */
  async function classify(again = false) {
    await prepareCast()
    if (!scannedCast || !book) return
    const pinned = new Set([...Object.keys(styles), ...Object.keys(tweaks)])
    const result = await classifyCast({ bookId, title: book.title, chapterCount, cast: scannedCast, pinned }, again)
    if (!result || gone) return
    aiCast = result
    keepSeats(trimSeats(seats, mergeCast(scannedCast, result.roster), styles, result.styles))
    if (settings.dramatize) void speaker?.reload()
  }

  /** Chuẩn bị từ lúc mở truyện, để bấm nghe là đọc được ngay. */
  async function warmUp() {
    if (!canSpeak() || !settings.dramatize) return
    const before = await hasAiCast(bookId)
    if (gone || !(before || ai.enabled || (await getMeta<boolean>('listened')))) return
    await prepareCast()
    // Chỉ gửi trước từ chương đang đọc khi truyện này đã từng được nghe bằng AI.
    if (before) await direct(position.chapter)
  }
  $effect(() => {
    if (!book) return
    const timer = setTimeout(() => void warmUp().catch(console.error), 800)
    return () => clearTimeout(timer)
  })

  async function loadSentences(chapter: number): Promise<Sentence[]> {
    const row = await db.chapters.get([bookId, chapter])
    if (!row) return []
    if (!settings.dramatize) return chapterSentences(row, settings.clean)
    const sentences = chapterSentences(row, settings.clean, await castFor(chapter))
    const script = (await savedScript(bookId, chapter)) ?? (await anyScript(bookId, chapter))
    // Vài chương sau được phân tích trước, để lúc đọc tới là có sẵn.
    void direct(chapter).catch(console.error)
    if (script) {
      directedChapters.add(chapter)
      aiCast = await loadAiCast(bookId)
    }
    const directedSentences = script ? applyDirections(sentences, script.directions) : sentences
    const result = directedSentences.map((sentence) =>
      sentence.speaker ? { ...sentence, speaker: resolveName(sentence.speaker, aiCast?.roster) } : sentence)
    rememberNames(result.map(({ speaker }) => speaker))
    return result
  }

  /** Người chỉ AI nhận ra cũng cần có tên trong bảng để chỉnh giọng. */
  function rememberNames(names: readonly (string | undefined)[]) {
    const all = [...Object.keys(aiCast?.styles ?? {}), ...names.filter((name): name is string => !!name && !name.startsWith('*'))]
    const next = new Set([...aiNames, ...all.map((name) => resolveName(name, aiCast?.roster))])
    next.delete('*')
    if (next.size > aiNames.length) aiNames = [...next]
  }

  $effect(() => {
    if (ai.error && untrack(listening)) notice = { text: `${ai.error} Đang dùng cách nhận diện có sẵn.` }
  })

  // Có thể hỏng ngay khi đang tạo tiếng trước cho câu sau, lúc chưa có câu nào báo lỗi.
  $effect(() => {
    if (aiVoice.error && untrack(listening)) notice = { text: aiVoice.error }
  })

  const planFor = (line: Line) => {
    return planVoice(line, {
      narrator: chosenVoice(),
      voices: usableVoices(),
      isBroken,
      roles,
      tweaks,
      rate: settings.voiceRate,
      expression: settings.dramatize ? settings.expression : 0,
    })
  }

  async function chooseStyle(name: string, style: StyleId | undefined) {
    const next = { ...styles }
    if (style) next[name] = style
    else delete next[name]
    styles = next
    await saveCast()
  }

  async function tweak(name: string, change: VoiceTweak) {
    // Bỏ những mục về mặc định để bản ghi gọn và app tiếp tục tự chọn.
    const kept = Object.fromEntries(Object.entries({ ...tweaks[name], ...change }).filter(([, value]) => value))
    const next = { ...tweaks, [name]: kept }
    if (!Object.keys(kept).length) delete next[name]
    tweaks = next
    await saveCast()
  }

  const saveCast = () => saveRecord('cast', { bookId, styles, tweaks, updatedAt: Date.now() })

  /** Nghe thử giọng của một nhân vật; bỏ trống là giọng người kể. */
  function preview(name?: string) {
    if (speech === 'playing') speaker?.pause()
    hush(true)
    const { voice, pitch, rate, volume } = planFor({ speaker: name })
    const text = pronounce(name ? `Tôi là ${name}. Đường còn dài, chúng ta đi thôi.` : 'Đêm ấy trời đổ mưa. Con phố nhỏ vắng tanh, chỉ còn một ngọn đèn sáng.')
    speak({ text, voice, pitch, rate, volume })
  }

  async function openCast(name?: string) {
    void prepareCast()
    aiCast = await loadAiCast(bookId)
    rememberNames([])
    castDialog?.open(name && resolveName(name, aiCast.roster))
  }

  function listen() {
    if (!canSpeak()) {
      notice = { text: 'Trình duyệt này không có giọng đọc.' }
      return
    }
    if (speech === 'playing') return speaker?.pause()
    if (speech === 'paused') return speaker?.resume()
    rolling = false
    bars = false
    void setMeta('listened', true)
    wakeAiVoice()
    speaker ??= new Speaker({
      chapterCount,
      load: loadSentences,
      say: (text) => pronounce(text),
      onUpcoming: prepareAiVoice,
      plan: planFor,
      onVoiceError: (voice, unreliable) => {
        if (isAiVoice(voice)) {
          // Lỗi của phần chạy model chứ không của riêng giọng nào, nên cho nghỉ cả dàn giọng AI.
          if (!aiVoice.error) failAiVoice(unreliable ? 'kẹt nhiều lần' : 'không phát được')
          return true
        }
        if (!voice || isBroken(voice)) return false
        const telling = voice.voiceURI === chosenVoice()?.voiceURI
        // Giọng người kể hay khựng mà gọi lại vẫn được thì giữ, vì đổi người kể dễ nhận ra hơn là khựng vài giây.
        if (telling && unreliable) return false
        const times = failures.get(voice.voiceURI) ?? 0
        failures.set(voice.voiceURI, times + 1)
        // Người kể thì sớm cho trở lại; giọng nhân vật nghỉ lâu hơn.
        brokenVoices.set(voice.voiceURI, Date.now() + 120_000 * 5 ** (unreliable ? 3 : Math.min(times, telling ? 1 : 3)))
        if (usableVoices().some((other) => !isBroken(other))) return true
        // Giọng nào cũng hỏng thì là do mạng. Xóa sổ để có mạng lại là ai về giọng nấy.
        brokenVoices.clear()
        failures.clear()
        return false
      },
      onSentence: (chapter, sentence) => {
        painter.setSpan('speaking', { chapter, start: sentence.start, end: sentence.end })
        view?.follow({ chapter, offset: sentence.start })
        speaking = sentence.speaker
        directed = directedChapters.has(chapter)
      },
      onState: (state, error) => {
        speech = state
        if (state === 'stopped') {
          painter.setSpan('speaking')
          sleepMinutes = 0
        }
        if (error) notice = { text: error }
      },
    })
    void speaker.start(position)
  }

  const speakerLabel = (name: string | undefined) => (!name ? 'Người kể' : name.startsWith('*') ? 'Chưa rõ ai nói' : name)

  /** Cho biết app đang coi người nói là nam hay nữ, để người nghe thấy ngay khi đoán nhầm. */
  const styleLabel = (name: string | undefined) => {
    if (!name || name === '*') return ''
    if (name.startsWith('*')) return name === '*m' ? 'Nam' : 'Nữ'
    const style = roles.get(name)?.style
    return style ? STYLES[style].label : 'chưa rõ nam nữ'
  }

  let voiceReady = false
  $effect(() => {
    void [settings.voiceRate, settings.narrator, settings.expression]
    if (!voiceReady) {
      voiceReady = true
      return
    }
    // Đang kéo thanh trượt thì chờ dừng tay mới đọc lại câu, để không bị vấp liên tục.
    const timer = setTimeout(() => speaker?.refresh(), 250)
    return () => clearTimeout(timer)
  })

  let dramatizeReady = false
  $effect(() => {
    void settings.dramatize
    if (dramatizeReady) untrack(() => void speaker?.reload())
    dramatizeReady = true
  })

  $effect(() => {
    if (!sleepMinutes) return
    const timer = setTimeout(() => speaker?.stop(), sleepMinutes * 60_000)
    return () => clearTimeout(timer)
  })
  const nextSleep = () => (sleepMinutes = sleepMinutes === 0 ? 15 : sleepMinutes === 15 ? 30 : sleepMinutes === 30 ? 60 : 0)

  // Bị che thì vẫn đọc tiếp; chỉ dừng tự cuộn và tiếng nghe thử.
  $effect(() => {
    if (!cover.open) return
    untrack(() => {
      if (speech !== 'playing' && canSpeak()) hush(true)
      rolling = false
    })
  })
  $effect(() => {
    if (speech === 'stopped') return
    cover.listening = { bar: listenBar, toggle: listen }
    return () => (cover.listening = undefined)
  })

  const goToChapter = (chapter: number) => {
    if (chapter >= 0 && chapter < chapterCount) void view?.goTo({ chapter, offset: 0 })
  }

  async function turn(direction: 1 | -1) {
    if (await pages?.turn(direction)) bars = false
    else bars = true // Hết truyện thì hiện thanh công cụ để người đọc biết đường ra.
  }

  function toggleRolling() {
    if (paged) return
    speaker?.stop()
    rolling = !rolling
    bars = !rolling
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }

  function toggleCompact() {
    if (roomy.current) settings.compact = !settings.compact
    else notice = { text: 'Cửa sổ đang quá nhỏ để thu gọn.' }
  }

  /** Lăn chuột ở khoảng trống quanh cuốn sách cũng là đọc tiếp. */
  function ondeskwheel(event: WheelEvent) {
    if (event.target !== event.currentTarget || event.ctrlKey) return
    if (paged) onwheel(event)
    else viewport.scrollTop += event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 40 : event.deltaY
  }

  const rateLabel = $derived(`${settings.voiceRate.toLocaleString('vi', { maximumFractionDigits: 1 })}×`)

  const fontKey = $derived(compact ? 'bookFontSize' : 'fontSize')
  const adjust = (key: 'fontSize' | 'bookFontSize' | 'scrollSpeed' | 'voiceRate', steps: number) => {
    const { min, max, step } = RANGES[key]
    settings[key] = Math.min(max, Math.max(min, Math.round((settings[key] + steps * step) * 10) / 10))
  }

  function onclick(event: MouseEvent) {
    const target = event.target as Element
    const note = target.closest('[data-goto]')
    if (note) {
      view?.showNote(note, note.getAttribute('data-goto') ?? '')
      return
    }
    if (!target.closest('a[href]')) tapAt(event.clientX, event.clientY)
  }

  function tapAt(x: number, y: number) {
    clock?.touch()
    painter.setSpan('found')
    // Chạm khi đang bôi đen chữ là để bỏ chọn.
    if (!getSelection()?.isCollapsed) return
    if (editing) {
      editing = undefined
      return
    }
    if (rolling) {
      toggleRolling()
      return
    }
    editing = painter.hit(x, y)
    if (editing) return
    if (paged) {
      const side = (x - viewport.getBoundingClientRect().left) / viewport.clientWidth
      if (side < 0.3) return void turn(-1)
      if (side > 0.7) return void turn(1)
    }
    bars = !bars
  }

  let lastTop = 0
  function onscroll() {
    const delta = viewport.scrollTop - lastTop
    lastTop = viewport.scrollTop
    // Bước nhảy lớn là do nối chương hoặc chuyển chương, không phải người đọc cuộn.
    if (bars && delta > 4 && delta < viewport.clientHeight / 2 && !document.querySelector(':popover-open')) {
      if (!document.activeElement?.closest('[data-bar]')) bars = false
    }
  }

  let lastWheelTurn = 0
  function onwheel(event: WheelEvent) {
    if (!paged || event.ctrlKey) return
    const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX
    // Touchpad bắn rất nhiều sự kiện cho một cái vuốt, chỉ tính là một lần lật.
    if (Math.abs(delta) < 15 || event.timeStamp - lastWheelTurn < 350) return
    lastWheelTurn = event.timeStamp
    void turn(delta > 0 ? 1 : -1)
  }

  const pagedKeys: Record<string, () => void> = {
    ArrowRight: () => turn(1),
    ArrowLeft: () => turn(-1),
    ArrowDown: () => turn(1),
    ArrowUp: () => turn(-1),
    PageDown: () => turn(1),
    PageUp: () => turn(-1),
    Home: () => pages?.toChapterEdge('start'),
    End: () => pages?.toChapterEdge('end'),
  }
  const scrollKeys: Record<string, () => void> = {
    ArrowRight: () => goToChapter(position.chapter + 1),
    ArrowLeft: () => goToChapter(position.chapter - 1),
    a: toggleRolling,
  }
  const commonKeys: Record<string, () => void> = {
    n: () => goToChapter(position.chapter + 1),
    p: () => goToChapter(position.chapter - 1),
    t: () => {
      rolling = false
      void toc?.open()
    },
    s: () => {
      rolling = false
      document.getElementById(SETTINGS_ID)?.togglePopover()
    },
    f: toggleFullscreen,
    c: toggleCompact,
    g: () => (settings.disguise = !settings.disguise),
    '+': () => adjust(fontKey, 1),
    '=': () => adjust(fontKey, 1),
    '-': () => adjust(fontKey, -1),
    '?': () => shortcuts?.open(),
    '/': () => {
      rolling = false
      search?.open()
    },
    b: toggleBookmark,
    l: listen,
    '[': () => adjust('voiceRate', -1),
    ']': () => adjust('voiceRate', 1),
  }

  function onkeydown(event: KeyboardEvent) {
    if (book && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      // Tìm của trình duyệt chỉ thấy vài chương đang mở, nên thay bằng tìm trong cả truyện.
      event.preventDefault()
      if (!document.querySelector('dialog[open]')) search?.open()
      return
    }
    if (!book || event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as Element
    if (target.closest?.('input, select, dialog, [popover]')) return
    clock?.touch()
    if (event.key === 'Escape') {
      if (rolling) toggleRolling()
      else if (speech !== 'stopped') speaker?.stop()
      editing = undefined
      return
    }
    if (event.key === ' ') {
      if (target.closest?.('button, a')) return
      if (rolling) toggleRolling()
      else if (speech !== 'stopped') listen()
      else if (paged) void turn(event.shiftKey ? -1 : 1)
      else return // Chế độ cuộn: để trình duyệt tự cuộn một màn hình.
      event.preventDefault()
      return
    }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    const action = (paged ? pagedKeys : scrollKeys)[key] ?? commonKeys[key]
    if (!action) return
    event.preventDefault()
    action()
  }
</script>

<svelte:head><title>{pageTitle(book ? `${book.title} · Jin Reader` : 'Jin Reader')}</title></svelte:head>
<svelte:window {onkeydown} onpagehide={saveNow} />
<svelte:document {onselectionchange} onvisibilitychange={() => {
  if (document.visibilityState !== 'hidden') return
  saveNow()
  clock?.flush()
}} />

{#snippet listenBar()}
  <div
    role="group"
    aria-label="Nghe đọc"
    bind:this={speechBar}
    {@attach draggable}
    style={barPlace.style}
    class="fixed bottom-[calc(1rem+var(--desk-gap,0px)+env(safe-area-inset-bottom))] left-1/2 z-10 -translate-x-1/2 touch-none rounded-xl border border-line bg-panel shadow-lg select-none"
  >
    {#if settings.dramatize && !cover.open}
      <button
        class="flex h-9 w-full items-center justify-center gap-1.5 rounded-t-xl border-b border-line px-3 text-sm hover:text-accent"
        title="Chọn giọng cho nhân vật"
        aria-label="Đang đọc: {[speakerLabel(speaking), styleLabel(speaking)].filter(Boolean).join(', ')}. Chọn giọng cho nhân vật"
        onclick={() => openCast(speaking)}
      >
        <span class="max-w-40 truncate">{speakerLabel(speaking)}</span>
        <!-- Đang ngụy trang thì chỉ hiện tên, như tên người sửa tài liệu. -->
        {#if styleLabel(speaking) && !settings.disguise}<span class="flex-none text-soft">{styleLabel(speaking)}</span>{/if}
        {#if settings.disguise}{:else if directed}
          <Sparkles size={14} class="flex-none text-accent" aria-label="AI đã phân tích chương này" />
        {:else if ai.busy}
          <Sparkles size={14} class="flex-none animate-pulse text-soft motion-reduce:animate-none" aria-label="AI đang phân tích" />
        {/if}
      </button>
    {/if}
    {#if choosingRate}
      <div id="rate-row" role="group" aria-label="Tốc độ đọc" class="flex items-center border-b border-line px-1">
        <button
          class="icon-btn flex-none"
          aria-label="Đọc chậm hơn"
          title="Đọc chậm hơn ([)"
          disabled={settings.voiceRate <= RANGES.voiceRate.min}
          onclick={() => adjust('voiceRate', -1)}><Minus size={18} /></button
        >
        <input type="range" {...RANGES.voiceRate} bind:value={settings.voiceRate} aria-label="Tốc độ đọc" aria-valuetext={rateLabel} class="h-11 w-0 min-w-0 grow" />
        <button
          class="icon-btn flex-none"
          aria-label="Đọc nhanh hơn"
          title="Đọc nhanh hơn (])"
          disabled={settings.voiceRate >= RANGES.voiceRate.max}
          onclick={() => adjust('voiceRate', 1)}><Plus size={18} /></button
        >
      </div>
    {/if}
    <div class="flex items-center justify-center">
    <button
      class="icon-btn w-7 max-[360px]:hidden cursor-grab text-soft active:cursor-grabbing"
      aria-label="Di chuyển thanh nghe đọc bằng phím mũi tên"
      title="Kéo để di chuyển"
      onkeydown={(event) => speechBar && barPlace.nudge(event, speechBar)}><GripVertical size={18} /></button
    >
    <button class="icon-btn" aria-label="Câu trước" onclick={() => speaker?.skip(-1)}><SkipBack size={18} /></button>
    <button class="icon-btn" aria-label={speech === 'playing' ? 'Tạm dừng' : 'Nghe tiếp'} onclick={listen}>
      {#if speech === 'playing'}<Pause size={20} />{:else}<Play size={20} />{/if}
    </button>
    <button class="icon-btn" aria-label="Câu sau" onclick={() => speaker?.skip(1)}><SkipForward size={18} /></button>
    <button
      class={['icon-btn w-12 text-sm font-semibold tabular-nums', choosingRate && 'text-accent']}
      aria-label="Tốc độ đọc {rateLabel}"
      aria-expanded={choosingRate}
      title="Tốc độ đọc ([ và ])"
      onclick={() => (choosingRate = !choosingRate)}
    >
      {rateLabel}
    </button>
    <button
      class={['icon-btn w-auto min-w-11 gap-1 px-2.5', sleepMinutes ? 'grid-flow-col text-accent' : '']}
      aria-label={sleepMinutes ? `Tự tắt sau ${sleepMinutes} phút` : 'Hẹn giờ tắt'}
      title="Hẹn giờ tắt"
      onclick={nextSleep}
    >
      <AlarmClock size={18} />
      {#if sleepMinutes}<span class="text-sm">{sleepMinutes}′</span>{/if}
    </button>
    {#if barPlace.moved}
      <button class="icon-btn" aria-label="Đặt lại vị trí mặc định" title="Đặt lại vị trí mặc định" onclick={barPlace.reset}><RotateCcw size={18} /></button>
    {/if}
    <button class="icon-btn" aria-label="Dừng nghe" onclick={() => speaker?.stop()}><X size={18} /></button>
    </div>
  </div>
{/snippet}

{#if missing}
  <div class="grid min-h-dvh place-content-center gap-5 px-6 text-center">
    <p class="font-serif text-2xl font-semibold">Truyện này không còn trong tủ sách</p>
    <a href="#/" class="btn btn-primary mx-auto">Về tủ sách</a>
  </div>
{/if}

<!-- Thu gọn: .desk là mặt bàn, .book là cuốn sách. Không thu gọn thì hai khung này không có tác dụng gì. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  class={['desk', compact && 'compact']}
  style:--book-width="{settings.bookWidth}px"
  style:--book-height="{settings.bookHeight}px"
  style:--book-font="{settings.bookFontSize}px"
  onclick={(event) => event.target === event.currentTarget && tapAt(event.clientX, event.clientY)}
  onwheel={ondeskwheel}
>
{#if compact}
  <div class={['book-grips', paged && settings.spread && 'wide']} aria-hidden="true">
    {#each EDGES as edge (edge.join())}
      <div data-edge={edge.join()} title="Kéo để đổi cỡ sách" onpointerdown={(event) => resizeBook(event, edge, paged && settings.spread ? 2 : 1)}></div>
    {/each}
  </div>
{/if}
<div class={['book', paged && settings.spread && 'wide']}>
<!-- Bấm vào trang để ẩn/hiện thanh công cụ; bàn phím dùng Tab là thanh tự hiện lại. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<main
  bind:this={viewport}
  hidden={missing}
  tabindex="-1"
  class={['relative top-[var(--shift,0px)] ml-[var(--side,0px)] h-[calc(var(--screen,100dvh)-var(--shift,0px))] outline-none', paged ? 'touch-pinch-zoom overflow-clip' : 'overflow-y-auto']}
  style="overflow-anchor:none;padding-inline:calc(var(--read-margin) + var(--book-margin, 0px))"
  {onclick}
  {onscroll}
  {onwheel}
  onfocusin={(event) => {
    if (event.target !== viewport) pages?.reveal(event.target as HTMLElement)
  }}
>
  <div bind:this={container} class={['reading', paged && 'paged']}></div>
</main>

{#if book}
  {#if fake?.files && !compact}
    <div
      class="fixed top-(--shift) bottom-0 left-0 z-[5] hidden w-(--side) overflow-hidden border-r border-line bg-panel py-3 font-mono text-[13px] leading-7 text-soft lg:block"
      aria-hidden="true"
    >
      {#each fake.files as file (file)}
        <p class={['px-4 whitespace-pre', file.trim() === fake.name && 'bg-line text-ink']}>{file}</p>
      {/each}
    </div>
  {/if}
  {#if paged}
    <p
      class="page-number pointer-events-none fixed inset-x-0 bottom-[calc(1.1rem+env(safe-area-inset-bottom))] text-center text-xs text-soft tabular-nums"
      aria-hidden="true"
    >
      {pageInfo.page}/{pageInfo.pages} · {percent(stats?.bookRatio)}
    </p>
  {/if}

  <header
    data-bar
    class={['bar-shell top-0 border-b pt-[env(safe-area-inset-top)]', settings.disguise ? 'h-(--shift) overflow-hidden' : !bars && '-translate-y-full opacity-0']}
    onfocusin={() => (bars = true)}
  >
    <div class="flex items-center gap-1 px-2 py-1.5">
      <a href="#/" class="icon-btn" aria-label="Về tủ sách" title="Về tủ sách"><ArrowLeft size={21} /></a>
      <p class="min-w-0 grow truncate px-1 font-semibold">{fake ? fake.name : book.title}</p>
      {#if settings.disguise}
        <button class="icon-btn max-sm:w-10" aria-label="Che màn hình" title="Che màn hình (`)" onclick={() => (cover.open = true)}>
          <EyeOff size={20} />
        </button>
      {/if}
      <button class="icon-btn max-sm:w-10" aria-label="Tìm trong truyện" title="Tìm trong truyện (/)" onclick={() => search?.open()}>
        <Search size={20} />
      </button>
      <button
        class={['icon-btn max-sm:w-10', currentMark && 'text-accent']}
        aria-label="Dấu trang"
        aria-pressed={!!currentMark}
        title="{currentMark ? 'Bỏ dấu trang' : 'Thêm dấu trang'} (B)"
        onclick={toggleBookmark}
      >
        <BookmarkIcon size={20} fill={currentMark ? 'currentColor' : 'none'} />
      </button>
      <button class="icon-btn max-sm:w-10" aria-label="Mục lục" title="Mục lục (T)" onclick={() => toc?.open()}><List size={21} /></button>
      {#if roomy.current}
        <button
          class="icon-btn"
          aria-label="Thu gọn như cuốn sách"
          aria-pressed={compact}
          title="{compact ? 'Mở rộng ra cả màn hình' : 'Thu gọn như cuốn sách'} (C)"
          onclick={toggleCompact}
        >
          {#if compact}<Maximize2 size={19} />{:else}<Minimize2 size={19} />{/if}
        </button>
      {/if}
      <button class="icon-btn max-sm:w-10" aria-label="Cài đặt đọc" title="Cài đặt đọc (S)" popovertarget={SETTINGS_ID}>
        <Settings2 size={21} />
      </button>
    </div>
    {#if fake}
      <p class="flex gap-5 px-4 text-sm whitespace-nowrap text-soft" aria-hidden="true">
        {#each fake.menu as item (item)}<span>{item}</span>{/each}
      </p>
    {/if}
  </header>

  <footer
    data-bar
    class={['bar-shell bottom-0 border-t pb-[env(safe-area-inset-bottom)]', !bars && 'translate-y-full opacity-0']}
    onfocusin={() => (bars = true)}
  >
    <progress class="bar block" value={stats?.bookRatio} max="1" aria-label="Tiến độ cả truyện"></progress>
    <div class="mx-auto flex max-w-3xl items-center gap-2 px-2 py-1.5">
      <button
        class="icon-btn"
        aria-label="Chương trước"
        title="Chương trước (P)"
        disabled={position.chapter === 0}
        onclick={() => goToChapter(position.chapter - 1)}><ChevronLeft size={22} /></button
      >
      <div class="min-w-0 grow text-center">
        <p class="truncate text-sm font-semibold">{fake ? `${fake.section} ${position.chapter + 1}` : chapterTitle}</p>
        <p class="truncate text-xs text-soft tabular-nums" data-testid="stats">
          {#if fake}
            {paged ? `${pageInfo.page}/${pageInfo.pages}` : percent(stats?.chapterRatio)}{fake.status}
          {:else}
            {paged ? `Trang ${pageInfo.page}/${pageInfo.pages}` : `Chương ${percent(stats?.chapterRatio)}`} · Truyện {percent(
              stats?.bookRatio,
            )} · {formatMinutes(stats?.minutesLeft ?? 0)}
          {/if}
        </p>
      </div>
      <button
        class="icon-btn"
        aria-label="Chương sau"
        title="Chương sau (N)"
        disabled={position.chapter >= chapterCount - 1}
        onclick={() => goToChapter(position.chapter + 1)}><ChevronRight size={22} /></button
      >
    </div>
  </footer>

  {#if rolling}
    <div
      role="group"
      aria-label="Tự cuộn"
      class="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-10 flex items-center rounded-xl border border-line bg-panel"
    >
      <button class="icon-btn" aria-label="Cuộn chậm lại" onclick={() => adjust('scrollSpeed', -1)}><Minus size={18} /></button>
      <button class="icon-btn" aria-label="Dừng tự cuộn" onclick={toggleRolling}><Pause size={18} /></button>
      <button class="icon-btn" aria-label="Cuộn nhanh hơn" onclick={() => adjust('scrollSpeed', 1)}><Plus size={18} /></button>
    </div>
  {/if}

{/if}
</div>

{#if book}
  {#if speech !== 'stopped' && !cover.open}{@render listenBar()}{/if}

  {#if selection}
    <SelectionBar
      oncolor={addHighlight}
      onnote={async () => {
        const row = await addHighlight('yellow')
        if (row) noteDialog?.open(row)
      }}
      oncopy={() => selection && copyText(selection.text)}
    />
  {:else if editing}
    <SelectionBar
      color={editing.color}
      oncolor={(color) => editing && updateHighlight(editing, { color })}
      onnote={() => editing && noteDialog?.open(editing)}
      oncopy={() => editing && copyText(editing.text)}
      ondelete={() => {
        if (editing) void removeRecord('highlight', editing.id)
        editing = undefined
      }}
    />
  {/if}

  {#if notice}
    <div
      role="status"
      class="fixed inset-x-4 top-[calc(4.5rem+var(--desk-gap,0px)+var(--shift,0px)+env(safe-area-inset-top))] z-20 mx-auto flex w-fit max-w-lg items-center gap-2 rounded-xl border border-line bg-panel py-1.5 pr-1.5 pl-4 shadow-xl"
    >
      <p class="text-sm">{notice.text}</p>
      {#if notice.action}
        <button
          class="btn min-h-10"
          onclick={() => {
            const run = notice?.action?.run
            notice = undefined
            run?.()
          }}>{notice.action.label}</button
        >
      {/if}
      <button class="icon-btn" aria-label="Đóng thông báo" onclick={() => (notice = undefined)}><X size={18} /></button>
    </div>
  {/if}

  <TocPanel
    bind:this={toc}
    {book}
    chapter={position.chapter}
    {bookmarks}
    {highlights}
    onpick={(target) => void view?.goTo(target)}
    onedit={(row) => noteDialog?.open(row)}
  />
  <SearchDialog bind:this={search} {book} onpick={openHit} />
  <NoteDialog bind:this={noteDialog} onsave={(row, note) => updateHighlight(row, { note })} />
  <SettingsPanel
    id={SETTINGS_ID}
    onautoscroll={toggleRolling}
    onlisten={listen}
    onpreview={() => preview()}
    oncast={() => openCast()}
    onai={() => aiDialog?.open()}
    onshortcuts={() => shortcuts?.open()}
    onfullscreen={toggleFullscreen}
  />
  <CastDialog
    bind:this={castDialog}
    {cast}
    {styles}
    {aiStyles}
    extra={extraNames}
    roster={aiCast?.roster}
    onclassify={() => classify(true)}
    progress={castProgress}
    failed={castFailed}
    {tweaks}
    readingOf={(name) => autoReading(name)}
    onchoose={chooseStyle}
    ontweak={tweak}
    onpreview={preview}
    onclose={() => {
      if (speech !== 'playing') hush(true)
    }}
  />
  <AiDialog
    bind:this={aiDialog}
    onenabled={() => {
      if (speech !== 'stopped') void speaker?.reload()
    }}
  />
  <ShortcutsDialog bind:this={shortcuts} {paged} />
{/if}
</div>

<style>
  .bar-shell {
    position: fixed;
    inset-inline: 0;
    z-index: 10;
    background: var(--panel);
    border-color: var(--line);
    transition:
      translate 0.18s ease-out,
      opacity 0.18s ease-out;
  }
</style>
