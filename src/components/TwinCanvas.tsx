import { useEffect, useRef } from 'react'
import { TwinViewer, type BodyVariant, type PoseName } from '../three/viewer'
import type { PhysicsMode } from '../three/cloth'
import type { BodyParams, GarmentSpec } from '../types'

interface Props {
  body: BodyParams
  garments?: GarmentSpec[]
  pose?: PoseName
  autoRotate?: boolean
  /** 相机距离系数，1 为全身取景，小于 1 更近 */
  zoom?: number
  /** 布料物理模式，默认 hem（下摆轻摆） */
  physics?: PhysicsMode
  className?: string
  onReady?: (viewer: TwinViewer) => void
  /** 配饰：帽子参数；不传则隐藏 */
  cap?: { color?: string; distressed?: boolean } | null
  /**
   * 一件衣服都没穿时，是否自动补一套基础贴身服饰。
   * 缩略图、预览页要开着（不该出现只剩内衣的画面）；
   * 试穿页必须关掉，否则"全部脱下"脱不掉白 T 恤。
   */
  autoBase?: boolean
  /**
   * 人物变体：original = 现有人物（默认，零改动）；
   * morph = 备份的新人物 avatar-morph.glb，按身材参数做真实形状形变。
   */
  bodyVariant?: BodyVariant
}

export function TwinCanvas({
  body,
  garments = [],
  pose = 'a',
  autoRotate = false,
  zoom = 1,
  physics,
  className,
  onReady,
  cap,
  autoBase = true,
  bodyVariant = 'original',
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<TwinViewer | null>(null)
  const garmentKey = JSON.stringify(garments)
  const bodyKey = JSON.stringify(body)

  useEffect(() => {
    if (!hostRef.current) return
    const canvas = document.createElement('canvas')
    hostRef.current.appendChild(canvas)
    const viewer = new TwinViewer(canvas)
    viewerRef.current = viewer
    if (import.meta.env.DEV) {
      // 开发期调试钩子：便于在控制台/自动化里直接检查场景
      ;(window as unknown as Record<string, unknown>).__twin = viewer
    }
    onReady?.(viewer)
    return () => {
      viewer.dispose()
      canvas.remove()
      viewerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.setBody(JSON.parse(bodyKey) as BodyParams)
    viewer.frameCamera(zoom)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyKey, zoom])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.setGarments(JSON.parse(garmentKey) as GarmentSpec[])
  }, [garmentKey])

  useEffect(() => {
    viewerRef.current?.setBodyVariant(bodyVariant)
  }, [bodyVariant])

  useEffect(() => {
    viewerRef.current?.setPose(pose)
  }, [pose])

  useEffect(() => {
    if (viewerRef.current) viewerRef.current.autoRotate = autoRotate
  }, [autoRotate])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    if (cap) viewer.setCap(cap)
    else viewer.clearCap()
  }, [cap])

  useEffect(() => {
    if (viewerRef.current && physics) viewerRef.current.setPhysics(physics)
  }, [physics])

  useEffect(() => {
    viewerRef.current?.setAutoBaseWear(autoBase)
  }, [autoBase])

  return <div ref={hostRef} className={className ?? 'canvas-host'} />
}
