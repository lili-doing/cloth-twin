import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { idbStorage } from '../lib/db'
import { uid } from '../lib/utils'
import { DEFAULT_BODY, seedAgents, seedGarments, seedOrders, seedOutfits } from '../data/seed'
import { FREE_LISTINGS, type FreeListing } from '../data/freeListings'
import { BASE_BOTTOM_ID, BASE_TOP_ID } from '../three/basewear'
import type {
  Agent,
  BodyParams,
  CareEvent,
  Garment,
  GarmentIssue,
  GarmentSpec,
  Order,
  OrderStatus,
  Outfit,
  ServiceKind,
} from '../types'

const FLOW: OrderStatus[] = ['pending', 'accepted', 'picked', 'processing', 'ready', 'delivering', 'done']

/** 购物车里的一件商品。有档案的带 spec，没档案的只有占位图形 */
export interface CartItem {
  id: string
  name: string
  brand: string
  price: number
  qty: number
  spec?: GarmentSpec
  glyph?: string
  tone?: string
  /** 有档案才能试穿，结算页要据此显示 */
  tryable: boolean
}

export interface Address {
  name: string
  phone: string
  region: string
  detail: string
}

const DEFAULT_ADDRESS: Address = {
  name: '张君涵',
  phone: '138****6021',
  region: '河南省 郑州市 中原区',
  detail: '莲花街 100 号 河南工业大学 嵩山路校区 6 号楼 302',
}

/**
 * 默认穿在身上的是基础贴身服饰（白短袖/白背心 + 黑短裤）。
 * 它们是衣橱里的普通衣物，可以脱下；脱光之后只剩内衣，不会露出裸身。
 */
const BASE_WORN = [BASE_TOP_ID, BASE_BOTTOM_ID]

interface NewOrderInput {
  service: ServiceKind
  garmentIds: string[]
  address: string
  note: string
  price: number
  pickupWindow: string
  method?: string
}

/**
 * 公益捐赠记录。
 *
 * 只存在本地：真正上门取件、机构对接是线下的事，App 只负责把"我捐过什么"
 * 记下来，让「捐赠记录」页有真东西可看，而不是一个永远空的壳子。
 */
export interface DonationRecord {
  id: string
  at: string
  orgId: string
  orgName: string
  garmentIds: string[]
  garmentNames: string[]
  status: 'pending' | 'picked' | 'done'
}

interface AppState {
  ready: boolean
  body: BodyParams
  garments: Garment[]
  orders: Order[]
  agents: Agent[]
  outfits: Outfit[]
  tryOnIds: string[]
  activeAgentId: string
  /** 集市里自由发布的闲置（没有档案、不能试穿的那些） */
  freeListings: FreeListing[]
  /** 购物车 */
  cart: CartItem[]
  /** 收货地址，结算时确认 */
  address: Address
  /** 集市里「试穿+」勾选中的商品 id，进试穿页时带过去 */
  marketPick: string[]
  /** 公益捐赠记录 */
  donations: DonationRecord[]

  setReady: (v: boolean) => void
  updateBody: (patch: Partial<BodyParams>) => void
  resetBody: () => void

  addGarment: (g: Garment) => void
  updateGarment: (id: string, patch: Partial<Garment>) => void
  addIssue: (garmentId: string, issue: GarmentIssue) => void
  addCareEvent: (garmentId: string, event: CareEvent) => void
  removeGarment: (id: string) => void

  setTryOn: (ids: string[]) => void
  toggleTryOn: (id: string) => void

  createOrder: (input: NewOrderInput) => Order
  advanceOrder: (id: string) => void
  assignAgent: (orderId: string, agentId: string) => void
  setActiveAgent: (id: string) => void

  addOutfit: (o: Outfit) => void
  addFreeListing: (f: FreeListing) => void

  addToCart: (item: Omit<CartItem, 'qty'>, qty?: number) => void
  removeFromCart: (id: string) => void
  setCartQty: (id: string, qty: number) => void
  clearCart: () => void
  setAddress: (a: Address) => void

  setMarketPick: (ids: string[]) => void
  toggleMarketPick: (id: string) => void

  addDonation: (d: Omit<DonationRecord, 'id' | 'at' | 'status'>) => DonationRecord

  resetAll: () => void
}

const healthFromIssues = (issues: GarmentIssue[], base = 100) =>
  Math.max(20, Math.round(base - issues.reduce((s, i) => s + i.severity * 8, 0)))

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      ready: false,
      body: DEFAULT_BODY,
      garments: seedGarments(),
      orders: seedOrders(),
      agents: seedAgents(),
      outfits: seedOutfits(),
      tryOnIds: BASE_WORN,
      activeAgentId: 'a_lin',
      freeListings: FREE_LISTINGS,
      cart: [],
      address: DEFAULT_ADDRESS,
      marketPick: [],
      donations: [],

      setReady: (v) => set({ ready: v }),
      updateBody: (patch) => set((s) => ({ body: { ...s.body, ...patch } })),
      resetBody: () => set({ body: DEFAULT_BODY }),

      addGarment: (g) => set((s) => ({ garments: [g, ...s.garments] })),
      updateGarment: (id, patch) =>
        set((s) => ({
          garments: s.garments.map((g) => (g.id === id ? { ...g, ...patch } : g)),
        })),
      addIssue: (garmentId, issue) =>
        set((s) => ({
          garments: s.garments.map((g) => {
            if (g.id !== garmentId) return g
            const issues = [issue, ...g.issues]
            return { ...g, issues, healthScore: healthFromIssues(issues, 100) }
          }),
        })),
      addCareEvent: (garmentId, event) =>
        set((s) => ({
          garments: s.garments.map((g) =>
            g.id === garmentId ? { ...g, careLog: [event, ...g.careLog] } : g,
          ),
        })),
      removeGarment: (id) =>
        set((s) => ({ garments: s.garments.filter((g) => g.id !== id) })),

      setTryOn: (ids) => set({ tryOnIds: ids }),
      toggleTryOn: (id) =>
        set((s) => ({
          tryOnIds: s.tryOnIds.includes(id)
            ? s.tryOnIds.filter((x) => x !== id)
            : [...s.tryOnIds, id],
        })),

      createOrder: (input) => {
        const order: Order = {
          id: uid('o'),
          code: `CT${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${Math.floor(Math.random() * 9000 + 1000)}`,
          service: input.service,
          garmentIds: input.garmentIds,
          agentId: null,
          status: 'pending',
          price: input.price,
          address: input.address,
          note: input.note,
          createdAt: new Date().toISOString(),
          pickupWindow: input.pickupWindow,
          method: input.method,
          stops: [
            {
              at: new Date().toISOString(),
              status: 'pending',
              note: '订单已创建，等待附近代理接单',
              by: '系统',
            },
          ],
        }
        set((s) => ({ orders: [order, ...s.orders] }))
        return order
      },

      advanceOrder: (id) => {
        const state = get()
        const order = state.orders.find((o) => o.id === id)
        if (!order) return
        const idx = FLOW.indexOf(order.status)
        if (idx < 0 || idx >= FLOW.length - 1) return
        const next = FLOW[idx + 1]
        const noteMap: Record<OrderStatus, string> = {
          pending: '订单已创建',
          accepted: '代理已接单',
          picked: '已取件，实物核验通过',
          processing: '进入洗护流程',
          ready: '洗护完成，等待送回',
          delivering: '配送中',
          done: '已完成，衣物档案已同步更新',
          cancelled: '订单已取消',
        }
        const agent = state.agents.find((a) => a.id === (order.agentId ?? state.activeAgentId))
        set({
          orders: state.orders.map((o) =>
            o.id === id
              ? {
                  ...o,
                  status: next,
                  agentId: o.agentId ?? agent?.id ?? null,
                  stops: [
                    ...o.stops,
                    {
                      at: new Date().toISOString(),
                      status: next,
                      note: noteMap[next],
                      by: agent?.name ?? '系统',
                    },
                  ],
                }
              : o,
          ),
        })
        if (next === 'done') {
          set((s) => ({
            garments: s.garments.map((g) =>
              order.garmentIds.includes(g.id)
                ? {
                    ...g,
                    washCount: order.service === 'wash' ? g.washCount + 1 : g.washCount,
                    healthScore: Math.min(100, g.healthScore + (order.service === 'repair' ? 12 : 4)),
                    careLog: [
                      {
                        id: uid('c'),
                        at: new Date().toISOString(),
                        kind: order.service === 'repair' ? 'repair' : 'wash',
                        note: `${order.service === 'repair' ? '修补' : '洗护'}完成，健康分已更新`,
                        by: agent?.name ?? '系统',
                      },
                      ...g.careLog,
                    ],
                  }
                : g,
            ),
          }))
        }
      },

      assignAgent: (orderId, agentId) =>
        set((s) => ({
          orders: s.orders.map((o) => (o.id === orderId ? { ...o, agentId } : o)),
        })),

      setActiveAgent: (id) => set({ activeAgentId: id }),
      addOutfit: (o) => set((s) => ({ outfits: [o, ...s.outfits] })),

      addFreeListing: (f) => set((s) => ({ freeListings: [f, ...s.freeListings] })),

      addToCart: (item, qty = 1) =>
        set((s) => {
          const hit = s.cart.find((c) => c.id === item.id)
          if (hit) {
            return {
              cart: s.cart.map((c) => (c.id === item.id ? { ...c, qty: c.qty + qty } : c)),
            }
          }
          return { cart: [{ ...item, qty }, ...s.cart] }
        }),
      removeFromCart: (id) => set((s) => ({ cart: s.cart.filter((c) => c.id !== id) })),
      setCartQty: (id, qty) =>
        set((s) => ({
          cart:
            qty <= 0
              ? s.cart.filter((c) => c.id !== id)
              : s.cart.map((c) => (c.id === id ? { ...c, qty } : c)),
        })),
      clearCart: () => set({ cart: [] }),
      setAddress: (a) => set({ address: a }),

      setMarketPick: (ids) => set({ marketPick: ids }),
      toggleMarketPick: (id) =>
        set((s) => ({
          marketPick: s.marketPick.includes(id)
            ? s.marketPick.filter((x) => x !== id)
            : [...s.marketPick, id],
        })),

      addDonation: (input) => {
        const rec: DonationRecord = {
          ...input,
          id: uid(),
          at: new Date().toISOString(),
          status: 'pending',
        }
        set((s) => ({ donations: [rec, ...s.donations] }))
        return rec
      },

      resetAll: () =>
        set({
          body: DEFAULT_BODY,
          garments: seedGarments(),
          orders: seedOrders(),
          agents: seedAgents(),
          outfits: seedOutfits(),
          tryOnIds: BASE_WORN,
          activeAgentId: 'a_lin',
          freeListings: FREE_LISTINGS,
          cart: [],
          address: DEFAULT_ADDRESS,
          marketPick: [],
        }),
    }),
    {
      name: 'clothtwin-v1',
      version: 7,
      storage: createJSONStorage(() => idbStorage),
      // v2：新增连衣裙/外套品类，把对应种子衣物合并进已有档案（按 id 查重）
      // v3：引入分层渲染，基础贴身服饰成为可穿脱的衣橱条目，老档案补上
      // v4：新增毛衣品类与男女装种子库（风衣/冲锋衣/西装等），按 id 查重合并
      // v5：种子衣物补充写实封面照，仅在该衣物还没有照片时回填
      // v6：预置两件挂售中的衣物，让「我的橱窗」一打开就不是空的
      migrate: (persisted, version) => {
        if (!persisted || typeof persisted !== 'object') return persisted
        let next = persisted as Partial<Pick<AppState, 'garments' | 'tryOnIds'>>
        if (version < 2) {
          const have = new Set((next.garments ?? []).map((g) => g.id))
          const added = seedGarments().filter((g) => !have.has(g.id))
          next = { ...next, garments: [...(next.garments ?? []), ...added] }
        }
        if (version < 3) {
          const ids = next.tryOnIds ?? []
          const missing = BASE_WORN.filter((id) => !ids.includes(id))
          next = { ...next, tryOnIds: [...ids, ...missing] }
        }
        if (version < 4) {
          const have = new Set((next.garments ?? []).map((g) => g.id))
          const added = seedGarments().filter((g) => !have.has(g.id))
          next = { ...next, garments: [...(next.garments ?? []), ...added] }
        }
        if (version < 5) {
          const covers = new Map(seedGarments().map((g) => [g.id, g.photos]))
          next = {
            ...next,
            garments: (next.garments ?? []).map((g) =>
              g.photos.length === 0 && covers.has(g.id)
                ? { ...g, photos: covers.get(g.id) ?? [] }
                : g,
            ),
          }
        }
        if (version < 6) {
          // 只补「还没挂过」的两件：用户自己下架过的不该被强行重新上架
          const listed = new Map(
            seedGarments()
              .filter((g) => g.listedForResale)
              .map((g) => [g.id, g.resalePrice]),
          )
          next = {
            ...next,
            garments: (next.garments ?? []).map((g) =>
              listed.has(g.id) && g.resalePrice === undefined
                ? { ...g, listedForResale: true, resalePrice: listed.get(g.id) }
                : g,
            ),
          }
        }
        if (version < 7) {
          // v7：新增 3 件用户实拍衣物（含本地 GLB 模型）。对已存在的同 id 副本用种子版本覆盖，
          // 确保全员名称/品类一致，且模型路径指向本地文件（不会因腾讯云临时 URL 过期而失效）
          const v7Ids = new Set(['g_zqmbc5pak9z', 'g_iryv9do3amw', 'g_phtlo9awxr3'])
          const seedMap = new Map(seedGarments().filter((g) => v7Ids.has(g.id)).map((g) => [g.id, g]))
          const list = (next.garments ?? []).map((g) => (v7Ids.has(g.id) ? seedMap.get(g.id) ?? g : g))
          const have = new Set(list.map((g) => g.id))
          const missing = seedGarments().filter((g) => v7Ids.has(g.id) && !have.has(g.id))
          next = { ...next, garments: [...list, ...missing] }
        }
        return next
      },
      partialize: (s) => ({
        body: s.body,
        garments: s.garments,
        orders: s.orders,
        agents: s.agents,
        outfits: s.outfits,
        tryOnIds: s.tryOnIds,
        activeAgentId: s.activeAgentId,
        // 集市里自由发布的闲置，不存的话刷新就没了
        freeListings: s.freeListings,
        // 购物车和地址要留住，刷新后还能接着结算
        cart: s.cart,
        address: s.address,
        // 捐赠记录是用户自己产生的东西，丢了等于白捐
        donations: s.donations,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setReady(true)
      },
    },
  ),
)

// IndexedDB 不可用时也要放行渲染
setTimeout(() => {
  if (!useStore.getState().ready) useStore.getState().setReady(true)
}, 400)
