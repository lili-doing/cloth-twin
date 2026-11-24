import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronRight,
  Receipt,
  Scissors,
  ShieldCheck,
  Sparkles,
  Truck,
  WashingMachine,
  Wind,
} from 'lucide-react'
import {
  CARE_SERVICES,
  PICKUP_FEE,
  WASH_METHODS,
  WASH_METHOD_META,
  careEstimate,
  carePlans,
  recommendedMethod,
  type CareService,
  type WashMethod,
} from '../data/care'

const SERVICE_ICON: Record<CareService, typeof WashingMachine> = {
  wash: WashingMachine,
  care: Wind,
  repair: Scissors,
}

const SERVICE_DETAIL: Record<
  CareService,
  {
    tag: string
    tint: string
    accent: string
    bullets: string[]
    methods: WashMethod[]
  }
> = {
  wash: {
    tag: '最常下单',
    tint: '#E8F4FF',
    accent: '#3B7DD8',
    bullets: ['常规清洗、烘干整理、折叠送回', '洗后回写衣物档案，状态可追溯', '适合日常棉麻、化纤与基础款'],
    methods: ['machine', 'hand', 'spot'],
  },
  care: {
    tag: '进阶养护',
    tint: '#FFF4E6',
    accent: '#FF6A00',
    bullets: ['去球、上光、定型、防蛀处理', '换季收纳前恢复版型与手感', '适合羊毛、针织、西装等娇贵面料'],
    methods: ['hand', 'dry', 'special'],
  },
  repair: {
    tag: '专业修补',
    tint: '#F0E6FF',
    accent: '#7B4FDB',
    bullets: ['开线、掉扣、破洞织补、改短', '师傅核验后确认修复方案与报价', '适合有局部瑕疵但还想继续穿的衣物'],
    methods: ['spot', 'special'],
  },
}

/**
 * 服务说明页（洗护服务大厅的下钻页）。
 *
 * 大厅已经把价目摘要和「立即预约」放在首屏，这里只负责讲透：
 * 每类服务具体做什么、适用哪些工艺、下单后怎么走。
 * 每张服务卡都带 ?service= 直接进估价流程并预选该服务。
 */
export default function CareServices() {
  const navigate = useNavigate()

  const priceOf = (service: CareService) =>
    careEstimate({
      category: 'tee',
      material: 'cotton',
      service,
      method: recommendedMethod('cotton'),
      condition: 'p95',
      size: 'M',
      severity: 0,
    })

  return (
    <div className="min-h-full bg-paper pb-24">
      {/* ---- 闲鱼式页头 ---- */}
      <div className="flex items-center gap-3 bg-surface px-4 pb-3 pt-4">
        <button
          onClick={() => navigate('/care')}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-ink"
          aria-label="返回洗护首页"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold tracking-tight text-ink">服务介绍</h1>
          <p className="truncate text-[10.5px] text-faint">按件计价 · 先估价 · 再下单</p>
        </div>
        <button
          onClick={() => navigate('/deals?tab=care')}
          className="flex shrink-0 items-center gap-1 rounded-full bg-[#FF6A00] px-2.5 py-1.5 text-[10.5px] font-medium text-white"
        >
          <Receipt size={11} />
          我的订单
        </button>
      </div>

      {/* ---- 顶部黄色主视觉 ---- */}
      <div className="px-4 pt-4">
        <div className="rounded-3xl bg-gradient-to-br from-[#FFE600] to-[#FFC400] p-4 text-[#17151F] shadow-float">
          <div className="flex items-center gap-1.5 text-[11px] font-medium">
            <Sparkles size={13} />
            ClothTwin 洗护
          </div>
          <h2 className="mt-2 text-[20px] font-semibold leading-snug tracking-tight">
            三类服务，先估好价再洗
          </h2>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#17151F]/75">
            拍照识别面料，AI 给出三档固定价；选好方案后提交洗护订单，全程跟进到送回。
          </p>
          <button
            onClick={() => navigate('/care/quote')}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#17151F] px-3.5 py-2 text-[11.5px] font-medium text-white active:scale-95"
          >
            <Camera size={13} />
            直接拍照估价
            <ArrowRight size={12} />
          </button>
        </div>
      </div>

      {/* ---- 服务列表 ---- */}
      <section className="mt-5 px-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">选一类服务</h2>
            <p className="mt-0.5 text-[10.5px] text-faint">示例价：T 恤 / 棉 / M 码 / 九五新，含取送</p>
          </div>
          <span className="shrink-0 text-[10px] text-faint">共 3 类</span>
        </div>

        <div className="mt-3 space-y-3">
          {CARE_SERVICES.map((s) => {
            const detail = SERVICE_DETAIL[s.key]
            const Icon = SERVICE_ICON[s.key]
            const price = priceOf(s.key)
            /* 起价取三档里的基础档，和估价页第一档是同一个数 */
            const from = carePlans(price)[0].price
            return (
              <div
                key={s.key}
                className="overflow-hidden rounded-3xl bg-surface shadow-card"
              >
                <div className="flex items-start gap-3 px-4 pt-4">
                  <span
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl"
                    style={{ background: detail.tint }}
                  >
                    <Icon size={22} style={{ color: detail.accent }} strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-[15px] font-semibold tracking-tight text-ink">{s.label}</h3>
                      <span
                        className="rounded-full px-2 py-0.5 text-[9.5px] font-medium"
                        style={{ background: detail.tint, color: detail.accent }}
                      >
                        {detail.tag}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">{s.desc}</p>
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 px-4">
                  {detail.bullets.map((b) => (
                    <div key={b} className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted">
                      <Check size={11} className="mt-0.5 shrink-0 text-mint" />
                      <span>{b}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 px-4">
                  {detail.methods.map((m) => (
                    <span
                      key={m}
                      className="rounded-full bg-paper px-2.5 py-1 text-[9.5px] text-muted"
                    >
                      {WASH_METHOD_META[m].label}
                    </span>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between gap-3 border-t border-line/70 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1 text-[#FF6A00]">
                      <span className="text-[10px] font-medium">¥</span>
                      <span className="tabular-nums text-[19px] font-semibold leading-none">{from}</span>
                      <span className="text-[10px] text-faint">起</span>
                    </div>
                    <div className="mt-1 truncate text-[9.5px] text-faint">
                      三档方案，价格固定 · 含取送 ¥{PICKUP_FEE}
                    </div>
                  </div>
                  <button
                    onClick={() => navigate(`/care/quote?service=${s.key}`)}
                    className="flex shrink-0 items-center gap-0.5 rounded-full bg-ink px-3 py-2 text-[11px] font-medium text-white active:scale-95"
                  >
                    去估价 <ChevronRight size={12} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ---- 统一流程 ---- */}
      <section className="mt-5 px-4">
        <h2 className="text-[15px] font-semibold tracking-tight text-ink">下单后怎么走</h2>
        <div className="mt-2.5 rounded-3xl bg-surface px-4 py-4 shadow-card">
          <div className="flex items-center justify-between gap-1">
            {[
              { t: '拍照识别', d: '识别面料' },
              { t: 'AI 估价', d: '定三档价' },
              { t: '上门取件', d: '附近接单' },
              { t: '洗后归档', d: '记录回写' },
            ].map((f, i) => (
              <div key={f.t} className="flex min-w-0 flex-1 items-center">
                <div className="text-center">
                  <span className="mx-auto grid h-6 w-6 place-items-center rounded-full bg-ink text-[9.5px] font-medium text-white">
                    {i + 1}
                  </span>
                  <div className="mt-1.5 whitespace-nowrap text-[10px] font-medium text-ink">{f.t}</div>
                  <div className="whitespace-nowrap text-[8.5px] text-faint">{f.d}</div>
                </div>
                {i < 3 && <ChevronRight size={11} className="mx-auto shrink-0 text-faint" />}
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-start gap-1.5 border-t border-line/70 pt-3 text-[10px] leading-relaxed text-muted">
            <ShieldCheck size={12} className="mt-0.5 shrink-0 text-mint" />
            洗护师接单后先做实物核验；面料或瑕疵与识别不符会重新报价，确认后才开始处理。
          </div>
        </div>
      </section>

      {/* ---- 工艺与计价说明 ---- */}
      <section className="mt-5 px-4">
        <div className="rounded-3xl bg-studio/70 px-4 py-4">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
            <Truck size={13} className="text-accent" />
            计价与工艺
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
            价格由品类、面料、服务类型、工艺、成色与瑕疵共同决定；每单固定含上门取送与分拣消毒。
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {WASH_METHODS.map((m) => (
              <span
                key={m.key}
                className="rounded-full bg-surface px-2.5 py-1 text-[9.5px] text-muted shadow-card"
              >
                {m.label} · {m.desc}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ---- 底部兜底入口 ---- */}
      <div className="mt-5 px-4">
        <button
          onClick={() => navigate('/care/quote')}
          className="flex w-full items-center gap-3 rounded-3xl bg-surface px-4 py-3.5 text-left shadow-card active:scale-[0.99]"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#FFE600] text-[#17151F]">
            <Camera size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-ink">还不确定选哪类？</span>
            <span className="mt-0.5 block truncate text-[10px] text-faint">拍照让 AI 判断面料、瑕疵并给出估价</span>
          </span>
          <ArrowRight size={15} className="shrink-0 text-faint" />
        </button>
      </div>
    </div>
  )
}
