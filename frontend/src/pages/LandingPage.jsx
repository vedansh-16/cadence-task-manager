import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Columns3,
  BellRing,
  Users,
  GitBranch,
  BarChart3,
  ArrowRight,
  LayoutDashboard,
  CheckSquare,
  FolderKanban,
} from 'lucide-react';
import { Button } from '../components/ui/Button.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { useAuth } from '../state/AuthContext.jsx';
import styles from './LandingPage.module.css';

const FEATURES = [
  {
    icon: ShieldCheck,
    title: 'Multi-tenant RBAC & private projects',
    desc: 'Workspace-scoped permissions with Owner, Admin, project-scoped Manager, and Member roles enforced on every API route and Socket.IO room.',
  },
  {
    icon: Columns3,
    title: 'Persistent Kanban with optimistic locking',
    desc: 'Four fixed stages backed by numeric gap ranks, boardVersion serialization, real-time synchronization, and keyboard-accessible task moves.',
  },
  {
    icon: BellRing,
    title: 'Durable reminders & notification inbox',
    desc: 'External scheduler triggers lease-locked MongoDB jobs with retries, idempotency keys, and suppression for completed or reassigned tasks.',
  },
  {
    icon: Users,
    title: 'Structured collaboration',
    desc: 'Plain-text comments with validated member mentions, bounded checklists, append-only activity logs, and magic-byte verified private attachments.',
  },
  {
    icon: GitBranch,
    title: 'Hardened session architecture',
    desc: 'In-memory access JWTs paired with rotating HttpOnly refresh cookies, token-family reuse detection, and PKCE Google OAuth.',
  },
  {
    icon: BarChart3,
    title: 'Database-backed analytics',
    desc: 'Real MongoDB aggregation pipelines report status distribution, overdue counts, workload balance, and project completion percentages.',
  },
];

export function LandingPage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            C
          </span>
          <span>Cadence</span>
        </Link>
        <div className={styles.navActions}>
          {isAuthenticated ? (
            <Link to="/workspaces">
              <Button size="sm">Open workspaces</Button>
            </Link>
          ) : (
            <>
              <Link to="/login">
                <Button variant="ghost" size="sm">
                  Sign in
                </Button>
              </Link>
              <Link to="/register">
                <Button size="sm">Get started</Button>
              </Link>
            </>
          )}
        </div>
      </header>

      <main className={styles.main}>
        <section className={styles.hero}>
          <div className={styles.eyebrow}>Multi-tenant task &amp; collaboration platform</div>
          <h1 className={styles.title}>
            Focused project coordination with strict workspace isolation.
          </h1>
          <p className={styles.subtitle}>
            Cadence replaces scattered threads and spreadsheets with private projects, persistent
            Kanban ordering, real-time updates, and auditable deadline reminders—engineered on
            MERN with modular boundaries.
          </p>
          <div className={styles.ctaRow}>
            <Link to={isAuthenticated ? '/workspaces' : '/register'}>
              <Button size="lg">
                {isAuthenticated ? 'Go to workspaces' : 'Create workspace'}{' '}
                <ArrowRight size={15} />
              </Button>
            </Link>
            <Link to="/login">
              <Button variant="secondary" size="lg">
                Sign in
              </Button>
            </Link>
          </div>
        </section>

        <section className={styles.previewFrame} aria-label="Workspace board layout preview">
          <div className={styles.previewTopbar}>
            <span>Northstar Digital / Projects / E-commerce Platform Redesign</span>
            <span className="tabular-nums">Board v4</span>
          </div>
          <div className={styles.previewGrid}>
            <div className={styles.previewSidebar}>
              <div className={styles.previewNavItem}>
                <LayoutDashboard size={13} /> Overview
              </div>
              <div className={styles.previewNavItem}>
                <CheckSquare size={13} /> My Tasks
              </div>
              <div className={`${styles.previewNavItem} ${styles.previewNavActive}`}>
                <FolderKanban size={13} /> Projects
              </div>
            </div>
            <div className={styles.previewBoard}>
              <div className={styles.previewCol}>
                <div className={styles.previewColHead}>
                  <span>To Do</span>
                  <span className="tabular-nums">2</span>
                </div>
                <div className={styles.previewCard}>
                  <span>Audit checkout form validation edge cases</span>
                  <Badge tone="warning">High</Badge>
                </div>
                <div className={styles.previewCard}>
                  <span>Implement sticky order summary on tablet</span>
                  <Badge tone="info">Medium</Badge>
                </div>
              </div>
              <div className={styles.previewCol}>
                <div className={styles.previewColHead}>
                  <span>In Progress</span>
                  <span className="tabular-nums">2</span>
                </div>
                <div className={styles.previewCard}>
                  <span>Build server-side cart reconciliation API</span>
                  <Badge tone="danger">Urgent</Badge>
                </div>
                <div className={styles.previewCard}>
                  <span>Design product filter drawer interactions</span>
                  <Badge tone="info">Medium</Badge>
                </div>
              </div>
              <div className={styles.previewCol}>
                <div className={styles.previewColHead}>
                  <span>In Review</span>
                  <span className="tabular-nums">1</span>
                </div>
                <div className={styles.previewCard}>
                  <span>Verify tax calculation webhooks in staging</span>
                  <Badge tone="warning">High</Badge>
                </div>
              </div>
              <div className={styles.previewCol}>
                <div className={styles.previewColHead}>
                  <span>Completed</span>
                  <span className="tabular-nums">2</span>
                </div>
                <div className={styles.previewCard}>
                  <span>Migrate spacing tokens to CSS variables</span>
                  <Badge tone="success">Done</Badge>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.featuresGrid} aria-label="Core capabilities">
          {FEATURES.map(({ icon: Icon, title, desc }) => (
            <div key={title} className={styles.featureItem}>
              <div className={styles.featureIcon}>
                <Icon size={16} />
              </div>
              <h2 className={styles.featureTitle}>{title}</h2>
              <p className={styles.featureDesc}>{desc}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className={styles.footer}>
        <span>Cadence — Built strictly to Task_Management_SRS.pdf v1.0</span>
        <span>MERN · Socket.IO · MongoDB Transactions · OpenAPI</span>
      </footer>
    </div>
  );
}
