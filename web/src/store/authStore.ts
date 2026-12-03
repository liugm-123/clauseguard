import { create } from 'zustand'

const SESSION_KEY = 'clauseguard.auth.v1'

export const DEMO_ACCOUNT = 'judge@clauseguard.cn'
export const DEMO_PASSWORD = 'contract2026'

function readSession(): boolean {
  try {
    if (typeof sessionStorage === 'undefined') return false
    return sessionStorage.getItem(SESSION_KEY) === 'ok'
  } catch {
    return false
  }
}

interface AuthState {
  authed: boolean
  error: string | null
  login: (account: string, password: string) => boolean
  logout: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  authed: readSession(),
  error: null,
  login: (account, password) => {
    const normalized = account.trim().toLowerCase()
    if (normalized !== DEMO_ACCOUNT) {
      set({ error: '账号不正确，请使用页面右侧提供的演示账号' })
      return false
    }
    if (password !== DEMO_PASSWORD) {
      set({ error: password ? '密码不正确，请对照右侧“演示凭证”核对' : '请输入访问密码' })
      return false
    }
    try {
      sessionStorage.setItem(SESSION_KEY, 'ok')
    } catch {
      /* 隐私模式下忽略 */
    }
    set({ authed: true, error: null })
    return true
  },
  logout: () => {
    try {
      sessionStorage.removeItem(SESSION_KEY)
    } catch {
      /* ignore */
    }
    set({ authed: false, error: null })
  },
}))
