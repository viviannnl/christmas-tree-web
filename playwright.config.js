// Playwright E2E 配置：自动开本地服务器（8123 端口，避免和你手动开的 8000 冲突）→ 启动 Chromium → 跑测试 → 关服务器。
// 用 Chromium 的「假摄像头」（会自动允许权限，画面是测试图案），不会用到你真实的摄像头。
import { defineConfig } from '@playwright/test';

const PORT = 8123;
const stability = !!process.env.STABILITY;

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: /.*\.spec\.js$/,
  testIgnore: stability ? [] : ['**/stability.spec.js'],
  outputDir: 'test-results/playwright', // Playwright 启动时会清空这个目录，所以不能和单元测试的结果放在一起
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,            // WebGL 很吃 GPU，串行跑，帧率数据更可靠
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: stability ? 'test-results/stability-e2e.json' : 'test-results/e2e.json' }]],
  globalSetup: './tests/e2e/helpers/global-setup.js',
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: 'chromium',
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--enable-webgl',
        '--use-gl=angle',
        '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required'
      ]
    }
  },
  webServer: {
    command: `python3 -m http.server ${PORT}`,
    url: `http://localhost:${PORT}/index.html`,
    reuseExistingServer: false,
    timeout: 20_000,
    stdout: 'ignore',
    stderr: 'ignore'
  }
});
