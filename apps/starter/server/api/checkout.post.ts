import { type Address, StoreError } from "@mifanwy/client"

export default defineAction(async (event, body) => {
  const text = (name: string) => String(body[name] ?? "").trim()
  const optional = (name: string) => text(name) || undefined
  const shipping_address: Address = {
    name: text("name"), phone: optional("phone"), line1: text("line1"), line2: optional("line2"),
    city: text("city"), region: optional("region"), postal_code: text("postal_code"), country: text("country"),
  }
  const cart = await getCart(event)
  if (!cart) throw new StoreError(409, "cart_empty", "Your cart is empty")
  const { order, redirect_url } = await useStore().cart.checkout(cart.id, {
    email: text("email"), shipping_address, shipping_option_id: text("shipping"), payment_method: text("payment"),
    expected_total: Number(body.expected_total), return_url: `${useRuntimeConfig(event).siteUrl.replace(/\/$/, "")}/orders/last`,
  })
  rememberOrder(event, order.id)
  return { next: redirect_url ?? `/orders/${order.id}` }
})
