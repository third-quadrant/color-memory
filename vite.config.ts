import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// 미리보기는 샌드박스 밖에서 열린다: 0.0.0.0 에 붙고 모든 호스트를 받는다.
// /api 는 같은 샌드박스의 wrangler dev(8787)로 넘긴다. 배포 뒤에는 같은 Worker 가 받는다.
export default defineConfig(({ mode }) => ({
  base: mode === "github-pages" ? "/color-memory/" : "/",
  plugins: [react(), tailwindcss(), {
    name: "public-link-preview",
    transformIndexHtml() {
      const url = mode === "github-pages" ? "https://third-quadrant.github.io/color-memory/"
        : mode === "production" ? "https://color.baze.cloud/" : undefined;
      if (!url) return;
      return [
        { tag: "meta", attrs: { property: "og:url", content: url } },
        { tag: "meta", attrs: { property: "og:image", content: `${url}og.png` } },
        { tag: "meta", attrs: { property: "og:image:width", content: "800" } },
        { tag: "meta", attrs: { property: "og:image:height", content: "400" } },
        { tag: "meta", attrs: { property: "og:image:alt", content: "색을 기억하다 게임의 제목과 색 견본" } },
        { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
      ];
    },
  }],
  server: { host: "0.0.0.0", port: 5173, allowedHosts: true, proxy: { "/api": "http://127.0.0.1:8787" } },
}));
