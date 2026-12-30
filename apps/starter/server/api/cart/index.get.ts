export default defineEventHandler(async (event) => ({ cart: await getCart(event) }))
