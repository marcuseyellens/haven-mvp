/** 本地持久化（密文优先）。浏览器用 localStorage，测试/Node 用内存适配器。 */
import { KDF_PARAMS } from './crypto.js'
import type { HavenDatabase } from './types.js'

const STORAGE_KEY = 'haven.mvp.db.v1'

interface StorageAdapter {
  read(): string | null
  write(value: string): void
  remove(): void
}

const memoryStore = new Map<string, string>()

const memoryAdapter: StorageAdapter = {
  read: () => memoryStore.get(STORAGE_KEY) ?? null,
  write: (v) => void memoryStore.set(STORAGE_KEY, v),
  remove: () => void memoryStore.delete(STORAGE_KEY),
}

function browserAdapter(): StorageAdapter | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return {
      read: () => localStorage.getItem(STORAGE_KEY),
      write: (v) => localStorage.setItem(STORAGE_KEY, v),
      remove: () => localStorage.removeItem(STORAGE_KEY),
    }
  } catch {
    return null
  }
}

export const storage: StorageAdapter = browserAdapter() ?? memoryAdapter

export function emptyDatabase(kdf: {
  salt: string
  verifier: string
  t?: number
  m?: number
  p?: number
}): HavenDatabase {
  return {
    schema_version: 1,
    kdf: {
      salt: kdf.salt,
      verifier: kdf.verifier,
      t: kdf.t ?? KDF_PARAMS.t,
      m: kdf.m ?? KDF_PARAMS.m,
      p: kdf.p ?? KDF_PARAMS.p,
    },
    secrets: [],
    capabilities: [],
    capability_uses: [],
    presence_events: [],
    paired_devices: [],
    approvals: [],
    audit_log: [],
    policies: [
      {
        version: 1,
        policy_json: JSON.stringify({
          default_scope: 'read',
          write_default_off: true,
          presence_required: true,
          retention_days: 365,
        }),
        created_at: new Date().toISOString(),
      },
    ],
    recovery_codes: [],
    settings: {
      presence_period_seconds: 3,
      data_retention_days: 365,
      fallback_enabled: true,
      flag_v2: false,
    },
  }
}

export function loadDatabase(): HavenDatabase | null {
  const raw = storage.read()
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as HavenDatabase
    if (parsed.schema_version !== 1) return null
    return parsed
  } catch {
    return null
  }
}

export function saveDatabase(db: HavenDatabase): void {
  storage.write(JSON.stringify(db))
}

export function clearDatabase(): void {
  storage.remove()
}

/** 仅供测试与 CI 使用，重置内存存储。 */
export function resetMemoryStore(): void {
  memoryStore.clear()
}
