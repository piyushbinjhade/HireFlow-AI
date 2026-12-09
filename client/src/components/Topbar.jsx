import {
  Bell,
  Bot,
  BriefcaseBusiness,
  FileUp,
  LayoutDashboard,
  UsersRound,
} from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'

const pageTitles = {
  '/': 'Dashboard',
  '/assistant': 'AI Assistant',
  '/jobs': 'Jobs',
  '/candidates': 'Candidates',
  '/candidates/import': 'Import Candidates',
}

function Topbar() {
  const { pathname } = useLocation()
  const pageTitle = pageTitles[pathname] || 'Dashboard'

  return (
    <header className="topbar">
      <NavLink className="mobile-brand" to="/" aria-label="HireFlow AI home">
        <span className="brand-mark" aria-hidden="true">H</span>
        <span className="brand-name">hireflow<span>ai</span></span>
      </NavLink>
      <div className="topbar-page-title">
        <span>HIRING WORKSPACE</span>
        <strong>{pageTitle}</strong>
      </div>
      <div className="topbar-actions">
        <button className="icon-button notification-button" type="button" aria-label="Notifications">
          <Bell size={19} aria-hidden="true" />
          <span className="notification-dot" aria-hidden="true" />
        </button>
        <span className="topbar-divider" aria-hidden="true" />
        <span className="topbar-greeting">Recruiting team</span>
        <span className="profile-avatar topbar-avatar" aria-hidden="true">HF</span>
      </div>
      <nav className="mobile-navigation" aria-label="Main navigation">
        <NavLink to="/" end>
          <LayoutDashboard size={16} aria-hidden="true" />
          Dashboard
        </NavLink>
        <NavLink to="/assistant">
          <Bot size={16} aria-hidden="true" />
          Assistant
        </NavLink>
        <NavLink to="/jobs">
          <BriefcaseBusiness size={16} aria-hidden="true" />
          Jobs
        </NavLink>
        <NavLink to="/candidates" end>
          <UsersRound size={16} aria-hidden="true" />
          Candidates
        </NavLink>
        <NavLink to="/candidates/import">
          <FileUp size={16} aria-hidden="true" />
          Import
        </NavLink>
      </nav>
    </header>
  )
}

export default Topbar
