export default defineAction(async (event, body) => {
  const { cart } = useStore()
  const { id } = (await getCart(event)) ?? (await cart.create())
  await cart.add(id, [{ variant_id: String(body.variant_id), quantity: Number(body.quantity) }])
  rememberCart(event, id)
})
