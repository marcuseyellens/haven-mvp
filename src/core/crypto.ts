/**
 * 加密基座（HWT-02 / HCP-01 / HCP-02）
 * Argon2id 派生 + XChaCha20-Poly1305 加解密 + HMAC-SHA256 令牌签名 + SHA-256 校验。
 * 原语来自 @noble/*（纯 JS、经审计、无网络依赖、无遥测）。
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { argon2id } from '@noble/hashes/argon2.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha256.js'
import {
  bytesToHex,
  hexToBytes,
  randomBytes,
  utf8ToBytes,
} from '@noble/hashes/utils.js'

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** HCP-02：取平台默认档位并记录。m 单位 KiB，16 MiB / t=2 / p=1。 */
export const KDF_PARAMS = { t: 2, m: 16384, p: 1, dkLen: 32 } as const
export const NONCE_BYTES = 24

export interface CipherBlob {
  cipher: string
  nonce: string
}

export function deriveKey(
  password: string,
  salt: Uint8Array,
  params: { t: number; m: number; p: number; dkLen: number } = KDF_PARAMS,
): Uint8Array {
  return argon2id(utf8ToBytes(password), salt, {
    t: params.t,
    m: params.m,
    p: params.p,
    dkLen: params.dkLen,
  })
}

export function newSalt(): Uint8Array {
  return randomBytes(16)
}

/** 主口令校验值：sha256(masterKey)，只用于验证口令，绝不当作密钥使用。 */
export function makeVerifier(masterKey: Uint8Array): string {
  return bytesToHex(sha256(masterKey))
}

export function verifyMasterKey(masterKey: Uint8Array, verifierHex: string): boolean {
  try {
    return equalBytes(sha256(masterKey), hexToBytes(verifierHex))
  } catch {
    return false
  }
}

/** 明文加密后仅在数据库留下密文与 nonce；调用方负责不留存 plaintext 引用。 */
export function encryptSecret(plaintext: string, masterKey: Uint8Array): CipherBlob {
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = xchacha20poly1305(masterKey, nonce).encrypt(utf8ToBytes(plaintext))
  return { cipher: bytesToHex(cipher), nonce: bytesToHex(nonce) }
}

/** 解密结果仅在内存存在，调用方用完必须立即 zero()。 */
export function decryptSecret(cipherHex: string, nonceHex: string, masterKey: Uint8Array): Uint8Array {
  return xchacha20poly1305(masterKey, hexToBytes(nonceHex)).decrypt(hexToBytes(cipherHex))
}

/** 立即清零内存缓冲（SOVR-01 用完即清）。 */
export function zero(buffer: Uint8Array): void {
  buffer.fill(0)
}

/** 不可逆脱敏标识：仅保留可识别前缀与末 4 位，无法反推完整密钥。 */
export function maskLabel(plaintext: string): string {
  const bullets = '••••••••'
  const scheme = plaintext.match(/^([a-z][a-z0-9+.-]*:\/\/)/i)
  if (scheme) {
    const tail = plaintext.slice(Math.max(scheme[0].length + 4, plaintext.length - 4))
    return `${scheme[0]}${bullets}${tail.slice(-4)}`
  }
  const prefix = plaintext.match(/^([A-Za-z]{2,8}[-_])/)?.[0] ?? plaintext.slice(0, 2)
  const tail = plaintext.slice(-4)
  if (plaintext.length <= 8) return `${bullets}${tail}`
  return `${prefix}${bullets}${tail}`
}

/** 能力令牌 HMAC 签名（SOVD-02）。 */
export function signTokenPayload(payload: string, masterKey: Uint8Array): string {
  return bytesToHex(hmac(sha256, masterKey, utf8ToBytes(payload)))
}

export function sha256Hex(input: string | Uint8Array): string {
  return bytesToHex(sha256(typeof input === 'string' ? utf8ToBytes(input) : input))
}

export function randomId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${bytesToHex(randomBytes(5))}`
}

/** 一次性恢复码：只存哈希，明文仅在生成时展示一次（HFR-09）。 */
export function hashRecoveryCode(code: string): string {
  return sha256Hex(`haven-recovery:${code}`)
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}
