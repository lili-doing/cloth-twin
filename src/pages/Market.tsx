import { Navigate } from 'react-router-dom'

/**
 * 历史兼容壳（xxxlm 交付的独立二手集市路由）。
 *
 * 合并后「逛二手」统一收进商城的「二手」标签（Shop + MarketFeed），
 * 同一批商品不再保留两套浏览界面，所以这个独立页面已不再挂载路由。
 *
 * 文件保留是为了让旧链接 / 旧 import 不会白屏：万一以后有人重新引用，
 * 也只会回落到商城二手标签，不会复活第二套 UI。
 * 路由层已有等价的 /market → /shop?tab=used 重定向。
 */
export default function Market() {
  return <Navigate to="/shop?tab=used" replace />
}
