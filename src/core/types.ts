/** WBS §3 数据模型（密文优先）。任何 secret 表相关类型都不得出现明文字段。 */

export type ISOString = string

/** 密钥条目：明文永不入库，只存密文与不可逆脱敏标识（HDD-01 / SOVR-01） */
export interface SecretRow {
  secret_id: string
  purpose: string
  masked_label: string
  cipher: string // hex，XChaCha20-Poly1305 密文
  nonce: string // hex，24 bytes
  bound_agents: string // JSON string[]
  last_used_at: ISOString | null
  created_at: ISOString
}

/** 仅用于展示的密钥条目视图，绝不包含 cipher / nonce 之外的任何密钥材料 */
export interface SecretView {
  secret_id: string
  purpose: string
  masked_label: string
  boundAgents: string[]
  last_used_at: ISOString | null
  created_at: ISOString
}

export type ScopeAction = 'read' | 'write' | 'send' | 'delete'
export type CapabilityStatus = 'issued' | 'used' | 'expired' | 'revoked'

/** 能力令牌（HDD-02 / SOVD-02）。token 本身不是密钥，含 HMAC 签名。 */
export interface Capability {
  token_id: string
  secret_id: string
  description: string
  scopes: string[] // 形如 chat.completions:read / repo:read / notes:write
  ttl_seconds: number
  audience: string
  revocable: boolean
  issued_at: ISOString
  expires_at: ISOString
  status: CapabilityStatus
  signature: string // HMAC-SHA256(token_id|secret_id|scopes|audience|expires_at)
}

/** 代理调用留痕（HDD-03），只增不改 */
export interface CapabilityUse {
  use_id: string
  token_id: string
  caller: string
  scope: string
  result: 'allowed' | 'denied'
  reason: string
  created_at: ISOString
}

export type PresenceState = 'present' | 'away' | 'unpaired' | 'error'

/** 在场记录（HDD-04），不含任何行为生物特征 / 位置字段 */
export interface PresenceEvent {
  event_id: string
  device_pair: string
  link_proof: string
  present: 0 | 1
  created_at: ISOString
}

export type AnomalyTrigger =
  | 'lock'
  | 'sleep'
  | 'user_switch'
  | 'remote_desktop'
  | 'geo_jump'
  | 'tor'
  | 'write'
  | 'send'
  | 'delete'

export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'denied_and_revoked'

/** 待批请求（HDD-05 / SOVA-08） */
export interface ApprovalRequest {
  request_id: string
  trigger: AnomalyTrigger
  requester: string
  scope: string
  description: string
  token_id: string | null
  status: ApprovalStatus
  approver: string | null
  consumed: boolean
  created_at: ISOString
}

/** 链式哈希审计日志（HDD-06 / SOVA-06） */
export interface AuditLog {
  seq: number
  event: string
  object_ref: string
  prev_hash: string
  record_hash: string
  created_at: ISOString
}

/** 策略版本链（HDD-08 / SOVR-09） */
export interface PolicyVersion {
  version: number
  policy_json: string
  created_at: ISOString
}

export interface RecoveryCode {
  code_hash: string
  created_at: ISOString
  used_at: ISOString | null
}

export interface HavenDatabase {
  schema_version: 1
  kdf: { salt: string; verifier: string; t: number; m: number; p: number }
  secrets: SecretRow[]
  capabilities: Capability[]
  capability_uses: CapabilityUse[]
  presence_events: PresenceEvent[]
  paired_devices: { device_pair: string; public_key: string; paired_at: ISOString }[]
  approvals: ApprovalRequest[]
  audit_log: AuditLog[]
  policies: PolicyVersion[]
  recovery_codes: RecoveryCode[]
  settings: {
    presence_period_seconds: number
    data_retention_days: number
    fallback_enabled: boolean
    flag_v2: boolean
  }
}

export interface InvokeResult {
  allowed: boolean
  operation: string
  reason: string
  result: 'allowed' | 'denied'
}

export interface Overview {
  secretCount: number
  pendingCount: number
  anomalyCount: number
  activeTokenCount: number
  presence: PresenceState
  localDataLabel: string
}
