import type { ProductSummary } from "@mifanwy/client"
import type { ComputedRef, InjectionKey } from "vue"

const key: InjectionKey<ComputedRef<ProductSummary[]>> = Symbol("section products")
/** The products on sale, for sections that show some of them. */
export const provideSectionProducts = (products: () => ProductSummary[]) => provide(key, computed(products))
export const useSectionProducts = () => inject(key, () => computed<ProductSummary[]>(() => []), true)
