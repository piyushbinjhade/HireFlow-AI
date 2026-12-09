import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import Sidebar from './components/Sidebar.jsx'
import Topbar from './components/Topbar.jsx'
import AsyncState from './components/AsyncState.jsx'
import Candidates from './pages/Candidates.jsx'
import CandidateImport from './pages/CandidateImport.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Jobs from './pages/Jobs.jsx'
import Assistant from './pages/Assistant.jsx'
import Documents from './pages/Documents.jsx'
import AuthPage from './pages/AuthPage.jsx'
import { useAuth } from './auth/useAuth.js'
import './App.css'

function AppLayout() {
  return (
    <div className="app-shell">
      <Sidebar />
      <div className="main-column">
        <Topbar />
        <Outlet />
      </div>
    </div>
  )
}

function RequireAuth({ children }) {
  const { loading, user } = useAuth()
  const location = useLocation()

  if (loading) {
    return <main className="auth-loading" role="status">Checking your session…</main>
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  return children
}

function NotFound() {
  return (
    <main className="dashboard app-page">
      <AsyncState
        type="empty"
        title="Page not found"
        message="The page you are looking for does not exist."
        action={
          <Link className="button button-secondary" to="/">
            <ArrowLeft size={16} aria-hidden="true" /> Back to dashboard
          </Link>
        }
      />
    </main>
  )
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage />} />
      <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="jobs" element={<Jobs />} />
        <Route path="candidates" element={<Candidates />} />
        <Route path="candidates/import" element={<CandidateImport />} />
        <Route path="documents" element={<Documents />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}

export default App
