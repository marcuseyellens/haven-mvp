/** 追加式链式哈希审计日志（HWT-18 / SOVA-06 / SOVR-08）。 */
import { sha256Hex } from './crypto.js'
import type { AuditLog, HavenDatabase } from './types.js'

export function computeRecordHash(
  seq: number,
  event: string,
  objectRef: string,
  prevHash: string,
  createdAt: string,
): string {
  return sha256Hex(`${seq}|${event}|${objectRef}|${prevHash}|${createdAt}`)
}

const GENESIS = '0'.repeat(64)

export function appendAudit(db: HavenDatabase, event: string, objectRef: string): AuditLog {
  const seq = db.audit_log.length + 1
  const prevHash = seq === 1 ? GENESIS : db.audit_log[seq - 2].record_hash
  const created_at = new Date().toISOString()
  const record: AuditLog = {
    seq,
    event,
    object_ref: objectRef,
    prev_hash: prevHash,
    record_hash: computeRecordHash(seq, event, objectRef, prevHash, created_at),
    created_at,
  }
  db.audit_log.push(record)
  return record
}

export interface AuditVerification {
  ok: boolean
  brokenAt: number | null
  count: number
}

/** 顺序重算 hash，发现任何不一致即判定可能被篡改。 */
export function verifyAuditChain(logs: AuditLog[]): AuditVerification {
  let prevHash = GENESIS
  for (let i = 0; i < logs.length; i++) {
    const row = logs[i]
    const expected = computeRecordHash(row.seq, row.event, row.object_ref, prevHash, row.created_at)
    if (row.seq !== i + 1 || row.prev_hash !== prevHash || row.record_hash !== expected) {
      return { ok: false, brokenAt: row.seq, count: logs.length }
    }
    prevHash = row.record_hash
  }
  return { ok: true, brokenAt: null, count: logs.length }
}
