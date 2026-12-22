import { useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderKanban, Plus, Search } from 'lucide-react';
import { api } from '../services/api.js';
import { useUI } from '../state/UIContext.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input, Select, Textarea } from '../components/ui/Input.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Avatar } from '../components/ui/Avatar.jsx';
import { Modal } from '../components/ui/Modal.jsx';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/States.jsx';
import {
  PROJECT_STATUS_META,
  TASK_PRIORITY_META,
  formatDate,
  toIsoUtc,
  extractErrorMessage,
} from '../utils/format.js';
import styles from './WorkspacePages.module.css';

export function ProjectsPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const { isAdmin } = useOutletContext() || {};
  const { pushToast } = useUI();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [dueDate, setDueDate] = useState('');

  const projectsQuery = useQuery({
    queryKey: ['org', orgId, 'projects', 'list', search, statusFilter, priorityFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      return (await api.get(`/organizations/${orgId}/projects?${params}`)).data.data;
    },
    enabled: Boolean(orgId),
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      (
        await api.post(`/organizations/${orgId}/projects`, {
          name: name.trim(),
          description: description.trim(),
          priority,
          dueAt: dueDate ? toIsoUtc(dueDate) : null,
        })
      ).data.data,
    onSuccess: (project) => {
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
      pushToast(`Project "${project.name}" created`, 'success');
      setCreateOpen(false);
      setName('');
      setDescription('');
      setPriority('medium');
      setDueDate('');
      navigate(`/w/${orgId}/projects/${project.id}`);
    },
    onError: (err) => pushToast(extractErrorMessage(err), 'error'),
  });

  const projects = projectsQuery.data || [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Projects</h1>
          <p className="page-subtitle">
            Private projects scoped by explicit membership. Owners and admins see all workspace projects.
          </p>
        </div>
        {isAdmin ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={15} /> New project
          </Button>
        ) : null}
      </div>

      <div className={styles.toolbar}>
        <div className={styles.toolbarGroup}>
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} />
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search projects..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search projects"
            />
          </div>
          <select
            className={styles.filterSelect}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter projects by status"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="on_hold">On Hold</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </select>
          <select
            className={styles.filterSelect}
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter projects by priority"
          >
            <option value="">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }} className="tabular-nums">
          {projects.length} project{projects.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="surface-panel" style={{ overflow: 'hidden' }}>
        {projectsQuery.isLoading ? (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Skeleton height={44} />
            <Skeleton height={44} />
            <Skeleton height={44} />
          </div>
        ) : projectsQuery.isError ? (
          <ErrorState
            description={extractErrorMessage(projectsQuery.error)}
            onRetry={() => projectsQuery.refetch()}
          />
        ) : projects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No projects found"
            description={
              isAdmin
                ? 'Create a project to organize tasks, assign a project manager, and track delivery.'
                : 'You have not been added to any projects matching these filters yet.'
            }
            actionLabel={isAdmin ? 'Create project' : undefined}
            onAction={isAdmin ? () => setCreateOpen(true) : undefined}
          />
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Manager</th>
                  <th>Team</th>
                  <th>Progress</th>
                  <th>Deadline</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => {
                  const statusMeta = PROJECT_STATUS_META[p.status] || PROJECT_STATUS_META.active;
                  const prioMeta = TASK_PRIORITY_META[p.priority] || TASK_PRIORITY_META.medium;
                  return (
                    <tr
                      key={p.id}
                      className={styles.tableRowClickable}
                      onClick={() => navigate(`/w/${orgId}/projects/${p.id}`)}
                    >
                      <td style={{ maxWidth: 280 }}>
                        <div className={styles.primaryCell}>{p.name}</div>
                        {p.description ? (
                          <div
                            className="truncate"
                            style={{ fontSize: 12, color: 'var(--text-muted)' }}
                          >
                            {p.description}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <Badge tone={statusMeta.tone} dot>
                          {statusMeta.label}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone={prioMeta.tone}>{prioMeta.label}</Badge>
                      </td>
                      <td>
                        {p.managers?.[0] ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <Avatar name={p.managers[0].name} size={22} />
                            <span>{p.managers[0].name}</span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <div className={styles.avatarStack}>
                          {(p.membersPreview || []).slice(0, 4).map((m) => (
                            <Avatar key={m.userId} name={m.name} size={22} />
                          ))}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className={styles.progressTrack} style={{ maxWidth: 88 }}>
                            <div
                              className={styles.progressFill}
                              style={{ width: `${p.progress}%` }}
                            />
                          </div>
                          <span className="tabular-nums" style={{ fontSize: 12 }}>
                            {p.completedTasks}/{p.totalTasks}
                          </span>
                        </div>
                      </td>
                      <td className="tabular-nums">{formatDate(p.dueAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create project"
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
              Create project
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Input
            label="Project name"
            required
            placeholder="e.g. Internal API Development"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Textarea
            label="Description"
            placeholder="Goals, deliverables, and scope..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Select
              label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
            <Input
              label="Deadline (UTC)"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
