import { describe, expect, test } from 'bun:test'
import { HookCommandSchema } from '../../../schemas/hooks.js'
import { appendHookArgs, quoteHookArg } from '../assembleHookCommand.js'

describe('appendHookArgs', () => {
  test('leaves a command unchanged when args are absent', () => {
    expect(appendHookArgs('node', undefined, false)).toBe('node')
    expect(appendHookArgs('node', [], false)).toBe('node')
  })

  test('quotes each arg so paths with spaces stay one argument', () => {
    const command = appendHookArgs(
      'node',
      ['C:/Plugins/run.cjs', 'C:/My Plugins/stop.mjs'],
      false,
    )
    expect(command).toBe("node 'C:/Plugins/run.cjs' 'C:/My Plugins/stop.mjs'")
  })

  test('escapes single quotes for bash', () => {
    expect(quoteHookArg("O'Brien", false)).toBe(`'O'\\''Brien'`)
  })

  test('escapes single quotes for PowerShell', () => {
    expect(quoteHookArg("O'Brien", true)).toBe(`'O''Brien'`)
  })
})

describe('HookCommandSchema args', () => {
  test('keeps command args instead of stripping them', () => {
    const parsed = HookCommandSchema().parse({
      type: 'command',
      command: 'node',
      timeout: 5,
      args: [
        '${CLAUDE_PLUGIN_ROOT}/scripts/run.cjs',
        '${CLAUDE_PLUGIN_ROOT}/scripts/context-guard-stop.mjs',
      ],
    })

    expect(parsed).toMatchObject({
      type: 'command',
      command: 'node',
      args: [
        '${CLAUDE_PLUGIN_ROOT}/scripts/run.cjs',
        '${CLAUDE_PLUGIN_ROOT}/scripts/context-guard-stop.mjs',
      ],
    })
  })
})
