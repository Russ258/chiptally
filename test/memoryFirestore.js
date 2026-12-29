let records = new Map();
let versions = new Map();
let nextId = 0;
let fault = null;

// Commits the next transaction but loses the reply, so the SDK retries work the server already applied.
export function loseNextReply() { fault = 'lost-reply'; }

// Refuses the next conflicting commit the way security rules do, instead of retrying it.
export function denyNextConflict() { fault = 'deny-conflict'; }

// Resets a versioned in-memory Firestore adapter to a supplied set of documents.
export function seedDocuments(documents) {
  records = new Map(Object.entries(structuredClone(documents)));
  versions = new Map([...records.keys()].map((path) => [path, 1]));
  nextId = 0;
  fault = null;
}

// Returns a copy of a stored document for assertions without allowing tests to mutate it.
export function readDocument(path) {
  return structuredClone(records.get(path));
}

// Returns every stored document for conservation and audit-log assertions.
export function allDocuments() {
  return Object.fromEntries([...records].map(([path, value]) => [path, structuredClone(value)]));
}

// Creates a lightweight Firebase-style reference with a stable document identifier.
function reference(path) {
  return { path, id: path.split('/').pop() };
}

// Builds a snapshot over a detached copy of a document's current value.
function snapshot(ref) {
  const value = readDocument(ref.path);
  return { id: ref.id, exists: () => value !== undefined, data: () => value };
}

// Commits a mock write while resolving increment and server timestamp sentinel values.
function commitWrite({ kind, ref, fields, options }) {
  const prior = records.get(ref.path) || {};
  if (kind === 'delete') records.delete(ref.path);
  else {
    if (kind === 'update' && !records.has(ref.path)) throw new Error('Cannot update a missing document.');
    const next = kind === 'update' || options?.merge ? { ...prior } : {};
    Object.entries(fields).forEach(([key, value]) => {
      next[key] = value?.__increment !== undefined ? (prior[key] || 0) + value.__increment
        : value?.__timestamp ? { seconds: 1 } : structuredClone(value);
    });
    records.set(ref.path, next);
  }
  versions.set(ref.path, (versions.get(ref.path) || 0) + 1);
}

export const memoryFirestore = {
  // Creates a document reference relative to a database or collection reference.
  doc(base, ...parts) { return reference([base.path || '', ...parts.length ? parts : [`auto${++nextId}`]].filter(Boolean).join('/')); },
  // Creates a collection reference relative to the mock database.
  collection(base, ...parts) { return reference([base.path || '', ...parts].filter(Boolean).join('/')); },
  // Marks a numeric increment for resolution at commit time.
  increment(value) { return { __increment: value }; },
  // Marks a server timestamp for resolution at commit time.
  serverTimestamp() { return { __timestamp: true }; },
  // Reads a document outside a transaction.
  async getDoc(ref) { return snapshot(ref); },
  // Applies a standalone update.
  async updateDoc(ref, fields) { commitWrite({ kind: 'update', ref, fields }); },
  // Applies a standalone document write.
  async setDoc(ref, fields, options) { commitWrite({ kind: 'set', ref, fields, options }); },
  // Retries optimistic transactions after conflicting reads and prohibits reads after queued writes.
  async runTransaction(db, callback) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const reads = new Map();
      const writes = [];
      const tx = {
        // Reads and records a version so concurrent commits trigger a retry.
        async get(ref) {
          if (writes.length) throw new Error('Firestore transactions require all reads before writes.');
          if (!reads.has(ref.path)) reads.set(ref.path, versions.get(ref.path) || 0);
          return snapshot(ref);
        },
        // Queues a transactional partial update.
        update(ref, fields) { writes.push({ kind: 'update', ref, fields }); },
        // Queues a transactional replacement or merge.
        set(ref, fields, options) { writes.push({ kind: 'set', ref, fields, options }); },
        // Queues a transactional deletion.
        delete(ref) { writes.push({ kind: 'delete', ref }); },
      };
      const result = await callback(tx);
      if ([...reads].some(([path, version]) => (versions.get(path) || 0) !== version)) {
        if (fault !== 'deny-conflict') continue;
        fault = null;
        throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
      }
      writes.forEach(commitWrite);
      if (fault === 'lost-reply') { fault = null; continue; }
      return result;
    }
    throw new Error('Transaction retry limit reached.');
  },
};
