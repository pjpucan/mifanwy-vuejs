export default defineAction(async (event, body) => {
  const cart = await getCart(event)
  if (cart) await useStore().cart.setQuantity(cart.id, String(body.line_id), Number(body.quantity))
})
