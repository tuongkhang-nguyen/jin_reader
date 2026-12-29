import * as ort from 'onnxruntime-web/wasm'
import glue from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import binary from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { polish } from './audio'
import { FILES, SAMPLE_RATE, STORE, urlOf, type EngineReply, type EngineRequest } from './model'

/** Đo thật: 4 luồng đọc nhanh gấp 3 lần thời gian thực; 8 luồng trở lên lại nghẽn. */
const THREADS = 4
/** Số bước khử nhiễu. Nhiều hơn thì mịn hơn nhưng chậm theo đúng tỉ lệ. */
const STEPS = 8
/** Một khung ẩn ứng với 512 × 6 mẫu âm thanh và có 24 × 6 kênh. */
const FRAME = 512 * 6
const CHANNELS = 24 * 6

const post = (message: EngineReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer)

// ---------- Tải và giữ model ----------

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

async function download() {
  const store = await caches.open(STORE)
  let done = 0
  for (const [path, size, sha256] of FILES) {
    const url = urlOf(path)
    if (!(await store.match(url))) {
      const response = await fetch(url)
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
      const data = new Uint8Array(size)
      let at = 0
      for (let reader = response.body.getReader(); ; ) {
        const { done: finished, value } = await reader.read()
        if (finished) break
        if (at + value.length > size) throw new Error(`Sai dung lượng: ${path}`)
        data.set(value, at)
        at += value.length
        post({ type: 'progress', done: done + at })
      }
      if (at !== size || hex(await crypto.subtle.digest('SHA-256', data)) !== sha256) throw new Error(`File hỏng: ${path}`)
      await store.put(url, new Response(data, { headers: { 'content-length': String(size) } }))
    }
    done += size
    post({ type: 'progress', done })
  }
  // Giữ luôn phần chạy model, để nghe được khi không có mạng.
  if (!(await store.match(binary))) await store.add(binary)
}

async function read(path: string) {
  const response = await (await caches.open(STORE)).match(urlOf(path))
  if (!response) throw new Error(`Thiếu file ${path}`)
  return response
}

// ---------- Tạo tiếng ----------

interface Engine {
  duration: ort.InferenceSession
  encoder: ort.InferenceSession
  estimator: ort.InferenceSession
  vocoder: ort.InferenceSession
  letters: number[]
}

async function load(): Promise<Engine> {
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(THREADS, navigator.hardwareConcurrency || 1) : 1
  ort.env.wasm.wasmPaths = { mjs: new URL(glue, self.location.href).href }
  // Bản app mới có thể kèm phần chạy model mới, chưa có trong kho.
  const store = await caches.open(STORE)
  if (!(await store.match(binary))) await store.add(binary)
  ort.env.wasm.wasmBinary = await (await store.match(binary))!.arrayBuffer()
  const open = async (name: string) =>
    ort.InferenceSession.create(new Uint8Array(await (await read(`onnx/${name}.onnx`)).arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  return {
    duration: await open('duration_predictor'),
    encoder: await open('text_encoder'),
    estimator: await open('vector_estimator'),
    vocoder: await open('vocoder'),
    letters: (await (await read('onnx/unicode_indexer.json')).json()) as number[],
  }
}
let engine: Promise<Engine> | undefined
const ready = () => (engine ??= load())

interface Style {
  sound: ort.Tensor
  pace: ort.Tensor
}
const styles = new Map<string, Promise<Style>>()
async function readStyle(voice: string): Promise<Style> {
  const raw = (await (await read(`voice_styles/${voice}.json`)).json()) as Record<'style_ttl' | 'style_dp', { data: unknown[]; dims: number[] }>
  const tensor = ({ data, dims }: { data: unknown[]; dims: number[] }) => new ort.Tensor('float32', Float32Array.from(data.flat(Infinity) as number[]), dims)
  return { sound: tensor(raw.style_ttl), pace: tensor(raw.style_dp) }
}
function styleOf(voice: string) {
  let style = styles.get(voice)
  if (!style) styles.set(voice, (style = readStyle(voice)))
  return style
}

const floats = (data: Float32Array, dims: number[]) => new ort.Tensor('float32', data, dims)
const noise = (size: number) =>
  Float32Array.from({ length: size }, () => Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random()))

const cancelled = new Set<number>()
/** Nhường một nhịp để nhận lệnh hủy, vì lúc đang tính thì luồng này không nghe được gì. */
const breathe = () => new Promise((done) => setTimeout(done))

/** Dùng đúng những dấu câu mà model đã học, và luôn kết câu bằng một dấu. */
function tidy(text: string) {
  const plain = text.normalize('NFKD').replace(/[“”„«»「」『』]/g, '"').replace(/[‘’´`]/g, "'").replace(/[‑–—―]/g, '-').replace(/[[\]|/#_~*]/g, ' ').replace(/\s+/g, ' ').trim()
  return /[.!?;:,'")}]$/.test(plain) ? plain : `${plain}.`
}

async function say({ id, text, voice, speed }: Extract<EngineRequest, { type: 'say' }>) {
  const { duration, encoder, estimator, vocoder, letters } = await ready()
  const style = await styleOf(voice)
  // Bảng chữ của model tách dấu ra khỏi chữ cái. Ký tự lạ thì bỏ qua.
  const ids = [...`<vi>${tidy(text)}</vi>`].map((letter) => letters[letter.codePointAt(0)!] ?? -1).filter((code) => code >= 0)
  const text_ids = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length])
  const text_mask = floats(new Float32Array(ids.length).fill(1), [1, 1, ids.length])
  const seconds = ((await duration.run({ text_ids, style_dp: style.pace, text_mask })).duration!.data[0] as number) / speed
  const text_emb = (await encoder.run({ text_ids, style_ttl: style.sound, text_mask })).text_emb!
  const length = Math.max(1, Math.ceil((seconds * SAMPLE_RATE) / FRAME))
  const dims = [1, CHANNELS, length]
  const latent_mask = floats(new Float32Array(length).fill(1), [1, 1, length])
  let latent = floats(noise(CHANNELS * length), dims)
  for (let step = 0; step < STEPS; step++) {
    await breathe()
    if (cancelled.delete(id)) return post({ type: 'cancelled', id })
    const result = await estimator.run({
      noisy_latent: latent, text_emb, style_ttl: style.sound, latent_mask, text_mask,
      current_step: floats(new Float32Array([step]), [1]), total_step: floats(new Float32Array([STEPS]), [1]),
    })
    latent = result.denoised_latent as ort.TypedTensor<'float32'>
  }
  const wave = (await vocoder.run({ latent })).wav_tts!.data as Float32Array
  const samples = polish(wave.subarray(0, Math.floor(seconds * SAMPLE_RATE)))
  cancelled.delete(id)
  post({ type: 'audio', id, samples }, [samples.buffer])
}

// Mỗi lúc chỉ làm một việc, vì model không chạy song song được.
let queue = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<EngineRequest>) => {
  if (data.type === 'cancel') return void cancelled.add(data.id)
  queue = queue.then(async () => {
    try {
      if (data.type === 'download') {
        await download()
        post({ type: 'downloaded' })
      } else if (data.type === 'load') {
        await ready()
        post({ type: 'loaded' })
      } else await say(data)
    } catch (error) {
      post({ type: 'failed', ...(data.type === 'say' ? { id: data.id } : {}), message: error instanceof Error ? error.message : String(error) })
    }
  })
}
