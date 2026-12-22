import mongoose from 'mongoose';

const checklistItemSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    done: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  { _id: false }
);

const taskSchema = new mongoose.Schema(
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
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 160,
    },
    description: {
      type: String,
      default: '',
      maxlength: 10000,
    },
    assigneeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      required: true,
      enum: ['todo', 'in_progress', 'in_review', 'completed'],
      default: 'todo',
    },
    priority: {
      type: String,
      required: true,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
    },
    dueAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    rank: {
      type: Number,
      required: true,
      default: 1024,
    },
    version: {
      type: Number,
      required: true,
      default: 0,
    },
    tags: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 20,
        message: 'Maximum of 20 tags allowed per task',
      },
    },
    checklist: {
      type: [checklistItemSchema],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 50,
        message: 'Maximum of 50 checklist entries allowed per task',
      },
    },
    parentTaskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'tasks',
  }
);

taskSchema.index({ orgId: 1, projectId: 1, status: 1, rank: 1, _id: 1 });
taskSchema.index({ orgId: 1, assigneeId: 1, status: 1, dueAt: 1 });
taskSchema.index({ orgId: 1, projectId: 1, dueAt: 1 });
taskSchema.index({ orgId: 1, projectId: 1, parentTaskId: 1 });
taskSchema.index({ title: 'text', description: 'text' });

export const Task = mongoose.models.Task || mongoose.model('Task', taskSchema);
