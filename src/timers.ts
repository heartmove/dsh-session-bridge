/**
 * 进程内定时器：不依赖宿主的 timer 服务。
 *
 * DSH 0.4 把 timer 服务键从 `timer` 改成 `std:timer`，且新的 timer 服务只提供
 * 返回 disposer 的 `interval` / `timeout`，不再有 `clearInterval`。插件需要同时
 * 兼容新旧宿主，所以监控与自动归档直接使用全局定时器并自己保存 / 清除 handle。
 */

/** 定时器接口（由本插件或测试桩提供，不再取自 ctx）。 */
export interface TimerScheduler {
  setInterval(callback: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
  setTimeout?(callback: () => void, ms: number): unknown
  clearTimeout?(handle: unknown): void
}

function unref(handle: unknown): unknown {
  const maybe = handle as { unref?: () => void } | null | undefined
  if (typeof maybe?.unref === 'function') maybe.unref()
  return handle
}

/**
 * 全局定时器实现。`unref()` 让纯插件测试 / smoke 不被后台定时器拖住进程退出；
 * 宿主进程本身还有 HTTP 监听等句柄，不受影响。
 */
export const systemTimers: TimerScheduler = {
  setInterval(callback, ms) {
    return unref(globalThis.setInterval(callback, ms))
  },
  clearInterval(handle) {
    globalThis.clearInterval(handle as Parameters<typeof globalThis.clearInterval>[0])
  },
  setTimeout(callback, ms) {
    return unref(globalThis.setTimeout(callback, ms))
  },
  clearTimeout(handle) {
    globalThis.clearTimeout(handle as Parameters<typeof globalThis.clearTimeout>[0])
  },
}
