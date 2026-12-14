import { v4 as uuidv4 } from 'uuid';
import { Session } from '../models/Session.js';
import { isMongoConnected } from '../lib/db.js';
import { getLocalStore, saveStore } from '../lib/localStore.js';

export async function createSession(userId, customSessionId) {
  const sessionId = customSessionId || uuidv4();
  const now = new Date();
  const sessionData = {
    sessionId,
    userId,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    conversationHistory: [],
    visualAnalyses: [],
    currentRepairStep: 0,
    selectedOption: null,
    itemDescription: null,
    status: 'active'
  };

  if (isMongoConnected()) {
    const session = await Session.create({ ...sessionData, createdAt: now, updatedAt: now });
    const { _id, __v, ...safeSession } = session.toObject();
    return safeSession;
  }

  const store = getLocalStore();
  store.sessions.push(sessionData);
  saveStore();
  return { ...sessionData };
}

export async function getSession(sessionId) {
  if (!sessionId) return null;
  if (isMongoConnected()) {
    const session = await Session.findOne({ sessionId }).lean();
    if (!session) return null;
    const { _id, __v, ...safeSession } = session;
    return safeSession;
  }

  const store = getLocalStore();
  const session = store.sessions.find(s => s.sessionId === sessionId);
  return session ? { ...session } : null;
}

export async function updateSession(sessionId, updates) {
  if (!sessionId) return;
  if (isMongoConnected()) {
    await Session.findOneAndUpdate(
      { sessionId },
      {
        $set: {
          ...updates,
          updatedAt: new Date()
        }
      }
    );
    return;
  }

  const store = getLocalStore();
  const session = store.sessions.find(s => s.sessionId === sessionId);
  if (session) {
    Object.assign(session, updates, { updatedAt: new Date().toISOString() });
    saveStore();
  }
}

export async function deleteSession(sessionId) {
  if (!sessionId) return;
  if (isMongoConnected()) {
    await Session.deleteOne({ sessionId });
    return;
  }

  const store = getLocalStore();
  const idx = store.sessions.findIndex(s => s.sessionId === sessionId);
  if (idx !== -1) {
    store.sessions.splice(idx, 1);
    saveStore();
  }
}
