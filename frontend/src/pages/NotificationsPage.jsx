import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, AtSign, AlertTriangle, UserCheck, Clock } from 'lucide-react';
import { api } from '../services/api.js';
import { useUI } from '../state/UIContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/States.jsx';
import { formatRelativeTime, extractErrorMessage } from '../utils/format.js';
import styles from './WorkspacePages.module.css';

function iconForType(type) {
  if (type === 'comment_mention') return <AtSign size={15} style={{ color: 'var(--accent)' }} />;
  if (type === 'task_overdue') return <AlertTriangle size={15} style={{ color: 'var(--error)' }} />;
  if (type?.includes('deadline')) return <Clock size={15} style={{ color: 'var(--warning)' }} />;
  if (type === 'task_assigned') return <UserCheck size={15} style={{ color: 'var(--info)' }} />;
  return <Bell size={15} style={{ color: 'var(--text-muted)' }} />;
}

export function NotificationsPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const { pushToast } = useUI();
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const notifQuery = useQuery({
    queryKey: ['org', orgId, 'notifications', 'inbox', unreadOnly],
    queryFn: async () => {
      const qs = unreadOnly ? '?unread=true&limit=50' : '?limit=50';
      return (await api.get(`/organizations/${orgId}/notifications${qs}`)).data;
    },
    enabled: Boolean(orgId),
  });

  const markMutation = useMutation({
    mutationFn: async ({ id, read }) =>
      api.patch(`/organizations/${orgId}/notifications/${id}`, { read }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'notifications'] });
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const readAllMutation = useMutation({
    mutationFn: async () => api.post(`/organizations/${orgId}/notifications/read-all`),
    onSuccess: () => {
      pushToast('All notifications marked read', 'success');
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'notifications'] });
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const items = notifQuery.data?.data || [];
  const unreadCount = notifQuery.data?.meta?.unreadCount || 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Notifications</h1>
          <p className="page-subtitle">
            {unreadCount > 0 ? `${unreadCount} unread alert(s) in this workspace.` : 'You are all caught up.'}
          </p>
        </div>
        <div className="page-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setUnreadOnly((prev) => !prev)}
          >
            {unreadOnly ? 'Show all' : 'Unread only'}
          </Button>
          {unreadCount > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => readAllMutation.mutate()}
              loading={readAllMutation.isPending}
            >
              <CheckCheck size={14} /> Mark all read
            </Button>
          ) : null}
        </div>
      </div>

      <div className="surface-panel" style={{ overflow: 'hidden' }}>
        {notifQuery.isLoading ? (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Skeleton height={52} />
            <Skeleton height={52} />
          </div>
        ) : notifQuery.isError ? (
          <ErrorState
            description={extractErrorMessage(notifQuery.error)}
            onRetry={() => notifQuery.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="All caught up"
            description="Notifications for task assignments, status changes, mentions, and due reminders will appear here."
          />
        ) : (
          <div>
            {items.map((n) => (
              <div
                key={n.id}
                className={styles.listRow}
                style={{
                  padding: '13px 16px',
                  background: n.read ? 'transparent' : 'var(--accent-subtle)',
                  cursor: n.projectId ? 'pointer' : 'default',
                }}
                onClick={() => {
                  if (!n.read) markMutation.mutate({ id: n.id, read: true });
                  if (n.projectId) {
                    const target = n.taskId
                      ? `/w/${orgId}/projects/${n.projectId}?task=${n.taskId}`
                      : `/w/${orgId}/projects/${n.projectId}`;
                    navigate(target);
                  }
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 11, flex: 1, minWidth: 0 }}>
                  <span style={{ marginTop: 2 }}>{iconForType(n.type)}</span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: n.read ? 400 : 500 }}>
                      {n.message}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      {formatRelativeTime(n.createdAt)}
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    markMutation.mutate({ id: n.id, read: !n.read });
                  }}
                >
                  {n.read ? 'Mark unread' : 'Mark read'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
