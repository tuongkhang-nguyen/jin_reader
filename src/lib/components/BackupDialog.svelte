<script lang="ts">
  import Download from '@lucide/svelte/icons/download'
  import Upload from '@lucide/svelte/icons/upload'
  import X from '@lucide/svelte/icons/x'
  import { createBackup, restoreBackup } from '../backup'
  import { describeError } from '../importer'
  import { downloadFile } from '../notes-export'
  import { disableSync, enableSync, sync, syncNow } from '../sync.svelte'

  let dialog: HTMLDialogElement
  let fileInput: HTMLInputElement
  let busy = $state('')
  let message = $state<{ text: string; bad?: boolean }>()
  let used = $state<number>()
  let password = $state('')

  export async function open() {
    message = undefined
    dialog.showModal()
    used = (await navigator.storage?.estimate?.())?.usage
  }

  async function run(task: () => Promise<{ text: string; bad?: boolean }>) {
    message = undefined
    try {
      message = await task()
    } catch (error) {
      message = { text: describeError(error), bad: true }
    } finally {
      busy = ''
    }
  }

  const save = () =>
    run(async () => {
      busy = 'Đang tạo bản sao lưu…'
      const blob = await createBackup((done, total) => (busy = `Đang sao lưu ${done}/${total} truyện…`))
      downloadFile(blob, `jin-reader-${new Date().toLocaleDateString('sv')}.zip`)
      return { text: 'Đã tạo file sao lưu. Hãy cất ở nơi khác, ví dụ USB hoặc ổ đĩa đám mây.' }
    })

  const connect = () =>
    run(async () => {
      busy = 'Đang kết nối máy chủ…'
      await enableSync(password)
      password = ''
      return { text: 'Đã bật đồng bộ. Nhập cùng mật khẩu này trên thiết bị khác.' }
    })

  const time = (at: number) => new Date(at).toLocaleString('vi', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })

  const restore = (file: File) =>
    run(async () => {
      busy = 'Đang đọc file sao lưu…'
      const result = await restoreBackup(file, (done, total) => (busy = `Đang khôi phục ${done}/${total} truyện…`))
      const parts = [`Đã khôi phục ${result.added} truyện`]
      if (result.existed) parts.push(`${result.existed} truyện đã có sẵn`)
      if (result.failed.length) parts.push(`${result.failed.length} truyện bị lỗi: ${result.failed.join(', ')}`)
      return { text: `${parts.join('; ')}.`, bad: result.failed.length > 0 }
    })
</script>

<dialog
  bind:this={dialog}
  class="m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel p-6"
  aria-labelledby="backup-title"
  oncancel={(event) => {
    if (busy) event.preventDefault()
  }}
>
  <div class="flex items-center justify-between">
    <h2 id="backup-title" class="text-lg font-semibold">Sao lưu và đồng bộ</h2>
    <button class="icon-btn -mr-2" aria-label="Đóng" disabled={!!busy} onclick={() => dialog.close()}><X size={20} /></button>
  </div>
  <p class="mt-2 text-soft">
    {#if sync.enabled}
      Tủ sách có một bản trên máy này và một bản trên máy chủ của bạn.
    {:else}
      Tủ sách chỉ nằm trong trình duyệt này. Xóa dữ liệu trình duyệt là mất hết, nên hãy sao lưu định kỳ.
    {/if}
    {#if used}Hiện đang dùng {(used / 1024 / 1024).toLocaleString('vi', { maximumFractionDigits: 1 })} MB.{/if}
  </p>
  <section class="mt-5 border-t border-line pt-4" aria-labelledby="sync-title">
    <h3 id="sync-title" class="font-semibold">Đồng bộ nhiều thiết bị</h3>
    {#if sync.enabled}
      <p class="mt-1 text-sm text-soft" role="status">
        {#if sync.running}Đang đồng bộ…{:else if sync.error}<span class="text-danger">{sync.error}</span>{:else if sync.lastSync}Đồng bộ lần cuối lúc
          {time(sync.lastSync)}.{/if}
      </p>
      {#if sync.tooLarge.length}
        <p class="mt-2 text-sm">
          File quá 25 MB nên không gửi lên được: {sync.tooLarge.join(', ')}. Tiến độ và ghi chú vẫn đồng bộ.
        </p>
      {/if}
      <div class="mt-3 grid gap-3 sm:grid-cols-2">
        <button class="btn" disabled={sync.running} onclick={() => syncNow()}>Đồng bộ ngay</button>
        <button class="btn" disabled={sync.running} onclick={disableSync}>Tắt trên máy này</button>
      </div>
    {:else}
      <p class="mt-1 text-sm text-soft text-pretty">
        Đọc tiếp trên máy khác đúng chỗ đang dở. Cần chạy app trên máy chủ đồng bộ của bạn; cách làm có trong file README.
      </p>
      <form
        class="mt-3 flex gap-3"
        onsubmit={(event) => {
          event.preventDefault()
          void connect()
        }}
      >
        <input
          type="password"
          bind:value={password}
          autocomplete="current-password"
          placeholder="Mật khẩu đồng bộ"
          aria-label="Mật khẩu đồng bộ"
          class="h-11 min-w-0 grow rounded-lg border border-line bg-bg px-3 placeholder:text-soft"
        />
        <button class="btn" disabled={!!busy || !password.trim()}>Bật</button>
      </form>
    {/if}
  </section>
  <h3 class="mt-5 border-t border-line pt-4 font-semibold">Sao lưu ra file</h3>
  <div class="mt-3 grid gap-3 sm:grid-cols-2">
    <button class="btn" disabled={!!busy} onclick={save}><Download size={18} /> Tạo bản sao lưu</button>
    <button class="btn" disabled={!!busy} onclick={() => fileInput.click()}><Upload size={18} /> Khôi phục từ file</button>
  </div>
  <p class="mt-3 text-sm text-soft">
    Bản sao lưu gồm file epub, tiến độ, ghi chú, thống kê, kết quả AI và cài đặt. Khôi phục sẽ gộp vào tủ sách hiện có, không xóa truyện nào.
  </p>
  <p class={['mt-4 text-sm empty:hidden', message?.bad && 'text-danger']} aria-live="polite">{busy || message?.text}</p>
  <input
    bind:this={fileInput}
    type="file"
    accept=".zip,application/zip"
    hidden
    data-testid="restore-input"
    onchange={() => {
      const file = fileInput.files?.[0]
      fileInput.value = ''
      if (file) void restore(file)
    }}
  />
</dialog>
