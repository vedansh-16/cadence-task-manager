import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckSquare, Search } from 'lucide-react';
import { api } from '../services/api.js';
import { Badge } from '../components/ui/Badge.jsx';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/States.jsx';
import {
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  formatDate,
  extractErrorMessage,
} from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function MyTasksPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();

  const [tab, setTab] = useState('active');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');

  const tasksQuery = useQuery({
    queryKey: ['org', orgId, 'my-tasks', tab, search, priority],
    queryFn: async () => {
      const params = new URLSearchParams({ tab, limit: '50' });
      if (search.trim()) params.set('q', search.trim());
      if (priority) params.set('priority', priority);
      return (await api.get(`/organizations/${orgId}/my-tasks?${params}`)).data.data;
    },
    enabled: Boolean(orgId),
  });

  const tasks = tasksQuery.data || [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">My Tasks</h1>
          <p className="page-subtitle">
            All tasks assigned to you in this workspace, evaluated using UTC deadlines.
          </p>
        </div>
      </div>

      <div className={styles.tabs} role="tablist">
        {[
          { key: 'active', label: 'Active' },
          { key: 'overdue', label: 'Overdue' },
          { key: 'upcoming', label: 'Upcoming (7d)' },
          { key: 'completed', label: 'Completed' },
          { key: 'all', label: 'All' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`${styles.tabBtn} ${tab === item.key ? styles.tabBtnActive : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className={styles.toolbar}>
        <div className={styles.toolbarGroup}>
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} />
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search my tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className={styles.filterSelect}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            aria-label="Filter by priority"
          >
            <option value="">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }} className="tabular-nums">
          {tasks.length} task{tasks.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="surface-panel" style={{ overflow: 'hidden' }}>
        {tasksQuery.isLoading ? (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Skeleton height={42} />
            <Skeleton height={42} />
            <Skeleton height={42} />
          </div>
        ) : tasksQuery.isError ? (
          <ErrorState
            description={extractErrorMessage(tasksQuery.error)}
            onRetry={() => tasksQuery.refetch()}
          />
        ) : tasks.length === 0 ? (
          <EmptyState
            icon={CheckSquare}
            title="No tasks here"
            description="No assigned tasks match the selected tab and filters."
          />
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Due (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr
                    key={t.id}
                    className={styles.tableRowClickable}
                    onClick={() => navigate(`/w/${orgId}/projects/${t.projectId}?task=${t.id}`)}
                  >
                    <td className={styles.primaryCell}>
                      {t.title}
                      {t.isOverdue ? (
                        <Badge tone="danger" style={{ marginLeft: 8 }}>
                          Overdue
                        </Badge>
                      ) : null}
                    </td>
                    <td>{t.projectName || '—'}</td>
                    <td>
                      <Badge tone={t.status === 'completed' ? 'success' : 'neutral'} dot>
                        {TASK_STATUS_META[t.status]?.label}
                      </Badge>
                    </td>
                    <td>
                      <Badge tone={TASK_PRIORITY_META[t.priority]?.tone}>
                        {TASK_PRIORITY_META[t.priority]?.label}
                      </Badge>
                    </td>
                    <td
                      className="tabular-nums"
                      style={t.isOverdue ? { color: 'var(--error-text)', fontWeight: 500 } : undefined}
                    >
                      {formatDate(t.dueAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
