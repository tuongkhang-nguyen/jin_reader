import { unzipEpub } from './unzip'

const post = self.postMessage as (message: unknown, transfer?: Transferable[]) => void

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  try {
    const files = unzipEpub(new Uint8Array(event.data))
    const buffers = new Set(Object.values(files).map((file) => file.buffer as ArrayBuffer))
    post({ files }, [...buffers])
  } catch (error) {
    post({ error: (error as Error).message })
  }
}
