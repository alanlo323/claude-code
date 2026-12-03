import { writeFileSync } from 'fs'

function loadingSignalPath(): string | undefined {
  const path = process.env.CLAUDE_CODE_LOADING_SIGNAL
  return path ? path : undefined
}

// Updates the line under Loading. "1" is reserved for the done signal.
export function reportLoadingProgress(message: string): void {
  const path = loadingSignalPath()
  if (!path || message === '1') return
  try {
    writeFileSync(path, message)
  } catch {
    // The splash is best-effort and must not block startup.
  }
}

// Tells scripts/dev.ts to stop the startup animation just before the UI mounts.
export function signalLoadingScreenDone(): void {
  const path = loadingSignalPath()
  if (!path) return
  try {
    writeFileSync(path, '1')
  } catch {
    // The splash is best-effort and must not block startup.
  }
}
