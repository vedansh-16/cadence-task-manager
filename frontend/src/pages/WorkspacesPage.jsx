import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, ArrowRight, Users, LogOut } from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useUI } from '../state/UIContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input, Textarea } from '../components/ui/Input.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Modal } from '../components/ui/Modal.jsx';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/States.jsx';
import { extractErrorMessage } from '../utils/format.js';

export function WorkspacesPage() {
  const { user, logout } = useAuth();
  const { pushToast } = useUI();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );

  const orgsQuery = useQuery({
    queryKey: ['organizations'],
    queryFn: async () => (await api.get('/organizations?limit=50')).data.data,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      (await api.post('/organizations', { name: name.trim(), description: description.trim(), timezone }))
        .data.data,
    onSuccess: (org) => {
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
      pushToast(`Workspace "${org.name}" created`, 'success');
      setCreateOpen(false);
      setName('');
      setDescription('');
      navigate(`/w/${org.id}/dashboard`);
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const orgs = orgsQuery.data || [];

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-app)' }}>
      <header
        style={{
          height: 56,
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-default)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
        }}
      >
        <Link
          to="/"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}
        >
          <span
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              background: 'var(--accent)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            C
          </span>
          Cadence
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/settings/profile" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {user?.name}
          </Link>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
          >
            <LogOut size={14} /> Sign out
          </Button>
        </div>
      </header>

      <main style={{ maxWidth: 880, margin: '0 auto', padding: '40px 20px' }}>
        <div className="page-header">
          <div>
            <h1 className="page-title">Workspaces</h1>
            <p className="page-subtitle">
              Choose a workspace to collaborate in, or create a new isolated organization.
            </p>
          </div>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={15} /> New workspace
          </Button>
        </div>

        {orgsQuery.isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Skeleton height={72} />
            <Skeleton height={72} />
          </div>
        ) : orgsQuery.isError ? (
          <ErrorState
            description={extractErrorMessage(orgsQuery.error)}
            onRetry={() => orgsQuery.refetch()}
          />
        ) : orgs.length === 0 ? (
          <div className="surface-panel">
            <EmptyState
              icon={Building2}
              title="No workspaces yet"
              description="Create your first organization workspace to start organizing projects, tasks, and team members."
              actionLabel="Create workspace"
              onAction={() => setCreateOpen(true)}
            />
          </div>
        ) : (
          <div className="surface-panel" style={{ overflow: 'hidden' }}>
            {orgs.map((org, idx) => (
              <div
                key={org.id}
                onClick={() => navigate(`/w/${org.id}/dashboard`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') navigate(`/w/${org.id}/dashboard`);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                  padding: '16px 20px',
                  borderTop: idx > 0 ? '1px solid var(--border-subtle)' : 'none',
                  cursor: 'pointer',
                  transition: 'background-color 120ms ease',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                    <span style={{ fontWeight: 600, fontSize: 15 }}>{org.name}</span>
                    <Badge tone={org.role === 'owner' ? 'accent' : 'neutral'}>{org.role}</Badge>
                  </div>
                  {org.description ? (
                    <p
                      className="truncate"
                      style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 4 }}
                    >
                      {org.description}
                    </p>
                  ) : null}
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 12,
                      fontSize: 12,
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Users size={12} /> {org.memberCount} member{org.memberCount === 1 ? '' : 's'}
                    </span>
                    <span>{org.timezone}</span>
                  </div>
                </div>
                <ArrowRight size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              </div>
            ))}
          </div>
        )}
      </main>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create workspace"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              loading={createMutation.isPending}
              disabled={!name.trim()}
            >
              Create workspace
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Input
            label="Workspace name"
            required
            placeholder="e.g. Northstar Digital"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Textarea
            label="Description"
            placeholder="Short summary of the team or product..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Timezone (IANA)"
            placeholder="UTC"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            hint="Used for workspace displays; task deadlines are stored in UTC."
          />
        </div>
      </Modal>
    </div>
  );
}
