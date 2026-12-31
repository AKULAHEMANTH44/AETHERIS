/**
 * Local-first persistence layer using IndexedDB with an automatic
 * in-memory fallback when running in headless tests or restricted environments.
 * Zero data ever leaves the user's browser.
 */

const DB_NAME = 'aetheris_local_db';
const DB_VERSION = 5;

export type StoreName =
  | 'memories'
  | 'graph_nodes'
  | 'graph_edges'
  | 'missions'
  | 'agents'
  | 'workflows'
  | 'audit_logs'
  | 'settings'
  | 'conversations'
  | 'memory_access_logs'
  | 'multimodal_assets'
  | 'knowledge_index';

const ALL_STORES: StoreName[] = [
  'memories',
  'graph_nodes',
  'graph_edges',
  'missions',
  'agents',
  'workflows',
  'audit_logs',
  'settings',
  'conversations',
  'memory_access_logs',
  'multimodal_assets',
  'knowledge_index',
];

class LocalStore {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private memoryFallback = new Map<StoreName, Map<string, unknown>>();
  private usingFallback = false;

  private getFallbackStore(name: StoreName): Map<string, unknown> {
    let store = this.memoryFallback.get(name);
    if (!store) {
      store = new Map<string, unknown>();
      this.memoryFallback.set(name, store);
    }
    return store;
  }

  private async openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') {
      this.usingFallback = true;
      return null;
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
        try {
          const request = indexedDB.open(DB_NAME, DB_VERSION);
          request.onupgradeneeded = () => {
            const db = request.result;
            const tx = request.transaction;
            for (const store of ALL_STORES) {
              if (!db.objectStoreNames.contains(store)) {
                db.createObjectStore(store, { keyPath: 'id' });
              }
            }
            // Add indexed local metadata on memories store (v3 migration)
            if (tx && db.objectStoreNames.contains('memories')) {
              const memStore = tx.objectStore('memories');
              if (!memStore.indexNames.contains('by_agent')) {
                memStore.createIndex('by_agent', 'agentId', { unique: false });
              }
              if (!memStore.indexNames.contains('by_tier')) {
                memStore.createIndex('by_tier', 'tier', { unique: false });
              }
              if (!memStore.indexNames.contains('by_updated')) {
                memStore.createIndex('by_updated', 'updatedAt', { unique: false });
              }
            }
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => {
            this.usingFallback = true;
            resolve(null);
          };
        } catch {
          this.usingFallback = true;
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  isUsingFallback(): boolean {
    return this.usingFallback;
  }

  getSchemaVersion(): number {
    return DB_VERSION;
  }

  /** Transaction-safe multi-record atomic write with automatic abort rollback on error. */
  async putManyAtomic<T extends { id: string }>(storeName: StoreName, values: T[]): Promise<void> {
    if (values.length === 0) return;
    const db = await this.openDb();
    if (!db) {
      const store = this.getFallbackStore(storeName);
      const snapshot = new Map(store);
      try {
        for (const value of values) {
          store.set(value.id, structuredClone(value));
        }
      } catch (err) {
        this.memoryFallback.set(storeName, snapshot);
        throw err;
      }
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const obj = tx.objectStore(storeName);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
      for (const value of values) {
        obj.put(value);
      }
    });
  }

  async put<T extends { id: string }>(storeName: StoreName, value: T): Promise<void> {
    const db = await this.openDb();
    if (!db) {
      this.getFallbackStore(storeName).set(value.id, structuredClone(value));
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async putMany<T extends { id: string }>(storeName: StoreName, values: T[]): Promise<void> {
    if (values.length === 0) return;
    const db = await this.openDb();
    if (!db) {
      const store = this.getFallbackStore(storeName);
      for (const value of values) {
        store.set(value.id, structuredClone(value));
      }
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const obj = tx.objectStore(storeName);
      for (const value of values) {
        obj.put(value);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async get<T>(storeName: StoreName, id: string): Promise<T | undefined> {
    const db = await this.openDb();
    if (!db) {
      const item = this.getFallbackStore(storeName).get(id);
      return item ? (structuredClone(item) as T) : undefined;
    }
    return new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  }

  async getAll<T>(storeName: StoreName): Promise<T[]> {
    const db = await this.openDb();
    if (!db) {
      return Array.from(this.getFallbackStore(storeName).values()).map(
        (v) => structuredClone(v) as T
      );
    }
    return new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  }

  async delete(storeName: StoreName, id: string): Promise<void> {
    const db = await this.openDb();
    if (!db) {
      this.getFallbackStore(storeName).delete(id);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async clearStore(storeName: StoreName): Promise<void> {
    const db = await this.openDb();
    if (!db) {
      this.getFallbackStore(storeName).clear();
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async clearAll(): Promise<void> {
    for (const store of ALL_STORES) {
      await this.clearStore(store);
    }
  }

  async getStorageStats(): Promise<{
    engine: 'IndexedDB' | 'In-Memory';
    counts: Record<StoreName, number>;
    estimatedBytes: number;
  }> {
    const counts = {} as Record<StoreName, number>;
    let estimatedBytes = 0;
    for (const store of ALL_STORES) {
      const rows = await this.getAll<unknown>(store);
      counts[store] = rows.length;
      try {
        estimatedBytes += new Blob([JSON.stringify(rows)]).size;
      } catch {
        estimatedBytes += JSON.stringify(rows).length;
      }
    }
    return {
      engine: this.usingFallback ? 'In-Memory' : 'IndexedDB',
      counts,
      estimatedBytes,
    };
  }
}

export const localStore = new LocalStore();
