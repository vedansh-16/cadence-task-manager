import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Calendar, Clock } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Avatar } from '../components/ui/Avatar.jsx';
import { ErrorState, Skeleton } from '../components/ui/States.jsx';
import {
  PROJECT_STATUS_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  formatDate,
  formatRelativeTime,
  formatActivityAction,
  extractErrorMessage,
} from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function DashboardPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentOrg, isAdmin } = useOutletContext() || {};

  const analyticsQuery = useQuery({
    queryKey: ['org', orgId, 'analytics', 'overview'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/analytics`)).data.data,
    enabled: Boolean(orgId && isAdmin),
  });

  const projectsQuery = useQuery({
    queryKey: ['org', orgId, 'projects', 'overview'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/projects?limit=10`)).data.data,
    enabled: Boolean(orgId),
  });

  const myTasksQuery = useQuery({
    queryKey: ['org', orgId, 'my-tasks', 'overview'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/my-tasks?tab=active&limit=8`)).data.data,
    enabled: Boolean(orgId),
  });

  const isLoading = projectsQuery.isLoading || myTasksQuery.isLoading || (isAdmin && analyticsQuery.isLoading);
  const analytics = analyticsQuery.data;
  const projects = projectsQuery.data || [];
  const myTasks = myTasksQuery.data || [];

  const summary = isAdmin && analytics
    ? [
        { label: 'Active projects', value: analytics.activeProjects },
        { label: 'Total tasks', value: analytics.summary.totalTasks },
        { label: 'Completed', value: analytics.summary.completedTasks },
        { label: 'Pending', value: analytics.summary.pendingTasks },
        { label: 'Overdue', value: analytics.summary.overdueTasks, danger: analytics.summary.overdueTasks > 0 },
      ]
    : [
        { label: 'Visible projects', value: projects.length },
        { label: 'My active tasks', value: myTasks.length },
        { label: 'My overdue', value: myTasks.filter((t) => t.isOverdue).length, danger: myTasks.some((t) => t.isOverdue) },
        { label: 'In review', value: myTasks.filter((t) => t.status === 'in_review').length },
        { label: 'Urgent', value: myTasks.filter((t) => t.priority === 'urgent').length },
      ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-subtitle">
            {currentOrg ? `${currentOrg.name} · ` : ''}Signed in as {user?.name} ({currentOrg?.role || 'member'})
          </p>
        </div>
        <div className="page-actions">
          <Link
            to={`/w/${orgId}/my-tasks`}
            style={{ fontSize: 13, color: 'var(--accent-text)', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 500 }}
          >
            View my tasks <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {projectsQuery.isError ? (
        <ErrorState
          description={extractErrorMessage(projectsQuery.error)}
          onRetry={() => {
            projectsQuery.refetch();
            myTasksQuery.refetch();
            if (isAdmin) analyticsQuery.refetch();
          }}
        />
      ) : (
        <>
          <div className={styles.summaryStrip} role="region" aria-label="Workspace summary metrics">
            {summary.map((item) => (
              <div key={item.label} className={styles.summaryCell}>
                <span className={styles.summaryLabel}>{item.label}</span>
                {isLoading ? (
                  <Skeleton width={48} height={26} style={{ marginTop: 4 }} />
                ) : (
                  <span
                    className={styles.summaryValue}
                    style={item.danger ? { color: 'var(--error-text)' } : undefined}
                  >
                    {item.value}
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className={styles.twoCol}>
            <section className="surface-panel">
              <div className={styles.panelHeader}>
                <h2 className={styles.panelTitle}>Project progress</h2>
                <Link
                  to={`/w/${orgId}/projects`}
                  style={{ fontSize: 12, color: 'var(--accent-text)', fontWeight: 500 }}
                >
                  All projects
                </Link>
              </div>
              <div className={styles.tableWrap}>
                {projectsQuery.isLoading ? (
                  <div style={{ padding: 16 }}>
                    <Skeleton height={120} />
                  </div>
                ) : projects.length === 0 ? (
                  <p style={{ padding: 20, fontSize: 13, color: 'var(--text-muted)' }}>
                    No projects visible in this workspace yet.
                  </p>
                ) : (
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Project</th>
                        <th>Status</th>
                        <th>Progress</th>
                        <th>Deadline</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.slice(0, 6).map((p) => {
                        const statusMeta = PROJECT_STATUS_META[p.status] || PROJECT_STATUS_META.active;
                        return (
                          <tr
                            key={p.id}
                            className={styles.tableRowClickable}
                            onClick={() => navigate(`/w/${orgId}/projects/${p.id}`)}
                          >
                            <td className={styles.primaryCell}>{p.name}</td>
                            <td>
                              <Badge tone={statusMeta.tone} dot>
                                {statusMeta.label}
                              </Badge>
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <div className={styles.progressTrack} style={{ maxWidth: 96 }}>
                                  <div
                                    className={styles.progressFill}
                                    style={{ width: `${p.progress}%` }}
                                  />
                                </div>
                                <span className="tabular-nums" style={{ fontSize: 12 }}>
                                  {p.progress}%
                                </span>
                              </div>
                            </td>
                            <td className="tabular-nums">{formatDate(p.dueAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>

            <section className="surface-panel">
              <div className={styles.panelHeader}>
                <h2 className={styles.panelTitle}>
                  {isAdmin ? 'Tasks by status' : 'My assigned tasks'}
                </h2>
                {isAdmin ? (
                  <Link
                    to={`/w/${orgId}/analytics`}
                    style={{ fontSize: 12, color: 'var(--accent-text)', fontWeight: 500 }}
                  >
                    Full analytics
                  </Link>
                ) : null}
              </div>
              <div className={styles.panelBody}>
                {isAdmin && analytics ? (
                  <div style={{ width: '100%', height: 220 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={analytics.byStatus}
                        margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-default)',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                        />
                        <Bar dataKey="count" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={42} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : myTasks.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    You have no active assigned tasks in this workspace.
                  </p>
                ) : (
                  <div>
                    {myTasks.slice(0, 6).map((t) => (
                      <div
                        key={t.id}
                        className={styles.listRow}
                        style={{ padding: '8px 0', cursor: 'pointer' }}
                        onClick={() => navigate(`/w/${orgId}/projects/${t.projectId}?task=${t.id}`)}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="truncate" style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                            {t.title}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {t.projectName} · {TASK_STATUS_META[t.status]?.label}
                          </div>
                        </div>
                        <Badge tone={TASK_PRIORITY_META[t.priority]?.tone}>
                          {TASK_PRIORITY_META[t.priority]?.label}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className={styles.twoCol}>
            <section className="surface-panel">
              <div className={styles.panelHeader}>
                <h2 className={styles.panelTitle}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Calendar size={14} /> Upcoming deadlines (next 7 days)
                  </span>
                </h2>
              </div>
              <div>
                {(isAdmin ? analytics?.upcomingDeadlines || [] : myTasks.filter((t) => t.dueAt && !t.isOverdue)).length === 0 ? (
                  <p style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
                    No upcoming deadlines in the next 7 days.
                  </p>
                ) : (
                  (isAdmin
                    ? analytics?.upcomingDeadlines || []
                    : myTasks.filter((t) => t.dueAt && !t.isOverdue)
                  )
                    .slice(0, 6)
                    .map((t) => (
                      <div
                        key={t.id}
                        className={styles.listRow}
                        style={{ cursor: 'pointer' }}
                        onClick={() => navigate(`/w/${orgId}/projects/${t.projectId}?task=${t.id}`)}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="truncate" style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                            {t.title}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {t.projectName}
                          </div>
                        </div>
                        <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {formatDate(t.dueAt)}
                        </span>
                      </div>
                    ))
                )}
              </div>
            </section>

            <section className="surface-panel">
              <div className={styles.panelHeader}>
                <h2 className={styles.panelTitle}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Clock size={14} /> {isAdmin ? 'Recent activity' : 'Personal workload'}
                  </span>
                </h2>
              </div>
              <div>
                {isAdmin && analytics ? (
                  (analytics.recentActivity || []).length === 0 ? (
                    <p style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
                      No activity logged yet.
                    </p>
                  ) : (
                    analytics.recentActivity.slice(0, 6).map((act) => (
                      <div key={act.id} className={styles.listRow}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <Avatar name={act.actor?.name} size={22} />
                          <span className="truncate" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                              {act.actor?.name}
                            </strong>{' '}
                            {formatActivityAction(act.action, act.changes)}
                          </span>
                        </div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {formatRelativeTime(act.createdAt)}
                        </span>
                      </div>
                    ))
                  )
                ) : (
                  <div style={{ padding: 16, fontSize: 13, color: 'var(--text-secondary)' }}>
                    You currently have <strong>{myTasks.length}</strong> active task(s) assigned
                    across <strong>{projects.length}</strong> visible project(s).
                  </div>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
