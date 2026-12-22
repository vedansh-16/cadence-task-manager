import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailPlus, Search, Trash2, Copy } from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useUI } from '../state/UIContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input, Select } from '../components/ui/Input.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Avatar } from '../components/ui/Avatar.jsx';
import { Modal, ConfirmDialog } from '../components/ui/Modal.jsx';
import { ErrorState, Skeleton } from '../components/ui/States.jsx';
import { formatDate, extractErrorMessage } from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function TeamPage() {
  const { orgId } = useParams();
  const { user } = useAuth();
  const { currentOrg, isAdmin } = useOutletContext() || {};
  const { pushToast } = useUI();
  const queryClient = useQueryClient();

  const isOwner = currentOrg?.role === 'owner';
  const [search, setSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [devInviteLink, setDevInviteLink] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);

  const membersQuery = useQuery({
    queryKey: ['org', orgId, 'members', search],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '100' });
      if (search.trim()) params.set('search', search.trim());
      return (await api.get(`/organizations/${orgId}/members?${params}`)).data.data;
    },
    enabled: Boolean(orgId),
  });

  const invitationsQuery = useQuery({
    queryKey: ['org', orgId, 'invitations'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/invitations?limit=50`)).data.data,
    enabled: Boolean(orgId && isAdmin),
  });

  const inviteMutation = useMutation({
    mutationFn: async () =>
      (await api.post(`/organizations/${orgId}/invitations`, { email: inviteEmail.trim(), role: inviteRole }))
        .data.data,
    onSuccess: (data) => {
      pushToast(`Invitation sent to ${data.email}`, 'success');
      if (data._devInviteToken) {
        setDevInviteLink(`${window.location.origin}/invitations/accept?token=${encodeURIComponent(data._devInviteToken)}`);
      } else {
        setInviteOpen(false);
      }
      setInviteEmail('');
      setInviteRole('member');
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'invitations'] });
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const revokeMutation = useMutation({
    mutationFn: async (inviteId) => api.delete(`/organizations/${orgId}/invitations/${inviteId}`),
    onSuccess: () => {
      pushToast('Invitation revoked', 'success');
      invitationsQuery.refetch();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const roleMutation = useMutation({
    mutationFn: async ({ userId, role }) =>
      api.patch(`/organizations/${orgId}/members/${userId}`, { role }),
    onSuccess: () => {
      pushToast('Member role updated', 'success');
      membersQuery.refetch();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const removeMutation = useMutation({
    mutationFn: async (userId) => api.delete(`/organizations/${orgId}/members/${userId}`),
    onSuccess: () => {
      pushToast('Member removed from workspace', 'success');
      setRemoveTarget(null);
      membersQuery.refetch();
    },
    onError: (err) => {
      pushToast(extractErrorMessage(err), 'error');
      setRemoveTarget(null);
    },
  });

  const members = membersQuery.data || [];
  const pendingInvites = (invitationsQuery.data || []).filter((i) => i.status === 'pending');

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Team Members</h1>
          <p className="page-subtitle">
            Manage workspace membership, roles, and pending email invitations.
          </p>
        </div>
        {isAdmin ? (
          <Button
            onClick={() => {
              setDevInviteLink(null);
              setInviteOpen(true);
            }}
          >
            <MailPlus size={15} /> Invite member
          </Button>
        ) : null}
      </div>

      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search size={14} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }} className="tabular-nums">
          {members.length} active member{members.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="surface-panel" style={{ overflow: 'hidden', marginBottom: 22 }}>
        {membersQuery.isLoading ? (
          <div style={{ padding: 20 }}>
            <Skeleton height={140} />
          </div>
        ) : membersQuery.isError ? (
          <ErrorState
            description={extractErrorMessage(membersQuery.error)}
            onRetry={() => membersQuery.refetch()}
          />
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Workspace role</th>
                  <th>Projects</th>
                  <th>Joined</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const canRemove =
                    isAdmin &&
                    m.userId !== user?.id &&
                    m.role !== 'owner' &&
                    (isOwner || m.role === 'member');
                  return (
                    <tr key={m.userId}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <Avatar name={m.name} src={m.avatar} size={28} />
                          <div>
                            <div className={styles.primaryCell}>{m.name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{m.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {isOwner && m.role !== 'owner' && m.userId !== user?.id ? (
                          <select
                            className={styles.filterSelect}
                            style={{ height: 28, fontSize: 12 }}
                            value={m.role}
                            aria-label={`Change role for ${m.name}`}
                            onChange={(e) => roleMutation.mutate({ userId: m.userId, role: e.target.value })}
                          >
                            <option value="member">Member</option>
                            <option value="admin">Admin</option>
                          </select>
                        ) : (
                          <Badge tone={m.role === 'owner' ? 'accent' : m.role === 'admin' ? 'info' : 'neutral'}>
                            {m.role}
                          </Badge>
                        )}
                      </td>
                      <td className="tabular-nums">{m.projectCount}</td>
                      <td className="tabular-nums">{formatDate(m.joinedAt)}</td>
                      <td style={{ textAlign: 'right' }}>
                        {canRemove ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setRemoveTarget(m)}
                            aria-label={`Remove ${m.name}`}
                          >
                            <Trash2 size={14} style={{ color: 'var(--error-text)' }} />
                          </Button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isAdmin ? (
        <section className="surface-panel" style={{ overflow: 'hidden' }}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Pending invitations ({pendingInvites.length})</h2>
          </div>
          {pendingInvites.length === 0 ? (
            <p style={{ padding: 18, fontSize: 13, color: 'var(--text-muted)' }}>
              No pending invitations.
            </p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Invited by</th>
                    <th>Expires</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingInvites.map((inv) => (
                    <tr key={inv.id}>
                      <td className={styles.primaryCell}>{inv.email}</td>
                      <td>
                        <Badge tone="neutral">{inv.role}</Badge>
                      </td>
                      <td>{inv.inviter?.name || '—'}</td>
                      <td className="tabular-nums">{formatDate(inv.expiresAt)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => revokeMutation.mutate(inv.id)}
                        >
                          Revoke
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite team member"
        footer={
          devInviteLink ? (
            <Button onClick={() => setInviteOpen(false)}>Done</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => inviteMutation.mutate()}
                loading={inviteMutation.isPending}
                disabled={!inviteEmail.trim()}
              >
                Send invitation
              </Button>
            </>
          )
        }
      >
        {devInviteLink ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Invitation created and queued. In development mode, you can copy this direct link:
            </p>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="text"
                readOnly
                value={devInviteLink}
                style={{
                  flex: 1,
                  height: 34,
                  fontSize: 12,
                  padding: '0 8px',
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-app)',
                }}
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(devInviteLink);
                  pushToast('Invite link copied', 'success');
                }}
              >
                <Copy size={14} /> Copy
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Input
              label="Email address"
              type="email"
              required
              placeholder="teammate@company.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <Select label="Role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
              <option value="member">Member (project access required)</option>
              {isOwner ? <option value="admin">Admin (full workspace access)</option> : null}
            </Select>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => removeMutation.mutate(removeTarget.userId)}
        title="Remove member"
        description={`Remove ${removeTarget?.name} from this workspace? Active assigned tasks must be reassigned first.`}
        confirmLabel="Remove member"
        danger
        loading={removeMutation.isPending}
      />
    </div>
  );
}
