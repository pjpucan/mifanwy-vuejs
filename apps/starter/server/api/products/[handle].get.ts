export default defineEventHandler(async (event) => ({
  product: orNotFound(await useStore().products.get(getRouterParam(event, "handle", { decode: true })!).catch(missing)),
}))
