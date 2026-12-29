<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy'
  import NotebookPen from '@lucide/svelte/icons/notebook-pen'
  import Trash2 from '@lucide/svelte/icons/trash-2'
  import { HIGHLIGHT_COLORS, type HighlightColor } from '../db'

  interface Props {
    /** Màu hiện tại khi đang sửa một đoạn đã tô. */
    color?: HighlightColor
    oncolor: (color: HighlightColor) => void
    onnote: () => void
    oncopy: () => void
    ondelete?: () => void
  }
  let { color, oncolor, onnote, oncopy, ondelete }: Props = $props()

  const swatches: Record<HighlightColor, string> = { yellow: '#facc15', green: '#4ac878', blue: '#50a0fa', pink: '#f472b6' }
</script>

<!-- Chặn pointerdown để bấm nút không làm mất phần chữ đang bôi đen. -->
<div
  role="toolbar"
  tabindex="-1"
  aria-label={ondelete ? 'Sửa đoạn đã tô' : 'Đoạn đang chọn'}
  class="fixed bottom-[calc(5rem+var(--desk-gap,0px)+env(safe-area-inset-bottom))] left-1/2 z-20 flex -translate-x-1/2 items-center rounded-xl border border-line bg-panel px-1.5 py-1 shadow-xl"
  onpointerdown={(event) => event.preventDefault()}
>
  {#each Object.entries(HIGHLIGHT_COLORS) as [name, label] (name)}
    <button
      class="icon-btn w-10"
      aria-label="Tô màu {label}"
      title="Tô màu {label}"
      aria-pressed={color === name}
      onclick={() => oncolor(name as HighlightColor)}
    >
      <span
        class={['size-6 rounded-full', color === name && 'ring-2 ring-ink ring-offset-2 ring-offset-panel']}
        style="background:{swatches[name as HighlightColor]}"
      ></span>
    </button>
  {/each}
  <button class="icon-btn" aria-label="Ghi chú" title="Ghi chú" onclick={onnote}><NotebookPen size={19} /></button>
  <button class="icon-btn" aria-label="Chép" title="Chép" onclick={oncopy}><Copy size={18} /></button>
  {#if ondelete}
    <button class="icon-btn text-danger" aria-label="Bỏ tô" title="Bỏ tô" onclick={ondelete}><Trash2 size={18} /></button>
  {/if}
</div>
