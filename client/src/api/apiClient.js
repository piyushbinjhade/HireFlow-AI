import axios from 'axios'
import { clearAccessToken, getAccessToken } from '../auth/authStorage.js'

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  timeout: 15000,
})

apiClient.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      clearAccessToken()
      window.dispatchEvent(new Event('hireflow:unauthorized'))
    }
    return Promise.reject(error)
  },
)

export function getApiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const response = error.response?.data
  const fieldErrors = response?.data?.errors
  const details = fieldErrors ? Object.values(fieldErrors).join(' ') : ''

  if (response?.message && details) return `${response.message}: ${details}`
  if (response?.message) return response.message
  if (error.code === 'ECONNABORTED') return 'The request timed out. Please try again.'
  if (!error.response) return 'Cannot connect to the API. Check the backend and VITE_API_URL.'

  return fallback
}

export default apiClient
