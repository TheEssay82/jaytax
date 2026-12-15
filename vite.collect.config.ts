// [인당] 결의서 보내기 수집 코드 — IBCENTER 화면에 불러가는 한 파일(dist/inbang/collect.js).
// 앱 빌드 뒤에 이어 만든다(emptyOutDir false — 앱 파일을 지우지 않는다). 이름에 해시를 붙이지 않는다:
// 책갈피 단추가 늘 같은 주소(/inbang/collect.js)를 부르기 때문이다(단추가 ?시각 을 붙여 캐시를 피한다).
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: 'dist/inbang',
    emptyOutDir: false,
    copyPublicDir: false,
    minify: true,
    lib: {
      entry: 'src/inbang/collect.ts',
      formats: ['iife'],
      name: 'inbangCollect',
      fileName: () => 'collect.js',
    },
  },
})
