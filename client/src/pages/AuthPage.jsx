import { useEffect, useState } from 'react'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getApiErrorMessage } from '../api/apiClient.js'
import { useAuth } from '../auth/useAuth.js'
import './AuthPage.css'

function AuthPage() {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { user, login, register } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const isRegister = mode === 'register'
  const requestedLocation = location.state?.from
  const returnTo = requestedLocation?.pathname
    ? `${requestedLocation.pathname}${requestedLocation.search || ''}${requestedLocation.hash || ''}`
    : '/'

  useEffect(() => {
    if (user) navigate(returnTo, { replace: true })
  }, [user, navigate, returnTo])

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const credentials = {
        email: email.trim().toLowerCase(),
        password,
      }
      if (isRegister) {
        await register({ ...credentials, name })
      } else {
        await login(credentials)
      }
      navigate(returnTo, { replace: true })
    } catch (requestError) {
      setError(getApiErrorMessage(
        requestError,
        isRegister ? 'Could not create your account.' : 'Could not sign in.',
      ))
    } finally {
      setSubmitting(false)
    }
  }

  function changeMode(nextMode) {
    setMode(nextMode)
    setError('')
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true">H</span>
          <span className="brand-name">hireflow<span>ai</span></span>
        </div>
        <div className="auth-icon"><ShieldCheck size={22} aria-hidden="true" /></div>
        <p className="auth-eyebrow">SECURE RECRUITING WORKSPACE</p>
        <h1 id="auth-title">{isRegister ? 'Create your recruiter account' : 'Welcome back'}</h1>
        <p className="auth-description">
          {isRegister
            ? 'Create an account to manage your hiring workspace. Public accounts receive recruiter access.'
            : 'Sign in to continue to your HireFlow AI workspace.'}
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          {isRegister && (
            <label>
              Full name
              <input
                autoComplete="name"
                maxLength={100}
                minLength={2}
                onChange={(event) => setName(event.target.value)}
                required
                value={name}
              />
            </label>
          )}
          <label>
            Work email
            <input
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label>
            Password
            <input
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              maxLength={128}
              minLength={12}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
            {isRegister && <small>Use 12 or more characters.</small>}
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" disabled={submitting} type="submit">
            {submitting ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'}
            {!submitting && <ArrowRight size={17} aria-hidden="true" />}
          </button>
        </form>

        <p className="auth-mode-switch">
          {isRegister ? 'Already have an account?' : 'New to HireFlow AI?'}
          <button
            onClick={() => changeMode(isRegister ? 'login' : 'register')}
            type="button"
          >
            {isRegister ? 'Sign in' : 'Create account'}
          </button>
        </p>
        <p className="auth-admin-note">
          Admin access is provisioned securely by your system administrator.
        </p>
      </section>
    </main>
  )
}

export default AuthPage
