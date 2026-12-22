import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Paperclip,
  Trash2,
  Download,
  Plus,
  Send,
  Upload,
  Clock,
  CheckSquare,
} from 'lucide-react';
import { api } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useUI } from '../state/UIContext.jsx';
import { Drawer, ConfirmDialog } from './ui/Modal.jsx';
import { Button } from './ui/Button.jsx';
import { Input, Select, Textarea } from './ui/Input.jsx';
import { Badge } from './ui/Badge.jsx';
import { Avatar } from './ui/Avatar.jsx';
import { Skeleton } from './ui/States.jsx';
import {
  TASK_STATUS_LIST,
  TASK_STATUS_META,
  TASK_PRIORITY_META,
  formatBytes,
  formatRelativeTime,
  formatActivityAction,
  toDateInputValue,
  toIsoUtc,
  extractErrorMessage,
} from '../utils/format.js';
import styles from './TaskDrawer.module.css';

export function TaskDrawer({
  orgId,
  projectId,
  taskId,
  canManageProject,
  projectArchived,
  projectMembers = [],
  onClose,
}) {
  const { user } = useAuth();
  const { pushToast } = useUI();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [newCheckItem, setNewCheckItem] = useState('');
  const [newTag, setNewTag] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [selectedMentions, setSelectedMentions] = useState([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const taskQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId, 'task', taskId],
    queryFn: async () =>
      (await api.get(`/organizations/${orgId}/projects/${projectId}/tasks/${taskId}`)).data.data,
    enabled: Boolean(orgId && projectId && taskId),
  });

  const commentsQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId, 'task', taskId, 'comments'],
    queryFn: async () =>
      (await api.get(`/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/comments`))
        .data.data,
    enabled: Boolean(orgId && projectId && taskId),
  });

  const attachmentsQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId, 'task', taskId, 'attachments'],
    queryFn: async () =>
      (await api.get(`/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/attachments`))
        .data.data,
    enabled: Boolean(orgId && projectId && taskId),
  });

  const activityQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId, 'task', taskId, 'activity'],
    queryFn: async () =>
      (
        await api.get(
          `/organizations/${orgId}/projects/${projectId}/activity?taskId=${taskId}&limit=20`
        )
      ).data.data,
    enabled: Boolean(orgId && projectId && taskId),
  });

  const task = taskQuery.data;

  useEffect(() => {
    if (task) {
      setTitle(task.title || '');
      setDescription(task.description || '');
    }
  }, [task]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['org', orgId, 'project', projectId] });
    queryClient.invalidateQueries({ queryKey: ['org', orgId, 'my-tasks'] });
    queryClient.invalidateQueries({ queryKey: ['org', orgId, 'analytics'] });
    queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
  };

  const updateMutation = useMutation({
    mutationFn: async (patch) =>
      (
        await api.patch(`/organizations/${orgId}/projects/${projectId}/tasks/${taskId}`, {
          version: task.version,
          ...patch,
        })
      ).data.data,
    onSuccess: (updated) => {
      queryClient.setQueryData(['org', orgId, 'project', projectId, 'task', taskId], (old) => ({
        ...old,
        ...updated,
      }));
      invalidateAll();
    },
    onError: (err) => {
      pushToast(extractErrorMessage(err), 'error');
      if (err?.response?.status === 409) {
        taskQuery.refetch();
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () =>
      api.delete(`/organizations/${orgId}/projects/${projectId}/tasks/${taskId}`, {
        data: { version: task.version },
      }),
    onSuccess: () => {
      pushToast('Task deleted', 'success');
      invalidateAll();
      onClose();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const addCommentMutation = useMutation({
    mutationFn: async () =>
      api.post(`/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/comments`, {
        body: commentBody.trim(),
        mentions: selectedMentions,
      }),
    onSuccess: () => {
      setCommentBody('');
      setSelectedMentions([]);
      commentsQuery.refetch();
      activityQuery.refetch();
      invalidateAll();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const deleteCommentMutation = useMutation({
    mutationFn: async (commentId) =>
      api.delete(
        `/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/comments/${commentId}`
      ),
    onSuccess: () => {
      commentsQuery.refetch();
      invalidateAll();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const uploadMutation = useMutation({
    mutationFn: async (file) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post(
        `/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/attachments`,
        fd,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
    },
    onSuccess: () => {
      pushToast('File uploaded securely', 'success');
      attachmentsQuery.refetch();
      invalidateAll();
    },
    onError: (err) => pushToast(extractErrorMessage(err, 'File upload failed'), 'error'),
  });

  const deleteAttachMutation = useMutation({
    mutationFn: async (attId) =>
      api.delete(
        `/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/attachments/${attId}`
      ),
    onSuccess: () => {
      pushToast('Attachment removed', 'success');
      attachmentsQuery.refetch();
      invalidateAll();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const handleDownload = async (attId) => {
    try {
      const res = await api.get(
        `/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/attachments/${attId}/download`
      );
      window.open(res.data.data.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      pushToast(extractErrorMessage(err, 'Could not generate download link'), 'error');
    }
  };

  if (!taskId) return null;

  const isAssignee = task && user && task.assigneeId === user.id;
  const canEditFields = canManageProject && !projectArchived;
  const canEditStatusAndChecklist = (canManageProject || isAssignee) && !projectArchived;

  const handleAddCheck = (e) => {
    e.preventDefault();
    if (!newCheckItem.trim() || !task) return;
    const updated = [
      ...(task.checklist || []),
      { id: `${Date.now()}`, text: newCheckItem.trim(), done: false },
    ];
    updateMutation.mutate({ checklist: updated });
    setNewCheckItem('');
  };

  const handleToggleCheck = (itemId) => {
    const updated = (task.checklist || []).map((c) =>
      c.id === itemId ? { ...c, done: !c.done } : c
    );
    updateMutation.mutate({ checklist: updated });
  };

  const handleRemoveCheck = (itemId) => {
    const updated = (task.checklist || []).filter((c) => c.id !== itemId);
    updateMutation.mutate({ checklist: updated });
  };

  const handleAddTag = (e) => {
    e.preventDefault();
    const cleaned = newTag.trim();
    if (!cleaned || !task || task.tags?.includes(cleaned)) return;
    updateMutation.mutate({ tags: [...(task.tags || []), cleaned] });
    setNewTag('');
  };

  const handleRemoveTag = (tag) => {
    updateMutation.mutate({ tags: (task.tags || []).filter((t) => t !== tag) });
  };

  return (
    <>
      <Drawer
        open={Boolean(taskId)}
        onClose={onClose}
        title={task ? `Task · v${task.version}` : 'Loading task...'}
        headerExtra={
          task?.isOverdue ? <Badge tone="danger" dot>Overdue</Badge> : null
        }
      >
        {taskQuery.isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Skeleton height={28} />
            <Skeleton height={80} />
            <Skeleton height={120} />
          </div>
        ) : taskQuery.isError ? (
          <p className="text-error">{extractErrorMessage(taskQuery.error, 'Task not found')}</p>
        ) : task ? (
          <div>
            <input
              type="text"
              className={styles.titleInput}
              value={title}
              disabled={!canEditFields}
              aria-label="Task title"
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                if (canEditFields && title.trim() && title.trim() !== task.title) {
                  updateMutation.mutate({ title: title.trim() });
                }
              }}
            />

            <div className={styles.metaGrid}>
              <Select
                label="Status"
                value={task.status}
                disabled={!canEditStatusAndChecklist || updateMutation.isPending}
                onChange={(e) => updateMutation.mutate({ status: e.target.value })}
              >
                {TASK_STATUS_LIST.map((s) => (
                  <option key={s} value={s}>
                    {TASK_STATUS_META[s].label}
                  </option>
                ))}
              </Select>

              <Select
                label="Priority"
                value={task.priority}
                disabled={!canEditFields || updateMutation.isPending}
                onChange={(e) => updateMutation.mutate({ priority: e.target.value })}
              >
                {Object.entries(TASK_PRIORITY_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </Select>

              <Select
                label="Assignee"
                value={task.assigneeId || ''}
                disabled={!canEditFields || updateMutation.isPending}
                onChange={(e) =>
                  updateMutation.mutate({ assigneeId: e.target.value || null })
                }
              >
                <option value="">Unassigned</option>
                {projectMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name} ({m.projectRole})
                  </option>
                ))}
              </Select>

              <Input
                label="Due date (UTC)"
                type="date"
                value={toDateInputValue(task.dueAt)}
                disabled={!canEditFields || updateMutation.isPending}
                onChange={(e) => {
                  const iso = toIsoUtc(e.target.value);
                  updateMutation.mutate({
                    dueAt: iso,
                    confirmPastDueDate: true,
                    confirmBeyondProjectDue: true,
                  });
                }}
              />
            </div>

            <div className={styles.section}>
              <div className={styles.sectionTitle}>Description</div>
              <Textarea
                value={description}
                disabled={!canEditFields}
                placeholder="Add implementation details, acceptance criteria, or context..."
                aria-label="Task description"
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => {
                  if (canEditFields && description !== task.description) {
                    updateMutation.mutate({ description });
                  }
                }}
              />
            </div>

            <div className={styles.section}>
              <div className={styles.sectionTitle}>Labels</div>
              <div className={styles.tagRow}>
                {(task.tags || []).map((tag) => (
                  <Badge key={tag} tone="accent">
                    {tag}
                    {canEditFields ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        aria-label={`Remove label ${tag}`}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          marginLeft: 3,
                          padding: 0,
                          lineHeight: 1,
                        }}
                      >
                        ×
                      </button>
                    ) : null}
                  </Badge>
                ))}
                {canEditFields ? (
                  <form onSubmit={handleAddTag} style={{ display: 'inline-flex', gap: 6 }}>
                    <input
                      type="text"
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      placeholder="Add label..."
                      aria-label="New label"
                      style={{
                        height: 26,
                        width: 110,
                        padding: '0 8px',
                        fontSize: 12,
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-surface)',
                      }}
                    />
                  </form>
                ) : null}
              </div>
            </div>

            <div className={styles.section}>
              <div className={styles.sectionTitle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <CheckSquare size={13} /> Checklist
                </span>
                <span className="tabular-nums">
                  {task.checklistProgress?.done || 0}/{task.checklistProgress?.total || 0}
                </span>
              </div>
              <div className={styles.checklist}>
                {(task.checklist || []).map((item) => (
                  <div key={item.id} className={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={item.done}
                      disabled={!canEditStatusAndChecklist}
                      onChange={() => handleToggleCheck(item.id)}
                      aria-label={item.text}
                    />
                    <span className={item.done ? styles.checkDone : ''} style={{ flex: 1 }}>
                      {item.text}
                    </span>
                    {canEditStatusAndChecklist ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveCheck(item.id)}
                        aria-label={`Remove ${item.text}`}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--text-muted)',
                          padding: 2,
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : null}
                  </div>
                ))}
                {canEditStatusAndChecklist ? (
                  <form onSubmit={handleAddCheck} style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <input
                      type="text"
                      value={newCheckItem}
                      onChange={(e) => setNewCheckItem(e.target.value)}
                      placeholder="Add checklist item..."
                      style={{
                        flex: 1,
                        height: 32,
                        padding: '0 10px',
                        fontSize: 13,
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-surface)',
                      }}
                    />
                    <Button type="submit" size="sm" variant="secondary">
                      <Plus size={14} /> Add
                    </Button>
                  </form>
                ) : null}
              </div>
            </div>

            <div className={styles.section}>
              <div className={styles.sectionTitle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Paperclip size={13} /> Attachments (JPEG, PNG, WebP, PDF · max 5 MB)
                </span>
                {!projectArchived ? (
                  <label style={{ cursor: 'pointer', color: 'var(--accent-text)', textTransform: 'none', fontWeight: 500 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Upload size={13} /> Upload
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadMutation.mutate(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                ) : null}
              </div>
              <div className={styles.attachList}>
                {(attachmentsQuery.data || []).length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No attachments yet.</p>
                ) : (
                  (attachmentsQuery.data || []).map((att) => (
                    <div key={att.id} className={styles.attachRow}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="truncate" style={{ fontWeight: 500 }}>
                          {att.filename}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {formatBytes(att.size)} · {att.mime}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDownload(att.id)}
                        aria-label={`Download ${att.filename}`}
                      >
                        <Download size={14} />
                      </Button>
                      {!projectArchived && (canManageProject || att.uploader?.id === user?.id) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => deleteAttachMutation.mutate(att.id)}
                          aria-label={`Delete ${att.filename}`}
                        >
                          <Trash2 size={14} style={{ color: 'var(--error-text)' }} />
                        </Button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className={styles.section}>
              <div className={styles.sectionTitle}>Comments</div>
              <div className={styles.commentList}>
                {(commentsQuery.data || []).length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    No comments yet. Start the discussion below.
                  </p>
                ) : (
                  (commentsQuery.data || []).map((c) => (
                    <div key={c.id} className={styles.comment}>
                      <div className={styles.commentHeader}>
                        <span className={styles.commentAuthor}>
                          <Avatar name={c.author?.name} size={20} />
                          {c.author?.name || 'Member'}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {formatRelativeTime(c.createdAt)}
                          {!projectArchived && (c.author?.id === user?.id || canManageProject) ? (
                            <button
                              type="button"
                              onClick={() => deleteCommentMutation.mutate(c.id)}
                              aria-label="Delete comment"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-muted)',
                                padding: 2,
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      <p className={styles.commentBody}>{c.body}</p>
                    </div>
                  ))
                )}
              </div>
              {!projectArchived ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (commentBody.trim()) addCommentMutation.mutate();
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <Textarea
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Write a plain-text comment..."
                    style={{ minHeight: 68 }}
                    aria-label="Add comment"
                  />
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <select
                      aria-label="Mention a teammate"
                      value=""
                      onChange={(e) => {
                        const mid = e.target.value;
                        const member = projectMembers.find((m) => m.userId === mid);
                        if (member && !selectedMentions.includes(mid)) {
                          setSelectedMentions((prev) => [...prev, mid]);
                          setCommentBody((prev) => `${prev}${prev ? ' ' : ''}@${member.name} `);
                        }
                      }}
                      style={{
                        height: 30,
                        fontSize: 12,
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '0 8px',
                        background: 'var(--bg-surface)',
                      }}
                    >
                      <option value="">Mention member...</option>
                      {projectMembers
                        .filter((m) => m.userId !== user?.id)
                        .map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                    <Button
                      type="submit"
                      size="sm"
                      loading={addCommentMutation.isPending}
                      disabled={!commentBody.trim()}
                    >
                      <Send size={13} /> Post comment
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>

            <div className={styles.section}>
              <div className={styles.sectionTitle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Clock size={13} /> Activity
                </span>
              </div>
              {(activityQuery.data || []).length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No recorded activity.</p>
              ) : (
                (activityQuery.data || []).map((act) => (
                  <div key={act.id} className={styles.activityRow}>
                    <Avatar name={act.actor?.name} size={18} />
                    <div style={{ flex: 1 }}>
                      <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                        {act.actor?.name}
                      </strong>{' '}
                      {formatActivityAction(act.action, act.changes)}
                    </div>
                    <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {formatRelativeTime(act.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>

            {canEditFields ? (
              <div style={{ paddingTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                <Button
                  variant="dangerOutline"
                  size="sm"
                  onClick={() => setConfirmDeleteOpen(true)}
                >
                  <Trash2 size={13} /> Delete task
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        title="Delete task"
        description={`Are you sure you want to delete "${task?.title}"? This will also hide its subtasks and cancel scheduled reminders.`}
        confirmLabel="Delete task"
        danger
        loading={deleteMutation.isPending}
      />
    </>
  );
}
