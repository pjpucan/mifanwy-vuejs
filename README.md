# Mifanwy

A headless, API-first commerce backend with its own admin and a page customizer.
Developers write the sections and blocks. Sellers arrange and edit them on a live preview,
without code. Start from the Nuxt starter store, or build a storefront in anything that
can call an API.

| Folder | What it is |
| --- | --- |
| `packages/framework` | The kernel: modules, database, events, workflows that undo themselves |
| `packages/commerce` | Products, prices, stock, carts, checkout, orders, B2B, vendors, pages, images, staff |
| `packages/warehouse` | Bins, receiving and pick lists. An add-on, and an example of how to write one |
| `packages/paymongo` | GCash, Maya, QR Ph and cards through PayMongo. Copy it to write another gateway |
| `packages/emails` | Order emails to buyers and the shop. An add-on |
| `packages/invoices` | Numbered invoices, credit notes and the VAT inside each sale. An add-on |
| `packages/starter-sections` | What sellers can edit in the starter store, as data |
| `packages/client` | A small client for storefronts. It needs only `fetch` |
| `apps/server` | Puts the modules together and serves the API |
| `apps/admin` | The admin for staff in Vue, with the customizer |
| `apps/starter` | A plain store in Nuxt. Copy it to begin a new one |

## Run it

You need Node 22.18 or newer, pnpm 10 and PostgreSQL 15 or newer.

```bash
createdb commerce
pnpm install
cp apps/server/.env.example apps/server/.env    # set DATABASE_URL
cp apps/starter/.env.example apps/starter/.env
pnpm build                                  # the admin and the starter store
pnpm run setup --email you@example.com --password choose-a-password --sample
pnpm start
```

- Store: http://localhost:3000
- Admin: http://localhost:4000/dashboard/ (open Pages, then Home, to customize)
- API docs: http://localhost:4000/docs

`pnpm dev` runs everything with live reload. The admin is then also on port 5173.

## Use it from a storefront

```ts
import { createStoreClient, formatMoney } from "@mifanwy/client"

const store = createStoreClient("http://localhost:4000")
const tee = await store.products.get("everyday-tee")
const cart = await store.cart.create()
await store.cart.add(cart.id, [{ variant_id: tee.variants[0]!.id, quantity: 2 }])
```

A cart or order id is a secret: whoever has it can open that cart or order. Keep it in a
cookie, not in links you share. Amounts are whole numbers in the smallest unit, so 2195 is
$21.95.

## Add a section that sellers can edit

1. Define it in `packages/starter-sections/src/index.ts`. The customizer draws its form
   from this, and the server checks what is saved against it.

   ```ts
   {
     type: "quote", label: "Customer quote", max_blocks: 6, starts_with: ["quote"],
     fields: { heading: { type: "text", label: "Heading" } },
     blocks: [{
       type: "quote", label: "Quote",
       fields: { text: { type: "long_text", label: "Quote", required: true, default: "Great shirts." } },
     }],
   }
   ```

2. Draw it in `apps/starter/app/sections/Quote.vue`. `section` has exact types, taken from the
   definition.

   ```vue
   <script setup lang="ts">
   import type { SectionData } from "@mifanwy/starter-sections"
   import Band from "./Band.vue"

   defineProps<{ section: SectionData<"quote"> }>()
   </script>

   <template>
     <Band background="plain" :heading="section.settings.heading">
       <blockquote v-for="b in section.blocks" :key="b.id" :data-block="b.id">{{ b.settings.text }}</blockquote>
     </Band>
   </template>
   ```

3. Add it to the list in `apps/starter/app/sections/index.ts`. `pnpm typecheck` fails until you do.

Put `:data-block="b.id"` on each block, so a click in the preview finds it. Sections also run
in the browser during the preview, so they cannot use `await` or read the database. A section
that shows products gets them from `useSectionProducts()`.

Field types: `text`, `long_text`, `link`, `image`, `color`, `number`, `toggle`, `choice` and
`products`. Edits stay in a draft until someone presses Publish. If you add a setting later,
pages that already exist get its default. Show text as text, not as HTML.

**Using Astro or something else?** Give the store a `/preview` page that posts
`{ source: "store-preview", type: "ready" }` to its parent, then draws each `ToPreview` message
it gets. The message types are in `packages/commerce/src/sections.ts`. Check the sender's
origin, as `apps/starter/app/pages/preview.vue` does.

## Sales channels

Every cart and order belongs to a channel: the online store, a shop counter (POS) or a
marketplace. A channel can be tied to one stock location. An order can keep the number it had
on a marketplace, and the same number cannot be imported twice. The POS screen and the
marketplace connections themselves are not built yet.

## Going live

- Serve the store and the admin over HTTPS, and set `SECURE_COOKIES=true`.
- Set a long random secret as `STOREFRONT_KEY` for the server and `NUXT_STOREFRONT_KEY` for the store. Without it, all shoppers together
  share one rate limit, because the store's server makes their calls.
- Set `NUXT_SITE_URL`, `NUXT_API_URL`, `NUXT_PUBLIC_API_URL` and `NUXT_ADMIN_ORIGINS` in the store. You can change
  them without building again.
- Remove `TEST_PAYMENTS`, and set the live PayMongo keys.
- Back up the database and the image folder. To keep images elsewhere, write an `ImageStorage`.

## Take payments

**Cash on delivery** is on when `CASH_ON_DELIVERY=true`. The order is confirmed at once, so it
can be packed. After shipping, staff press "Cash received", or "Buyer refused, parcel is back".
`CASH_ON_DELIVERY_LIMIT` hides it on expensive carts.

**PayMongo** takes GCash, Maya, QR Ph and cards on its own page:

1. Put your `sk_test_` key in `PAYMONGO_SECRET_KEY`, and restart. Test payments work from here,
   also on your own computer, because the store asks PayMongo when the shopper returns.
2. Once the server has a public address, add a webhook in the PayMongo dashboard for the event
   `checkout_session.payment.paid`, with the address `https://<your server>/webhooks/payments/paymongo`.
   Put its secret in `PAYMONGO_WEBHOOK_SECRET`. This catches shoppers who pay and close the tab.
3. To go live, swap both for the `sk_live_` key and the live webhook's secret.

PayMongo's payment pages never close by themselves. The server closes the page of an order that
nobody paid for within `UNPAID_ORDER_MINUTES` (an hour unless you change it), then frees the stock.
Canceling a paid order refunds it.

**Another gateway:** write a `PaymentProvider` (`packages/commerce/src/payments.ts`) and list it in
`apps/server/src/config.ts`. Return `pending` with a `redirect_url`, and confirm the payment in
`webhook`, which must check the gateway's signature. Its address is `/webhooks/payments/<code>`.

## Discount codes

Staff make codes in the admin, for a percentage, an amount or free delivery. A code can need a
smallest order, run between two dates, stop after a number of uses, or work once per buyer. One
code works at a time, on the whole cart, and not together with company prices. The store pays for the
discount: a vendor is still owed the share of the full price. An order that comes to zero skips payment.

## Order emails

Set `SMTP_URL` and `EMAIL_FROM` in `apps/server/.env`. Any mail service that gives you SMTP
details works. Buyers hear when their order is confirmed, shipped or canceled. `SHOP_EMAIL`
hears about new orders and gets the buyers' replies. The emails use the name and colour from
Store settings.

A message that cannot be sent is tried again for about an hour. Staff see each one on the order,
where they can view it or send it again. To change the words, pass `words` to `orderEmails` in
`apps/server/src/config.ts`:

```ts
words: { confirmed: ({ order }) => ({ heading: `Salamat, ${order.shipping_address?.name}!` }) }
```

To use a mail service's own API, write an `EmailSender`.

## Invoices and VAT

The owner sets the business details, tax rate, wording and numbering in the admin, under Invoices,
Settings. No invoice is made until they turn invoices on there. Prices include the tax, so it never
changes what a shopper pays. The checkout and the invoice show how much of the total it is.

An invoice is made when an order ships, or at the moment the owner picks. It never changes
afterwards. A canceled order or a refused parcel gets a credit note, and staff can correct a buyer's
details with a credit note and a new invoice. Each month downloads as CSV or JSON.

`COUNTRY=PH` starts a shop with 12% VAT and Philippine wording, and asks for the BIR permit details
before invoices can be turned on. These are starting values, not tax advice. The BIR has to approve
the system, and an accountant should check the settings. For another country, pass your own `Country`
to `invoices` in `apps/server/src/config.ts`. Sending invoices to a tax office, VAT-exempt products
and discounts for seniors and people with disabilities are not built.

## Write an add-on

An add-on is a `CommerceModule` with a name and, if needed, its own tables, services,
events, routes and
background tasks. `packages/warehouse` is a full example. To change what a cart line costs,
such as for a print design, register a `Customizer` with the pricing service.

## Tests

```bash
createdb commerce_test
TEST_DATABASE_URL=postgres://localhost:5432/commerce_test pnpm test   # erases that database
```

## Not built yet

Shopper accounts, partial shipments, returns,
courier booking, a POS screen, syncing with Shopee, Lazada and TikTok Shop, vendor
logins, and many shops on one installation. The packages run as TypeScript source and are not
on npm.
