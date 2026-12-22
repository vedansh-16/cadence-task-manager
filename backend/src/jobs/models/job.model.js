import mongoose from 'mongoose';

const jobSchema = new mongoose.Schema(
  {
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
    },
    type: {
      type: String,
      required: true,
      enum: [
        'send_verification_email',
        'send_password_reset_email',
        'send_invitation_email',
        'send_task_assigned_email',
        'send_task_status_email',
        'send_mention_email',
        'task_deadline_reminder_24h',
        'task_deadline_due',
        'task_overdue_notice',
        'cleanup_attachment',
        'cleanup_project_children',
      ],
    },
    eventKey: {
      type: String,
      required: true,
      unique: true,
      maxlength: 256,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    runAt: {
      type: Date,
      required: true,
    },
    state: {
      type: String,
      required: true,
      enum: ['pending', 'leased', 'sent', 'failed', 'cancelled'],
      default: 'pending',
    },
    attempts: {
      type: Number,
      required: true,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      required: true,
      default: 5,
    },
    leaseUntil: {
      type: Date,
      default: null,
    },
    leaseId: {
      type: String,
      default: null,
    },
    lastError: {
      type: String,
      default: null,
      maxlength: 1000,
    },
    sentAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'jobs',
  }
);

jobSchema.index({ state: 1, runAt: 1 });
jobSchema.index({ state: 1, leaseUntil: 1 });
jobSchema.index({ orgId: 1, state: 1 });

export const Job = mongoose.models.Job || mongoose.model('Job', jobSchema);
