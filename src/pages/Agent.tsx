import { useRef, useState } from 'react'
import { ArrowRight, Camera, Check, MapPin, Star, Truck } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentFlat } from '../components/GarmentFlat'
import { Badge, Button, Card, Field, SectionTitle, inputCls } from '../components/ui'
import { STATUS_LABEL } from '../types'
import { fileToCompressedDataUrl } from '../lib/image'
import { cn, dateTime, money, uid } from '../lib/utils'

export default function Agent() {
  const agents = useStore((s) => s.agents)
  const activeAgentId = useStore((s) => s.activeAgentId)
  const setActiveAgent = useStore((s) => s.setActiveAgent)
  const orders = useStore((s) => s.orders)
  const garments = useStore((s) => s.garments)
  const advanceOrder = useStore((s) => s.advanceOrder)
  const assignAgent = useStore((s) => s.assignAgent)
  const addCareEvent = useStore((s) => s.addCareEvent)

  const agent = agents.find((a) => a.id === activeAgentId)!
  const tasks = orders.filter(
    (o) => o.agentId === agent.id && !['done', 'cancelled'].includes(o.status),
  )
  const nearby = orders.filter((o) => o.status === 'pending' && !o.agentId)

  const [photo, setPhoto] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [verified, setVerified] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function onFile(file: File) {
    const data = await fileToCompressedDataUrl(file, 720)
    setPhoto(data)
  }

  function verify(orderId: string) {
    const order = orders.find((o) => o.id === orderId)
    if (!order) return
    order.garmentIds.forEach((gid) => {
      addCareEvent(gid, {
        id: uid('c'),
        at: new Date().toISOString(),
        kind: 'inspect',
        note: note.trim() || '代理取件核验：外观、污渍、破损已拍照留档',
        by: agent.name,
      })
    })
    setVerified(orderId)
    setNote('')
    setPhoto(null)
  }

  return (
    <div className="space-y-5 px-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-line bg-surface p-1">
          {agents.map((a) => (
            <button
              key={a.id}
              onClick={() => setActiveAgent(a.id)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-[12px] transition-colors',
                activeAgentId === a.id ? 'bg-ink text-white' : 'text-muted hover:text-ink',
              )}
            >
              {a.name}
            </button>
          ))}
        </div>
        <Badge tone={agent.online ? 'accent' : 'neutral'}>
          {agent.online ? '接单中' : '休息中'}
        </Badge>
      </div>

      <div className="grid gap-5">
        <Card>
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div
                className="grid h-12 w-12 place-items-center rounded-full text-[15px] font-medium text-white"
                style={{ background: `hsl(${agent.avatarHue} 32% 38%)` }}
              >
                {agent.name.slice(0, 1)}
              </div>
              <div>
                <div className="text-[15px] font-medium">{agent.name}</div>
                <div className="mt-0.5 text-[11.5px] text-faint">{agent.campus}</div>
              </div>
            </div>
            <div className="text-right">
              <div className="flex items-center justify-end gap-1 text-[13px] font-medium">
                <Star size={13} className="fill-warn text-warn" /> {agent.rating}
              </div>
              <div className="mt-0.5 text-[10.5px] text-faint">累计 {agent.ordersDone} 单</div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              ['服务半径', `${agent.zoneRadiusKm} km`],
              ['待处理', `${tasks.length} 单`],
              ['本月收入', money(tasks.reduce((s, o) => s + o.price * 0.35, 0))],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-paper px-3 py-2">
                <div className="text-[10px] text-faint">{k}</div>
                <div className="tabular mt-0.5 text-[13px] font-medium">{v}</div>
              </div>
            ))}
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center gap-1.5 text-[11.5px] font-medium">
              <MapPin size={12} /> 服务围栏
            </div>
            <div className="relative overflow-hidden rounded-xl border border-line bg-[#F1EEF9]">
              <svg viewBox="0 0 400 180" className="block w-full">
                <defs>
                  <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
                    <path d="M20 0H0V20" fill="none" stroke="#E4DFF0" strokeWidth="1" />
                  </pattern>
                </defs>
                <rect width="400" height="180" fill="url(#grid)" />
                <rect x="30" y="24" width="90" height="52" rx="4" fill="#E7E2F3" />
                <rect x="140" y="20" width="60" height="70" rx="4" fill="#DDD6EE" />
                <rect x="250" y="30" width="110" height="46" rx="4" fill="#E7E2F3" />
                <rect x="46" y="108" width="120" height="48" rx="4" fill="#DDD6EE" />
                <rect x="200" y="106" width="150" height="52" rx="4" fill="#E7E2F3" />
                <circle
                  cx={agent.zoneCenter[0] * 400}
                  cy={agent.zoneCenter[1] * 180}
                  r={agent.zoneRadiusKm * 42}
                  fill="#6C5CE7"
                  fillOpacity="0.1"
                  stroke="#6C5CE7"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
                <circle cx={agent.zoneCenter[0] * 400} cy={agent.zoneCenter[1] * 180} r="5" fill="#6C5CE7" />
                <circle cx={agent.zoneCenter[0] * 400} cy={agent.zoneCenter[1] * 180} r="10" fill="#6C5CE7" fillOpacity="0.18" />
              </svg>
              <div className="absolute bottom-2 left-3 text-[10px] text-muted">
                仅围栏内用户可见上门服务
              </div>
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <SectionTitle title="我的任务" desc="取件、核验、送件，每一步都写回衣物档案" />
            <div className="space-y-2">
              {tasks.map((o) => {
                const items = garments.filter((g) => o.garmentIds.includes(g.id))
                return (
                  <div key={o.id} className="rounded-xl border border-line p-3">
                    <div className="flex items-center justify-between">
                      <span className="tabular text-[11px] text-faint">{o.code}</span>
                      <Badge tone="accent">{STATUS_LABEL[o.status]}</Badge>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      {items.map((g) => (
                        <div key={g.id} className="flex h-11 w-9 items-center justify-center rounded bg-studio/60">
                          <GarmentFlat spec={g.spec} size={26} />
                        </div>
                      ))}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11.5px]">{o.address}</div>
                        <div className="text-[10px] text-faint">{o.pickupWindow}</div>
                      </div>
                      <span className="tabular text-[12px]">{money(o.price)}</span>
                    </div>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" variant="outline" className="flex-1" onClick={() => advanceOrder(o.id)}>
                        <ArrowRight size={12} /> 推进
                      </Button>
                    </div>
                  </div>
                )
              })}
              {tasks.length === 0 && (
                <div className="rounded-xl border border-dashed border-line py-8 text-center text-[11.5px] text-faint">
                  暂无进行中的任务
                </div>
              )}
            </div>
          </Card>

          <Card>
            <SectionTitle title="附近新单" desc="点击接单后即进入你的任务列表" />
            <div className="space-y-2">
              {nearby.map((o) => (
                <div key={o.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
                  <Truck size={14} className="text-muted" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11.5px]">{o.address}</div>
                    <div className="text-[10px] text-faint">
                      {o.garmentIds.length} 件 · {dateTime(o.createdAt)}
                    </div>
                  </div>
                  <Button size="sm" onClick={() => assignAgent(o.id, agent.id)}>
                    接单
                  </Button>
                </div>
              ))}
              {nearby.length === 0 && (
                <div className="py-6 text-center text-[11.5px] text-faint">附近暂无待接订单</div>
              )}
            </div>
          </Card>
        </div>
      </div>

      <Card>
        <SectionTitle title="实物核验" desc="拍照留档后写入衣物孪生档案，用户端实时可见" />
        <div className="grid gap-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onFile(f)
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="flex h-[140px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line text-muted transition-colors hover:border-ink/30 hover:text-ink"
          >
            {photo ? (
              <img src={photo} alt="核验照" className="h-full w-full rounded-xl object-cover" />
            ) : (
              <>
                <Camera size={18} />
                <span className="text-[11.5px]">上传核验照</span>
              </>
            )}
          </button>

          <div className="flex flex-col gap-3">
            <Field label="核验备注">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例如：前襟污渍 3cm，袖口轻微起球"
                className={inputCls}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              {tasks.slice(0, 3).map((o) => (
                <Button
                  key={o.id}
                  size="sm"
                  variant={verified === o.id ? 'outline' : 'primary'}
                  icon={verified === o.id ? <Check size={12} /> : undefined}
                  onClick={() => verify(o.id)}
                >
                  {verified === o.id ? '已同步' : `核验 ${o.code.slice(-4)}`}
                </Button>
              ))}
              {tasks.length === 0 && <span className="text-[11.5px] text-faint">先接一单再核验</span>}
            </div>
          </div>
        </div>
      </Card>
    </div>
  )
}
