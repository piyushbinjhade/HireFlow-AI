import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import apiClient from '../api/apiClient.js'
import { clearAccessToken, getAccessToken, setAccessToken } from './authStorage.js'
import AuthContext from './AuthContext.js'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(() => Boolean(getAccessToken()))

  useEffect(() => {
    let active = true
    const handleUnauthorized = () => {
      clearAccessToken()
      setUser(null)
      setLoading(false)
    }

    window.addEventListener('hireflow:unauthorized', handleUnauthorized)
    if (!getAccessToken()) {
      return () => window.removeEventListener('hireflow:unauthorized', handleUnauthorized)
    }

    apiClient.get('/auth/me')
      .then(({ data }) => {
        if (active) setUser(data.data.user)
      })
      .catch(() => {
        if (active) {
          clearAccessToken()
          setUser(null)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      window.removeEventListener('hireflow:unauthorized', handleUnauthorized)
    }
  }, [])

  const submitCredentials = useCallback(async (path, credentials) => {
    const { data } = await apiClient.post(path, credentials)
    setAccessToken(data.data.token)
    setUser(data.data.user)
    return data.data.user
  }, [])

  const login = useCallback(async (credentials) => {
    return submitCredentials('/auth/login', credentials)
  }, [submitCredentials])

  const register = useCallback(async (credentials) => {
    return submitCredentials('/auth/register', credentials)
  }, [submitCredentials])

  const logout = useCallback(() => {
    clearAccessToken()
    setUser(null)
  }, [])

  const value = useMemo(() => ({
    user,
    loading,
    login,
    register,
    logout,
  }), [user, loading, login, register, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
