/**
 * KorvaTTS: giọng AI huấn luyện riêng cho tiếng Việt, chạy ngay trên máy (giấy phép Apache-2.0).
 * https://huggingface.co/dogenthq/KorvaTTS
 */
const REVISION = 'e5c8c218e93c1d8daa53bfe0e62b8fbc5a5e991d'
const BASE = `https://huggingface.co/dogenthq/KorvaTTS/resolve/${REVISION}/`
/** Đổi phiên bản model thì đổi cả tên kho, để máy đã tải không trộn file cũ với file mới. */
export const STORE = 'jin-voice-1'

/** Đường dẫn, dung lượng và mã SHA-256. File tải về không khớp thì bị bỏ. */
export const FILES: readonly (readonly [path: string, size: number, sha256: string])[] = [
  ['onnx/duration_predictor.onnx', 3573391, 'c59dd540d003e781f55efc3f39807ad9939164a34dbc74eb05f39ab41b4632d7'],
  ['onnx/text_encoder.onnx', 35678255, '4522eea5c39f68c101f27fc14758cc65311a4abfc64500ddf32e6d582de5daab'],
  ['onnx/vector_estimator.onnx', 256700640, 'f7a5abb7feca5e657977781953cd30997869eb54363bdcc729e848b4c7ca2702'],
  ['onnx/vocoder.onnx', 101426104, '7d305c4cc06e9cd2ac47834d90e9b97b69df316cbda75682dd0f4c17d289324f'],
  ['onnx/unicode_indexer.json', 277676, '9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f'],
  ['voice_styles/bao_kim.json', 271241, '89cd8c7d9c834118b523d04ba8d556e7664fc9c3fc7fd5247194355d2561234b'],
  ['voice_styles/gia_bao.json', 271907, 'c6e04d3219695fd0f76ad7602c572c0a10d2d4750237e46ec68b57befc3d1e74'],
  ['voice_styles/hoang_nam.json', 271277, 'e18fbef2e3b85ca3a883c019031dcb135f3d52f75a75678d95d677b05e61c77a'],
  ['voice_styles/huu_dat.json', 271469, '508256f14e4bd71971ba2dcde1f0c828b12ad50b1852f43f6f758728a643c112'],
  ['voice_styles/khanh_vy.json', 270909, '8fae3454ffb773fc0cbcdbe75625c4f2779b9a657d485416835287a95b673e8e'],
  ['voice_styles/ngoc_huyen.json', 273504, '9acca9036984db64c5dc72d79e5ec685354bd6f9676827c9e5839c72e2c1adeb'],
  ['voice_styles/phuong_linh.json', 271332, 'a79ea59ad370023e34f24da9e4feafb748262e0800d070f8d84f7776beef7dbb'],
  ['voice_styles/quang_huy.json', 271867, 'f58c5ad23292b04f5d3dc4588babcd45d5e4e095e5f02fc10891764618c3f163'],
  ['voice_styles/quynh_nhu.json', 271427, '3f41b6c46dd0f480989fce0a1060143310ebbc0c19e56e1dc2ccbafbf8ff973e'],
  ['voice_styles/thanh_phong.json', 270538, 'a41e410887d029480f36c154a11e0df951f621e0d6bc7efaffe923aecc105ec9'],
]
export const TOTAL_SIZE = FILES.reduce((sum, [, size]) => sum + size, 0)
export const urlOf = (path: string) => BASE + path

export const AI_VOICES = [
  { id: 'huu_dat', name: 'Hữu Đạt', gender: 'm' },
  { id: 'quang_huy', name: 'Quang Huy', gender: 'm' },
  { id: 'hoang_nam', name: 'Hoàng Nam', gender: 'm' },
  { id: 'thanh_phong', name: 'Thanh Phong', gender: 'm' },
  { id: 'gia_bao', name: 'Gia Bảo', gender: 'm' },
  { id: 'khanh_vy', name: 'Khánh Vy', gender: 'f' },
  { id: 'bao_kim', name: 'Bảo Kim', gender: 'f' },
  { id: 'phuong_linh', name: 'Phương Linh', gender: 'f' },
  { id: 'ngoc_huyen', name: 'Ngọc Huyền', gender: 'f' },
  { id: 'quynh_nhu', name: 'Quỳnh Như', gender: 'f' },
] as const

/** Số mẫu âm thanh mỗi giây. */
export const SAMPLE_RATE = 44_100

export type EngineRequest =
  | { type: 'download' }
  | { type: 'load' }
  | { type: 'say'; id: number; text: string; voice: string; speed: number }
  | { type: 'cancel'; id: number }
export type EngineReply =
  | { type: 'progress'; done: number }
  | { type: 'downloaded' }
  | { type: 'loaded' }
  | { type: 'audio'; id: number; samples: Int16Array<ArrayBuffer> }
  | { type: 'cancelled'; id: number }
  | { type: 'failed'; id?: number; message: string }
