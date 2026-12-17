import { defineConfig, type Plugin } from "vite"
import { mockApi } from "./src/dev/mock.ts"

/** Serves a fake API in `--mode mock`, so the app runs and can be screenshot without Phoenix. */
const mock = (): Plugin => ({
  name: "gfh-mock-api",
  configureServer: (server) => {
    server.middlewares.use(mockApi())
  },
  configurePreviewServer: (server) => {
    server.middlewares.use(mockApi())
  }
})

export default defineConfig(({ mode }) => ({
  base: "/",
  plugins: mode === "mock" ? [mock()] : [],
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: mode === "mock" ? {} : {
      "/api": { target: process.env["PHOENIX_URL"] ?? "http://localhost:4000", changeOrigin: false },
      "/auth": { target: process.env["PHOENIX_URL"] ?? "http://localhost:4000", changeOrigin: false }
    }
  },
  preview: { host: "0.0.0.0", port: 4173 },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", sourcemap: true, chunkSizeWarningLimit: 800 }
}))
