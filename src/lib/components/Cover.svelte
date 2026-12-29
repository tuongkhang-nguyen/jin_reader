<script lang="ts">
  import type { Book } from '../db'

  let { book, class: className = '' }: { book: Pick<Book, 'title' | 'author' | 'cover'>; class?: string } = $props()

  let url = $state<string>()

  $effect(() => {
    if (!book.cover) return
    const next = URL.createObjectURL(book.cover)
    url = next
    return () => {
      URL.revokeObjectURL(next)
      url = undefined
    }
  })
</script>

<div class="aspect-2/3 overflow-hidden rounded-md border border-line bg-panel {className}">
  {#if book.cover}
    {#if url}<img src={url} alt="" class="size-full object-cover" />{/if}
  {:else}
    <div class="flex size-full flex-col justify-between gap-2 bg-accent p-[10%] text-on-accent" aria-hidden="true">
      <span class="line-clamp-5 font-serif text-base leading-snug font-semibold">{book.title}</span>
      <span class="line-clamp-2 text-xs">{book.author}</span>
    </div>
  {/if}
</div>
