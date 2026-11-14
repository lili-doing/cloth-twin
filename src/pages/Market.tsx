import MarketFeed from '../components/MarketFeed'

/**
 * 二手集市的独立路由壳（xxxlm 交付）。
 *
 * MarketFeed 自带闲鱼式顶部导航，`embedded=false` 时就是完整页面，
 * 所以这里不再叠一层 PageHeader，避免双顶栏。
 * 张君涵重排后的商城 /shop 保持原样，两条入口并存、互不覆盖。
 */
export default function Market() {
  return <MarketFeed />
}
