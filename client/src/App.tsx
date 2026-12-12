import { Compass, LogOut, Settings, Ticket } from 'lucide-react'
import { useEffect } from 'react'
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { Brand, Notice } from './components/ui'
import { AdminEvents } from './features/admin'
import { AuthPage, Protected } from './features/auth'
import { useLogout, useSession } from './features/session'
import { Bookings } from './features/bookings'
import { Discovery, EventDetails } from './features/events'
import { message } from './lib/api'

function Layout() {
  const session = useSession()
  const logout = useLogout()
  const { pathname } = useLocation()
  useEffect(() => {
    document.documentElement.scrollTop = 0
  }, [pathname])
  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header className="site-header">
        <div className="wrap header-inner">
          <Brand />
          <nav className="site-nav" aria-label="Main navigation">
            <NavLink to="/events">
              <Compass size={17} /> Events
            </NavLink>
            <NavLink to="/bookings">
              <Ticket size={17} /> My bookings
            </NavLink>
            {session.data?.role === 'ADMIN' && (
              <NavLink to="/admin/events">
                <Settings size={17} /> Manage events
              </NavLink>
            )}
          </nav>
          <div className="account">
            <span>{session.data?.name}</span>
            <button
              className="icon-button"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
            >
              <LogOut size={19} />
            </button>
          </div>
        </div>
      </header>
      {logout.isError && (
        <div className="wrap">
          <Notice error>{message(logout.error)}</Notice>
        </div>
      )}
      <Outlet />
      <footer className="wrap site-footer">
        <Brand />
        <span>Discover events. Book tickets.</span>
      </footer>
    </>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/events" replace />} />
      <Route path="/login" element={<AuthPage key="login" />} />
      <Route path="/register" element={<AuthPage key="register" register />} />
      <Route element={<Protected />}>
        <Route element={<Layout />}>
          <Route path="/events" element={<Discovery />} />
          <Route path="/events/:id" element={<EventDetails />} />
          <Route path="/bookings" element={<Bookings />} />
          <Route element={<Protected admin />}>
            <Route
              path="/admin"
              element={<Navigate to="/admin/events" replace />}
            />
            <Route path="/admin/events" element={<AdminEvents />} />
          </Route>
          <Route
            path="*"
            element={
              <main className="wrap page" id="main-content">
                <div className="state">
                  <h1>Page not found</h1>
                  <Link to="/events" className="button light">
                    Back to events
                  </Link>
                </div>
              </main>
            }
          />
        </Route>
      </Route>
    </Routes>
  )
}
