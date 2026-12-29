import { unzipSync } from 'fflate'
import { EpubError, type EpubFiles } from './types'

const SKIP = /\.(ttf|otf|woff2?|mp3|m4a|mp4|ogg|webm|js)$/i
const MAX_UNPACKED = 1024 ** 3

export function unzipEpub(data: Uint8Array): EpubFiles {
  if (data[0] !== 0x50 || data[1] !== 0x4b) {
    throw new EpubError('File này không phải epub hợp lệ.')
  }
  let total = 0
  try {
    return unzipSync(data, {
      filter: (file) => {
        if (file.name.endsWith('/') || SKIP.test(file.name)) return false
        total += file.originalSize
        if (total > MAX_UNPACKED) throw new EpubError('File epub quá lớn để mở.')
        return true
      },
    })
  } catch (error) {
    if (error instanceof EpubError) throw error
    throw new EpubError('File epub bị hỏng, không giải nén được.')
  }
}
