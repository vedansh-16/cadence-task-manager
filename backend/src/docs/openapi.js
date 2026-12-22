export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Cadence — Task Management & Team Collaboration API',
    version: '1.0.0',
    description:
      'Multi-tenant MERN task management REST API implementing Task_Management_SRS.pdf v1.0. All IDs are MongoDB ObjectIds, dates are ISO 8601 UTC, and responses follow `{ data, meta }` / `{ error }` envelopes.',
  },
  servers: [{ url: '/api/v1', description: 'API v1 base path' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      refreshCookie: { type: 'apiKey', in: 'cookie', name: 'cadence_refresh' },
      schedulerHmac: { type: 'apiKey', in: 'header', name: 'X-Job-Signature' },
    },
    schemas: {
      ErrorEnvelope: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              details: { nullable: true },
              requestId: { type: 'string', nullable: true },
            },
          },
        },
      },
      Task: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          orgId: { type: 'string' },
          projectId: { type: 'string' },
          title: { type: 'string', maxLength: 160 },
          description: { type: 'string' },
          status: { type: 'string', enum: ['todo', 'in_progress', 'in_review', 'completed'] },
          priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
          assigneeId: { type: 'string', nullable: true },
          dueAt: { type: 'string', format: 'date-time', nullable: true },
          rank: { type: 'number' },
          version: { type: 'integer' },
          tags: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
  paths: {
    '/health': { get: { summary: 'Health & capabilities check', responses: { 200: { description: 'OK' } } } },
    '/auth/register': { post: { tags: ['Auth'], summary: 'Register user and queue verification email', responses: { 201: { description: 'Created' }, 409: { description: 'Email taken' } } } },
    '/auth/verify': { post: { tags: ['Auth'], summary: 'Verify email with single-use token', responses: { 200: { description: 'Verified' }, 410: { description: 'Expired/used' } } } },
    '/auth/resend': { post: { tags: ['Auth'], summary: 'Resend verification email (generic 202)', responses: { 202: { description: 'Accepted' } } } },
    '/auth/login': { post: { tags: ['Auth'], summary: 'Sign in; returns access JWT and sets HttpOnly refresh cookie', responses: { 200: { description: 'Authenticated' }, 401: { description: 'Invalid credentials' }, 403: { description: 'Email unverified' } } } },
    '/auth/google': { get: { tags: ['Auth'], summary: 'Initiate Google OAuth 2.0 + PKCE redirect', responses: { 302: { description: 'Redirect to Google' } } } },
    '/auth/google/callback': { get: { tags: ['Auth'], summary: 'Google OAuth callback', responses: { 302: { description: 'Redirect to app with cookie' } } } },
    '/auth/google/link': { post: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Explicitly link Google account (recent auth required)', responses: { 200: { description: 'Authorization URL' } } } },
    '/auth/refresh': { post: { tags: ['Auth'], security: [{ refreshCookie: [] }], summary: 'Rotate refresh token with reuse detection', responses: { 200: { description: 'New access JWT + rotated cookie' } } } },
    '/auth/logout': { post: { tags: ['Auth'], security: [{ refreshCookie: [] }], summary: 'Revoke current session and clear cookies', responses: { 204: { description: 'Logged out' } } } },
    '/auth/forgot': { post: { tags: ['Auth'], summary: 'Request password reset (generic 202)', responses: { 202: { description: 'Accepted' } } } },
    '/auth/reset': { post: { tags: ['Auth'], summary: 'Reset password and revoke all active sessions', responses: { 204: { description: 'Password reset' } } } },
    '/users/me': {
      get: { tags: ['Profile'], security: [{ bearerAuth: [] }], summary: 'Get authenticated user profile', responses: { 200: { description: 'Profile' } } },
      patch: { tags: ['Profile'], security: [{ bearerAuth: [] }], summary: 'Update name, avatar, or timezone', responses: { 200: { description: 'Updated profile' } } },
    },
    '/organizations': {
      get: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'List user workspaces', responses: { 200: { description: 'Paginated workspaces' } } },
      post: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Create workspace and owner membership atomically', responses: { 201: { description: 'Workspace created' } } },
    },
    '/organizations/{orgId}': {
      get: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Get workspace details', responses: { 200: { description: 'Workspace' }, 404: { description: 'Not found/inaccessible' } } },
      patch: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Update workspace settings (Owner/Admin)', responses: { 200: { description: 'Updated' } } },
      delete: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Soft-delete workspace (Owner + recent auth + confirm)', responses: { 204: { description: 'Deleted' } } },
    },
    '/organizations/{orgId}/transfer': { post: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Atomically transfer ownership (Owner + recent auth)', responses: { 200: { description: 'Transferred' } } } },
    '/organizations/{orgId}/members': { get: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'List workspace member directory', responses: { 200: { description: 'Members' } } } },
    '/organizations/{orgId}/members/{userId}': {
      patch: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Promote/demote admin (Owner only)', responses: { 200: { description: 'Updated' } } },
      delete: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Remove member (409 if active tasks exist)', responses: { 204: { description: 'Removed' }, 409: { description: 'Active tasks exist' } } },
    },
    '/organizations/{orgId}/leave': { post: { tags: ['Workspaces'], security: [{ bearerAuth: [] }], summary: 'Leave workspace (409 if owner or active tasks)', responses: { 204: { description: 'Left' } } } },
    '/organizations/{orgId}/invitations': {
      get: { tags: ['Invitations'], security: [{ bearerAuth: [] }], summary: 'List invitations (Owner/Admin)', responses: { 200: { description: 'Invitations' } } },
      post: { tags: ['Invitations'], security: [{ bearerAuth: [] }], summary: 'Create email invitation', responses: { 201: { description: 'Created' }, 409: { description: 'Duplicate pending invite' } } },
    },
    '/organizations/{orgId}/invitations/{id}': { delete: { tags: ['Invitations'], security: [{ bearerAuth: [] }], summary: 'Revoke pending invitation', responses: { 204: { description: 'Revoked' } } } },
    '/invitations/inspect': { post: { tags: ['Invitations'], security: [{ bearerAuth: [] }], summary: 'Inspect invitation safely', responses: { 200: { description: 'Invite details' }, 410: { description: 'Expired' } } } },
    '/invitations/accept': { post: { tags: ['Invitations'], security: [{ bearerAuth: [] }], summary: 'Accept invitation atomically', responses: { 200: { description: 'Membership created' } } } },
    '/invitations/reject': { post: { tags: ['Invitations'], security: [{ bearerAuth: [] }], summary: 'Reject invitation', responses: { 204: { description: 'Rejected' } } } },
    '/organizations/{orgId}/projects': {
      get: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'List visible projects (tenant & privacy scoped)', responses: { 200: { description: 'Projects' } } },
      post: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Create project (Owner/Admin)', responses: { 201: { description: 'Created' } } },
    },
    '/organizations/{orgId}/projects/{projectId}': {
      get: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Get project with live progress metrics', responses: { 200: { description: 'Project' } } },
      patch: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Update project (Owner/Admin/PM)', responses: { 200: { description: 'Updated' } } },
      delete: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Soft-delete project (Owner/Admin)', responses: { 204: { description: 'Deleted' } } },
    },
    '/organizations/{orgId}/projects/{projectId}/archive': { post: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Archive project (makes read-only)', responses: { 200: { description: 'Archived' } } } },
    '/organizations/{orgId}/projects/{projectId}/restore': { post: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Restore archived project (Owner/Admin)', responses: { 200: { description: 'Restored' } } } },
    '/organizations/{orgId}/projects/{projectId}/members': {
      get: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'List project members', responses: { 200: { description: 'Members' } } },
      post: { tags: ['Projects'], security: [{ bearerAuth: [] }], summary: 'Add project member (PM adds members only)', responses: { 201: { description: 'Added' } } },
    },
    '/organizations/{orgId}/projects/{projectId}/board': { get: { tags: ['Board'], security: [{ bearerAuth: [] }], summary: 'Get 4-column Kanban board with boardVersion', responses: { 200: { description: 'Columns + boardVersion' } } } },
    '/organizations/{orgId}/projects/{projectId}/tasks': {
      get: { tags: ['Tasks'], security: [{ bearerAuth: [] }], summary: 'Search, filter, sort, paginate tasks', responses: { 200: { description: 'Tasks' } } },
      post: { tags: ['Tasks'], security: [{ bearerAuth: [] }], summary: 'Create task (validates project assignee in transaction)', responses: { 201: { description: 'Created' }, 422: { description: 'Invalid assignee or date' } } },
    },
    '/organizations/{orgId}/projects/{projectId}/tasks/{taskId}': {
      get: { tags: ['Tasks'], security: [{ bearerAuth: [] }], summary: 'Get task details and subtasks', responses: { 200: { description: 'Task' } } },
      patch: { tags: ['Tasks'], security: [{ bearerAuth: [] }], summary: 'Update task with optimistic version check', responses: { 200: { description: 'Updated' }, 409: { description: 'Version conflict' } } },
      delete: { tags: ['Tasks'], security: [{ bearerAuth: [] }], summary: 'Soft-delete task', responses: { 204: { description: 'Deleted' } } },
    },
    '/organizations/{orgId}/projects/{projectId}/tasks/{taskId}/move': {
      patch: { tags: ['Board'], security: [{ bearerAuth: [] }], summary: 'Serialized Kanban drag-and-drop move (boardVersion + version)', responses: { 200: { description: 'Moved' }, 409: { description: 'Board/task version conflict' } } },
    },
    '/organizations/{orgId}/my-tasks': { get: { tags: ['Tasks'], security: [{ bearerAuth: [] }], summary: 'Current user tasks scoped to workspace', responses: { 200: { description: 'My Tasks' } } } },
    '/organizations/{orgId}/projects/{projectId}/tasks/{taskId}/comments': {
      get: { tags: ['Collaboration'], security: [{ bearerAuth: [] }], summary: 'List plain-text comments', responses: { 200: { description: 'Comments' } } },
      post: { tags: ['Collaboration'], security: [{ bearerAuth: [] }], summary: 'Create comment with validated mentions', responses: { 201: { description: 'Created' } } },
    },
    '/organizations/{orgId}/projects/{projectId}/tasks/{taskId}/attachments': {
      get: { tags: ['Collaboration'], security: [{ bearerAuth: [] }], summary: 'List private attachment metadata', responses: { 200: { description: 'Attachments' } } },
      post: { tags: ['Collaboration'], security: [{ bearerAuth: [] }], summary: 'Upload private JPEG/PNG/WebP/PDF <= 5MB (magic bytes checked)', responses: { 201: { description: 'Uploaded' }, 413: { description: 'Too large' }, 415: { description: 'Unsupported media' } } },
    },
    '/organizations/{orgId}/projects/{projectId}/tasks/{taskId}/attachments/{id}/download': {
      get: { tags: ['Collaboration'], security: [{ bearerAuth: [] }], summary: 'Issue short-lived signed download URL', responses: { 200: { description: 'Signed URL' } } },
    },
    '/organizations/{orgId}/notifications': { get: { tags: ['Notifications'], security: [{ bearerAuth: [] }], summary: 'List workspace inbox notifications', responses: { 200: { description: 'Notifications' } } } },
    '/organizations/{orgId}/notifications/{id}': { patch: { tags: ['Notifications'], security: [{ bearerAuth: [] }], summary: 'Mark notification read/unread', responses: { 200: { description: 'Updated' } } } },
    '/organizations/{orgId}/notifications/read-all': { post: { tags: ['Notifications'], security: [{ bearerAuth: [] }], summary: 'Mark all notifications read', responses: { 200: { description: 'Updated count' } } } },
    '/organizations/{orgId}/analytics': { get: { tags: ['Analytics'], security: [{ bearerAuth: [] }], summary: 'Workspace aggregate analytics (Owner/Admin)', responses: { 200: { description: 'Aggregates' } } } },
    '/organizations/{orgId}/projects/{projectId}/analytics': { get: { tags: ['Analytics'], security: [{ bearerAuth: [] }], summary: 'Project aggregate analytics', responses: { 200: { description: 'Aggregates' } } } },
    '/internal/jobs/run': { post: { tags: ['Jobs'], security: [{ schedulerHmac: [] }], summary: 'Authenticated external scheduler trigger for durable jobs', responses: { 200: { description: 'Batch counts' } } } },
  },
};
