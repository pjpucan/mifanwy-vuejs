/** Everything the checkout page shows. The tax stays empty in a store without the invoice add-on. */
export default defineEventHandler(async (event) => {
  const cart = await getCart(event)
  if (!cart?.lines.length) return { checkout: null }
  const store = useStore()
  const [options, tax] = await Promise.all([store.cart.checkoutOptions(cart.id), store.tax().catch(missing)])
  return { checkout: { cart, options, tax } }
})
