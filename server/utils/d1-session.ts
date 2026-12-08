export interface D1PreparedStatementLike {
  bind: (...values: unknown[]) => D1PreparedStatementLike
  first: <T = Record<string, unknown>>() => Promise<T | null>
  run: () => Promise<{ success: boolean, meta?: { changes?: number } }>
}

export interface D1DatabaseLike {
  prepare: (query: string) => D1PreparedStatementLike
  withSession?: (constraint: string) => Pick<D1DatabaseLike, 'prepare'>
}

/** 读路径优先就近副本；未开启读复制时 D1 会自动回落主库 */
export function openReadSession(db: D1DatabaseLike): Pick<D1DatabaseLike, 'prepare'> {
  return typeof db.withSession === 'function' ? db.withSession('first-unconstrained') : db
}

export function isMissingTableError(error: unknown): boolean {
  return error instanceof Error && /no such table/i.test(error.message)
}
