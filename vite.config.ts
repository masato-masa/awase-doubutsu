import { defineConfig } from 'vite';

// GitHub Pages のプロジェクトページは /awase-doubutsu/ 配下。本番ビルドだけベースパスを付ける。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/awase-doubutsu/' : '/',
}));
