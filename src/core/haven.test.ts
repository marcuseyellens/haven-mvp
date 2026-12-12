import { beforeEach, describe, expect, it } from 'vitest'
import { HavenCore } from './haven.js'
import { resetMemoryStore, saveDatabase, loadDatabase } from './db.js'
import { HONEST_BOUNDARIES, FORBIDDEN_CLAIMS, FEATURE_FLAG } from './content.js'
import type { HavenDatabase } from './types.js'

const PASSWORD = 'correct-horse-battery'
const SECRET = 'sk-live-SECRETVALUE1234'

function fresh(): HavenCore {
  resetMemoryStore()
  const core = new HavenCore()
  core.setup(PASSWORD)
  core.pairDevice('iPhone-15-Pro')
  core.simulatePresence('present')
  return core
}

function raw(core: HavenCore): HavenDatabase {
  return (core as unknown as { db: HavenDatabase }).db
}

describe('HFR-01 / HAC-01～02 明文零落地', () => {
  beforeEach(() => resetMemoryStore())

  it('落盘只有密文与不可逆脱敏标识，序列化库不含明文', () => {
    const core = fresh()
    const view = core.addSecret('OpenAI API key', SECRET, ['Research Agent'])
    expect(view.masked_label).toContain('••••')
    expect(view.masked_label).not.toContain('SECRETVALUE')
    const dump = JSON.stringify(loadDatabase())
    expect(dump).not.toContain(SECRET)
    expect(dump).toContain('cipher')
    expect(dump).toContain('nonce')
  })

  it('锁定后调用密钥被拒绝，解锁后可继续', () => {
    const core = fresh()
    core.addSecret('key', SECRET)
    core.lock()
    expect(() => core.listSecrets()).toThrow(/锁定/)
    expect(core.unlock(PASSWORD)).toBe(true)
    expect(core.unlock('wrong-password')).toBe(false)
    expect(core.listSecrets()).toHaveLength(1)
  })
})

describe('HFR-02～06 / HAC-03～08 能力令牌与代理调用', () => {
  beforeEach(() => resetMemoryStore())

  it('签发令牌不含密钥明文，且 scope/ttl/audience 完备', () => {
    const core = fresh()
    const secret = core.addSecret('OpenAI API key', SECRET)
    const { token, capability } = core.issueCapability({
      secretId: secret.secret_id,
      description: '调用 OpenAI API',
      scopes: ['chat.completions:read'],
      ttlSeconds: 3600,
      audience: 'Research Agent',
      revocable: true,
    })
    expect(token).toMatch(/^cap_/)
    expect(token).not.toContain(SECRET)
    expect(capability.scopes).toContain('chat.completions:read')
    expect(capability.audience).toBe('Research Agent')
    expect(capability.ttl_seconds).toBe(3600)
    expect(capability.signature).toHaveLength(64)
  })

  it('无 scope 不得签发；高危 scope 未二次确认不得签发', () => {
    const core = fresh()
    const secret = core.addSecret('key', SECRET)
    expect(() =>
      core.issueCapability({
        secretId: secret.secret_id, description: 'x', scopes: [],
        ttlSeconds: 60, audience: 'a', revocable: true,
      }),
    ).toThrow(/scope/)
    expect(() =>
      core.issueCapability({
        secretId: secret.secret_id, description: 'x', scopes: ['notes:write'],
        ttlSeconds: 60, audience: 'a', revocable: true,
      }),
    ).toThrow(/高危/)
  })

  it('代理调用只允许 scope 覆盖 + audience 匹配；返回无密钥材料', () => {
    const core = fresh()
    const secret = core.addSecret('key', SECRET)
    const { capability } = core.issueCapability({
      secretId: secret.secret_id, description: 'read', scopes: ['repo:read'],
      ttlSeconds: 3600, audience: 'Coding Agent', revocable: true,
    })
    const ok = core.invoke(capability.token_id, 'repo:read', 'Coding Agent')
    expect(ok.allowed).toBe(true)
    expect(JSON.stringify(ok)).not.toContain(SECRET)
    const denied = core.invoke(capability.token_id, 'repo:delete', 'Coding Agent')
    expect(denied.allowed).toBe(false)
    const wrongCaller = core.invoke(capability.token_id, 'repo:read', 'Other Agent')
    expect(wrongCaller.allowed).toBe(false)
    expect(core.listCapabilityUses().filter((u) => u.result === 'denied')).toHaveLength(2)
  })

  it('撤销即时生效，不等 TTL', () => {
    const core = fresh()
    const secret = core.addSecret('key', SECRET)
    const { capability } = core.issueCapability({
      secretId: secret.secret_id, description: 'read', scopes: ['repo:read'],
      ttlSeconds: 3600, audience: 'agent', revocable: true,
    })
    core.revoke(capability.token_id)
    expect(core.invoke(capability.token_id, 'repo:read', 'agent').allowed).toBe(false)
  })

  it('高危 scope 经人工批准后一次性放行', () => {
    const core = fresh()
    const secret = core.addSecret('key', SECRET)
    const { capability } = core.issueCapability({
      secretId: secret.secret_id, description: 'write', scopes: ['notes:write'],
      ttlSeconds: 3600, audience: 'Research Agent', revocable: true,
      highRiskConfirmed: true,
    })
    expect(core.invoke(capability.token_id, 'notes:write', 'Research Agent').allowed).toBe(false)
    const request = core.listApprovals().find((a) => a.scope === 'notes:write')!
    core.approve(request.request_id)
    expect(core.invoke(capability.token_id, 'notes:write', 'Research Agent').allowed).toBe(true)
    expect(core.invoke(capability.token_id, 'notes:write', 'Research Agent').allowed).toBe(false)
  })
})

describe('HFR-07～10 / HAC-09～13 在场、异常、回退', () => {
  beforeEach(() => resetMemoryStore())

  it('设备离开即拒绝，回来自动恢复', () => {
    const core = fresh()
    const secret = core.addSecret('key', SECRET)
    const { capability } = core.issueCapability({
      secretId: secret.secret_id, description: 'read', scopes: ['repo:read'],
      ttlSeconds: 3600, audience: 'agent', revocable: true,
    })
    core.simulatePresence('away')
    expect(core.getPresence()).toBe('away')
    expect(core.invoke(capability.token_id, 'repo:read', 'agent').allowed).toBe(false)
    core.simulatePresence('present')
    expect(core.invoke(capability.token_id, 'repo:read', 'agent').allowed).toBe(true)
  })

  it('六类异常触发均转 pending 且不放行；拒绝可同时撤销令牌', () => {
    const triggers = ['lock', 'sleep', 'user_switch', 'remote_desktop', 'geo_jump', 'tor'] as const
    for (const trigger of triggers) {
      const core = fresh()
      const req = core.detectAnomaly(trigger, 'agent', 'repo:read', '异常', null)
      expect(req.status).toBe('pending')
      expect(core.getOverview().anomalyCount).toBe(1)
      core.deny(req.request_id, '用户', false)
      expect(core.listApprovals()[0].status).toBe('denied')
    }
  })

  it('安全回退：一次性码仅用一次，写审计', () => {
    const core = fresh()
    core.simulatePresence('away')
    const codes = core.generateRecoveryCodes(2)
    expect(codes).toHaveLength(2)
    expect(core.useRecoveryCode(codes[0])).toBe(true)
    expect(core.useRecoveryCode(codes[0])).toBe(false)
    expect(core.getAudit().some((a) => a.event === 'recovery.fallback_used')).toBe(true)
  })
})

describe('HFR-11～18 / HAC-14～21 审计、携带、总览、边界', () => {
  beforeEach(() => resetMemoryStore())

  it('链式哈希可校验篡改', () => {
    const core = fresh()
    core.addSecret('key', SECRET)
    expect(core.verifyAudit().ok).toBe(true)
    const db = raw(core)
    db.audit_log[1].event = 'tampered'
    expect(core.verifyAudit().ok).toBe(false)
    expect(core.verifyAudit().brokenAt).toBe(2)
  })

  it('整包导出为开放格式，校验和一致且无明文', () => {
    const core = fresh()
    core.addSecret('OpenAI API key', SECRET)
    const bundle = core.exportBundle()
    const names = Object.keys(bundle.files)
    expect(names).toContain('secrets.enc.ndjson')
    expect(names).toContain('format-spec.md')
    expect(names).toContain('checksums.sha256')
    expect(names).toContain('WHAT_YOU_LOSE.md')
    expect(JSON.stringify(bundle.files)).not.toContain(SECRET)
    expect(bundle.checksum).toHaveLength(64)
    expect(bundle.files['checksums.sha256']).toContain(bundle.checksum)
    expect(bundle.formatSpec).toContain('无需 Haven 即可解析')
  })

  it('策略版本可递增并逐字节恢复', () => {
    const core = fresh()
    const v2 = core.updatePolicy({ retention_days: 30 })
    expect(v2.version).toBe(2)
    const v3 = core.restorePolicy(1)
    expect(v3?.version).toBe(3)
    expect(JSON.parse(v3!.policy_json).retention_days).toBe(365)
  })

  it('总览聚合五项数据；V2 flag 默认关闭', () => {
    const core = fresh()
    core.addSecret('key', SECRET)
    const overview = core.getOverview()
    expect(overview.secretCount).toBe(1)
    expect(overview.presence).toBe('present')
    expect(core.getFlagV2()).toBe(false)
    expect(FEATURE_FLAG).toBe('haven_mvp_20261212')
  })

  it('诚实边界五条完整，且无违禁承诺措辞', () => {
    expect(HONEST_BOUNDARIES).toHaveLength(5)
    const text = HONEST_BOUNDARIES.map((b) => `${b.title}${b.body}`).join('\n')
    for (const claim of FORBIDDEN_CLAIMS) expect(text).not.toContain(claim)
    expect(text).toContain('不防胁迫登录')
  })
})

describe('HDR-01 磁盘扫描：审计/留痕不含密钥值字段', () => {
  it('保存后的数据库文本无明文密钥与 value/secret_text 列', () => {
    resetMemoryStore()
    const core = new HavenCore()
    core.setup(PASSWORD)
    core.addSecret('key', SECRET)
    const dump = JSON.stringify(loadDatabase())
    expect(dump).not.toContain(SECRET)
    expect(dump).not.toMatch(/"(?:plaintext|value|secret_text)"/)
    saveDatabase(loadDatabase()!)
  })
})
