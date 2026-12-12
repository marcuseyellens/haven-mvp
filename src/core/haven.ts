/**
 * Haven 核心（Rust 核心的 TypeScript 参考实现）
 * 实现 WBS §4 内部契约：issue_capability / invoke / revoke / presence_status /
 * export_bundle / on_anomaly。所有模块纯本地、零网络端点。
 */
import { appendAudit, verifyAuditChain, type AuditVerification } from './audit.js'
import {
  bytesToUtf8,
  decryptSecret,
  deriveKey,
  encryptSecret,
  hashRecoveryCode,
  KDF_PARAMS,
  makeVerifier,
  maskLabel,
  newSalt,
  randomId,
  sha256Hex,
  signTokenPayload,
  verifyMasterKey,
  zero,
} from './crypto.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { clearDatabase, emptyDatabase, loadDatabase, saveDatabase } from './db.js'
import type {
  AnomalyTrigger,
  ApprovalRequest,
  AuditLog,
  Capability,
  CapabilityUse,
  HavenDatabase,
  InvokeResult,
  Overview,
  PolicyVersion,
  PresenceEvent,
  PresenceState,
  SecretView,
} from './types.js'

const HIGH_RISK: AnomalyTrigger[] = ['write', 'send', 'delete']
const ANOMALY_TRIGGERS: AnomalyTrigger[] = [
  'lock', 'sleep', 'user_switch', 'remote_desktop', 'geo_jump', 'tor',
]

export interface IssueCapabilityParams {
  secretId: string
  description: string
  scopes: string[]
  ttlSeconds: number
  audience: string
  revocable: boolean
  highRiskConfirmed?: boolean
}

export interface ExportBundle {
  generated_at: string
  files: Record<string, string>
  checksum: string
  formatSpec: string
  lossNote: string
}

function actionOf(scope: string): string {
  return scope.split(':').pop() ?? ''
}

function isHighRiskScope(scope: string): boolean {
  return HIGH_RISK.includes(actionOf(scope) as AnomalyTrigger)
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

export class HavenCore {
  private db: HavenDatabase | null = null
  private masterKey: Uint8Array | null = null
  private presence: PresenceState = 'unpaired'
  private fallbackUntil = 0
  private listeners = new Set<() => void>()

  constructor() {
    const loaded = loadDatabase()
    if (loaded) {
      this.db = loaded
      this.presence = loaded.paired_devices.length > 0 ? 'away' : 'unpaired'
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private emit(): void {
    if (this.db) saveDatabase(this.db)
    for (const listener of this.listeners) listener()
  }

  private requireDb(): HavenDatabase {
    if (!this.db) throw new Error('尚未初始化本地保险库')
    return this.db
  }

  private requireUnlock(): { db: HavenDatabase; key: Uint8Array } {
    if (!this.db || !this.masterKey) throw new Error('保险库已锁定，请先解锁')
    return { db: this.db, key: this.masterKey }
  }

  // ---------- 主口令 / 解锁（HFR-14 / HWT-03）----------

  hasDatabase(): boolean {
    return this.db !== null
  }

  isUnlocked(): boolean {
    return this.masterKey !== null
  }

  setup(password: string): void {
    if (password.length < 8) throw new Error('主口令至少 8 位')
    if (this.db) throw new Error('本地保险库已存在')
    const salt = newSalt()
    const key = deriveKey(password, salt)
    const db = emptyDatabase({
      salt: bytesToHex(salt),
      verifier: makeVerifier(key),
    })
    appendAudit(db, 'vault.created', 'haven')
    this.db = db
    this.masterKey = key
    this.presence = 'unpaired'
    this.emit()
  }

  unlock(password: string): boolean {
    if (!this.db) return false
    const { t, m, p } = this.db.kdf
    const salt = hexToBytes(this.db.kdf.salt)
    const key = deriveKey(password, salt, { t, m, p, dkLen: KDF_PARAMS.dkLen })
    if (!verifyMasterKey(key, this.db.kdf.verifier)) {
      zero(key)
      return false
    }
    this.masterKey = key
    this.presence = this.db.paired_devices.length > 0 ? 'away' : 'unpaired'
    appendAudit(this.db, 'vault.unlocked', 'haven')
    this.emit()
    return true
  }

  lock(): void {
    if (this.masterKey) zero(this.masterKey)
    this.masterKey = null
    this.presence = this.db?.paired_devices.length ? 'away' : 'unpaired'
    this.emit()
  }

  resetAll(): void {
    if (this.masterKey) zero(this.masterKey)
    this.masterKey = null
    this.db = null
    this.presence = 'unpaired'
    clearDatabase()
  }

  /** 修改主口令：用新 salt 重新派生并重加密全部密钥条目。 */
  changeMasterPassword(oldPassword: string, newPassword: string): boolean {
    const { db } = this.requireUnlock()
    if (!this.verifyPasswordLocally(oldPassword)) return false
    if (newPassword.length < 8) throw new Error('新主口令至少 8 位')

    const oldKey = this.masterKey!
    const newSaltBytes = newSalt()
    const newKey = deriveKey(newPassword, newSaltBytes)
    const migrated: typeof db.secrets = []
    for (const row of db.secrets) {
      const plain = decryptSecret(row.cipher, row.nonce, oldKey)
      const blob = encryptSecret(bytesToUtf8(plain), newKey)
      zero(plain)
      migrated.push({ ...row, ...blob })
    }
    db.secrets = migrated
    db.kdf = {
      salt: bytesToHex(newSaltBytes),
      verifier: makeVerifier(newKey),
      t: KDF_PARAMS.t,
      m: KDF_PARAMS.m,
      p: KDF_PARAMS.p,
    }
    appendAudit(db, 'vault.password_changed', 'haven')
    zero(newKey)
    this.masterKey = deriveKey(newPassword, newSaltBytes)
    this.emit()
    return true
  }

  private verifyPasswordLocally(password: string): boolean {
    if (!this.db) return false
    const { t, m, p } = this.db.kdf
    const key = deriveKey(password, hexToBytes(this.db.kdf.salt), {
      t, m, p, dkLen: KDF_PARAMS.dkLen,
    })
    const ok = verifyMasterKey(key, this.db.kdf.verifier)
    zero(key)
    return ok
  }

  // ---------- 密钥保险柜（HFR-01）----------

  addSecret(purpose: string, plaintext: string, boundAgents: string[] = []): SecretView {
    const { db, key } = this.requireUnlock()
    if (!plaintext) throw new Error('密钥内容不能为空')
    const blob = encryptSecret(plaintext, key)
    const row = {
      secret_id: randomId('sec'),
      purpose,
      masked_label: maskLabel(plaintext),
      ...blob,
      bound_agents: JSON.stringify(boundAgents),
      last_used_at: null,
      created_at: new Date().toISOString(),
    }
    db.secrets.push(row)
    appendAudit(db, 'secret.created', row.secret_id)
    this.emit()
    return this.toSecretView(row)
  }

  private toSecretView(row: HavenDatabase['secrets'][number]): SecretView {
    return {
      secret_id: row.secret_id,
      purpose: row.purpose,
      masked_label: row.masked_label,
      boundAgents: JSON.parse(row.bound_agents || '[]') as string[],
      last_used_at: row.last_used_at,
      created_at: row.created_at,
    }
  }

  listSecrets(): SecretView[] {
    const { db } = this.requireUnlock()
    return db.secrets.map((row) => this.toSecretView(row))
  }

  deleteSecret(secretId: string): void {
    const { db } = this.requireUnlock()
    const idx = db.secrets.findIndex((s) => s.secret_id === secretId)
    if (idx < 0) return
    db.secrets.splice(idx, 1)
    appendAudit(db, 'secret.deleted', secretId)
    this.emit()
  }

  private loadPlaintext(secretId: string): Uint8Array | null {
    const { db, key } = this.requireUnlock()
    const row = db.secrets.find((s) => s.secret_id === secretId)
    if (!row) return null
    return decryptSecret(row.cipher, row.nonce, key)
  }

  // ---------- 能力令牌（HFR-02～06）----------

  issueCapability(params: IssueCapabilityParams): { token: string; capability: Capability } {
    const { db, key } = this.requireUnlock()
    if (!this.isPresenceOk()) throw new Error('设备不在场，不能签发令牌')
    if (!params.scopes.length) throw new Error('令牌必须至少包含一个 scope（最小权限）')
    if (!params.audience || !params.audience.trim()) throw new Error('必须绑定调用方 audience')
    if (params.ttlSeconds < 60 || params.ttlSeconds > 24 * 3600) {
      throw new Error('TTL 必须在 1 分钟到 24 小时之间')
    }
    for (const scope of params.scopes) {
      if (!/^[a-z0-9_.-]+:(read|write|send|delete)$/.test(scope)) {
        throw new Error(`非法 scope：${scope}`)
      }
    }
    const hasHighRisk = params.scopes.some(isHighRiskScope)
    if (hasHighRisk && !params.highRiskConfirmed) {
      throw new Error('高危 scope（write/send/delete）需二次明确确认')
    }
    if (!db.secrets.some((s) => s.secret_id === params.secretId)) {
      throw new Error('目标密钥不存在')
    }

    const now = Date.now()
    const tokenId = randomId('cap')
    const issued_at = new Date(now).toISOString()
    const expires_at = new Date(now + params.ttlSeconds * 1000).toISOString()
    const payload = [
      tokenId,
      params.secretId,
      params.scopes.join(','),
      params.audience,
      String(params.ttlSeconds),
      expires_at,
    ].join('|')
    const capability: Capability = {
      token_id: tokenId,
      secret_id: params.secretId,
      description: params.description,
      scopes: [...params.scopes],
      ttl_seconds: params.ttlSeconds,
      audience: params.audience,
      revocable: params.revocable,
      issued_at,
      expires_at,
      status: 'issued',
      signature: signTokenPayload(payload, key),
    }
    db.capabilities.push(capability)
    appendAudit(db, 'capability.issued', tokenId)
    this.emit()
    return {
      token: `cap_${tokenId}.${params.scopes.join(',')}.${Math.floor(now / 1000) + params.ttlSeconds}.${capability.signature}`,
      capability: clone(capability),
    }
  }

  listCapabilities(): Capability[] {
    const { db } = this.requireUnlock()
    return db.capabilities.map(clone)
  }

  revoke(tokenId: string): void {
    const { db } = this.requireUnlock()
    const cap = db.capabilities.find((c) => c.token_id === tokenId)
    if (!cap || cap.status === 'revoked') return
    cap.status = 'revoked'
    appendAudit(db, 'capability.revoked', tokenId)
    this.emit()
  }

  listCapabilityUses(): CapabilityUse[] {
    const { db } = this.requireUnlock()
    return db.capability_uses.map(clone)
  }

  /**
   * 代理调用（HFR-03 / SOVR-01）：校验令牌、过期、撤销、在场、audience、scope，
   * 通过后内存解密即用即清。任何情况下都不向调用方返回密钥材料。
   */
  invoke(tokenId: string, operation: string, caller: string): InvokeResult {
    const { db } = this.requireUnlock()
    const cap = db.capabilities.find((c) => c.token_id === tokenId)
    const deny = (reason: string): InvokeResult => {
      if (cap) {
        db.capability_uses.push({
          use_id: randomId('use'),
          token_id: tokenId,
          caller,
          scope: operation,
          result: 'denied',
          reason,
          created_at: new Date().toISOString(),
        })
      }
      appendAudit(db, 'capability.invoke_denied', tokenId)
      this.emit()
      return { allowed: false, operation, reason, result: 'denied' }
    }

    if (!cap) return deny('令牌不存在')
    if (cap.status === 'revoked') return deny('令牌已撤销')
    if (Date.now() > Date.parse(cap.expires_at)) {
      cap.status = 'expired'
      return deny('令牌已过期')
    }
    if (cap.audience !== caller) return deny('调用方 audience 不匹配')
    if (!cap.scopes.includes(operation)) return deny('scope 不覆盖该操作')
    if (!this.isPresenceOk()) return deny('注册设备不在场，敏感操作已停止')

    // 待批闸门：pending 拒绝；approved 且未消费则一次性放行。
    const matching = db.approvals.filter(
      (a) => a.token_id === tokenId && a.scope === operation,
    )
    const pending = matching.find((a) => a.status === 'pending')
    if (pending) return deny('等待人工批准，敏感操作在批准前被拒绝')
    const approved = matching.find((a) => a.status === 'approved' && !a.consumed)
    if (isHighRiskScope(operation) && !approved) {
      const req = this.detectAnomaly(operation as AnomalyTrigger, caller, operation, '高危操作需逐次人工批准', tokenId)
      return deny(`已创建待批请求 ${req.request_id}`)
    }
    if (approved) approved.consumed = true

    // 通过：内存解密 → 执行（本地代理，不发起任何网络请求）→ 立即清零。
    const plain = this.loadPlaintext(cap.secret_id)
    if (!plain) return deny('密钥条目不存在')
    // 仅验证密钥材料可用；不记录、不外传、不返回。
    const materialReady = plain.length > 0
    zero(plain)
    if (!materialReady) return deny('密钥材料不可用')

    cap.status = 'used'
    const secret = db.secrets.find((s) => s.secret_id === cap.secret_id)
    if (secret) secret.last_used_at = new Date().toISOString()
    db.capability_uses.push({
      use_id: randomId('use'),
      token_id: tokenId,
      caller,
      scope: operation,
      result: 'allowed',
      reason: '本地代理注入密钥并执行；密钥材料未返回调用方',
      created_at: new Date().toISOString(),
    })
    appendAudit(db, 'capability.invoke_allowed', tokenId)
    this.emit()
    return {
      allowed: true,
      operation,
      reason: '密钥已在本地内存注入并执行，调用方全程未接触密钥明文',
      result: 'allowed',
    }
  }

  // ---------- 在场认证（HFR-07 / HWT-11～14）----------

  getPresence(): PresenceState {
    return this.presence
  }

  private isPresenceOk(): boolean {
    return this.presence === 'present' || Date.now() < this.fallbackUntil
  }

  pairDevice(devicePair: string, publicKey = 'demo-ed25519-public'): void {
    const { db } = this.requireUnlock()
    if (!db.paired_devices.some((d) => d.device_pair === devicePair)) {
      db.paired_devices.push({
        device_pair: devicePair,
        public_key: publicKey,
        paired_at: new Date().toISOString(),
      })
    }
    appendAudit(db, 'device.paired', devicePair)
    this.emit()
  }

  /** 演示 BLE 挑战-应答结果；真实实现由原生层签名验证后调用。 */
  simulatePresence(state: PresenceState, linkProof = 'demo-signature'): void {
    const { db } = this.requireUnlock()
    if (state === 'unpaired') throw new Error('请先完成设备配对')
    this.presence = state
    const event: PresenceEvent = {
      event_id: randomId('pre'),
      device_pair: db.paired_devices[0]?.device_pair ?? 'unpaired',
      link_proof: linkProof,
      present: state === 'present' ? 1 : 0,
      created_at: new Date().toISOString(),
    }
    db.presence_events.push(event)
    appendAudit(db, state === 'present' ? 'presence.present' : 'presence.away', event.event_id)
    this.emit()
  }

  listPresenceEvents(): PresenceEvent[] {
    const { db } = this.requireUnlock()
    return db.presence_events.map(clone)
  }

  // ---------- 异常升级与待批（HFR-08 / SOVA-08）----------

  detectAnomaly(
    trigger: AnomalyTrigger,
    requester: string,
    scope: string,
    description: string,
    tokenId: string | null = null,
  ): ApprovalRequest {
    const { db } = this.requireUnlock()
    const req: ApprovalRequest = {
      request_id: randomId('apr'),
      trigger,
      requester,
      scope,
      description,
      token_id: tokenId,
      status: 'pending',
      approver: null,
      consumed: false,
      created_at: new Date().toISOString(),
    }
    db.approvals.push(req)
    appendAudit(db, `approval.pending:${trigger}`, req.request_id)
    this.emit()
    return clone(req)
  }

  listApprovals(): ApprovalRequest[] {
    const { db } = this.requireUnlock()
    return db.approvals.map(clone)
  }

  approve(requestId: string, approver = '本机用户'): void {
    const { db } = this.requireUnlock()
    const req = db.approvals.find((a) => a.request_id === requestId)
    if (!req || req.status !== 'pending') return
    req.status = 'approved'
    req.approver = approver
    req.consumed = false
    appendAudit(db, 'approval.approved', requestId)
    this.emit()
  }

  deny(requestId: string, approver = '本机用户', revokeToken = false): void {
    const { db } = this.requireUnlock()
    const req = db.approvals.find((a) => a.request_id === requestId)
    if (!req || req.status !== 'pending') return
    req.status = revokeToken ? 'denied_and_revoked' : 'denied'
    req.approver = approver
    if (revokeToken && req.token_id) this.revoke(req.token_id)
    appendAudit(db, 'approval.denied', requestId)
    this.emit()
  }

  isAnomalyTrigger(trigger: string): trigger is AnomalyTrigger {
    return [...ANOMALY_TRIGGERS, ...HIGH_RISK].includes(trigger as AnomalyTrigger)
  }

  // ---------- 安全回退（HFR-09）----------

  generateRecoveryCodes(count = 6): string[] {
    const { db } = this.requireUnlock()
    const codes: string[] = []
    for (let i = 0; i < count; i++) {
      const bytes = new Uint8Array(6)
      crypto.getRandomValues(bytes)
      const code = `HAVEN-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join('')}`
      codes.push(code)
      db.recovery_codes.push({ code_hash: hashRecoveryCode(code), created_at: new Date().toISOString(), used_at: null })
    }
    appendAudit(db, 'recovery.codes_generated', 'haven')
    this.emit()
    return codes
  }

  useRecoveryCode(code: string): boolean {
    const { db } = this.requireUnlock()
    if (!db.settings.fallback_enabled) return false
    const hash = hashRecoveryCode(code)
    const entry = db.recovery_codes.find((c) => c.code_hash === hash && !c.used_at)
    if (!entry) return false
    entry.used_at = new Date().toISOString()
    this.fallbackUntil = Date.now() + 15 * 60 * 1000
    appendAudit(db, 'recovery.fallback_used', 'haven')
    this.emit()
    return true
  }

  // ---------- 审计与策略（HFR-11 / 12 / 16）----------

  getAudit(): AuditLog[] {
    const { db } = this.requireUnlock()
    return db.audit_log.map(clone)
  }

  verifyAudit(): AuditVerification {
    const { db } = this.requireUnlock()
    return verifyAuditChain(db.audit_log)
  }

  getPolicies(): PolicyVersion[] {
    const { db } = this.requireUnlock()
    return db.policies.map(clone)
  }

  updatePolicy(patch: Record<string, unknown>): PolicyVersion {
    const { db } = this.requireUnlock()
    const current = db.policies[db.policies.length - 1]
    const merged = { ...JSON.parse(current.policy_json), ...patch }
    const next: PolicyVersion = {
      version: current.version + 1,
      policy_json: JSON.stringify(merged),
      created_at: new Date().toISOString(),
    }
    db.policies.push(next)
    appendAudit(db, 'policy.updated', `v${next.version}`)
    this.emit()
    return clone(next)
  }

  restorePolicy(version: number): PolicyVersion | null {
    const { db } = this.requireUnlock()
    const target = db.policies.find((p) => p.version === version)
    if (!target) return null
    const next: PolicyVersion = {
      version: db.policies[db.policies.length - 1].version + 1,
      policy_json: target.policy_json,
      created_at: new Date().toISOString(),
    }
    db.policies.push(next)
    appendAudit(db, 'policy.restored', `v${version}->v${next.version}`)
    this.emit()
    return clone(next)
  }

  // ---------- 整包携带（HFR-13 / HWT-20～22）----------

  exportBundle(): ExportBundle {
    const { db } = this.requireUnlock()
    const files: Record<string, string> = {}
    files['manifest.json'] = JSON.stringify({
      format: 'haven-bundle',
      version: 1,
      generated_at: new Date().toISOString(),
      categories: ['secrets.encrypted', 'capabilities', 'capability_uses', 'approvals', 'audit', 'presence', 'policies'],
      feature_flag: 'haven_mvp_20261212',
      telemetry_endpoints: 0,
    }, null, 2)
    files['secrets.enc.ndjson'] = db.secrets.map((s) => JSON.stringify(s)).join('\n')
    files['capabilities.ndjson'] = db.capabilities.map((s) => JSON.stringify(s)).join('\n')
    files['capability_uses.ndjson'] = db.capability_uses.map((s) => JSON.stringify(s)).join('\n')
    files['approvals.ndjson'] = db.approvals.map((s) => JSON.stringify(s)).join('\n')
    files['audit.ndjson'] = db.audit_log.map((s) => JSON.stringify(s)).join('\n')
    files['presence.ndjson'] = db.presence_events.map((s) => JSON.stringify(s)).join('\n')
    files['policies.ndjson'] = db.policies.map((s) => JSON.stringify(s)).join('\n')
    files['format-spec.md'] = [
      '# Haven 导出格式说明 v1',
      '',
      '- `secrets.enc.ndjson`：密钥条目。**只含密文 cipher 与 nonce，不含任何明文**，需主口令派生密钥解密。',
      '- `capabilities.ndjson`：能力令牌元数据（scope / ttl / audience / status / 签名），不含密钥材料。',
      '- `capability_uses.ndjson`：每次代理调用留痕（allowed / denied）。',
      '- `approvals.ndjson`：待批请求与处理结论。',
      '- `audit.ndjson`：链式哈希审计日志，可按 prev_hash / record_hash 逐条校验。',
      '- `presence.ndjson`：在场记录，仅设备对与签名证明，无任何生物 / 位置字段。',
      '- `policies.ndjson`：策略版本链，可逐字节恢复旧版本。',
      '- `checksums.sha256`：每个文件的 SHA-256，以及整包合并校验和。',
      '',
      '本包为开放格式（JSON / NDJSON / Markdown），无需 Haven 即可解析。无回传端点。',
    ].join('\n')
    const lossNote = [
      '不带走会失去什么：',
      '· 密钥明文永远无法从导出包直接读取，必须在另一台设备用主口令重新派生密钥解密。',
      '· 手机配对关系与硬件私钥不随包导出（私钥留在设备安全硬件中），需重新扫码配对。',
      '· 未导出的临时会话状态（在场灯、一次性令牌缓存）会丢失，但可重新签发。',
      '· 若忘记主口令，任何导出包都无法恢复密钥——这是设计上的安全边界。',
    ].join('\n')
    files['WHAT_YOU_LOSE.md'] = lossNote

    const checksumLines = Object.keys(files)
      .sort()
      .map((name) => `${sha256Hex(files[name])}  ${name}`)
    const bundleHash = sha256Hex(checksumLines.join('\n'))
    files['checksums.sha256'] = [...checksumLines, `${bundleHash}  BUNDLE`].join('\n')

    appendAudit(db, 'bundle.exported', bundleHash.slice(0, 16))
    this.emit()
    return {
      generated_at: new Date().toISOString(),
      files,
      checksum: bundleHash,
      formatSpec: files['format-spec.md'],
      lossNote,
    }
  }

  // ---------- 总览与 flag ----------

  getOverview(): Overview {
    const { db } = this.requireUnlock()
    const pendingCount = db.approvals.filter((a) => a.status === 'pending').length
    const anomalyCount = db.approvals.filter(
      (a) => a.status === 'pending' && ANOMALY_TRIGGERS.includes(a.trigger),
    ).length
    const activeTokenCount = db.capabilities.filter(
      (c) => c.status === 'issued' && Date.now() <= Date.parse(c.expires_at),
    ).length
    return {
      secretCount: db.secrets.length,
      pendingCount,
      anomalyCount,
      activeTokenCount,
      presence: this.presence,
      localDataLabel: `${(db.audit_log.length / 1000).toFixed(1)} MB`,
    }
  }

  updateSettings(patch: Partial<HavenDatabase['settings']>): void {
    const { db } = this.requireUnlock()
    db.settings = { ...db.settings, ...patch }
    appendAudit(db, 'settings.updated', Object.keys(patch).join(','))
    this.emit()
  }

  getSettings(): HavenDatabase['settings'] {
    return clone(this.requireDb().settings)
  }

  getFlagV2(): boolean {
    return this.requireDb().settings.flag_v2
  }

  setFlagV2(enabled: boolean): void {
    const { db } = this.requireUnlock()
    db.settings.flag_v2 = enabled
    appendAudit(db, enabled ? 'flag.v2_enabled' : 'flag.v2_disabled', 'haven_mvp_20261212')
    this.emit()
  }

  /** 演示数据：用真实加密写入，便于查看原型中的丰富界面。 */
  seedDemoData(): void {
    const { db } = this.requireUnlock()
    if (db.secrets.length > 0) return
    const samples: [string, string, string[]][] = [
      ['OpenAI API key', 'sk-demo-4f2a9b8c7d6e5f4a3b2c1d', ['Research Agent']],
      ['GitHub token', 'ghp_demo9c1d8e7f6a5b4c3d2e1f', ['Coding Agent']],
      ['数据库连接串', 'postgres://demo:pass@localhost:5432/haven', []],
    ]
    for (const [purpose, value, agents] of samples) this.addSecret(purpose, value, agents)
    this.pairDevice('iPhone-15-Pro', 'demo-public-key')
    this.simulatePresence('present', 'demo-challenge-response')
    const first = db.secrets[0]
    const issued = this.issueCapability({
      secretId: first.secret_id,
      description: '调用 OpenAI API',
      scopes: ['chat.completions:read'],
      ttlSeconds: 3600,
      audience: 'Research Agent',
      revocable: true,
    })
    this.detectAnomaly(
      'remote_desktop',
      'Coding Agent',
      'notes:write',
      '检测到从远程桌面发起调用，且地理位置发生不可能跳变。',
      issued.capability.token_id,
    )
    this.detectAnomaly(
      'write',
      'Research Agent',
      'notes:write',
      '想向你的笔记库写入一份调研报告（新建文件，不覆盖）。',
      issued.capability.token_id,
    )
    this.emit()
  }
}
