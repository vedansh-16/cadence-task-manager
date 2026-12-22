import mongoose from 'mongoose';

const organizationMemberSchema = new mongoose.Schema(
  {
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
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
      enum: ['owner', 'admin', 'member'],
      default: 'member',
    },
    joinedAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    active: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  {
    timestamps: true,
    collection: 'organization_members',
  }
);

organizationMemberSchema.index({ orgId: 1, userId: 1 }, { unique: true });
organizationMemberSchema.index({ userId: 1, active: 1 });
// Enforce at most one active owner per organization at the database level
organizationMemberSchema.index(
  { orgId: 1 },
  {
    unique: true,
    partialFilterExpression: { role: 'owner', active: true },
  }
);

export const OrganizationMember =
  mongoose.models.OrganizationMember ||
  mongoose.model('OrganizationMember', organizationMemberSchema);
