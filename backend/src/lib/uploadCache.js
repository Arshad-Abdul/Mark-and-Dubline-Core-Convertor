import crypto from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

const CACHE_DIR = path.join(os.tmpdir(), 'marc-wb-cache');
const CACHE_TTL_MS = Math.max(
  60 * 1000,
  (parseInt(process.env.SESSION_CACHE_TTL_MIN || '20', 10) || 20) * 60 * 1000,
);
const CACHE_MAX_BYTES =
  Math.max(50, parseInt(process.env.SESSION_CACHE_MAX_MB || '500', 10) || 500) * 1024 * 1024;
const CACHE_MAX_SESSIONS = Math.max(
  20,
  parseInt(process.env.SESSION_CACHE_MAX_ENTRIES || '120', 10) || 120,
);
const ORPHAN_TMP_AGE_MS = 60 * 60 * 1000; // 1 hour

const SESSION_ID_RE = /^[a-f0-9]{32}$/;

// sessionId -> { filePath, originalname, inputFormat, size, lastAccess }
const sessions = new Map();
let totalCachedBytes = 0;
let reservedBytes = 0;
let initialized = false;

async function safeUnlink(filePath) {
  try {
    await fs.unlink(filePath);
  } catch {
    // Already removed
  }
}

async function evictSession(sessionId) {
  const entry = sessions.get(sessionId);
  if (!entry) return;
  sessions.delete(sessionId);
  totalCachedBytes = Math.max(0, totalCachedBytes - (entry.size || 0));
  await safeUnlink(entry.filePath);
}

async function enforceQuota(incomingBytes = 0) {
  if (
    totalCachedBytes + reservedBytes + incomingBytes <= CACHE_MAX_BYTES &&
    sessions.size < CACHE_MAX_SESSIONS
  ) {
    return;
  }
  const ordered = [...sessions.entries()].sort((a, b) => a[1].lastAccess - b[1].lastAccess);
  for (const [sid] of ordered) {
    if (
      totalCachedBytes + reservedBytes + incomingBytes <= CACHE_MAX_BYTES &&
      sessions.size < CACHE_MAX_SESSIONS
    ) {
      break;
    }
    await evictSession(sid);
  }
}

export async function sweepExpiredSessions() {
  const now = Date.now();
  for (const [sid, entry] of [...sessions.entries()]) {
    if (now - entry.lastAccess > CACHE_TTL_MS) {
      await evictSession(sid);
    }
  }

  // Also sweep orphaned temp files in os.tmpdir() prefixed with marc-wb-tmp-
  try {
    const entries = await fs.readdir(os.tmpdir());
    for (const name of entries) {
      if (!name.startsWith('marc-wb-tmp-')) continue;
      const fullPath = path.join(os.tmpdir(), name);
      try {
        const st = await fs.stat(fullPath);
        if (now - st.mtimeMs > ORPHAN_TMP_AGE_MS) {
          await safeUnlink(fullPath);
        }
      } catch {
        // Ignore race
      }
    }
  } catch {
    // Ignore tmpdir read errors
  }
}

export async function initUploadCache() {
  if (initialized) return;
  initialized = true;

  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    // Clear stale session cache files from any previous server run
    const existing = await fs.readdir(CACHE_DIR);
    for (const name of existing) {
      if (name.startsWith('marc-wb-')) {
        await safeUnlink(path.join(CACHE_DIR, name));
      }
    }
  } catch (err) {
    console.warn('[uploadCache] init warning:', err.message);
  }

  await sweepExpiredSessions();

  const timer = setInterval(() => {
    sweepExpiredSessions().catch(() => {});
  }, 5 * 60 * 1000);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

/**
 * Stores a copy of an uploaded buffer in the temp session cache so subsequent
 * preview/operation/export/split requests do not need to re-upload the file.
 */
export async function storeSessionBuffer(buffer, { originalname, inputFormat }) {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  reservedBytes += buf.length;
  try {
    await enforceQuota(0);
    const sessionId = crypto.randomBytes(16).toString('hex');
    const filePath = path.join(CACHE_DIR, `marc-wb-${sessionId}.bin`);
    await fs.writeFile(filePath, buf);

    sessions.set(sessionId, {
      filePath,
      originalname: String(originalname || 'upload.mrk'),
      inputFormat,
      size: buf.length,
      lastAccess: Date.now(),
    });
    totalCachedBytes += buf.length;
    return sessionId;
  } finally {
    reservedBytes = Math.max(0, reservedBytes - buf.length);
  }
}

/**
 * Loads a cached uploaded file by sessionId. Returns null if unknown or expired.
 */
export async function getSessionBuffer(sessionId) {
  const clean = String(sessionId || '').trim();
  if (!SESSION_ID_RE.test(clean)) return null;

  const entry = sessions.get(clean);
  if (!entry) return null;

  if (Date.now() - entry.lastAccess > CACHE_TTL_MS) {
    await evictSession(clean);
    return null;
  }

  try {
    const buffer = await fs.readFile(entry.filePath);
    entry.lastAccess = Date.now();
    return {
      buffer,
      originalname: entry.originalname,
      inputFormat: entry.inputFormat,
      size: entry.size,
    };
  } catch {
    await evictSession(clean);
    return null;
  }
}

/**
 * Explicitly deletes a cached session file (called when user closes a file in the UI).
 */
export async function deleteSessionBuffer(sessionId) {
  const clean = String(sessionId || '').trim();
  if (!SESSION_ID_RE.test(clean)) return false;
  if (!sessions.has(clean)) return false;
  await evictSession(clean);
  return true;
}

/**
 * Evicts and deletes all active session cache files (called during graceful shutdown).
 */
export async function clearAllSessions() {
  for (const sid of [...sessions.keys()]) {
    await evictSession(sid);
  }
}
