process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { startTestReplSet, clearTestDb, stopTestReplSet } from './helpers/testDb.js';
import { signJobRequest } from '../utils/tokens.js';
import { Job } from '../jobs/models/job.model.js';
import { runJobBatch } from '../jobs/jobRunner.js';
import { Task } from '../modules/tasks/models/task.model.js';

let app;

async function registerAndLogin(name, email, password = 'StrongPassword!123') {
  const reg = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email, password });
  expect(reg.status).toBe(201);
  const verifyToken = reg.body.data._devVerificationToken;
  expect(verifyToken).toBeTruthy();

  const ver = await request(app).post('/api/v1/auth/verify').send({ token: verifyToken });
  expect(ver.status).toBe(200);

  const login = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(login.status).toBe(200);
  const cookies = login.headers['set-cookie'];
  return {
    user: login.body.data.user,
    accessToken: login.body.data.accessToken,
    csrfToken: login.body.data.csrfToken,
    cookies,
  };
}

function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

describe('SRS Integration Suite (real MongoDB replica set + transactions)', () => {
  beforeAll(async () => {
    await startTestReplSet();
    app = createApp();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await stopTestReplSet();
  });

  it('enforces registration duplicate check, unverified login denial, refresh rotation, and reuse revocation', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'ValidPassword!123',
    });
    expect(reg.status).toBe(201);

    // Duplicate email rejected
    const dup = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice 2',
      email: 'ALICE@example.com',
      password: 'ValidPassword!123',
    });
    expect(dup.status).toBe(409);

    // Unverified login denied
    const unverifiedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'ValidPassword!123',
    });
    expect(unverifiedLogin.status).toBe(403);

    // Verify with single-use token
    const token = reg.body.data._devVerificationToken;
    const v1 = await request(app).post('/api/v1/auth/verify').send({ token });
    expect(v1.status).toBe(200);
    // Token cannot be reused
    const v2 = await request(app).post('/api/v1/auth/verify').send({ token });
    expect(v2.status).toBe(410);

    // Valid login + refresh rotation
    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'ValidPassword!123',
    });
    expect(login.status).toBe(200);
    const cookie1 = login.headers['set-cookie'];

    const ref1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie1)
      .send({});
    expect(ref1.status).toBe(200);
    const cookie2 = ref1.headers['set-cookie'];

    // Reuse detection: presenting OLD revoked cookie1 revokes the ENTIRE family!
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie1)
      .send({});
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('REFRESH_REUSE_DETECTED');

    // Even cookie2 (same family) is now revoked
    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie2)
      .send({});
    expect(afterReuse.status).toBe(401);
  });

  it('enforces multi-tenant isolation, private project access, RBAC, and invitation lifecycle', async () => {
    const ownerA = await registerAndLogin('Owner A', 'ownera@tenant.test');
    const memberA = await registerAndLogin('Member A', 'membera@tenant.test');
    const ownerB = await registerAndLogin('Owner B', 'ownerb@tenant.test');

    // Create Org A and Org B atomically
    const orgARes = await request(app)
      .post('/api/v1/organizations')
      .set(authHeader(ownerA.accessToken))
      .send({ name: 'Org Alpha' });
    expect(orgARes.status).toBe(201);
    const orgAId = orgARes.body.data.id;

    const orgBRes = await request(app)
      .post('/api/v1/organizations')
      .set(authHeader(ownerB.accessToken))
      .send({ name: 'Org Beta' });
    const orgBId = orgBRes.body.data.id;

    // Cross-tenant org access returns 404 (no existence leak)
    const crossOrg = await request(app)
      .get(`/api/v1/organizations/${orgBId}`)
      .set(authHeader(ownerA.accessToken));
    expect(crossOrg.status).toBe(404);

    // Owner A invites Member A; duplicate pending rejected
    const inv1 = await request(app)
      .post(`/api/v1/organizations/${orgAId}/invitations`)
      .set(authHeader(ownerA.accessToken))
      .send({ email: 'membera@tenant.test', role: 'member' });
    expect(inv1.status).toBe(201);
    const inviteToken = inv1.body.data._devInviteToken;

    const invDup = await request(app)
      .post(`/api/v1/organizations/${orgAId}/invitations`)
      .set(authHeader(ownerA.accessToken))
      .send({ email: 'membera@tenant.test', role: 'member' });
    expect(invDup.status).toBe(409);

    // Wrong email cannot accept invite (403)
    const wrongAccept = await request(app)
      .post('/api/v1/invitations/accept')
      .set(authHeader(ownerB.accessToken))
      .send({ token: inviteToken });
    expect(wrongAccept.status).toBe(403);

    // Right email accepts once; second accept rejected
    const accept1 = await request(app)
      .post('/api/v1/invitations/accept')
      .set(authHeader(memberA.accessToken))
      .send({ token: inviteToken });
    expect(accept1.status).toBe(200);

    const accept2 = await request(app)
      .post('/api/v1/invitations/accept')
      .set(authHeader(memberA.accessToken))
      .send({ token: inviteToken });
    expect(accept2.status).toBe(409);

    // Member cannot create projects or change roles (403)
    const memberCreateProj = await request(app)
      .post(`/api/v1/organizations/${orgAId}/projects`)
      .set(authHeader(memberA.accessToken))
      .send({ name: 'Unauthorized Project' });
    expect(memberCreateProj.status).toBe(403);

    const memberEscalate = await request(app)
      .patch(`/api/v1/organizations/${orgAId}/members/${memberA.user.id}`)
      .set(authHeader(memberA.accessToken))
      .send({ role: 'admin' });
    expect(memberEscalate.status).toBe(403);

    // Owner A creates private project; Member A cannot see or open it (404)
    const projRes = await request(app)
      .post(`/api/v1/organizations/${orgAId}/projects`)
      .set(authHeader(ownerA.accessToken))
      .send({ name: 'Private Roadmap' });
    expect(projRes.status).toBe(201);
    const projId = projRes.body.data.id;

    const memberView = await request(app)
      .get(`/api/v1/organizations/${orgAId}/projects/${projId}`)
      .set(authHeader(memberA.accessToken));
    expect(memberView.status).toBe(404);

    // Assigning non-project member rejected with 422
    const badAssign = await request(app)
      .post(`/api/v1/organizations/${orgAId}/projects/${projId}/tasks`)
      .set(authHeader(ownerA.accessToken))
      .send({ title: 'Should fail', assigneeId: memberA.user.id });
    expect(badAssign.status).toBe(422);

    // Add Member A to project, assign task, then removing Member A is blocked with 409!
    await request(app)
      .post(`/api/v1/organizations/${orgAId}/projects/${projId}/members`)
      .set(authHeader(ownerA.accessToken))
      .send({ userId: memberA.user.id, role: 'member' });

    const taskRes = await request(app)
      .post(`/api/v1/organizations/${orgAId}/projects/${projId}/tasks`)
      .set(authHeader(ownerA.accessToken))
      .send({ title: 'Assigned work item', assigneeId: memberA.user.id });
    expect(taskRes.status).toBe(201);

    const removeBlocked = await request(app)
      .delete(`/api/v1/organizations/${orgAId}/members/${memberA.user.id}`)
      .set(authHeader(ownerA.accessToken));
    expect(removeBlocked.status).toBe(409);

    // Owner cannot leave without transferring or deleting (409)
    const ownerLeave = await request(app)
      .post(`/api/v1/organizations/${orgAId}/leave`)
      .set(authHeader(ownerA.accessToken));
    expect(ownerLeave.status).toBe(409);
  });

  it('serializes concurrent Kanban board moves with boardVersion and handles optimistic conflicts', async () => {
    const owner = await registerAndLogin('Board Owner', 'board@test.io');
    const org = (
      await request(app)
        .post('/api/v1/organizations')
        .set(authHeader(owner.accessToken))
        .send({ name: 'Board Org' })
    ).body.data;
    const proj = (
      await request(app)
        .post(`/api/v1/organizations/${org.id}/projects`)
        .set(authHeader(owner.accessToken))
        .send({ name: 'Kanban Proj' })
    ).body.data;

    const t1 = (
      await request(app)
        .post(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks`)
        .set(authHeader(owner.accessToken))
        .send({ title: 'Task One', status: 'todo' })
    ).body.data;

    const boardBefore = (
      await request(app)
        .get(`/api/v1/organizations/${org.id}/projects/${proj.id}/board`)
        .set(authHeader(owner.accessToken))
    ).body.data;

    // Two concurrent moves with same boardVersion -> one succeeds (200), one conflicts (409)
    const [m1, m2] = await Promise.all([
      request(app)
        .patch(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks/${t1.id}/move`)
        .set(authHeader(owner.accessToken))
        .send({
          status: 'in_progress',
          beforeId: null,
          afterId: null,
          version: t1.version,
          boardVersion: boardBefore.boardVersion,
        }),
      request(app)
        .patch(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks/${t1.id}/move`)
        .set(authHeader(owner.accessToken))
        .send({
          status: 'in_review',
          beforeId: null,
          afterId: null,
          version: t1.version,
          boardVersion: boardBefore.boardVersion,
        }),
    ]);

    const statuses = [m1.status, m2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Stale task PATCH rejected with 409
    const stalePatch = await request(app)
      .patch(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks/${t1.id}`)
      .set(authHeader(owner.accessToken))
      .send({ version: 0, title: 'Stale overwrite' });
    expect(stalePatch.status).toBe(409);
  });

  it('rejects unsafe attachment uploads (SVG/fake MIME) and verifies private signed downloads', async () => {
    const owner = await registerAndLogin('File Owner', 'files@test.io');
    const stranger = await registerAndLogin('Stranger', 'stranger@test.io');
    const org = (
      await request(app)
        .post('/api/v1/organizations')
        .set(authHeader(owner.accessToken))
        .send({ name: 'Files Org' })
    ).body.data;
    const proj = (
      await request(app)
        .post(`/api/v1/organizations/${org.id}/projects`)
        .set(authHeader(owner.accessToken))
        .send({ name: 'Secure Files Proj' })
    ).body.data;
    const task = (
      await request(app)
        .post(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks`)
        .set(authHeader(owner.accessToken))
        .send({ title: 'Upload Task' })
    ).body.data;

    // SVG spoofed as image/png rejected with 415
    const svgUpload = await request(app)
      .post(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks/${task.id}/attachments`)
      .set(authHeader(owner.accessToken))
      .attach('file', Buffer.from('<svg><script>alert(1)</script></svg>'), {
        filename: 'evil.png',
        contentType: 'image/png',
      });
    expect(svgUpload.status).toBe(415);

    // Valid PNG magic bytes accepted (201)
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52,
    ]);
    const okUpload = await request(app)
      .post(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks/${task.id}/attachments`)
      .set(authHeader(owner.accessToken))
      .attach('file', validPng, { filename: 'spec.png', contentType: 'image/png' });
    expect(okUpload.status).toBe(201);
    const attId = okUpload.body.data.id;

    // Unauthorized user blocked from getting signed URL (404)
    const unauthDl = await request(app)
      .get(
        `/api/v1/organizations/${org.id}/projects/${proj.id}/tasks/${task.id}/attachments/${attId}/download`
      )
      .set(authHeader(stranger.accessToken));
    expect(unauthDl.status).toBe(404);

    // Owner gets short-lived signed download URL and fetches file bytes
    const dlInfo = await request(app)
      .get(
        `/api/v1/organizations/${org.id}/projects/${proj.id}/tasks/${task.id}/attachments/${attId}/download`
      )
      .set(authHeader(owner.accessToken));
    expect(dlInfo.status).toBe(200);
    const parsedUrl = new URL(dlInfo.body.data.downloadUrl);
    const fileResp = await request(app).get(`${parsedUrl.pathname}${parsedUrl.search}`);
    expect(fileResp.status).toBe(200);
    expect(fileResp.headers['x-content-type-options']).toBe('nosniff');
  });

  it('authenticates scheduler endpoint, claims due jobs atomically, suppresses completed tasks, and computes zero-safe analytics', async () => {
    const owner = await registerAndLogin('Job Owner', 'jobs@test.io');
    const org = (
      await request(app)
        .post('/api/v1/organizations')
        .set(authHeader(owner.accessToken))
        .send({ name: 'Jobs Org' })
    ).body.data;
    const proj = (
      await request(app)
        .post(`/api/v1/organizations/${org.id}/projects`)
        .set(authHeader(owner.accessToken))
        .send({ name: 'Analytics & Jobs' })
    ).body.data;

    // Empty analytics returns zeros (no division by zero)
    const emptyAnalytics = await request(app)
      .get(`/api/v1/organizations/${org.id}/analytics`)
      .set(authHeader(owner.accessToken));
    expect(emptyAnalytics.status).toBe(200);
    expect(emptyAnalytics.body.data.summary.completionRate).toBe(0);

    // Scheduler endpoint rejects missing/bad credentials
    const badSched = await request(app).post('/api/v1/internal/jobs/run').send({});
    expect(badSched.status).toBe(401);

    // Valid HMAC-signed scheduler call succeeds
    const ts = String(Date.now());
    const body = { batchSize: 10 };
    const sig = signJobRequest(ts, JSON.stringify(body));
    const okSched = await request(app)
      .post('/api/v1/internal/jobs/run')
      .set('X-Job-Timestamp', ts)
      .set('X-Job-Signature', sig)
      .send(body);
    expect(okSched.status).toBe(200);

    // Create task due in 2h, complete it BEFORE reminder runs -> reminder MUST be suppressed!
    const dueSoon = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const task = (
      await request(app)
        .post(`/api/v1/organizations/${org.id}/projects/${proj.id}/tasks`)
        .set(authHeader(owner.accessToken))
        .send({ title: 'Reminder Suppression Task', assigneeId: owner.user.id, dueAt: dueSoon })
    ).body.data;

    // Complete the task
    await Task.updateOne({ _id: task.id }, { $set: { status: 'completed', completedAt: new Date() } });

    // Force reminder dueAt to past to simulate catch-up run
    await Job.updateMany(
      { 'payload.taskId': task.id, type: 'task_deadline_due' },
      { $set: { state: 'pending', runAt: new Date(Date.now() - 1000) } }
    );

    const stats = await runJobBatch({ batchSize: 20 });
    expect(stats.suppressed).toBeGreaterThanOrEqual(1);
  });
});
