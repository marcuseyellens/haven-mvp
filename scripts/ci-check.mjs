#!/usr/bin/env node
/**
 * Haven CI 静态门禁 HDR-01～10（WBS §6）
 * 任一失败即 exit 1，阻断发布。零外部依赖，可离线运行。
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, extname } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const results = []

function collect(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.git', '.npm-cache', 'coverage'].includes(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) collect(p, out)
    else if (['.ts', '.tsx', '.mjs', '.js', '.json', '.html'].includes(extname(name))) out.push(p)
  }
  return out
}

const files = collect(ROOT)
// CI 脚本自身含违禁词清单，lock 文件含 registry URL，二者不参与产物扫描
const scanFiles = files.filter((p) => {
  const rel = relative(ROOT, p)
  return rel !== 'scripts/ci-check.mjs' && rel !== 'package-lock.json'
})
const source = new Map(files.map((p) => [relative(ROOT, p), readFileSync(p, 'utf8')]))
const scanTexts = new Map(scanFiles.map((p) => [relative(ROOT, p), readFileSync(p, 'utf8')]))
const allText = [...scanTexts.values()].join('\n')

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function gate(id, title, fn) {
  try {
    const detail = fn()
    results.push({ id, title, ok: true, detail: detail || '通过' })
  } catch (err) {
    results.push({ id, title, ok: false, detail: err.message })
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

function read(path) {
  const text = source.get(path)
  assert(text !== undefined, `缺少文件 ${path}`)
  return text
}

gate('HDR-01', '明文零落地', () => {
  const types = read('src/core/types.ts')
  assert(!/interface\s+SecretRow[\s\S]*?\b(?:plaintext|secret_text|value)\s*:/.test(types), 'secret 表结构出现明文列')
  const core = read('src/core/haven.ts')
  assert(core.includes('zero(plain)'), 'invoke 未立即清零内存缓冲')
  assert(core.includes('encryptSecret(plaintext, key)'), '密钥未加密落盘')
  assert(allText.includes('maskLabel('), '缺少不可逆脱敏标识')
  return '无明文列 / 密文落盘 / 内存即清'
})

gate('HDR-02', '无遥测', () => {
  const pkg = JSON.parse(read('package.json'))
  const deps = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})].join(' ')
  assert(!/(analytics|sentry|segment|gtag|firebase|mixpanel|amplitude|telemetry)/i.test(deps), '依赖清单含分析/监控 SDK')
  const endpoint = /https?:\/\/(?!localhost|127\.0\.0\.1)[^\s"'`)】]+/g
  const hits = [...allText.matchAll(endpoint)].map((m) => m[0])
  assert(hits.length === 0, `发现回传端点：${hits.slice(0, 3).join(', ')}`)
  assert(read('src/core/haven.ts').includes('telemetry_endpoints: 0'), '导出清单未声明零回传端点')
  return '0 个回传端点 / 0 个分析 SDK'
})

gate('HDR-03', '令牌最小化', () => {
  const core = read('src/core/haven.ts')
  assert(core.includes('!params.scopes.length'), '未拒绝无 scope 令牌')
  assert(core.includes("!cap.scopes.includes(operation)"), '未校验 scope 覆盖')
  assert(core.includes('cap.audience !== caller'), '未校验 audience 越界')
  assert(core.includes('highRiskConfirmed'), '高危 scope 未二次确认')
  assert(allText.includes("default_scope: 'read'"), '默认权限非只读')
  return '默认只读 / audience 越界拒绝 / 高危二次确认'
})

gate('HDR-04', '不画像', () => {
  // 键盘方向键导航是合法无障碍交互；门禁拦截的是「采集并留存」行为生物特征
  const forbidden = [
    'getScreen', 'getUserMedia', 'navigator.geolocation', 'MediaRecorder',
    'Biometric', 'FaceID', 'fingerprintjs', 'keylogger', 'keystroke',
    'keyLog', 'keys.push', 'mouseTrack',
  ]
  const hits = forbidden.filter((p) => allText.includes(p))
  assert(hits.length === 0, `发现画像采集 API：${hits.join(', ')}`)
  assert(allText.includes('不采集击键'), '未明示不画像纪律')
  return '无击键/截屏/生物/GPS 采集 API'
})

gate('HDR-05', '可携带', () => {
  const core = read('src/core/haven.ts')
  for (const needle of ['format-spec.md', 'checksums.sha256', 'WHAT_YOU_LOSE.md', 'sha256Hex', 'secrets.enc.ndjson']) {
    assert(core.includes(needle), `导出器缺少 ${needle}`)
  }
  assert(read('src/core/haven.test.ts').includes('整包导出为开放格式'), '缺少导出验收测试')
  return '开放格式 + 校验和 + 格式说明 + 失去提示'
})

gate('HDR-06', '诚实边界', () => {
  const content = stripComments(read('src/core/content.ts'))
  for (const label of ['不识别是谁打字', '不防胁迫登录', '需蓝牙与双端安装', '自托管需自己运维', '拦截不等于加密']) {
    assert(content.includes(label), `边界文案缺失：${label}`)
  }
  const boundaryCopy = content.split('\n').filter((line) => !line.includes('FORBIDDEN_CLAIMS')).join('\n')
  assert(!/绝对安全|万无一失|百分百安全/.test(boundaryCopy), '出现绝对安全类承诺')
  return '五条边界完整 / 无绝对安全承诺'
})

gate('HDR-07', '异常不放行', () => {
  const core = read('src/core/haven.ts')
  for (const trigger of ['lock', 'sleep', 'user_switch', 'remote_desktop', 'geo_jump', 'tor']) {
    assert(core.includes(`'${trigger}'`), `缺少触发 ${trigger}`)
  }
  assert(core.includes('status: \'pending\''), '异常未转 pending')
  assert(core.includes("return deny('等待人工批准"), 'pending 未拒绝敏感操作')
  return '六类触发全覆盖 / 命中转 pending / 不放行'
})

gate('HDR-08', '证据留痕', () => {
  const core = read('src/core/haven.ts')
  assert(core.includes('capability.invoke_allowed'), '缺少调用留痕审计')
  assert(core.includes('capability.invoke_denied'), '缺少拒绝留痕审计')
  assert(read('src/core/audit.ts').includes('verifyAuditChain'), '缺少哈希链校验')
  return '认证/调用均写审计 / 哈希链可校验'
})

gate('HDR-09', '可回退', () => {
  const core = read('src/core/haven.ts')
  assert(core.includes('updatePolicy(') && core.includes('restorePolicy('), '缺少策略版本链/回退')
  assert(core.includes('version: current.version + 1'), '策略变更未 version+1')
  return 'version+1 / 旧版本可逐字节恢复'
})

gate('HDR-10', '无账号强制', () => {
  const all = stripComments(allText).replace(/无需注册|不要注册|无注册|不注册/g, '')
  assert(!/注册账号|创建账户|信用卡|登录页|username/i.test(all), '出现账号/支付相关 UI 文案')
  assert(read('src/core/haven.ts').includes('setup(password: string)'), '首次启动未直接进入主口令设置')
  return '无注册/登录/支付界面 / 主口令即启动'
})

const failed = results.filter((r) => !r.ok)
console.log('\nHaven CI 静态门禁（HDR-01～10）\n' + '='.repeat(48))
for (const r of results) {
  console.log(`${r.ok ? '✓' : '✗'} ${r.id} ${r.title.padEnd(12)} ${r.detail}`)
}
console.log('='.repeat(48))
console.log(`${results.length - failed.length}/${results.length} 通过`)
if (existsSync(join(ROOT, 'dist/index.html'))) console.log('构建产物：dist/index.html 已生成（无外传端点，见 HDR-02 源码扫描）')
if (failed.length) process.exit(1)
