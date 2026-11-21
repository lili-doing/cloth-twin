import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './components/Shell'
import { useStore } from './store/useStore'
import Dashboard from './pages/Dashboard'
import Me from './pages/Me'
import BodyPage from './pages/Body'
import Wardrobe from './pages/Wardrobe'
import GarmentNew from './pages/GarmentNew'
import GarmentDetail from './pages/GarmentDetail'
import Circle from './pages/Circle'
import Outfits from './pages/Outfits'
import Shop from './pages/Shop'
import SellNew from './pages/SellNew'
import Care from './pages/Care'
import CareHome from './pages/CareHome'
import CareServices from './pages/CareServices'
import MarketPublish from './pages/market/MarketPublish'
import SellWizard from './pages/SellWizard'
import Deals from './pages/Deals'
import Carbon from './pages/Carbon'
import Listing from './pages/Listing'
import Cart from './pages/Cart'
import Checkout from './pages/Checkout'
import TryOnRoom from './pages/TryOnRoom'
import CharityItems from './pages/charity/CharityItems'
import CharityRecords from './pages/charity/CharityRecords'
import CharityOrgs from './pages/charity/CharityOrgs'
import Agent from './pages/Agent'
import Admin from './pages/Admin'
import CapView from './pages/CapView'
import { PhotoMeshViewer } from './components/PhotoMeshViewer'

// 开发期：测试纯代码伪 3D 的独立路由
const TEST_PHOTOS = [
  '/wardrobe/test-knit-gray.png',    // 用户上传的浅灰针织上衣（低对比度挑战）
  '/wardrobe/g_shirt_stripe_w.jpg', // 条纹衬衫
  '/wardrobe/g_dress_floral.jpg',   // 碎花连衣裙
]

export default function App() {
  const ready = useStore((s) => s.ready)
  const setReady = useStore((s) => s.setReady)

  /**
   * 等 IndexedDB 把衣橱、购物车、试穿清单读回来再渲染。
   *
   * 不等的话，首屏会先按种子态画一遍：购物车显示「空的」、衣橱显示默认 34 件，
   * 几十毫秒后再被真实数据覆盖——慢盘上就是一次可见的闪烁。
   * 但也不能无限等：隐私模式下 IndexedDB 打不开，onRehydrateStorage 不会回调，
   * 所以 1.5 秒后强制放行，宁可闪一下也不能白屏。
   */
  useEffect(() => {
    if (ready) return
    const t = window.setTimeout(() => setReady(true), 1500)
    return () => window.clearTimeout(t)
  }, [ready, setReady])

  if (!ready) return <div className="app-bg min-h-full" />

  return (
    <Routes>
      <Route
        path="test-photomesh"
        element={
          <div className="flex min-h-screen w-screen flex-col items-center justify-center gap-6 bg-slate-200 p-6">
            <div className="text-sm text-slate-600">纯代码伪 3D L2 · 结构感知分区厚度</div>
            <div className="flex gap-6">
              {TEST_PHOTOS.map((p, i) => (
                <div key={i} className="flex flex-col items-center gap-2">
                  <div className="h-[340px] w-[340px] overflow-hidden rounded-xl border border-slate-300 bg-white shadow-lg">
                    <PhotoMeshViewer photoUrl={p} className="h-full w-full" />
                  </div>
                  <img src={p} alt="原图" className="h-20 rounded border border-slate-300" />
                </div>
              ))}
            </div>
          </div>
        }
      />
      <Route path="cap-view" element={<CapView />} />
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="me" element={<Me />} />
        <Route path="body" element={<BodyPage />} />
        <Route path="wardrobe" element={<Wardrobe />} />
        <Route path="wardrobe/new" element={<GarmentNew />} />
        <Route path="wardrobe/:id" element={<GarmentDetail />} />
        {/* 试穿并进首页：旧链接直接回首页，不留在原地 404 */}
        <Route path="try-on" element={<Navigate to="/" replace />} />
        {/* 集市试穿间：单独一页，照首页的三段式重做，右栏换成刚勾的衣服 */}
        <Route path="fitting" element={<TryOnRoom />} />
        <Route path="circle" element={<Circle />} />
        <Route path="outfits" element={<Outfits />} />
        <Route path="shop" element={<Shop />} />
        <Route path="shop/sell-new" element={<SellNew />} />
        {/* 洗护：/care 是服务大厅（价目 + 立即预约 + 进行中订单），
            /care/quote 是唯一的下单向导，支持 ?g= 预选衣物、?service= 预选服务。 */}
        <Route path="care" element={<CareHome />} />
        <Route path="care/classic" element={<Navigate to="/care/quote" replace />} />
        <Route path="care/quote" element={<Care />} />
        <Route path="care/services" element={<CareServices />} />
        {/* 旧链接兼容：洗护订单统一收口到 /orders */}
        <Route path="care/orders" element={<Navigate to="/deals?tab=care" replace />} />
        <Route path="care/orders/:id" element={<Navigate to="/deals?tab=care" replace />} />

        <Route path="charity/items" element={<CharityItems />} />
        <Route path="charity/records" element={<CharityRecords />} />
        <Route path="charity/orgs" element={<CharityOrgs />} />
        {/* 二手买卖统一在圈子「集市」：商城只管卖新，不再有二手标签。
            旧入口全部重定向，避免同一批商品出现两套浏览界面、三套发布表单。 */}
        <Route path="publish" element={<MarketPublish />} />
        <Route path="market" element={<Navigate to="/circle?tab=market" replace />} />
        <Route path="market/publish" element={<Navigate to="/publish" replace />} />
        <Route path="deals" element={<Deals />} />
        <Route path="carbon" element={<Carbon />} />
        {/* 三个旧入口都收进 /deals，链接不用全站改，书签也不会 404 */}
        <Route path="orders" element={<Navigate to="/deals?tab=care" replace />} />
        <Route path="resale" element={<Navigate to="/deals?tab=resale" replace />} />
        <Route path="resale/sell" element={<SellWizard />} />
        <Route path="trades" element={<Navigate to="/deals?tab=trades" replace />} />
        <Route path="listing/:id" element={<Listing />} />
        {/* 集市交易闭环：加购 → 购物车 → 确认订单 → 支付成功 */}
        <Route path="cart" element={<Cart />} />
        <Route path="checkout" element={<Checkout />} />
        <Route path="agent" element={<Agent />} />
        <Route path="admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
