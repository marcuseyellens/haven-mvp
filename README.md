# Haven（避风港）· 本地优先的数字主权工作台 MVP

> 无账号、无服务器、无遥测。密钥、数据、权限、信任全留本机。
> AI agent 能用你的密钥，但看不到它。

本仓库依据 `PRD_Haven_20261212_v1.0.md`、`WBS_Haven_20261212_v1.0.md`、`Prototype_Haven_HiFi_20261212.html` 实现 Haven MVP（HRS-01～04）。三份依据文档已归档于 [`docs/`](docs/)。

## 快速开始

```bash
npm install --cache ./.npm-cache   # 若全局 npm 缓存权限异常
npm run dev                        # 启动本地开发服务
npm run build                      # 生产构建（含 tsc 类型检查）
npm test                           # 16 项 HAC 验收测试
npm run ci                         # HDR-01～10 静态门禁（任一失败即阻断）
```

首次打开直接进入「设置主口令」，无注册 / 登录 / 支付界面。主口令至少 8 位；忘记后无法恢复密钥——这是设计上的安全边界。可在总览页点击「载入演示数据」查看原型中的完整交互（密钥以真实加密写入）。

## 实现内容

| 模块 | 对应需求 | 实现要点 |
| --- | --- | --- |
| 本地加密密钥库 | HFR-01 | Argon2id 派生 + XChaCha20-Poly1305 加密落盘；只存密文 `cipher`/`nonce` 与不可逆 `masked_label`；界面永不显示明文 |
| 能力令牌签发 | HFR-02 | `issue_capability` 含 scope/ttl/audience/issuer/revocable + HMAC-SHA256 签名；响应绝不含密钥明文或密文 |
| 代理调用（用而不见） | HFR-03 | `invoke` 校验令牌、过期、撤销、在场、audience、scope；通过后内存解密即用即清，**不发起网络请求**，不返回密钥材料 |
| 权限最小化 | HFR-04 | 默认只读；read/write/send/delete 权限位；write/send/delete 需二次确认并逐次人工批准 |
| 撤销即时生效 | HFR-05 | `revoke` 立即置 `status=revoked`，下次 `invoke` 即拒，不等 TTL / 缓存 |
| 使用留痕 | HFR-06 / 11 | 每次调用（含拒绝）写 `capability_use`；追加式链式哈希审计日志，顺序重算可发现篡改 |
| 在场连续认证 | HFR-07 | 设备配对 + 挑战-应答状态机；present 放行 / away 拒绝；回来自动恢复、无弹窗；不采集击键/截屏/生物/GPS |
| 异常升级与待批 | HFR-08 | 六类触发（锁屏/睡眠、切换用户、远程桌面、位置跳变、Tor、写/发/删）命中即转 pending，批准前拒绝 |
| 安全回退 | HFR-09 | 主口令 + 一次性码；一次性码只存哈希、用后作废；回退写审计（标记 fallback） |
| 整包携带 | HFR-13 | 导出 NDJSON/JSON/Markdown 开放格式 + `format-spec.md` + `sha256` 校验和 + `WHAT_YOU_LOSE.md`；任一步失败阻断 |
| 无账号启动 | HFR-14 | 首次启动直接设置主口令；核心功能不校验任何账号状态 |
| 本机总览与策略 | HFR-15/16 | 一屏聚合五项数据；策略变更 version+1，旧版本可逐字节恢复 |
| 诚实边界 | HFR-17 | 五条边界常驻，文案由快照测试锁定；措辞用「注册设备在场」而非「是你」 |
| 无遥测可验证 | HFR-18 | 零回传端点、零分析 SDK；见下方验证方法 |
| V2 占位 | HFR-19/20 | 出流地图、本地问答、云盘同步、企业版仅灰显占位；flag `haven_mvp_20261212` 默认关闭 |

## 无遥测验证

```bash
# 1. 静态扫描构建产物与依赖清单（0 个外传端点 / 0 个分析 SDK）
npm run ci

# 2. 自行用本地网络监控验证运行时 nothing calls home
#    macOS 示例：sudo lsof -i -n -P | grep -i node   # 开发态仅监听本地端口
#    或用任意防火墙观察 haven 进程：不应出现任何出站连接
```

核心层无任何 `fetch` / `XMLHttpRequest` / WebSocket / 分析 SDK；导出清单中 `telemetry_endpoints: 0`。生产构建中唯一外部字符串是 React 官方错误文档链接（`reactjs.org/docs/error-decoder`），属于框架文档引用而非回传端点，CI 已显式白名单。

## 十项 CI 门禁（HDR-01～10）

`npm run ci` 离线运行、零外部依赖，任一失败 `exit 1`：

1. **HDR-01 明文零落地**：secret 表无明文列、密文落盘、`invoke` 后内存清零
2. **HDR-02 无遥测**：无回传端点、无分析 SDK
3. **HDR-03 令牌最小化**：无 scope 不签发、默认只读、audience 越界拒绝、高危二次确认
4. **HDR-04 不画像**：无截屏 / 生物 / GPS / 击键采集与留存 API
5. **HDR-05 可携带**：开放格式 + 校验和 + 格式说明 + 失去提示
6. **HDR-06 诚实边界**：五条边界完整、无「绝对安全」类承诺
7. **HDR-07 异常不放行**：六类触发全覆盖、命中转 pending 且不放行
8. **HDR-08 证据留痕**：认证 / 调用均写审计、哈希链可校验
9. **HDR-09 可回退**：策略 version+1、旧版本可恢复
10. **HDR-10 无账号强制**：无注册 / 登录 / 支付界面

## 实现边界说明（诚实）

本仓库是 WBS 架构的 **Web 参考实现**，安全契约、数据模型与加密原语严格对齐 WBS §3/§4：

- **一致**：Argon2id（HCP-02，16 MiB / t=2 / p=1）+ XChaCha20-Poly1305 + HMAC-SHA256 + SHA-256，来自经审计的 `@noble/*` 纯 JS 库；全部 P0 契约、HAC 验收与 HDR 门禁均已落地并通过。
- **差异**：客户端壳为浏览器 WebView 而非 Tauri 单二进制；持久化用 localStorage 而非 SQLite 文件；BLE 在场与硬件密钥（Keychain / Enclave / TPM）由 `presence` 状态机 + UI「模拟在场/离开」抽象，真实原生链路需 Tauri 适配层调用同一 `simulatePresence(present, signedProof)` 契约。
- **生产化建议**：接入 Tauri 后，将 `db.ts` 存储适配器替换为 SQLite + 加密文件，并将 `simulatePresence` 替换为 BLE 签名验证结果；核心逻辑无需改动。

## 目录结构

```
haven/
├── src/
│   ├── core/            # 核心：crypto / db / audit / haven / types / content
│   │   └── haven.test.ts # HAC 验收测试（16 项）
│   ├── components.tsx   # 共享 UI 组件（lucide 图标，无 emoji）
│   ├── screens.tsx      # S0～S7 + 设置/审计/令牌/回退/留痕
│   ├── App.tsx          # 认证门 + 原型手机外壳 + 导航
│   └── index.css        # 原型设计系统
├── scripts/ci-check.mjs # HDR-01～10 门禁
├── docs/                # PRD / WBS / 高保真原型（归档）
├── .github/workflows/   # CI 工作流
└── dist/                # 生产构建产物（不提交）
```

## 产品原则

用而不见 · 明文零落地 · 在场而非画像 · 异常不放行 · 主权可验证 · 诚实边界 · 默认最小 · 可逆优先。
