import type { Component } from "vue"
import type { PageProps } from "../lib.ts"

export type AdminPage = {
  path: string; label: string; permission: string
  /** Hides the menu while one item is open. */
  fullScreen?: boolean
  page: Component<PageProps>
}
