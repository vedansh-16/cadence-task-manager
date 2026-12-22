import { Router } from 'express';
import * as projectController from '../controllers/project.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import {
  requireOrgAccess,
  requireOrgRoles,
  requireProjectAccess,
  requireProjectManager,
  rejectArchivedProject,
} from '../../../middleware/tenant.js';
import { validate } from '../../../middleware/validate.js';
import {
  createProjectSchema,
  updateProjectSchema,
  deleteProjectSchema,
  addProjectMemberSchema,
  updateProjectMemberRoleSchema,
  listProjectsQuerySchema,
  listProjectMembersQuerySchema,
} from '../validators/project.validator.js';

export const projectRouter = Router({ mergeParams: true });

projectRouter.use(requireAuth, requireOrgAccess);

projectRouter.get('/', validate({ query: listProjectsQuerySchema }), projectController.listProjects);
projectRouter.post(
  '/',
  requireOrgRoles('owner', 'admin'),
  validate({ body: createProjectSchema }),
  projectController.createProject
);

projectRouter.get('/:projectId', requireProjectAccess, projectController.getProject);
projectRouter.patch(
  '/:projectId',
  requireProjectAccess,
  requireProjectManager,
  rejectArchivedProject,
  validate({ body: updateProjectSchema }),
  projectController.updateProject
);
projectRouter.delete(
  '/:projectId',
  requireProjectAccess,
  requireOrgRoles('owner', 'admin'),
  validate({ body: deleteProjectSchema }),
  projectController.deleteProject
);

projectRouter.post(
  '/:projectId/archive',
  requireProjectAccess,
  requireProjectManager,
  projectController.archiveProject
);
projectRouter.post(
  '/:projectId/restore',
  requireProjectAccess,
  requireOrgRoles('owner', 'admin'),
  projectController.restoreProject
);

projectRouter.get(
  '/:projectId/members',
  requireProjectAccess,
  validate({ query: listProjectMembersQuerySchema }),
  projectController.listMembers
);
projectRouter.post(
  '/:projectId/members',
  requireProjectAccess,
  requireProjectManager,
  rejectArchivedProject,
  validate({ body: addProjectMemberSchema }),
  projectController.addMember
);
projectRouter.patch(
  '/:projectId/members/:userId',
  requireProjectAccess,
  requireOrgRoles('owner', 'admin'),
  rejectArchivedProject,
  validate({ body: updateProjectMemberRoleSchema }),
  projectController.updateMemberRole
);
projectRouter.delete(
  '/:projectId/members/:userId',
  requireProjectAccess,
  requireProjectManager,
  rejectArchivedProject,
  projectController.removeMember
);
