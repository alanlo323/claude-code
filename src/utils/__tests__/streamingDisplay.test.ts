import { describe, expect, test } from 'bun:test'
import {
  resolveStreamingShowPartialLine,
  resolveStreamingTextEnabled,
  visibleStreamingPreview,
} from '../streamingDisplay'

describe('resolveStreamingTextEnabled', () => {
  test('explicit true overrides reduced motion and the viewport yank', () => {
    expect(
      resolveStreamingTextEnabled(true, {
        reducedMotion: true,
        viewportYank: true,
      }),
    ).toBe(true)
  })

  test('explicit false disables streaming on a safe terminal', () => {
    expect(
      resolveStreamingTextEnabled(false, {
        reducedMotion: false,
        viewportYank: false,
      }),
    ).toBe(false)
  })

  test('unset is on only when motion and the viewport are both safe', () => {
    expect(
      resolveStreamingTextEnabled(undefined, {
        reducedMotion: false,
        viewportYank: false,
      }),
    ).toBe(true)
    expect(
      resolveStreamingTextEnabled(undefined, {
        reducedMotion: true,
        viewportYank: false,
      }),
    ).toBe(false)
    expect(
      resolveStreamingTextEnabled(undefined, {
        reducedMotion: false,
        viewportYank: true,
      }),
    ).toBe(false)
  })
})

describe('resolveStreamingShowPartialLine', () => {
  test('defaults to showing the in-progress line', () => {
    expect(resolveStreamingShowPartialLine(undefined)).toBe(true)
    expect(resolveStreamingShowPartialLine(true)).toBe(true)
    expect(resolveStreamingShowPartialLine(false)).toBe(false)
  })
})

describe('visibleStreamingPreview', () => {
  test('hides everything when streaming is off', () => {
    expect(visibleStreamingPreview('hello\nworld', false, true)).toBe(null)
  })

  test('shows the in-progress line when partial lines are enabled', () => {
    expect(visibleStreamingPreview('hello\nwor', true, true)).toBe('hello\nwor')
  })

  test('keeps only complete lines when partial lines are disabled', () => {
    expect(visibleStreamingPreview('hello\nwor', true, false)).toBe('hello\n')
    expect(visibleStreamingPreview('hello', true, false)).toBe(null)
  })
})
