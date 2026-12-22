import { useState, useRef, useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  CheckSquare,
  FolderKanban,
  Users,
  BarChart3,
  Bell,
  Settings,
  ChevronsUpDown,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
  Plus,
  Sun,
  Moon,
  LogOut,
  Check,
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useUI } from '../state/UIContext.jsx';
import { useSocket } from '../hooks/useSocket.js';
import { Avatar } from '../components/ui/Avatar.jsx';
import styles from './AppShell.module.css';

export function AppShell() {
  const { orgId, projectId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const { theme, toggleTheme, mobileMenuOpen, setMobileMenuOpen } = useUI();

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const switcherRef = useRef(null);

  // Wire live Socket.IO events scoped to active workspace & project
  useSocket({ orgId, projectId });

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, setMobileMenuOpen]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const orgsQuery = useQuery({
    queryKey: ['organizations'],
    queryFn: async () => (await api.get('/organizations?limit=50')).data.data,
  });

  const currentOrgQuery = useQuery({
    queryKey: ['org', orgId],
    queryFn: async () => (await api.get(`/organizations/${orgId}`)).data.data,
    enabled: Boolean(orgId),
  });

  const projectsQuery = useQuery({
    queryKey: ['org', orgId, 'projects', 'sidebar'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/projects?limit=15`)).data.data,
    enabled: Boolean(orgId),
  });

  const notificationsQuery = useQuery({
    queryKey: ['org', orgId, 'notifications', 'count'],
    queryFn: async () =>
      (await api.get(`/organizations/${orgId}/notifications?unread=true&limit=1`)).data.meta
        ?.unreadCount || 0,
    enabled: Boolean(orgId),
    refetchInterval: 60000,
  });

  const orgs = orgsQuery.data || [];
  const currentOrg = currentOrgQuery.data;
  const isAdmin = currentOrg?.role === 'owner' || currentOrg?.role === 'admin';
  const sidebarProjects = (projectsQuery.data || []).filter((p) => p.status !== 'archived');
  const unreadCount = notificationsQuery.data || 0;

  const handleSwitchWorkspace = (targetOrgId) => {
    setSwitcherOpen(false);
    if (targetOrgId !== orgId) {
      // SRS Section 12: Reset query cache on workspace switch to avoid tenant bleed
      queryClient.removeQueries({ queryKey: ['org'] });
      navigate(`/w/${targetOrgId}/dashboard`);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const activeProject = sidebarProjects.find((p) => p.id === projectId);
  const pathParts = location.pathname.split('/').filter(Boolean);
  const pageSegment = pathParts[2] || 'dashboard';
  const pageLabels = {
    dashboard: 'Overview',
    'my-tasks': 'My Tasks',
    projects: 'Projects',
    team: 'Team Members',
    analytics: 'Analytics',
    notifications: 'Notifications',
    settings: 'Settings',
  };

  const navClass = ({ isActive }) =>
    `${styles.navItem} ${isActive ? styles.navItemActive : ''}`;

  return (
    <div className={styles.shell}>
      {mobileMenuOpen ? (
        <div
          className={styles.mobileOverlay}
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside className={`${styles.sidebar} ${mobileMenuOpen ? styles.sidebarOpen : ''}`}>
        <div className={styles.brandRow}>
          <Link to={orgId ? `/w/${orgId}/dashboard` : '/workspaces'} className={styles.brandLink}>
            <span className={styles.brandMark} aria-hidden="true">
              C
            </span>
            <span>Cadence</span>
          </Link>
          <button
            type="button"
            className={styles.mobileMenuBtn}
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        </div>

        <div className={styles.switcherWrap} ref={switcherRef}>
          <button
            type="button"
            className={styles.switcherBtn}
            onClick={() => setSwitcherOpen((prev) => !prev)}
            aria-expanded={switcherOpen}
            aria-haspopup="listbox"
          >
            <div style={{ minWidth: 0 }}>
              <span className={`${styles.switcherName} truncate`}>
                {currentOrg?.name || 'Select workspace'}
              </span>
              {currentOrg?.role ? (
                <span className={styles.switcherRole}>{currentOrg.role}</span>
              ) : null}
            </div>
            <ChevronsUpDown size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          </button>

          {switcherOpen ? (
            <div className={styles.switcherMenu} role="listbox">
              {orgs.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={styles.switcherItem}
                  onClick={() => handleSwitchWorkspace(o.id)}
                >
                  <span className="truncate">{o.name}</span>
                  {o.id === orgId ? (
                    <Check size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  ) : null}
                </button>
              ))}
              <hr className="divider" style={{ margin: '4px 0' }} />
              <button
                type="button"
                className={styles.switcherItem}
                onClick={() => {
                  setSwitcherOpen(false);
                  navigate('/workspaces');
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--accent-text)' }}>
                  <Plus size={14} /> Manage / create workspace
                </span>
              </button>
            </div>
          ) : null}
        </div>

        {orgId ? (
          <nav className={styles.nav} aria-label="Primary navigation">
            <NavLink to={`/w/${orgId}/dashboard`} className={navClass}>
              <LayoutDashboard size={16} />
              <span>Overview</span>
            </NavLink>
            <NavLink to={`/w/${orgId}/my-tasks`} className={navClass}>
              <CheckSquare size={16} />
              <span>My Tasks</span>
            </NavLink>
            <NavLink to={`/w/${orgId}/projects`} className={navClass} end>
              <FolderKanban size={16} />
              <span>Projects</span>
            </NavLink>
            <NavLink to={`/w/${orgId}/team`} className={navClass}>
              <Users size={16} />
              <span>Team Members</span>
            </NavLink>
            {isAdmin ? (
              <NavLink to={`/w/${orgId}/analytics`} className={navClass}>
                <BarChart3 size={16} />
                <span>Analytics</span>
              </NavLink>
            ) : null}
            <NavLink to={`/w/${orgId}/notifications`} className={navClass}>
              <Bell size={16} />
              <span>Notifications</span>
              {unreadCount > 0 ? (
                <span className={`${styles.navBadge} tabular-nums`}>{unreadCount}</span>
              ) : null}
            </NavLink>
            <NavLink to={`/w/${orgId}/settings`} className={navClass}>
              <Settings size={16} />
              <span>Settings</span>
            </NavLink>

            {sidebarProjects.length > 0 ? (
              <div className={styles.navSection}>
                <button
                  type="button"
                  className={styles.navSectionHeader}
                  onClick={() => setProjectsExpanded((p) => !p)}
                  aria-expanded={projectsExpanded}
                >
                  <span>Active Projects</span>
                  {projectsExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>
                {projectsExpanded
                  ? sidebarProjects.slice(0, 8).map((p) => (
                      <NavLink
                        key={p.id}
                        to={`/w/${orgId}/projects/${p.id}`}
                        className={navClass}
                      >
                        <span className={styles.projectDot} aria-hidden="true" />
                        <span className="truncate">{p.name}</span>
                      </NavLink>
                    ))
                  : null}
              </div>
            ) : null}
          </nav>
        ) : (
          <div className={styles.nav} />
        )}

        <div className={styles.sidebarFooter}>
          <div className={styles.userCard}>
            <Avatar name={user?.name} src={user?.avatar} size={28} />
            <div className={styles.userInfo}>
              <div className={`${styles.userName} truncate`}>{user?.name}</div>
              <div className={`${styles.userEmail} truncate`}>{user?.email}</div>
            </div>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className={styles.mainWrap}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <button
              type="button"
              className={styles.mobileMenuBtn}
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={16} />
            </button>
            <div className={styles.breadcrumbs}>
              {currentOrg ? (
                <span className="truncate" style={{ maxWidth: 160 }}>
                  {currentOrg.name}
                </span>
              ) : null}
              {currentOrg ? <span>/</span> : null}
              {activeProject ? (
                <>
                  <Link to={`/w/${orgId}/projects`}>Projects</Link>
                  <span>/</span>
                  <span className={`${styles.crumbCurrent} truncate`}>{activeProject.name}</span>
                </>
              ) : (
                <span className={styles.crumbCurrent}>
                  {pageLabels[pageSegment] || 'Workspace'}
                </span>
              )}
            </div>
          </div>

          <div className={styles.topbarRight}>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            {orgId ? (
              <Link
                to={`/w/${orgId}/notifications`}
                className={styles.iconBtn}
                title="Notifications"
                aria-label="Notifications"
              >
                <Bell size={16} />
                {unreadCount > 0 ? <span className={styles.unreadDot} /> : null}
              </Link>
            ) : null}
            <Link
              to="/settings/profile"
              title="Profile settings"
              aria-label="Profile settings"
              style={{ display: 'inline-flex', marginLeft: 4 }}
            >
              <Avatar name={user?.name} src={user?.avatar} size={28} />
            </Link>
          </div>
        </header>

        <main className={styles.content}>
          <Outlet context={{ currentOrg, isAdmin }} />
        </main>
      </div>
    </div>
  );
}
