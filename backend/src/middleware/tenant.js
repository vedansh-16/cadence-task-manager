import { Organization } from '../modules/organizations/models/organization.model.js';
import { OrganizationMember } from '../modules/organizations/models/organizationMember.model.js';
import { Project } from '../modules/projects/models/project.model.js';
import { ProjectMember } from '../modules/projects/models/projectMember.model.js';
import { Errors } from '../utils/errors.js';
import { toObjectId } from '../utils/helpers.js';

/**
 * Resolves organization context from :orgId and active membership in MongoDB.
 * Never trusts client-supplied roles or orgId in request bodies.
 * Returns 404 for nonexistent OR inaccessible orgs to avoid tenant enumeration.
 */
export async function requireOrgAccess(req, _res, next) {
  try {
    const orgId = toObjectId(req.params.orgId, 'organization ID');
    const [org, membership] = await Promise.all([
      Organization.findOne({ _id: orgId, deletedAt: null }).lean(),
      OrganizationMember.findOne({
        orgId,
        userId: req.user._id,
        active: true,
      }).lean(),
    ]);

    if (!org || !membership) {
      throw Errors.notFound('Organization not found');
    }

    req.org = org;
    req.orgMember = membership;
    req.orgRole = membership.role;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireOrgRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.orgRole || !allowedRoles.includes(req.orgRole)) {
      return next(Errors.forbidden('Insufficient organization permissions'));
    }
    return next();
  };
}

/**
 * Resolves project access within the authenticated organization.
 * Owner and Admin have access to every non-deleted project (even without explicit ProjectMember row).
 * Ordinary org members must have an active ProjectMember record.
 * Returns 404 for missing or inaccessible private projects per SRS Section 12.
 */
export async function requireProjectAccess(req, _res, next) {
  try {
    const projectId = toObjectId(req.params.projectId, 'project ID');
    const [project, projectMember] = await Promise.all([
      Project.findOne({ _id: projectId, orgId: req.org._id, deletedAt: null }).lean(),
      ProjectMember.findOne({
        orgId: req.org._id,
        projectId,
        userId: req.user._id,
      }).lean(),
    ]);

    if (!project) {
      throw Errors.notFound('Project not found');
    }

    const isOrgAdmin = req.orgRole === 'owner' || req.orgRole === 'admin';
    if (!isOrgAdmin && !projectMember) {
      throw Errors.notFound('Project not found');
    }

    req.project = project;
    req.projectMember = projectMember;
    req.projectRole = isOrgAdmin ? 'org_admin' : projectMember.role;
    req.canManageProject = isOrgAdmin || projectMember?.role === 'manager';
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireProjectManager(req, _res, next) {
  if (!req.canManageProject) {
    return next(Errors.forbidden('Project manager, admin, or owner role required'));
  }
  return next();
}

export function rejectArchivedProject(req, _res, next) {
  if (req.project?.status === 'archived') {
    return next(
      Errors.conflict(
        'This project is archived and read-only. Restore it to make changes.',
        null,
        'PROJECT_ARCHIVED'
      )
    );
  }
  return next();
}

/**
 * Helper policy function for services & socket subscriptions.
 */
export async function checkProjectAccessPolicy(userId, orgId, projectId) {
  const [org, orgMember, project, projectMember] = await Promise.all([
    Organization.findOne({ _id: orgId, deletedAt: null }).lean(),
    OrganizationMember.findOne({ orgId, userId, active: true }).lean(),
    Project.findOne({ _id: projectId, orgId, deletedAt: null }).lean(),
    ProjectMember.findOne({ orgId, projectId, userId }).lean(),
  ]);

  if (!org || !orgMember || !project) return null;
  const isOrgAdmin = orgMember.role === 'owner' || orgMember.role === 'admin';
  if (!isOrgAdmin && !projectMember) return null;

  return {
    org,
    orgMember,
    project,
    projectMember,
    isOrgAdmin,
    canManageProject: isOrgAdmin || projectMember?.role === 'manager',
  };
}
