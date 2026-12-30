<script setup lang="ts">
import { type Block, blankSettings, type FromPreview, type PageContent, type Section, type SectionType, withDefaults } from "@mifanwy/commerce/sections"
import { useQueryClient } from "@tanstack/vue-query"
import { computed, onBeforeUnmount, ref, shallowRef, watchEffect } from "vue"
import { api, go, type Me, pageStatus, same } from "../lib.ts"
import { Field, Problem, Status } from "../ui/index.ts"
import AddMenu from "./AddMenu.vue"
import BlockList from "./BlockList.vue"
import { copyBlock, copySection, type Doc, insertAfter, moved, newSection, useHistory } from "./document.ts"
import OutlineRow from "./OutlineRow.vue"
import PreviewFrame from "./PreviewFrame.vue"
import SettingsForm from "./SettingsForm.vue"
import SortableList from "./SortableList.vue"
import type { SavedPage, SavedSite } from "./types.ts"

const props = defineProps<{ slug: string; me: Me; pages: SavedPage[]; savedSite: SavedSite; types: SectionType[]; siteType: SectionType | null }>()
const client = useQueryClient()
const typeOf = (section: Section) => props.types.find((t) => t.type === section.type)
const page = computed(() => props.pages.find((p) => p.slug === props.slug))

function firstDoc(): Doc {
  const draft = page.value?.draft
  const { savedSite, siteType } = props
  return {
    title: draft?.title ?? props.slug, description: draft?.description ?? "",
    sections: (draft?.sections ?? []).map((s) => { const type = typeOf(s); return type ? withDefaults(s, type) : s }),
    site: siteType && (savedSite.draft ? withDefaults(savedSite.draft, siteType) : { id: "site", type: siteType.type, settings: blankSettings(siteType.fields), blocks: [] }),
  }
}
const start = firstDoc()
const { doc, edit, undo, redo, canUndo, canRedo } = useHistory(start)
/** What the server has. A page that was never saved counts as changed. */
const saved = shallowRef<Doc | null>(page.value ? start : null)
/** "page", a section id, or "section id/block id". */
const PAGE = "page"
const selected = ref<string | null>(null)
const phone = ref(false)
const leaving = ref<string | null>(null)
const busy = ref(false)
const error = ref<Error | null>(null)

// ---- Saving ----
const dirty = computed(() => !same(doc.value, saved.value))
const pageOf = (d: Doc): PageContent => ({ title: d.title, description: d.description, sections: d.sections })
const write = async (d: Doc) => {
  if (!saved.value || !same(pageOf(d), pageOf(saved.value))) await api("PUT", `/pages/${props.slug}`, pageOf(d))
  if (d.site && (!props.savedSite.draft || !same(d.site, saved.value?.site))) await api("PUT", "/site", d.site)
  saved.value = d
}
/** True when it worked. */
const run = async (work: () => Promise<unknown>) => {
  busy.value = true
  error.value = null
  try {
    await work()
    await client.invalidateQueries()
    return true
  } catch (problem) {
    error.value = problem as Error
    return false
  } finally {
    busy.value = false
  }
}
const save = () => run(() => write(doc.value))
const publish = () => run(async () => {
  const { site } = doc.value
  await write(doc.value)
  await api("POST", `/pages/${props.slug}/publish`, { published: true })
  if (site) await api("POST", "/site/publish")
})
const takeDown = () => run(() => api("POST", `/pages/${props.slug}/publish`, { published: false }))

watchEffect(() => { document.title = `${doc.value.title || props.slug} | Customize` })

const warn = (e: BeforeUnloadEvent) => { if (dirty.value) e.preventDefault() }
const keys = (e: KeyboardEvent) => {
  if (!(e.ctrlKey || e.metaKey)) return
  const key = e.key.toLowerCase()
  const act = key === "s" ? save : key === "z" ? (e.shiftKey ? redo : undo) : key === "y" ? redo : undefined
  if (!act) return
  e.preventDefault()
  act()
}
addEventListener("beforeunload", warn)
addEventListener("keydown", keys)
onBeforeUnmount(() => { removeEventListener("beforeunload", warn); removeEventListener("keydown", keys) })

const leave = (to: string) => { if (dirty.value) leaving.value = to; else go(to) }
const switchPage = (e: Event) => {
  const box = e.target as HTMLSelectElement
  leave(`pages/${box.value}`)
  // The box shows the open page until the seller really leaves.
  box.value = props.slug
}
const saveAndLeave = async () => {
  const to = leaving.value!
  if (await save()) go(to)
  else leaving.value = null
}

// ---- What is selected ----
const sectionId = computed(() => selected.value?.split("/")[0])
const blockId = computed(() => selected.value?.split("/")[1])
const isSite = computed(() => !!doc.value.site && sectionId.value === doc.value.site.id)
const section = computed(() => (isSite.value ? doc.value.site : doc.value.sections.find((s) => s.id === sectionId.value)) ?? undefined)
const type = computed(() => section.value && ((isSite.value ? props.siteType : typeOf(section.value)) ?? undefined))
const block = computed(() => section.value?.blocks.find((b) => b.id === blockId.value))
const blockType = computed(() => block.value && type.value?.blocks?.find((t) => t.type === block.value!.type))

// ---- Changes ----
const changeSections = (change: (sections: Section[]) => Section[]) => edit((d) => ({ ...d, sections: change(d.sections) }))
const changeSection = (id: string, change: (section: Section) => Section, key?: string) =>
  edit((d) => (d.site?.id === id ? { ...d, site: change(d.site) } : { ...d, sections: d.sections.map((s) => (s.id === id ? change(s) : s)) }), key)
const changeBlocks = (id: string, change: (blocks: Block[]) => Block[], key?: string) =>
  changeSection(id, (s) => ({ ...s, blocks: change(s.blocks) }), key)
const moveSection = (id: string, by: number) =>
  changeSections((list) => { const i = list.findIndex((s) => s.id === id); return moved(list, i, i + by) })
const removeSection = (id: string) => { changeSections((list) => list.filter((s) => s.id !== id)); selected.value = null }
const addSection = (t: SectionType) => {
  const added = newSection(t)
  changeSections((l) => insertAfter(l, sectionId.value, added))
  selected.value = added.id
}
const addBlock = (s: Section, added: Block) => {
  changeBlocks(s.id, (list) => insertAfter(list, blockId.value, added))
  selected.value = `${s.id}/${added.id}`
}

const changeSetting = (name: string, value: unknown) => {
  const set = <T extends Block>(part: T): T => ({ ...part, settings: { ...part.settings, [name]: value } })
  const key = `${selected.value}.${name}`
  const id = block.value?.id
  if (id) changeBlocks(section.value!.id, (l) => l.map((b) => (b.id === id ? set(b) : b)), key)
  else changeSection(section.value!.id, set, key)
}
const list = computed<{ id: string }[]>(() => (block.value ? section.value!.blocks : doc.value.sections))
const place = computed(() => list.value.findIndex((x) => x.id === (block.value ?? section.value)?.id))
const moveSelected = (by: number) => {
  const at = place.value
  if (block.value) changeBlocks(section.value!.id, (l) => moved(l, at, at + by))
  else moveSection(section.value!.id, by)
}
const duplicate = () => {
  const s = section.value!
  if (block.value) {
    const copy = copyBlock(block.value)
    changeBlocks(s.id, (l) => insertAfter(l, blockId.value, copy))
    selected.value = `${s.id}/${copy.id}`
  } else {
    const copy = copySection(s)
    changeSections((l) => insertAfter(l, s.id, copy))
    selected.value = copy.id
  }
}
const remove = () => {
  const s = section.value!
  const id = block.value?.id
  if (!id) return removeSection(s.id)
  changeBlocks(s.id, (l) => l.filter((b) => b.id !== id))
  selected.value = s.id
}

const command = (c: FromPreview) => {
  if (c.type === "select") selected.value = c.block ? `${c.section}/${c.block}` : c.section
  if (c.type === "move") moveSection(c.section, c.by)
  if (c.type === "remove") removeSection(c.section)
}
const content = computed(() => ({ page: pageOf(doc.value), site: doc.value.site, selected: selected.value }))

// ---- The bar at the top ----
const status = computed(() => (dirty.value ? "unsaved" : pageStatus(page.value)))
const siteWaiting = computed(() => !dirty.value && !!props.savedSite.draft && !same(props.savedSite.draft, props.savedSite.published))
const canPublish = computed(() => dirty.value || siteWaiting.value || status.value !== "published")
const choices = computed(() => {
  const all = props.pages.map((p) => ({ slug: p.slug, title: p.draft.title }))
  return page.value ? all : [...all, { slug: props.slug, title: doc.value.title }]
})
const button = "btn-quiet px-3 py-1.5"
const menuItem = (id: string) => ["w-full cursor-pointer rounded-md px-3 py-2 text-left font-medium", selected.value === id ? "bg-brand text-white" : "hover:bg-wash"]
</script>

<template>
  <div class="flex h-dvh flex-col">
    <header class="flex flex-wrap items-center gap-2 border-b border-line bg-white px-3 py-2">
      <button :class="button" @click="leave('pages')">Exit</button>
      <select aria-label="Page" class="field w-auto max-w-44 py-1.5" :value="slug" @change="switchPage">
        <option v-for="p in choices" :key="p.slug" :value="p.slug">{{ p.title }}</option>
      </select>
      <Status :value="siteWaiting && status === 'published' ? 'unpublished changes' : status" />
      <div class="ml-auto flex flex-wrap gap-2">
        <div class="hidden gap-2 lg:flex" role="group" aria-label="Preview size">
          <button v-for="p in [false, true]" :key="String(p)" :aria-pressed="phone === p" :class="[button, phone === p && 'border-brand! text-brand']" @click="phone = p">{{ p ? "Phone" : "Desktop" }}</button>
        </div>
        <button :class="button" :disabled="!canUndo" @click="undo">Undo</button>
        <button :class="button" :disabled="!canRedo" @click="redo">Redo</button>
        <button :class="button" :disabled="!dirty || busy" @click="save">Save draft</button>
        <button class="btn py-1.5" :disabled="!canPublish || busy" @click="publish">Publish</button>
      </div>
    </header>
    <div v-if="leaving" role="alert" class="flex flex-wrap items-center gap-2 bg-amber-100 px-4 py-2 text-amber-900">
      <p class="mr-auto">Some changes are not saved.</p>
      <button :class="button" @click="leaving = null">Keep editing</button>
      <button :class="button" @click="go(leaving)">Leave without saving</button>
      <button class="btn py-1.5" :disabled="busy" @click="saveAndLeave">Save draft and leave</button>
    </div>
    <Problem :error="error" />
    <div class="flex min-h-0 grow flex-col lg:flex-row">
      <div class="order-1 flex h-[42vh] min-w-0 shrink-0 bg-stone-200 lg:order-2 lg:h-auto lg:shrink lg:grow lg:p-3">
        <PreviewFrame v-if="me.storefront_url" :storefront="me.storefront_url" :content="content" :phone="phone" @command="command" />
        <p v-else class="m-auto max-w-sm p-4 text-center text-soft">Set STOREFRONT_URL on the server to see the store here while you edit.</p>
      </div>
      <nav aria-label="Page outline" class="order-2 w-full grow space-y-1 overflow-y-auto bg-white p-2 lg:order-1 lg:block lg:w-72 lg:shrink-0 lg:grow-0 lg:border-r lg:border-line" :class="selected && 'hidden'">
        <button :aria-current="selected === PAGE" :class="menuItem(PAGE)" @click="selected = PAGE">Page settings</button>
        <template v-if="doc.site && siteType">
          <button :aria-current="selected === doc.site.id" :class="menuItem(doc.site.id)" @click="selected = doc.site.id">{{ siteType.label }}</button>
          <BlockList
            v-if="isSite && siteType.blocks" :section="doc.site" :type="siteType" :selected="blockId ?? null"
            @select="(b) => { selected = `${doc.site!.id}/${b.id}` }" @move="(from, to) => changeBlocks(doc.site!.id, (l) => moved(l, from, to))" @add="(b) => addBlock(doc.site!, b)"
          />
        </template>
        <h2 class="px-3 pt-3 pb-1 text-sm text-soft">Sections</h2>
        <SortableList v-slot="{ item, index }" :items="doc.sections" @move="(from, to) => changeSections((l) => moved(l, from, to))">
          <OutlineRow :part="item" :index="index" :type="typeOf(item)" :active="sectionId === item.id && !blockId" @select="selected = item.id">
            <BlockList
              v-if="sectionId === item.id && typeOf(item)?.blocks" :section="item" :type="typeOf(item)!" :selected="blockId ?? null"
              @select="(b) => { selected = `${item.id}/${b.id}` }" @move="(from, to) => changeBlocks(item.id, (l) => moved(l, from, to))" @add="(b) => addBlock(item, b)"
            />
          </OutlineRow>
        </SortableList>
        <AddMenu label="Add section" :types="types" @add="addSection" />
      </nav>
      <section aria-label="Settings" class="order-3 w-full grow space-y-4 overflow-y-auto bg-white p-4 lg:block lg:w-80 lg:shrink-0 lg:grow-0 lg:border-l lg:border-line" :class="!selected && 'hidden'">
        <button :class="button" class="lg:hidden" @click="selected = blockId ? sectionId! : null">Back</button>
        <template v-if="selected === PAGE">
          <h2 class="text-lg font-semibold">Page settings</h2>
          <Field v-slot="{ id }" label="Title"><input :id="id" class="field" maxlength="200" :value="doc.title" @input="(e) => { const title = (e.target as HTMLInputElement).value; edit((d) => ({ ...d, title }), 'title') }"></Field>
          <Field v-slot="{ id }" label="Description" hint="Search engines show this under the title"><textarea :id="id" class="field" rows="4" maxlength="300" :value="doc.description" @input="(e) => { const description = (e.target as HTMLTextAreaElement).value; edit((d) => ({ ...d, description }), 'description') }" /></Field>
          <button v-if="page?.published" :class="button" :disabled="busy" @click="takeDown">Take this page off the store</button>
        </template>
        <template v-else-if="section">
          <h2 class="text-lg font-semibold">{{ block ? (blockType?.label ?? block.type) : (type?.label ?? section.type) }}</h2>
          <SettingsForm v-if="block ? blockType : type" :key="selected!" :fields="(block ? blockType : type)!.fields" :values="(block ?? section).settings" @change="changeSetting" />
          <p v-else class="text-soft">This store no longer has this kind of {{ block ? "block" : "section" }}. Remove it to save the page.</p>
          <!-- On small screens the outline is hidden, so blocks are listed here too. -->
          <div v-if="!block && type?.blocks" class="lg:hidden">
            <BlockList
              :section="section" :type="type" :selected="null"
              @select="(b) => { selected = `${section!.id}/${b.id}` }" @move="(from, to) => changeBlocks(section!.id, (l) => moved(l, from, to))" @add="(b) => addBlock(section!, b)"
            />
          </div>
          <div v-if="block || !isSite" class="grid grid-cols-2 gap-2 border-t border-line pt-4">
            <button :class="button" :disabled="place <= 0" @click="moveSelected(-1)">Move up</button>
            <button :class="button" :disabled="place === list.length - 1" @click="moveSelected(1)">Move down</button>
            <button :class="button" @click="duplicate">Duplicate</button>
            <button :class="button" @click="remove">Remove</button>
          </div>
        </template>
        <p v-else class="text-soft">Pick a section in the list, or click it in the preview, to change it.</p>
      </section>
    </div>
  </div>
</template>
