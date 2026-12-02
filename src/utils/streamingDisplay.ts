/**
 * Resolve whether assistant text should paint as it streams.
 *
 * An explicit setting wins. When unset, streaming stays off under reduced
 * motion and on terminals whose cursor-up sequences yank the viewport.
 */
export function resolveStreamingTextEnabled(
  setting: boolean | undefined,
  options: { reducedMotion: boolean; viewportYank: boolean },
): boolean {
  if (setting !== undefined) return setting
  return !options.reducedMotion && !options.viewportYank
}

/** Unset means show the line currently being written. */
export function resolveStreamingShowPartialLine(
  setting: boolean | undefined,
): boolean {
  return setting ?? true
}

/**
 * Text to paint for the in-progress assistant reply.
 * Partial-line mode returns the full buffer. Line mode keeps only
 * complete lines so the unfinished tail stays hidden.
 */
export function visibleStreamingPreview(
  streamingText: string | null,
  showStreaming: boolean,
  showPartialLine: boolean,
): string | null {
  if (!showStreaming || !streamingText) return null
  if (showPartialLine) return streamingText
  const completed = streamingText.substring(
    0,
    streamingText.lastIndexOf('\n') + 1,
  )
  return completed || null
}
