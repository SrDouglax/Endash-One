import { Rejected } from '../ai/errors.js'
import type { CredentialStore } from '../store/credentials.js'

export interface Encryption {
  encrypt(value: string): Promise<string>
  decrypt(ciphertext: string): Promise<string>
}

export interface CredentialVault {
  has(name: string): boolean
  get(name: string): Promise<string | undefined>
  set(name: string, value: string): Promise<void>
  delete(name: string): void
}

export class EncryptedVault implements CredentialVault {
  constructor(private readonly store: CredentialStore, private readonly encryption?: Encryption) {}

  private requireEncryption() {
    if (!this.encryption) throw new Rejected('providers.keyringUnavailable')
    return this.encryption
  }

  has(name: string) {
    return this.store.read(name) !== undefined
  }

  async get(name: string) {
    const ciphertext = this.store.read(name)
    return ciphertext === undefined ? undefined : this.requireEncryption().decrypt(ciphertext).catch(() => { throw new Rejected('providers.keyringUnavailable') })
  }

  async set(name: string, value: string) {
    this.store.write(name, await this.requireEncryption().encrypt(value).catch(() => { throw new Rejected('providers.keyringUnavailable') }))
  }

  delete(name: string) {
    this.store.remove(name)
  }
}
