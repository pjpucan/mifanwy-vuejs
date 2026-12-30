/** Makes the tables, the first owner and, with --sample, a few things to try. Safe to run again. */
import { schema } from "@mifanwy/commerce"
import { connect, newId } from "@mifanwy/framework"
import { sql } from "drizzle-orm"
import { parseArgs } from "node:util"
import { createApp } from "./app.ts"
import { appOptions, env } from "./config.ts"

const drawing = (shape: string) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 120 120"><rect width="120" height="120" fill="#f7e7c6"/>${shape}</svg>`)
const TEE = '<path d="M46 26 24 36l-10 22 14 6 6-10v42h52V54l6 10 14-6-10-22-22-10c-3 7-25 7-28 0z" fill="#24523b"/><path d="M46 26c3 11 25 11 28 0" fill="none" stroke="#1a3d2c" stroke-width="2"/>'
const MUG = '<path d="M80 50h8a12 12 0 0 1 0 28h-8" fill="none" stroke="#8a5a3c" stroke-width="7"/><path d="M32 38h50v46a8 8 0 0 1-8 8H40a8 8 0 0 1-8-8z" fill="#a86f4b"/><ellipse cx="57" cy="38" rx="25" ry="4" fill="#6f452c"/>'

const { values } = parseArgs({
  options: { email: { type: "string" }, password: { type: "string" }, sample: { type: "boolean", default: false } },
})
const { db, close } = connect(env.DATABASE_URL)
const { kernel } = await createApp(db, appOptions)
const { auth, catalog, content, images, partners } = kernel.services

try {
  await kernel.migrate()
  console.log("Tables are ready.")

  const [people] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.staff)
  if (people!.n === 0) {
    if (!values.email || !values.password) {
      throw new Error("Add the first owner: pnpm run setup --email you@example.com --password choose-a-password")
    }
    await auth.createStaff(values.email, values.password, "owner")
    console.log(`Owner ${values.email} can sign in.`)
  }

  const [have] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.products)
  if (values.sample && have!.n === 0) {
    const tee = await catalog.createProduct({
      handle: "everyday-tee", title: "Everyday Tee", brand: "Sample Goods", status: "published",
      description: "A mid-weight cotton T-shirt.", sku_prefix: "TEE", currency: env.CURRENCY, price: 399_00, stock: 40,
      options: [
        { name: "Colour", values: [{ value: "Black", swatch: "#1c1c1e" }, { value: "White", swatch: "#f5f5f2" }, { value: "Forest", swatch: "#24523b" }] },
        { name: "Size", values: ["S", "M", "L", "XL"].map((value) => ({ value })) },
      ],
    })
    await catalog.setProductPrice(tee.id, { currency: env.CURRENCY, amount: 349_00, min_quantity: 25, price_group_id: null })
    const mug = await catalog.createProduct({
      handle: "studio-mug", title: "Studio Mug", brand: "Sample Goods", status: "published",
      description: "A 350 ml stoneware mug.", sku_prefix: "MUG", currency: env.CURRENCY, price: 349_00, stock: 60, options: [],
    })
    const vendor = await partners.createVendor({ name: "Kiln Street", handle: "kiln-street", commission_bps: 1200 })
    await partners.setProductVendor(mug.id, vendor.id)
    const group = await partners.createPriceGroup("Wholesale")
    await catalog.setProductPrice(tee.id, { currency: env.CURRENCY, amount: 299_00, min_quantity: 1, price_group_id: group.id })
    await partners.createCompany({ name: "Northside School", price_group_id: group.id, payment_terms_days: 30 })
    await db.insert(schema.shippingOptions).values([
      { id: newId("ship"), name: "Standard", description: "3 to 5 business days", currency: env.CURRENCY, amount: 90_00, free_from: 2000_00 },
      { id: newId("ship"), name: "Express", description: "1 to 2 business days", currency: env.CURRENCY, amount: 180_00 },
    ])
    const [teeImage, mugImage] = [await images.upload(drawing(TEE)), await images.upload(drawing(MUG))]
    await catalog.updateProduct(tee.id, { images: [teeImage] })
    await catalog.updateProduct(mug.id, { images: [mugImage] })
    const block = (type: string, settings: Record<string, unknown>) => ({ type, settings })
    await content.saveSite({
      type: "site", settings: { name: "Sample Store", announcement: "Free standard delivery on large orders", footer: "Made with the starter store." },
      blocks: [block("menu_link", { label: "Shop", link: "/products" }), block("menu_link", { label: "About", link: "/about" })],
    })
    await content.publishSite()
    await content.save("home", {
      title: "Home", description: "Everyday basics",
      sections: [
        {
          type: "hero", settings: { image: teeImage, background: "tint" },
          blocks: [
            block("heading", { text: "Good basics, made well" }),
            block("text", { text: "Change this page in the admin. Move sections, edit the words and swap the pictures." }),
            block("button", { label: "Shop now", link: "/products" }),
          ],
        },
        { type: "products", settings: { heading: "New in" }, blocks: [] },
        {
          type: "columns", settings: { heading: "Why shop with us" },
          blocks: [
            block("column", { title: "Heavy cotton", text: "240 gsm cotton that keeps its shape." }),
            block("column", { title: "Fast delivery", text: "Most orders leave within one working day." }),
            block("column", { title: "Easy returns", text: "Send it back within 30 days." }),
          ],
        },
        {
          type: "faq", settings: { background: "tint" },
          blocks: [
            block("question", { question: "How long is delivery?", answer: "Standard delivery takes 3 to 5 working days." }),
            block("question", { question: "Can I order for my company?", answer: "Yes. Company accounts get their own prices and can pay by invoice." }),
          ],
        },
      ],
    })
    await content.save("about", {
      title: "About us", description: "",
      sections: [{ type: "rich_text", settings: {}, blocks: [block("heading", { text: "About us" }), block("text", { text: "Tell shoppers who you are." })] }],
    })
    for (const slug of ["home", "about"]) await content.setPublished(slug, true)
    console.log("Sample products, delivery options and a home page are in place.")
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await close()
}
