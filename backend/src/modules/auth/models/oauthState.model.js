import mongoose from 'mongoose';

const oauthStateSchema = new mongoose.Schema(
  {
    stateHash: {
      type: String,
      required: true,
      unique: true,
    },
    codeVerifier: {
      type: String,
      required: true,
    },
    nonce: {
      type: String,
      required: true,
    },
    returnTo: {
      type: String,
      default: '/workspaces',
    },
    linkUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'oauth_states',
  }
);

oauthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OAuthState = mongoose.models.OAuthState || mongoose.model('OAuthState', oauthStateSchema);
