/**
 * One component for each kind of section. The definitions, which decide what a seller can
 * edit, are in `packages/starter-sections`. TypeScript complains here until every
 * definition has a component.
 */
import type { SectionName } from "@mifanwy/starter-sections"
import type { Component } from "vue"
import Columns from "./Columns.vue"
import Faq from "./Faq.vue"
import Hero from "./Hero.vue"
import ImageText from "./ImageText.vue"
import Products from "./Products.vue"
import RichText from "./RichText.vue"

export const parts: Record<SectionName, Component> = {
  hero: Hero, rich_text: RichText, image_text: ImageText, products: Products, columns: Columns, faq: Faq,
}
