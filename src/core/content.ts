/** 诚实边界与 V2 占位文案（HFR-17 / HDR-06）。文案快照测试锁定，不得出现「绝对安全」等承诺。 */

export const HONEST_BOUNDARIES = [
  {
    title: '不识别是谁打字',
    body: '在场只证明注册手机在设备旁，不证明具体是谁。措辞始终是「注册设备在场」，而非「是你」。',
  },
  {
    title: '不防胁迫登录',
    body: '若你被诱导在自己设备上登录，任何第二因素都无法区分——我们明确写出这条。',
  },
  {
    title: '需蓝牙与双端安装',
    body: '依赖手机与电脑都装应用并开蓝牙；忘带手机需走安全回退，不靠牺牲安全强行放行。',
  },
  {
    title: '自托管需自己运维',
    body: '本地方案意味着你自行负责备份与硬件安全；不带走数据就会失去它。',
  },
  {
    title: '拦截不等于加密',
    body: '出流可视化能发现外传，但不替代端到端加密——这是两件事。',
  },
] as const

/** 禁止「正面承诺」式措辞；「不防胁迫登录」这类否定式边界是必须保留的诚实表述。 */
export const FORBIDDEN_CLAIMS = ['绝对安全', '万无一失', '百分百安全', '可防胁迫', '能够防胁迫'] as const

export const V2_PLACEHOLDERS = [
  { key: 'outflow', title: '出流地图', note: 'V2 预留 · 本期灰显占位' },
  { key: 'localqa', title: '本地问答', note: 'V2 预留 · 本期灰显占位' },
  { key: 'cloudsync', title: '云盘同步', note: 'V2 预留 · 本期灰显占位' },
  { key: 'enterprise', title: '企业版 / SSO', note: 'V2 预留 · 本期灰显占位' },
] as const

/** 不画像纪律明示（HFR-10）：信任仅基于设备在场签名。 */
export const NO_PROFILING_NOTICE = '不采集击键 · 鼠标轨迹 · 截屏 · 生物特征 · GPS；信任依据：注册设备在场'

export const FEATURE_FLAG = 'haven_mvp_20261212'
