import type { Garment } from '../types'

/**
 * 公益捐赠的合作机构。
 *
 * 静态数据：真实的机构名录要对接公益平台，这里先给一份可用的本地清单，
 * 让「合作机构」页有真内容，而不是一个空壳。
 */
export interface CharityOrg {
  id: string
  name: string
  kind: '山区' | '灾区' | '社区'
  city: string
  address: string
  hours: string
  accepts: string
}

export const CHARITY_ORGS: CharityOrg[] = [
  {
    id: 'org_haut',
    name: '河南工业大学爱心驿站',
    kind: '社区',
    city: '郑州',
    address: '高新区莲花街 100 号 · 学生活动中心 B 座 1 层',
    hours: '周一至周五 10:00–18:00',
    accepts: '四季衣物、鞋帽、床品',
  },
  {
    id: 'org_yijiu',
    name: '「衣旧情深」旧衣回收中心',
    kind: '社区',
    city: '郑州',
    address: '中原区嵩山路 78 号 · 社区服务中心旁',
    hours: '每日 9:00–17:30',
    accepts: '八成新以上衣物，需清洗干净',
  },
  {
    id: 'org_songxian',
    name: '嵩县山区衣物中转站',
    kind: '山区',
    city: '洛阳',
    address: '嵩县田湖镇 · 镇中心小学物资点',
    hours: '每月 1 日、15 日集中接收',
    accepts: '御寒衣物优先：棉服、羽绒、毛衣',
  },
  {
    id: 'org_redcross',
    name: '郑州市红十字会物资接收点',
    kind: '灾区',
    city: '郑州',
    address: '金水区花园路 26 号 · 物资仓库东门',
    hours: '每日 8:30–16:30',
    accepts: '全新或九成新衣物，需独立包装',
  },
]

export const ORG_BY_ID = new Map(CHARITY_ORGS.map((o) => [o.id, o]))

/**
 * 哪些衣物够格捐。
 *
 * 条件刻意保守：在售的不捐（已经答应卖给别人了）、穿过太少的说明还在穿、
 * 健康分太低的说明已经旧到不适合送人。基础层（白 T、黑短裤那种虚拟条目）不算。
 */
export function donatable(garments: Garment[]): Garment[] {
  return garments
    .filter((g) => !g.isBase && !g.listedForResale && g.wearCount >= 2 && g.healthScore >= 60)
    .sort((a, b) => b.wearCount - a.wearCount)
}

/** 捐赠状态的中文说法 */
export const DONATION_STATUS: Record<string, string> = {
  pending: '待取件',
  picked: '已取件',
  done: '已送达',
}
