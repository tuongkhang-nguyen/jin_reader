import { db } from '../db'
import { createMatcher, htmlToText, type SearchHit } from './search-core'

export interface SearchRequest {
  bookId: string
  query: string
  chapters: number
}

export interface SearchUpdate {
  hits: SearchHit[]
  done: boolean
  /** Dừng vì đã có quá nhiều kết quả. */
  capped: boolean
}

const BATCH = 100
const LIMIT = 500
const post = self.postMessage as (message: SearchUpdate) => void

self.onmessage = async ({ data }: MessageEvent<SearchRequest>) => {
  const match = createMatcher(data.query)
  let found = 0
  for (let from = 0; from < data.chapters && found < LIMIT; from += BATCH) {
    const rows = await db.chapters
      .where('[bookId+index]')
      .between([data.bookId, from], [data.bookId, from + BATCH])
      .toArray()
    const hits: SearchHit[] = []
    for (const row of rows) {
      if (found + hits.length >= LIMIT) break
      hits.push(...match(htmlToText(row.html), row.index, LIMIT - found - hits.length))
    }
    found += hits.length
    post({ hits, done: false, capped: false })
  }
  post({ hits: [], done: true, capped: found >= LIMIT })
}
