import type { SiteData } from "@mifanwy/starter-sections"

export default defineEventHandler(async () => ({ site: (await useStore().site()) as SiteData | null }))
