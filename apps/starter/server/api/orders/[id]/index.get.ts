/** The invoices stay empty in a store without the invoice add-on. */
export default defineEventHandler(async (event) => {
  const { orders } = useStore()
  const order = orNotFound(await orders.get(getRouterParam(event, "id", { decode: true })!).catch(missing))
  return { order, invoices: (await orders.invoices(order.id).catch(missing)) ?? [] }
})
