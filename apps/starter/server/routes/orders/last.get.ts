/** Payment pages send shoppers here, because the order's address is not known before paying starts. */
export default defineEventHandler(async (event) => {
  const id = lastOrder(event)
  // The gateway's own message may still be on its way, so ask. If that fails, the page still opens.
  if (id) await useStore().orders.checkPayment(id).catch((error) => console.error("Could not check the payment:", error))
  return sendRedirect(event, id ? `/orders/${encodeURIComponent(id)}` : "/")
})
