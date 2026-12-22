import mongoose from 'mongoose';

const projectMemberSchema = new mongoose.Schema(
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
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      required: true,
      enum: ['manager', 'member'],
      default: 'member',
    },
  },
  {
    timestamps: true,
    collection: 'project_members',
  }
);

projectMemberSchema.index({ orgId: 1, projectId: 1, userId: 1 }, { unique: true });
projectMemberSchema.index({ orgId: 1, userId: 1 });

export const ProjectMember =
  mongoose.models.ProjectMember || mongoose.model('ProjectMember', projectMemberSchema);
