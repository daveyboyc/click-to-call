const admin = require('firebase-admin');

const PAIRING_SESSIONS_COLLECTION = 'pairingSessions';
const DEVICES_COLLECTION = 'devices';

function getFirestoreDb() {
  const databaseId = process.env.FIRESTORE_DATABASE_ID;
  if (databaseId) {
    return admin.firestore(admin.app(), databaseId);
  }
  return admin.firestore();
}

function createFirestoreStore(db = getFirestoreDb()) {
  return {
    async createPairingSession(sessionId, data) {
      await db.collection(PAIRING_SESSIONS_COLLECTION).doc(sessionId).set(data);
    },

    async getPairingSession(sessionId) {
      const snap = await db.collection(PAIRING_SESSIONS_COLLECTION).doc(sessionId).get();
      return snap.exists ? snap.data() : null;
    },

    async updatePairingSession(sessionId, data) {
      await db.collection(PAIRING_SESSIONS_COLLECTION).doc(sessionId).set(data, { merge: true });
    },

    async deletePairingSession(sessionId) {
      await db.collection(PAIRING_SESSIONS_COLLECTION).doc(sessionId).delete();
    },

    async saveDevice(pairingId, data) {
      await db.collection(DEVICES_COLLECTION).doc(pairingId).set(data);
    },

    async getDevice(pairingId) {
      const snap = await db.collection(DEVICES_COLLECTION).doc(pairingId).get();
      return snap.exists ? snap.data() : null;
    },

    async updateDevice(pairingId, data) {
      await db.collection(DEVICES_COLLECTION).doc(pairingId).set(data, { merge: true });
    },

    async deleteDevice(pairingId) {
      await db.collection(DEVICES_COLLECTION).doc(pairingId).delete();
    },
  };
}

function createMemoryStore() {
  const sessions = new Map();
  const devices = new Map();

  return {
    sessions,
    devices,

    async createPairingSession(sessionId, data) {
      sessions.set(sessionId, { ...data });
    },

    async getPairingSession(sessionId) {
      const item = sessions.get(sessionId);
      return item ? { ...item } : null;
    },

    async updatePairingSession(sessionId, data) {
      const existing = sessions.get(sessionId) || {};
      sessions.set(sessionId, { ...existing, ...data });
    },

    async deletePairingSession(sessionId) {
      sessions.delete(sessionId);
    },

    async saveDevice(pairingId, data) {
      devices.set(pairingId, { ...data });
    },

    async getDevice(pairingId) {
      const item = devices.get(pairingId);
      return item ? { ...item } : null;
    },

    async updateDevice(pairingId, data) {
      const existing = devices.get(pairingId) || {};
      devices.set(pairingId, { ...existing, ...data });
    },

    async deleteDevice(pairingId) {
      devices.delete(pairingId);
    },
  };
}

module.exports = {
  PAIRING_SESSIONS_COLLECTION,
  DEVICES_COLLECTION,
  createFirestoreStore,
  createMemoryStore,
};
