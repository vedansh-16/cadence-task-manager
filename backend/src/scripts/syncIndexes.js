import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

// Import all models so their indexes are registered
import '../modules/auth/models/user.model.js';
import '../modules/auth/models/session.model.js';
import '../modules/auth/models/authToken.model.js';
import '../modules/auth/models/oauthState.model.js';
import '../modules/organizations/models/organization.model.js';
import '../modules/organizations/models/organizationMember.model.js';
import '../modules/organizations/models/invitation.model.js';
import '../modules/projects/models/project.model.js';
import '../modules/projects/models/projectMember.model.js';
import '../modules/tasks/models/task.model.js';
import '../modules/comments/models/comment.model.js';
import '../modules/notifications/models/notification.model.js';
import '../modules/notifications/models/activityLog.model.js';
import '../modules/attachments/models/attachment.model.js';
import '../jobs/models/job.model.js';

async function syncAllIndexes() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to sync indexes');
  }
  await connectDatabase();
  const names = mongoose.modelNames();
  for (const name of names) {
    const model = mongoose.model(name);
    await model.syncIndexes();
    logger.info({ model: name }, 'Synced MongoDB indexes');
  }
  await disconnectDatabase();
}

syncAllIndexes().catch((err) => {
  logger.error({ err }, 'Index sync failed');
  process.exit(1);
});
