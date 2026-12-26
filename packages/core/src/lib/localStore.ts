/** Named lists of rows kept as JSON in the browser's local storage, for the stores used before setup. */
export class LocalStore {
  private readonly storage: Storage
  private readonly prefix: string

  constructor(storage: Storage, prefix = 'pantry') {
    this.storage = storage
    this.prefix = prefix
  }

  /** The rows saved under a name; none when there are none, or they can't be read. */
  protected read<T>(name: string): T[] {
    try {
      const raw = this.storage.getItem(`${this.prefix}.${name}`)
      const rows: unknown = raw ? JSON.parse(raw) : []
      return Array.isArray(rows) ? (rows as T[]) : []
    } catch {
      return []
    }
  }

  protected write<T>(name: string, rows: T[]) {
    this.storage.setItem(`${this.prefix}.${name}`, JSON.stringify(rows))
  }
}
