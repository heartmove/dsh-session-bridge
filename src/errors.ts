/**
 * 错误文案的唯一出口。
 *
 * dsh 0.2.3-alpha.4 改了 Cordis 的事件分发：`ctx.emit()` 现在会跑完全部监听器，
 * 再把它们的同步错误聚合成一个 `AggregateError` 抛出（message 形如
 * `one or more listeners of event "session/created" failed`），异步拒绝只记入
 * 各监听器自己的 logger。宿主内部用 emit 派发 `session/created` /
 * `session/disposed`，所以从 `agents.create()`、
 * `workspaceRegistry.archiveSession()` 这类调用冒出来的错误可能变成“只说有监听器
 * 失败、没说为什么”的聚合错误。
 *
 * 这里把 `.errors` 逐层展开并去重，让工具结果继续告诉调用方真正的失败原因；
 * 非聚合错误原样返回，所以旧宿主（没有该变更）上的文案完全不变。
 *
 * @param error - 任意抛出的值。
 * @returns 可直接拼进用户可见文案的单行描述（聚合错误展开为 `; ` 连接的原因）。
 */
export function describeError(error: unknown): string {
  return describe(error, new Set())
}

function describe(error: unknown, seen: Set<unknown>): string {
  if (error instanceof AggregateError && !seen.has(error)) {
    seen.add(error)
    const causes: string[] = []
    for (const cause of error.errors) {
      const text = describe(cause, seen)
      if (text !== '' && !causes.includes(text)) causes.push(text)
    }
    // 空 .errors 的 AggregateError 退回它自己的 message（别把原因吞成空串）。
    if (causes.length > 0) return causes.join('; ')
  }
  if (error instanceof Error) return error.message
  return String(error)
}
