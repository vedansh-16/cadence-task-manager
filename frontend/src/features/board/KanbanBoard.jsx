import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Plus,
  GripVertical,
  MessageSquare,
  Paperclip,
  CheckSquare,
  Calendar,
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useAuth } from '../../state/AuthContext.jsx';
import { useUI } from '../../state/UIContext.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Avatar } from '../../components/ui/Avatar.jsx';
import { ErrorState, Skeleton } from '../../components/ui/States.jsx';
import {
  TASK_STATUS_LIST,
  TASK_STATUS_META,
  TASK_PRIORITY_META,
  formatDate,
  extractErrorMessage,
} from '../../utils/format.js';
import styles from './KanbanBoard.module.css';

function TaskCardContent({
  task,
  dragListeners,
  dragAttributes,
  canDrag,
  onOpenTask,
  onQuickMove,
}) {
  const priorityMeta = TASK_PRIORITY_META[task.priority] || TASK_PRIORITY_META.medium;

  return (
    <>
      <div className={styles.cardTop}>
        <div
          className={styles.cardTitle}
          onClick={() => onOpenTask(task.id)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenTask(task.id);
            }
          }}
        >
          {task.title}
        </div>
        {canDrag ? (
          <button
            type="button"
            className={styles.dragHandle}
            aria-label={`Drag task ${task.title}`}
            onClick={(e) => e.stopPropagation()}
            {...dragListeners}
            {...dragAttributes}
          >
            <GripVertical size={14} />
          </button>
        ) : null}
      </div>

      <div className={styles.tags}>
        <Badge tone={priorityMeta.tone}>{priorityMeta.label}</Badge>
        {(task.tags || []).slice(0, 2).map((tag) => (
          <span key={tag} className={styles.tag}>
            {tag}
          </span>
        ))}
      </div>

      <div className={styles.cardMeta}>
        <div className={styles.metaLeft}>
          {task.dueAt ? (
            <span className={`${styles.metaItem} ${task.isOverdue ? styles.overdueText : ''}`}>
              <Calendar size={11} />
              {formatDate(task.dueAt).replace(/,\s*\d{4}$/, '')}
            </span>
          ) : null}
          {task.checklistProgress?.total > 0 ? (
            <span className={`${styles.metaItem} tabular-nums`}>
              <CheckSquare size={11} />
              {task.checklistProgress.done}/{task.checklistProgress.total}
            </span>
          ) : null}
          {task.commentCount > 0 ? (
            <span className={`${styles.metaItem} tabular-nums`}>
              <MessageSquare size={11} />
              {task.commentCount}
            </span>
          ) : null}
          {task.attachmentCount > 0 ? (
            <span className={styles.metaItem} title={`${task.attachmentCount} attachment(s)`}>
              <Paperclip size={11} />
              {task.attachmentCount}
            </span>
          ) : null}
        </div>
        {task.assignee ? (
          <Avatar name={task.assignee.name} src={task.assignee.avatar} size={22} />
        ) : null}
      </div>

      {onQuickMove ? (
        <select
          className={styles.kbdMove}
          value={task.status}
          aria-label={`Move "${task.title}" to column`}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onQuickMove(task, e.target.value)}
        >
          {TASK_STATUS_LIST.map((s) => (
            <option key={s} value={s}>
              Move: {TASK_STATUS_META[s].label}
            </option>
          ))}
        </select>
      ) : null}
    </>
  );
}

function SortableTaskCard({ task, canDrag, onOpenTask, onQuickMove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !canDrag,
    data: { task, status: task.status },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`${styles.card} ${isDragging ? styles.cardDragging : ''}`}
      onClick={() => onOpenTask(task.id)}
    >
      <TaskCardContent
        task={task}
        dragListeners={listeners}
        dragAttributes={attributes}
        canDrag={canDrag}
        onOpenTask={onOpenTask}
        onQuickMove={onQuickMove}
      />
    </div>
  );
}

function KanbanColumn({ status, tasks, canCreate, onCreateInColumn, children }) {
  const meta = TASK_STATUS_META[status];
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}`, data: { status } });

  return (
    <section
      ref={setNodeRef}
      className={`${styles.column} ${isOver ? styles.columnOver : ''}`}
      aria-label={`${meta.label} column`}
    >
      <div className={styles.columnHeader}>
        <div className={styles.columnTitleRow}>
          <span className={styles.statusDot} style={{ background: meta.color }} aria-hidden="true" />
          <span>{meta.label}</span>
          <span className={`${styles.count} tabular-nums`}>{tasks.length}</span>
        </div>
        {canCreate ? (
          <button
            type="button"
            className={styles.addColBtn}
            onClick={() => onCreateInColumn(status)}
            title={`Add task to ${meta.label}`}
            aria-label={`Add task to ${meta.label}`}
          >
            <Plus size={15} />
          </button>
        ) : null}
      </div>
      <div className={styles.cardList}>{children}</div>
    </section>
  );
}

export function KanbanBoard({
  orgId,
  projectId,
  canManageProject,
  projectArchived,
  projectMembers = [],
  onOpenTask,
  onCreateTask,
}) {
  const { user } = useAuth();
  const { pushToast } = useUI();
  const queryClient = useQueryClient();

  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [activeTask, setActiveTask] = useState(null);

  const isFiltered = Boolean(assigneeFilter || priorityFilter);
  const queryKey = ['org', orgId, 'project', projectId, 'board', assigneeFilter, priorityFilter];

  const boardQuery = useQuery({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (assigneeFilter) params.set('assigneeId', assigneeFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      const qs = params.toString();
      return (
        await api.get(`/organizations/${orgId}/projects/${projectId}/board${qs ? `?${qs}` : ''}`)
      ).data.data;
    },
    enabled: Boolean(orgId && projectId),
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const moveMutation = useMutation({
    mutationFn: async ({ taskId, status, beforeId, afterId, version, boardVersion }) =>
      (
        await api.patch(`/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/move`, {
          status,
          beforeId,
          afterId,
          version,
          boardVersion,
        })
      ).data.data,
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);

      // Optimistic cache update
      if (previous) {
        const nextCols = {};
        let movedTask = null;
        for (const s of TASK_STATUS_LIST) {
          nextCols[s] = (previous.columns[s] || []).filter((t) => {
            if (t.id === vars.taskId) {
              movedTask = { ...t, status: vars.status };
              return false;
            }
            return true;
          });
        }
        if (movedTask) {
          const dest = [...nextCols[vars.status]];
          if (vars.afterId) {
            const idx = dest.findIndex((t) => t.id === vars.afterId);
            if (idx >= 0) dest.splice(idx, 0, movedTask);
            else dest.push(movedTask);
          } else {
            dest.push(movedTask);
          }
          nextCols[vars.status] = dest;
          queryClient.setQueryData(queryKey, { ...previous, columns: nextCols });
        }
      }
      return { previous };
    },
    onError: (err, _vars, context) => {
      // SRS requirement: rollback optimistic cache, notify user, refetch authoritative state
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous);
      }
      pushToast(extractErrorMessage(err, 'Could not move task. Board restored.'), 'error');
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'project', projectId, 'board'] });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'my-tasks'] });
      queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
    },
  });

  if (boardQuery.isLoading) {
    return (
      <div className={styles.columns}>
        {TASK_STATUS_LIST.map((s) => (
          <div key={s} className={styles.column} style={{ padding: 12, gap: 10 }}>
            <Skeleton height={22} width="55%" />
            <Skeleton height={86} />
            <Skeleton height={86} />
          </div>
        ))}
      </div>
    );
  }

  if (boardQuery.isError) {
    return (
      <ErrorState
        title="Could not load board"
        description={extractErrorMessage(boardQuery.error)}
        onRetry={() => boardQuery.refetch()}
      />
    );
  }

  const board = boardQuery.data;
  const columns = board?.columns || { todo: [], in_progress: [], in_review: [], completed: [] };

  const canMoveTask = (task) => {
    if (projectArchived) return false;
    return canManageProject || task.assigneeId === user?.id;
  };

  const findTaskColumn = (taskId) => {
    for (const s of TASK_STATUS_LIST) {
      if ((columns[s] || []).some((t) => t.id === taskId)) return s;
    }
    return null;
  };

  const handleDragStart = (event) => {
    const t = event.active.data?.current?.task;
    if (t) setActiveTask(t);
  };

  const handleDragEnd = (event) => {
    setActiveTask(null);
    if (isFiltered || projectArchived) return;
    const { active, over } = event;
    if (!over) return;

    const draggedId = String(active.id);
    const sourceCol = findTaskColumn(draggedId);
    if (!sourceCol) return;

    const overId = String(over.id);
    let targetCol = null;
    let targetIndex = null;

    if (overId.startsWith('col:')) {
      targetCol = overId.slice(4);
      targetIndex = (columns[targetCol] || []).length;
    } else {
      targetCol = findTaskColumn(overId);
      if (!targetCol) return;
      targetIndex = (columns[targetCol] || []).findIndex((t) => t.id === overId);
    }

    const draggedTask = (columns[sourceCol] || []).find((t) => t.id === draggedId);
    if (!draggedTask || !canMoveTask(draggedTask)) return;

    const destWithoutSelf = (columns[targetCol] || []).filter((t) => t.id !== draggedId);
    const boundedIdx = Math.max(0, Math.min(targetIndex, destWithoutSelf.length));
    const beforeTask = boundedIdx > 0 ? destWithoutSelf[boundedIdx - 1] : null;
    const afterTask = boundedIdx < destWithoutSelf.length ? destWithoutSelf[boundedIdx] : null;

    // Skip no-op drop in same column & exact same index
    if (sourceCol === targetCol) {
      const oldIdx = (columns[sourceCol] || []).findIndex((t) => t.id === draggedId);
      if (oldIdx === targetIndex) return;
    }

    moveMutation.mutate({
      taskId: draggedId,
      status: targetCol,
      beforeId: beforeTask ? beforeTask.id : null,
      afterId: afterTask ? afterTask.id : null,
      version: draggedTask.version,
      boardVersion: board.boardVersion,
    });
  };

  const handleQuickMove = (task, targetStatus) => {
    if (targetStatus === task.status || projectArchived) return;
    const dest = columns[targetStatus] || [];
    const last = dest[dest.length - 1] || null;
    moveMutation.mutate({
      taskId: task.id,
      status: targetStatus,
      beforeId: last ? last.id : null,
      afterId: null,
      version: task.version,
      boardVersion: board.boardVersion,
    });
  };

  return (
    <div className={styles.boardWrap}>
      <div className={styles.filterBar}>
        <div className={styles.filterGroup}>
          <select
            className={styles.filterSelect}
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            aria-label="Filter by assignee"
          >
            <option value="">All assignees</option>
            <option value="unassigned">Unassigned</option>
            {projectMembers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>

          <select
            className={styles.filterSelect}
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
          >
            <option value="">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          {isFiltered ? (
            <button
              type="button"
              className={styles.filterSelect}
              onClick={() => {
                setAssigneeFilter('');
                setPriorityFilter('');
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>

        {isFiltered ? (
          <span className={styles.filterNote}>
            Drag reordering disabled while filtered to preserve board order.
          </span>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }} className="tabular-nums">
            {board.totalTasks} tasks · Board v{board.boardVersion}
          </span>
        )}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className={styles.columns}>
          {TASK_STATUS_LIST.map((status) => {
            const colTasks = columns[status] || [];
            return (
              <KanbanColumn
                key={status}
                status={status}
                tasks={colTasks}
                canCreate={canManageProject && !projectArchived}
                onCreateInColumn={(s) => onCreateTask(s)}
              >
                <SortableContext
                  items={colTasks.map((t) => t.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {colTasks.length === 0 ? (
                    <div className={styles.emptyCol}>No tasks in {TASK_STATUS_META[status].label}</div>
                  ) : (
                    colTasks.map((task) => (
                      <SortableTaskCard
                        key={task.id}
                        task={task}
                        canDrag={!isFiltered && canMoveTask(task)}
                        onOpenTask={onOpenTask}
                        onQuickMove={canMoveTask(task) ? handleQuickMove : null}
                      />
                    ))
                  )}
                </SortableContext>
              </KanbanColumn>
            );
          })}
        </div>

        <DragOverlay>
          {activeTask ? (
            <div className={styles.card} style={{ boxShadow: 'var(--shadow-lg)', width: 260 }}>
              <TaskCardContent task={activeTask} canDrag={false} onOpenTask={() => {}} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
