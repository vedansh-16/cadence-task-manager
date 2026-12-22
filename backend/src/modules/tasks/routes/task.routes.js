import { Router } from 'express';
import * as taskController from '../controllers/task.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import {
  requireOrgAccess,
  requireProjectAccess,
  requireProjectManager,
  rejectArchivedProject,
} from '../../../middleware/tenant.js';
import { validate } from '../../../middleware/validate.js';
import {
  createTaskSchema,
  updateTaskSchema,
  deleteTaskSchema,
  moveTaskSchema,
  listTasksQuerySchema,
  boardQuerySchema,
  myTasksQuerySchema,
} from '../validators/task.validator.js';

export const taskRouter = Router({ mergeParams: true });
export const boardRouter = Router({ mergeParams: true });
export const myTasksRouter = Router({ mergeParams: true });

// Mounted at /organizations/:orgId/projects/:projectId/tasks
taskRouter.use(requireAuth, requireOrgAccess, requireProjectAccess);

taskRouter.get('/', validate({ query: listTasksQuerySchema }), taskController.listTasks);
taskRouter.post(
  '/',
  requireProjectManager,
  rejectArchivedProject,
  validate({ body: createTaskSchema }),
  taskController.createTask
);
taskRouter.get('/:taskId', taskController.getTask);
taskRouter.patch(
  '/:taskId',
  rejectArchivedProject,
  validate({ body: updateTaskSchema }),
  taskController.updateTask
);
taskRouter.patch(
  '/:taskId/move',
  rejectArchivedProject,
  validate({ body: moveTaskSchema }),
  taskController.moveTask
);
taskRouter.delete(
  '/:taskId',
  requireProjectManager,
  rejectArchivedProject,
  validate({ body: deleteTaskSchema }),
  taskController.deleteTask
);

// Mounted at /organizations/:orgId/projects/:projectId/board
boardRouter.use(requireAuth, requireOrgAccess, requireProjectAccess);
boardRouter.get('/', validate({ query: boardQuerySchema }), taskController.getBoard);

// Mounted at /organizations/:orgId/my-tasks
myTasksRouter.use(requireAuth, requireOrgAccess);
myTasksRouter.get('/', validate({ query: myTasksQuerySchema }), taskController.getMyTasks);
