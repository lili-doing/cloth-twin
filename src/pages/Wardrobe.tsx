import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { useStore } from '../store/useStore'
import { GarmentCard } from '../components/GarmentCard'
import { PageHeader } from '../components/Shell'
import { Button, Empty, Tabs, inputCls } from '../components/ui'
import { layerOf } from '../types'
import { money } from '../lib/utils'

type Filter = 'all' | 'top' | 'bottom'

export default function Wardrobe() {
  const garments = useStore((s) => s.garments)
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

  const list = useMemo(() => {
    return garments
      .filter((g) => {
        if (filter === 'top') return layerOf(g.category) === 'top' || layerOf(g.category) === 'outer' || layerOf(g.category) === 'onepiece'
        if (filter === 'bottom') return layerOf(g.category) === 'bottom'
        return true
      })
      .filter((g) => {
        if (!q.trim()) return true
        const key = `${g.name}${g.brand}${g.tagCode}`.toLowerCase()
        return key.includes(q.trim().toLowerCase())
      })
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
  }, [garments, filter, q])

  const totalValue = garments.reduce((s, g) => s + g.price, 0)
  const needCare = garments.filter((g) => g.healthScore < 80).length

  return (
    <div className="pb-6">
      <PageHeader
        title="我的衣橱"
        desc={`${garments.length} 件 · 资产 ${money(totalValue)} · ${needCare} 件待护理`}
        back={false}
        right={
          <Link to="/wardrobe/new">
            <Button size="sm" icon={<Plus size={14} />}>
              拍照建档
            </Button>
          </Link>
        }
      />

      <div className="px-4">
        <div className="relative">
          <Search size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索名称、品牌或标签码"
            className={`${inputCls} h-11 rounded-full border-0 pl-10 shadow-card`}
          />
        </div>

        <div className="mt-3 flex items-center justify-between">
          <Tabs
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `全部 ${garments.length}` },
              { value: 'top', label: '上衣' },
              { value: 'bottom', label: '下装' },
            ]}
          />
          <Link
            to="/wardrobe/new"
            className="flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1.5 text-[11.5px] font-medium text-accent"
          >
            <Plus size={13} /> 扫码绑定
          </Link>
        </div>

        {list.length === 0 ? (
          <div className="mt-4">
            <Empty
              title="没有匹配的衣物"
              desc="换一个筛选条件，或者拍一张照片建立第一件衣物的数字孪生档案。"
              action={
                <Link to="/wardrobe/new">
                  <Button size="sm">去建档</Button>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="mt-3.5 grid grid-cols-2 gap-3">
            {list.map((g) => (
              <GarmentCard key={g.id} garment={g} />
            ))}
          </div>
        )}

        <div className="mt-4 rounded-3xl bg-studio/70 px-4 py-3.5 text-[10.5px] leading-relaxed text-muted">
          每件衣物存的是<strong className="font-medium text-ink">参数化定义</strong>（约 1KB），
          不是网格文件；3D 模型在打开时按当前体型实时生成。标签码可用于实物绑定，扫码即达档案。
        </div>
      </div>
    </div>
  )
}
