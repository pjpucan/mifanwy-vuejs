import type {} from "@fastify/cookie"
import { CommerceError, type Kernel, newId } from "@mifanwy/framework"
import { and, eq, gt, lt, sql } from "drizzle-orm"
import type { FastifyRequest } from "fastify"
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"
import { sessions, staff } from "./schema.ts"

const scryptAsync = promisify<string, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(scrypt)
const COST = { N: 2 ** 16, r: 8, p: 2, maxmem: 256 * 1024 * 1024 }
const SESSION_HOURS = 12
export const SESSION_COOKIE = "staff_session"

/** What each role may do. `production` works on orders without seeing prices or changing the store. */
const PERMISSIONS = {
  owner: ["catalog", "orders", "content", "partners", "production", "staff", "settings"],
  manager: ["catalog", "orders", "content", "partners", "production"],
  production: ["production"],
} as const
export type Permission = (typeof PERMISSIONS)["owner"][number]
export type Role = keyof typeof PERMISSIONS

async function hash(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString("base64")}.${(await scryptAsync(password, salt, 32, COST)).toString("base64")}`
}

async function matches(password: string, stored: string) {
  const [salt, key] = stored.split(".").map((part) => Buffer.from(part, "base64"))
  return timingSafeEqual(await scryptAsync(password, salt!, 32, COST), key!)
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex")

export class Auth {
  #kernel: Kernel
  #decoy = hash(randomBytes(16).toString("hex"))
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  async createStaff(email: string, password: string, role: Role) {
    if (password.length < 10) throw new CommerceError("weak_password", "Use at least 10 characters")
    const [person] = await this.#kernel.db
      .insert(staff)
      .values({ id: newId("staff"), email: email.trim().toLowerCase(), password_hash: await hash(password), role })
      .onConflictDoNothing()
      .returning({ id: staff.id, email: staff.email, role: staff.role })
    if (!person) throw new CommerceError("email_taken", "Someone on staff already uses that email", 409)
    return person
  }

  async signIn(email: string, password: string) {
    const db = this.#kernel.db
    const [person] = await db.select().from(staff).where(eq(staff.email, email.trim().toLowerCase()))
    // Always do the slow check, so response time does not reveal which emails exist.
    const ok = await matches(password, person?.password_hash ?? (await this.#decoy))
    if (!person || !ok) throw new CommerceError("wrong_login", "That email and password do not match", 401)
    const token = randomBytes(32).toString("base64url")
    await db.delete(sessions).where(lt(sessions.expires_at, sql`now()`))
    await db.insert(sessions).values({
      token_hash: digest(token), staff_id: person.id, expires_at: sql`now() + make_interval(hours => ${SESSION_HOURS})`,
    })
    return { token, max_age: SESSION_HOURS * 3600, staff: { id: person.id, email: person.email, role: person.role } }
  }

  async signOut(token: string) {
    await this.#kernel.db.delete(sessions).where(eq(sessions.token_hash, digest(token)))
  }

  async whoIs(request: FastifyRequest) {
    const token = this.token(request)
    if (!token) return null
    const [person] = await this.#kernel.db
      .select({ id: staff.id, email: staff.email, role: staff.role })
      .from(sessions)
      .innerJoin(staff, eq(staff.id, sessions.staff_id))
      .where(and(eq(sessions.token_hash, digest(token)), gt(sessions.expires_at, sql`now()`)))
    return person ? { ...person, permissions: PERMISSIONS[person.role] as readonly Permission[] } : null
  }

  token(request: FastifyRequest) {
    return request.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? request.cookies?.[SESSION_COOKIE]
  }

  /** Route guard: `{ onRequest: auth.require("orders") }`. */
  require(permission?: Permission) {
    return this.requireAny(permission ? [permission] : [])
  }

  /** Lets in staff who hold at least one of these. An empty list means any signed-in staff. */
  requireAny(permissions: Permission[]) {
    return async (request: FastifyRequest) => {
      const person = await this.whoIs(request)
      if (!person) throw new CommerceError("signed_out", "Sign in to continue", 401)
      if (permissions.length && !permissions.some((p) => person.permissions.includes(p))) {
        throw new CommerceError("not_allowed", "Your role does not include this", 403)
      }
    }
  }
}
