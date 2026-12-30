import tailwindcss from "@tailwindcss/vite"
import { locale } from "./app/config.ts"

export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devtools: { enabled: false },
  telemetry: false,
  css: ["~/assets/style.css"],
  app: { head: { htmlAttrs: { lang: locale }, link: [{ rel: "icon", type: "image/svg+xml", href: "/icon.svg" }] } },
  build: { transpile: ["@mifanwy/client", "@mifanwy/commerce", "@mifanwy/starter-sections"] },
  vite: { plugins: [tailwindcss()] },
  // Each one can be set in .env. The names are in .env.example.
  runtimeConfig: {
    apiUrl: "http://localhost:4000",
    storefrontKey: "",
    siteUrl: "http://localhost:3000",
    adminOrigins: "http://localhost:4000,http://localhost:5173",
    public: { apiUrl: "http://localhost:4000" },
  },
})
