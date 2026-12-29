<script lang="ts">
  import type { Highlight } from '../db'

  let { onsave }: { onsave: (highlight: Highlight, note: string) => void } = $props()

  let dialog: HTMLDialogElement
  let target = $state.raw<Highlight>()
  let note = $state('')

  export function open(highlight: Highlight) {
    target = highlight
    note = highlight.note
    dialog.showModal()
  }

  function save(event: SubmitEvent) {
    event.preventDefault()
    if (target) onsave(target, note.trim())
    dialog.close()
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="note-title"
  class="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel p-6"
>
  <form onsubmit={save}>
    <h2 id="note-title" class="text-lg font-semibold">Ghi chú</h2>
    <p class="mt-2 line-clamp-3 font-serif text-soft">{target?.text}</p>
    <!-- svelte-ignore a11y_autofocus -->
    <textarea
      bind:value={note}
      autofocus
      rows="4"
      maxlength="5000"
      aria-label="Nội dung ghi chú"
      class="mt-4 w-full resize-y rounded-lg border border-line bg-bg p-3"
    ></textarea>
    <div class="mt-4 flex justify-end gap-3">
      <button type="button" class="btn" onclick={() => dialog.close()}>Hủy</button>
      <button class="btn btn-primary">Lưu ghi chú</button>
    </div>
  </form>
</dialog>
