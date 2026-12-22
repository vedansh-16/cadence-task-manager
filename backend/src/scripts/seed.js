import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { User } from '../modules/auth/models/user.model.js';
import { Organization } from '../modules/organizations/models/organization.model.js';
import { OrganizationMember } from '../modules/organizations/models/organizationMember.model.js';
import { Invitation } from '../modules/organizations/models/invitation.model.js';
import { Project } from '../modules/projects/models/project.model.js';
import { ProjectMember } from '../modules/projects/models/projectMember.model.js';
import { Task } from '../modules/tasks/models/task.model.js';
import { Comment } from '../modules/comments/models/comment.model.js';
import { ActivityLog } from '../modules/notifications/models/activityLog.model.js';
import { Notification } from '../modules/notifications/models/notification.model.js';
import { hashToken } from '../utils/tokens.js';

const DEMO_PASSWORD = 'CadenceDemo!2026';

export async function runSeed() {
  if (env.IS_PROD && !env.ALLOW_DEMO_SEED) {
    throw new Error('Refusing to run demo seed in production. Never auto-seed production DB.');
  }

  const existing = await User.findOne({ email: 'maya@northstar.demo' }).lean();
  if (existing) {
    console.log('Demo seed data already present — skipping duplicate insert.');
    return;
  }

  const now = new Date();
  const daysFromNow = (d) => new Date(now.getTime() + d * 24 * 60 * 60 * 1000);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.IS_TEST ? 4 : 10);

  // Create verified demo users across two isolated organizations
  const [maya, david, priya, liam, elena, sam] = await User.create([
    { name: 'Maya Patel', email: 'maya@northstar.demo', passwordHash, verifiedAt: now, timezone: 'UTC' },
    { name: 'David Chen', email: 'david@northstar.demo', passwordHash, verifiedAt: now, timezone: 'America/New_York' },
    { name: 'Priya Sharma', email: 'priya@northstar.demo', passwordHash, verifiedAt: now, timezone: 'Asia/Kolkata' },
    { name: 'Liam OConnor', email: 'liam@northstar.demo', passwordHash, verifiedAt: now, timezone: 'Europe/London' },
    { name: 'Elena Brooks', email: 'elena@foundry.demo', passwordHash, verifiedAt: now, timezone: 'America/Chicago' },
    { name: 'Sam Rivera', email: 'sam@foundry.demo', passwordHash, verifiedAt: now, timezone: 'UTC' },
  ]);

  // Organization 1: Northstar Digital (primary rich demo workspace)
  const northstar = await Organization.create({
    name: 'Northstar Digital',
    description: 'Product engineering and platform operations workspace for web and mobile teams.',
    ownerId: maya._id,
    timezone: 'UTC',
  });

  await OrganizationMember.create([
    { orgId: northstar._id, userId: maya._id, role: 'owner', joinedAt: daysFromNow(-60), active: true },
    { orgId: northstar._id, userId: david._id, role: 'admin', joinedAt: daysFromNow(-55), active: true },
    { orgId: northstar._id, userId: priya._id, role: 'member', joinedAt: daysFromNow(-45), active: true },
    { orgId: northstar._id, userId: liam._id, role: 'member', joinedAt: daysFromNow(-30), active: true },
  ]);

  // Pending invitation
  await Invitation.create({
    orgId: northstar._id,
    email: 'jordan@northstar.demo',
    role: 'member',
    inviterId: maya._id,
    tokenHash: hashToken(crypto.randomBytes(32).toString('base64url')),
    status: 'pending',
    expiresAt: daysFromNow(6),
  });

  // Organization 2: Foundry Studio (separate tenant to demonstrate strict isolation)
  const foundry = await Organization.create({
    name: 'Foundry Studio',
    description: 'Independent client delivery workspace with strict tenant isolation.',
    ownerId: elena._id,
    timezone: 'America/Chicago',
  });

  await OrganizationMember.create([
    { orgId: foundry._id, userId: elena._id, role: 'owner', joinedAt: daysFromNow(-40), active: true },
    { orgId: foundry._id, userId: sam._id, role: 'member', joinedAt: daysFromNow(-35), active: true },
  ]);

  // Northstar Projects
  const [ecommerce, mobileApp, perfOpt, internalApi] = await Project.create([
    {
      orgId: northstar._id,
      name: 'E-commerce Platform Redesign',
      description: 'Migrate storefront checkout, cart persistence, and search indexing to the new design system.',
      createdBy: maya._id,
      priority: 'high',
      status: 'active',
      dueAt: daysFromNow(28),
      boardVersion: 4,
    },
    {
      orgId: northstar._id,
      name: 'Mobile Application Development',
      description: 'Deliver push notification preferences, offline draft queue, and biometric unlock for iOS & Android.',
      createdBy: david._id,
      priority: 'urgent',
      status: 'active',
      dueAt: daysFromNow(18),
      boardVersion: 2,
    },
    {
      orgId: northstar._id,
      name: 'Website Performance Optimization',
      description: 'Reduce LCP under 2.0s by trimming client bundles, caching API responses, and optimizing images.',
      createdBy: maya._id,
      priority: 'medium',
      status: 'on_hold',
      dueAt: daysFromNow(45),
      boardVersion: 1,
    },
    {
      orgId: northstar._id,
      name: 'Internal API Development',
      description: 'Private partner API gateway with scoped keys, audit logging, and strict rate limiting.',
      createdBy: david._id,
      priority: 'high',
      status: 'active',
      dueAt: daysFromNow(21),
      boardVersion: 1,
    },
  ]);

  // Foundry private project
  const foundryProject = await Project.create({
    orgId: foundry._id,
    name: 'Client Portal Revamp',
    description: 'Confidential tenant B project — must never be visible to Northstar Digital members.',
    createdBy: elena._id,
    priority: 'high',
    status: 'active',
    dueAt: daysFromNow(14),
    boardVersion: 1,
  });

  // Project memberships
  // Note: Liam is NOT in "Internal API Development" so we can demonstrate private project access control!
  await ProjectMember.create([
    { orgId: northstar._id, projectId: ecommerce._id, userId: maya._id, role: 'manager' },
    { orgId: northstar._id, projectId: ecommerce._id, userId: david._id, role: 'manager' },
    { orgId: northstar._id, projectId: ecommerce._id, userId: priya._id, role: 'manager' },
    { orgId: northstar._id, projectId: ecommerce._id, userId: liam._id, role: 'member' },

    { orgId: northstar._id, projectId: mobileApp._id, userId: david._id, role: 'manager' },
    { orgId: northstar._id, projectId: mobileApp._id, userId: priya._id, role: 'member' },
    { orgId: northstar._id, projectId: mobileApp._id, userId: liam._id, role: 'member' },

    { orgId: northstar._id, projectId: perfOpt._id, userId: maya._id, role: 'manager' },
    { orgId: northstar._id, projectId: perfOpt._id, userId: liam._id, role: 'member' },

    { orgId: northstar._id, projectId: internalApi._id, userId: david._id, role: 'manager' },
    { orgId: northstar._id, projectId: internalApi._id, userId: priya._id, role: 'member' },

    { orgId: foundry._id, projectId: foundryProject._id, userId: elena._id, role: 'manager' },
    { orgId: foundry._id, projectId: foundryProject._id, userId: sam._id, role: 'member' },
  ]);

  // Seed realistic tasks across all 4 Kanban columns
  const tasks = await Task.create([
    // E-commerce Redesign
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Audit checkout form validation edge cases',
      description: 'Review international postal codes, VAT ID formatting, and duplicate submit protection on payment confirmation.',
      assigneeId: liam._id,
      createdBy: maya._id,
      status: 'todo',
      priority: 'high',
      dueAt: daysFromNow(3),
      rank: 1024,
      tags: ['checkout', 'qa'],
      checklist: [
        { id: 'c1', text: 'Test UK and EU postal validation', done: true },
        { id: 'c2', text: 'Verify idempotency key on retry', done: false },
        { id: 'c3', text: 'Document empty cart redirect', done: false },
      ],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Implement sticky order summary on tablet viewport',
      description: 'Ensure the subtotal, tax estimate, and promo field stay accessible on 768px screens without overlapping inputs.',
      assigneeId: priya._id,
      createdBy: maya._id,
      status: 'todo',
      priority: 'medium',
      dueAt: daysFromNow(6),
      rank: 2048,
      tags: ['frontend', 'responsive'],
      checklist: [],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Build server-side cart reconciliation endpoint',
      description: 'Merge guest cart line items cleanly upon login while honoring current inventory limits and pricing snapshots.',
      assigneeId: david._id,
      createdBy: maya._id,
      status: 'in_progress',
      priority: 'urgent',
      dueAt: daysFromNow(-2), // Intentionally overdue
      rank: 1024,
      tags: ['backend', 'api'],
      checklist: [
        { id: 'c4', text: 'Write Mongo transaction for cart merge', done: true },
        { id: 'c5', text: 'Add stock cap warning response', done: false },
      ],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Design product filter drawer interactions',
      description: 'Replace sidebar accordions on mobile with a keyboard-navigable filter drawer showing active count.',
      assigneeId: liam._id,
      createdBy: priya._id,
      status: 'in_progress',
      priority: 'medium',
      dueAt: daysFromNow(4),
      rank: 2048,
      tags: ['ux', 'filters'],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Verify tax calculation webhooks in staging',
      description: 'Confirm retry behavior when the upstream tax calculator returns 503 during peak checkout traffic.',
      assigneeId: priya._id,
      createdBy: david._id,
      status: 'in_review',
      priority: 'high',
      dueAt: daysFromNow(1),
      rank: 1024,
      tags: ['billing', 'reliability'],
      checklist: [
        { id: 'c6', text: 'Simulate 503 timeout response', done: true },
        { id: 'c7', text: 'Confirm dead-letter log entry', done: true },
      ],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Migrate color and spacing tokens to CSS variables',
      description: 'Standardize neutral surfaces, borders, and accessible focus rings across all storefront views.',
      assigneeId: maya._id,
      createdBy: maya._id,
      status: 'completed',
      priority: 'low',
      dueAt: daysFromNow(-4),
      completedAt: daysFromNow(-5),
      rank: 1024,
      tags: ['design-system'],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Update product card alt-text accessibility audit',
      description: 'Provide descriptive alt labels for gallery thumbnails and verify keyboard carousel controls.',
      assigneeId: liam._id,
      createdBy: maya._id,
      status: 'completed',
      priority: 'medium',
      dueAt: daysFromNow(-2),
      completedAt: daysFromNow(-3),
      rank: 2048,
      tags: ['a11y'],
    },
    // Mobile App
    {
      orgId: northstar._id,
      projectId: mobileApp._id,
      title: 'Implement push notification quiet hours setting',
      description: 'Store timezone-aware quiet hour windows and suppress non-urgent alerts between 22:00 and 07:00 local time.',
      assigneeId: priya._id,
      createdBy: david._id,
      status: 'todo',
      priority: 'medium',
      dueAt: daysFromNow(8),
      rank: 1024,
      tags: ['notifications', 'mobile'],
    },
    {
      orgId: northstar._id,
      projectId: mobileApp._id,
      title: 'Fix token refresh race when app wakes from background',
      description: 'Ensure parallel API requests share a single in-flight refresh call instead of triggering reuse detection.',
      assigneeId: liam._id,
      createdBy: david._id,
      status: 'in_progress',
      priority: 'urgent',
      dueAt: daysFromNow(-1), // Intentionally overdue
      rank: 1024,
      tags: ['auth', 'bug'],
    },
    {
      orgId: northstar._id,
      projectId: mobileApp._id,
      title: 'QA biometric fallback prompt on older devices',
      description: 'Confirm passcode fallback triggers reliably when FaceID or fingerprint hardware is disabled.',
      assigneeId: david._id,
      createdBy: david._id,
      status: 'in_review',
      priority: 'high',
      dueAt: daysFromNow(2),
      rank: 1024,
      tags: ['security', 'qa'],
    },
    // Website Performance
    {
      orgId: northstar._id,
      projectId: perfOpt._id,
      title: 'Defer below-the-fold analytics chart bundles',
      description: 'Split Recharts routes using React lazy imports to reduce initial landing bundle size.',
      assigneeId: liam._id,
      createdBy: maya._id,
      status: 'todo',
      priority: 'low',
      dueAt: daysFromNow(14),
      rank: 1024,
      tags: ['performance'],
    },
    // Internal API
    {
      orgId: northstar._id,
      projectId: internalApi._id,
      title: 'Add scoped API key rotation workflow',
      description: 'Allow administrators to issue overlapping replacement keys with explicit expiry timestamps.',
      assigneeId: priya._id,
      createdBy: david._id,
      status: 'in_progress',
      priority: 'high',
      dueAt: daysFromNow(5),
      rank: 1024,
      tags: ['security', 'api'],
    },
    {
      orgId: northstar._id,
      projectId: internalApi._id,
      title: 'Enforce per-tenant rate limit headers',
      description: 'Expose RFC draft-7 RateLimit headers for internal partner integrations.',
      assigneeId: david._id,
      createdBy: david._id,
      status: 'completed',
      priority: 'medium',
      dueAt: daysFromNow(-3),
      completedAt: daysFromNow(-4),
      rank: 1024,
      tags: ['api'],
    },
    // Unassigned task
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      title: 'Prepare launch rollback checklist for ops review',
      description: 'Document feature-flag toggles, database index verification, and support escalation contacts.',
      assigneeId: null,
      createdBy: maya._id,
      status: 'todo',
      priority: 'low',
      dueAt: daysFromNow(12),
      rank: 3072,
      tags: ['ops'],
    },
    // Tenant B (Foundry Studio) confidential task
    {
      orgId: foundry._id,
      projectId: foundryProject._id,
      title: 'Draft confidential client migration schedule',
      description: 'Tenant B data strictly isolated from Northstar Digital.',
      assigneeId: sam._id,
      createdBy: elena._id,
      status: 'in_progress',
      priority: 'high',
      dueAt: daysFromNow(4),
      rank: 1024,
      tags: ['confidential'],
    },
  ]);

  // Seed Comments
  await Comment.create([
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      taskId: tasks[2]._id,
      authorId: maya._id,
      body: 'Let us prioritize the inventory cap check before merging guest carts so concurrent orders cannot oversell.',
      mentions: [david._id],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      taskId: tasks[2]._id,
      authorId: david._id,
      body: 'Agreed. The transaction now locks the SKU count check and returns a structured warning list for adjusted quantities.',
      mentions: [maya._id],
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      taskId: tasks[0]._id,
      authorId: priya._id,
      body: 'I added three test fixtures for Irish Eircodes and German postal formats in the QA sheet.',
      mentions: [liam._id],
    },
  ]);

  // Seed Activity Logs
  await ActivityLog.create([
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      taskId: tasks[2]._id,
      actorId: david._id,
      action: 'task.status_changed',
      entityId: tasks[2]._id,
      changes: { from: 'todo', to: 'in_progress' },
      createdAt: daysFromNow(-1),
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      taskId: tasks[4]._id,
      actorId: priya._id,
      action: 'task.status_changed',
      entityId: tasks[4]._id,
      changes: { from: 'in_progress', to: 'in_review' },
      createdAt: new Date(now.getTime() - 4 * 60 * 60 * 1000),
    },
    {
      orgId: northstar._id,
      projectId: mobileApp._id,
      taskId: tasks[8]._id,
      actorId: liam._id,
      action: 'comment.added',
      entityId: tasks[8]._id,
      createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
    },
    {
      orgId: northstar._id,
      projectId: ecommerce._id,
      actorId: maya._id,
      action: 'project.created',
      entityId: ecommerce._id,
      changes: { name: ecommerce.name },
      createdAt: daysFromNow(-10),
    },
  ]);

  // Seed Notifications
  await Notification.create([
    {
      orgId: northstar._id,
      userId: maya._id,
      projectId: ecommerce._id,
      taskId: tasks[2]._id,
      type: 'comment_mention',
      eventKey: `seed_mention:${tasks[2]._id}:maya`,
      message: 'David Chen mentioned you on "Build server-side cart reconciliation endpoint".',
      readAt: null,
    },
    {
      orgId: northstar._id,
      userId: maya._id,
      projectId: ecommerce._id,
      taskId: tasks[4]._id,
      type: 'task_status_changed',
      eventKey: `seed_status:${tasks[4]._id}:maya`,
      message: 'Priya Sharma moved "Verify tax calculation webhooks in staging" to in review.',
      readAt: null,
    },
    {
      orgId: northstar._id,
      userId: liam._id,
      projectId: mobileApp._id,
      taskId: tasks[8]._id,
      type: 'task_overdue',
      eventKey: `seed_overdue:${tasks[8]._id}:liam`,
      message: '"Fix token refresh race when app wakes from background" in Mobile Application Development is overdue.',
      readAt: null,
    },
    {
      orgId: northstar._id,
      userId: priya._id,
      projectId: ecommerce._id,
      taskId: tasks[1]._id,
      type: 'task_assigned',
      eventKey: `seed_assign:${tasks[1]._id}:priya`,
      message: 'Maya Patel assigned "Implement sticky order summary on tablet viewport" to you.',
      readAt: daysFromNow(-1),
    },
  ]);

  console.log('\nSeed complete! Demo accounts (all share password:', DEMO_PASSWORD, '):');
  console.log('  Northstar Digital (Owner):  maya@northstar.demo');
  console.log('  Northstar Digital (Admin):  david@northstar.demo');
  console.log('  Northstar Digital (PM/Mem): priya@northstar.demo');
  console.log('  Northstar Digital (Member): liam@northstar.demo  (no access to Internal API project)');
  console.log('  Foundry Studio (Owner):     elena@foundry.demo   (separate isolated tenant)');
  console.log('  Foundry Studio (Member):    sam@foundry.demo\n');
}

// Run when invoked directly via `node src/scripts/seed.js`
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  connectDatabase()
    .then(() => runSeed())
    .then(() => disconnectDatabase())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
