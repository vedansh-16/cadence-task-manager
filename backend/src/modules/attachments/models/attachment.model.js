import mongoose from 'mongoose';
import { ALLOWED_MIME_TYPES, MAX_ATTACHMENT_BYTES } from '../../../utils/constants.js';

const attachmentSchema = new mongoose.Schema(
  {
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      required: true,
    },
    uploaderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
    },
    filename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mime: {
      type: String,
      required: true,
      enum: ALLOWED_MIME_TYPES,
    },
    size: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_ATTACHMENT_BYTES,
    },
    status: {
      type: String,
      required: true,
      enum: ['pending', 'ready', 'deleting', 'deleted'],
      default: 'pending',
    },
  },
  {
    timestamps: true,
    collection: 'attachments',
  }
);

attachmentSchema.index({ orgId: 1, taskId: 1, status: 1 });

export const Attachment =
  mongoose.models.Attachment || mongoose.model('Attachment', attachmentSchema);
