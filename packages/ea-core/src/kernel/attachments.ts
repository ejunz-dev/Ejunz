import { Service, type Context } from '@ejunz/cordis'

export interface SaveImageAttachment {
  data: Uint8Array
  mediaType: string
  name?: string
}

export interface ImageAttachmentRef {
  id: string
  mediaType: string
  bytes: number
  name?: string
}

export interface StoredImageAttachment {
  ref: ImageAttachmentRef
  data: Uint8Array
}

export interface AttachmentsConfig {
  maxImageBytes?: number
  /** Optional durable store; defaults to the in-memory implementation. */
  store?: AttachmentStore
}

/** Storage interface for image attachments. */
export interface AttachmentStore {
  saveImage(input: SaveImageAttachment): Promise<ImageAttachmentRef>
  get(id: string): Promise<StoredImageAttachment | undefined>
  delete(id: string): Promise<boolean>
  list(): Promise<ImageAttachmentRef[]>
}

/** Default in-memory attachment store. */
export class MemoryAttachmentStore implements AttachmentStore {
  private readonly records = new Map<string, StoredImageAttachment>()

  async saveImage(input: SaveImageAttachment): Promise<ImageAttachmentRef> {
    const id = globalThis.crypto.randomUUID()
    const ref: ImageAttachmentRef = {
      id,
      mediaType: input.mediaType,
      bytes: input.data.byteLength,
      ...(input.name === undefined ? {} : { name: input.name }),
    }
    this.records.set(id, { ref, data: Uint8Array.from(input.data) })
    return { ...ref }
  }

  async get(id: string): Promise<StoredImageAttachment | undefined> {
    const record = this.records.get(id)
    if (record === undefined) return undefined
    return { ref: { ...record.ref }, data: Uint8Array.from(record.data) }
  }

  async delete(id: string): Promise<boolean> {
    return this.records.delete(id)
  }

  async list(): Promise<ImageAttachmentRef[]> {
    return [...this.records.values()].map((record) => ({ ...record.ref }))
  }
}

/** Image attachment service over an injectable store. */
export class AttachmentService extends Service {
  static inject = []

  private readonly maxImageBytes: number
  private readonly store: AttachmentStore

  constructor(ctx: Context, config: AttachmentsConfig = {}) {
    super(ctx, 'attachments')
    this.maxImageBytes = Math.max(1, Math.floor(config.maxImageBytes ?? 10 * 1024 * 1024))
    this.store = config.store ?? new MemoryAttachmentStore()
  }

  /** Validate one image payload and delegate storage to the configured store. */
  async saveImage(input: SaveImageAttachment): Promise<ImageAttachmentRef> {
    if (typeof input.mediaType !== 'string' || input.mediaType.length === 0) {
      throw new Error('attachment mediaType must be a non-empty string')
    }
    if (!(input.data instanceof Uint8Array)) throw new Error('attachment data must be a Uint8Array')
    if (input.data.byteLength > this.maxImageBytes) {
      throw new Error(`attachment is too large (${input.data.byteLength} bytes; limit ${this.maxImageBytes})`)
    }
    return await this.store.saveImage(input)
  }

  get(id: string): Promise<StoredImageAttachment | undefined> {
    return this.store.get(id)
  }

  delete(id: string): Promise<boolean> {
    return this.store.delete(id)
  }

  list(): Promise<ImageAttachmentRef[]> {
    return this.store.list()
  }
}

export default AttachmentService

declare module '@ejunz/cordis' {
  interface Context {
    attachments: AttachmentService
  }
}
