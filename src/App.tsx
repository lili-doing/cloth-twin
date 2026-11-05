import { Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './components/Shell'
import Dashboard from './pages/Dashboard'
import Me from './pages/Me'
import BodyPage from './pages/Body'
import Wardrobe from './pages/Wardrobe'
import GarmentNew from './pages/GarmentNew'
import GarmentDetail from './pages/GarmentDetail'
import TryOn from './pages/TryOn'
import Outfits from './pages/Outfits'
import Shop from './pages/Shop'
import SellNew from './pages/SellNew'
import Care from './pages/Care'
import Orders from './pages/Orders'
import Resale from './pages/Resale'
import SellWizard from './pages/SellWizard'
import Trades from './pages/Trades'
import Listing from './pages/Listing'
import Agent from './pages/Agent'
import Admin from './pages/Admin'
import CapView from './pages/CapView'

export default function App() {
  return (
    <Routes>
      <Route path="cap-view" element={<CapView />} />
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="me" element={<Me />} />
        <Route path="body" element={<BodyPage />} />
        <Route path="wardrobe" element={<Wardrobe />} />
        <Route path="wardrobe/new" element={<GarmentNew />} />
        <Route path="wardrobe/:id" element={<GarmentDetail />} />
        <Route path="try-on" element={<TryOn />} />
        <Route path="outfits" element={<Outfits />} />
        <Route path="shop" element={<Shop />} />
        <Route path="shop/sell-new" element={<SellNew />} />
        <Route path="care" element={<Care />} />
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
