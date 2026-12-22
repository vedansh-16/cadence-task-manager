import * as projectService from '../services/project.service.js';
import { sendSuccess, asyncHandler } from '../../../utils/errors.js';

export const listProjects = asyncHandler(async (req, res) => {
  const result = await projectService.listProjects(req.org, req.user._id, req.orgRole, req.query);
  return sendSuccess(res, result.data, 200, result.meta);
});

export const createProject = asyncHandler(async (req, res) => {
  const project = await projectService.createProject(req.org, req.user._id, req.body);
  return sendSuccess(res, project, 201);
});

export const getProject = asyncHandler(async (req, res) => {
  const project = await projectService.getProjectDetails(
    req.org,
    req.project,
    req.projectRole,
    req.canManageProject
  );
  return sendSuccess(res, project, 200);
});

export const updateProject = asyncHandler(async (req, res) => {
  const project = await projectService.updateProject(req.org, req.project, req.user._id, req.body);
  return sendSuccess(res, project, 200);
});

export const archiveProject = asyncHandler(async (req, res) => {
  const result = await projectService.archiveProject(req.org, req.project, req.user._id);
  return sendSuccess(res, result, 200);
});

export const restoreProject = asyncHandler(async (req, res) => {
  const result = await projectService.restoreProject(req.org, req.project, req.user._id);
  return sendSuccess(res, result, 200);
});

export const deleteProject = asyncHandler(async (req, res) => {
  await projectService.deleteProject(req.org, req.project, req.user._id, req.body);
  return res.status(204).send();
});

export const listMembers = asyncHandler(async (req, res) => {
  const result = await projectService.listProjectMembers(req.org, req.project, req.query);
  return sendSuccess(res, result.data, 200, result.meta);
});

export const addMember = asyncHandler(async (req, res) => {
  const member = await projectService.addProjectMember(
    req.org,
    req.project,
    req.user._id,
    req.projectRole,
    req.body
  );
  return sendSuccess(res, member, 201);
});

export const updateMemberRole = asyncHandler(async (req, res) => {
  const member = await projectService.updateProjectMemberRole(
    req.org,
    req.project,
    req.user._id,
    req.params.userId,
    req.body.role
  );
  return sendSuccess(res, member, 200);
});

export const removeMember = asyncHandler(async (req, res) => {
  await projectService.removeProjectMember(
    req.org,
    req.project,
    req.user._id,
    req.projectRole,
    req.params.userId
  );
  return res.status(204).send();
});
