/**
 * 定时器能力适配：插件不再 `inject: ['timer']`。
 *
 * DSH 0.4.0-rc.1（cordis 4.3 / cordis-plugin-timer 1.4）把 timer 服务的 id 从
 * `timer` 改成 `std:timer`，而 cordis 的 `inject` 按服务 id 精确匹配 —— 旧写法让
 * fiber 永远停在 pending：bundle 是 enabled 的，插件却整块不激活（工具、路由、UI
 * 全都没有），启动日志也不报错，只有 plugin 清单里那一行一直 pending。
 *
 * 这里改成按能力取用：上下文里有 cordis 混入的 helper（`ctx.setInterval` 等，
 * 与 timer 服务 id 无关）就用它，随 fiber 释放；没有就回退全局定时器（插件自己
 * 在 ctx.effect 里 dispose，两种路径都不会泄漏）。插件因此不需要知道服务叫什么，
 * 也就不必为这次改名抬版本下限。
 */

/** 插件内部使用的定时器接口（宿主 ctx、测试桩或全局定时器都能适配进来）。 */
export interface TimerLike {
  setInterval(callback: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** 取宿主上的一个定时器方法；混入的 helper 依赖 this，所以要绑定回原宿主。 */
function methodOf(host: unknown, name: string): ((...args: unknown[]) => unknown) | undefined {
  const bag = host as Record<string, unknown> | null | undefined
  let candidate: unknown
  try {
    candidate = bag?.[name]
  } catch {
    // cordis fiber 上下文代理对 inject 未声明的属性访问会抛错（而非返回 undefined）：
    // 旧 timer 服务 id（cordis-plugin-timer ≤1.3.1，服务名仍为 "timer"）的宿主上，
    // 探测 ctx.setInterval 等混入 helper 即属此列。按「没有」处理，回退全局定时器——
    // 与 timerOf 注释的承诺一致；混入可解析的新宿主仍优先用宿主定时器。
    return undefined
  }
  return typeof candidate === 'function' ? (candidate as (...args: unknown[]) => unknown).bind(host) : undefined
}

/** 把任意宿主（插件 ctx / 测试桩 / 空壳）适配成定时器接口，缺失的方法回退全局定时器。 */
export function timerOf(host: unknown): TimerLike {
  const setIntervalFn = methodOf(host, 'setInterval')
  const clearIntervalFn = methodOf(host, 'clearInterval')
  const setTimeoutFn = methodOf(host, 'setTimeout')
  const clearTimeoutFn = methodOf(host, 'clearTimeout')
  return {
    setInterval: (callback, ms) => (
      setIntervalFn !== undefined ? setIntervalFn(callback, ms) : globalThis.setInterval(callback, ms)
    ),
    clearInterval: (handle) => {
      if (clearIntervalFn !== undefined) clearIntervalFn(handle)
      else globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>)
    },
    setTimeout: (callback, ms) => (
      setTimeoutFn !== undefined ? setTimeoutFn(callback, ms) : globalThis.setTimeout(callback, ms)
    ),
    clearTimeout: (handle) => {
      if (clearTimeoutFn !== undefined) clearTimeoutFn(handle)
      else globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>)
    },
  }
}
