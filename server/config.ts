// Server configuration: private/config.json (git-ignored) plus env overrides for tests/smoke runs.
//   SUBSIFT_ROOT   data root that holds private/ (default: the repository)
//   SUBSIFT_CONFIG path of the config file (default: <root>/private/config.json)
//   SUBSIFT_DIST   folder served as the app (default: <repository>/dist)
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export interface Config {
  apiKey: string
  oauthClientId: string
  port: number
  host: string
  /** As written in the config (relative to the root unless absolute); shown to the user. */
  inbox: string
  includeMusic: boolean
  dailyQuota: number
  allowedHosts: string[]
}

export interface Paths {
  root: string
  configFile: string
  inbox: string
  outDir: string
  analysisFile: string
  cacheFile: string
}

export const DEFAULT_CONFIG: Config = {
  apiKey: '',
  oauthClientId: '',
  port: 4180,
  host: '127.0.0.1',
  inbox: 'private/inbox',
  includeMusic: false,
  dailyQuota: 9000,
  allowedHosts: [],
}

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function resolveRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.SUBSIFT_ROOT ? path.resolve(env.SUBSIFT_ROOT) : REPO_ROOT
}

export function resolveDist(env: NodeJS.ProcessEnv = process.env): string {
  return env.SUBSIFT_DIST ? path.resolve(env.SUBSIFT_DIST) : path.join(REPO_ROOT, 'dist')
}

export function configFilePath(root: string, env: NodeJS.ProcessEnv = process.env): string {
  return env.SUBSIFT_CONFIG
    ? path.resolve(env.SUBSIFT_CONFIG)
    : path.join(root, 'private', 'config.json')
}

export function makePaths(root: string, config: Config, configFile?: string): Paths {
  return {
    root,
    configFile: configFile ?? path.join(root, 'private', 'config.json'),
    inbox: path.resolve(root, config.inbox),
    outDir: path.join(root, 'private', 'out'),
    analysisFile: path.join(root, 'private', 'out', 'analysis.json.gz'),
    cacheFile: path.join(root, 'private', 'cache', 'youtube.json'),
  }
}

function str(o: Record<string, unknown>, k: string, fallback: string): string {
  const v = o[k]
  if (v === undefined) return fallback
  if (typeof v !== 'string') throw new Error(`설정 오류: "${k}"는 문자열이어야 합니다.`)
  return v.trim()
}

function num(o: Record<string, unknown>, k: string, fallback: number, min: number): number {
  const v = o[k]
  if (v === undefined) return fallback
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) {
    throw new Error(`설정 오류: "${k}"는 ${min} 이상의 숫자여야 합니다.`)
  }
  return Math.floor(v)
}

/** Validates parsed JSON (exported for tests). */
export function parseConfig(raw: unknown): Config {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('설정 오류: 설정 파일의 최상위는 JSON 객체여야 합니다.')
  }
  const o = raw as Record<string, unknown>
  const d = DEFAULT_CONFIG
  const includeMusic = o.includeMusic
  if (includeMusic !== undefined && typeof includeMusic !== 'boolean') {
    throw new Error('설정 오류: "includeMusic"은 true 또는 false여야 합니다.')
  }
  const allowed = o.allowedHosts
  if (
    allowed !== undefined &&
    (!Array.isArray(allowed) || allowed.some((h) => typeof h !== 'string'))
  ) {
    throw new Error('설정 오류: "allowedHosts"는 문자열 배열이어야 합니다.')
  }
  return {
    apiKey: str(o, 'apiKey', d.apiKey),
    oauthClientId: str(o, 'oauthClientId', d.oauthClientId),
    port: num(o, 'port', d.port, 0),
    host: str(o, 'host', d.host) || d.host,
    inbox: str(o, 'inbox', d.inbox) || d.inbox,
    includeMusic: includeMusic ?? d.includeMusic,
    dailyQuota: num(o, 'dailyQuota', d.dailyQuota, 1),
    allowedHosts: ((allowed as string[] | undefined) ?? []).map((h) => h.trim().toLowerCase()),
  }
}

/** Missing file = defaults. Invalid JSON = Korean error. */
export async function loadConfig(file: string): Promise<Config> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ...DEFAULT_CONFIG }
    throw new Error(`설정 파일을 읽지 못했습니다: ${(e as Error).message}`, { cause: e })
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    throw new Error(`설정 파일(${file})이 올바른 JSON이 아닙니다: ${(e as Error).message}`, {
      cause: e,
    })
  }
  return parseConfig(raw)
}

/** Reads env + config file and returns everything the server needs. */
export async function loadContext(env: NodeJS.ProcessEnv = process.env) {
  const root = resolveRoot(env)
  const configFile = configFilePath(root, env)
  const config = await loadConfig(configFile)
  return { config, paths: makePaths(root, config, configFile), dist: resolveDist(env) }
}
