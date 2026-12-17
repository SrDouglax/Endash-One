import { eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { credentials } from './schema.js'

export interface CredentialStore {
  read(name: string): string | undefined
  write(name: string, ciphertext: string): void
  remove(name: string): void
}

export class SQLiteCredentials implements CredentialStore {
  constructor(private readonly db: BetterSQLite3Database) {}

  read(name: string) {
    return this.db.select().from(credentials).where(eq(credentials.name, name)).get()?.ciphertext
  }

  write(name: string, ciphertext: string) {
    this.db.insert(credentials).values({ name, ciphertext })
      .onConflictDoUpdate({ target: credentials.name, set: { ciphertext } }).run()
  }

  remove(name: string) {
    this.db.delete(credentials).where(eq(credentials.name, name)).run()
  }
}
