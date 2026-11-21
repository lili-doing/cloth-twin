import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  CircleAlert,
  Plus,
  Shirt,
  Sparkles,
  Tag,
  WashingMachine,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { TwinCanvas } from '../components/TwinCanvas'
import { GarmentGlbViewer } from '../components/GarmentGlbViewer'
import { PhotoMeshViewer } from '../components/PhotoMeshViewer'
import { Timeline } from '../components/Timeline'
import { Badge, Button, Card, Empty, Field, HealthRing, SectionTitle, inputCls } from '../components/ui'
import { CATEGORY_LABEL, MATERIAL_LABEL, PATTERN_LABEL, layerOf, type IssueKind } from '../types'
import { dateTime, daysAgo, hemLandmark, isSameDay, money, uid } from '../lib/utils'

const ISSUE_LABEL: Record<IssueKind, string> = {
  stain: '污渍',
  wear: '磨损',
  tear: '破损',
  fade: '褪色',
  loose: '松动',
}

export default function GarmentDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const garment = useStore((s) => s.garments.find((g) => g.id === id))
  const body = useStore((s) => s.body)
  const addIssue = useStore((s) => s.addIssue)
  const updateGarment = useStore((s) => s.updateGarment)
  const wearGarment = useStore((s) => s.wearGarment)

  const [showIssue, setShowIssue] = useState(false)
  const [issue, setIssue] = useState<{ kind: IssueKind; region: string; severity: 1 | 2 | 3 }>({
    kind: 'stain',
    region: '',
    severity: 1,
  })

  if (!garment) {
    return (
      <div className="p-6">
        <Empty title="衣物不存在" desc="它可能已被删除。" action={<Link to="/wardrobe"><Button size="sm">返回橱窗</Button></Link>} />
      </div>
    )
  }

  const spec = garment.spec
  const wornToday =
    !!garment.lastWornAt && isSameDay(new Date(garment.lastWornAt), new Date())
  const isBottom = layerOf(spec.category) === 'bottom'
  const fit = isBottom ? spec.waist - body.waist : spec.chest - body.chest
  // 展示模型优先级：displayModel 显式指定 > 有 modelUrl 用 AI > 有 photoMeshPhotos 用伪 3D > 参数化
  const prefer = garment.displayModel
  const useAi = prefer === 'aiGlb' || (!prefer && garment.modelUrl)
  const usePhotoMesh = prefer === 'photoMesh' || (!prefer && !garment.modelUrl && garment.photoMeshPhotos)
  const useParametric = prefer === 'parametric' || (!prefer && !garment.modelUrl && !garment.photoMeshPhotos)

  function submitIssue() {
    if (!issue.region.trim()) return
    addIssue(garment!.id, {
      id: uid('i'),
      kind: issue.kind,
      region: issue.region.trim(),
      severity: issue.severity,
      note: `${ISSUE_LABEL[issue.kind]} · ${issue.region.trim()}`,
      at: new Date().toISOString(),
    })
    setShowIssue(false)
    setIssue({ kind: 'stain', region: '', severity: 1 })
  }

  return (
    <div className="flex flex-col pb-6">
      <div className="stage relative h-[320px] overflow-hidden">
        <div className="stage-watermark">TWIN</div>
        {useAi && garment.modelUrl ? (
          <GarmentGlbViewer url={garment.modelUrl} className="canvas-host relative z-10 h-full w-full" />
        ) : usePhotoMesh && garment.photoMeshPhotos ? (
          <PhotoMeshViewer
            photoUrl={garment.photoMeshPhotos.front}
            backPhotoUrl={garment.photoMeshPhotos.back}
            className="canvas-host relative z-10 h-full w-full"
          />
        ) : (
          <TwinCanvas
            body={body}
            garments={[{
              ...spec,
              /** 路径 B：如果 garment 有平铺照，尝试用它替换程序化贴图 */
              photoTextureUrl: garment.photoMeshPhotos?.front ?? garment.photos?.[0],
              backTextureUrl: garment.photoMeshPhotos?.back ?? null,
            }]}
            pose="a"
            zoom={1.2}
            className="canvas-host relative z-10"
          />
        )}
        <div className="absolute left-4 top-4 z-20 flex flex-col items-start gap-2">
          <button
            onClick={() => navigate(-1)}
            className="flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 text-[11.5px] text-ink backdrop-blur-md"
          >
            <ArrowLeft size={13} /> 返回
          </button>
          <Badge tone="ink">参数化孪生模型</Badge>
        </div>
        <div className="pointer-events-none absolute inset-x-4 bottom-3 z-20 flex flex-wrap gap-1.5">
          {[
            ['衣长', `${spec.length} cm`],
            ['下摆落点', hemLandmark(spec, body)],
            ['胸围', `${spec.chest} cm`],
            ['松量', `${spec.ease} cm`],
            ['与身体差', `${fit >= 0 ? '+' : ''}${fit} cm`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-full bg-white/80 px-2.5 py-1 backdrop-blur-md">
              <span className="text-[10px] text-faint">{k} </span>
              <span className="tabular text-[11px]">{v}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-medium tracking-tight">{garment.name}</h2>
            <div className="mt-1 text-[12px] text-muted">
              {garment.brand} · {garment.sizeLabel} · {CATEGORY_LABEL[garment.category]}
            </div>
          </div>
          <HealthRing score={garment.healthScore} size={54} />
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge>{MATERIAL_LABEL[spec.material]}</Badge>
          <Badge>{PATTERN_LABEL[spec.pattern]}</Badge>
          <Badge>{garment.washCount} 次洗护</Badge>
          <Badge>{garment.wearCount} 次穿着</Badge>
          <Badge tone="neutral">{garment.tagCode}</Badge>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" icon={<WashingMachine size={13} />} onClick={() => navigate(`/care/quote?g=${garment.id}`)}>
            洗护
          </Button>
          <Button
            size="sm"
            variant="outline"
            icon={<Tag size={13} />}
            onClick={() =>
              navigate(garment.listedForResale ? '/circle?tab=market' : `/publish?g=${garment.id}`)
            }
          >
            {garment.listedForResale ? '在集市' : '挂橱窗'}
          </Button>
          <Button size="sm" variant="outline" icon={<Sparkles size={13} />} onClick={() => { useStore.getState().setTryOn([garment.id]); navigate('/try-on') }}>
            试穿
          </Button>
          {/* 单件打卡：穿着次数 +1、健康分 -2，一天只记一次 */}
          <Button
            size="sm"
            variant={wornToday ? 'soft' : 'outline'}
            icon={wornToday ? <Check size={13} /> : <Shirt size={13} />}
            onClick={() => wearGarment(garment.id)}
            disabled={wornToday}
          >
            {wornToday ? '今天已穿' : '今天穿了'}
          </Button>
        </div>

        <div className="my-6 h-px bg-line" />

        <SectionTitle
          title="瑕疵与状态"
          desc={`购入 ${daysAgo(garment.purchasedAt)} 天 · 健康分按瑕疵等级扣减`}
          action={
            <Button variant="ghost" size="sm" icon={<Plus size={13} />} onClick={() => setShowIssue((v) => !v)}>
              记录
            </Button>
          }
        />

        {showIssue && (
          <Card className="mb-3 bg-paper">
            <div className="grid grid-cols-2 gap-3">
              <Field label="类型">
                <select
                  value={issue.kind}
                  onChange={(e) => setIssue((i) => ({ ...i, kind: e.target.value as IssueKind }))}
                  className={inputCls}
                >
                  {(Object.keys(ISSUE_LABEL) as IssueKind[]).map((k) => (
                    <option key={k} value={k}>
                      {ISSUE_LABEL[k]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="部位">
                <input
                  value={issue.region}
                  onChange={(e) => setIssue((i) => ({ ...i, region: e.target.value }))}
                  placeholder="如：左袖口"
                  className={inputCls}
                />
              </Field>
              <div className="col-span-2">
                <Field label={`严重程度 ${issue.severity} 级`}>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    value={issue.severity}
                    onChange={(e) => setIssue((i) => ({ ...i, severity: Number(e.target.value) as 1 | 2 | 3 }))}
                  />
                </Field>
              </div>
            </div>
            <Button size="sm" className="mt-3 w-full" onClick={submitIssue}>
              写入档案
            </Button>
          </Card>
        )}

        {garment.issues.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-3 text-[12px] text-accent">
            <BadgeCheck size={15} /> 当前无明显瑕疵，成色良好
          </div>
        ) : (
          <div className="space-y-2">
            {garment.issues.map((i) => (
              <div key={i.id} className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
                <CircleAlert
                  size={14}
                  className={i.severity >= 2 ? 'mt-0.5 text-danger' : 'mt-0.5 text-warn'}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[12px]">
                    {ISSUE_LABEL[i.kind]} · {i.region}
                    <span className="ml-2 text-[10.5px] text-faint">{i.severity} 级</span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-faint">{dateTime(i.at)}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="my-6 h-px bg-line" />

        <SectionTitle title="档案时间线" desc="每一次洗护、质检、修补都留痕" />
        <Timeline
          items={garment.careLog.map((c) => ({
            at: c.at,
            title:
              c.kind === 'wash'
                ? '洗护完成'
                : c.kind === 'inspect'
                  ? '状态质检'
                  : c.kind === 'repair'
                    ? '修补'
                    : c.kind === 'transfer'
                      ? '流转'
                      : '穿着记录',
            note: c.note,
            by: c.by,
            tone: c.kind === 'inspect' ? 'accent' : 'default',
          }))}
        />

        <div className="mt-6 rounded-xl bg-paper p-4">
          <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-medium">
            <Shirt size={13} /> 数字资产信息
          </div>
          <div className="space-y-1.5 text-[11px] text-muted">
            <div className="flex justify-between">
              <span className="text-faint">购入价</span>
              <span className="tabular">{money(garment.price)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">单次穿着成本</span>
              <span className="tabular">{money(garment.price / Math.max(1, garment.wearCount))}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-faint">建档时间</span>
              <span className="tabular">{dateTime(garment.createdAt)}</span>
            </div>
          </div>
        </div>

        {/*
         * 卖衣服只有一条路：从衣橱挂出去。
         * 挂出去的衣服带着这份档案的版型参数、穿着次数和健康分，
         * 买家在集市里才能点「试穿」直接上身——这是别家二手平台给不了的。
         * 快捷入口就是上面那排按钮里的「挂橱窗」，这里只补一句状态。
         */}
        {garment.listedForResale && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl bg-accent-soft px-4 py-3">
            <Badge tone="accent">已在集市挂售</Badge>
            <Link to="/circle?tab=market" className="ml-auto text-[11px] font-medium text-accent">
              去集市看看 →
            </Link>
          </div>
        )}

        <button
          onClick={() => {
            if (confirm('确认移出数字橱窗？档案将从本地删除。')) {
              useStore.getState().removeGarment(garment.id)
              navigate('/wardrobe')
            }
          }}
          className="mt-6 text-[11px] text-faint hover:text-danger"
        >
          删除这份档案
        </button>
      </div>
    </div>
  )
}
