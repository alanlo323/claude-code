/**
 * Plugin hooks (for example oh-my-claudecode) set `command` to the
 * executable and pass script paths in `args`. Those args are argv, not a
 * shell string, so they must be quoted before being appended.
 *
 * If args are dropped, `node` is spawned with no script file. Bun then
 * compiles the hook JSON on stdin as TypeScript and throws
 * `SyntaxError: Unexpected token ':'`.
 */

export function quoteHookArg(arg: string, powershell: boolean): string {
  if (powershell) {
    return `'${arg.replace(/'/g, "''")}'`
  }
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

export function appendHookArgs(
  command: string,
  args: readonly string[] | undefined,
  powershell: boolean,
): string {
  if (!args || args.length === 0) {
    return command
  }
  const rendered = args.map(arg => quoteHookArg(arg, powershell))
  return `${command} ${rendered.join(' ')}`
}
