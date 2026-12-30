/** Shared by the server, the admin and storefronts, so it must not import anything from Node. */

type Common = { label: string; hint?: string; required?: boolean }
/** One setting a seller can edit. The customizer draws the right input for each type. */
export type Field = Common &
  (
    | { type: "text" | "long_text"; max?: number; default?: string }
    | { type: "link" | "image" }
    /** Written as #rrggbb. */
    | { type: "color"; default: string }
    | { type: "number"; min?: number; max?: number; default?: number }
    | { type: "toggle"; default?: boolean }
    | { type: "choice"; choices: { value: string; label: string }[]; default?: string }
    /** Product handles. */
    | { type: "products"; max?: number }
  )
export type Fields = Record<string, Field>

/** A piece inside a section, such as a heading or a button. Sellers can add, move and remove them. */
export type BlockType = { type: string; label: string; fields: Fields; max?: number }

/**
 * A kind of section. A developer defines it once here and draws it once in the storefront.
 * After that, sellers use it on any page without code.
 */
export type SectionType = {
  type: string
  label: string
  fields: Fields
  blocks?: BlockType[]
  max_blocks?: number
  /** Blocks a new section starts with, by type. */
  starts_with?: string[]
}

export type Block = { id: string; type: string; settings: Record<string, unknown> }
export type Section = Block & { blocks: Block[] }
export type PageContent = { title: string; description: string; sections: Section[] }

export function blankSettings(fields: Fields): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, f]) => {
      if (f.type === "products") return [key, []]
      if (f.type === "toggle") return [key, f.default ?? false]
      if (f.type === "number") return [key, f.default ?? null]
      if (f.type === "choice") return [key, f.default ?? f.choices[0]!.value]
      return [key, ("default" in f && f.default) || ""]
    })
  )
}

/** Fills settings the section does not have yet, because the developer added them after it was saved. */
export function withDefaults(section: Section, type: SectionType): Section {
  return {
    ...section,
    settings: { ...blankSettings(type.fields), ...section.settings },
    blocks: section.blocks.map((block) => {
      const blockType = type.blocks?.find((t) => t.type === block.type)
      return blockType ? { ...block, settings: { ...blankSettings(blockType.fields), ...block.settings } } : block
    }),
  }
}

type ValueOf<F> =
  F extends { type: "number" } ? number | null
  : F extends { type: "toggle" } ? boolean
  : F extends { type: "products" } ? string[]
  : F extends { type: "choice"; choices: readonly { value: infer V }[] } ? V
  : string
type SettingsOf<F> = { [K in keyof F]: ValueOf<F[K]> }
type BlockOf<B> = B extends { type: infer T; fields: infer F } ? { id: string; type: T; settings: SettingsOf<F> } : never
/** The exact shape of a section, worked out from its definition. Storefront components use it for their props. */
export type SectionOf<S> = S extends { type: infer T; fields: infer F }
  ? { id: string; type: T; settings: SettingsOf<F>; blocks: S extends { blocks: readonly (infer B)[] } ? BlockOf<B>[] : [] }
  : never

function brightness(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** How well two colours stand apart, from 1 to 21. Normal text needs 4.5 and a button's shape needs 3. */
export function contrast(a: string, b: string) {
  const [dark, light] = [brightness(a), brightness(b)].sort((x, y) => x - y)
  return (light! + 0.05) / (dark! + 0.05)
}

/** The text colour for a background: `preferred` where that reads well, and otherwise near black or white. */
export function readableOn(background: string, preferred?: string) {
  if (preferred && contrast(background, preferred) >= 7) return preferred
  return brightness(background) > 0.179 ? "#1b1d1c" : "#ffffff"
}

/** Messages between the customizer and the store shown inside it. */
export type ToPreview = { source: "customizer"; page: PageContent; site: Section | null; selected: string | null }
export type FromPreview =
  | { source: "store-preview"; type: "ready" }
  | { source: "store-preview"; type: "select"; section: string; block?: string }
  | { source: "store-preview"; type: "move"; section: string; by: 1 | -1 }
  | { source: "store-preview"; type: "remove"; section: string }
