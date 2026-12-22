import { Router } from 'express';
import * as orgController from '../controllers/organization.controller.js';
import { requireAuth, requireRecentAuth } from '../../../middleware/auth.js';
import { requireOrgAccess, requireOrgRoles } from '../../../middleware/tenant.js';
import { validate } from '../../../middleware/validate.js';
import { inviteLimiter } from '../../../middleware/rateLimits.js';
import {
  createOrgSchema,
  updateOrgSchema,
  deleteOrgSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
  createInvitationSchema,
  invitationTokenSchema,
  listInvitationsQuerySchema,
  listOrgsQuerySchema,
  listMembersQuerySchema,
} from '../validators/organization.validator.js';

export const orgRouter = Router();
export const inviteRouter = Router();

orgRouter.use(requireAuth);

orgRouter.get('/', validate({ query: listOrgsQuerySchema }), orgController.listOrgs);
orgRouter.post('/', validate({ body: createOrgSchema }), orgController.createOrg);

orgRouter.get('/:orgId', requireOrgAccess, orgController.getOrg);
orgRouter.patch(
  '/:orgId',
  requireOrgAccess,
  requireOrgRoles('owner', 'admin'),
  validate({ body: updateOrgSchema }),
  orgController.updateOrg
);
orgRouter.delete(
  '/:orgId',
  requireOrgAccess,
  requireOrgRoles('owner'),
  requireRecentAuth,
  validate({ body: deleteOrgSchema }),
  orgController.deleteOrg
);

orgRouter.post(
  '/:orgId/transfer',
  requireOrgAccess,
  requireOrgRoles('owner'),
  requireRecentAuth,
  validate({ body: transferOwnershipSchema }),
  orgController.transferOwnership
);

orgRouter.get(
  '/:orgId/members',
  requireOrgAccess,
  validate({ query: listMembersQuerySchema }),
  orgController.listMembers
);
orgRouter.patch(
  '/:orgId/members/:userId',
  requireOrgAccess,
  requireOrgRoles('owner'),
  validate({ body: updateMemberRoleSchema }),
  orgController.updateMemberRole
);
orgRouter.delete(
  '/:orgId/members/:userId',
  requireOrgAccess,
  requireOrgRoles('owner', 'admin'),
  orgController.removeMember
);

orgRouter.post('/:orgId/leave', requireOrgAccess, orgController.leaveOrg);

orgRouter.get(
  '/:orgId/invitations',
  requireOrgAccess,
  requireOrgRoles('owner', 'admin'),
  validate({ query: listInvitationsQuerySchema }),
  orgController.listInvitations
);
orgRouter.post(
  '/:orgId/invitations',
  requireOrgAccess,
  requireOrgRoles('owner', 'admin'),
  inviteLimiter,
  validate({ body: createInvitationSchema }),
  orgController.createInvitation
);
orgRouter.delete(
  '/:orgId/invitations/:id',
  requireOrgAccess,
  requireOrgRoles('owner', 'admin'),
  orgController.revokeInvitation
);

// Recipient invitation routes
inviteRouter.use(requireAuth);
inviteRouter.post('/inspect', validate({ body: invitationTokenSchema }), orgController.inspectInvitation);
inviteRouter.post('/accept', validate({ body: invitationTokenSchema }), orgController.acceptInvitation);
inviteRouter.post('/reject', validate({ body: invitationTokenSchema }), orgController.rejectInvitation);
