import { db } from '../db'
import { CastBuilder } from './dialogue'
import type { Cast } from './people'
import { textParagraphs } from './search-core'

export interface CastRequest {
  bookId: string
  chapters: number
}
export interface CastUpdate {
  /** Từ 0 đến 1. */
  progress: number
  cast?: Cast
}

const BATCH = 50
const post = self.postMessage as (message: CastUpdate) => void

self.onmessage = async ({ data: { bookId, chapters } }: MessageEvent<CastRequest>) => {
  const builder = new CastBuilder(chapters < 50 ? 1 : 6)
  const eachBatch = async (read: (paragraphs: string[]) => void, offset: number) => {
    for (let from = 0; from < chapters; from += BATCH) {
      const rows = await db.chapters.where('[bookId+index]').between([bookId, from], [bookId, from + BATCH]).toArray()
      for (const row of rows) read(textParagraphs(row.html))
      post({ progress: offset + Math.min(1, (from + BATCH) / chapters) / 2 })
    }
  }
  await eachBatch((paragraphs) => builder.readNames(paragraphs), 0)
  await eachBatch((paragraphs) => builder.readDialogue(paragraphs, chapters < 5), 0.5)
  post({ progress: 1, cast: builder.finish() })
}
