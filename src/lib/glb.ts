/**
 * 把外部 GLB URL 包进后端代理，绕过 COS CORS。
 * 本地路径（/wardrobe/*.glb）与 data: URL 直接返回。
 */
export function proxyGlbUrl(url: string): string {
  if (url.startsWith('/') || url.startsWith('data:')) return url
  return `/api/glb-proxy?url=${encodeURIComponent(url)}`
}
