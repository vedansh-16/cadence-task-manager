import * as orgService from '../services/organization.service.js';
import { sendSuccess, asyncHandler } from '../../../utils/errors.js';

export const listOrgs = asyncHandler(async (req, res) => {
  const result = await orgService.listUserOrganizations(req.user._id, req.query);
  return sendSuccess(res, result.data, 200, result.meta);
});

export const createOrg = asyncHandler(async (req, res) => {
  const org = await orgService.createOrganization(req.user._id, req.body);
  return sendSuccess(res, org, 201);
});

export const getOrg = asyncHandler(async (req, res) => {
  const org = await orgService.getOrganizationDetails(req.org, req.orgRole);
  return sendSuccess(res, org, 200);
});

export const updateOrg = asyncHandler(async (req, res) => {
  const org = await orgService.updateOrganization(req.org, req.user._id, req.body);
  return sendSuccess(res, org, 200);
});

export const deleteOrg = asyncHandler(async (req, res) => {
  await orgService.deleteOrganization(req.org, req.user._id, req.body);
  return res.status(204).send();
});

export const transferOwnership = asyncHandler(async (req, res) => {
  const result = await orgService.transferOwnership(req.org, req.user._id, req.body.targetUserId);
  return sendSuccess(res, result, 200);
});

export const listMembers = asyncHandler(async (req, res) => {
  const result = await orgService.listOrgMembers(req.org._id, req.query);
  return sendSuccess(res, result.data, 200, result.meta);
});

export const updateMemberRole = asyncHandler(async (req, res) => {
  const member = await orgService.updateMemberRole(
    req.org,
    req.user._id,
    req.params.userId,
    req.body.role
  );
  return sendSuccess(res, member, 200);
});

export const removeMember = asyncHandler(async (req, res) => {
  await orgService.removeOrgMember(req.org, req.user._id, req.orgRole, req.params.userId);
  return res.status(204).send();
});

export const leaveOrg = asyncHandler(async (req, res) => {
  await orgService.leaveOrganization(req.org, req.user._id, req.orgRole);
  return res.status(204).send();
});

export const listInvitations = asyncHandler(async (req, res) => {
  const result = await orgService.listInvitations(req.org._id, req.query);
  return sendSuccess(res, result.data, 200, result.meta);
});

export const createInvitation = asyncHandler(async (req, res) => {
  const invite = await orgService.createInvitation(
    req.org,
    { user: req.user, role: req.orgRole },
    req.body
  );
  return sendSuccess(res, invite, 201);
});

export const revokeInvitation = asyncHandler(async (req, res) => {
  await orgService.revokeInvitation(req.org, req.user._id, req.orgRole, req.params.id);
  return res.status(204).send();
});

export const inspectInvitation = asyncHandler(async (req, res) => {
  const result = await orgService.inspectInvitation(req.body.token, req.user);
  return sendSuccess(res, result, 200);
});

export const acceptInvitation = asyncHandler(async (req, res) => {
  const result = await orgService.acceptInvitation(req.body.token, req.user);
  return sendSuccess(res, result, 200);
});

export const rejectInvitation = asyncHandler(async (req, res) => {
  await orgService.rejectInvitation(req.body.token, req.user);
  return res.status(204).send();
});
