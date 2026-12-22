import { useState, useEffect } from 'react';
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Archive, RotateCcw, Trash2, UserPlus, Search } from 'lucide-react';
import { api } from '../services/api.js';
import { useUI } from '../state/UIContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input, Select, Textarea } from '../components/ui/Input.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Avatar } from '../components/ui/Avatar.jsx';
import { Modal, ConfirmDialog } from '../components/ui/Modal.jsx';
import { ErrorState, Skeleton } from '../components/ui/States.jsx';
import { KanbanBoard } from '../features/board/KanbanBoard.jsx';
import { TaskDrawer } from '../components/TaskDrawer.jsx';
import {
  PROJECT_STATUS_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  formatDate,
  formatRelativeTime,
  formatActivityAction,
  toIsoUtc,
  extractErrorMessage,
} from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function ProjectDetailPage() {
  const { orgId, projectId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAdmin } = useOutletContext() || {};
  const { pushToast } = useUI();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('board');
  const [activeTaskId, setActiveTaskId] = useState(() => searchParams.get('task') || null);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [createTaskStatus, setCreateTaskStatus] = useState('todo');
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');

  // Task creation form state
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tPriority, setTPriority] = useState('medium');
  const [tAssignee, setTAssignee] = useState('');
  const [tDue, setTDue] = useState('');

  // List filter state
  const [listSearch, setListSearch] = useState('');
  const [listStatus, setListStatus] = useState('');

  // Add member state
  const [selectedOrgMember, setSelectedOrgMember] = useState('');
  const [selectedProjRole, setSelectedProjRole] = useState('member');

  useEffect(() => {
    const t = searchParams.get('task');
    if (t) setActiveTaskId(t);
  }, [searchParams]);

  const projectQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId],
    queryFn: async () => (await api.get(`/organizations/${orgId}/projects/${projectId}`)).data.data,
    enabled: Boolean(orgId && projectId),
  });

  const membersQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId, 'members'],
    queryFn: async () =>
      (await api.get(`/organizations/${orgId}/projects/${projectId}/members?limit=100`)).data.data,
    enabled: Boolean(orgId && projectId),
  });

  const orgMembersQuery = useQuery({
    queryKey: ['org', orgId, 'members', 'picker'],
    queryFn: async () =>
      (await api.get(`/organizations/${orgId}/members?limit=100`)).data.data,
    enabled: Boolean(orgId && addMemberOpen),
  });

  const tasksListQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId, 'tasks', listSearch, listStatus],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '100' });
      if (listSearch.trim()) params.set('q', listSearch.trim());
      if (listStatus) params.set('status', listStatus);
      return (await api.get(`/organizations/${orgId}/projects/${projectId}/tasks?${params}`)).data
        .data;
    },
    enabled: Boolean(orgId && projectId && tab === 'list'),
  });

  const activityQuery = useQuery({
    queryKey: ['org', orgId, 'project', projectId, 'activity'],
    queryFn: async () =>
      (await api.get(`/organizations/${orgId}/projects/${projectId}/activity?limit=50`)).data.data,
    enabled: Boolean(orgId && projectId && tab === 'activity'),
  });

  const project = projectQuery.data;
  const projectMembers = membersQuery.data || [];
  const canManage = Boolean(project?.canManageProject);
  const isArchived = project?.status === 'archived';

  const openTask = (taskId) => {
    setActiveTaskId(taskId);
    const next = new URLSearchParams(searchParams);
    next.set('task', taskId);
    setSearchParams(next, { replace: true });
  };

  const closeTask = () => {
    setActiveTaskId(null);
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: true });
  };

  const createTaskMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post(`/organizations/${orgId}/projects/${projectId}/tasks`, {
          title: tTitle.trim(),
          description: tDesc.trim(),
          status: createTaskStatus,
          priority: tPriority,
          assigneeId: tAssignee || null,
          dueAt: tDue ? toIsoUtc(tDue) : null,
          confirmPastDueDate: true,
          confirmBeyondProjectDue: true,
        })
      ).data.data,
    onSuccess: () => {
      pushToast('Task created', 'success');
      setCreateTaskOpen(false);
      setTTitle('');
      setTDesc('');
      setTPriority('medium');
      setTAssignee('');
      setTDue('');
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'my-tasks'] });
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const archiveMutation = useMutation({
    mutationFn: async () =>
      isArchived
        ? api.post(`/organizations/${orgId}/projects/${projectId}/restore`)
        : api.post(`/organizations/${orgId}/projects/${projectId}/archive`),
    onSuccess: () => {
      pushToast(isArchived ? 'Project restored' : 'Project archived (read-only)', 'success');
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: async () =>
      api.delete(`/organizations/${orgId}/projects/${projectId}`, {
        data: { confirmName },
      }),
    onSuccess: () => {
      pushToast('Project deleted', 'success');
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
      navigate(`/w/${orgId}/projects`);
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const addMemberMutation = useMutation({
    mutationFn: async () =>
      api.post(`/organizations/${orgId}/projects/${projectId}/members`, {
        userId: selectedOrgMember,
        role: isAdmin ? selectedProjRole : 'member',
      }),
    onSuccess: () => {
      pushToast('Member added to project', 'success');
      setAddMemberOpen(false);
      setSelectedOrgMember('');
      membersQuery.refetch();
      projectQuery.refetch();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (userId) =>
      api.delete(`/organizations/${orgId}/projects/${projectId}/members/${userId}`),
    onSuccess: () => {
      pushToast('Member removed from project', 'success');
      membersQuery.refetch();
      projectQuery.refetch();
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  if (projectQuery.isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Skeleton height={34} width="35%" />
        <Skeleton height={320} />
      </div>
    );
  }

  if (projectQuery.isError) {
    return (
      <ErrorState
        title="Project unavailable"
        description={extractErrorMessage(projectQuery.error, 'This project may not exist or you do not have access.')}
        onRetry={() => projectQuery.refetch()}
      />
    );
  }

  const statusMeta = PROJECT_STATUS_META[project.status] || PROJECT_STATUS_META.active;
  const availableToAdd = (orgMembersQuery.data || []).filter(
    (om) => !projectMembers.some((pm) => pm.userId === om.userId)
  );

  return (
    <div>
      {isArchived ? (
        <div className={styles.banner}>
          <span>This project is archived and read-only. Scheduled reminders are paused.</span>
          {isAdmin ? (
            <Button size="sm" variant="secondary" onClick={() => archiveMutation.mutate()}>
              <RotateCcw size={13} /> Restore
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title">{project.name}</h1>
            <Badge tone={statusMeta.tone} dot>
              {statusMeta.label}
            </Badge>
          </div>
          <p className="page-subtitle">
            {project.description || 'No description provided.'}
          </p>
        </div>
        <div className="page-actions">
          {canManage && !isArchived ? (
            <Button
              size="sm"
              onClick={() => {
                setCreateTaskStatus('todo');
                setCreateTaskOpen(true);
              }}
            >
              <Plus size={14} /> New task
            </Button>
          ) : null}
          {canManage && !isArchived ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => archiveMutation.mutate()}
              loading={archiveMutation.isPending}
            >
              <Archive size={14} /> Archive
            </Button>
          ) : null}
          {isAdmin ? (
            <Button size="sm" variant="dangerOutline" onClick={() => setDeleteOpen(true)}>
              <Trash2 size={14} /> Delete
            </Button>
          ) : null}
        </div>
      </div>

      <div className={styles.tabs} role="tablist">
        {[
          { key: 'board', label: 'Board' },
          { key: 'list', label: 'List' },
          { key: 'overview', label: 'Overview' },
          { key: 'members', label: `Members (${projectMembers.length})` },
          { key: 'activity', label: 'Activity' },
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

      {tab === 'board' ? (
        <KanbanBoard
          orgId={orgId}
          projectId={projectId}
          canManageProject={canManage}
          projectArchived={isArchived}
          projectMembers={projectMembers}
          onOpenTask={openTask}
          onCreateTask={(colStatus) => {
            setCreateTaskStatus(colStatus);
            setCreateTaskOpen(true);
          }}
        />
      ) : null}

      {tab === 'list' ? (
        <div>
          <div className={styles.toolbar}>
            <div className={styles.toolbarGroup}>
              <div className={styles.searchWrap}>
                <Search size={14} className={styles.searchIcon} />
                <input
                  type="search"
                  className={styles.searchInput}
                  placeholder="Search task titles..."
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                />
              </div>
              <select
                className={styles.filterSelect}
                value={listStatus}
                onChange={(e) => setListStatus(e.target.value)}
              >
                <option value="">All statuses</option>
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="in_review">In Review</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>
          <div className="surface-panel" style={{ overflow: 'hidden' }}>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Assignee</th>
                    <th>Due (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {(tasksListQuery.data || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                        {tasksListQuery.isLoading ? 'Loading tasks...' : 'No tasks match your filters.'}
                      </td>
                    </tr>
                  ) : (
                    (tasksListQuery.data || []).map((t) => (
                      <tr
                        key={t.id}
                        className={styles.tableRowClickable}
                        onClick={() => openTask(t.id)}
                      >
                        <td className={styles.primaryCell}>{t.title}</td>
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
                        <td>
                          {t.assignee ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <Avatar name={t.assignee.name} size={22} /> {t.assignee.name}
                            </span>
                          ) : (
                            <span className="text-muted">Unassigned</span>
                          )}
                        </td>
                        <td className="tabular-nums" style={t.isOverdue ? { color: 'var(--error-text)', fontWeight: 500 } : undefined}>
                          {formatDate(t.dueAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'overview' ? (
        <div className={styles.summaryStrip} style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <div className={styles.summaryCell}>
            <span className={styles.summaryLabel}>Total tasks</span>
            <span className={styles.summaryValue}>{project.totalTasks}</span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.summaryLabel}>Completed</span>
            <span className={styles.summaryValue}>{project.completedTasks}</span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.summaryLabel}>Overdue</span>
            <span className={styles.summaryValue} style={project.overdueTasks > 0 ? { color: 'var(--error-text)' } : undefined}>
              {project.overdueTasks}
            </span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.summaryLabel}>Completion</span>
            <span className={styles.summaryValue}>{project.progress}%</span>
          </div>
        </div>
      ) : null}

      {tab === 'members' ? (
        <div className="surface-panel" style={{ overflow: 'hidden' }}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Project members</h2>
            {canManage && !isArchived ? (
              <Button size="sm" variant="secondary" onClick={() => setAddMemberOpen(true)}>
                <UserPlus size={14} /> Add member
              </Button>
            ) : null}
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Project role</th>
                  <th>Workspace role</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {projectMembers.map((m) => (
                  <tr key={m.userId}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <Avatar name={m.name} size={28} />
                        <div>
                          <div className={styles.primaryCell}>{m.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{m.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Badge tone={m.projectRole === 'manager' ? 'accent' : 'neutral'}>
                        {m.projectRole}
                      </Badge>
                    </td>
                    <td style={{ textTransform: 'capitalize' }}>{m.orgRole}</td>
                    <td style={{ textAlign: 'right' }}>
                      {canManage && !isArchived && (isAdmin || m.projectRole !== 'manager') ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => removeMemberMutation.mutate(m.userId)}
                        >
                          Remove
                        </Button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'activity' ? (
        <div className="surface-panel">
          {(activityQuery.data || []).length === 0 ? (
            <p style={{ padding: 20, fontSize: 13, color: 'var(--text-muted)' }}>
              No project activity recorded yet.
            </p>
          ) : (
            (activityQuery.data || []).map((act) => (
              <div key={act.id} className={styles.listRow}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <Avatar name={act.actor?.name} size={22} />
                  <span>
                    <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                      {act.actor?.name}
                    </strong>{' '}
                    {formatActivityAction(act.action, act.changes)}
                  </span>
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {formatRelativeTime(act.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}

      <TaskDrawer
        orgId={orgId}
        projectId={projectId}
        taskId={activeTaskId}
        canManageProject={canManage}
        projectArchived={isArchived}
        projectMembers={projectMembers}
        onClose={closeTask}
      />

      <Modal
        open={createTaskOpen}
        onClose={() => setCreateTaskOpen(false)}
        title="Create task"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateTaskOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createTaskMutation.mutate()}
              loading={createTaskMutation.isPending}
              disabled={!tTitle.trim()}
            >
              Create task
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          <Input
            label="Task title"
            required
            placeholder="Describe the deliverable concisely"
            value={tTitle}
            onChange={(e) => setTTitle(e.target.value)}
          />
          <Textarea
            label="Description"
            placeholder="Details, acceptance criteria, references..."
            value={tDesc}
            onChange={(e) => setTDesc(e.target.value)}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Select label="Status" value={createTaskStatus} onChange={(e) => setCreateTaskStatus(e.target.value)}>
              <option value="todo">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="in_review">In Review</option>
              <option value="completed">Completed</option>
            </Select>
            <Select label="Priority" value={tPriority} onChange={(e) => setTPriority(e.target.value)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Select label="Assignee" value={tAssignee} onChange={(e) => setTAssignee(e.target.value)}>
              <option value="">Unassigned</option>
              {projectMembers.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </Select>
            <Input
              label="Due date (UTC)"
              type="date"
              value={tDue}
              onChange={(e) => setTDue(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={addMemberOpen}
        onClose={() => setAddMemberOpen(false)}
        title="Add member to project"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddMemberOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => addMemberMutation.mutate()}
              loading={addMemberMutation.isPending}
              disabled={!selectedOrgMember}
            >
              Add member
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Select
            label="Workspace member"
            value={selectedOrgMember}
            onChange={(e) => setSelectedOrgMember(e.target.value)}
          >
            <option value="">Select member...</option>
            {availableToAdd.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name} ({m.email})
              </option>
            ))}
          </Select>
          {isAdmin ? (
            <Select
              label="Project role"
              value={selectedProjRole}
              onChange={(e) => setSelectedProjRole(e.target.value)}
            >
              <option value="member">Member</option>
              <option value="manager">Project Manager</option>
            </Select>
          ) : (
            <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Project managers can add members only. Owners/admins can promote project managers.
            </p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        title="Delete project"
        description={`Type "${project.name}" to confirm soft deletion. All tasks and reminders inside will be hidden/cancelled.`}
        confirmLabel="Delete project"
        danger
        loading={deleteMutation.isPending}
      >
        <Input
          label="Confirm project name"
          value={confirmName}
          onChange={(e) => setConfirmName(e.target.value)}
          placeholder={project.name}
        />
      </ConfirmDialog>
    </div>
  );
}
