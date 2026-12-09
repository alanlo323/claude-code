#!/usr/bin/env bun
/**
 * Dev entrypoint — launches cli.tsx with MACRO.* defines injected
 * via Bun's -d flag (bunfig.toml [define] doesn't propagate to
 * dynamically imported modules at runtime).
 */
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { getMacroDefines, DEFAULT_BUILD_FEATURES } from './defines.ts'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dlopen } from 'bun:ffi'

// Resolve project root from this script's location
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const projectRoot = join(__dirname, '..')
const cliPath = join(projectRoot, 'src/entrypoints/cli.tsx')

const defines = {
  ...getMacroDefines(),
  // React production mode — prevents 6,889+ _debugStack Error objects
  // (12MB) from accumulating during long-running sessions.
  // dev 模式使用 development 模式
  'process.env.NODE_ENV': JSON.stringify('production'),
}

const defineArgs = Object.entries(defines).flatMap(([k, v]) => [
  '-d',
  `${k}:${v}`,
])

// Bun --feature flags: enable feature() gates at runtime.
// Uses the shared DEFAULT_BUILD_FEATURES list from defines.ts.

// Any env var matching FEATURE_<NAME>=1 will also enable that feature.
// e.g. FEATURE_PROACTIVE=1 bun run dev
const envFeatures = Object.entries(process.env)
  .filter(([k]) => k.startsWith('FEATURE_'))
  .map(([k]) => k.replace('FEATURE_', ''))

const allFeatures = [...new Set([...DEFAULT_BUILD_FEATURES, ...envFeatures])]
const featureArgs = allFeatures.flatMap(name => ['--feature', name])

// If BUN_INSPECT is set, pass --inspect-wait to the child process
const inspectArgs = process.env.BUN_INSPECT
  ? ['--inspect-wait=' + process.env.BUN_INSPECT]
  : []

/**
 * 修复：Windows下自动拿到bun.exe，避开bun.cmd，Mac/Linux保持 "bun"
 */
function resolveBunExecutable(): string {
  if (process.platform !== 'win32') {
    return 'bun'
  }

  const bunPath = Bun.which('bun')
  if (!bunPath) {
    throw new Error('環境變量 PATH 中未找到 bun')
  }

  // 已经是 bun.exe，直接返回
  if (!bunPath.endsWith('.cmd')) {
    return bunPath
  }

  try {
    const cmdContent = readFileSync(bunPath, 'utf8')
    // Match pattern: "%dp0%path\to\bun.exe"
    const execMatch = cmdContent.match(/"%dp0%([^"]+)"/)
    if (execMatch) {
      const cmdDirectory = dirname(bunPath)
      return join(cmdDirectory, execMatch[1])
    }
  } catch {
    // 解析失败，降级回原始 cmd 路径（回到原来的报错，不会直接崩溃）
  }
  return bunPath
}

const childArgs = process.argv.slice(2)
const bunCmd = resolveBunExecutable()

// The Windows launcher sets this so the session opens in a fixed sandbox
// while bun itself still runs from the repository.
function cliWorkingDirectory(): string {
  const session = process.env.CLAUDE_CODE_SESSION_CWD?.trim()
  if (session && existsSync(session)) return session
  return projectRoot
}

// Same terra cotta as the in-app Clawd mascot (clawd_body / #D77757).
const ORANGE = '\x1b[38;2;215;119;87m'
const ON_BLACK = '\x1b[38;2;215;119;87m\x1b[48;2;0;0;0m'
const WARM = '\x1b[38;2;196;164;148m'
const RESET = '\x1b[0m'

const CLAWD_WIDTH = 9
const TITLE = 'Claude Code'
const INITIAL_STATUS = '正在啟動'
const DOT_COUNT = 3
// Mascot, a gap, the title, and the progress label.
const SPLASH_HEIGHT = 6

// Default pose from LogoV2/Clawd.tsx. The graphic stays still; only the
// loading dots change. Row 1 is 8 columns and shares the body's left edge.
const CLAWD_LINES: { text: string; width: number }[] = [
  {
    text: `${ORANGE} ▐${ON_BLACK}▛███▜${RESET}${ORANGE}▌${RESET}`,
    width: 8,
  },
  {
    text: `${ORANGE}▝▜${ON_BLACK}${'█'.repeat(5)}${RESET}${ORANGE}▛▘${RESET}`,
    width: CLAWD_WIDTH,
  },
  {
    text: `${ORANGE}  ${'▘▘'} ${'▝▝'}  ${RESET}`,
    width: CLAWD_WIDTH,
  },
]

type TerminalSize = { columns: number; rows: number }

// stdout.columns stays at the size from process start on Windows, because the
// child owns console input and the parent never sees the resize event.
// CONOUT$ is the live screen buffer, including under Windows Terminal.
const GENERIC_READ = 0x80000000
const GENERIC_WRITE = 0x40000000
const FILE_SHARE_READ = 0x00000001
const FILE_SHARE_WRITE = 0x00000002
const OPEN_EXISTING = 3
const INVALID_HANDLE = 0xffffffffffffffffn

let releaseConsole: (() => void) | undefined
let consoleHandle: unknown
let readConsoleInfo: ((handle: unknown, info: Uint8Array) => number) | undefined
const consoleInfo = new Uint8Array(32)

function pointerValue(handle: unknown): bigint | undefined {
  const text = String(handle)
  if (!/^\d+$/.test(text)) return undefined
  return BigInt(text)
}

function openConsole(): void {
  if (process.platform !== 'win32' || readConsoleInfo || releaseConsole) return
  try {
    const kernel = dlopen('kernel32.dll', {
      CreateFileW: {
        args: ['ptr', 'u32', 'u32', 'ptr', 'u32', 'u32', 'ptr'],
        returns: 'ptr',
      },
      GetConsoleScreenBufferInfo: {
        args: ['ptr', 'ptr'],
        returns: 'i32',
      },
      CloseHandle: {
        args: ['ptr'],
        returns: 'i32',
      },
    })
    const name = Buffer.from('CONOUT$\0', 'utf16le')
    const handle = kernel.symbols.CreateFileW(
      name,
      GENERIC_READ | GENERIC_WRITE,
      FILE_SHARE_READ | FILE_SHARE_WRITE,
      null,
      OPEN_EXISTING,
      0,
      null,
    )
    const value = pointerValue(handle)
    if (value === undefined || value === 0n || value === INVALID_HANDLE) {
      kernel.close()
      releaseConsole = () => {}
      return
    }
    consoleHandle = handle
    readConsoleInfo = (openHandle, info) =>
      Number(kernel.symbols.GetConsoleScreenBufferInfo(openHandle, info))
    releaseConsole = () => {
      kernel.symbols.CloseHandle(handle)
      kernel.close()
      consoleHandle = undefined
      readConsoleInfo = undefined
    }
  } catch {
    releaseConsole = () => {}
  }
}

function readConsoleWindow(): TerminalSize | undefined {
  openConsole()
  if (!readConsoleInfo || consoleHandle == null) return undefined
  if (!readConsoleInfo(consoleHandle, consoleInfo)) return undefined
  const view = new DataView(
    consoleInfo.buffer,
    consoleInfo.byteOffset,
    consoleInfo.byteLength,
  )
  const left = view.getInt16(10, true)
  const top = view.getInt16(12, true)
  const right = view.getInt16(14, true)
  const bottom = view.getInt16(16, true)
  const columns = right - left + 1
  const rows = bottom - top + 1
  if (columns <= 0 || rows <= 0) return undefined
  return { columns, rows }
}

function terminalSize(): TerminalSize {
  const live = process.platform === 'win32' ? readConsoleWindow() : undefined
  if (live) return live
  const columns = process.stdout.columns
  const rows = process.stdout.rows
  return {
    columns: typeof columns === 'number' && columns > 0 ? columns : 80,
    rows: typeof rows === 'number' && rows > 0 ? rows : 24,
  }
}

function columnFor(columns: number, width: number): number {
  return Math.max(1, Math.floor((columns - width) / 2) + 1)
}

function splashTop(rows: number): number {
  return Math.max(1, Math.floor((rows - SPLASH_HEIGHT) / 2) + 1)
}

type Spot = { row: number; column: number; width: number; text: string }

function charWidth(char: string): number {
  return (char.codePointAt(0) ?? 0) <= 0xff ? 1 : 2
}

function textWidth(text: string): number {
  let width = 0
  for (const char of text) width += charWidth(char)
  return width
}

function splashLayout(
  frame: number,
  columns: number,
  rows: number,
  status: string,
): Spot[] {
  const top = splashTop(rows)
  const mascotColumn = columnFor(columns, CLAWD_WIDTH)
  const dots = frame % (DOT_COUNT + 1)
  const label = status + '.'.repeat(dots) + ' '.repeat(DOT_COUNT - dots)
  const labelWidth = textWidth(status) + DOT_COUNT
  const spots: Spot[] = []
  for (let index = 0; index < CLAWD_LINES.length; index++) {
    const line = CLAWD_LINES[index]
    if (!line) continue
    spots.push({
      row: top + index,
      column: mascotColumn,
      width: line.width,
      text: line.text,
    })
  }
  spots.push({
    row: top + 4,
    column: columnFor(columns, TITLE.length),
    width: TITLE.length,
    text: `${ORANGE}${TITLE}${RESET}`,
  })
  spots.push({
    row: top + 5,
    column: columnFor(columns, labelWidth),
    width: labelWidth,
    text: `${WARM}${label}${RESET}`,
  })
  return spots
}

// Clear the whole screen in the same write as the redraw. Erasing only the
// previous cells leaves a ghost: Windows reflows those cells on resize, so
// they are no longer at the coordinates we recorded.
function paintSplash(spots: Spot[], rows: number, columns: number): string {
  const parts = ['\x1b[H\x1b[2J\x1b[3J']
  for (const spot of spots) {
    if (
      spot.row < 1 ||
      spot.row > rows ||
      spot.column < 1 ||
      spot.column > columns
    ) {
      continue
    }
    parts.push(`\x1b[${spot.row};${spot.column}H${spot.text}`)
  }
  return parts.join('')
}

function startLoadingScreen():
  | { signalPath: string; stop: (restoreScreen?: boolean) => void }
  | undefined {
  if (process.stdout.isTTY !== true || childArgs.length > 0) return undefined
  const directory = mkdtempSync(join(tmpdir(), 'claude-code-loading-'))
  const signalPath = join(directory, 'ready')
  writeFileSync(signalPath, '')
  // Draw on the alternate screen and drop frames already pushed into scrollback.
  process.stdout.write('\x1b[3J\x1b[?1049h\x1b[?25l')
  let frame = 0
  let stopped = false
  let paintedColumns = 0
  let paintedRows = 0
  let status = INITIAL_STATUS
  let statusChanged = false
  // Reflow can land just after the resize write. Keep clearing briefly.
  let clearUntil = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let dotTimer: ReturnType<typeof setInterval> | undefined
  const stop = (restoreScreen = false) => {
    if (stopped) return
    stopped = true
    if (timer) clearInterval(timer)
    if (dotTimer) clearInterval(dotTimer)
    process.stdout.off('resize', onResize)
    process.stdout.write(restoreScreen ? '\x1b[?25h\x1b[?1049l' : '\x1b[?25h')
    releaseConsole?.()
    releaseConsole = undefined
    try {
      rmSync(directory, { recursive: true, force: true })
    } catch {
      // The temp signal is only used for this launch.
    }
  }
  const readProgress = (): boolean => {
    let raw = ''
    try {
      raw = readFileSync(signalPath, 'utf8')
    } catch {
      // Keep the splash up if the signal file is briefly unreadable.
      return false
    }
    if (raw === '1') return true
    const next = raw
      .replace(/[\r\n]/g, '')
      .split(String.fromCharCode(0x1b))
      .join('')
      .slice(0, 40)
    if (next.length > 0 && next !== status) {
      status = next
      statusChanged = true
    }
    return false
  }
  const paint = (force: boolean) => {
    const now = Date.now()
    const { columns, rows } = terminalSize()
    const resized = columns !== paintedColumns || rows !== paintedRows
    if (resized) clearUntil = now + 300
    const settling = now < clearUntil
    const progressChanged = statusChanged
    statusChanged = false
    if (
      !force &&
      !resized &&
      !settling &&
      !progressChanged &&
      paintedColumns !== 0
    ) {
      return
    }
    const spots = splashLayout(frame, columns, rows, status)
    process.stdout.write(paintSplash(spots, rows, columns))
    paintedColumns = columns
    paintedRows = rows
  }
  const onResize = () => {
    if (!stopped) paint(false)
  }
  process.stdout.on('resize', onResize)
  dotTimer = setInterval(() => {
    if (stopped) return
    frame += 1
    paint(true)
  }, 400)
  timer = setInterval(() => {
    if (readProgress()) {
      stop(false)
      return
    }
    paint(false)
  }, 50)
  paint(true)
  return { signalPath, stop }
}

const loading = startLoadingScreen()
const env: Record<string, string> = {}
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined) env[key] = value
}
if (loading) env.CLAUDE_CODE_LOADING_SIGNAL = loading.signalPath

let exitCode = 1
try {
  const child = Bun.spawn(
    [
      bunCmd,
      ...inspectArgs,
      'run',
      ...defineArgs,
      ...featureArgs,
      cliPath,
      ...childArgs,
    ],
    {
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
      cwd: cliWorkingDirectory(),
      env,
    },
  )
  exitCode = await child.exited
} finally {
  loading?.stop(true)
}

process.exit(exitCode)
