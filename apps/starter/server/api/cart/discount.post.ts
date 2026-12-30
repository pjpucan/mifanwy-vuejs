export default defineAction(async (event, body) => {
  const cart = await getCart(event)
  if (cart) await useStore().cart.setDiscount(cart.id, body.code ? String(body.code) : null)
})
