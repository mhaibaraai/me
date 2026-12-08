import { describe, expect, it, vi } from 'vitest'
import { isMissingTableError, openReadSession } from '~~/server/utils/d1-session'
import type { D1DatabaseLike } from '~~/server/utils/d1-session'

describe('openReadSession', () => {
  it('存在 withSession 时以 first-unconstrained 创建读会话', () => {
    const session = { prepare: vi.fn() }
    const withSession = vi.fn(() => session)
    const db: D1DatabaseLike = {
      prepare: vi.fn(),
      withSession
    }

    const result = openReadSession(db)

    expect(withSession).toHaveBeenCalledWith('first-unconstrained')
    expect(result).toBe(session)
  })

  it('缺少 withSession 时原样返回 db', () => {
    const db: D1DatabaseLike = {
      prepare: vi.fn()
    }

    expect(openReadSession(db)).toBe(db)
  })
})

describe('isMissingTableError', () => {
  it('识别 D1 缺表错误', () => {
    expect(isMissingTableError(new Error('D1_ERROR: no such table: bookmark_store'))).toBe(true)
  })

  it('非缺表错误或非 Error 值返回 false', () => {
    expect(isMissingTableError(new Error('other'))).toBe(false)
    expect(isMissingTableError('no such table')).toBe(false)
    expect(isMissingTableError(undefined)).toBe(false)
  })
})
