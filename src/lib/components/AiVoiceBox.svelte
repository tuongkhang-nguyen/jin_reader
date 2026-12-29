<script lang="ts">
  import Trash2 from '@lucide/svelte/icons/trash-2'
  import { aiVoice, aiVoiceBlocker, downloadAiVoice, removeAiVoice, retryAiVoice, stopDownload } from '../ai-voice/player.svelte'
  import { AI_VOICES, TOTAL_SIZE } from '../ai-voice/model'

  const blocker = aiVoiceBlocker()
  const size = Math.round(TOTAL_SIZE / 1e6)
  const megabytes = $derived(Math.round((TOTAL_SIZE * aiVoice.progress) / 1e6))
  const men = AI_VOICES.filter(({ gender }) => gender === 'm').length
</script>

<section aria-labelledby="ai-voice-title" class="mt-4 rounded-lg border border-line p-3">
  <h3 id="ai-voice-title" class="text-sm font-semibold">Giọng AI tiếng Việt</h3>
  {#if aiVoice.status === 'downloading'}
    <p class="mt-1 text-sm text-soft tabular-nums">Đang tải {megabytes}/{size} MB. Bạn cứ đọc tiếp, đừng đóng app.</p>
    <progress class="bar mt-2 block" value={aiVoice.progress} max="1" aria-label="Tiến độ tải giọng AI"></progress>
    <button class="btn mt-3 w-full" onclick={stopDownload}>Dừng tải</button>
  {:else if aiVoice.status === 'ready'}
    <div class="flex items-center gap-2">
      <p class="grow text-sm text-soft">
        {aiVoice.error || `Đã có ${men} giọng nam và ${AI_VOICES.length - men} giọng nữ cho nhân vật. Chạy ngay trên máy, không cần mạng.`}
      </p>
      <button class="icon-btn flex-none" aria-label="Xóa giọng AI khỏi máy" title="Xóa khỏi máy" onclick={removeAiVoice}><Trash2 size={18} /></button>
    </div>
    {#if aiVoice.error}<button class="btn mt-2 w-full" onclick={retryAiVoice}>Dùng lại giọng AI</button>{/if}
  {:else if blocker}
    <p class="mt-1 text-sm text-soft">{blocker}</p>
  {:else}
    <p class="mt-1 text-sm text-soft">
      Thêm {men} giọng nam và {AI_VOICES.length - men} giọng nữ để mỗi nhân vật một giọng. Tải một lần, sau đó chạy ngay trên máy và không gửi truyện đi đâu.
    </p>
    {#if aiVoice.error}<p class="mt-2 text-sm" role="alert">{aiVoice.error}</p>{/if}
    <button class="btn mt-2 w-full" onclick={downloadAiVoice}>Tải giọng AI ({size} MB)</button>
  {/if}
</section>
