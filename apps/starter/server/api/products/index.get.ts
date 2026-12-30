export default defineEventHandler(async () => ({ products: await useStore().products.list() }))
