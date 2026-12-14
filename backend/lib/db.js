import mongoose from 'mongoose';

let dbConnected = false;

export function isMongoConnected() {
  return dbConnected && mongoose.connection.readyState === 1;
}

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    dbConnected = true;
    return true;
  }

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/relife';

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 2000 });
    dbConnected = true;
    console.log('[ReLife AI] Connected to MongoDB');
    return true;
  } catch (error) {
    dbConnected = false;
    console.warn(`[ReLife AI] MongoDB unavailable (${error.message}). Using local fallback store (relife-db.local).`);
    return false;
  }
}

export default connectDB;
