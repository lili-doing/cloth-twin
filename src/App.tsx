import { Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './components/Shell'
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
import Market from './pages/Market'
import MarketPublish from './pages/market/MarketPublish'
import Orders from './pages/Orders'
import Resale from './pages/Resale'
import SellWizard from './pages/SellWizard'
import Trades from './pages/Trades'
import Listing from './pages/Listing'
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
        <Route path="circle" element={<Circle />} />
        <Route path="outfits" element={<Outfits />} />
        <Route path="shop" element={<Shop />} />
        <Route path="shop/sell-new" element={<SellNew />} />
        {/* 洗护：xxxlm 的三按键首页作主入口；原有完整估价页保留，
            并兼作 /care/quote（Care 支持 ?g= 选中衣物，重定向会丢参数）。 */}
        <Route path="care" element={<CareHome />} />
        <Route path="care/classic" element={<Care />} />
        <Route path="care/quote" element={<Care />} />
        <Route path="care/services" element={<CareServices />} />
        {/* 交付包未附 CareOrders / CareOrderDetail，先兜底到既有订单页，避免 404 */}
        <Route path="care/orders" element={<Navigate to="/orders" replace />} />
        <Route path="care/orders/:id" element={<Navigate to="/orders" replace />} />
        {/* 二手集市与发布：与张君涵重排后的 /shop 并存 */}
        <Route path="market" element={<Market />} />
        <Route path="market/publish" element={<MarketPublish />} />
        <Route path="orders" element={<Orders />} />
        <Route path="resale" element={<Resale />} />
        <Route path="resale/sell" element={<SellWizard />} />
        <Route path="trades" element={<Trades />} />
        <Route path="listing/:id" element={<Listing />} />
        <Route path="agent" element={<Agent />} />
        <Route path="admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
