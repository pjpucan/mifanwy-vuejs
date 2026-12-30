import { CommerceError, newId } from "@mifanwy/framework"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import sharp from "sharp"

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"]

/** Where images are kept. Write another one of these to use S3 or similar. */
export interface ImageStorage {
  save(name: string, data: Buffer): Promise<void>
  /** Null when there is no such image. */
  read(name: string): Promise<Buffer | null>
}

export function diskStorage(folder: string): ImageStorage {
  return {
    async save(name, data) {
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, name), data)
    },
    read: (name) => readFile(join(folder, name)).catch((e) => { if (e.code === "ENOENT") return null; throw e }),
  }
}

export class Images {
  readonly #storage: ImageStorage
  constructor(storage: ImageStorage) {
    this.#storage = storage
  }

  /** Draws the upload again as WebP. That drops location data and anything hidden in the file. */
  async upload(data: Buffer) {
    let image: Buffer
    try {
      image = await sharp(data, { limitInputPixels: 60_000_000 })
        .rotate()
        .resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer()
    } catch {
      throw new CommerceError("bad_image", "This file could not be read as an image. Use a JPG, PNG, WebP or AVIF.")
    }
    const name = `${newId("img")}.webp`
    await this.#storage.save(name, image)
    return `/images/${name}`
  }

  async read(name: string) {
    // The strict pattern also stops requests such as ../../.env.
    return /^img_[A-Za-z0-9_-]{22}\.webp$/.test(name) ? this.#storage.read(name) : null
  }
}
