export const TASK_STATUS_META = {
  todo: { label: 'To Do', color: '#71717a', bg: '#f4f4f5' },
  in_progress: { label: 'In Progress', color: '#2563eb', bg: '#eff6ff' },
  in_review: { label: 'In Review', color: '#d97706', bg: '#fffbeb' },
  completed: { label: 'Completed', color: '#16a34a', bg: '#f0fdf4' },
};

export const TASK_STATUS_LIST = ['todo', 'in_progress', 'in_review', 'completed'];

export const TASK_PRIORITY_META = {
  low: { label: 'Low', tone: 'neutral' },
  medium: { label: 'Medium', tone: 'info' },
  high: { label: 'High', tone: 'warning' },
  urgent: { label: 'Urgent', tone: 'danger' },
};

export const PROJECT_STATUS_META = {
  active: { label: 'Active', tone: 'success' },
  on_hold: { label: 'On Hold', tone: 'warning' },
  completed: { label: 'Completed', tone: 'info' },
  archived: { label: 'Archived', tone: 'neutral' },
};

export const ROLE_LABELS = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  manager: 'Project Manager',
  org_admin: 'Workspace Admin',
};

export function getInitials(name) {
  if (!name) return '?';
  const parts = String(name).trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || '').join('') || '?';
}

export function formatDate(dateStr, { includeTime = false } = {}) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  const opts = includeTime
    ? { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { month: 'short', day: 'numeric', year: 'numeric' };
  return new Intl.DateTimeFormat('en-US', opts).format(d);
}

export function formatRelativeTime(dateStr) {
  if (!dateStr) return '';
  const diffSec = Math.round((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatDate(dateStr);
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function toIsoUtc(dateInputValue) {
  if (!dateInputValue) return null;
  // Accepts YYYY-MM-DD or datetime-local string; produces ISO UTC timestamp
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateInputValue)) {
    return `${dateInputValue}T23:59:59.000Z`;
  }
  const d = new Date(dateInputValue);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function toDateInputValue(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function formatActivityAction(action, changes) {
  const labels = {
    'organization.created': 'created this workspace',
    'organization.updated': 'updated workspace settings',
    'organization.ownership_transferred': 'transferred workspace ownership',
    'member.role_updated': `changed a member role${changes?.to ? ` to ${changes.to}` : ''}`,
    'member.removed': 'removed a member from the workspace',
    'member.left': 'left the workspace',
    'invitation.created': `invited ${changes?.email || 'a member'}`,
    'invitation.accepted': 'accepted an invitation',
    'invitation.revoked': 'revoked an invitation',
    'project.created': `created project "${changes?.name || ''}"`,
    'project.updated': 'updated project details',
    'project.archived': 'archived this project',
    'project.restored': 'restored this project',
    'project.deleted': 'deleted a project',
    'project_member.added': 'added a project member',
    'project_member.role_updated': 'updated a project member role',
    'project_member.removed': 'removed a project member',
    'task.created': `created task "${changes?.title || ''}"`,
    'task.updated': 'updated a task',
    'task.status_changed': `moved task from ${labelStatus(changes?.from)} to ${labelStatus(changes?.to)}`,
    'task.moved': `moved task from ${labelStatus(changes?.from)} to ${labelStatus(changes?.to)}`,
    'task.deleted': `deleted task "${changes?.title || ''}"`,
    'comment.added': 'commented on a task',
    'attachment.uploaded': `uploaded ${changes?.filename || 'a file'}`,
    'attachment.deleted': `removed ${changes?.filename || 'a file'}`,
  };
  return labels[action] || action.replace(/[._]/g, ' ');
}

function labelStatus(s) {
  return TASK_STATUS_META[s]?.label || s || 'unknown';
}

export function extractErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  return (
    err?.response?.data?.error?.message ||
    err?.message ||
    fallback
  );
}
