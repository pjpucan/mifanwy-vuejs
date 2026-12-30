/** The shopper wants another way to pay. Their cart opens again. */
export default defineAction(async (event) => {
  await useStore().orders.abandon(getRouterParam(event, "id", { decode: true })!)
  return { next: "/checkout" }
})
