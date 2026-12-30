import { randomBytes } from "node:crypto"

/** 128 random bits, so a cart or design id cannot be guessed. */
export const newId = (prefix: string) => `${prefix}_${randomBytes(16).toString("base64url")}`
