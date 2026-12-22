import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useUI } from '../state/UIContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input, Select, Textarea } from '../components/ui/Input.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { ConfirmDialog } from '../components/ui/Modal.jsx';
import { extractErrorMessage } from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function SettingsPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentOrg, isAdmin } = useOutletContext() || {};
  const { pushToast } = useUI();
  const queryClient = useQueryClient();

  const isOwner = currentOrg?.role === 'owner';

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [timezone, setTimezone] = useState('UTC');

  const [transferTarget, setTransferTarget] = useState('');
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteName, setDeleteName] = useState('');

  useEffect(() => {
    if (currentOrg) {
      setName(currentOrg.name || '');
      setDescription(currentOrg.description || '');
      setTimezone(currentOrg.timezone || 'UTC');
    }
  }, [currentOrg]);

  const membersQuery = useQuery({
    queryKey: ['org', orgId, 'members', 'transfer'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/members?limit=100`)).data.data,
    enabled: Boolean(orgId && isOwner),
  });

  const jobsQuery = useQuery({
    queryKey: ['org', orgId, 'jobs'],
    queryFn: async () => (await api.get(`/organizations/${orgId}/jobs`)).data.data,
    enabled: Boolean(orgId && isAdmin),
  });

  const updateMutation = useMutation({
    mutationFn: async () =>
      api.patch(`/organizations/${orgId}`, {
        name: name.trim(),
        description: description.trim(),
        timezone: timezone.trim(),
      }),
    onSuccess: () => {
      pushToast('Workspace settings saved', 'success');
      queryClient.invalidateQueries({ queryKey: ['org', orgId] });
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const transferMutation = useMutation({
    mutationFn: async () =>
      api.post(`/organizations/${orgId}/transfer`, { targetUserId: transferTarget }),
    onSuccess: () => {
      pushToast('Ownership transferred. You are now an admin.', 'success');
      setTransferConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: ['org', orgId] });
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
    onError: (err) => {
      pushToast(extractErrorMessage(err), 'error');
      setTransferConfirmOpen(false);
    },
  });

  const leaveMutation = useMutation({
    mutationFn: async () => api.post(`/organizations/${orgId}/leave`),
    onSuccess: () => {
      pushToast('You left the workspace', 'success');
      queryClient.removeQueries({ queryKey: ['org', orgId] });
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
      navigate('/workspaces');
    },
    onError: (err) => {
      pushToast(extractErrorMessage(err), 'error');
      setLeaveConfirmOpen(false);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () =>
      api.delete(`/organizations/${orgId}`, { data: { confirmName: deleteName } }),
    onSuccess: () => {
      pushToast('Workspace deleted', 'success');
      queryClient.removeQueries({ queryKey: ['org', orgId] });
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
      navigate('/workspaces');
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const transferCandidates = (membersQuery.data || []).filter((m) => m.userId !== user?.id);

  return (
    <div style={{ maxWidth: 740 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Workspace Settings</h1>
          <p className="page-subtitle">
            Manage workspace details, ownership, job delivery status, and destructive actions.
          </p>
        </div>
      </div>

      <section className="surface-panel" style={{ marginBottom: 18 }}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>General</h2>
          <Badge tone="neutral">{currentOrg?.role}</Badge>
        </div>
        <div className={styles.panelBody} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Input
            label="Workspace name"
            value={name}
            disabled={!isAdmin}
            onChange={(e) => setName(e.target.value)}
          />
          <Textarea
            label="Description"
            value={description}
            disabled={!isAdmin}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Timezone (IANA)"
            value={timezone}
            disabled={!isAdmin}
            onChange={(e) => setTimezone(e.target.value)}
          />
          {isAdmin ? (
            <div>
              <Button onClick={() => updateMutation.mutate()} loading={updateMutation.isPending}>
                Save changes
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      {isAdmin && jobsQuery.data ? (
        <section className="surface-panel" style={{ marginBottom: 18 }}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Background job queue</h2>
          </div>
          <div className={styles.panelBody}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
              <span>Pending: <strong className="tabular-nums">{jobsQuery.data.counts.pending}</strong></span>
              <span>Leased: <strong className="tabular-nums">{jobsQuery.data.counts.leased}</strong></span>
              <span>Sent: <strong className="tabular-nums">{jobsQuery.data.counts.sent}</strong></span>
              <span style={{ color: jobsQuery.data.counts.failed > 0 ? 'var(--error-text)' : undefined }}>
                Failed: <strong className="tabular-nums">{jobsQuery.data.counts.failed}</strong>
              </span>
              <span>Cancelled: <strong className="tabular-nums">{jobsQuery.data.counts.cancelled}</strong></span>
            </div>
            {(jobsQuery.data.recentFailed || []).length > 0 ? (
              <div style={{ marginTop: 12, fontSize: 12, color: 'var(--error-text)' }}>
                {jobsQuery.data.recentFailed.slice(0, 3).map((j) => (
                  <div key={j._id} style={{ padding: '4px 0' }}>
                    {j.type} — {j.lastError}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {isOwner ? (
        <section className="surface-panel" style={{ marginBottom: 18 }}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Transfer ownership</h2>
          </div>
          <div className={styles.panelBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Atomically transfers workspace ownership to another active member and demotes you to
              Admin. Requires recent authentication (within 15 minutes).
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <Select
                  label="New owner"
                  value={transferTarget}
                  onChange={(e) => setTransferTarget(e.target.value)}
                >
                  <option value="">Select active member...</option>
                  {transferCandidates.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name} ({m.email})
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                variant="secondary"
                disabled={!transferTarget}
                onClick={() => setTransferConfirmOpen(true)}
              >
                Transfer ownership
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      <section className="surface-panel" style={{ borderColor: 'var(--error-border)' }}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle} style={{ color: 'var(--error-text)' }}>
            Danger zone
          </h2>
        </div>
        <div className={styles.panelBody} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!isOwner ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 500, fontSize: 14 }}>Leave workspace</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Active assigned tasks must be reassigned before leaving.
                </div>
              </div>
              <Button variant="dangerOutline" size="sm" onClick={() => setLeaveConfirmOpen(true)}>
                Leave workspace
              </Button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 500, fontSize: 14 }}>Delete workspace</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Soft-deletes this workspace and hides all projects, tasks, and pending invitations.
                </div>
              </div>
              <Button variant="danger" size="sm" onClick={() => setDeleteConfirmOpen(true)}>
                Delete workspace
              </Button>
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={transferConfirmOpen}
        onClose={() => setTransferConfirmOpen(false)}
        onConfirm={() => transferMutation.mutate()}
        title="Confirm ownership transfer"
        description="You will be demoted to Admin and the selected member will become the unique Workspace Owner."
        confirmLabel="Transfer ownership"
        loading={transferMutation.isPending}
      />

      <ConfirmDialog
        open={leaveConfirmOpen}
        onClose={() => setLeaveConfirmOpen(false)}
        onConfirm={() => leaveMutation.mutate()}
        title="Leave workspace"
        description="Are you sure you want to leave this workspace? You will immediately lose access to all projects inside it."
        confirmLabel="Leave workspace"
        danger
        loading={leaveMutation.isPending}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        title="Delete workspace"
        description={`Type "${currentOrg?.name}" below to confirm soft deletion. Requires recent authentication.`}
        confirmLabel="Delete workspace"
        danger
        loading={deleteMutation.isPending}
      >
        <Input
          label="Workspace name"
          value={deleteName}
          onChange={(e) => setDeleteName(e.target.value)}
          placeholder={currentOrg?.name}
        />
      </ConfirmDialog>
    </div>
  );
}
