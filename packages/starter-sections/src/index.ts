/**
 * The sections of the starter store, as data. Their components are in
 * `apps/starter/src/sections`. To add one: define it here, then draw it there.
 */
import type {} from "@mifanwy/commerce"
import type { BlockType, Field, SectionOf, SectionType } from "@mifanwy/commerce/sections"
import type { CommerceModule } from "@mifanwy/framework"

const background = {
  type: "choice", label: "Background",
  choices: [{ value: "plain", label: "Plain" }, { value: "tint", label: "Light tint" }, { value: "accent", label: "Store colour" }],
} as const satisfies Field
const words = [
  { type: "heading", label: "Heading", fields: { text: { type: "text", label: "Heading", required: true, default: "New heading" } } },
  { type: "text", label: "Text", fields: { text: { type: "long_text", label: "Text", required: true, default: "Write something here." } } },
  {
    type: "button", label: "Button", max: 3,
    fields: {
      label: { type: "text", label: "Button text", required: true, max: 60, default: "Shop now" },
      link: { type: "link", label: "Link" },
      quiet: { type: "toggle", label: "Outline only" },
    },
  },
] as const satisfies BlockType[]

export const sections = [
  {
    type: "hero", label: "Banner", blocks: words, max_blocks: 8, starts_with: ["heading", "text", "button"],
    fields: {
      image: { type: "image", label: "Image" },
      layout: {
        type: "choice", label: "Layout",
        choices: [{ value: "beside", label: "Image beside the text" }, { value: "behind", label: "Image behind the text" }],
      },
      height: { type: "choice", label: "Height", default: "medium", choices: [{ value: "small", label: "Small" }, { value: "medium", label: "Medium" }, { value: "tall", label: "Tall" }] },
      background,
    },
  },
  {
    type: "rich_text", label: "Text", blocks: words, max_blocks: 20, starts_with: ["heading", "text"],
    fields: {
      align: { type: "choice", label: "Alignment", choices: [{ value: "left", label: "Left" }, { value: "center", label: "Centre" }] },
      background,
    },
  },
  {
    type: "image_text", label: "Image with text", blocks: words, max_blocks: 8, starts_with: ["heading", "text"],
    fields: {
      image: { type: "image", label: "Image" },
      alt: { type: "text", label: "Describe the image", hint: "Read aloud to people who cannot see it" },
      side: { type: "choice", label: "Image side", choices: [{ value: "left", label: "Left" }, { value: "right", label: "Right" }] },
      background,
    },
  },
  {
    type: "products", label: "Products",
    fields: {
      heading: { type: "text", label: "Heading", default: "Products" },
      products: { type: "products", label: "Products", hint: "Leave empty to show the newest products" },
      count: { type: "number", label: "How many to show when none are chosen", min: 1, max: 24, default: 4 },
      background,
    },
  },
  {
    type: "columns", label: "Columns", max_blocks: 12, starts_with: ["column", "column", "column"],
    fields: { heading: { type: "text", label: "Heading" }, background },
    blocks: [{
      type: "column", label: "Column",
      fields: {
        image: { type: "image", label: "Image" },
        title: { type: "text", label: "Title", default: "A good reason" },
        text: { type: "long_text", label: "Text", default: "Explain it in a sentence." },
      },
    }],
  },
  {
    type: "faq", label: "Questions", max_blocks: 40, starts_with: ["question", "question"],
    fields: { heading: { type: "text", label: "Heading", default: "Common questions" }, background },
    blocks: [{
      type: "question", label: "Question",
      fields: {
        question: { type: "text", label: "Question", required: true, default: "How long is delivery?" },
        answer: { type: "long_text", label: "Answer", required: true, default: "Write the answer here." },
      },
    }],
  },
] as const satisfies SectionType[]

export type SectionName = (typeof sections)[number]["type"]
/** What a section's component receives, such as `SectionData<"hero">`. */
export type SectionData<N extends SectionName> = SectionOf<Extract<(typeof sections)[number], { type: N }>>

export const site = {
  type: "site", label: "Store settings", max_blocks: 10,
  fields: {
    name: { type: "text", label: "Store name", required: true, max: 60, default: "Your store" },
    logo: { type: "image", label: "Logo", hint: "Shown in place of the name" },
    announcement: { type: "text", label: "Announcement bar", max: 160, hint: "Leave empty to hide the bar" },
    accent: { type: "color", label: "Store colour", hint: "For the bar at the top, coloured sections and text.", default: "#1b1f3b" },
    button: { type: "color", label: "Button colour", default: "#ffb020" },
    paper: { type: "color", label: "Page colour", default: "#fff7e8" },
    font: {
      type: "choice", label: "Font",
      choices: [{ value: "clean", label: "Clean" }, { value: "classic", label: "Classic, with serifs" }, { value: "friendly", label: "Friendly, rounded" }],
    },
    corners: { type: "choice", label: "Corners", choices: [{ value: "soft", label: "Soft" }, { value: "square", label: "Square" }, { value: "round", label: "Round" }] },
    footer: { type: "long_text", label: "Footer text", max: 500 },
  },
  blocks: [{
    type: "menu_link", label: "Menu link",
    fields: {
      label: { type: "text", label: "Text", required: true, max: 40, default: "Menu link" },
      link: { type: "link", label: "Link", required: true },
    },
  }],
} as const satisfies SectionType

export type SiteData = SectionOf<typeof site>

export function starterSections(): CommerceModule {
  return {
    name: "starter_sections",
    setup(kernel) {
      for (const section of sections) kernel.services.content.registerSection(section)
      kernel.services.content.defineSite(site)
    },
  }
}
