import { type Block, blankSettings, type BlockType, type Section, type SectionType } from "@mifanwy/commerce/sections"
import { computed, shallowRef } from "vue"

/** Everything the customizer edits: one page and the store-wide settings. */
export type Doc = { title: string; description: string; sections: Section[]; site: Section | null }

const freshId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`

export const newBlock = (type: BlockType): Block => ({ id: freshId("blk"), type: type.type, settings: blankSettings(type.fields) })
export const newSection = (type: SectionType): Section => ({
  id: freshId("sec"), type: type.type, settings: blankSettings(type.fields),
  blocks: (type.starts_with ?? []).flatMap((name) => {
    const block = type.blocks?.find((b) => b.type === name)
    return block ? [newBlock(block)] : []
  }),
})
export const copyBlock = (block: Block): Block => ({ ...structuredClone(block), id: freshId("blk") })
export const copySection = (section: Section): Section => ({ ...structuredClone(section), id: freshId("sec"), blocks: section.blocks.map(copyBlock) })

export function moved<T>(list: T[], from: number, to: number) {
  if (from < 0 || to < 0 || to >= list.length) return list
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
/** Puts an item after the one with this id, or at the end. */
export function insertAfter<T extends { id: string }>(list: T[], id: string | undefined, item: T) {
  const at = list.findIndex((x) => x.id === id)
  return at < 0 ? [...list, item] : list.toSpliced(at + 1, 0, item)
}

type History = { past: Doc[]; now: Doc; future: Doc[]; key: string | null; at: number }

/** The document with undo. Quick edits with the same key, such as typing in one box, undo together. */
export function useHistory(start: Doc) {
  const h = shallowRef<History>({ past: [], now: start, future: [], key: null, at: 0 })
  return {
    doc: computed(() => h.value.now),
    canUndo: computed(() => h.value.past.length > 0),
    canRedo: computed(() => h.value.future.length > 0),
    /** `change` returns a new document and leaves the old one as it is. */
    edit(change: (doc: Doc) => Doc, key: string | null = null) {
      const { past, now: old, key: lastKey, at } = h.value
      const now = change(old)
      if (now === old) return
      const joins = key !== null && key === lastKey && Date.now() - at < 1500
      h.value = { past: joins ? past : [...past.slice(-99), old], now, future: [], key, at: Date.now() }
    },
    undo() {
      const { past, now, future } = h.value
      if (past.length) h.value = { past: past.slice(0, -1), now: past.at(-1)!, future: [now, ...future], key: null, at: 0 }
    },
    redo() {
      const { past, now, future } = h.value
      if (future.length) h.value = { past: [...past, now], now: future[0]!, future: future.slice(1), key: null, at: 0 }
    },
  }
}
