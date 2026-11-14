import { Link, useNavigate } from 'react-router-dom'
import {
  Building2,
  ChevronRight,
  CircleDot,
  Gift,
  HeartHandshake,
  Layers,
  Package,
  Receipt,
  Recycle,
  ScanFace,
  Settings,
  Shirt,
  Sparkles,
  Truck,
  WashingMachine,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { Badge, Card, ListRow, SectionTitle } from '../components/ui'
import { ai } from '../services/ai'

/** 按业务线分组：洗护订单 vs 二手交易不再混在一串里，
 *  入口名称也和页面标题对齐，避免「订单管理」「二手转卖」这种含糊叫法。 */
const GROUPS = [
  {
    title: '洗护',
    items: [
      { to: '/care', label: '洗护服务', desc: '服务价目 · 拍照识别 → 估价下单', icon: WashingMachine },
      { to: '/orders', label: '洗护订单', desc: '取件、洗护、送回全链路', icon: Package },
    ],
  },
  {
    title: '闲置交易',
    items: [
      { to: '/shop?tab=sell', label: '卖闲置', desc: '发闲置、我的在售与挂牌诊断', icon: Recycle },
      { to: '/trades', label: '二手交易', desc: '查验、发货与打款进度', icon: Receipt },
      { to: '/resale', label: '平台回收', desc: '验真寄售、资金托管的工作台', icon: Truck },
    ],
  },
  {
    title: '我的档案',
    items: [
      { to: '/wardrobe', label: '我的衣橱', desc: '所有已建档衣物', icon: Shirt },
      { to: '/outfits', label: '智能搭配', desc: '基于色彩与成色的推荐', icon: Layers },
      { to: '/body', label: '身体参数', desc: '体型、尺码与照片估算', icon: ScanFace },
    ],
  },
  {
    title: '运营端',
    items: [
      { to: '/agent', label: '代理端', desc: '接单、核验与档案同步', icon: Truck },
      { to: '/admin', label: '后台管理', desc: '运营数据与订单治理', icon: Settings },
    ],
  },
]

/** 公益捐赠入口 */
const CHARITY_ITEMS = [
  { id: 'charity-list', label: '可捐赠衣物', desc: '查看符合条件的闲置衣物', icon: HeartHandshake },
  { id: 'charity-records', label: '捐赠记录', desc: '历史捐赠与受助反馈', icon: Gift },
  { id: 'charity-orgs', label: '合作机构', desc: '山区 / 灾区 / 社区衣物回收点', icon: Building2 },
]

export default function Me() {
  const navigate = useNavigate()
  const body = useStore((s) => s.body)
  const garments = useStore((s) => s.garments)
  const orders = useStore((s) => s.orders)
  const pending = orders.filter((o) => !['done', 'cancelled'].includes(o.status)).length
  const carbon = garments.reduce((s, g) => s + g.wearCount * 0.21, 0)

  return (
    <div className="pb-6">
      <header className="flex items-start justify-between px-5 pb-2 pt-6">
        <div className="flex items-center gap-3">
          <div className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-accent to-[#8B7BFF] text-[19px] font-semibold text-white shadow-pill">
            林
          </div>
          <div>
            <div className="text-[19px] font-semibold tracking-tight">林一</div>
            <div className="mt-1 flex items-center gap-1.5">
              <Badge tone="accent">普通用户</Badge>
              <span className="text-[10.5px] text-faint">
                {body.height}cm · 胸围 {body.chest}
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={() => navigate('/body')}
          className="grid h-9 w-9 place-items-center rounded-full bg-surface text-ink shadow-card"
          aria-label="编辑形象"
        >
          <ScanFace size={16} strokeWidth={1.8} />
        </button>
      </header>

      <div className="mt-4 grid grid-cols-3 gap-2 px-4">
        {[
          { label: '在档衣物', value: garments.length, unit: '件' },
          { label: '进行中订单', value: pending, unit: '单' },
          { label: '延长减碳', value: carbon.toFixed(1), unit: 'kg' },
        ].map((s) => (
          <div key={s.label} className="rounded-3xl bg-surface py-3.5 text-center shadow-card">
            <div className="tabular text-[21px] font-semibold leading-none">
              {s.value}
              <span className="ml-0.5 text-[10.5px] font-normal text-faint">{s.unit}</span>
            </div>
            <div className="mt-1.5 text-[10.5px] text-faint">{s.label}</div>
          </div>
        ))}
      </div>

      <Link to="/try-on" className="mx-4 mt-4 block">
        <div className="flex items-center gap-3 rounded-3xl bg-gradient-to-br from-[#6C5CE7] to-[#8B7BFF] px-5 py-4 text-white shadow-pill">
          <Sparkles size={20} strokeWidth={1.8} />
          <div className="flex-1">
            <div className="text-[14px] font-medium">进入 3D 试穿</div>
            <div className="mt-0.5 text-[11px] text-white/70">同一套骨骼驱动，换装即时预览</div>
          </div>
          <ChevronRight size={17} className="text-white/70" />
        </div>
      </Link>

      {GROUPS.map((group) => (
        <div key={group.title} className="mt-5 px-4">
          <SectionTitle title={group.title} />
          <Card padded={false} className="px-4">
            <div className="divide-y divide-line/70">
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <ListRow
                    key={item.to}
                    icon={<Icon size={17} strokeWidth={1.8} />}
                    title={item.label}
                    desc={item.desc}
                    onClick={() => navigate(item.to)}
                    className="py-3.5"
                    right={
                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.to === '/orders' && pending > 0 && (
                          <Badge tone="danger">{pending}</Badge>
                        )}
                        <ChevronRight size={15} className="text-faint" />
                      </div>
                    }
                  />
                )
              })}
            </div>
          </Card>
        </div>
      ))}

      {/* 公益捐赠 */}
      <div className="mt-5 px-4">
        <SectionTitle title="公益捐赠" desc="让闲置衣物找到需要的人" />
        <Card padded={false} className="px-4">
          <div className="divide-y divide-line/70">
            {CHARITY_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <ListRow
                  key={item.id}
                  icon={<Icon size={17} strokeWidth={1.8} />}
                  title={item.label}
                  desc={item.desc}
                  onClick={() => {}}
                  className="py-3.5"
                  right={<ChevronRight size={15} className="text-faint" />}
                />
              )
            })}
          </div>
        </Card>
        <div className="mt-3 rounded-2xl bg-mint-soft/60 px-4 py-3 text-[11px] leading-relaxed text-mint/80">
          <HeartHandshake size={14} className="mb-0.5 mr-1 inline" />
          每件捐赠衣物都会生成电子证书，记录你的环保贡献。
        </div>
      </div>

      <div className="mt-6 flex items-center gap-2 px-5 text-[10.5px] text-faint">
        <CircleDot size={10} className="text-mint" />
        <span>AI 引擎</span>
        <span className="text-muted">{ai.label}</span>
        <span className="ml-auto">讯飞杯 · 本地演示</span>
      </div>
      <div className="mt-2 px-5 text-[10px] leading-relaxed text-faint">
        所有体型、衣物与订单数据保存在本地 IndexedDB，不会上传服务器。
      </div>
    </div>
  )
}
