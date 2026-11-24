import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Building2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Gift,
  HeartHandshake,
  Layers,
  Receipt,
  Recycle,
  ScanFace,
  Settings,
  Truck,
  WashingMachine,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { Badge, Card, ListRow, SectionTitle } from '../components/ui'
import { ai } from '../services/ai'
import { buildCarbonLedger } from '../lib/carbon'
import { cn } from '../lib/utils'

/** 按业务线分组：洗护订单 vs 二手交易不再混在一串里，
 *  入口名称也和页面标题对齐，避免「订单管理」「二手转卖」这种含糊叫法。 */
const GROUPS = [
  {
    title: '洗护',
    items: [
      { to: '/care', label: '洗护服务', desc: '服务价目 · 拍照识别 → 估价下单', icon: WashingMachine },
    ],
  },
  {
    title: '闲置交易',
    items: [
      /*
       * 「卖闲置」原来指到 /shop?tab=sell，那个地址要先加载商城、再由商城
       * 转去 /publish——绕一层，还会闪一下商城页。直接指终点。
       *
       * 「我的订单」「我的交易」「平台回收」原来是三个并列入口，
       * 点进去都是列表、还得退出来才能看另一条线。现在合成「我的交易」一页四 tab：
       * 洗护 / 购物 / 挂售 / 交易——一个入口进得去，一条 tab 切得开。
       */
      { to: '/publish', label: '发布闲置', desc: '拍照、定价、挂到橱窗', icon: Recycle },
      /*
       * 「我的心愿单」入口已删。它指向的是带筛选参数的集市，点下去只是
       * 跳转、没有独立页面，也就没有可返回的层级；而集市分类行末尾本就有
       * 「♡ 心愿单」胶囊，两处入口做同一件事，留一个即可。
       */
      { to: '/deals', label: '我的交易', desc: '洗护、购物、挂售、成交都在这', icon: Receipt },
    ],
  },
  {
    /*
     * 原来叫「我的档案」，但里面三项是搭配、体型和衣橱——只有衣橱算档案。
     * 衣橱已经是一级 tab，这里删掉，剩下两项按实际内容命名。
     */
    title: '搭配与体型',
    items: [
      { to: '/outfits', label: '智能搭配', desc: '基于色彩与成色的推荐', icon: Layers },
      { to: '/body', label: '身体参数', desc: '体型、尺码与照片估算', icon: ScanFace },
    ],
  },
]

/** 运营端：普通用户用不到，默认收起，别占首屏 */
const OPERATOR_ITEMS = [
  { to: '/agent', label: '代理端', desc: '接单、核验与档案同步', icon: Truck },
  { to: '/admin', label: '后台管理', desc: '运营数据与订单治理', icon: Settings },
]

/** 公益捐赠入口 */
const CHARITY_ITEMS = [
  { to: '/charity/items', label: '可捐赠衣物', desc: '查看符合条件的闲置衣物', icon: HeartHandshake },
  { to: '/charity/records', label: '捐赠记录', desc: '我捐过什么、送到哪了', icon: Gift },
  { to: '/charity/orgs', label: '合作机构', desc: '山区 / 灾区 / 社区衣物回收点', icon: Building2 },
]

export default function Me() {
  const navigate = useNavigate()
  const [opsOpen, setOpsOpen] = useState(false)
  const [resetAsk, setResetAsk] = useState(false)
  const resetAll = useStore((s) => s.resetAll)
  const body = useStore((s) => s.body)
  const garments = useStore((s) => s.garments)
  const orders = useStore((s) => s.orders)
  const pending = orders.filter((o) => !['done', 'cancelled'].includes(o.status)).length
  const donations = useStore((s) => s.donations)
  // 和「碳足迹账单」页用同一份计算，避免两处口径对不上
  const ledger = useMemo(() => buildCarbonLedger(garments, donations), [garments, donations])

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
          { label: '在档衣物', value: String(garments.length), unit: '件' },
          { label: '进行中订单', value: String(pending), unit: '单' },
          { label: '累计减碳', value: ledger.total.toFixed(1), unit: 'kg', to: '/carbon' },
        ].map((s) => {
          const inner = (
            <>
              <div className="tabular text-[21px] font-semibold leading-none">
                {s.value}
                <span className="ml-0.5 text-[10.5px] font-normal text-faint">{s.unit}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-center gap-0.5 text-[10.5px] text-faint">
                {s.label}
                {s.to && <ChevronRight size={10} className="text-mint" />}
              </div>
            </>
          )
          return s.to ? (
            <button
              key={s.label}
              onClick={() => navigate(s.to!)}
              className="rounded-3xl bg-mint-soft py-3.5 text-center shadow-card active:scale-[0.98]"
            >
              {inner}
            </button>
          ) : (
            <div key={s.label} className="rounded-3xl bg-surface py-3.5 text-center shadow-card">
              {inner}
            </div>
          )
        })}
      </div>

      {/*
       * 原来这里有一整块「进入 3D 试穿」的紫色大按钮，指向 /try-on——
       * 而 /try-on 是个重定向，点了直接回首页。也就是说这块占着 88px、
       * 是「我的」页视觉重心，点下去什么都没发生。
       * 首页本来就是 3D 工作台，删掉这个假入口。
       */}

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
                        {item.to === '/deals' && pending > 0 && (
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
                  key={item.to}
                  icon={<Icon size={17} strokeWidth={1.8} />}
                  title={item.label}
                  desc={item.desc}
                  onClick={() => navigate(item.to)}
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

      {/* 运营端：普通用户用不到，默认收起，放在最后 */}
      <div className="mt-5 px-4">
        <button
          onClick={() => setOpsOpen((v) => !v)}
          className="flex w-full items-center justify-between px-1 py-2 text-left"
        >
          <span className="text-[12.5px] font-medium text-muted">运营端</span>
          <ChevronDown
            size={14}
            className={cn('text-faint transition-transform', opsOpen && 'rotate-180')}
          />
        </button>
        {opsOpen && (
          <Card padded={false} className="px-4">
            <div className="divide-y divide-line/70">
              {OPERATOR_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <ListRow
                    key={item.to}
                    icon={<Icon size={17} strokeWidth={1.8} />}
                    title={item.label}
                    desc={item.desc}
                    onClick={() => navigate(item.to)}
                    className="py-3.5"
                    right={<ChevronRight size={15} className="text-faint" />}
                  />
                )
              })}
            </div>
          </Card>
        )}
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

      {/*
       * 演示前的复位键。store 里一直有 resetAll，但没有任何入口——演示时
       * 手滑点出一堆订单、把衣服卖掉，就只能清浏览器数据重来。
       * 二次确认，避免误触把现场清空。
       */}
      <div className="mt-5 px-4">
        {resetAsk ? (
          <div className="rounded-2xl border border-danger/25 bg-danger/[0.06] px-4 py-3">
            <p className="text-[11.5px] leading-relaxed text-ink">
              会清空衣橱改动、订单、收藏、圈子动态与聊天记录，恢复到初始演示数据。确定吗？
            </p>
            <div className="mt-2.5 flex gap-2">
              <button
                onClick={() => setResetAsk(false)}
                className="h-9 flex-1 rounded-full bg-white text-[12px] font-medium text-muted"
              >
                再想想
              </button>
              <button
                onClick={() => {
                  resetAll()
                  setResetAsk(false)
                  // 圈子的状态不在 store 里，清完得重新挂载一次才能读到默认值
                  window.location.reload()
                }}
                className="h-9 flex-1 rounded-full bg-danger text-[12px] font-medium text-white"
              >
                清空并重置
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setResetAsk(true)}
            className="w-full rounded-full border border-line bg-surface py-2.5 text-[11.5px] text-muted active:scale-[0.99]"
          >
            重置演示数据
          </button>
        )}
      </div>
    </div>
  )
}
