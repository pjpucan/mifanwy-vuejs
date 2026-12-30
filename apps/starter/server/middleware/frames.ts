/** Only the admin may show the store in a frame, and only its preview page. */
export default defineEventHandler((event) => {
  const who = getRequestURL(event).pathname.replace(/\/$/, "") === "/preview"
    ? useRuntimeConfig(event).adminOrigins.replaceAll(",", " ")
    : "'none'"
  setResponseHeader(event, "content-security-policy", `frame-ancestors ${who}`)
})
