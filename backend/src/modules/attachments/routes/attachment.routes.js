import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { Attachment } from '../models/attachment.model.js';
import { Task } from '../../tasks/models/task.model.js';
import { User } from '../../auth/models/user.model.js';
import { requireAuth } from '../../../middleware/auth.js';
import {
  requireOrgAccess,
  requireProjectAccess,
  rejectArchivedProject,
  checkProjectAccessPolicy,
} from '../../../middleware/tenant.js';
import { uploadLimiter } from '../../../middleware/rateLimits.js';
import {
  detectMimeFromMagicBytes,
  generateStorageKey,
  getObjectBuffer,
  putObject,
  deleteObject,
} from '../../../config/storage.js';
import { env } from '../../../config/env.js';
import { ALLOWED_MIME_TYPES, MAX_ATTACHMENT_BYTES } from '../../../utils/constants.js';
import { asyncHandler, Errors, sendSuccess } from '../../../utils/errors.js';
import { signDownloadToken, verifyDownloadToken } from '../../../utils/tokens.js';
import { toObjectId } from '../../../utils/helpers.js';
import { enqueueJob } from '../../../jobs/jobService.js';
import { recordActivity } from '../../notifications/services/activity.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ATTACHMENT_BYTES,
    files: 1,
  },
});

function sanitizeFilename(original) {
  const base = path.basename(String(original || 'attachment')).replace(/[^\w.\- ]+/g, '_');
  return base.slice(0, 255) || 'attachment';
}

export const attachmentRouter = Router({ mergeParams: true });
export const attachmentDownloadRouter = Router();

// Publicly-reachable signed URL endpoint — STRICTLY verified by short-lived signed JWT + current RBAC policy
attachmentDownloadRouter.get(
  '/download',
  asyncHandler(async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) throw Errors.unauthorized('Missing download token');

    let payload;
    try {
      payload = verifyDownloadToken(token);
    } catch {
      throw Errors.unauthorized('Download link has expired or is invalid', 'DOWNLOAD_TOKEN_EXPIRED');
    }

    // Re-verify user still holds active access to this org & project!
    const access = await checkProjectAccessPolicy(
      toObjectId(payload.uid),
      toObjectId(payload.oid),
      toObjectId(payload.pid)
    );
    if (!access) {
      throw Errors.notFound('Attachment not found');
    }

    const attachment = await Attachment.findOne({
      _id: toObjectId(payload.aid),
      orgId: toObjectId(payload.oid),
      projectId: toObjectId(payload.pid),
      taskId: toObjectId(payload.tid),
      status: 'ready',
    }).lean();

    if (!attachment) {
      throw Errors.notFound('Attachment not found');
    }

    const buffer = await getObjectBuffer(attachment.storageKey);
    const isPdf = attachment.mime === 'application/pdf';
    res.setHeader('Content-Type', attachment.mime);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${isPdf ? 'attachment' : 'inline'}; filename="${attachment.filename.replace(/"/g, '')}"`
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buffer);
  })
);

attachmentRouter.use(requireAuth, requireOrgAccess, requireProjectAccess);

attachmentRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const taskId = toObjectId(req.params.taskId, 'task ID');
    const task = await Task.findOne({
      _id: taskId,
      orgId: req.org._id,
      projectId: req.project._id,
      deletedAt: null,
    }).lean();
    if (!task) throw Errors.notFound('Task not found');

    const docs = await Attachment.find({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      status: 'ready',
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const uploaderIds = Array.from(new Set(docs.map((a) => String(a.uploaderId))));
    const users = await User.find({ _id: { $in: uploaderIds } })
      .select('name avatar')
      .lean();
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const data = docs.map((a) => {
      const uploader = userMap.get(String(a.uploaderId));
      return {
        id: String(a._id),
        taskId: String(a.taskId),
        filename: a.filename,
        mime: a.mime,
        size: a.size,
        uploader: uploader ? { id: String(uploader._id), name: uploader.name } : null,
        createdAt: a.createdAt,
      };
    });

    return sendSuccess(res, data, 200, { nextCursor: null });
  })
);

attachmentRouter.post(
  '/',
  rejectArchivedProject,
  uploadLimiter,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const taskId = toObjectId(req.params.taskId, 'task ID');
    const task = await Task.findOne({
      _id: taskId,
      orgId: req.org._id,
      projectId: req.project._id,
      deletedAt: null,
    }).lean();
    if (!task) throw Errors.notFound('Task not found');

    if (!req.file) {
      throw Errors.badRequest('Please attach a file using the "file" field');
    }

    if (req.file.size > MAX_ATTACHMENT_BYTES) {
      throw Errors.payloadTooLarge();
    }

    // Validate actual binary magic bytes (rejects SVG, HTML, executables, spoofed MIME)
    const detectedMime = detectMimeFromMagicBytes(req.file.buffer);
    if (!detectedMime || !ALLOWED_MIME_TYPES.includes(detectedMime)) {
      throw Errors.unsupportedMedia();
    }

    const storageKey = generateStorageKey(detectedMime);
    const safeFilename = sanitizeFilename(req.file.originalname);

    // Record pending metadata first for orphan cleanup safety
    const attachment = await Attachment.create({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      uploaderId: req.user._id,
      storageKey,
      filename: safeFilename,
      mime: detectedMime,
      size: req.file.size,
      status: 'pending',
    });

    try {
      await putObject(storageKey, req.file.buffer, detectedMime);
      attachment.status = 'ready';
      await attachment.save();
    } catch (err) {
      await deleteObject(storageKey).catch(() => {});
      await Attachment.deleteOne({ _id: attachment._id }).catch(() => {});
      throw err;
    }

    await recordActivity({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      actorId: req.user._id,
      action: 'attachment.uploaded',
      entityId: attachment._id,
      changes: { filename: safeFilename, mime: detectedMime, size: req.file.size },
    });

    return sendSuccess(
      res,
      {
        id: String(attachment._id),
        taskId: String(task._id),
        filename: attachment.filename,
        mime: attachment.mime,
        size: attachment.size,
        uploader: { id: String(req.user._id), name: req.user.name },
        createdAt: attachment.createdAt,
      },
      201
    );
  })
);

attachmentRouter.get(
  '/:id/download',
  asyncHandler(async (req, res) => {
    const taskId = toObjectId(req.params.taskId, 'task ID');
    const attId = toObjectId(req.params.id, 'attachment ID');
    const attachment = await Attachment.findOne({
      _id: attId,
      orgId: req.org._id,
      projectId: req.project._id,
      taskId,
      status: 'ready',
    }).lean();
    if (!attachment) throw Errors.notFound('Attachment not found');

    const expiresIn = 120;
    const token = signDownloadToken({
      attachmentId: attachment._id,
      orgId: req.org._id,
      projectId: req.project._id,
      taskId,
      userId: req.user._id,
      expiresSec: expiresIn,
    });

    return sendSuccess(res, {
      downloadUrl: `${env.API_ORIGIN}/api/v1/attachments/download?token=${encodeURIComponent(token)}`,
      filename: attachment.filename,
      mime: attachment.mime,
      expiresInSeconds: expiresIn,
    });
  })
);

attachmentRouter.delete(
  '/:id',
  rejectArchivedProject,
  asyncHandler(async (req, res) => {
    const taskId = toObjectId(req.params.taskId, 'task ID');
    const attId = toObjectId(req.params.id, 'attachment ID');
    const attachment = await Attachment.findOne({
      _id: attId,
      orgId: req.org._id,
      projectId: req.project._id,
      taskId,
      status: 'ready',
    });
    if (!attachment) throw Errors.notFound('Attachment not found');

    const isUploader = String(attachment.uploaderId) === String(req.user._id);
    if (!isUploader && !req.canManageProject) {
      throw Errors.forbidden('Only the uploader or a project manager can delete this attachment');
    }

    attachment.status = 'deleting';
    await attachment.save();

    await enqueueJob({
      orgId: req.org._id,
      type: 'cleanup_attachment',
      eventKey: `cleanup_att:${attachment._id}`,
      payload: { attachmentId: String(attachment._id) },
      runAt: new Date(),
    });

    await recordActivity({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId,
      actorId: req.user._id,
      action: 'attachment.deleted',
      entityId: attachment._id,
      changes: { filename: attachment.filename },
    });

    return res.status(204).send();
  })
);
