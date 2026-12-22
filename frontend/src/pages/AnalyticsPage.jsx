import { useOutletContext, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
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
import { Badge } from '../components/ui/Badge.jsx';
import { Avatar } from '../components/ui/Avatar.jsx';
import { ErrorState, Skeleton } from '../components/ui/States.jsx';
import { PROJECT_STATUS_META, formatDate, extractErrorMessage } from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function AnalyticsPage() {
  const { orgId } = useParams();
  const { isAdmin } = useOutletContext() || {};

  const analyticsQuery = useQuery({
    queryKey: ['org', orgId, 'analytics', 'full'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/analytics`)).data.data,
    enabled: Boolean(orgId && isAdmin),
  });

  if (!isAdmin) {
    return (
      <ErrorState
        title="Admin access required"
        description="Workspace-wide analytics are available to organization owners and admins. View scoped project metrics inside each project."
      />
    );
  }

  if (analyticsQuery.isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Skeleton height={80} />
        <Skeleton height={280} />
      </div>
    );
  }

  if (analyticsQuery.isError) {
    return (
      <ErrorState
        description={extractErrorMessage(analyticsQuery.error)}
        onRetry={() => analyticsQuery.refetch()}
      />
    );
  }

  const data = analyticsQuery.data;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="page-subtitle">
            Live MongoDB aggregations excluding archived and deleted projects. Task counts reflect
            workload volume, not individual productivity.
          </p>
        </div>
      </div>

      <div className={styles.summaryStrip}>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Active projects</span>
          <span className={styles.summaryValue}>{data.activeProjects}</span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Total tasks</span>
          <span className={styles.summaryValue}>{data.summary.totalTasks}</span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Completed</span>
          <span className={styles.summaryValue}>{data.summary.completedTasks}</span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Overdue</span>
          <span
            className={styles.summaryValue}
            style={data.summary.overdueTasks > 0 ? { color: 'var(--error-text)' } : undefined}
          >
            {data.summary.overdueTasks}
          </span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Completion rate</span>
          <span className={styles.summaryValue}>{data.summary.completionRate}%</span>
        </div>
      </div>

      <div className={styles.chartGrid}>
        <section className="surface-panel">
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Tasks by status</h2>
          </div>
          <div className={styles.panelBody} style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.byStatus} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="surface-panel">
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Tasks by priority</h2>
          </div>
          <div className={styles.panelBody} style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.byPriority} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill="#52525b" radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className={styles.twoCol}>
        <section className="surface-panel" style={{ overflow: 'hidden' }}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Project completion</h2>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Completion</th>
                  <th>Overdue</th>
                  <th>Deadline</th>
                </tr>
              </thead>
              <tbody>
                {data.projectProgress.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                      No active projects.
                    </td>
                  </tr>
                ) : (
                  data.projectProgress.map((p) => (
                    <tr key={p.id}>
                      <td className={styles.primaryCell}>{p.name}</td>
                      <td>
                        <Badge tone={PROJECT_STATUS_META[p.status]?.tone} dot>
                          {PROJECT_STATUS_META[p.status]?.label}
                        </Badge>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className={styles.progressTrack} style={{ maxWidth: 90 }}>
                            <div className={styles.progressFill} style={{ width: `${p.progress}%` }} />
                          </div>
                          <span className="tabular-nums">{p.progress}%</span>
                        </div>
                      </td>
                      <td className="tabular-nums" style={p.overdueTasks > 0 ? { color: 'var(--error-text)' } : undefined}>
                        {p.overdueTasks}
                      </td>
                      <td className="tabular-nums">{formatDate(p.dueAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="surface-panel" style={{ overflow: 'hidden' }}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Assigned workload distribution</h2>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Assignee</th>
                  <th>Pending</th>
                  <th>Done</th>
                  <th>Overdue</th>
                </tr>
              </thead>
              <tbody>
                {data.workload.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                      No tasks found.
                    </td>
                  </tr>
                ) : (
                  data.workload.map((w) => (
                    <tr key={w.userId || 'unassigned'}>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Avatar name={w.name} src={w.avatar} size={22} />
                          <span className={styles.primaryCell}>{w.name}</span>
                        </span>
                      </td>
                      <td className="tabular-nums">{w.pending}</td>
                      <td className="tabular-nums">{w.completed}</td>
                      <td className="tabular-nums" style={w.overdue > 0 ? { color: 'var(--error-text)' } : undefined}>
                        {w.overdue}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
