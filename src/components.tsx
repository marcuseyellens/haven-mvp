import type { ReactNode } from 'react'
import {
  ChevronLeft, Settings, LockKeyhole, ShieldCheck, PackageOpen,
  Radio, FileText, KeyRound, Clock3, Activity, RotateCcw, EyeOff,
} from 'lucide-react'
import type { PresenceState } from './core/types.js'

export function StatusBar() {
  return (
    <div className="statusbar">
      <span>9:41</span>
      <span className="icons">
        <span className="bars"><i /><i /><i /><i /></span>
        <span className="wifi" />
        <span className="batt"><i /></span>
      </span>
    </div>
  )
}

export function NavBar({
  title, back, action, onAction, actionMuted, logo,
}: {
  title?: string
  back?: () => void
  action?: string
  onAction?: () => void
  actionMuted?: boolean
  logo?: boolean
}) {
  return (
    <div className="navbar">
      {back ? (
        <div className="back" onClick={back} role="button" aria-label="返回"><ChevronLeft size={22} /></div>
      ) : (
        <span style={{ width: 24 }} />
      )}
      {logo ? (
        <div className="logo"><span className="m">H</span> Haven</div>
      ) : (
        <div className="title">{title}</div>
      )}
      {action ? (
        <div
          className={`act${actionMuted ? ' muted' : ''}`}
          onClick={actionMuted ? undefined : onAction}
          role={actionMuted ? undefined : 'button'}
        >
          {action === '设置' ? <Settings size={15} /> : null} {action}
        </div>
      ) : (
        <span style={{ width: 24 }} />
      )}
    </div>
  )
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="sec-title">
      <span>{children}</span>
      {right ? <span style={{ float: 'right', color: 'var(--teal)' }}>{right}</span> : null}
    </div>
  )
}

export function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <div
      className={`toggle${on ? ' on' : ''}`}
      onClick={onClick}
      role="switch"
      aria-checked={on}
      aria-label={label}
    >
      <i />
    </div>
  )
}

export function PresenceBadge({ state }: { state: PresenceState }) {
  const label: Record<PresenceState, string> = {
    present: '手机在场 · 访问已担保',
    away: '手机离开 · 访问已停止',
    unpaired: '未配对 · 敏感操作停用',
    error: '链路异常 · 敏感操作停用',
  }
  return (
    <div className="presence-hero" style={{ padding: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{
          width: 14, height: 14, borderRadius: '50%',
          background: state === 'present' ? '#fff' : '#9CA3AF',
          boxShadow: state === 'present' ? '0 0 0 5px rgba(255,255,255,.3)' : 'none',
        }} />
        <div style={{ textAlign: 'left' }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>{label[state]}</div>
          <div style={{ fontSize: 11, opacity: .9 }}>
            {state === 'present' ? '离开即自动停止，无需你操作' : '回来自动恢复 present，无弹窗'}
          </div>
        </div>
      </div>
    </div>
  )
}

export const Icon = {
  vault: () => <LockKeyhole size={19} />,
  token: () => <KeyRound size={19} />,
  presence: () => <Radio size={19} />,
  carry: () => <PackageOpen size={19} />,
  audit: () => <FileText size={19} />,
  activity: () => <Activity size={19} />,
  recovery: () => <RotateCcw size={19} />,
  shield: () => <ShieldCheck size={19} />,
  hidden: () => <EyeOff size={19} />,
  clock: () => <Clock3 size={19} />,
}
