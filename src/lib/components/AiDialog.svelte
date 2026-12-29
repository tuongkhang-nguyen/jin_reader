<script lang="ts">
  import X from '@lucide/svelte/icons/x'
  import { ai, AiError, disableAi, enableAi } from '../ai.svelte'

  import { scan, setAuto, wake } from '../scan.svelte'

  let { onenabled }: { onenabled: () => void } = $props()

  let dialog: HTMLDialogElement
  let key = $state('')
  let checking = $state(false)
  let error = $state('')

  export function open() {
    key = error = ''
    dialog.showModal()
  }

  async function save(event: SubmitEvent) {
    event.preventDefault()
    checking = true
    error = ''
    try {
      await enableAi(key)
      key = ''
      onenabled()
      wake()
    } catch (cause) {
      if (!(cause instanceof AiError)) console.error(cause)
      error = cause instanceof AiError ? cause.message : 'Không lưu được khóa vào máy này.'
    }
    checking = false
  }

  const time = (at: number) => new Date(at).toLocaleString('vi', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="ai-title"
  class="m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line bg-panel p-5"
  onclick={(event) => {
    if (event.target === dialog) dialog.close()
  }}
>
  <div class="flex items-center justify-between">
    <h2 id="ai-title" class="text-lg font-semibold">Nhận diện bằng AI</h2>
    <button class="icon-btn -mr-2" aria-label="Đóng" onclick={() => dialog.close()}><X size={20} /></button>
  </div>

  {#if ai.enabled}
    <div role="status">
      <p class="mt-2">
        Đang bật, dùng <strong class="font-semibold">{ai.strong || ai.model}</strong>{#if ai.strong && ai.strong !== ai.model}, hết lượt thì chuyển sang {ai.model}{/if}. Lần đầu nghe một truyện, app gửi tên nhân vật
        kèm vài đoạn trích để AI phân loại. Sau đó AI phân tích chương đang nghe và vài chương kế tiếp. Truyện đã từng nghe thì việc này
        bắt đầu ngay khi mở. Mỗi chương chỉ làm một lần rồi lưu lại.
      </p>
      {#if ai.pausedUntil > Date.now()}
        <p class="mt-3">Đã hết lượt miễn phí. AI chạy lại lúc {time(ai.pausedUntil)}; từ giờ tới đó app tự đoán bằng quy tắc có sẵn.</p>
      {:else if ai.error}
        <p class="mt-3">Lần gần nhất bị lỗi: {ai.error}</p>
      {/if}
    </div>
    <label class="mt-4 flex items-start gap-3 border-t border-line pt-4">
      <input type="checkbox" class="mt-1 size-5 flex-none accent-accent" checked={scan.auto} onchange={(event) => setAuto(event.currentTarget.checked)} />
      <span>
        Tự quét khi thêm truyện mới
        <span class="mt-1 block text-sm text-soft">Gửi cả truyện tới Google ngay sau khi thêm, kể cả chương chưa đọc. App chừa lại vài lượt mỗi ngày cho chương bạn đang nghe.</span>
      </span>
    </label>
    <div class="mt-5 flex justify-end">
      <button class="btn" onclick={() => disableAi()}>Tắt và xóa khóa</button>
    </div>
  {:else}
    <p class="mt-2">AI đọc cả chương để biết ai đang nói và câu nào cần lên giọng, xuống giọng hay ngắt nghỉ.</p>
    <ol class="mt-4 list-decimal space-y-1.5 pl-5">
      <li>
        Mở <a class="font-semibold text-accent underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>
        và đăng nhập tài khoản Google (từ 18 tuổi).
      </li>
      <li>Tạo khóa API. Không cần thêm thẻ thanh toán.</li>
      <li>Chép khóa rồi dán vào đây.</li>
    </ol>
    <form class="mt-4" onsubmit={save}>
      <label class="block">
        <span class="text-sm font-semibold">Khóa API Gemini</span>
        <input
          type="password"
          bind:value={key}
          required
          autocomplete="off"
          spellcheck="false"
          aria-describedby="ai-note"
          class="mt-2 h-11 w-full rounded-lg border border-line bg-bg px-3"
        />
      </label>
      {#if error}<p class="mt-2 text-sm font-semibold" role="alert">{error}</p>{/if}
      <div id="ai-note" class="mt-4 space-y-2 text-sm text-soft">
        <p>
          <strong class="font-semibold text-ink">Nội dung chương sẽ được gửi tới Google,</strong> kèm vài đoạn trích ở các chương khác để nhận ra nhân vật. Ở gói miễn phí, Google có thể
          dùng nội dung đó để cải thiện sản phẩm và cho người duyệt đọc.
        </p>
        <p>Khóa chỉ lưu trong trình duyệt này, không đi theo file sao lưu hay đồng bộ.</p>
      </div>
      <div class="mt-5 flex justify-end">
        <button class="btn btn-primary" disabled={checking}>{checking ? 'Đang kiểm tra khóa' : 'Bật'}</button>
      </div>
    </form>
  {/if}
</dialog>
