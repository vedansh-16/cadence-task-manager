import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let memoryReplSet = null;

export async function connectDatabase(uriOverride = null) {
  let uri = uriOverride || env.MONGODB_URI;

  if (!uri && !env.IS_PROD && env.ALLOW_IN_MEMORY_DB) {
    logger.warn(
      'Starting ephemeral MongoMemoryReplSet (development only — data will not persist across restarts)'
    );
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    memoryReplSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    uri = memoryReplSet.getUri();
  }

  if (!uri) {
    throw new Error(
      'MONGODB_URI is not set. Configure MONGODB_URI in backend/.env (or set ALLOW_IN_MEMORY_DB=true for local dev without MongoDB).'
    );
  }

  mongoose.set('strictQuery', true);
  mongoose.set('sanitizeFilter', false); // We strictly validate/construct all filters via Zod & services

  await mongoose.connect(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  });

  logger.info('Connected to MongoDB');
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  if (memoryReplSet) {
    await memoryReplSet.stop();
    memoryReplSet = null;
  }
}

/**
 * Runs a callback inside a MongoDB transaction.
 * Replica set (Atlas M0, local replSet, or MongoMemoryReplSet) is required per SRS.
 */
export async function withTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
