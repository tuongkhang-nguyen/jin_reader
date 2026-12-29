import { defineConfig } from '@playwright/test'

// SKIP_BUILD=1 để dùng lại dist/ có sẵn khi chỉ sửa test.
const build = process.env.SKIP_BUILD ? '' : 'npm run build && '

// SKIP_SYNC=1 để khỏi bật máy chủ đồng bộ khi chỉ chạy các test khác.
const sync = !process.env.SKIP_SYNC

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 2, // Mỗi luồng là một Chrome; nhiều hơn thì máy 8 GB RAM bị nghẽn và chạy chậm đi.
  timeout: 40_000,
  // Dùng Chrome có sẵn trên máy, không phải tải thêm trình duyệt.
  use: {
    baseURL: 'http://localhost:4179',
    channel: 'chrome',
    viewport: { width: 1100, height: 800 },
    locale: 'vi-VN',
    // Nhiều Chrome cùng tranh GPU sẽ tụt còn 1 khung hình/giây, làm test báo lỗi giả.
    launchOptions: { args: ['--disable-gpu'] },
  },
  // Playwright bật lần lượt, nên máy chủ thứ hai dùng được dist/ vừa build.
  webServer: [
    {
      command: `${build}npx vite preview --bypass-lock --port 4179 --strictPort`,
      url: 'http://localhost:4179',
      reuseExistingServer: false,
      timeout: 180_000,
    },
    ...(sync ? [{
      // Máy chủ đồng bộ thật chạy trên máy, dữ liệu để trong thư mục tạm và xóa trước mỗi lần chạy.
      command:
        'node -e "fs.rmSync(\'test-results/.sync\',{recursive:true,force:true})" && npx wrangler dev --port 4189 --persist-to test-results/.sync --var "SYNC_SECRET:mật khẩu thử nghiệm 123" --show-interactive-dev-session=false',
      url: 'http://localhost:4189',
      reuseExistingServer: false,
      timeout: 120_000,
      env: { WRANGLER_SEND_METRICS: 'false', CI: '1' },
    }] : []),
  ],
})
