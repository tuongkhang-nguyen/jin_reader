/**
 * Máy chủ đồng bộ cho một người dùng, chạy trên Cloudflare Workers.
 * D1 giữ tiến độ, ghi chú, thống kê; KV giữ file epub. App tĩnh cũng được phục vụ từ đây.
 */
interface Env {
  DB: D1Database
  FILES: KVNamespace
  ASSETS: Fetcher
  SYNC_SECRET?: string
}

interface Change {
  kind: string
  id: string
  at: number
  data: unknown
}

interface Row {
  kind: string
  id: string
  at: number
  data: string | null
  seq: number
}

const KINDS = new Set(['book', 'progress', 'bookmark', 'highlight', 'day', 'cast', 'script', 'aicast'])
const MAX_CHANGES = 200
const MAX_DATA = 64 * 1024
const MAX_BODY = 8 * 1024 * 1024
const MAX_FILE = 25 * 1024 * 1024
const PAGE = 500
const MIN_SECRET = 16

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'x-jin-sync': '1', 'cache-control': 'no-store' } })

const digest = (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

async function authorized(request: Request, secret: string): Promise<boolean> {
  const header = request.headers.get('authorization') ?? ''
  let given = ''
  try {
    given = decodeURIComponent(header.replace(/^Bearer /, ''))
  } catch {
    return false
  }
  // So sánh trên bản băm cùng độ dài, thời gian không phụ thuộc số ký tự đúng.
  return crypto.subtle.timingSafeEqual(await digest(given), await digest(secret))
}

let ready: Promise<unknown> | undefined

const prepare = (db: D1Database) =>
  (ready ??= db
    .batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS records (
          kind TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, data TEXT, seq INTEGER NOT NULL,
          PRIMARY KEY (kind, id)
        )`,
      ),
      db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS records_seq ON records (seq)'),
    ])
    .catch((error: unknown) => {
      ready = undefined
      throw error
    }))

function readChanges(input: unknown): Change[] | undefined {
  if (!Array.isArray(input) || input.length > MAX_CHANGES) return
  const now = Date.now()
  const changes: Change[] = []
  for (const item of input as Partial<Change>[]) {
    if (!item || !KINDS.has(item.kind ?? '') || typeof item.id !== 'string' || !/^[\w-]{1,200}$/.test(item.id)) return
    if (typeof item.at !== 'number' || !Number.isFinite(item.at)) return
    // Máy có đồng hồ chạy nhanh không được "thắng" mãi các máy khác.
    changes.push({ kind: item.kind!, id: item.id, at: Math.min(Math.round(item.at), now), data: item.data ?? null })
  }
  return changes
}

async function handleSync(request: Request, env: Env): Promise<Response> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return reply({ error: 'too large' }, 413)
  const body = (await request.json().catch(() => null)) as { since?: unknown; changes?: unknown } | null
  const changes = readChanges(body?.changes)
  const since = body?.since
  if (!changes || typeof since !== 'number' || !Number.isFinite(since)) return reply({ error: 'bad request' }, 400)

  await prepare(env.DB)
  const save = env.DB.prepare(
    `INSERT INTO records (kind, id, at, data, seq)
     VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
     ON CONFLICT (kind, id) DO UPDATE SET at = excluded.at, data = excluded.data, seq = excluded.seq
     WHERE excluded.at > records.at`,
  )
  const statements: D1PreparedStatement[] = []
  const removed: string[] = []
  for (const { kind, id, at, data } of changes) {
    const json = data === null ? null : JSON.stringify(data)
    if (json && json.length > MAX_DATA) return reply({ error: 'record too large' }, 413)
    statements.push(save.bind(kind, id, at, json))
    if (kind === 'book' && json === null) removed.push(id)
  }
  const results = statements.length ? await env.DB.batch(statements) : []
  // Chỉ xóa file khi lệnh xóa thực sự thắng, không phải lệnh cũ đến muộn.
  for (const [index, change] of changes.entries()) {
    if (removed.includes(change.id) && change.kind === 'book' && results[index]?.meta.changes) await env.FILES.delete(change.id)
  }

  const { results: rows } = await env.DB.prepare('SELECT kind, id, at, data, seq FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2')
    .bind(since, PAGE)
    .all<Row>()
  return reply({
    changes: rows.map(({ kind, id, at, data }) => ({ kind, id, at, data: data === null ? null : JSON.parse(data) })),
    seq: rows.at(-1)?.seq ?? since,
    more: rows.length === PAGE,
  })
}

async function handleFile(request: Request, env: Env, id: string): Promise<Response> {
  if (request.method === 'PUT') {
    const size = Number(request.headers.get('content-length'))
    if (!request.body || !size || size > MAX_FILE) return reply({ error: 'bad size' }, 413)
    await env.FILES.put(id, request.body)
    return reply({ ok: true })
  }
  if (request.method !== 'GET') return reply({ error: 'method not allowed' }, 405)
  const file = await env.FILES.get(id, 'stream')
  if (!file) return reply({ error: 'not found' }, 404)
  return new Response(file, {
    headers: { 'content-type': 'application/octet-stream', 'x-jin-sync': '1', 'cache-control': 'no-store' },
  })
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (!env.SYNC_SECRET || env.SYNC_SECRET.length < MIN_SECRET) return reply({ error: 'SYNC_SECRET missing or too short' }, 503)
    if (!(await authorized(request, env.SYNC_SECRET))) return reply({ error: 'unauthorized' }, 401)

    if (pathname === '/api/check' && request.method === 'GET') return reply({ ok: true })
    if (pathname === '/api/sync' && request.method === 'POST') return handleSync(request, env)
    const file = /^\/api\/files\/([\w-]{1,200})$/.exec(pathname)
    if (file) return handleFile(request, env, file[1]!)
    return reply({ error: 'not found' }, 404)
  },
} satisfies ExportedHandler<Env>
