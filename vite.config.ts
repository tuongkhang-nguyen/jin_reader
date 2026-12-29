import { createHash } from 'node:crypto'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defaultClientConditions, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

/** Trình duyệt chỉ cho WebAssembly chạy nhiều luồng khi trang được cách ly. Thiếu hai dòng này thì giọng AI đọc không kịp. */
const ISOLATED = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

/** Áp dụng cho bản chạy thử và ghi ra dist/_headers cho Cloudflare Pages, Netlify. */
const HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' blob: data:",
    "style-src 'self' 'unsafe-inline'",
    // Địa chỉ ngoài: Gemini khi người đọc bật nhận diện bằng AI, và Hugging Face khi tải giọng AI. Không gửi nội dung truyện cho nơi thứ hai.
    "connect-src 'self' https://generativelanguage.googleapis.com https://huggingface.co https://*.hf.co",
    // Giọng AI chạy bằng WebAssembly và phát tiếng từ blob.
    "script-src 'self' 'wasm-unsafe-eval'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  ...ISOLATED,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

const hostingHeaders = (): Plugin => ({
  name: 'hosting-headers',
  // Bản offline lưu index.html kèm header, và chỉ tải lại khi nội dung file đổi.
  // Không có dấu này thì đổi header xong, máy đã cài app vẫn dùng header cũ mãi.
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { name: 'headers-version', content: createHash('sha256').update(JSON.stringify(HEADERS)).digest('hex').slice(0, 12) } },
  ],
  generateBundle() {
    const lines = Object.entries(HEADERS).map(([name, value]) => `  ${name}: ${value}`)
    const source = [
      '/*',
      ...lines,
      '/assets/*',
      '  Cache-Control: public, max-age=31536000, immutable',
      '/sw.js',
      '  Cache-Control: no-cache',
      '',
    ].join('\n')
    this.emitFile({ type: 'asset', fileName: '_headers', source })
  },
})

export default defineConfig({
  // Đường dẫn tương đối để đặt được ở thư mục con, ví dụ GitHub Pages.
  base: './',
  // Unit test không cần CSS và PWA, bỏ đi cho nhanh.
  plugins: process.env.VITEST ? [svelte()] : [
    svelte(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'icon-192.png'],
      manifest: {
        name: 'Jin Reader',
        short_name: 'Jin Reader',
        description: 'Đọc truyện chữ từ file epub, ngay trên máy bạn.',
        lang: 'vi',
        display: 'standalone',
        background_color: '#f7f8f6',
        theme_color: '#f7f8f6',
        file_handlers: [{ action: './', accept: { 'application/epub+zip': ['.epub'] } }],
        launch_handler: { client_mode: 'focus-existing' },
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Chỉ tải sẵn bộ chữ Latin và tiếng Việt; bộ chữ khác tải khi cần.
        globPatterns: ['**/*.{js,mjs,css,html,svg,png}', '**/*-{latin,latin-ext,vietnamese,extra}-*.woff2'],
      },
    }),
    hostingHeaders(),
  ],
  // Không nhúng font nhỏ dạng data: vào CSS, vì Content-Security-Policy ở trên sẽ chặn.
  build: { assetsInlineLimit: 0 },
  server: { headers: ISOLATED },
  preview: { headers: HEADERS },
  worker: { format: 'es' },
  // Bản không nhúng sẵn phần nạp, để app tự chỉ ra file .wasm và .mjs đã đóng gói.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  test: {
    environment: 'jsdom',
    // Dùng chung một jsdom cho mọi file, vì khởi tạo nó chiếm gần hết thời gian chạy.
    isolate: false,
    testTimeout: 20_000,
    maxWorkers: 1,
    include: ['tests/unit/**/*.test.ts'],
  },
})
