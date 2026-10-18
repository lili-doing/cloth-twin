import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, ScanLine, Sparkles, Store } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { PageHeader } from '../components/Shell'
import { Badge, Button, Card, SectionTitle } from '../components/ui'
import { CATEGORY_LABEL, MATERIAL_LABEL, type Garment, type GarmentSpec } from '../types'
import { money, uid } from '../lib/utils'

interface Product {
  id: string
  name: string
  brand: string
  price: number
  spec: GarmentSpec
  tag: string
}

const base: GarmentSpec = {
  category: 'tee',
  length: 68,
  chest: 106,
  shoulder: 46,
  sleeve: 22,
  hem: 106,
  waist: 80,
  hip: 100,
  ease: 8,
  collar: 'crew',
  color: '#F2EFE9',
  pattern: 'solid',
  patternScale: 1,
  material: 'cotton',
  pleats: 0,
}

const CATALOG: Product[] = [
  { id: 'p1', name: '重磅纯棉圆领 T 恤', brand: 'Uniqlo U', price: 99, spec: { ...base, color: '#F2EFE9' }, tag: '基础款' },
  { id: 'p2', name: '牛津纺条纹衬衫', brand: 'MUJI', price: 249, spec: { ...base, category: 'shirt', color: '#3B5A7A', pattern: 'stripe', collar: 'band', length: 74, sleeve: 58 }, tag: '通勤' },
  { id: 'p3', name: '燕麦色落肩卫衣', brand: 'Champion', price: 399, spec: { ...base, category: 'hoodie', color: '#D9CBB4', collar: 'hood', ease: 16, length: 72, sleeve: 62, material: 'blend' }, tag: '休闲' },
  { id: 'p4', name: '灰调格纹羊毛半裙', brand: 'Massimo Dutti', price: 590, spec: { ...base, category: 'skirt', color: '#8C8578', pattern: 'check', material: 'wool', length: 58, waist: 70, hem: 168, pleats: 14 }, tag: '秋冬' },
  { id: 'p5', name: '原色直筒牛仔裤', brand: 'Levi’s 501', price: 899, spec: { ...base, category: 'pants', color: '#4A6B8A', pattern: 'denim', material: 'denim', length: 102, waist: 80, hip: 102 }, tag: '经典' },
  { id: 'p6', name: '墨绿细针针织上衣', brand: 'COS', price: 450, spec: { ...base, color: '#2F5D46', pattern: 'knit', material: 'wool', length: 62, chest: 96, sleeve: 56, ease: 4 }, tag: '针织' },
]

export default function Shop() {
  const navigate = useNavigate()
  const garments = useStore((s) => s.garments)
  const addGarment = useStore((s) => s.addGarment)

  const owned = (p: Product) =>
    garments.find((g) => g.name.includes(p.name.slice(0, 4)) || p.name.includes(g.name.slice(0, 4)))

  /** 商城试穿 = 加入档案 + 直接上身，形成"看见即试、试完即建档"的闭环 */
  function tryOn(p: Product) {
    const mine = owned(p)
    if (mine) {
      useStore.getState().setTryOn([mine.id])
      navigate('/try-on')
      return
    }
    const now = new Date().toISOString()
    const g: Garment = {
      id: uid(),
      name: p.name,
      category: p.spec.category,
      brand: p.brand,
      sizeLabel: 'M',
      tagCode: `CT-${uid().slice(0, 6).toUpperCase()}`,
      spec: p.spec,
      price: p.price,
      purchasedAt: now,
      createdAt: now,
      photos: [],
      healthScore: 100,
      issues: [],
      careLog: [
        { id: uid(), at: now, kind: 'inspect', note: '从商城试穿加入档案', by: '商城' },
      ],
      washCount: 0,
      wearCount: 0,
      listedForResale: false,
      archived: true,
    }
    addGarment(g)
    useStore.getState().setTryOn([g.id])
    navigate('/try-on')
  }

  return (
    <div className="pb-6">
      <PageHeader
        title="衣物商城"
        desc="同款购买入口 · 品牌出厂即带数字档案"
        back={false}
        right={<Badge tone="neutral"><Store size={11} /> 演示商品</Badge>}
      />

      <div className="px-4">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#2A2438] via-[#3B3355] to-[#6C5CE7] px-5 py-5 text-white shadow-float">
          <div className="text-[10px] tracking-[0.16em] text-white/45">BRAND PROGRAM</div>
          <h2 className="mt-2 text-[18px] font-semibold leading-snug tracking-tight">
            让每件衣服出厂时
            <br />
            就带上数字档案
          </h2>
          <p className="mt-2 text-[11px] leading-relaxed text-white/60">
            品牌接入后，标签码即档案入口。扫码可见面料、洗护方式与生命周期。
          </p>
          <div className="mt-4 flex items-center gap-2">
            <button className="rounded-full bg-white px-4 py-2 text-[12px] font-medium text-ink">
              申请品牌接入
            </button>
            <div className="ml-auto flex items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.08] px-3 py-2">
              <ScanLine size={18} className="text-white/80" />
              <div className="tabular text-[9.5px] leading-tight text-white/60">
                CT-8F2A-01
                <br />
                clothtwin.id/8F2A
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5">
          <SectionTitle title="同款推荐" desc="档案里的衣物，可以在这里找到同款与替代款" />
          <div className="grid grid-cols-2 gap-3">
            {CATALOG.map((p) => {
              const mine = owned(p)
              return (
                <Card key={p.id} padded={false} className="overflow-hidden">
                  <div className="flex h-[132px] items-center justify-center bg-studio/60">
                    <GarmentFlat spec={p.spec} size={92} />
                  </div>
                  <div className="p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] text-faint">{p.brand}</span>
                      <Badge>{p.tag}</Badge>
                    </div>
                    <div className="mt-1 line-clamp-2 min-h-[32px] text-[12px] font-medium leading-snug">
                      {p.name}
                    </div>
                    <div className="mt-1 text-[10px] text-faint">
                      {CATEGORY_LABEL[p.spec.category]} · {MATERIAL_LABEL[p.spec.material]}
                    </div>
                    <div className="mt-2 flex items-baseline justify-between">
                      <span className="tabular text-[14px] font-semibold">{money(p.price)}</span>
                      {mine && (
                        <Link
                          to={`/wardrobe/${mine.id}`}
                          className="flex items-center gap-0.5 text-[10px] text-accent"
                        >
                          我的档案 <ArrowUpRight size={10} />
                        </Link>
                      )}
                    </div>
                    <div className="mt-2.5 flex gap-1.5">
                      <button
                        onClick={() => tryOn(p)}
                        className="flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-accent-soft text-[11px] font-medium text-accent active:scale-[0.98]"
                      >
                        <Sparkles size={12} /> 试穿
                      </button>
                      <button className="h-8 flex-1 rounded-full bg-ink text-[11px] font-medium text-white active:scale-[0.98]">
                        购买
                      </button>
                    </div>
                  </div>
                </Card>
              )
            })}
          </div>
        </div>

        <div className="mt-5 rounded-3xl bg-studio/70 px-4 py-3.5 text-[10.5px] leading-relaxed text-muted">
          <strong className="font-medium text-ink">广告位</strong> · 服饰品牌可在此投放同款推荐，
          点击后跳转品牌官方链接。平台按点击结算，不对用户收取费用。
        </div>
      </div>
    </div>
  )
}
