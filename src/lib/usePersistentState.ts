import { useEffect, useRef, useState } from 'react'

/**
 * 存进 localStorage 的 useState。
 *
 * 圈子里「加入了哪些圈子、点了哪些赞、自己建的圈子、聊天记录」都是用户自己
 * 产生的东西，放组件 state 里一切走就没了。这一页是唯一消费方，
 * 没必要为它往全局 store 里加一堆字段。
 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })

  // 首次渲染不写回：此时 value 就是读出来的那份，写回去是多余的一次 IO
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // 隐私模式或配额满了：存不下就算了，功能不能因此挂掉
    }
  }, [key, value])

  return [value, setValue] as const
}
