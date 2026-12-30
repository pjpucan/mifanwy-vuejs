import type { PageContent, Section, SectionType } from "@mifanwy/commerce/sections"

export type SavedPage = { slug: string; draft: PageContent; published: PageContent | null }
export type SavedSite = { draft: Section | null; published: Section | null }
export type Definitions = { section_types: SectionType[]; site_type: SectionType | null }
