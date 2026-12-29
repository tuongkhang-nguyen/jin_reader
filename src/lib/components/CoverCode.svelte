<script lang="ts">
  import { DISGUISES } from '../disguise.svelte'

  const CODE = `import { createHash, randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { config } from '../config'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'

interface RateLimitRule {
  windowMs: number
  max: number
  keyPrefix: string
}

const DEFAULT_RULE: RateLimitRule = {
  windowMs: 60_000,
  max: 120,
  keyPrefix: 'rl',
}

// Sliding window counter, shared across all gateway instances.
async function consume(key: string, rule: RateLimitRule) {
  const now = Date.now()
  const bucket = \`\${rule.keyPrefix}:\${key}\`
  const [, , count] = await redis
    .multi()
    .zremrangebyscore(bucket, 0, now - rule.windowMs)
    .zadd(bucket, now, \`\${now}:\${randomUUID()}\`)
    .zcard(bucket)
    .pexpire(bucket, rule.windowMs)
    .exec()
  return { allowed: Number(count) <= rule.max, remaining: Math.max(0, rule.max - Number(count)) }
}

function clientKey(request: FastifyRequest): string {
  const token = request.headers.authorization
  if (!token) return request.ip
  return createHash('sha256').update(token).digest('hex').slice(0, 24)
}

export async function rateLimit(app: FastifyInstance) {
  app.addHook('onRequest', async (request, reply) => {
    // TODO: move per-route overrides into the config service
    const rule = config.limits[request.routeOptions.url ?? ''] ?? DEFAULT_RULE
    const { allowed, remaining } = await consume(clientKey(request), rule)
    reply.header('x-ratelimit-remaining', remaining)
    if (allowed) return
    logger.warn({ ip: request.ip, url: request.url }, 'rate limit exceeded')
    return reply.code(429).send({ error: 'Too many requests' })
  })
}`

  const TOKEN =
    /(\/\/.*)|('[^']*'|`[^`]*`)|\b(import|from|type|interface|const|async|function|await|return|if|export|string|number)\b|\b(\d[\d_]*)\b|\b([A-Z][A-Za-z]+)\b|\b(\w+)(?=\()/g
  const KINDS = ['comment', 'string', 'keyword', 'digit', 'type', 'call']

  function paint(line: string) {
    const parts: { text: string; kind: string }[] = []
    let end = 0
    for (const match of line.matchAll(TOKEN)) {
      if (match.index > end) parts.push({ text: line.slice(end, match.index), kind: '' })
      parts.push({ text: match[0], kind: KINDS[match.slice(1).findIndex((group) => group !== undefined)] ?? '' })
      end = match.index + match[0].length
    }
    parts.push({ text: line.slice(end), kind: '' })
    return parts
  }
  const code = CODE.split('\n').map(paint)

  const pick = <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)]!
  const between = (min: number, max: number) => min + Math.floor(Math.random() * (max - min))
  /** Phương thức, đường dẫn và mã trả về phải hợp nhau, nếu không người trong nghề nhìn là biết giả. */
  const ROUTES: [string, string, number[], number, number][] = [
    ['GET ', '/healthz', [200], 1, 5],
    ['GET ', '/v1/orders?status=open', [200, 200, 304], 18, 120],
    ['GET ', '/v1/orders/84213', [200, 200, 404], 9, 60],
    ['POST', '/v1/orders', [201, 201, 422], 45, 210],
    ['PUT ', '/v1/orders/84197', [200, 204], 30, 140],
    ['GET ', '/v1/users/me', [200, 200, 401], 5, 30],
    ['GET ', '/v1/products?page=2', [200, 304], 14, 90],
    ['POST', '/v1/payments', [202, 202, 409], 80, 420],
    ['GET ', '/v1/reports/daily', [200], 120, 640],
  ]
  function entry(at = new Date()) {
    const time = at.toLocaleTimeString('en-GB')
    const roll = Math.random()
    if (roll < 0.06) return { level: 'warn', text: `${time} WARN  upstream inventory-service slow response ${between(800, 2100)}ms, retry 1/3` }
    if (roll < 0.16) return { level: 'info', text: `${time} INFO  cache refreshed keys=${between(120, 900)} took=${between(8, 60)}ms` }
    const [method, url, codes, min, max] = pick(ROUTES)
    return { level: 'info', text: `${time} INFO  ${method} ${url} ${pick(codes)} ${between(min, max)}ms` }
  }

  // Log chạy tiếp như máy chủ thật. Component chỉ tồn tại khi đang che nên không tốn gì lúc đọc.
  let id = 0
  let log = $state.raw(Array.from({ length: 14 }, (_, i) => ({ id: id++, ...entry(new Date(Date.now() - (14 - i) * 1300)) })))
  $effect(() => {
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(() => {
        log = [...log.slice(-40), { id: id++, ...entry() }]
        next()
      }, between(250, 1900))
    }
    next()
    return () => clearTimeout(timer)
  })
</script>

<div class="ide">
  <p class="menu">{#each DISGUISES.code.menu as item (item)}<span>{item}</span>{/each}</p>
  <div class="files">
    {#each DISGUISES.code.files ?? [] as file (file)}<p>{file}</p>{/each}
  </div>
  <div class="editor">
    <p class="tabs"><span class="on">rate-limit.ts</span><span>server.ts</span><span>config.ts</span></p>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="code" tabindex="0">
      {#each code as line, i (i)}
        <p class={{ now: i === 13 }}><b>{i + 1}</b>{#each line as part}<span class={part.kind}>{part.text}</span>{/each}</p>
      {/each}
    </div>
    <div class="terminal">
      <p class="tabs"><span>Problems</span><span>Output</span><span class="on">Terminal</span></p>
      <div class="log">
        {#each log as line (line.id)}<p class={line.level}>{line.text}</p>{/each}
      </div>
    </div>
  </div>
  <p class="status"><span>main*</span><span>0 errors</span><span>2 warnings</span><span class="end">Ln 14, Col 20</span><span>Spaces: 2</span><span>UTF-8</span><span>TypeScript</span></p>
</div>

<style>
  .ide {
    display: grid;
    grid-template: 34px minmax(0, 1fr) 24px / 14rem minmax(0, 1fr);
    height: 100%;
    padding-block: env(safe-area-inset-top) env(safe-area-inset-bottom);
    background: #1e2228;
    color: #cdd2da;
    color-scheme: dark;
    font: 13px/1.55 'Cascadia Code', Consolas, 'Roboto Mono', monospace;
  }
  p {
    margin: 0;
    white-space: pre;
  }
  .menu,
  .status {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 18px;
    overflow: hidden;
    padding: 0 14px;
    background: #181b20;
    font-family: 'Segoe UI', Roboto, Arial, sans-serif;
  }
  .status {
    background: #25405e;
    font-size: 12px;
  }
  .end {
    margin-left: auto;
  }
  .files {
    overflow: hidden;
    padding: 10px 0;
    background: #181b20;
    border-right: 1px solid #2f353f;
    color: #9aa3b0;
    line-height: 24px;
  }
  .files p {
    padding: 0 14px;
  }
  .editor {
    display: grid;
    grid-template-rows: 34px minmax(0, 1fr) minmax(0, 38%);
    min-width: 0;
  }
  .tabs {
    display: flex;
    background: #181b20;
    color: #8f98a6;
    line-height: 34px;
    overflow: hidden;
  }
  .tabs span {
    padding: 0 16px;
  }
  .tabs .on {
    background: #1e2228;
    color: #e4e7ec;
    box-shadow: inset 0 2px #6cb2f0;
  }
  .code {
    overflow: auto;
    padding: 8px 0;
    outline: none;
  }
  .code p {
    padding-right: 16px;
    min-width: max-content;
  }
  .code b {
    display: inline-block;
    width: 44px;
    margin-right: 18px;
    text-align: right;
    font-weight: 400;
    color: #5d6673;
  }
  .now {
    background: #282d35;
  }
  .comment {
    color: #7f8a78;
  }
  .string {
    color: #a5c98b;
  }
  .keyword {
    color: #c99bdd;
  }
  .digit {
    color: #dba56e;
  }
  .type {
    color: #e2c27d;
  }
  .call {
    color: #74b6ec;
  }
  .terminal {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-top: 1px solid #2f353f;
  }
  .terminal .tabs {
    flex: none;
    font-family: 'Segoe UI', Roboto, Arial, sans-serif;
  }
  .log {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: flex-end;
    min-height: 0;
    overflow: hidden;
    padding: 6px 16px;
  }
  .log p {
    flex: none;
  }
  .warn {
    color: #e2c27d;
  }
  @media (max-width: 48rem) {
    .ide {
      grid-template-columns: 0 minmax(0, 1fr);
    }
    .files {
      border: 0;
    }
  }
</style>
