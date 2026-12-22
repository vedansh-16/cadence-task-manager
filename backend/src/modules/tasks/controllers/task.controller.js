import * as taskService from '../services/task.service.js';
import { sendSuccess, asyncHandler } from '../../../utils/errors.js';

export const listTasks = asyncHandler(async (req, res) => {
  const result = await taskService.listTasks(req.org, req.project, req.query);
  return sendSuccess(res, result.data, 200, result.meta);
});

export const createTask = asyncHandler(async (req, res) => {
  const task = await taskService.createTask(req.org, req.project, req.user, req.body);
  return sendSuccess(res, task, 201);
});

export const getTask = asyncHandler(async (req, res) => {
  const task = await taskService.getTaskById(req.org, req.project, req.params.taskId);
  return sendSuccess(res, task, 200);
});

export const updateTask = asyncHandler(async (req, res) => {
  const task = await taskService.updateTask(
    req.org,
    req.project,
    req.params.taskId,
    req.user,
    req.canManageProject,
    req.body
  );
  return sendSuccess(res, task, 200);
});

export const deleteTask = asyncHandler(async (req, res) => {
  await taskService.deleteTask(
    req.org,
    req.project,
    req.params.taskId,
    req.user._id,
    req.body?.version
  );
  return res.status(204).send();
});

export const getBoard = asyncHandler(async (req, res) => {
  const board = await taskService.getProjectBoard(req.org, req.project, req.query);
  return sendSuccess(res, board, 200);
});

export const moveTask = asyncHandler(async (req, res) => {
  const result = await taskService.moveTaskOnBoard(
    req.org,
    req.project,
    req.params.taskId,
    req.user,
    req.canManageProject,
    req.body
  );
  return sendSuccess(res, result, 200);
});

export const getMyTasks = asyncHandler(async (req, res) => {
  const result = await taskService.getMyTasks(req.org, req.user._id, req.orgRole, req.query);
  return sendSuccess(res, result.data, 200, result.meta);
});
