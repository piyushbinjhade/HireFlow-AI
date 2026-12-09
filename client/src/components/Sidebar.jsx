import {
  Bot,
  BriefcaseBusiness,
  FileUp,
  FileText,
  LayoutDashboard,
  UsersRound,
} from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'

const navigation = [
  { label: 'Overview', Icon: LayoutDashboard, to: '/' },
  { label: 'AI Assistant', Icon: Bot, to: '/assistant' },
  { label: 'Jobs', Icon: BriefcaseBusiness, to: '/jobs' },
  { label: 'Candidates', Icon: UsersRound, to: '/candidates' },
  { label: 'Import Candidates', Icon: FileUp, to: '/candidates/import' },
  { label: 'Documents', Icon: FileText, to: '/documents' },
]

function Brand() {
  return (
    <NavLink className="brand" to="/" aria-label="HireFlow AI home">
      <span className="brand-mark" aria-hidden="true">H</span>
      <span className="brand-name">hireflow<span>ai</span></span>
    </NavLink>
  )
}

function Sidebar() {
  const { user } = useAuth()
  const avatar = user?.name
    ?.split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'HF'

  return (
    <aside className="app-sidebar">
      <Brand />
      <div className="workspace-switcher">
        <span className="workspace-avatar" aria-hidden="true">N</span>
        <span className="workspace-copy">
          <strong>Recruiting workspace</strong>
          <small>Workspace</small>
        </span>
      </div>

      <nav className="primary-navigation" aria-label="Main navigation">
        <span className="navigation-label">WORKSPACE</span>
        {navigation.map(({ label, Icon, to }) => (
          <NavLink
            className={({ isActive }) => `navigation-link${isActive ? ' active' : ''}`}
            to={to}
            end={to === '/' || to === '/candidates'}
            key={label}
          >
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <div className="sidebar-note">
          <span className="sidebar-note-mark" aria-hidden="true">HF</span>
          <p>Build a stronger team, one great hire at a time.</p>
        </div>
        <div className="sidebar-profile">
          <span className="profile-avatar" aria-hidden="true">{avatar}</span>
          <span className="profile-copy">
            <strong>{user?.name}</strong>
            <small>{user?.role}</small>
          </span>
        </div>
      </div>
    </aside>
  )
}

export default Sidebar
