import { useCallback, useEffect, useRef, useState } from 'react'
import { HavenCore } from './core/haven.js'
import { StatusBar } from './components.js'
import { SCREENS } from './screens.js'
import { FEATURE_FLAG } from './core/content.js'

interface Toast { message: string; kind: 'ok' | 'bad' | '' }

function AuthGate({ core }: { core: HavenCore }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const isNew = !core.hasDatabase()

  function submit() {
    setError('')
    try {
      if (isNew) {
        if (password !== confirm) return setError('两次输入的主口令不一致')
        core.setup(password)
      } else if (!core.unlock(password)) {
        setError('主口令不正确')
      }
      setPassword(''); setConfirm('')
    } catch (e) { setError((e as Error).message) }
  }

  return (
    <div className="lock-wrap">
      <div className="lock-card">
        <div className="logo"><span className="m">H</span> Haven 避风港</div>
        <h2>{isNew ? '设置主口令' : '解锁本地保险库'}</h2>
        <p>
          {isNew
            ? '无账号、无服务器、无遥测。主口令用于本地派生加密密钥，忘记后无法恢复密钥。'
            : '核心功能无需注册。输入主口令以派生本地解密能力。'}
        </p>
        <div className="field">
          <label>主口令（至少 8 位）</label>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </div>
        {isNew && (
          <div className="field">
            <label>再次输入</label>
            <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
          </div>
        )}
        {error && <div className="why warn" style={{ marginBottom: 12 }}>{error}</div>}
        <button className="btn" onClick={submit}>{isNew ? '创建本地保险库' : '解锁'}</button>
        <div className="mini-note">在场只在「注册设备在场」时成立，不等于身份认证。详见诚实边界。</div>
      </div>
    </div>
  )
}

export default function App() {
  const [core] = useState(() => new HavenCore())
  const [, setTick] = useState(0)
  const [cur, setCur] = useState(0)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => core.subscribe(() => setTick((t) => t + 1)), [core])

  const notify = useCallback((message: string, kind: Toast['kind'] = '') => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ message, kind })
    toastTimer.current = setTimeout(() => setToast(null), 3600)
  }, [])

  const go = useCallback((index: number) => {
    setCur(((index % SCREENS.length) + SCREENS.length) % SCREENS.length)
  }, [])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(cur - 1)
      if (e.key === 'ArrowRight') go(cur + 1)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [cur, go])

  const unlocked = core.isUnlocked()
  const props = { core, go, notify }

  return (
    <>
      <div className="top">
        <span className="badge">本地优先 · MVP v1.0 · {FEATURE_FLAG}</span>
        <h1>Haven <span>避风港</span></h1>
        <p>你的密钥、数据、权限、信任全留本机。无账号、无服务器、无遥测。<b>AI agent 能用你的密钥，但看不到它。</b></p>
        <div className="lens">设计视角：从用户「把密钥交给 AI 到底安不安全」的顾虑出发。每屏回答用户当下的一个真实担忧，而不是罗列安全特性。</div>
      </div>

      {unlocked ? (
        <>
          <div className="toolbar">
            <button onClick={() => { core.lock(); notify('已锁定：内存解密缓冲已清零', 'ok') }}>锁定保险库</button>
            <button onClick={() => go(7)}>诚实边界</button>
            <button onClick={() => go(9)}>审计日志</button>
            <button onClick={() => notify('无遥测：构建产物无回传端点，可用本地网络监控自行验证 nothing calls home', 'ok')}>无遥测验证</button>
            <button className="warn" onClick={() => {
              if (confirm('确认清空本机保险库？此操作不可撤销。')) { core.resetAll(); notify('已清空本地数据', 'bad') }
            }}>清空数据</button>
          </div>
          <div className="stage">
            <button className="nav-btn" aria-label="上一屏" onClick={() => go(cur - 1)}>‹</button>
            <div className="phone">
              <div className="notch" />
              <div className="screen-wrap">
                <StatusBar />
                <div className="content" style={{ display: 'flex', flexDirection: 'column', padding: 0 }}>
                  <div style={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}>
                    {SCREENS[cur].render(props)}
                  </div>
                </div>
                <div className="home-ind"><i /></div>
              </div>
            </div>
            <button className="nav-btn" aria-label="下一屏" onClick={() => go(cur + 1)}>›</button>
          </div>
          <div className="footbar">
            <div className="dots">
              {SCREENS.map((_, i) => <button key={i} className={i === cur ? 'on' : ''} onClick={() => go(i)} aria-label={`第 ${i + 1} 屏`} />)}
            </div>
            <div className="scene" dangerouslySetInnerHTML={{ __html: SCREENS[cur].scene }} />
            <div className="tabs">
              {SCREENS.map((s, i) => <button key={s.name} className={i === cur ? 'on' : ''} onClick={() => go(i)}>{s.name}</button>)}
            </div>
            <div className="legend">← → 方向键切换 · 点击屏幕标签跳转 · 手机内按钮与返回均可点击</div>
          </div>
        </>
      ) : (
        <AuthGate core={core} />
      )}

      {toast && <div className={`toast ${toast.kind}`} role="status">{toast.message}</div>}
    </>
  )
}
