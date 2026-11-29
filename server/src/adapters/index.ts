import type { SiteMeta } from '../types.js';
import type { SiteAdapter } from './base.js';
import {
  ipinfoAdapter,
  ipNetCoffeeAdapter,
  ippureAdapter,
  ipSbAdapter,
  ping0Adapter,
  scamalyticsAdapter,
} from './phase1Adapters.js';
import {
  bgpHeAdapter,
  cleanipAdapter,
  ip2locationAdapter,
  ipApiComAdapter,
  ipfinalAdapter,
  ipkkAdapter,
  ipleakAdapter,
  ipQualityScoreAdapter,
} from './phase2Adapters.js';

/** 全部 14 个已完成适配的站点（偶数 2×7 对称矩阵） */
export const implementedAdapters: SiteAdapter[] = [
  ipNetCoffeeAdapter,
  ipinfoAdapter,
  ping0Adapter,
  scamalyticsAdapter,
  ippureAdapter,
  ipSbAdapter,
  ipleakAdapter,
  ipQualityScoreAdapter,
  ip2locationAdapter,
  bgpHeAdapter,
  ipApiComAdapter,
  ipfinalAdapter,
  cleanipAdapter,
  ipkkAdapter,
];

const adapterMap = new Map<string, SiteAdapter>(
  implementedAdapters.map((adapter) => [adapter.meta.id, adapter]),
);

/** 返回全部 14 个站点的元数据清单 */
export function getAllSitesMeta(): SiteMeta[] {
  return implementedAdapters.map((a) => a.meta);
}

/** 按站点 ID 获取已实现的适配器 */
export function getAdapterById(id: string): SiteAdapter | undefined {
  return adapterMap.get(id);
}
