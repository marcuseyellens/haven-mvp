import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { NavBar, SectionTitle, Toggle, PresenceBadge, Icon } from './components.js'
import { HONEST_BOUNDARIES, NO_PROFILING_NOTICE, V2_PLACEHOLDERS } from './core/content.js'
import type { HavenCore, ExportBundle } from './core/haven.js'
import type { AnomalyTrigger, Capability } from './core/types.js'

export interface ScreenProps {
  core: HavenCore
  go: (index: number) => void
  notify: (message: string, kind?: 'ok' | 'bad') => void
}

function fmtTime(iso: string | null): string {
  if (!iso) return '从未'
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function fmtDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()} ${fmtTime(iso)}`
}

function Empty({ text }: { text: string }) {
  return <div className="card sub" style={{ textAlign: 'center' }}>{text}</div>
}

function triggerLabel(t: AnomalyTrigger): string {
  const map: Record<string, string> = {
    lock: '锁屏/睡眠', sleep: '锁屏/睡眠', user_switch: '切换用户',
    remote_desktop: '远程桌面', geo_jump: '位置跳变', tor: '经 Tor',
    write: '写操作', send: '发送', delete: '删除',
  }
  return map[t] ?? t
}

/* S0 本机总览 */
export function HomeScreen({ core, go }: ScreenProps) {
  const overview = core.getOverview()
  const empty = overview.secretCount === 0
  return (
    <>
      <NavBar logo action="设置" onAction={() => go(8)} />
      <div className="content">
        <div className="pad">
          <div className="h-hero">你的东西，<br /><em>始终在你手里。</em></div>
          <div className="sub" style={{ marginBottom: 14 }}>本机状态一眼可见 · 无需账号即用</div>
          <PresenceBadge state={overview.presence} />
          <div className="stat-grid">
            <div className="stat"><div className="sv">{overview.secretCount}</div><div className="sl">本地密钥</div></div>
            <div className="stat"><div className="sv">{overview.pendingCount}</div><div className="sl">待你批准</div></div>
            <div className="stat"><div className="sv">{overview.activeTokenCount}</div><div className="sl">活动令牌</div></div>
            <div className="stat">
              <div className="sv" style={{ color: overview.anomalyCount > 0 ? 'var(--bad)' : 'var(--ink)' }}>
                {overview.anomalyCount}
              </div>
              <div className="sl">异常待处理</div>
            </div>
          </div>
          {empty && (
            <div className="card" style={{ marginTop: 14 }}>
              <div className="sub">保险库还是空的。可先载入演示数据查看完整交互（密钥以真实加密写入，用完可一键清空）。</div>
              <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => { core.seedDemoData(); }}>
                载入演示数据
              </button>
            </div>
          )}
          <SectionTitle>常用</SectionTitle>
          <div className="phone-mini" onClick={() => go(1)}>
            <div className="pi">{Icon.vault()}</div>
            <div style={{ flex: 1 }}>
              <div className="pt">密钥保险柜</div>
              <div className="pd">agent 用而不见 · 永不显示明文</div>
            </div><div className="act">›</div>
          </div>
          <div className="phone-mini" onClick={() => go(4)}>
            <div className="pi">{Icon.presence()}</div>
            <div style={{ flex: 1 }}>
              <div className="pt">在场与认证</div>
              <div className="pd">靠设备在场，不靠画像</div>
            </div><div className="act">›</div>
          </div>
          <div className="phone-mini" onClick={() => go(6)}>
            <div className="pi">{Icon.carry()}</div>
            <div style={{ flex: 1 }}>
              <div className="pt">携带中心</div>
              <div className="pd">一键整包带走，不锁定</div>
            </div><div className="act">›</div>
          </div>
          <div className="phone-mini" onClick={() => go(10)}>
            <div className="pi">{Icon.token()}</div>
            <div style={{ flex: 1 }}>
              <div className="pt">令牌面板</div>
              <div className="pd">scope / ttl / audience 一目了然</div>
            </div><div className="act">›</div>
          </div>
          <div className="why" style={{ marginTop: 14 }}>
            首屏即边界：在场 ≠ 身份 · 不防胁迫 · 不替代备份。详见「诚实边界」。
          </div>
        </div>
      </div>
    </>
  )
}

/* S1 密钥保险柜 */
export function VaultScreen({ core, go, notify }: ScreenProps) {
  const secrets = core.listSecrets()
  const [purpose, setPurpose] = useState('')
  const [value, setValue] = useState('')

  function add() {
    if (!purpose.trim() || !value.trim()) return notify('请填写用途与密钥内容', 'bad')
    try {
      core.addSecret(purpose.trim(), value.trim(), [])
      setPurpose(''); setValue('')
      notify('已加密存入本机；明文不会显示也不会落盘', 'ok')
    } catch (e) { notify((e as Error).message, 'bad') }
  }

  return (
    <>
      <NavBar title="密钥保险柜" back={() => go(0)} action="＋ 签发" onAction={() => go(2)} />
      <div className="content">
        <div className="pad">
          <div className="sub" style={{ marginBottom: 12 }}>全部加密存本机。明文从不显示、不进日志、不进 AI 上下文。</div>
          {secrets.length === 0 && <Empty text="还没有密钥。先在下方新增一条。" />}
          {secrets.map((s) => (
            <div className="vault-item" key={s.secret_id}>
              <div className="vrow">
                <div className="keyic">{Icon.hidden()}</div>
                <div className="vinfo">
                  <div className="vname">{s.purpose}</div>
                  <div className="masked">{s.masked_label}</div>
                  <div className="meta">最近使用：{s.last_used_at ? fmtDate(s.last_used_at) : '从未'} · 经能力令牌调用</div>
                </div>
                <span className={`pill ${s.boundAgents.length ? 'g' : 'w'}`}>
                  {s.boundAgents.length ? '已绑定 agent' : '未绑定'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}>
                <span className="mini-note" style={{ textAlign: 'left' }}>
                  {s.boundAgents.length ? s.boundAgents.join('、') : '尚未授权任何 agent'}
                </span>
                <button className="btn sm deny" onClick={() => { core.deleteSecret(s.secret_id); notify('密钥条目已删除', 'ok') }}>删除</button>
              </div>
            </div>
          ))}
          <div className="card" style={{ marginTop: 14 }}>
            <SectionTitle>新增密钥</SectionTitle>
            <div className="field"><label>用途</label><input className="input" placeholder="例如：OpenAI API key" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></div>
            <div className="field"><label>明文（仅本次输入，立即加密后清除）</label><input className="input" type="password" placeholder="密钥内容" value={value} onChange={(e) => setValue(e.target.value)} /></div>
            <button className="btn" onClick={add}>加密存入</button>
          </div>
          <div className="why">密钥明文连你自己在这里都看不到——这就是「可用不可见」。要给别人用，请走能力令牌。</div>
        </div>
      </div>
    </>
  )
}

const SCOPE_OPTIONS = [
  { value: 'chat.completions:read', name: '调用 OpenAI API', desc: 'scope：仅 chat.completions', high: false },
  { value: 'repo:read', name: '读取 GitHub 仓库', desc: 'scope：仅 repo:read', high: false },
  { value: 'notes:write', name: '写入操作', desc: '默认关 · 需逐次人工批准', high: true },
  { value: 'repo:delete', name: '删除操作', desc: '高危 · 默认关闭', high: true },
]

/* S2 签发能力令牌 */
export function IssueScreen({ core, go, notify }: ScreenProps) {
  const secrets = core.listSecrets()
  const [secretId, setSecretId] = useState(secrets[0]?.secret_id ?? '')
  const [scopes, setScopes] = useState<string[]>(['chat.completions:read'])
  const [ttl, setTtl] = useState(3600)
  const [audience, setAudience] = useState('Research Agent')
  const [revocable, setRevocable] = useState(true)
  const [confirmed, setConfirmed] = useState(false)
  const [issued, setIssued] = useState<string | null>(null)

  const hasHigh = scopes.some((s) => SCOPE_OPTIONS.find((o) => o.value === s)?.high)
  const selectedSecret = secretId || secrets[0]?.secret_id || ''

  function toggleScope(value: string) {
    setScopes((prev) => prev.includes(value) ? prev.filter((s) => s !== value) : [...prev, value])
  }

  function issue() {
    if (!selectedSecret) return notify('请先在保险柜添加密钥', 'bad')
    if (!scopes.length) return notify('至少选择一个 scope', 'bad')
    try {
      const result = core.issueCapability({
        secretId: selectedSecret,
        description: '能力令牌',
        scopes,
        ttlSeconds: ttl,
        audience,
        revocable,
        highRiskConfirmed: hasHigh ? confirmed : undefined,
      })
      setIssued(result.token)
      notify('令牌已签发并交给 agent；密钥材料从未暴露', 'ok')
    } catch (e) { notify((e as Error).message, 'bad') }
  }

  return (
    <>
      <NavBar title="签发能力令牌" back={() => go(1)} />
      <div className="content">
        <div className="pad">
          <div className="sub" style={{ marginBottom: 12 }}>给 agent 一次任务用的临时凭证，不是密钥本身。</div>
          <div className="field">
            <label>目标密钥</label>
            <select className="select" value={selectedSecret} onChange={(e) => setSecretId(e.target.value)}>
              {secrets.length === 0 && <option value="">（保险库为空）</option>}
              {secrets.map((s) => <option key={s.secret_id} value={s.secret_id}>{s.purpose} · {s.masked_label}</option>)}
            </select>
          </div>
          <SectionTitle>权限 scope（默认只读）</SectionTitle>
          {SCOPE_OPTIONS.map((o) => (
            <div className="scope" key={o.value}>
              <div><div className="sn">{o.name}</div><div className="sd">{o.desc}</div></div>
              <Toggle on={scopes.includes(o.value)} onClick={() => toggleScope(o.value)} label={o.name} />
            </div>
          ))}
          {hasHigh && (
            <div className="scope" style={{ borderColor: 'var(--warn)', background: 'var(--warn-bg)' }}>
              <div><div className="sn">高危权限二次确认</div><div className="sd">HCP-07：一次性码确认后方可开启</div></div>
              <Toggle on={confirmed} onClick={() => setConfirmed(!confirmed)} label="高危权限确认" />
            </div>
          )}
          <SectionTitle right={ttl >= 3600 ? `约 ${(ttl / 3600).toFixed(1)} 小时` : `${Math.round(ttl / 60)} 分钟`}>
            有效期
          </SectionTitle>
          <div className="slider"><input type="range" min={900} max={86400} step={900} value={ttl} onChange={(e) => setTtl(Number(e.target.value))} /></div>
          <div className="sub" style={{ display: 'flex', justifyContent: 'space-between' }}><span>15 分钟</span><span>24 小时</span></div>
          <div className="field" style={{ marginTop: 14 }}>
            <label>绑定调用方 audience</label>
            <input className="input" value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="例如：Research Agent" />
          </div>
          <div className="scope">
            <div><div className="sn">可撤销</div><div className="sd">随时一键收回，下次请求即失效</div></div>
            <Toggle on={revocable} onClick={() => setRevocable(!revocable)} label="可撤销" />
          </div>
          {issued && (
            <div className="token-out">
              {issued.slice(0, 60)}…<br />
              scope: {scopes.join(',')}<br />
              ttl: {ttl}s · revocable: {revocable}<br />
              key_material: NEVER_EXPOSED
            </div>
          )}
          <button className="btn" style={{ marginTop: 14 }} onClick={issue}>签发并交给 agent</button>
          <div className="mini-note">随时可一键收回 · 下次请求即失效 · 令牌响应绝不含密钥明文或密文</div>
        </div>
      </div>
    </>
  )
}

/* S3 待批队列 */
export function ApprovalsScreen({ core, go, notify }: ScreenProps) {
  const requests = core.listApprovals().slice().reverse()
  return (
    <>
      <NavBar title="待你批准" back={() => go(2)} action="去审计" onAction={() => go(9)} />
      <div className="content">
        <div className="pad">
          <div className="sub" style={{ marginBottom: 12 }}>正常情况零打断。只有不确定或写操作时才问你。</div>
          {requests.length === 0 && <Empty text="当前没有待批请求。无异常即零提示。" />}
          {requests.map((r) => (
            <div className="req" key={r.request_id} style={{ opacity: r.status === 'pending' ? 1 : .6 }}>
              <div className="rh">
                <span className="who">{r.requester}</span>
                <span className="act-tag">{triggerLabel(r.trigger)}</span>
              </div>
              <div className="desc">{r.description}</div>
              <div className="meta" style={{ fontSize: 11, color: 'var(--sub)', marginBottom: 11 }}>
                scope: {r.scope} · 用令牌 {r.token_id?.slice(0, 14) ?? '—'} · {fmtDate(r.created_at)}
              </div>
              {r.status === 'pending' ? (
                <div className="btns">
                  <button
                    className="deny"
                    onClick={() => { core.deny(r.request_id, '本机用户', false); notify('已拒绝并记录审计', 'ok') }}
                  >拒绝</button>
                  <button
                    className="deny"
                    onClick={() => { core.deny(r.request_id, '本机用户', true); notify('已拒绝并撤销相关令牌', 'ok') }}
                  >拒绝并撤销</button>
                  <button
                    className="allow"
                    onClick={() => { core.approve(r.request_id, '本机用户'); notify('已批准这一次；仅单次放行', 'ok') }}
                  >批准这一次</button>
                </div>
              ) : (
                <div className="kv"><span>处理结论</span><b>{r.status}{r.approver ? ` · ${r.approver}` : ''}</b></div>
              )}
            </div>
          ))}
          <div className="why">拒绝或批准都会落本地防篡改日志，含精确时间与调用方。</div>
        </div>
      </div>
    </>
  )
}

/* S4 在场与认证 */
export function PresenceScreen({ core, go, notify }: ScreenProps) {
  const state = core.getPresence()
  const paired = core.getSettings().fallback_enabled
  return (
    <>
      <NavBar title="在场与认证" back={() => go(0)} action="回退" onAction={() => go(11)} />
      <div className="content">
        <div className="pad">
          <div className={`presence-hero${state === 'present' ? '' : ' away'}`}>
            <div className="ring">{state === 'present' ? '◎' : '⊘'}</div>
            <h3>{state === 'present' ? '手机在场 · 持续担保中' : '手机离开 · 访问已停止'}</h3>
            <p>加密蓝牙持续互证 · 手机离开即停止担保</p>
          </div>
          <div className="phone-mini">
            <div className="pi">{Icon.presence()}</div>
            <div style={{ flex: 1 }}>
              <div className="pt">注册设备已配对</div>
              <div className="pd">硬件密钥签名 · 一次配对长期使用</div>
            </div>
          </div>
          <div className="phone-mini">
            <div className="pi">{Icon.shield()}</div>
            <div style={{ flex: 1 }}>
              <div className="pt">信任依据：设备在场</div>
              <div className="pd">{NO_PROFILING_NOTICE}</div>
            </div>
          </div>
          <div className="grid2" style={{ marginTop: 14 }}>
            <button className="btn ghost sm" onClick={() => {
              try { core.pairDevice('iPhone-15-Pro'); notify('设备已配对', 'ok') } catch (e) { notify((e as Error).message, 'bad') }
            }}>配对设备</button>
            <button className="btn ghost sm" onClick={() => { core.simulatePresence('present'); notify('模拟：手机回到旁边，自动恢复', 'ok') }}>模拟在场</button>
            <button className="btn ghost sm" onClick={() => { core.simulatePresence('away'); notify('模拟：手机离开，敏感操作已停', 'bad') }}>模拟离开</button>
            <button className="btn ghost sm" onClick={() => go(11)}>安全回退</button>
          </div>
          <SectionTitle>如何验证「在场不等于身份」</SectionTitle>
          <div className="limit"><b>它证明了什么</b><p>注册手机此刻在电脑旁边，且加密链路完好。</p></div>
          <div className="limit"><b>它不证明什么</b><p>不证明是谁在打字；被胁迫登录无法区分——我们明确写出这条。</p></div>
          <div className="why" style={{ marginTop: 12 }}>忘带手机？有明确的安全回退方式（主口令 + 一次性码），不靠牺牲安全强行放行。</div>
          {!paired && <div className="why warn" style={{ marginTop: 10 }}>安全回退当前未启用，可在设置中打开。</div>}
        </div>
      </div>
    </>
  )
}

/* S5 出流地图（V2 灰显占位） */
export function OutflowScreen({ core, go }: ScreenProps) {
  const enabled = core.getFlagV2()
  return (
    <>
      <NavBar title="出流地图" back={() => go(0)} action="规则" actionMuted />
      <div className="content">
        <div className="pad">
          <div className="why warn" style={{ marginBottom: 12 }}>
            V2 预留 · 本期不实现。下列为原型占位视图，不代表真实拦截能力；flag <b>haven_mvp_20261212</b> 默认关闭。
          </div>
          <div className={enabled ? '' : 'v2-dim'}>
            <div className="sub" style={{ marginBottom: 12 }}>每个应用正在连往哪里。未知目标默认拦截并提示。</div>
            <div className="app-row">
              <div className="ar-h"><span className="an">笔记同步器</span><span className="flag ok">允许</span></div>
              <div className="dest">→ notes.cloud.example:443</div>
            </div>
            <div className="app-row">
              <div className="ar-h"><span className="an">某第三方插件</span><span className="flag bad">已拦截</span></div>
              <div className="dest">→ track.adsocial.example · 携带文件名</div>
            </div>
            <div className="app-row">
              <div className="ar-h"><span className="an">AI Assistant</span><span className="flag unk">需批准</span></div>
              <div className="dest">→ api.llm.example:443 · 首次连接</div>
            </div>
          </div>
          <SectionTitle>其他 V2 入口</SectionTitle>
          {V2_PLACEHOLDERS.filter((v) => v.key !== 'outflow').map((v) => (
            <div className="rowline v2-dim" key={v.key}>
              <span>{v.title}</span><span style={{ fontSize: 11, color: 'var(--sub)' }}>{v.note}</span>
            </div>
          ))}
          <div className="why" style={{ marginTop: 12 }}>出流可视化能发现外传，但不替代端到端加密——这是两件事。</div>
        </div>
      </div>
    </>
  )
}

/* S6 携带中心 */
export function CarryScreen({ core, go, notify }: ScreenProps) {
  const secrets = core.listSecrets()
  const audit = core.getAudit()
  const [bundle, setBundle] = useState<ExportBundle | null>(null)

  function doExport() {
    try {
      const result = core.exportBundle()
      setBundle(result)
      notify('整包导出成功，校验和已生成', 'ok')
    } catch (e) { notify(`导出失败：${(e as Error).message}`, 'bad') }
  }

  function download() {
    if (!bundle) return
    const payload = JSON.stringify({
      generated_at: bundle.generated_at,
      checksum: bundle.checksum,
      files: bundle.files,
    }, null, 2)
    const blob = new Blob([payload], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'haven-bundle-v1.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <NavBar title="携带中心" back={() => go(0)} action="审计" onAction={() => go(9)} />
      <div className="content">
        <div className="pad">
          <div className="carry-hero"><div className="ic">{Icon.carry()}</div>
            <h3>服务关停也不怕</h3><p>全部数据整包导出为开放格式，不依赖 Haven 也能读取。</p></div>
          <div className="pack"><div><div className="pn">密钥与令牌配置</div><div className="ps">加密导出 · 开放格式</div></div><div className="sz">{secrets.length} 项</div></div>
          <div className="pack"><div><div className="pn">令牌使用与在场记录</div><div className="ps">NDJSON · 通用可查</div></div><div className="sz">{core.listCapabilityUses().length} 条</div></div>
          <div className="pack"><div><div className="pn">审批与审计记录</div><div className="ps">防篡改链 · 可校验</div></div><div className="sz">{audit.length} 条</div></div>
          <SectionTitle>整包校验和（导出后自行核对）</SectionTitle>
          {bundle ? (
            <>
              <div className="checksum">sha256:{bundle.checksum.slice(0, 12)}…{bundle.checksum.slice(-8)} · 不含任何回传端点</div>
              <div className="mini-note">包含 {Object.keys(bundle.files).length} 个文件：manifest / secrets.enc.ndjson / audit.ndjson / format-spec.md / checksums.sha256 / WHAT_YOU_LOSE.md 等</div>
              <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={download}>下载整包 JSON</button>
            </>
          ) : (
            <div className="checksum">尚未导出 · 点击下方按钮生成校验和</div>
          )}
          <button className="btn" style={{ marginTop: 14 }} onClick={doExport}>一键导出整包</button>
          <div className="mini-note">不带走会失去什么？我们会明确告诉你。</div>
          {bundle && <div className="why" style={{ marginTop: 12, whiteSpace: 'pre-line' }}>{bundle.lossNote}</div>}
        </div>
      </div>
    </>
  )
}

/* S7 诚实边界 */
export function BoundaryScreen({ go }: ScreenProps) {
  return (
    <>
      <NavBar title="诚实边界" back={() => go(6)} />
      <div className="content">
        <div className="pad">
          <div className="h-hero" style={{ fontSize: 19 }}>它<em>不</em>做什么</div>
          <div className="sub" style={{ marginBottom: 14 }}>主权的承诺，从承认边界开始。</div>
          {HONEST_BOUNDARIES.map((b) => (
            <div className="limit" key={b.title}><b>{b.title}</b><p>{b.body}</p></div>
          ))}
          <div className="why">我们不做「绝对安全」这种承诺——那本身就是不安全。</div>
          <div className="mini-note" style={{ marginTop: 12 }}>文案由 HDR-06 快照测试锁定，改动需显式更新测试。</div>
        </div>
      </div>
    </>
  )
}

/* S8 设置与本地策略 */
export function SettingsScreen({ core, go, notify }: ScreenProps) {
  const settings = core.getSettings()
  const policies = core.getPolicies()
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  return (
    <>
      <NavBar title="设置" back={() => go(0)} />
      <div className="content">
        <div className="pad">
          <SectionTitle>主口令</SectionTitle>
          <div className="card">
            <div className="field"><label>当前主口令</label><input className="input" type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} /></div>
            <div className="field"><label>新主口令（至少 8 位）</label><input className="input" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></div>
            <button className="btn ghost sm" onClick={() => {
              try {
                if (!core.changeMasterPassword(oldPw, newPw)) return notify('当前主口令不正确', 'bad')
                setOldPw(''); setNewPw(''); notify('主口令已更新，全部密钥已重新加密', 'ok')
              } catch (e) { notify((e as Error).message, 'bad') }
            }}>修改主口令</button>
            <div className="mini-note">换口令会用新 salt 重新派生并逐条重加密密钥；旧口令无法恢复。</div>
          </div>
          <SectionTitle>本地策略</SectionTitle>
          <div className="card">
            <div className="field"><label>数据保留期（天）</label>
              <input className="input" type="number" min={1} defaultValue={settings.data_retention_days}
                onBlur={(e) => { core.updateSettings({ data_retention_days: Number(e.target.value) || 365 }); notify('保留期已更新', 'ok') }} />
            </div>
            <div className="field"><label>在场判定周期（秒）</label>
              <input className="input" type="number" min={1} defaultValue={settings.presence_period_seconds}
                onBlur={(e) => { core.updateSettings({ presence_period_seconds: Number(e.target.value) || 3 }); notify('周期已更新', 'ok') }} />
            </div>
            <div className="scope"><div><div className="sn">安全回退</div><div className="sd">主口令 + 一次性码</div></div>
              <Toggle on={settings.fallback_enabled} onClick={() => core.updateSettings({ fallback_enabled: !settings.fallback_enabled })} label="安全回退" />
            </div>
            <div className="scope"><div><div className="sn">V2 入口灰显开关</div><div className="sd">haven_mvp_20261212 · 仅演示占位</div></div>
              <Toggle on={settings.flag_v2} onClick={() => core.setFlagV2(!settings.flag_v2)} label="V2 flag" />
            </div>
          </div>
          <SectionTitle>策略版本链（可逐字节恢复）</SectionTitle>
          {policies.slice().reverse().slice(0, 6).map((p) => (
            <div className="rowline" key={p.version}>
              <span style={{ fontSize: 12 }}>v{p.version} · {fmtDate(p.created_at)}</span>
              <button className="btn sm ghost" onClick={() => { core.restorePolicy(p.version); notify(`已基于 v${p.version} 创建新版本`, 'ok') }}>恢复</button>
            </div>
          ))}
          <SectionTitle>更多</SectionTitle>
          <div className="phone-mini" onClick={() => go(7)}><div className="pi">{Icon.shield()}</div><div style={{ flex: 1 }}><div className="pt">诚实边界</div><div className="pd">五条不做什么</div></div><div className="act">›</div></div>
          <div className="phone-mini" onClick={() => go(9)}><div className="pi">{Icon.audit()}</div><div style={{ flex: 1 }}><div className="pt">审计日志</div><div className="pd">链式哈希 · 篡改可检测</div></div><div className="act">›</div></div>
          <div className="phone-mini" onClick={() => go(11)}><div className="pi">{Icon.recovery()}</div><div style={{ flex: 1 }}><div className="pt">安全回退</div><div className="pd">一次性码仅用一次</div></div><div className="act">›</div></div>
          <div className="why" style={{ marginTop: 12 }}>无账号、无服务器、无遥测。构建产物可用本地网络监控自行验证 nothing calls home。</div>
        </div>
      </div>
    </>
  )
}

/* S9 审计日志 */
export function AuditScreen({ core, go, notify }: ScreenProps) {
  const logs = core.getAudit().slice().reverse()
  const verification = core.verifyAudit()
  return (
    <>
      <NavBar title="审计日志" back={() => go(8)} action="校验" onAction={() => notify(verification.ok ? `链式哈希完整（${verification.count} 条）` : `可能被篡改：seq ${verification.brokenAt}`, verification.ok ? 'ok' : 'bad')} />
      <div className="content">
        <div className="pad">
          <div className={verification.ok ? 'why' : 'why warn'} style={{ marginBottom: 12 }}>
            {verification.ok ? `链式哈希校验通过 · 共 ${verification.count} 条记录` : `告警：日志可能被篡改（seq ${verification.brokenAt}）`}
          </div>
          {logs.length === 0 && <Empty text="暂无审计记录。" />}
          {logs.map((l) => (
            <div className="rowline" key={l.seq} style={{ display: 'block' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <b>#{l.seq} {l.event}</b><span style={{ color: 'var(--sub)', fontSize: 10 }}>{fmtDate(l.created_at)}</span>
              </div>
              <div className="masked" style={{ fontSize: 10 }}>{l.object_ref} · {l.record_hash.slice(0, 16)}…</div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

/* S10 令牌面板 */
export function TokensScreen({ core, go, notify }: ScreenProps) {
  const caps = core.listCapabilities().slice().reverse()
  const uses = core.listCapabilityUses()
  return (
    <>
      <NavBar title="令牌面板" back={() => go(0)} action="签发" onAction={() => go(2)} />
      <div className="content">
        <div className="pad">
          <div className="sub" style={{ marginBottom: 12 }}>agent 只见令牌；scope / ttl / audience 限定，随时一键收回。</div>
          {caps.length === 0 && <Empty text="还没有令牌。去签发一张。" />}
          {caps.map((c: Capability) => {
            const count = uses.filter((u) => u.token_id === c.token_id).length
            return (
              <div className="vault-item" key={c.token_id}>
                <div className="rh" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="who" style={{ fontSize: 13, fontWeight: 700 }}>{c.description}</span>
                  <span className={`pill ${c.status === 'revoked' ? 'r' : c.status === 'issued' ? 'g' : 'w'}`}>{c.status}</span>
                </div>
                <div className="masked">{c.token_id.slice(0, 18)}…</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}>
                  <span className="mini-note" style={{ textAlign: 'left' }}>
                    {c.scopes.join(', ')} · {c.ttl_seconds}s · {c.audience} · {count} 次调用
                  </span>
                  {c.status !== 'revoked' && (
                    <button className="btn sm warn" onClick={() => { core.revoke(c.token_id); notify('令牌已撤销，下次调用立即失效', 'ok') }}>收回</button>
                  )}
                </div>
              </div>
            )
          })}
          <div className="phone-mini" onClick={() => go(12)}><div className="pi">{Icon.activity()}</div><div style={{ flex: 1 }}><div className="pt">使用留痕</div><div className="pd">谁在何时用了哪个密钥</div></div><div className="act">›</div></div>
        </div>
      </div>
    </>
  )
}

/* S11 安全回退 */
export function RecoveryScreen({ core, go, notify }: ScreenProps) {
  const [codes, setCodes] = useState<string[]>([])
  const [input, setInput] = useState('')
  return (
    <>
      <NavBar title="安全回退" back={() => go(4)} />
      <div className="content">
        <div className="pad">
          <div className="sub" style={{ marginBottom: 12 }}>手机忘带 / 没电时，用主口令 + 一次性码安全回退。不以方便为由静默放行。</div>
          <div className="card">
            <SectionTitle>生成一次性码（仅显示一次）</SectionTitle>
            <button className="btn ghost sm" onClick={() => { const c = core.generateRecoveryCodes(4); setCodes(c); notify('请立即抄写：页面不会再次显示', 'ok') }}>生成 4 个一次性码</button>
            {codes.length > 0 && <div className="token-out">{codes.join('\n')}</div>}
          </div>
          <div className="card">
            <SectionTitle>使用一次性码</SectionTitle>
            <div className="field"><input className="input" placeholder="HAVEN-XXXXXXXXXXXX" value={input} onChange={(e) => setInput(e.target.value)} /></div>
            <button className="btn" onClick={() => {
              const ok = core.useRecoveryCode(input.trim().toUpperCase())
              notify(ok ? '回退成功：15 分钟内可继续敏感操作，已写审计' : '一次性码无效或已使用', ok ? 'ok' : 'bad')
              if (ok) setInput('')
            }}>确认回退</button>
          </div>
          <div className="why">一次性码只存哈希、用后作废；每次回退都写审计（标记 fallback）。</div>
        </div>
      </div>
    </>
  )
}

/* S12 使用留痕 */
export function TraceScreen({ core, go }: ScreenProps) {
  const uses = core.listCapabilityUses().slice().reverse()
  const [filter, setFilter] = useState<'all' | 'allowed' | 'denied'>('all')
  const shown = useMemo(() => filter === 'all' ? uses : uses.filter((u) => u.result === filter), [uses, filter])
  return (
    <>
      <NavBar title="使用留痕" back={() => go(10)} />
      <div className="content">
        <div className="pad">
          <div className="tabs" style={{ justifyContent: 'flex-start', marginBottom: 12 }}>
            {(['all', 'allowed', 'denied'] as const).map((f) => (
              <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {f === 'all' ? '全部' : f === 'allowed' ? '允许' : '拒绝'}
              </button>
            ))}
          </div>
          {shown.length === 0 && <Empty text="暂无留痕记录。" />}
          {shown.map((u) => (
            <div className="req" key={u.use_id}>
              <div className="rh">
                <span className="who" style={{ fontSize: 12 }}>{u.caller} · {u.scope}</span>
                <span className={`pill ${u.result === 'allowed' ? 'g' : 'r'}`}>{u.result}</span>
              </div>
              <div className="meta">{fmtDate(u.created_at)} · {u.reason}</div>
            </div>
          ))}
          <div className="why">记录只增不改，可按令牌 / 调用方 / 时间筛选；缺记录视为未授权。</div>
        </div>
      </div>
    </>
  )
}

export const SCREENS: { name: string; scene: string; render: (p: ScreenProps) => ReactNode }[] = [
  { name: '① 本机总览', scene: '<b>用户此刻在想：</b>我不用注册就能看清——现在谁在访问我的东西、有几件事等我批、有没有异常。', render: (p) => <HomeScreen {...p} /> },
  { name: '② 密钥保险柜', scene: '<b>用户此刻在想：</b>我的密钥都在这台机器上。连我自己都看不到明文，AI 更不可能偷走。', render: (p) => <VaultScreen {...p} /> },
  { name: '③ 签发令牌', scene: '<b>用户此刻在想：</b>要给 AI 用 OpenAI key，但只让它干这一件事、用一小时，随时能收回。', render: (p) => <IssueScreen {...p} /> },
  { name: '④ 待批队列', scene: '<b>用户此刻在想：</b>AI 想写东西、或出现了异常登录——这些必须我亲自点头，别自作主张。', render: (p) => <ApprovalsScreen {...p} /> },
  { name: '⑤ 在场与认证', scene: '<b>用户此刻在想：</b>我离席电脑会不会被人用？靠手机在不在旁边来判断，比录我的指纹更让我安心。', render: (p) => <PresenceScreen {...p} /> },
  { name: '⑥ 出流地图', scene: '<b>用户此刻在想：</b>有没有软件偷偷把我的文件名发去广告平台？看见了，我就能拦。（本期 V2 灰显）', render: (p) => <OutflowScreen {...p} /> },
  { name: '⑦ 携带中心', scene: '<b>用户此刻在想：</b>哪天这服务关停了，我的数据得能整包带走，不能被锁死。', render: (p) => <CarryScreen {...p} /> },
  { name: '⑧ 诚实边界', scene: '<b>用户此刻在想：</b>别吹「绝对安全」。告诉我它做不到什么，我才敢信它做得到的部分。', render: (p) => <BoundaryScreen {...p} /> },
  { name: '设置', scene: '<b>本地策略：</b>主口令、保留期、回退方式、策略版本链——全部留在本机。', render: (p) => <SettingsScreen {...p} /> },
  { name: '审计', scene: '<b>证据留痕：</b>每次认证、签发、调用、撤销都写链式哈希日志，改一条就能被发现。', render: (p) => <AuditScreen {...p} /> },
  { name: '令牌', scene: '<b>用而不见：</b>agent 拿到的只是临时令牌，不是密钥本身；撤销即时生效。', render: (p) => <TokensScreen {...p} /> },
  { name: '回退', scene: '<b>安全回退：</b>忘带手机也有明确路径，不靠牺牲安全强行放行。', render: (p) => <RecoveryScreen {...p} /> },
  { name: '留痕', scene: '<b>可追溯：</b>谁在什么时候用了哪个密钥、成功还是失败，一眼看清。', render: (p) => <TraceScreen {...p} /> },
]
