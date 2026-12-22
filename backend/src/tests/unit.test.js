import { describe, it, expect } from 'vitest';
import { computeRankBetween, needsRebalance, RANK_GAP } from '../modules/tasks/services/task.service.js';
import { detectMimeFromMagicBytes } from '../config/storage.js';
import { hasUnsafeMongoKeys, isTaskOverdue, escapeRegex } from '../utils/helpers.js';
import { hashToken, signAccessToken, verifyAccessToken } from '../utils/tokens.js';

describe('Unit tests — Kanban rank, security helpers, dates, magic bytes', () => {
  it('computes midpoint and edge ranks accurately', () => {
    expect(computeRankBetween(null, null)).toBe(RANK_GAP);
    expect(computeRankBetween(null, 1024)).toBe(0);
    expect(computeRankBetween(2048, null)).toBe(3072);
    expect(computeRankBetween(1024, 2048)).toBe(1536);
    expect(needsRebalance(1024, 1024.0001)).toBe(true);
    expect(needsRebalance(1024, 2048)).toBe(false);
  });

  it('detects allowed image/PDF magic bytes and rejects spoofed/SVG/executable bytes', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const webp = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'binary');
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj', 'ascii');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00', 'binary');

    expect(detectMimeFromMagicBytes(jpeg)).toBe('image/jpeg');
    expect(detectMimeFromMagicBytes(png)).toBe('image/png');
    expect(detectMimeFromMagicBytes(webp)).toBe('image/webp');
    expect(detectMimeFromMagicBytes(pdf)).toBe('application/pdf');
    expect(detectMimeFromMagicBytes(svg)).toBeNull();
    expect(detectMimeFromMagicBytes(exe)).toBeNull();
  });

  it('detects unsafe MongoDB operator and dotted keys', () => {
    expect(hasUnsafeMongoKeys({ email: 'a@b.com' })).toBe(false);
    expect(hasUnsafeMongoKeys({ email: { $ne: '' } })).toBe(true);
    expect(hasUnsafeMongoKeys({ 'profile.role': 'owner' })).toBe(true);
    expect(hasUnsafeMongoKeys([{ ok: 1 }, { $gt: 0 }])).toBe(true);
  });

  it('escapes regex metacharacters safely', () => {
    expect(escapeRegex('a.*+?^${}()|[]\\b')).toBe('a\\.\\*\\+\\?\\^\\$\\{\\}\\(\\)\\|\\[\\]\\\\b');
  });

  it('evaluates UTC overdue logic correctly', () => {
    const now = new Date('2026-12-22T12:00:00.000Z');
    expect(isTaskOverdue({ status: 'todo', dueAt: '2026-12-21T12:00:00.000Z' }, now)).toBe(true);
    expect(isTaskOverdue({ status: 'completed', dueAt: '2026-12-21T12:00:00.000Z' }, now)).toBe(false);
    expect(isTaskOverdue({ status: 'in_progress', dueAt: '2026-12-25T12:00:00.000Z' }, now)).toBe(false);
    expect(isTaskOverdue({ status: 'todo', dueAt: null }, now)).toBe(false);
  });

  it('hashes tokens deterministically and signs/verifies access JWTs', () => {
    expect(hashToken('secret-token')).toHaveLength(64);
    expect(hashToken('secret-token')).not.toBe('secret-token');
    const token = signAccessToken({ userId: '507f1f77bcf86cd799439011', sessionId: '507f1f77bcf86cd799439012' });
    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('507f1f77bcf86cd799439011');
  });
});
