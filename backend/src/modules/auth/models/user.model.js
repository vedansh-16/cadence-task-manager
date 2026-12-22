import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    passwordHash: {
      type: String,
      default: null,
      select: false,
    },
    googleSub: {
      type: String,
      default: undefined,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    avatar: {
      type: String,
      default: null,
      maxlength: 500,
    },
    timezone: {
      type: String,
      required: true,
      default: 'UTC',
    },
    disabled: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    timestamps: true,
    collection: 'users',
  }
);

userSchema.pre('validate', function (next) {
  if (!this.passwordHash && !this.googleSub) {
    // Allow passwordHash selection omission during updates by only enforcing on new docs
    if (this.isNew) {
      return next(new Error('User must have either a passwordHash or a googleSub'));
    }
  }
  return next();
});

userSchema.index(
  { googleSub: 1 },
  {
    unique: true,
    partialFilterExpression: { googleSub: { $type: 'string' } },
  }
);

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

export const User = mongoose.models.User || mongoose.model('User', userSchema);
