import { CommerceError, type Kernel, newId, notFound } from "@mifanwy/framework"
import { asc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { pages, site } from "./schema.ts"
import { type Block, type Field, type Fields, type PageContent, type Section, type SectionType, withDefaults } from "./sections.ts"

/** A path inside the store or a full web address. Refuses `javascript:` and similar. */
const Link = z.string().max(500).regex(/^(\/(?![/\\])|https?:\/\/)/, "Start with / or https://")

function fieldSchema(field: Field): z.ZodType {
  switch (field.type) {
    case "text":
    case "long_text": {
      const text = z.string().trim().max(field.max ?? (field.type === "text" ? 300 : 20_000))
      return field.required ? text.min(1, "This is empty") : text.default(field.default ?? "")
    }
    case "link":
    case "image":
      return field.required ? Link : z.union([z.literal(""), Link], { error: "Start with / or https://" }).default("")
    case "color":
      return z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour such as #1a1a1a").default(field.default)
    case "number": {
      const number = z.number().min(field.min ?? -1e9).max(field.max ?? 1e9)
      return field.required ? number : number.nullable().default(field.default ?? null)
    }
    case "toggle":
      return z.boolean().default(field.default ?? false)
    case "choice":
      return z.enum(field.choices.map((c) => c.value) as [string, ...string[]]).default(field.default ?? field.choices[0]!.value)
    case "products":
      return z.array(z.string().max(200)).min(field.required ? 1 : 0).max(field.max ?? 24).default([])
  }
}

const Piece = z.object({
  id: z.string().max(60).optional(),
  type: z.string().max(60),
  settings: z.record(z.string(), z.unknown()).default({}),
})
export const SaveSection = Piece.extend({ blocks: z.array(Piece).max(100).default([]) })
type SectionInput = z.output<typeof SaveSection>

export const SavePage = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(300).default(""),
  sections: z.array(SaveSection).max(100),
})
export const Slug = z.string().max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes")

export class Content {
  #kernel: Kernel
  readonly #types = new Map<string, SectionType>()
  #site: SectionType | null = null
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  registerSection(definition: SectionType) {
    this.#types.set(definition.type, definition)
  }

  /** Settings for the whole store, such as its name, colours and menu. Shaped like one section. */
  defineSite(definition: SectionType) {
    this.#site = definition
  }

  definitions() {
    return { section_types: [...this.#types.values()], site_type: this.#site }
  }

  #settings(fields: Fields, settings: Record<string, unknown>, where: string) {
    const shape = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, fieldSchema(field)]))
    const result = z.object(shape).safeParse(settings)
    if (result.success) return result.data as Record<string, unknown>
    const issue = result.error.issues[0]!
    throw new CommerceError("invalid_section", `${where}, ${fields[String(issue.path[0])]?.label ?? "settings"}: ${issue.message}`)
  }

  #check(definition: SectionType, input: SectionInput, ids: Set<string>): Section {
    // Ids stay the same between saves, so the customizer can point at a section or block.
    const keepId = (id: string | undefined, prefix: string) => {
      const kept = id && !ids.has(id) ? id : newId(prefix)
      ids.add(kept)
      return kept
    }
    const counts = new Map<string, number>()
    if (input.blocks.length > (definition.max_blocks ?? 50)) {
      throw new CommerceError("too_many_blocks", `${definition.label} can hold ${definition.max_blocks ?? 50} blocks`)
    }
    const id = keepId(input.id, "sec")
    const settings = this.#settings(definition.fields, input.settings, definition.label)
    const blocks = input.blocks.map((block): Block => {
      const type = definition.blocks?.find((b) => b.type === block.type)
      if (!type) throw new CommerceError("unknown_block", `${definition.label} no longer has "${block.type}" blocks. Remove it to save.`)
      const count = (counts.get(type.type) ?? 0) + 1
      counts.set(type.type, count)
      if (type.max && count > type.max) {
        throw new CommerceError("too_many_blocks", `${definition.label} can hold ${type.max} ${type.label.toLowerCase()} block${type.max > 1 ? "s" : ""}`)
      }
      return {
        id: keepId(block.id, "blk"), type: block.type,
        settings: this.#settings(type.fields, block.settings, `${definition.label}, ${type.label}`),
      }
    })
    return { id, type: input.type, settings, blocks }
  }

  #checkAll(sections: SectionInput[]) {
    const ids = new Set<string>()
    return sections.map((section) => {
      const definition = this.#types.get(section.type)
      if (!definition) {
        throw new CommerceError("unknown_section", `This store no longer has "${section.type}" sections. Remove it to save.`)
      }
      return this.#check(definition, section, ids)
    })
  }

  /** Fits a published section to the current definitions: drops removed blocks and fills new settings. */
  #known(section: Section, definition: SectionType | null | undefined): Section[] {
    if (!definition) return []
    return [withDefaults({ ...section, blocks: section.blocks.filter((b) => definition.blocks?.some((t) => t.type === b.type)) }, definition)]
  }

  list() {
    return this.#kernel.db.select().from(pages).orderBy(asc(pages.slug))
  }

  async getForStaff(slug: string) {
    const [page] = await this.#kernel.db.select().from(pages).where(eq(pages.slug, slug))
    if (!page) throw notFound("Page")
    return page
  }

  /** What shoppers see, or the draft for someone who has the page's preview token. */
  async getForStore(slug: string, preview?: string) {
    const page = await this.getForStaff(slug)
    const content = preview !== undefined && preview === page.preview_token ? page.draft : page.published
    if (!content) throw notFound("Page")
    return { slug, ...content, sections: content.sections.flatMap((s) => this.#known(s, this.#types.get(s.type))) }
  }

  /** Saves the draft. Shoppers keep seeing the published version. */
  async save(slug: string, input: z.output<typeof SavePage>) {
    const draft: PageContent = { ...input, sections: this.#checkAll(input.sections) }
    const [page] = await this.#kernel.db
      .insert(pages)
      .values({ id: newId("page"), slug, draft, preview_token: newId("preview") })
      .onConflictDoUpdate({ target: pages.slug, set: { draft, updated_at: sql`now()` } })
      .returning()
    return page!
  }

  async setPublished(slug: string, published: boolean) {
    const page = await this.getForStaff(slug)
    if (published) this.#checkAll(page.draft.sections)
    const [saved] = await this.#kernel.db
      .update(pages)
      .set({ published: published ? sql`${pages.draft}` : null })
      .where(eq(pages.id, page.id))
      .returning()
    return saved!
  }

  async remove(slug: string) {
    const page = await this.getForStaff(slug)
    await this.#kernel.db.delete(pages).where(eq(pages.id, page.id))
  }

  async getSite() {
    const [row] = await this.#kernel.db.select().from(site)
    return { draft: row?.draft ?? null, published: row?.published ?? null }
  }

  async getSiteForStore() {
    const { published } = await this.getSite()
    return published ? (this.#known(published, this.#site)[0] ?? null) : null
  }

  async saveSite(input: SectionInput) {
    if (!this.#site) throw new CommerceError("no_site_settings", "This store has no store-wide settings")
    const draft = this.#check(this.#site, { ...input, type: this.#site.type }, new Set())
    const [row] = await this.#kernel.db
      .insert(site).values({ id: "site", draft })
      .onConflictDoUpdate({ target: site.id, set: { draft } }).returning()
    return { draft: row!.draft, published: row!.published }
  }

  async publishSite() {
    const [row] = await this.#kernel.db.update(site).set({ published: sql`${site.draft}` }).returning()
    if (!row) throw notFound("Store settings")
    return { draft: row.draft, published: row.published }
  }
}
