import mongoose from 'mongoose';

const projectSchema = new mongoose.Schema(
  {
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    priority: {
      type: String,
      required: true,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
    },
    status: {
      type: String,
      required: true,
      enum: ['active', 'on_hold', 'completed', 'archived'],
      default: 'active',
    },
    dueAt: {
      type: Date,
      default: null,
    },
    boardVersion: {
      type: Number,
      required: true,
      default: 0,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'projects',
  }
);

projectSchema.index({ orgId: 1, status: 1 });
projectSchema.index({ orgId: 1, updatedAt: -1 });
projectSchema.index({ orgId: 1, deletedAt: 1, status: 1 });

export const Project = mongoose.models.Project || mongoose.model('Project', projectSchema);
