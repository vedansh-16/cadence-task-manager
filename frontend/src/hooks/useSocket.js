import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { getAccessToken, performTokenRefresh } from '../services/api.js';
import { useAuth } from '../state/AuthContext.jsx';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || (typeof window !== 'undefined' ? window.location.origin : '');

/**
 * Manages authenticated Socket.IO connection scoped to the active workspace & optional project.
 * Re-validates queries on reconnect so missed events never leave stale state.
 */
export function useSocket({ orgId, projectId } = {}) {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const socketRef = useRef(null);

  useEffect(() => {
    if (!isAuthenticated) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      return undefined;
    }

    const token = getAccessToken();
    if (!token) return undefined;

    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 8,
      reconnectionDelay: 1500,
    });
    socketRef.current = socket;

    const joinRooms = () => {
      if (orgId) {
        socket.emit('subscribe:org', { orgId });
      }
      if (orgId && projectId) {
        socket.emit('subscribe', { orgId, projectId });
      }
    };

    socket.on('connect', () => {
      joinRooms();
    });

    socket.io.on('reconnect', () => {
      joinRooms();
      // SRS requirement: refetch authoritative REST state after reconnecting
      if (orgId) {
        queryClient.invalidateQueries({ queryKey: ['org', orgId] });
      }
    });

    socket.on('auth.expired', async () => {
      try {
        const { accessToken } = await performTokenRefresh();
        socket.auth = { token: accessToken };
        socket.connect();
      } catch {
        socket.disconnect();
      }
    });

    socket.on('task.changed', (evt) => {
      if (orgId && evt.orgId === orgId) {
        queryClient.invalidateQueries({ queryKey: ['org', orgId, 'my-tasks'] });
        queryClient.invalidateQueries({ queryKey: ['org', orgId, 'analytics'] });
        if (evt.projectId) {
          queryClient.invalidateQueries({ queryKey: ['org', orgId, 'project', evt.projectId] });
          queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
        }
      }
    });

    socket.on('comment.changed', (evt) => {
      if (orgId && evt.orgId === orgId && evt.taskId) {
        queryClient.invalidateQueries({
          queryKey: ['org', orgId, 'project', evt.projectId, 'task', evt.taskId, 'comments'],
        });
      }
    });

    socket.on('notification.created', (evt) => {
      if (!orgId || evt.orgId === orgId) {
        queryClient.invalidateQueries({ queryKey: ['org', orgId, 'notifications'] });
      }
    });

    socket.on('membership.changed', (evt) => {
      if (orgId && evt.orgId === orgId) {
        queryClient.invalidateQueries({ queryKey: ['org', orgId, 'members'] });
        queryClient.invalidateQueries({ queryKey: ['org', orgId, 'projects'] });
      }
    });

    socket.on('membership.revoked', () => {
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
      if (orgId) queryClient.invalidateQueries({ queryKey: ['org', orgId] });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, orgId, projectId, queryClient]);

  return socketRef;
}
