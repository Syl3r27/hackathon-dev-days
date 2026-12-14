/**
 * User store — uses MongoDB via Mongoose with automatic local fallback
 */
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { User } from '../models/User.js';
import { isMongoConnected } from '../lib/db.js';
import { getLocalStore, saveStore } from '../lib/localStore.js';

export async function createUser({ name, email, password }) {
  const existing = await findUserByEmail(email);
  if (existing) throw Object.assign(new Error('Email already registered'), { status: 409 });

  const passwordHash = await bcrypt.hash(password, 12);
  const userData = {
    id: uuidv4(),
    name: name.trim(),
    email: email.toLowerCase().trim(),
    passwordHash,
    createdAt: new Date().toISOString(),
    analysisCount: 0,
    itemsSaved: 0,
    co2Saved: 0
  };

  if (isMongoConnected()) {
    const user = await User.create({ ...userData, createdAt: new Date() });
    const { passwordHash: _, _id, __v, ...safeUser } = user.toObject();
    return safeUser;
  }

  const store = getLocalStore();
  store.users.push(userData);
  saveStore();
  const { passwordHash: _, ...safeUser } = userData;
  return safeUser;
}

export async function findUserByEmail(email) {
  const normalised = email.toLowerCase().trim();
  if (isMongoConnected()) {
    return User.findOne({ email: normalised }).lean();
  }
  const store = getLocalStore();
  return store.users.find(u => u.email === normalised) || null;
}

export async function findUserById(id) {
  if (isMongoConnected()) {
    return User.findOne({ id }).lean();
  }
  const store = getLocalStore();
  return store.users.find(u => u.id === id) || null;
}

export async function updateUserStats(id, { analysisCount = 0, itemsSaved = 0, co2Saved = 0 }) {
  if (isMongoConnected()) {
    await User.findOneAndUpdate(
      { id },
      {
        $inc: {
          analysisCount,
          itemsSaved,
          co2Saved
        }
      }
    );
    return;
  }

  const store = getLocalStore();
  const user = store.users.find(u => u.id === id);
  if (user) {
    user.analysisCount = (user.analysisCount || 0) + analysisCount;
    user.itemsSaved = (user.itemsSaved || 0) + itemsSaved;
    user.co2Saved = (user.co2Saved || 0) + co2Saved;
    saveStore();
  }
}

export async function validatePassword(email, password) {
  const user = await findUserByEmail(email);
  if (!user) return null;
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return null;
  const { passwordHash: _, _id, __v, ...safeUser } = user;
  return safeUser;
}
