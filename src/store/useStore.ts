import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { idbStorage } from '../lib/db'
import { isSameDay, uid } from '../lib/utils'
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
  /**
   * 孤品：集市里的二手一件只有一件，不能加数量。
   * 商城的品牌一手货才是可多件的。
   */
  unique?: boolean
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

/**
 * 购物订单。
 *
 * 和洗护订单（Order）是两件事：洗护是「把衣服交给平台」，购物是「把衣服买回来」。
 * 之前结算页只建档、不落单，买完在「我的 → 订单」里找不到这一笔，
 * 「试穿 → 买 → 洗护 → 卖」这条链就断在「买」和「洗护」之间。
 */
export interface PurchaseItem {
  id: string
  name: string
  brand: string
  price: number
  qty: number
  spec?: GarmentSpec
}

export interface PurchaseOrder {
  id: string
  code: string
  items: PurchaseItem[]
  total: number
  address: string
  createdAt: string
  status: 'paid' | 'shipping' | 'done'
}

/**
 * 常穿尺码档案。
 *
 * 试穿间靠体型参数算松量，但「买哪一件」这件事还是要一个 M/L 的答案：
 * 集市详情要提示"你常穿 M，这件也是 M"、结算建档要带出默认码、
 * 发布闲置要预填。这些地方各问一遍，用户就得填四遍。
 * 按穿着层级存四档——外套普遍比上衣大一码，用一个数字反而错。
 */
export interface SizeProfile {
  top: string
  bottom: string
  onepiece: string
  outer: string
}

/**
 * 洗护完成后的服务评价。
 *
 * 挂在订单上而不是衣物上：同一件衣服洗三次，该有三次评价，
 * 而且评价说的是「这一次的取送与工艺」，不是这件衣服好不好。
 */
export interface CareRating {
  stars: number
  text: string
  at: string
}

const DEFAULT_SIZE_PROFILE: SizeProfile = {
  top: 'M',
  bottom: 'M',
  onepiece: 'M',
  outer: 'L',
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
  /** 购物订单 */
  purchases: PurchaseOrder[]
  /**
   * 集市里已经卖掉的商品 id。
   *
   * SECONDHAND 是静态数据，不改它；买过之后记在这里，
   * 列表、详情、试穿清单都按这个集合过滤——否则同一件能被买第二次。
   */
  soldIds: string[]
  /** 心愿单：集市里点过心的商品 id，和「试穿清单」是两回事 */
  favorites: string[]
  /**
   * 商城心愿单：一手商品 id（目录里是 p1/p2…，自己挂的全新转让用 garment id）。
   *
   * 和集市的 favorites 分开存，不合并。原因是两边列表各自按自己的 id 过滤：
   * 合成一个数组的话，商城里收的 p1 会算进集市的「心愿单（N）」，但集市
   * 筛不出这件商品，数字和列表对不上。分开存，各自独立，互不干扰。
   */
  shopFavorites: string[]
  /** 常穿尺码，试穿/结算/发布时自动带出 */
  sizeProfile: SizeProfile
  /** 洗护订单评价：orderId → 评分 */
  careRatings: Record<string, CareRating>

  setReady: (v: boolean) => void
  updateBody: (patch: Partial<BodyParams>) => void
  resetBody: () => void

  addGarment: (g: Garment) => void
  updateGarment: (id: string, patch: Partial<Garment>) => void
  /** 单件打卡「今天穿了」：穿着次数 +1、健康分 -2、写一条护理日志 */
  wearGarment: (id: string) => void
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

  /** 结算成功：落一笔购物订单 */
  createPurchase: (input: Omit<PurchaseOrder, 'id' | 'code' | 'createdAt' | 'status'>) => PurchaseOrder
  /** 集市商品售出：记下来，列表和详情都不再展示，试穿清单同步剔除 */
  markSold: (ids: string[]) => void

  /** 心愿单：先记着，等降价或等想清楚，和「试穿清单」的语义分开 */
  toggleFavorite: (id: string) => void
  /** 商城心愿单：一手商品「先收着，等打折或等想清楚」 */
  toggleShopFavorite: (id: string) => void
  setSizeProfile: (patch: Partial<SizeProfile>) => void
  /** 洗护完成后的评价，一个订单只能评一次（再评就覆盖） */
  rateCare: (orderId: string, stars: number, text: string) => void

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
      purchases: [],
      soldIds: [],
      favorites: [],
      shopFavorites: [],
      sizeProfile: DEFAULT_SIZE_PROFILE,
      careRatings: {},

      setReady: (v) => set({ ready: v }),
      updateBody: (patch) => set((s) => ({ body: { ...s.body, ...patch } })),
      resetBody: () => set({ body: DEFAULT_BODY }),

      addGarment: (g) => set((s) => ({ garments: [g, ...s.garments] })),
      updateGarment: (id, patch) =>
        set((s) => ({
          garments: s.garments.map((g) => (g.id === id ? { ...g, ...patch } : g)),
        })),
      wearGarment: (id) =>
        set((s) => ({
          garments: s.garments.map((g) => {
            if (g.id !== id) return g
            const now = new Date()
            // 一天只记一次：换两身衣服不等于穿了两次，也防手抖连点把数据刷爆
            if (g.lastWornAt && isSameDay(new Date(g.lastWornAt), now)) return g
            return {
              ...g,
              wearCount: g.wearCount + 1,
              lastWornAt: now.toISOString(),
              /*
               * 每穿一次掉 2 分，30 分保底。
               * 这跟 addIssue 那套「按瑕疵严重度反推」不是同一套算法——
               * 穿着是自然损耗，不该把用户填的瑕疵记录算丢，
               * 所以这里是减，不是重算。洗护完成会把分补回来，形成闭环。
               */
              healthScore: Math.max(30, g.healthScore - 2),
              careLog: [
                {
                  id: uid('c'),
                  at: now.toISOString(),
                  kind: 'wear' as const,
                  note: '今天穿了这一件',
                  by: '我',
                },
                ...g.careLog,
              ],
            }
          }),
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
                    /*
                     * 「洗完归位」：洗过就是干净的，健康分至少回到 96，
                     * 这样它才会从衣橱的「该洗了」里消失、重新变成可穿状态。
                     * 之前只 +4，一件 62 分的衣服洗完才 66，仍然挂在「该洗了」下面，
                     * 用户会觉得"我明明洗了它怎么还说脏"。
                     * 修补不能凭空把分补满（破损是结构问题），所以走 +12。
                     */
                    healthScore:
                      order.service === 'repair'
                        ? Math.min(100, g.healthScore + 12)
                        : Math.min(100, Math.max(g.healthScore + 4, 96)),
                    careLog: [
                      {
                        id: uid('c'),
                        at: new Date().toISOString(),
                        kind: order.service === 'repair' ? 'repair' : 'wash',
                        note: `${order.service === 'repair' ? '修补' : '洗护'}完成，已归位可穿，健康分已更新`,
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
            // 孤品（集市二手）加过就加过了，数量只能是一
            if (hit.unique) return s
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

      createPurchase: (input) => {
        const order: PurchaseOrder = {
          ...input,
          id: uid('po'),
          code: `CTB${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${Math.floor(
            Math.random() * 9000 + 1000,
          )}`,
          createdAt: new Date().toISOString(),
          status: 'paid',
        }
        set((s) => ({ purchases: [order, ...s.purchases] }))
        return order
      },

      markSold: (ids) =>
        set((s) => ({
          soldIds: Array.from(new Set([...s.soldIds, ...ids])),
          // 卖掉的商品不该还躺在试穿清单里，否则浮条数字和试穿间件数对不上
          marketPick: s.marketPick.filter((x) => !ids.includes(x)),
          // 心愿单同理：卖掉了就别再提示「降价了」
          favorites: s.favorites.filter((x) => !ids.includes(x)),
        })),

      toggleFavorite: (id) =>
        set((s) => ({
          favorites: s.favorites.includes(id)
            ? s.favorites.filter((x) => x !== id)
            : [...s.favorites, id],
        })),
      toggleShopFavorite: (id) =>
        set((s) => ({
          shopFavorites: s.shopFavorites.includes(id)
            ? s.shopFavorites.filter((x) => x !== id)
            : [...s.shopFavorites, id],
        })),
      setSizeProfile: (patch) =>
        set((s) => ({ sizeProfile: { ...s.sizeProfile, ...patch } })),

      rateCare: (orderId, stars, text) =>
        set((s) => ({
          careRatings: {
            ...s.careRatings,
            [orderId]: {
              stars: Math.max(1, Math.min(5, Math.round(stars))),
              text: text.trim(),
              at: new Date().toISOString(),
            },
          },
        })),

      /*
       * 圈子那几个状态没走 zustand，是用 usePersistentState 直接写 localStorage 的。
       * 只重置 store 的话，点赞、加入的圈子、自己发的帖子、聊天记录全都会留下来，
       * 「重置演示数据」就变成了半个重置——演示前清场最容易被这个坑到。
       */
      resetAll: () => {
        if (typeof window !== 'undefined') {
          for (const k of [
            'ct_circle_liked',
            'ct_circle_joined',
            'ct_circle_extra',
            'ct_circle_msgs',
            'ct_circle_convs',
          ]) {
            try {
              window.localStorage.removeItem(k)
            } catch {
              /* 隐私模式下 localStorage 可能不可写，重置本身不该因此失败 */
            }
          }
        }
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
          purchases: [],
          soldIds: [],
          favorites: [],
          shopFavorites: [],
          sizeProfile: DEFAULT_SIZE_PROFILE,
          careRatings: {},
        })
      },
    }),
    {
      name: 'clothtwin-v1',
      version: 12,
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
        if (version < 8) {
          // v8：给「法式碎花茶歇裙」补一条在售记录。
          // 原来挂售的两件都进了交易流程（见 data/secondhand.ts 的 TRADES），
          // 「我的橱窗」和回收页的「在售」会同时归零，所以留一件真正在挂牌的。
          // 判据同 v6：resalePrice 有值说明用户自己动过价或下过架，不再强行上架。
          next = {
            ...next,
            garments: (next.garments ?? []).map((g) => {
              if (g.id === 'g_dress_floral' && g.resalePrice === undefined && !g.listedForResale) {
                return {
                  ...g,
                  listedForResale: true,
                  listingKind: 'used' as const,
                  listedAt: new Date(Date.now() - 12 * 86400_000).toISOString(),
                  resalePrice: 168,
                }
              }
              // v6 只补了 listedForResale 和 resalePrice，漏了 listedAt。
              // 没有 listedAt 的挂牌在 myTrades() 和 dormantListings() 里都会被跳过，
              // 表现就是「显示在售、但交易台账和挂太久检测都看不见它」。
              if (g.listedForResale && !g.listedAt) {
                return { ...g, listedAt: new Date(Date.now() - 45 * 86400_000).toISOString() }
              }
              return g
            }),
          }
        }
        if (version < 10) {
          /*
           * v9/v10：白 T 的档案参数写错了。
           *
           * 它的封面照是一件合身的标准款圆领 T（胸围 96 上下、下摆落在裤腰上沿），
           * 但 spec 写的是胸围 106 / 衣长 68，等于一件宽松长版，3D 上身像罩衫，
           * 和照片根本不是一件衣服。v9 先收到 60，实测下摆还压着裤腰，v10 定在 52。
           * 两个版本合并成一个分支，没跟上 v9 的浏览器也能一次补齐。
           *
           * 同时把种子衣物的标价整体下调到学生区间：原来 34 件资产 ¥22,708，
           * 平均一件 668，一进衣橱就像在看奢牌。价格只在种子里改是没用的——
           * 老用户的 IndexedDB 里存着旧价，所以按 id 同步一遍。
           * 不在种子里的衣物（用户自己买的、集市淘的）保持原价不动。
           */
          const seedMap = new Map(seedGarments().map((g) => [g.id, g]))
          next = {
            ...next,
            garments: (next.garments ?? []).map((g) => {
              const s = seedMap.get(g.id)
              if (!s) return g
              return g.id === 'g_tee_white'
                ? { ...g, price: s.price, spec: s.spec }
                : { ...g, price: s.price }
            }),
          }
        }
        if (version < 12) {
          // v11/v12：茶歇裙（g_dress_floral）的设计字段以种子为准。
          //
          // 这条裙子的存档是「加碎花、V 领、修身腰之前」建的，spec 里根本没有
          // pattern / collar / details，3D 里就渲染成一条素色圆领裙 —— 碎花、
          // 尖 V、棕色皮腰带全都看不到。注意 v11 曾用 `s.pattern === 'floral'`
          // 做判据，而老存档恰恰缺 pattern，等于永远不触发，必须按 id 判断。
          //
          // 只合并「设计」字段（底色 / 图案 / 领型 / 细节），尺码与穿着记录
          // （chest / waist / length / wearCount / careLog…）保留用户现状。
          const seedDress = seedGarments().find((g) => g.id === 'g_dress_floral')
          if (seedDress) {
            const d = seedDress.spec
            next = {
              ...next,
              garments: (next.garments ?? []).map((g) =>
                g.id === 'g_dress_floral'
                  ? {
                      ...g,
                      spec: {
                        ...g.spec,
                        color: d.color,
                        pattern: d.pattern,
                        patternScale: d.patternScale,
                        collar: d.collar,
                        details: { ...g.spec.details, ...d.details },
                      },
                    }
                  : g,
              ),
            }
          }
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
        // 试穿清单同理：在商城/集市勾了三件，一刷新就清空太难受了
        marketPick: s.marketPick,
        // 购物车和地址要留住，刷新后还能接着结算
        cart: s.cart,
        address: s.address,
        // 购物订单和「已售出」的商品，丢了会出现买过的衣服又回到集市
        purchases: s.purchases,
        soldIds: s.soldIds,
        // 捐赠记录是用户自己产生的东西，丢了等于白捐
        donations: s.donations,
        // 心愿单和常穿尺码：一次填好、到处带出，刷新丢了就白填
        favorites: s.favorites,
        shopFavorites: s.shopFavorites,
        sizeProfile: s.sizeProfile,
        careRatings: s.careRatings,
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
