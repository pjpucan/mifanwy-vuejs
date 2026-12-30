import type { Component } from "vue"
import type { AdminPage } from "./pages/index.ts"
import Invoices from "./pages/Invoices.vue"
import OrderEmails from "./pages/OrderEmails.vue"
import OrderInvoices from "./pages/OrderInvoices.vue"
import Warehouse from "./pages/Warehouse.vue"

/** Admin pages that belong to add-ons. Add or remove a line to match the server's module list. */
export const addonPages: AdminPage[] = [
  { path: "invoices", label: "Invoices", permission: "orders", page: Invoices },
  { path: "warehouse", label: "Warehouse", permission: "production", page: Warehouse },
]

/** Parts that add-ons show at the bottom of an order. Each one receives `orderId`. */
export const orderPanels: Component[] = [OrderInvoices, OrderEmails]
