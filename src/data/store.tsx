/**
 * استور مرکزی — React 19 + useSyncExternalStore
 * وضعیت تغییرناپذیر (immutable) است؛ هر تغییر یک snapshot تازه می‌سازد
 * و همه کامپوننت‌های مشترک دوباره رندر می‌شوند.
 *
 * ذخیره‌سازی: Supabase (جدول tf_records + tf_settings) با همگام‌سازی تفاضلی —
 * فقط رکوردهای تغییرکرده به سرور می‌روند.
 */
import { useSyncExternalStore } from 'react';
import * as J from '../lib/jalali';
import { setFaDigits } from '../lib/jalali';
import { blank, DEFAULT_PRODUCTS, DEFAULT_WAREHOUSES, seed, uid } from './seed';
import { CAT_MAP, GOODS_CATS } from './categories';
import {
  COLLECTIONS,
  assemble,
  deleteRecords,
  fetchAll,
  saveSettings,
  upsertRecord,
} from './remote';
import type {
  AlertItem,
  AppState,
  Batch,
  CategorySlice,
  CollectionKey,
  DailyRecord,
  Expense,
  ExpenseFilter,
  FlockStats,
  Formula,
  InventoryItem,
  Person,
  Product,
  Settlement,
  SettlementRow,
  SlaughterBatch,
  SlaughterCut,
  StockMove,
  TradeLot,
  TradeLotStatus,
  LotSaleRecord,
  Cheque,
  ChequeKind,
  ChequeStatus,
  Settings,
  Totals,
  Transaction,
  TxItem,
  TxSums,
} from './types';

/* ------------------------------ ابزار عددی ------------------------------ */
export function num(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let raw = String(v == null ? 0 : v);
  raw = J.toEn(raw);
  raw = raw.replace(/[/٫]/g, '.');
  const n = parseFloat(raw.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

const sum = <T,>(arr: T[], key?: keyof T): number =>
  arr.reduce((a, o) => a + (key ? num(o[key]) : num(o)), 0);

/* ------------------------------ نرمال‌سازی ------------------------------ */
function normalize(s: AppState): AppState {
  const cols: CollectionKey[] = [
    'expenses',
    'sales',
    'daily',
    'tasks',
    'vaccines',
    'batches',
    'contributions',
    'transactions',
    'payments',
    'stockMoves',
  ];
  const next = { ...s };
  for (const col of cols) {
    const list = ((next[col] ?? []) as unknown) as Array<Record<string, unknown>>;
    next[col] = list.map((o) => {
      if (typeof o.date === 'string' && o.date) {
        const n = J.norm(o.date);
        if (n) return { ...o, date: n };
      }
      return o;
    }) as never;
  }
  next.daily = (next.daily || []).map((d) => ({
    ...d,
    mortality: num(d.mortality),
    culled: num(d.culled),
    feedKg: num(d.feedKg),
    waterL: num(d.waterL),
    avgWeightG: num(d.avgWeightG),
    tempC: num(d.tempC),
    tempMinC: d.tempMinC != null ? num(d.tempMinC) : undefined,
    tempMaxC: d.tempMaxC != null ? num(d.tempMaxC) : undefined,
    humidityPct: d.humidityPct != null ? num(d.humidityPct) : undefined,
    lightHours: d.lightHours != null ? num(d.lightHours) : undefined,
    feedItemId: d.feedItemId || '',
    feedItemName: d.feedItemName || '',
    feedWarehouseId: d.feedWarehouseId || '',
    feedDeducted: !!d.feedDeducted,
    treatment: d.treatment || '',
    note: d.note || '',
  }));
  next.flocks = (next.flocks || []).map((f) => ({
    ...f,
    chickAge: num(f.chickAge),
    startDate: J.norm(f.startDate) || f.startDate,
    endDate: f.endDate ? J.norm(f.endDate) || f.endDate : '',
  }));
  next.inventory = (next.inventory || []).map((i) => ({
    ...i,
    code: i.code || '',
    active: i.active !== false,
    note: i.note || '',
    expiry: i.expiry || '',
    warehouseQuantities:
      i.warehouseQuantities && typeof i.warehouseQuantities === 'object'
        ? i.warehouseQuantities
        : {},
  }));
  next.transactions = (next.transactions || []).map((t) => ({ ...t, locked: !!t.locked }));
  next.payments = (next.payments || []).map((p) => ({
    ...p,
    flockId: p.flockId || '',
    locked: !!p.locked,
  }));
  next.accounts = (next.accounts || []).map((a) => ({
    ...a,
    kind: a.kind || 'صندوق مشترک',
    opening: num(a.opening),
    partnerId: a.partnerId || '',
    note: a.note || '',
    active: a.active !== false,
  }));
  next.contributions = (next.contributions || []).map((c) => ({
    ...c,
    flockId: c.flockId || '',
  }));
  next.transfers = (next.transfers || []).map((t) => ({
    ...t,
    flockId: t.flockId || '',
  }));
  next.flocks = (next.flocks || []).map((f) => ({
    ...f,
    shareMode: f.shareMode === 'percent' ? 'percent' : 'unit',
    shares: (f.shares || []).map((x) => ({
      partnerId: x.partnerId,
      units: num(x.units),
      percent: num(x.percent),
    })),
  }));
  next.persons = next.persons || [];
  next.transactions = next.transactions || [];
  next.payments = next.payments || [];
  next.stockMoves = (next.stockMoves || []).map((m) => ({
    ...m,
    warehouseId: m.warehouseId || '',
    warehouseName: m.warehouseName || '',
    sourceWarehouseId: m.sourceWarehouseId || '',
    targetWarehouseId: m.targetWarehouseId || '',
    batchNo: m.batchNo || '',
    invoiceNo: m.invoiceNo || '',
  }));
  next.products = (next.products || []).map((p) => ({
    ...p,
    code: p.code || '',
    name: String(p.name || '').trim(),
    category: String(p.category || 'عمومی').trim(),
    unit: String(p.unit || 'کیلوگرم').trim(),
    defaultPrice: num(p.defaultPrice),
    active: p.active !== false,
  }));
  next.halls = (next.halls || []).map((h) => ({
    ...h,
    code: h.code || '',
    name: String(h.name || '').trim(),
    farmName: String(h.farmName || '').trim(),
    lengthM: num(h.lengthM),
    widthM: num(h.widthM),
    areaM2: num(h.areaM2) || num(h.lengthM) * num(h.widthM),
    capacity: num(h.capacity),
    ventilationType: h.ventilationType || '',
    heatingType: h.heatingType || '',
    coolingType: h.coolingType || '',
    status: h.status || 'empty',
    lastDisinfectionDate: J.norm(h.lastDisinfectionDate) || h.lastDisinfectionDate || '',
    readyDate: J.norm(h.readyDate) || h.readyDate || '',
    notes: h.notes || '',
  }));
  if (!next.warehouses || next.warehouses.length === 0) {
    next.warehouses = DEFAULT_WAREHOUSES.map((w, idx) => ({
      id: `wh_auto_${idx + 1}`,
      createdAt: Date.now() + idx,
      code: w.code,
      name: w.name,
      type: w.type,
      manager: w.manager,
      temperature: w.temperature,
      active: w.active,
      notes: w.notes,
    }));
  }
  next.warehouses = (next.warehouses || []).map((w) => ({
    ...w,
    code: w.code || '',
    name: String(w.name || '').trim(),
    type: w.type || 'raw_feed',
    hallId: w.hallId || '',
    manager: String(w.manager || '').trim(),
    temperature: w.temperature != null ? num(w.temperature) : undefined,
    active: w.active !== false,
    notes: w.notes || '',
  }));
  next.partnershipUnits = (next.partnershipUnits || []).map((u) => ({
    ...u,
    code: u.code || '',
    title: String(u.title || '').trim(),
    scope: u.scope || 'flock',
    targetId: u.targetId || '',
    startDate: J.norm(u.startDate) || u.startDate || '',
    endDate: u.endDate ? J.norm(u.endDate) || u.endDate : '',
    shareMode: u.shareMode === 'percent' ? 'percent' : 'unit',
    status: u.status || 'active',
    shares: (u.shares || []).map((x) => ({
      partnerId: x.partnerId,
      percent: num(x.percent),
      units: num(x.units),
      initialCapital: num(x.initialCapital),
    })),
    notes: u.notes || '',
  }));
  next.slaughterBatches = (next.slaughterBatches || []).map((sb) => ({
    ...sb,
    code: sb.code || '',
    date: J.norm(sb.date) || sb.date || '',
    flockId: sb.flockId || '',
    hallId: sb.hallId || '',
    dispatchBirds: num(sb.dispatchBirds),
    originWeightKg: num(sb.originWeightKg),
    destWeightKg: num(sb.destWeightKg),
    doaCount: num(sb.doaCount),
    transportShrinkKg: num(sb.transportShrinkKg),
    transportShrinkPct: num(sb.transportShrinkPct),
    slaughterBirds: num(sb.slaughterBirds),
    carcassWeightKg: num(sb.carcassWeightKg),
    dressingYieldPct: num(sb.dressingYieldPct),
    slaughterFeePerBird: num(sb.slaughterFeePerBird),
    transportCost: num(sb.transportCost),
    packagingCost: num(sb.packagingCost),
    totalLiveCost: num(sb.totalLiveCost),
    totalSlaughterCost: num(sb.totalSlaughterCost),
    cuts: (sb.cuts || []).map((c) => ({
      name: String(c.name || '').trim(),
      weightKg: num(c.weightKg),
      marketPricePerKg: num(c.marketPricePerKg),
      costPerKg: num(c.costPerKg),
      totalCost: num(c.totalCost),
    })),
    targetWarehouseId: sb.targetWarehouseId || '',
    stockUpdated: !!sb.stockUpdated,
    notes: sb.notes || '',
  }));
  next.tradeLots = (next.tradeLots || []).map((tl) => ({
    ...tl,
    code: tl.code || '',
    productName: String(tl.productName || '').trim(),
    supplierName: tl.supplierName || '',
    supplierId: tl.supplierId || '',
    entryDate: J.norm(tl.entryDate) || tl.entryDate || '',
    productionDate: tl.productionDate ? J.norm(tl.productionDate) || tl.productionDate : '',
    expiryDate: J.norm(tl.expiryDate) || tl.expiryDate || '',
    warehouseId: tl.warehouseId || '',
    temperatureC: tl.temperatureC != null ? num(tl.temperatureC) : -18,
    initialWeightKg: num(tl.initialWeightKg),
    soldWeightKg: num(tl.soldWeightKg),
    buyPricePerKg: num(tl.buyPricePerKg),
    transportCost: num(tl.transportCost),
    storageCost: num(tl.storageCost),
    packagingCost: num(tl.packagingCost),
    effectiveCostPerKg: num(tl.effectiveCostPerKg),
    avgSellPricePerKg: num(tl.avgSellPricePerKg),
    sales: (tl.sales || []).map((s) => ({
      ...s,
      date: J.norm(s.date) || s.date || '',
      qtyKg: num(s.qtyKg),
      pricePerKg: num(s.pricePerKg),
      buyerName: s.buyerName || '',
      buyerId: s.buyerId || '',
      invoiceNo: s.invoiceNo || '',
      notes: s.notes || '',
    })),
    status: (tl.status || 'active') as TradeLotStatus,
    stockUpdated: !!tl.stockUpdated,
    notes: tl.notes || '',
  }));
  next.cheques = (next.cheques || []).map((c) => ({
    ...c,
    code: c.code || '',
    sayadNo: c.sayadNo || '',
    serialNo: c.serialNo || '',
    bankName: c.bankName || '',
    branchName: c.branchName || '',
    accountNo: c.accountNo || '',
    drawerName: c.drawerName || '',
    issueDate: J.norm(c.issueDate) || c.issueDate || '',
    dueDate: J.norm(c.dueDate) || c.dueDate || '',
    amount: num(c.amount),
    kind: (c.kind || 'in') as ChequeKind,
    personId: c.personId || '',
    personName: c.personName || '',
    accountId: c.accountId || '',
    status: (c.status || 'pending') as ChequeStatus,
    clearDate: c.clearDate ? J.norm(c.clearDate) || c.clearDate : '',
    destinationAccountId: c.destinationAccountId || '',
    passedToPersonId: c.passedToPersonId || '',
    passedToPersonName: c.passedToPersonName || '',
    passedDate: c.passedDate ? J.norm(c.passedDate) || c.passedDate : '',
    bounceReason: c.bounceReason || '',
    reconciled: !!c.reconciled,
    reconciledDate: c.reconciledDate ? J.norm(c.reconciledDate) || c.reconciledDate : '',
    transactionId: c.transactionId || '',
    notes: c.notes || '',
  }));
  next.settings = { ...blank().settings, ...(next.settings || {}) };
  return next;
}

/* ------------------------------ هسته استور ------------------------------ */
export type SyncStatus = 'loading' | 'ready' | 'error';

export interface SyncInfo {
  status: SyncStatus;
  error: string;
  userId: string | null;
  pending: number;
}

let state: AppState = blank();
let userId: string | null = null;
let synced: AppState = state;
let pending = 0;
let syncInfo: SyncInfo = { status: 'loading', error: '', userId: null, pending: 0 };

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function setSync(patch: Partial<SyncInfo>) {
  syncInfo = { ...syncInfo, ...patch };
  emit();
}

function fail(e: unknown) {
  setSync({ status: 'error', error: e instanceof Error ? e.message : String(e) });
}

function commit(next: AppState) {
  state = next;
  setFaDigits(next.settings.persianDigits !== false);
  emit();
  persist();
}

/** همگام‌سازی تفاضلی — فقط رکوردهای تغییرکرده به سرور می‌روند */
async function syncDiff(prev: AppState, next: AppState) {
  const jobs: Array<Promise<unknown>> = [];

  for (const col of COLLECTIONS) {
    const prevList = prev[col] as unknown as Array<Record<string, unknown>>;
    const nextList = next[col] as unknown as Array<Record<string, unknown>>;
    const prevMap = new Map(prevList.map((o) => [String(o.id), o]));
    const nextIds = new Set(nextList.map((o) => String(o.id)));

    // مقایسه مرجع: آبجکت‌های تغییرنکرده همان مرجع قبلی را دارند
    const changed = nextList.filter((o) => prevMap.get(String(o.id)) !== o);
    const removed = [...prevMap.keys()].filter((id) => !nextIds.has(id));

    if (changed.length) {
      jobs.push(Promise.all(changed.map((o) => upsertRecord(col, o))));
    }
    if (removed.length) jobs.push(deleteRecords(removed));
  }

  if (prev.settings !== next.settings && userId) {
    jobs.push(saveSettings(userId, next.settings));
  }

  await Promise.all(jobs);
}

function persist() {
  const prev = synced;
  synced = state;
  if (!userId) return;

  pending += 1;
  setSync({ pending });

  void syncDiff(prev, state)
    .then(() => {
      pending = Math.max(0, pending - 1);
      setSync({ pending, status: pending ? syncInfo.status : 'ready', error: '' });
    })
    .catch((e) => {
      pending = Math.max(0, pending - 1);
      fail(e);
    });
}

/** بارگذاری داده‌های کاربر از Supabase */
export async function hydrate(targetUserId: string) {
  userId = targetUserId;
  setSync({ userId: targetUserId, status: 'loading', error: '' });
  try {
    const { records, settings } = await fetchAll();
    const assembled = assemble(records, settings, blank().settings);
    const initialProds = (!assembled.products || (assembled.products as unknown[]).length === 0)
      ? DEFAULT_PRODUCTS.map((p) => ({ ...p, id: uid(), createdAt: Date.now() }))
      : [];
    // normalize: رکوردهای قدیمیِ بدون فیلدهای جدید (expiry، locked، shares، accountId)
    // را با مقادیر پیش‌فرض سالم می‌کند
    state = normalize({
      ...blank(),
      ...assembled,
      products: ((assembled.products as unknown[])?.length ? assembled.products : initialProds) as Product[],
      version: 2,
    });
    synced = state;
    setFaDigits(state.settings.persianDigits !== false);

    // بررسی و بازیابی خودکار موجودی انبارها از روی فاکتورهای خرید ثبت‌شده در معاملات
    const needsReconciliation = state.transactions.some(
      (t) =>
        t.type === 'purchase' &&
        t.items?.some((it) => {
          const name = String(it.name || '').trim();
          const item = state.inventory.find((i) => i.name.trim() === name);
          if (!item) return true;
          if (t.warehouseId && num(item.warehouseQuantities?.[t.warehouseId] || 0) <= 0) return true;
          return false;
        })
    );
    if (needsReconciliation) {
      actions.reconcilePurchasesWithInventory();
    }

    setSync({ status: 'ready', error: '' });
  } catch (e) {
    fail(e);
  }
}

/** خروج — پاک کردن وضعیت از حافظه */
export function detach() {
  userId = null;
  state = blank();
  synced = state;
  pending = 0;
  setSync({ userId: null, status: 'loading', error: '', pending: 0 });
}

/** بازفرست وضعیت به سرور به صورت ایمن (بدون حذف داده‌های سرور) */
export async function resync() {
  if (!userId) return;
  setSync({ status: 'loading', error: '' });
  try {
    for (const col of COLLECTIONS) {
      const rows = state[col] as unknown as Array<Record<string, unknown>>;
      if (rows.length) {
        await Promise.all(rows.map((r) => upsertRecord(col, r)));
      }
    }
    await saveSettings(userId, state.settings);
    synced = state;
    setSync({ status: 'ready', error: '' });
  } catch (e) {
    fail(e);
  }
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
const getSnapshot = () => state;
const getSyncSnapshot = () => syncInfo;

/** خواندن وضعیت در کامپوننت — با هر تغییر دوباره رندر می‌شود */
export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** وضعیت همگام‌سازی با Supabase */
export function useSyncInfo(): SyncInfo {
  return useSyncExternalStore(subscribe, getSyncSnapshot, getSyncSnapshot);
}

export function getState(): AppState {
  return state;
}

/* -------------------------------- اکشن‌ها -------------------------------- */
export const actions = {
  add<K extends CollectionKey>(col: K, obj: Omit<AppState[K][number], 'id' | 'createdAt'> & { id?: string }): void {
    const record = {
      ...obj,
      id: obj.id || uid(),
      createdAt: Date.now(),
    };
    commit({ ...state, [col]: [record, ...(state[col] as unknown[])] } as AppState);
  },

  addMany<K extends CollectionKey>(col: K, objs: AppState[K]): void {
    commit({ ...state, [col]: [...objs, ...(state[col] as unknown[])] } as AppState);
  },

  update<K extends CollectionKey>(col: K, id: string, patch: Partial<AppState[K][number]>): void {
    const list = state[col] as Array<{ id: string }>;
    commit({
      ...state,
      [col]: list.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    } as AppState);
  },

  remove<K extends CollectionKey>(col: K, id: string): void {
    const list = state[col] as Array<{ id: string }>;
    commit({ ...state, [col]: list.filter((o) => o.id !== id) } as AppState);
  },

  /** حذف گله همراه با رکوردها و اسناد اختصاصی مرتبط با آن گله بدون باقی‌ماندن داده معلق */
  removeFlock(id: string): void {
    const removedTxIds = new Set(state.transactions.filter((t) => t.flockId === id).map((t) => t.id));
    // برگرداندن اثر انبار معاملات همین گله در صورت وجود
    state.transactions
      .filter((t) => t.flockId === id)
      .forEach((t) => {
        const revDelta = txStockDelta(t, -1);
        if (Object.keys(revDelta).length > 0) {
          actions.adjustStock(revDelta, {
            date: t.date,
            reason: 'حذف گله و برگشت اسناد انبار مرتبط',
            refType: 'transaction',
            refId: t.code,
            warehouseId: t.warehouseId,
            warehouseName: t.warehouse,
          });
        }
      });

    commit({
      ...state,
      flocks: state.flocks.filter((f) => f.id !== id),
      daily: state.daily.filter((d) => d.flockId !== id),
      expenses: state.expenses.filter((e) => e.flockId !== id),
      transactions: state.transactions.filter((t) => t.flockId !== id),
      sales: state.sales.filter((sa) => sa.flockId !== id),
      vaccines: state.vaccines.filter((v) => v.flockId !== id),
      tasks: state.tasks.filter((tk) => tk.flockId !== id),
      contributions: state.contributions.filter((c) => c.flockId !== id),
      transfers: state.transfers.filter((tr) => tr.flockId !== id),
      payments: state.payments.filter(
        (p) => p.flockId !== id && (!p.transactionId || !removedTxIds.has(p.transactionId)),
      ),
      partnershipUnits: (state.partnershipUnits || []).filter(
        (u) => !(u.scope === 'flock' && u.targetId === id),
      ),
    });
  },

  /**
   * تغییر موجودی انبار بر اساس نام کالا (مثبت = ورود، منفی = خروج)
   * هر تغییر یک سطر در دفتر حرکات انبار (کاردکس) ثبت می‌کند و موجودی انبار مشخص‌شده را اصلاح می‌کند.
   */
  adjustStock(
    delta: Record<string, number>,
    meta?: {
      date?: string;
      reason?: string;
      refType?: 'manual' | 'transaction' | 'adjust' | 'transfer' | 'consumption' | 'production';
      refId?: string;
      note?: string;
      warehouseId?: string;
      warehouseName?: string;
      sourceWarehouseId?: string;
      sourceWarehouseName?: string;
      targetWarehouseId?: string;
      targetWarehouseName?: string;
      batchNo?: string;
      invoiceNo?: string;
      unitPrice?: number;
      totalCost?: number;
      costOfGoods?: number;
    },
  ): void {
    const entries = Object.entries(delta).filter(([, v]) => Math.abs(v) > 0.0001);
    if (!entries.length) return;

    let resolvedWhId = meta?.warehouseId;
    let resolvedWhName = meta?.warehouseName;
    if (!resolvedWhId && meta?.warehouseName) {
      const found = state.warehouses.find((w) => w.name === meta.warehouseName);
      if (found) {
        resolvedWhId = found.id;
        resolvedWhName = found.name;
      }
    } else if (resolvedWhId && !resolvedWhName) {
      const found = state.warehouses.find((w) => w.id === resolvedWhId);
      if (found) resolvedWhName = found.name;
    }

    const moves: StockMove[] = [];
    const matchedNames = new Set<string>();

    const inventory = state.inventory.map((item) => {
      const hit = entries.find(([name]) => name.trim() === String(item.name || '').trim());
      if (!hit) return item;
      matchedNames.add(hit[0].trim());

      const before = num(item.qty);
      const after = Math.max(0, before + hit[1]);
      if (after === before && hit[1] === 0) return item;

      // به‌روزرسانی موجودی تفکیکی انبار
      const whMap = { ...(item.warehouseQuantities || {}) };
      if (resolvedWhId) {
        const curWhQty = num(whMap[resolvedWhId] || 0);
        whMap[resolvedWhId] = Math.max(0, curWhQty + hit[1]);
      }

      moves.push({
        id: uid(),
        createdAt: Date.now(),
        date: meta?.date || J.today(),
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        kind: hit[1] >= 0 ? 'in' : 'out',
        qty: Math.abs(hit[1]),
        before,
        after,
        reason: meta?.reason || 'اصلاح شمارش',
        refType: meta?.refType || 'manual',
        refId: meta?.refId || '',
        note: meta?.note || '',
        warehouseId: resolvedWhId,
        warehouseName: resolvedWhName,
        sourceWarehouseId: meta?.sourceWarehouseId || (hit[1] < 0 ? resolvedWhId : undefined),
        sourceWarehouseName: meta?.sourceWarehouseName || (hit[1] < 0 ? resolvedWhName : undefined),
        targetWarehouseId: meta?.targetWarehouseId || (hit[1] >= 0 ? resolvedWhId : undefined),
        targetWarehouseName: meta?.targetWarehouseName || (hit[1] >= 0 ? resolvedWhName : undefined),
        batchNo: meta?.batchNo,
        invoiceNo: meta?.invoiceNo,
        unitPrice: meta?.unitPrice,
        totalCost: meta?.totalCost,
      });

      const updated: InventoryItem = {
        ...item,
        qty: after,
        warehouseQuantities: whMap,
      };

      if (meta?.costOfGoods && meta.costOfGoods > 0) {
        updated.pricePerKg = num(meta.costOfGoods);
      }

      return updated;
    });

    // اقلامی از فاکتور خرید که هنوز در انبار تعریف نشده‌اند، خودکار اضافه می‌شوند
    const newItems: InventoryItem[] = [];
    for (const [name, qtyDelta] of entries) {
      const cleanName = name.trim();
      if (!matchedNames.has(cleanName) && qtyDelta > 0) {
        const matchedProd = state.products.find((p) => p.name.trim() === cleanName);
        const itemId = uid();
        const nextCode = `K-${String(state.inventory.length + newItems.length + 1001).padStart(4, '0')}`;
        const unit = matchedProd?.unit || 'کیلوگرم';
        const pricePerKg =
          meta?.unitPrice ||
          (meta?.totalCost && qtyDelta > 0 ? Math.round(meta.totalCost / qtyDelta) : 0);
        const whMap: Record<string, number> = {};
        if (resolvedWhId) {
          whMap[resolvedWhId] = qtyDelta;
        }

        const newItem: InventoryItem = {
          id: itemId,
          code: nextCode,
          name: cleanName,
          unit,
          qty: qtyDelta,
          min: 100,
          pricePerKg,
          cat: matchedProd?.category || 'مواد اولیه',
          active: true,
          note: `ایجاد خودکار پس از ثبت خرید ${meta?.invoiceNo || ''}`.trim(),
          expiry: '',
          warehouseQuantities: whMap,
          createdAt: Date.now(),
        };
        newItems.push(newItem);

        moves.push({
          id: uid(),
          createdAt: Date.now(),
          date: meta?.date || J.today(),
          itemId: newItem.id,
          itemName: newItem.name,
          unit: newItem.unit,
          kind: 'in',
          qty: qtyDelta,
          before: 0,
          after: qtyDelta,
          reason: meta?.reason || 'خرید',
          refType: meta?.refType || 'transaction',
          refId: meta?.refId || meta?.invoiceNo || '',
          note: meta?.note || '',
          warehouseId: resolvedWhId,
          warehouseName: resolvedWhName,
          sourceWarehouseId: meta?.sourceWarehouseId,
          sourceWarehouseName: meta?.sourceWarehouseName,
          targetWarehouseId: resolvedWhId,
          targetWarehouseName: resolvedWhName,
          batchNo: meta?.batchNo,
          invoiceNo: meta?.invoiceNo,
          unitPrice: pricePerKg,
          totalCost: meta?.totalCost,
        });
      }
    }

    const nextInventory = [...inventory, ...newItems];
    if (!moves.length && !newItems.length) return;
    commit({ ...state, inventory: nextInventory, stockMoves: [...moves, ...state.stockMoves] });
  },

  /** همگام‌سازی و بازیابی خودکار موجودی انبار از روی تمامی فاکتورهای خرید ثبت‌شده */
  reconcilePurchasesWithInventory(): { addedCount: number; updatedCount: number; details: string[] } {
    const details: string[] = [];
    let addedCount = 0;
    let updatedCount = 0;

    const currentInv = [...state.inventory];
    const currentMoves = [...state.stockMoves];

    const purchases = state.transactions.filter((t) => t.type === 'purchase');

    for (const tx of purchases) {
      let whId = tx.warehouseId;
      let whName = tx.warehouse;
      if (!whId && tx.warehouse) {
        const foundWh = state.warehouses.find((w) => w.name.trim() === tx.warehouse.trim());
        if (foundWh) {
          whId = foundWh.id;
          whName = foundWh.name;
        }
      }
      if (!whId && state.warehouses.length > 0) {
        const defaultRawWh = state.warehouses.find((w) => w.type === 'raw_feed') || state.warehouses[0];
        whId = defaultRawWh.id;
        whName = defaultRawWh.name;
      }

      for (const it of tx.items || []) {
        const rawName = String(it.name || '').trim();
        const qty = num(it.qty);
        if (!rawName || qty <= 0) continue;

        let invItem = currentInv.find((i) => i.name.trim() === rawName);
        if (!invItem) {
          const matchedProd = state.products.find((p) => p.name.trim() === rawName);
          const nextCode = `K-${String(currentInv.length + 1001).padStart(4, '0')}`;
          invItem = {
            id: uid(),
            code: nextCode,
            name: rawName,
            unit: it.unit || matchedProd?.unit || 'کیلوگرم',
            qty: 0,
            min: 100,
            pricePerKg: num(it.price) || 0,
            cat: matchedProd?.category || 'مواد اولیه',
            active: true,
            note: `ایجاد خودکار از فاکتور خرید ${tx.code}`,
            expiry: '',
            warehouseQuantities: {},
            createdAt: Date.now(),
          };
          currentInv.push(invItem);
          addedCount++;
          details.push(`تعریف کالای «${rawName}» در انبار`);
        }

        const existingMove = currentMoves.find(
          (m) =>
            ((m.refId === tx.code || m.invoiceNo === tx.code) &&
              (m.itemName.trim() === rawName || m.itemId === invItem?.id)) ||
            // تطابق حرکت‌های ثبت‌شده اولیه که شناسه انبار یا کد فاکتور در آن‌ها تنظیم نشده بود
            (num(m.qty) === qty &&
              !m.warehouseId &&
              (m.itemName.trim() === rawName ||
                (rawName.includes('سویا') && m.itemName.includes('سویا')) ||
                (rawName === 'ذرت' && m.itemName === 'ذرت')))
        );

        if (!existingMove) {
          const before = num(invItem.qty);
          const after = before + qty;
          invItem.qty = after;

          if (whId) {
            const whMap = { ...(invItem.warehouseQuantities || {}) };
            whMap[whId] = num(whMap[whId] || 0) + qty;
            invItem.warehouseQuantities = whMap;
          }

          currentMoves.push({
            id: uid(),
            createdAt: Date.now(),
            date: tx.date || J.today(),
            itemId: invItem.id,
            itemName: invItem.name,
            unit: invItem.unit,
            kind: 'in',
            qty,
            before,
            after,
            reason: 'خرید ثبت‌شده از مسیر معاملات',
            refType: 'transaction',
            refId: tx.code,
            invoiceNo: tx.code,
            warehouseId: whId,
            warehouseName: whName,
            targetWarehouseId: whId,
            targetWarehouseName: whName,
            unitPrice: num(it.price),
            totalCost: num(it.price) * qty,
            note: `همگام‌سازی خودکار خرید ${tx.code}`,
          });

          updatedCount++;
          details.push(`انتقال ${qty.toLocaleString('fa-IR')} ${invItem.unit} «${rawName}» به ${whName || 'انبار'}`);
        } else {
          // تطبیق و اصلاح سند حواله موجود بدون ایجاد سند المثنی یا دستکاری داده‌های واقعی
          let changed = false;
          if (whId && (!existingMove.warehouseId || existingMove.warehouseId !== whId)) {
            existingMove.warehouseId = whId;
            existingMove.warehouseName = whName;
            existingMove.targetWarehouseId = whId;
            existingMove.targetWarehouseName = whName;
            changed = true;
          }
          if (!existingMove.refId || existingMove.refId.startsWith('K-')) {
            existingMove.refId = tx.code;
            existingMove.invoiceNo = tx.code;
            changed = true;
          }
          if (existingMove.itemName !== invItem.name) {
            existingMove.itemName = invItem.name;
            existingMove.itemId = invItem.id;
            changed = true;
          }
          if (whId) {
            const whMap = { ...(invItem.warehouseQuantities || {}) };
            whMap[whId] = Math.max(num(whMap[whId] || 0), num(existingMove.qty));
            invItem.warehouseQuantities = whMap;
          }
          if (num(invItem.qty) === 0) {
            invItem.qty = qty;
          }
          if (changed) {
            updatedCount++;
            details.push(`اتصال فاکتور ${tx.code} («${rawName}») به ${whName || 'انبار'}`);
          }
        }
      }
    }

    // تکمیل warehouseQuantities برای اقلامی که حرکت دارند
    for (const move of currentMoves) {
      if (move.warehouseId && move.kind === 'in') {
        const item = currentInv.find((i) => i.id === move.itemId || i.name.trim() === move.itemName.trim());
        if (item) {
          const whMap = { ...(item.warehouseQuantities || {}) };
          if (num(whMap[move.warehouseId] || 0) <= 0) {
            whMap[move.warehouseId] = num(item.qty);
            item.warehouseQuantities = whMap;
          }
        }
      }
    }

    commit({ ...state, inventory: currentInv, stockMoves: currentMoves });
    return { addedCount, updatedCount, details };
  },

  deleteStockMove(moveId: string): void {
    const move = state.stockMoves.find((m) => m.id === moveId);
    if (!move) return;

    const reverseDelta = move.kind === 'in' ? -num(move.qty) : num(move.qty);
    const inventory = state.inventory.map((it) => {
      if (it.id === move.itemId || it.name.trim() === move.itemName.trim()) {
        const newQty = Math.max(0, num(it.qty) + reverseDelta);
        const whMap = { ...(it.warehouseQuantities || {}) };
        if (move.warehouseId) {
          const curWh = num(whMap[move.warehouseId] || 0);
          whMap[move.warehouseId] = Math.max(0, curWh + reverseDelta);
        }
        return { ...it, qty: newQty, warehouseQuantities: whMap };
      }
      return it;
    });

    const stockMoves = state.stockMoves.filter((m) => m.id !== moveId);
    commit({ ...state, inventory, stockMoves });
  },

  updateStockMove(
    moveId: string,
    patch: {
      date?: string;
      qty?: number;
      kind?: 'in' | 'out';
      reason?: string;
      note?: string;
      warehouseId?: string;
      warehouseName?: string;
      batchNo?: string;
    },
  ): void {
    const move = state.stockMoves.find((m) => m.id === moveId);
    if (!move) return;

    const oldEffective = move.kind === 'in' ? num(move.qty) : -num(move.qty);
    const newQty = patch.qty !== undefined ? num(patch.qty) : num(move.qty);
    const newKind = patch.kind !== undefined ? patch.kind : (move.kind === 'transfer' ? 'in' : move.kind);
    const newEffective = newKind === 'in' ? newQty : -newQty;
    const netDelta = newEffective - oldEffective;

    const targetWhId = patch.warehouseId || move.warehouseId;
    const inventory = state.inventory.map((it) => {
      if (it.id === move.itemId || it.name.trim() === move.itemName.trim()) {
        const updatedQty = Math.max(0, num(it.qty) + netDelta);
        const whMap = { ...(it.warehouseQuantities || {}) };
        if (targetWhId) {
          const curWh = num(whMap[targetWhId] || 0);
          whMap[targetWhId] = Math.max(0, curWh + netDelta);
        }
        return { ...it, qty: updatedQty, warehouseQuantities: whMap };
      }
      return it;
    });

    const stockMoves = state.stockMoves.map((m) => {
      if (m.id !== moveId) return m;
      return {
        ...m,
        date: patch.date ?? m.date,
        qty: newQty,
        kind: newKind as any,
        reason: patch.reason ?? m.reason,
        note: patch.note ?? m.note,
        warehouseId: targetWhId,
        warehouseName: patch.warehouseName ?? m.warehouseName,
        batchNo: patch.batchNo ?? m.batchNo,
        after: Math.max(0, num(m.before) + newEffective),
      };
    });

    commit({ ...state, inventory, stockMoves });
  },

  /** انتقال کالا بین دو انبار مستقل بدون تغییر موجودی کل مزرعه */
  transferStock(
    itemId: string,
    sourceWarehouseId: string,
    targetWarehouseId: string,
    qty: number,
    meta?: {
      date?: string;
      batchNo?: string;
      refId?: string;
      note?: string;
    },
  ): boolean {
    const q = num(qty);
    if (q <= 0 || sourceWarehouseId === targetWarehouseId) return false;
    const item = state.inventory.find((i) => i.id === itemId);
    if (!item) return false;

    const srcWh = state.warehouses.find((w) => w.id === sourceWarehouseId);
    const tgtWh = state.warehouses.find((w) => w.id === targetWarehouseId);
    const srcName = srcWh ? srcWh.name : 'انبار مبدأ';
    const tgtName = tgtWh ? tgtWh.name : 'انبار مقصد';

    const whMap = { ...(item.warehouseQuantities || {}) };
    const beforeSource = num(whMap[sourceWarehouseId] || 0);
    const afterSource = Math.max(0, beforeSource - q);
    const beforeTarget = num(whMap[targetWarehouseId] || 0);
    const afterTarget = beforeTarget + q;

    whMap[sourceWarehouseId] = afterSource;
    whMap[targetWarehouseId] = afterTarget;

    const moveOut: StockMove = {
      id: uid(),
      createdAt: Date.now(),
      date: meta?.date || J.today(),
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      kind: 'out',
      qty: q,
      before: beforeSource,
      after: afterSource,
      reason: 'انتقال به انبار دیگر',
      refType: 'transfer',
      refId: meta?.refId || '',
      note: meta?.note ? `${meta.note} (به ${tgtName})` : `انتقال به ${tgtName}`,
      warehouseId: sourceWarehouseId,
      warehouseName: srcName,
      sourceWarehouseId,
      sourceWarehouseName: srcName,
      targetWarehouseId,
      targetWarehouseName: tgtName,
      batchNo: meta?.batchNo,
    };

    const moveIn: StockMove = {
      id: uid(),
      createdAt: Date.now() + 1,
      date: meta?.date || J.today(),
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      kind: 'in',
      qty: q,
      before: beforeTarget,
      after: afterTarget,
      reason: 'دریافت از انبار دیگر',
      refType: 'transfer',
      refId: meta?.refId || '',
      note: meta?.note ? `${meta.note} (از ${srcName})` : `دریافت از ${srcName}`,
      warehouseId: targetWarehouseId,
      warehouseName: tgtName,
      sourceWarehouseId,
      sourceWarehouseName: srcName,
      targetWarehouseId,
      targetWarehouseName: tgtName,
      batchNo: meta?.batchNo,
    };

    const inventory = state.inventory.map((it) =>
      it.id === item.id ? { ...it, warehouseQuantities: whMap } : it,
    );

    commit({ ...state, inventory, stockMoves: [moveIn, moveOut, ...state.stockMoves] });
    return true;
  },

  addInitialStockMove(
    item: { id?: string; name: string; unit: string; qty: number; code?: string; warehouseQuantities?: Record<string, number> },
    date: string,
    note?: string,
    warehouseId?: string,
  ): void {
    if (num(item.qty) <= 0) return;
    const wh = warehouseId ? state.warehouses.find((w) => w.id === warehouseId) : undefined;
    const move: StockMove = {
      id: uid(),
      createdAt: Date.now(),
      date: date || J.today(),
      itemId: item.id || uid(),
      itemName: item.name,
      unit: item.unit,
      kind: 'in',
      qty: num(item.qty),
      before: 0,
      after: num(item.qty),
      reason: 'موجودی اولیه',
      refType: 'manual',
      refId: item.code || '',
      note: note || 'ثبت همزمان با تعریف اولیه کالا در انبار',
      warehouseId: warehouseId || undefined,
      warehouseName: wh ? wh.name : undefined,
      targetWarehouseId: warehouseId || undefined,
      targetWarehouseName: wh ? wh.name : undefined,
    };
    commit({ ...state, stockMoves: [move, ...state.stockMoves] });
  },

  /** ثبت یا ویرایش گزارش روزانه همراه با مدیریت کسر خودکار دان از انبار */
  saveDailyRecord(record: Omit<DailyRecord, 'id' | 'createdAt'> & { id?: string }): void {
    const existing = record.id ? state.daily.find((d) => d.id === record.id) : null;
    const flock = flockById(state, record.flockId);
    const flockName = flock ? flock.name : 'گله';
    const recId = record.id || uid();

    // ۱. اگر رکورد قبلی دان از انبار کسر کرده بود، مقدار قبلی را برمی‌گردانیم
    if (existing && existing.feedDeducted && existing.feedItemId && num(existing.feedKg) > 0) {
      const prevItem = state.inventory.find((i) => i.id === existing.feedItemId);
      if (prevItem) {
        actions.adjustStock({ [prevItem.name]: num(existing.feedKg) }, {
          date: record.date,
          reason: `اصلاح ثبت روزانه ${flockName} (برگشت دان قبلی)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }

    // ۲. اگر کسر جدید فعال است، مقدار جدید را از انبار کسر می‌کنیم
    if (record.feedDeducted && record.feedItemId && num(record.feedKg) > 0) {
      const curItem = state.inventory.find((i) => i.id === record.feedItemId);
      if (curItem) {
        actions.adjustStock({ [curItem.name]: -num(record.feedKg) }, {
          date: record.date,
          reason: `مصرف روزانه دان ${flockName} (سن ${record.age} روزگی)`,
          refType: 'manual',
          refId: recId,
        });
      }
    }

    // ۳. ذخیره خود رکورد روزانه
    if (existing) {
      actions.update('daily', existing.id, record);
    } else {
      actions.add('daily', { ...record, id: recId });
    }
  },

  /** حذف گزارش روزانه همراه با برگشت دان به انبار در صورت کسر قبلی */
  removeDailyRecord(id: string): void {
    const existing = state.daily.find((d) => d.id === id);
    if (existing && existing.feedDeducted && existing.feedItemId && num(existing.feedKg) > 0) {
      const item = state.inventory.find((i) => i.id === existing.feedItemId);
      if (item) {
        actions.adjustStock({ [item.name]: num(existing.feedKg) }, {
          date: existing.date,
          reason: `حذف ثبت روزانه گله (برگشت دان به انبار)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }
    actions.remove('daily', id);
  },

  /** ثبت یا ویرایش بچ تولید دان همراه با کسر مواد اولیه و افزودن خوراک ساخته‌شده به انبار */
  saveBatch(batch: Omit<Batch, 'id' | 'createdAt'> & { id?: string }): void {
    const existing = batch.id ? state.batches.find((b) => b.id === batch.id) : null;
    const fm = state.formulas.find((f) => f.id === batch.formulaId);
    const formulaName = fm ? fm.name : 'خوراک تولیدی';
    const batchId = batch.id || uid();
    const qty = num(batch.qtyKg);

    // ۱. اگر بچ قبلی استوک را تغییر داده بود، معکوس می‌کنیم
    if (existing && existing.stockDeducted && existing.formulaId) {
      const prevFm = state.formulas.find((f) => f.id === existing.formulaId);
      if (prevFm) {
        const revertDelta: Record<string, number> = {};
        (prevFm.items || []).forEach((it) => {
          const itemKg = (num(it.percent) / 100) * num(existing.qtyKg);
          const itemName = String(it.name || '').trim();
          if (itemKg > 0 && itemName) {
            revertDelta[itemName] = (revertDelta[itemName] || 0) + itemKg;
          }
        });
        revertDelta[prevFm.name] = (revertDelta[prevFm.name] || 0) - num(existing.qtyKg);
        actions.adjustStock(revertDelta, {
          date: batch.date,
          reason: `اصلاح بچ تولید ${existing.code || ''} (برگشت مواد اولیه)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }

    // ۲. اعمال کسر جدید اگر stockDeducted فعال است
    if (batch.stockDeducted && fm && qty > 0) {
      const delta: Record<string, number> = {};
      (fm.items || []).forEach((it) => {
        const itemKg = (num(it.percent) / 100) * qty;
        const itemName = String(it.name || '').trim();
        if (itemKg > 0 && itemName) {
          delta[itemName] = (delta[itemName] || 0) - itemKg;
        }
      });
      delta[formulaName] = (delta[formulaName] || 0) + qty;

      actions.adjustStock(delta, {
        date: batch.date,
        reason: `تولید خوراک ${formulaName} (بچ ${batch.code || ''})`,
        refType: 'manual',
        refId: batchId,
      });
    }

    // ۳. ثبت یا ویرایش بچ
    if (existing) {
      actions.update('batches', existing.id, batch);
    } else {
      actions.add('batches', { ...batch, id: batchId });
    }
  },

  /** حذف بچ تولید همراه با برگشت موجودی انبار */
  removeBatch(id: string): void {
    const existing = state.batches.find((b) => b.id === id);
    if (existing && existing.stockDeducted && existing.formulaId) {
      const fm = state.formulas.find((f) => f.id === existing.formulaId);
      if (fm) {
        const revertDelta: Record<string, number> = {};
        (fm.items || []).forEach((it) => {
          const itemKg = (num(it.percent) / 100) * num(existing.qtyKg);
          const itemName = String(it.name || '').trim();
          if (itemKg > 0 && itemName) {
            revertDelta[itemName] = (revertDelta[itemName] || 0) + itemKg;
          }
        });
        revertDelta[fm.name] = (revertDelta[fm.name] || 0) - num(existing.qtyKg);
        actions.adjustStock(revertDelta, {
          date: existing.date,
          reason: `حذف بچ تولید (برگشت مواد اولیه به انبار)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }
    actions.remove('batches', id);
  },

  /** ثبت یا ویرایش بچ کشتارگاه و قطعه‌بندی با به‌روزرسانی موجودی گوشت */
  saveSlaughterBatch(batch: Omit<SlaughterBatch, 'id' | 'createdAt'> & { id?: string }): void {
    const existing = batch.id ? state.slaughterBatches.find((b) => b.id === batch.id) : null;
    const batchId = batch.id || uid();

    // ۱. اگر بچ قبلی موجودی قطعات را اضافه کرده بود، برگشت می‌زنیم
    if (existing && existing.stockUpdated && existing.cuts) {
      const revertDelta: Record<string, number> = {};
      existing.cuts.forEach((c: SlaughterCut) => {
        if (num(c.weightKg) > 0 && c.name) {
          revertDelta[c.name] = (revertDelta[c.name] || 0) - num(c.weightKg);
        }
      });
      if (Object.keys(revertDelta).length) {
        actions.adjustStock(revertDelta, {
          date: batch.date,
          reason: `اصلاح بچ کشتار ${existing.code} (برگشت موجودی گوشت)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }

    // ۲. اعمال موجودی جدید در صورت فعال بودن stockUpdated
    if (batch.stockUpdated && batch.cuts) {
      const delta: Record<string, number> = {};
      batch.cuts.forEach((c: SlaughterCut) => {
        if (num(c.weightKg) > 0 && c.name) {
          delta[c.name] = (delta[c.name] || 0) + num(c.weightKg);
        }
      });
      if (Object.keys(delta).length) {
        actions.adjustStock(delta, {
          date: batch.date,
          reason: `استحصال کشتار و قطعه‌بندی ${batch.code}`,
          refType: 'manual',
          refId: batchId,
        });
      }
    }

    if (existing) {
      actions.update('slaughterBatches', existing.id, batch);
    } else {
      actions.add('slaughterBatches', { ...batch, id: batchId } as any);
    }
  },

  /** حذف بچ کشتارگاه با اصلاح موجودی انبار */
  removeSlaughterBatch(id: string): void {
    const existing = state.slaughterBatches.find((b) => b.id === id);
    if (existing && existing.stockUpdated && existing.cuts) {
      const revertDelta: Record<string, number> = {};
      existing.cuts.forEach((c: SlaughterCut) => {
        if (num(c.weightKg) > 0 && c.name) {
          revertDelta[c.name] = (revertDelta[c.name] || 0) - num(c.weightKg);
        }
      });
      if (Object.keys(revertDelta).length) {
        actions.adjustStock(revertDelta, {
          date: existing.date,
          reason: `حذف بچ کشتار (کسر موجودی قطعات لاشه)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }
    actions.remove('slaughterBatches', id);
  },

  /** ثبت یا ویرایش پارت بازرگانی و تنظیم موجودی سردخانه */
  saveTradeLot(lot: Omit<TradeLot, 'id' | 'createdAt'> & { id?: string }): void {
    const existing = lot.id ? state.tradeLots.find((l) => l.id === lot.id) : null;
    const lotId = lot.id || uid();

    // موجودی باقیمانده
    const remainingKg = Math.max(0, num(lot.initialWeightKg) - num(lot.soldWeightKg));

    // ۱. اصلاح موجودی در صورت ویرایش
    if (existing && existing.stockUpdated && existing.productName) {
      const prevRemaining = Math.max(0, num(existing.initialWeightKg) - num(existing.soldWeightKg));
      if (prevRemaining > 0) {
        actions.adjustStock({ [existing.productName]: -prevRemaining }, {
          date: lot.entryDate,
          reason: `اصلاح پارت بازرگانی ${existing.code} (برگشت موجودی)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }

    // ۲. شارژ موجودی جدید
    if (lot.stockUpdated && lot.productName && remainingKg > 0) {
      actions.adjustStock({ [lot.productName]: remainingKg }, {
        date: lot.entryDate,
        reason: `ورود پارت بازرگانی گوشت منجمد ${lot.code}`,
        refType: 'manual',
        refId: lotId,
      });
    }

    if (existing) {
      actions.update('tradeLots', existing.id, lot);
    } else {
      actions.add('tradeLots', { ...lot, id: lotId } as any);
    }
  },

  /** حذف پارت بازرگانی با کسر موجودی از انبار */
  removeTradeLot(id: string): void {
    const existing = state.tradeLots.find((l) => l.id === id);
    if (existing && existing.stockUpdated && existing.productName) {
      const remaining = Math.max(0, num(existing.initialWeightKg) - num(existing.soldWeightKg));
      if (remaining > 0) {
        actions.adjustStock({ [existing.productName]: -remaining }, {
          date: existing.entryDate,
          reason: `حذف پارت بازرگانی ${existing.code} (کسر از سردخانه)`,
          refType: 'manual',
          refId: existing.id,
        });
      }
    }
    actions.remove('tradeLots', id);
  },

  /** ثبت فروش از پارت بازرگانی با اعمال FEFO و کسر موجودی */
  recordLotSale(lotId: string, sale: Omit<LotSaleRecord, 'id'>): void {
    const lot = state.tradeLots.find((l) => l.id === lotId);
    if (!lot) return;

    const saleQty = num(sale.qtyKg);
    if (saleQty <= 0) return;

    const newSales = [...(lot.sales || []), { ...sale, id: uid() }];
    const newSoldWeight = num(lot.soldWeightKg) + saleQty;
    const totalSalesRev = newSales.reduce((s, cur) => s + num(cur.qtyKg) * num(cur.pricePerKg), 0);
    const avgSellPrice = newSoldWeight > 0 ? Math.round(totalSalesRev / newSoldWeight) : 0;
    const isSoldOut = newSoldWeight >= num(lot.initialWeightKg);

    // کسر از موجودی کاردکس سردخانه در صورت فعال بودن stockUpdated
    if (lot.stockUpdated && lot.productName) {
      actions.adjustStock({ [lot.productName]: -saleQty }, {
        date: sale.date,
        reason: `فروش از پارت ${lot.code} (${sale.buyerName || 'مشتری'})`,
        refType: 'manual',
        refId: lotId,
      });
    }

    actions.update('tradeLots', lotId, {
      sales: newSales,
      soldWeightKg: newSoldWeight,
      avgSellPricePerKg: avgSellPrice,
      status: isSoldOut ? 'sold_out' : lot.status,
    });
  },

  /** ثبت یا ویرایش چک صیادی */
  saveCheque(cheque: Omit<Cheque, 'id' | 'createdAt'> & { id?: string }): void {
    const existing = cheque.id ? state.cheques.find((c) => c.id === cheque.id) : null;
    const chqId = cheque.id || uid();

    if (existing) {
      actions.update('cheques', existing.id, cheque);
    } else {
      actions.add('cheques', { ...cheque, id: chqId } as any);
    }
  },

  /** حذف چک */
  removeCheque(id: string): void {
    actions.remove('cheques', id);
  },

  /** وصول چک و واریز به حساب بانکی مقصد */
  clearCheque(id: string, opts: { clearDate: string; destinationAccountId?: string }): void {
    const chq = state.cheques.find((c) => c.id === id);
    if (!chq) return;

    actions.update('cheques', id, {
      status: 'cleared',
      clearDate: opts.clearDate || J.today(),
      destinationAccountId: opts.destinationAccountId || chq.accountId,
    });

    // ثبت اتوماتیک سند پرداخت/دریافت بانکی در صورت انتخاب حساب
    if (opts.destinationAccountId) {
      actions.add('payments', {
        code: `PAY-CHQ-${chq.code}`,
        date: opts.clearDate || J.today(),
        kind: chq.kind,
        accountType: 'fund',
        partnerId: '',
        payerId: '',
        ownerId: '',
        personId: chq.personId || '',
        accountId: opts.destinationAccountId,
        flockId: chq.flockId || '',
        amount: chq.amount,
        method: 'cheque',
        transactionId: chq.transactionId || '',
        note: `وصول چک صیاد ${chq.sayadNo} (${chq.bankName} - سررسید: ${chq.dueDate})`,
        locked: true,
      } as any);
    }
  },

  /** برگشت چک صیادی */
  bounceCheque(id: string, opts: { reason?: string }): void {
    actions.update('cheques', id, {
      status: 'bounced',
      bounceReason: opts.reason || 'کسری موجودی / واخواست',
    });
  },

  /** خرج کردن چک دریافتی (انتقال به شخص ثالث) */
  passCheque(id: string, opts: { passedToPersonId: string; passedToPersonName?: string; passedDate?: string }): void {
    actions.update('cheques', id, {
      status: 'passed_on',
      passedToPersonId: opts.passedToPersonId,
      passedToPersonName: opts.passedToPersonName || '',
      passedDate: opts.passedDate || J.today(),
    });
  },

  /** تطبیق یا لغو تطبیق در مغایرت‌گیری بانکی */
  reconcileCheque(id: string, reconciled: boolean): void {
    actions.update('cheques', id, {
      reconciled,
      reconciledDate: reconciled ? J.today() : undefined,
    });
  },

  reconcilePayment(id: string, reconciled: boolean): void {
    actions.update('payments', id, {
      reconciled,
      reconciledDate: reconciled ? J.today() : undefined,
    });
  },

  setSettings(patch: Partial<Settings>): void {
    commit({ ...state, settings: { ...state.settings, ...patch } });
  },

  reset(withSeed: boolean): void {
    const next = withSeed ? seed() : blank();
    commit(next);
  },

  importJSON(json: string): void {
    const parsed = typeof json === 'string' ? JSON.parse(json) : json;
    if (!parsed || !parsed.partners) throw new Error('ساختار فایل معتبر نیست');
    commit(normalize(parsed as AppState));
  },

  exportJSON(): string {
    return JSON.stringify(state, null, 2);
  },
};

/* -------------------------------- سلکتورها -------------------------------- */
const byDateAsc = (a: { date: string }, b: { date: string }) => J.jdn(a.date) - J.jdn(b.date);
const byDateDesc = (a: { date: string }, b: { date: string }) => J.jdn(b.date) - J.jdn(a.date);

/* --------------------------- کالاها و محصولات --------------------------- */
export function productById(s: AppState, id: string): Product | null {
  return s.products.find((p) => p.id === id) ?? null;
}

export function activeProducts(s: AppState): Product[] {
  return s.products.filter((p) => p.active !== false);
}

export function productCategories(s: AppState): string[] {
  const cats = new Set<string>();
  const defaults =
    s.settings.productCategories && s.settings.productCategories.length
      ? s.settings.productCategories
      : ['جوجه', 'گوشت', 'دان و خوراک', 'دارو و واکسن', 'لوازم و تجهیزات', 'بسته‌بندی'];
  defaults.forEach((c) => {
    if (c) cats.add(c.trim());
  });
  s.products.forEach((p) => {
    if (p.category) cats.add(p.category.trim());
  });
  return Array.from(cats);
}

export function flockById(s: AppState, id: string) {
  return s.flocks.find((f) => f.id === id) ?? null;
}

export function partnerById(s: AppState, id: string) {
  return s.partners.find((p) => p.id === id) ?? null;
}

export function partnerName(s: AppState, id: string): string {
  if (!id || id === 'fund') return 'صندوق مشترک';
  return partnerById(s, id)?.name ?? '—';
}

export function flockLabel(s: AppState, id: string): string {
  return flockById(s, id)?.name ?? 'عمومی مزرعه';
}

export function activeFlocks(s: AppState) {
  return s.flocks.filter((f) => f.status !== 'closed');
}

export function clearChequeFlockId(chq: Cheque): string {
  return chq.flockId || '';
}

/** بررسی مطابقت شناسه گله یک رکورد با فیلتر انتخاب‌شده (گله خاص، چند گله، فقط خارج از گله، یا کل مزرعه) */
export function matchFlockScope(recordFlockId: string | undefined, filter: ExpenseFilter = {}): boolean {
  if (filter.onlyGeneral || filter.flockId === '__general__') {
    return !recordFlockId;
  }
  const targets: string[] = [];
  if (filter.flockId) targets.push(filter.flockId);
  if (filter.flockIds?.length) {
    filter.flockIds.forEach((id) => {
      if (!targets.includes(id)) targets.push(id);
    });
  }
  if (targets.length > 0) {
    return !!recordFlockId && targets.includes(recordFlockId);
  }
  return true;
}

/** سهم هر شریک از یک هزینه — کاملاً تفکیک‌شده بر اساس گله یا شرکای مشخص‌شده در همان سند */
export function expenseShares(s: AppState, exp: Expense): Record<string, number> {
  const total = num(exp.amount);
  const out: Record<string, number> = {};
  if (total === 0) return out;

  const allocByMap = (weights: Record<string, number>) => {
    const entries = Object.entries(weights).filter(([, v]) => num(v) > 0);
    const sumW = entries.reduce((a, [, v]) => a + num(v), 0);
    if (sumW <= 0) return false;
    entries.forEach(([pid, w]) => {
      out[pid] = (total * num(w)) / sumW;
    });
    return true;
  };

  if (exp.split === 'custom' && exp.shares) {
    if (allocByMap(exp.shares)) return out;
  }

  if (exp.split === 'single') {
    if (exp.paidBy && exp.paidBy !== 'fund') {
      out[exp.paidBy] = total;
      return out;
    }
  }

  if (exp.split === 'equal') {
    // تقسیم مساوی فقط بین شرکای همان گله (نه همه شرکای مزرعه!)
    if (exp.flockId) {
      const fShares = flockSharePercents(s, exp.flockId);
      const memberIds = Object.keys(fShares).filter((pid) => num(fShares[pid]) > 0);
      if (memberIds.length > 0) {
        memberIds.forEach((pid) => {
          out[pid] = total / memberIds.length;
        });
        return out;
      }
    }
    if (exp.shares) {
      const ids = Object.keys(exp.shares).filter((pid) => num(exp.shares?.[pid]) > 0);
      if (ids.length > 0) {
        ids.forEach((pid) => {
          out[pid] = total / ids.length;
        });
        return out;
      }
    }
    if (s.partners.length > 0) {
      s.partners.forEach((p) => {
        out[p.id] = total / s.partners.length;
      });
    }
    return out;
  }

  // حالت استاندارد 'share':
  // ۱. اگر گله انتخاب شده است، سهم شرکای همان گله مبناست
  if (exp.flockId) {
    const fShares = flockSharePercents(s, exp.flockId);
    if (Object.keys(fShares).length > 0 && allocByMap(fShares)) {
      return out;
    }
  }

  // ۲. اگر خارج از گله است و سهم شرکا روی خود هزینه ثبت شده، فقط همان شرکا سهم می‌برند
  if (exp.shares && Object.keys(exp.shares).length > 0) {
    if (allocByMap(exp.shares)) return out;
  }

  // ۳. اسناد قدیمی بدون گله و بدون جدول سهم: به جای نشت از سایر شرکای جدید، تقسیم مساوی روی شرکای فعال
  if (s.partners.length > 0) {
    s.partners.forEach((p) => {
      out[p.id] = total / s.partners.length;
    });
  }
  return out;
}

export function filterExpenses(s: AppState, f: ExpenseFilter = {}): Expense[] {
  let list = s.expenses.slice();
  if (f.cat) list = list.filter((e) => e.category === f.cat);
  list = list.filter((e) => matchFlockScope(e.flockId, f));
  if (f.partnerId) list = list.filter((e) => e.paidBy === f.partnerId);
  if (f.from) list = list.filter((e) => J.jdn(e.date) >= J.jdn(f.from));
  if (f.to) list = list.filter((e) => J.jdn(e.date) <= J.jdn(f.to));
  if (f.q) {
    const q = f.q.trim();
    list = list.filter(
      (e) =>
        (e.title || '').includes(q) ||
        (e.sub || '').includes(q) ||
        (e.note || '').includes(q),
    );
  }
  return list.sort(byDateDesc);
}

export function totals(s: AppState, filter: ExpenseFilter = {}): Totals {
  const exps = filterExpenses(s, filter);
  let sales = s.sales.filter((x) => matchFlockScope(x.flockId, filter));
  if (filter.from) sales = sales.filter((x) => J.jdn(x.date) >= J.jdn(filter.from!));
  if (filter.to) sales = sales.filter((x) => J.jdn(x.date) <= J.jdn(filter.to!));

  let txs = s.transactions.filter((t) => matchFlockScope(t.flockId, filter));
  if (filter.from) txs = txs.filter((t) => J.jdn(t.date) >= J.jdn(filter.from!));
  if (filter.to) txs = txs.filter((t) => J.jdn(t.date) <= J.jdn(filter.to!));

  const exp = sum(exps, 'amount');
  const legacyRev = sum(sales, 'amount');
  const tx = sumTransactions(txs);
  const rev = legacyRev + tx.revenue;
  const profit = rev - exp - tx.purchase;

  return {
    expenses: exp,
    purchase: tx.purchase,
    revenue: rev,
    profit,
    count: exps.length + txs.length,
    salesCount: sales.length + tx.saleCount,
    salesKg: sum(sales, 'qtyKg'),
    margin: rev > 0 ? (profit / rev) * 100 : 0,
  };
}

/** جمع معاملات: فروش خالص و بهای خرید خالص */
export function sumTransactions(list: Transaction[]): TxSums {
  let revenue = 0;
  let purchase = 0;
  let saleReturn = 0;
  let purchaseReturn = 0;
  let saleCount = 0;
  let purchaseCount = 0;

  list.forEach((t) => {
    const total = num(t.total);
    if (t.type === 'sale') {
      revenue += total;
      saleCount += 1;
    } else if (t.type === 'sale_return') {
      revenue -= total;
      saleReturn += total;
    } else if (t.type === 'purchase') {
      purchase += total;
      purchaseCount += 1;
    } else if (t.type === 'purchase_return') {
      purchase -= total;
      purchaseReturn += total;
    }
  });

  return {
    revenue,
    purchase,
    saleReturn,
    purchaseReturn,
    count: list.length,
    saleCount,
    purchaseCount,
  };
}

/** تعداد فروش‌رفته و وزن فروخته‌شده یک گله — محاسبه دقیق از معاملات و فروش‌ها */
export function soldForFlock(
  s: AppState,
  flockId: string,
  flockAvgWeightG = 0,
): { count: number; weightKg: number } {
  let count = 0;
  let weightKg = 0;
  const avgW =
    flockAvgWeightG > 0
      ? flockAvgWeightG
      : num(s.settings.targetWeightG) > 0
        ? num(s.settings.targetWeightG)
        : 8000;

  // ۱. بررسی معاملات ثبت‌شده برای این گله
  s.transactions.forEach((t) => {
    if (t.flockId !== flockId) return;
    const sign = t.type === 'sale' ? 1 : t.type === 'sale_return' ? -1 : 0;
    if (!sign) return;

    (t.items || []).forEach((i) => {
      const q = num(i.qty);
      if (q <= 0) return;
      const u = (i.unit || '').trim();
      const name = (i.name || '').trim();

      // تشخیص اینکه آیا این ردیف مربوط به پرنده/جوجه/گوشت است یا اقلام غیرپرنده‌ای (مثل دان، دارو، تجهیزات)
      const isCount = u === 'قطعه' || u === 'عدد' || u === 'رأس' || u === 'راس';
      const isTon = u === 'تن';
      const isWeight = u === 'کیلوگرم' || u === 'کیلو' || isTon;

      // جستجوی کالا در کاتالوگ برای تشخیص دقیق دسته
      const catalogItem = s.products.find((p) => p.name.trim() === name);
      const isFeedOrSupply =
        catalogItem?.category === 'دان و خوراک' ||
        catalogItem?.category === 'دارو و واکسن' ||
        catalogItem?.category === 'لوازم و تجهیزات' ||
        name.includes('دان') ||
        name.includes('خوراک') ||
        name.includes('ذرت') ||
        name.includes('سویا') ||
        name.includes('کود') ||
        name.includes('واکسن') ||
        name.includes('دارو');

      if (isFeedOrSupply && !isCount) {
        // اقلام خوراک و لوازم نباید از جمعیت پرنده کم شوند
        return;
      }

      if (isCount) {
        // فروش تعدادی (جوجه یک‌روزه، چند روزه، نیمچه، قطعه)
        count += sign * q;
        weightKg += sign * (q * avgW) / 1000;
      } else if (isWeight) {
        // فروش وزنی (لاشه، گوشت، بوقلمون زنده بر اساس کیلوگرم)
        const itemKg = isTon ? q * 1000 : q;
        weightKg += sign * itemKg;
        count += sign * Math.round((itemKg * 1000) / avgW);
      }
    });
  });

  // ۲. بررسی فروش‌های ثبت‌شده در جدول sales برای این گله (سازگاری کامل با فروش‌های مستقیم)
  s.sales.forEach((sale) => {
    if (sale.flockId !== flockId) return;
    const q = num(sale.qtyKg);
    if (q <= 0) return;
    const prod = s.products.find((p) => p.name === sale.type);
    if (prod && prod.category === 'جوجه') {
      count += q;
      weightKg += (q * avgW) / 1000;
    } else {
      weightKg += q;
      count += Math.round((q * 1000) / avgW);
    }
  });

  // ۳. بررسی پرنده‌های ارسالی به کشتارگاه در جدول slaughterBatches
  (s.slaughterBatches || []).forEach((sb) => {
    if (sb.flockId !== flockId) return;
    const dispatched = num(sb.dispatchBirds);
    if (dispatched > 0) {
      count += dispatched;
      weightKg += num(sb.originWeightKg) || (dispatched * avgW) / 1000;
    }
  });

  return {
    count: Math.max(0, Math.round(count)),
    weightKg: Math.max(0, weightKg),
  };
}

/** تعداد فروش‌رفته یک گله — سازگاری با توابع قبلی */
export function soldCountForFlock(s: AppState, flockId: string): number {
  return soldForFlock(s, flockId).count;
}

/* ---------------------- جریان نقدی و مطالبات ---------------------- */

export interface OpenItem {
  txId: string;
  code: string;
  date: string;
  type: string;
  personId: string;
  personName: string;
  total: number;
  paid: number;
  remaining: number;
  dueDate: string;
  overdueDays: number;
}

/** فاکتورهای باز: مبلغ فاکتور منهای دریافت/پرداخت‌های مرتبط */
export function openItems(s: AppState, filter: ExpenseFilter = {}): OpenItem[] {
  const paidByTx: Record<string, number> = {};
  s.payments.forEach((p) => {
    if (!p.transactionId) return;
    paidByTx[p.transactionId] = (paidByTx[p.transactionId] || 0) + num(p.amount);
  });

  let txList = s.transactions.filter(
    (t) => (t.type === 'sale' || t.type === 'purchase') && matchFlockScope(t.flockId, filter),
  );
  if (filter.from) txList = txList.filter((t) => J.jdn(t.date) >= J.jdn(filter.from!));
  if (filter.to) txList = txList.filter((t) => J.jdn(t.date) <= J.jdn(filter.to!));

  return txList
    .map((t) => {
      const total = num(t.total);
      // فاکتور نقدی همان لحظه تسویه شده؛ نقد و نسیه فقط به اندازه بیعانه
      const baseline =
        t.payMode === 'cash' ? total : t.payMode === 'mixed' ? num(t.deposit) : 0;
      const paid = Math.min(total, Math.max(paidByTx[t.id] || 0, baseline));
      const remaining = Math.max(0, total - paid);
      const due = t.dueDate || '';
      const overdueDays = remaining > 0 && due ? Math.max(0, J.diff(due, J.today())) : 0;
      return {
        txId: t.id,
        code: t.code,
        date: t.date,
        type: t.type,
        personId: t.personId,
        personName: t.personName || personName(s, t.personId),
        total: num(t.total),
        paid,
        remaining,
        dueDate: due,
        overdueDays,
      };
    })
    .sort((a, b) => b.overdueDays - a.overdueDays || b.date.localeCompare(a.date));
}

export interface ReceivableSummary {
  items: OpenItem[];
  receivable: number;
  payable: number;
  net: number;
  overdue: number;
  unlinkedPayments: number;
  collected: number;
  billed: number;
}

export function receivables(s: AppState, filter: ExpenseFilter = {}): ReceivableSummary {
  const items = openItems(s, filter);
  const receivable = items
    .filter((i) => i.type === 'sale')
    .reduce((a, i) => a + i.remaining, 0);
  const payable = items
    .filter((i) => i.type === 'purchase')
    .reduce((a, i) => a + i.remaining, 0);
  const overdue = items
    .filter((i) => i.overdueDays > 0)
    .reduce((a, i) => a + i.remaining, 0);
  const billed = items.reduce((a, i) => a + i.total, 0);
  const collected = items.reduce((a, i) => a + i.paid, 0);

  return {
    items,
    receivable,
    payable,
    net: receivable - payable,
    overdue,
    unlinkedPayments: s.payments.filter((p) => !p.transactionId).length,
    collected,
    billed,
  };
}

/** جریان نقدی ماهانه بر اساس اسناد دریافت/پرداخت */
export function cashSeries(s: AppState, n = 6, filter: ExpenseFilter = {}) {
  const txFlockMap = new Map(s.transactions.map((t) => [t.id, t.flockId || '']));

  return J.lastMonths(n).map((m) => {
    const list = s.payments.filter((p) => {
      if (p.date.slice(0, 7) !== m.key) return false;
      const pFlockId = p.transactionId ? (txFlockMap.get(p.transactionId) ?? p.flockId ?? '') : (p.flockId || '');
      return matchFlockScope(pFlockId, filter);
    });
    return {
      key: m.key,
      label: m.label,
      income: list.filter((p) => p.kind === 'in').reduce((a, p) => a + num(p.amount), 0),
      expense: list.filter((p) => p.kind === 'out').reduce((a, p) => a + num(p.amount), 0),
    };
  });
}

/* ------------------------------ حساب‌ها ------------------------------ */

/** موجودی یک حساب: اولیه + دریافت‌ها − پرداخت‌ها ± انتقال‌ها */
export function accountBalance(s: AppState, accountId: string): number {
  const acc = s.accounts.find((a) => a.id === accountId);
  if (!acc) return 0;
  let bal = num(acc.opening);
  s.payments.forEach((p) => {
    if (p.accountId !== accountId) return;
    bal += p.kind === 'in' ? num(p.amount) : -num(p.amount);
  });
  s.transfers.forEach((t) => {
    if (t.toAccountId === accountId) bal += num(t.amount);
    if (t.fromAccountId === accountId) bal -= num(t.amount);
  });
  return bal;
}

export function accountById(s: AppState, id: string) {
  return s.accounts.find((a) => a.id === id) ?? null;
}

/** درصد سهم هر شریک در یک گله (از واحد یا درصد ذخیره‌شده) */
export function flockSharePercents(s: AppState, flockId: string): Record<string, number> {
  const f = s.flocks.find((x) => x.id === flockId);
  if (!f || !f.shares?.length) return {};
  const totalUnits = f.shares.reduce((a, x) => a + num(x.units), 0);
  const totalPct = f.shares.reduce((a, x) => a + num(x.percent), 0);
  const out: Record<string, number> = {};
  f.shares.forEach((x) => {
    if (f.shareMode === 'percent') {
      out[x.partnerId] = totalPct > 0 ? (num(x.percent) / totalPct) * 100 : 0;
    } else {
      out[x.partnerId] = totalUnits > 0 ? (num(x.units) / totalUnits) * 100 : 0;
    }
  });
  return out;
}

/** دریافت موجودی کالا در یک انبار مشخص */
export function itemWarehouseQty(item: InventoryItem, warehouseId: string): number {
  if (item.warehouseQuantities && item.warehouseQuantities[warehouseId] !== undefined) {
    return num(item.warehouseQuantities[warehouseId]);
  }
  return 0;
}

/** حرکات یک کالا، جدیدترین اول (با امکان فیلتر اختیاری بر اساس انبار) */
export function stockMovesFor(s: AppState, itemId: string, warehouseId?: string): StockMove[] {
  return s.stockMoves
    .filter((m) => {
      if (m.itemId !== itemId) return false;
      if (warehouseId && warehouseId !== 'all') {
        return (
          m.warehouseId === warehouseId ||
          m.sourceWarehouseId === warehouseId ||
          m.targetWarehouseId === warehouseId
        );
      }
      return true;
    })
    .sort((a, b) => J.jdn(b.date) - J.jdn(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

/** حرکات یک انبار مشخص، جدیدترین اول */
export function warehouseStockMoves(s: AppState, warehouseId: string): StockMove[] {
  return s.stockMoves
    .filter(
      (m) =>
        m.warehouseId === warehouseId ||
        m.sourceWarehouseId === warehouseId ||
        m.targetWarehouseId === warehouseId,
    )
    .sort((a, b) => J.jdn(b.date) - J.jdn(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export function personById(s: AppState, id: string) {
  return s.persons.find((p) => p.id === id) ?? null;
}

export function personLabel(p: Person | null | undefined): string {
  if (!p) return '—';
  if (p.company) return p.company;
  return `${p.firstName} ${p.lastName}`.trim() || p.code;
}

export function personName(s: AppState, id: string): string {
  if (!id) return '—';
  return personLabel(personById(s, id));
}

/** تولید کد یکتا با پیشوند (P-1001، S-1001 ...) */
export function nextCode(prefix: string, existing: string[]): string {
  let max = 1000;
  existing.forEach((c) => {
    const m = String(c || '').match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return `${prefix}-${max + 1}`;
}

/** تغییر موجودی انبار ناشی از یک معامله (dir = 1 اعمال، -1 برگشت) */
export function txStockDelta(tx: Transaction, dir: 1 | -1): Record<string, number> {
  const out: Record<string, number> = {};
  const sign =
    tx.type === 'purchase' || tx.type === 'sale_return'
      ? 1
      : tx.type === 'sale' || tx.type === 'purchase_return'
        ? -1
        : 0;
  if (!sign) return out;
  (tx.items || []).forEach((i) => {
    const name = String(i.name || '').trim();
    if (!name) return;
    out[name] = (out[name] || 0) + sign * dir * num(i.qty);
  });
  return out;
}

/** مبلغ کل یک معامله با احتساب تخفیف و هزینه جانبی */
export function txTotal(items: TxItem[], discount = 0, extraCost = 0): number {
  const base = (items || []).reduce((a, i) => a + num(i.qty) * num(i.price), 0);
  return Math.max(0, base - num(discount) + num(extraCost));
}

export function byCategory(s: AppState, filter: ExpenseFilter = {}): CategorySlice[] {
  const map: Record<string, number> = {};
  filterExpenses(s, filter).forEach((e) => {
    map[e.category] = (map[e.category] || 0) + num(e.amount);
  });
  return Object.keys(map)
    .map((k) => {
      const c = CAT_MAP[k] ?? { label: k, color: '#94A3B8', icon: '📦' };
      return { id: k, label: c.label, color: c.color, icon: c.icon, value: map[k] };
    })
    .sort((a, b) => b.value - a.value);
}

export function monthlySeries(s: AppState, n = 6, filter: ExpenseFilter = {}) {
  return J.lastMonths(n).map((m) => {
    const e = s.expenses.filter((x) => x.date.slice(0, 7) === m.key && matchFlockScope(x.flockId, filter));
    const sa = s.sales.filter((x) => x.date.slice(0, 7) === m.key && matchFlockScope(x.flockId, filter));
    const txs = s.transactions.filter((t) => t.date.slice(0, 7) === m.key && matchFlockScope(t.flockId, filter));

    const tx = sumTransactions(txs);
    return {
      key: m.key,
      label: m.label,
      expense: sum(e, 'amount') + tx.purchase,
      income: sum(sa, 'amount') + tx.revenue,
    };
  });
}

export interface RecentItem {
  kind: 'expense' | 'sale';
  date: string;
  title: string;
  sub: string;
  amount: number;
  icon: string;
  color: string;
}

export function recent(s: AppState, n = 6): RecentItem[] {
  const items: RecentItem[] = [];
  s.expenses.slice(0, 40).forEach((e) => {
    items.push({
      kind: 'expense',
      date: e.date,
      title: e.title,
      sub: CAT_MAP[e.category]?.label ?? '',
      amount: -num(e.amount),
      icon: '💸',
      color: '#EF4444',
    });
  });
  s.sales.slice(0, 40).forEach((x) => {
    items.push({
      kind: 'sale',
      date: x.date,
      title: 'فروش ' + x.type,
      sub: num(x.qtyKg) + ' کیلو',
      amount: num(x.amount),
      icon: '🍗',
      color: '#10B981',
    });
  });
  return items.sort((a, b) => J.jdn(b.date) - J.jdn(a.date)).slice(0, n);
}

export function flockStats(s: AppState, id: string): FlockStats | null {
  const f = flockById(s, id);
  if (!f) return null;
  const recs = s.daily.filter((d) => d.flockId === id).sort(byDateAsc);

  let mort = 0;
  let culled = 0;
  let feed = 0;
  let water = 0;
  let lastW = 0;
  let lastRec: DailyRecord | null = null;

  recs.forEach((r) => {
    mort += num(r.mortality);
    culled += num(r.culled);
    feed += num(r.feedKg);
    water += num(r.waterL);
    if (num(r.avgWeightG) > 0) {
      lastW = num(r.avgWeightG);
      lastRec = r;
    }
  });

  const soldInfo = soldForFlock(s, id, lastW);
  const sold = num(f.soldCount) + soldInfo.count;
  const alive = Math.max(0, num(f.startCount) - mort - culled - sold);
  const end = f.endDate || J.today();
  const age = Math.max(0, J.diff(f.startDate, end)) + num(f.chickAge);

  // بیومس پرندگان زنده فعلی در سالن
  const biomass = (alive * lastW) / 1000;
  // وزن پرندگان فروخته شده (از معاملات و فروش‌ها)
  const soldBiomass = soldInfo.weightKg;
  // کل زیست‌توده تولید شده دوره (پرندگان موجود + پرندگان فروخته شده)
  const totalProducedKg = biomass + soldBiomass;

  // وزن اولیه جوجه‌های ورودی به سالن با استفاده از تنظیمات مزرعه
  const chickWeightKg = (num(s.settings.chickWeightG) || 60) / 1000;
  const initialBiomass = num(f.startCount) * chickWeightKg;
  const gainKg = Math.max(0, totalProducedKg - initialBiomass);

  const tx = sumTransactions(s.transactions.filter((t) => t.flockId === id));
  const exp = sum(s.expenses.filter((e) => e.flockId === id), 'amount') + tx.purchase;
  const rev = sum(s.sales.filter((x) => x.flockId === id), 'amount') + tx.revenue;

  return {
    flock: f,
    age,
    records: recs.length,
    mortality: mort,
    culled,
    alive,
    sold,
    mortalityPct: num(f.startCount) ? ((mort + culled) / num(f.startCount)) * 100 : 0,
    survivalPct: num(f.startCount) ? (alive / num(f.startCount)) * 100 : 0,
    feedKg: feed,
    waterL: water,
    avgWeightG: lastW,
    weightDate: lastRec ? (lastRec as DailyRecord).date : null,
    biomass,
    fcr: gainKg > 0 ? feed / gainKg : 0,
    expenses: exp,
    revenue: rev,
    profit: rev - exp,
    costPerKg: totalProducedKg > 0 ? exp / totalProducedKg : biomass > 0 ? exp / biomass : 0,
    feedPerBird: alive ? feed / alive : 0,
    epef: (age > 0 && gainKg > 0 && feed > 0)
      ? ((num(f.startCount) ? (alive / num(f.startCount)) * 100 : 0) * (lastW / 1000) * 100) / (age * (feed / gainKg))
      : 0,
    waterFeedRatio: feed > 0 ? water / feed : 0,
    adgG: (age > 0 && lastW > ((num(s.settings.chickWeightG) || 60)))
      ? (lastW - (num(s.settings.chickWeightG) || 60)) / age
      : 0,
    feedPerBirdDailyG: (alive > 0 && age > 0) ? (feed * 1000) / (alive * age) : 0,
  };
}

function calcSettlementCore(
  s: AppState,
  filter: ExpenseFilter = {},
  includeExpectedSurplus = true,
): Settlement {
  const isOnlyGeneral = !!(filter.onlyGeneral || filter.flockId === '__general__');
  const targetFlockIds: string[] = [];
  if (!isOnlyGeneral) {
    if (filter.flockId) targetFlockIds.push(filter.flockId);
    if (filter.flockIds?.length) {
      filter.flockIds.forEach((id) => {
        if (!targetFlockIds.includes(id)) targetFlockIds.push(id);
      });
    }
  }

  const txFlockMap = new Map(s.transactions.map((t) => [t.id, t.flockId || '']));

  const exps = filterExpenses(s, filter);
  const totalExp = sum(exps, 'amount');

  // معاملات در همان بازه فیلتر و گله‌ها
  let txs = s.transactions.filter((t) => matchFlockScope(t.flockId, filter));
  if (filter.from) txs = txs.filter((t) => J.jdn(t.date) >= J.jdn(filter.from!));
  if (filter.to) txs = txs.filter((t) => J.jdn(t.date) <= J.jdn(filter.to!));

  // فروش‌های مستقیم
  let sales = s.sales.filter((x) => matchFlockScope(x.flockId, filter));
  if (filter.from) sales = sales.filter((x) => J.jdn(x.date) >= J.jdn(filter.from!));
  if (filter.to) sales = sales.filter((x) => J.jdn(x.date) <= J.jdn(filter.to!));

  // دریافت‌ها و پرداخت‌های مرتبط با همین دامنه (گله / خارج از گله / کل)
  const payments = s.payments.filter((p) => {
    if (filter.from && J.jdn(p.date) < J.jdn(filter.from)) return false;
    if (filter.to && J.jdn(p.date) > J.jdn(filter.to)) return false;
    const pFlockId = p.transactionId ? (txFlockMap.get(p.transactionId) ?? p.flockId ?? '') : (p.flockId || '');
    return matchFlockScope(pFlockId, filter);
  });
  const cashIn = payments.filter((p) => p.kind === 'in').reduce((a, p) => a + num(p.amount), 0);
  const cashOut = payments.filter((p) => p.kind === 'out').reduce((a, p) => a + num(p.amount), 0);

  // آورده‌ها و برداشت‌های همین دامنه
  let contributions = s.contributions.filter((c) => matchFlockScope(c.flockId, filter));
  if (filter.from) contributions = contributions.filter((c) => J.jdn(c.date) >= J.jdn(filter.from!));
  if (filter.to) contributions = contributions.filter((c) => J.jdn(c.date) <= J.jdn(filter.to!));

  // انتقال‌های همین دامنه
  let transfers = s.transfers.filter((t) => matchFlockScope(t.flockId, filter));
  if (filter.from) transfers = transfers.filter((t) => J.jdn(t.date) >= J.jdn(filter.from!));
  if (filter.to) transfers = transfers.filter((t) => J.jdn(t.date) <= J.jdn(filter.to!));

  // استخراج دقیق شرکای مجاز در دامنه انتخابی (جلوگیری مطلق از ورود شرکای گله‌های دیگر)
  const includedPartnerIds = new Set<string>();

  if (targetFlockIds.length > 0) {
    targetFlockIds.forEach((fid) => {
      const f = flockById(s, fid);
      (f?.shares || []).forEach((sh) => {
        if (num(sh.units) > 0 || num(sh.percent) > 0) {
          includedPartnerIds.add(sh.partnerId);
        }
      });
    });
  } else if (!isOnlyGeneral) {
    // حالت کل مزرعه: تمام شرکای عضو هر یک از گله‌ها + شرکای فعال در اسناد
    s.flocks.forEach((f) => {
      (f.shares || []).forEach((sh) => {
        if (num(sh.units) > 0 || num(sh.percent) > 0) includedPartnerIds.add(sh.partnerId);
      });
    });
  }

  // ثبت هر شریکی که واقعاً در اسناد همین دامنه حضور مالی دارد
  exps.forEach((e) => {
    const map = expenseShares(s, e);
    Object.entries(map).forEach(([pid, amt]) => {
      if (Math.abs(num(amt)) > 0) includedPartnerIds.add(pid);
    });
    if (e.paidBy && e.paidBy !== 'fund') includedPartnerIds.add(e.paidBy);
  });
  txs.forEach((t) => {
    if (t.shares && t.shares.length > 0) {
      t.shares.forEach((sh) => {
        if (num(sh.amount) !== 0 || num(sh.percent) > 0) includedPartnerIds.add(sh.partnerId);
      });
    } else if (t.flockId) {
      const fShares = flockSharePercents(s, t.flockId);
      Object.entries(fShares).forEach(([pid, pct]) => {
        if (pct > 0) includedPartnerIds.add(pid);
      });
    }
  });
  sales.forEach((sa) => {
    if (sa.shares && Object.keys(sa.shares).length > 0) {
      Object.entries(sa.shares).forEach(([pid, v]) => {
        if (num(v) > 0) includedPartnerIds.add(pid);
      });
    } else if (sa.flockId) {
      const fShares = flockSharePercents(s, sa.flockId);
      Object.entries(fShares).forEach(([pid, pct]) => {
        if (pct > 0) includedPartnerIds.add(pid);
      });
    }
  });
  contributions.forEach((c) => {
    if (c.partnerId) includedPartnerIds.add(c.partnerId);
  });
  payments.forEach((pay) => {
    if (pay.kind === 'out' && pay.payerId) includedPartnerIds.add(pay.payerId);
    if (pay.kind === 'in' && pay.accountType === 'partner' && pay.partnerId) {
      includedPartnerIds.add(pay.partnerId);
    }
  });
  transfers.forEach((tr) => {
    const from = accountById(s, tr.fromAccountId);
    const to = accountById(s, tr.toAccountId);
    if (from?.kind === 'جیب شریک' && from.partnerId) includedPartnerIds.add(from.partnerId);
    if (to?.kind === 'جیب شریک' && to.partnerId) includedPartnerIds.add(to.partnerId);
  });

  // اگر کل مزرعه انتخاب شده و هنوز هیچ سندی/سهمی ثبت نشده بود
  const activePartnerList =
    targetFlockIds.length === 0 && !isOnlyGeneral && includedPartnerIds.size === 0
      ? s.partners
      : s.partners.filter((p) => includedPartnerIds.has(p.id));

  const rawFlockShares =
    targetFlockIds.length === 1 ? flockSharePercents(s, targetFlockIds[0]) : null;
  const singleFlockShares =
    rawFlockShares && Object.keys(rawFlockShares).length > 0 ? rawFlockShares : null;

  const rawRows: SettlementRow[] = activePartnerList.map((p) => {
    let shareExp = 0;
    let paidDirect = 0;
    exps.forEach((e) => {
      shareExp += num(expenseShares(s, e)[p.id]);
      if (e.paidBy === p.id) paidDirect += num(e.amount);
    });

    // سهم از فروش‌های مستقیم s.sales
    let shareSalesRevenue = 0;
    sales.forEach((sa) => {
      if (sa.shares && Object.keys(sa.shares).length > 0) {
        const entries = Object.entries(sa.shares).filter(([, v]) => num(v) > 0);
        const sumW = entries.reduce((a, [, v]) => a + num(v), 0);
        const w = num(sa.shares[p.id]);
        if (sumW > 0 && w > 0) {
          shareSalesRevenue += (num(sa.amount) * w) / sumW;
        }
      } else if (sa.flockId) {
        const fPct = flockSharePercents(s, sa.flockId)[p.id] || 0;
        shareSalesRevenue += (num(sa.amount) * fPct) / 100;
      } else if (activePartnerList.length > 0) {
        shareSalesRevenue += num(sa.amount) / activePartnerList.length;
      }
    });

    // سهم شریک از خرید و فروش هر معامله — اگر معامله سهم اختصاصی دارد فقط همان شرکا سهم می‌برند (جلوگیری از دوباره‌شماری)
    let shareBuy = 0;
    let shareSell = 0;
    txs.forEach((t) => {
      let amt = 0;
      if (t.shares && t.shares.length > 0) {
        const sh = t.shares.find((x) => x.partnerId === p.id);
        amt = sh ? num(sh.amount) : 0;
      } else if (t.flockId) {
        const fPct = flockSharePercents(s, t.flockId)[p.id] || 0;
        amt = (num(t.total) * fPct) / 100;
      } else if (activePartnerList.length > 0) {
        amt = num(t.total) / activePartnerList.length;
      }

      if (t.type === 'purchase') shareBuy += amt;
      else if (t.type === 'purchase_return') shareBuy -= amt;
      else if (t.type === 'sale') shareSell += amt;
      else if (t.type === 'sale_return') shareSell -= amt;
    });

    const shareRevenue = shareSell + shareSalesRevenue;
    const shareExpenseTotal = shareExp + shareBuy;
    const shareProfit = shareRevenue - shareExpenseTotal;

    const capital = sum(
      contributions.filter((c) => c.partnerId === p.id),
      'amount',
    );
    const shareTx = shareSell - shareBuy;

    // اثر اسناد دریافت/پرداخت: پولی که شریک از جیب داده یا به دست گرفته
    let paidOut = 0;
    let received = 0;
    payments.forEach((pay) => {
      if (pay.kind === 'out' && pay.payerId === p.id) paidOut += num(pay.amount);
      if (pay.kind === 'in' && pay.accountType === 'partner' && pay.partnerId === p.id) {
        received += num(pay.amount);
      }
    });

    // اثر انتقال بین حساب‌ها: پول از جیب شریک خارج یا به آن وارد شود
    transfers.forEach((t) => {
      const from = accountById(s, t.fromAccountId);
      const to = accountById(s, t.toAccountId);
      if (from?.kind === 'جیب شریک' && from.partnerId === p.id) paidOut += num(t.amount);
      if (to?.kind === 'جیب شریک' && to.partnerId === p.id) received += num(t.amount);
    });

    const effectiveShare = singleFlockShares ? (singleFlockShares[p.id] ?? 0) : 0;

    return {
      id: p.id,
      name: p.name,
      share: effectiveShare,
      color: p.color,
      capital,
      paidDirect,
      shareExp,
      shareBuy,
      shareSell,
      shareTx,
      paidOut,
      received,
      shareRevenue,
      shareExpenseTotal,
      shareProfit,
      balance: capital + paidDirect + paidOut - received - shareExp + shareTx,
    };
  });

  // محاسبه درصد سهم موثر تجمیعی وقتی بیش از یک گله یا کل مزرعه انتخاب شده است (بدون رجوع به سهم سراسری منسوخ)
  if (!singleFlockShares && rawRows.length > 0) {
    const turnovers = rawRows.map(
      (r) => Math.abs(r.shareRevenue) + Math.abs(r.shareExpenseTotal) + Math.abs(r.capital),
    );
    const totalTurnover = turnovers.reduce((a, b) => a + b, 0);
    if (totalTurnover > 0) {
      rawRows.forEach((r, idx) => {
        r.share = (turnovers[idx] / totalTurnover) * 100;
      });
    } else {
      const flocksForShareAvg = (targetFlockIds.length > 0
        ? targetFlockIds.map((fid) => flockById(s, fid)).filter(Boolean)
        : isOnlyGeneral
          ? []
          : s.flocks
      ).filter((f) => f && f.shares && f.shares.length > 0);

      if (flocksForShareAvg.length > 0) {
        rawRows.forEach((r) => {
          let sumP = 0;
          flocksForShareAvg.forEach((f) => {
            if (f) sumP += flockSharePercents(s, f.id)[r.id] || 0;
          });
          r.share = sumP / flocksForShareAvg.length;
        });
      } else {
        rawRows.forEach((r) => {
          r.share = 100 / rawRows.length;
        });
      }
    }
  }

  const surplus = rawRows.reduce((a, r) => a + r.balance, 0);
  const txNet = rawRows.reduce((a, r) => a + r.shareTx, 0);

  // محاسبه دقیق سهم مورد انتظار هر شریک از مازاد صندوق به تفکیک هر گله
  if (singleFlockShares) {
    rawRows.forEach((r) => {
      r.expectedShareBalance = (surplus * r.share) / 100;
    });
  } else if (includeExpectedSurplus && rawRows.length > 0) {
    const expectedMap: Record<string, number> = {};
    if (isOnlyGeneral) {
      rawRows.forEach((r) => {
        expectedMap[r.id] = (surplus * r.share) / 100;
      });
    } else {
      const subFlockIds = targetFlockIds.length > 0
        ? targetFlockIds
        : Array.from(
            new Set([
              ...s.flocks.map((f) => f.id),
              ...s.transactions.map((t) => t.flockId).filter(Boolean),
              ...s.expenses.map((e) => e.flockId).filter(Boolean),
            ]),
          );

      subFlockIds.forEach((fid) => {
        const sub = calcSettlementCore(s, { flockId: fid, from: filter.from, to: filter.to }, false);
        sub.rows.forEach((sr) => {
          expectedMap[sr.id] = (expectedMap[sr.id] || 0) + (sub.surplus * sr.share) / 100;
        });
      });

      if (targetFlockIds.length === 0) {
        const genSub = calcSettlementCore(
          s,
          { onlyGeneral: true, from: filter.from, to: filter.to },
          false,
        );
        genSub.rows.forEach((sr) => {
          expectedMap[sr.id] = (expectedMap[sr.id] || 0) + (genSub.surplus * sr.share) / 100;
        });
      }
    }
    rawRows.forEach((r) => {
      r.expectedShareBalance = expectedMap[r.id] ?? (surplus * r.share) / 100;
    });
  }

  return { rows: rawRows, totalExp, surplus, txNet, cashIn, cashOut, cashBalance: cashIn - cashOut };
}

export function settlement(s: AppState, filter: ExpenseFilter = {}): Settlement {
  return calcSettlementCore(s, filter, true);
}

export function alerts(s: AppState): AlertItem[] {
  const out: AlertItem[] = [];

  activeFlocks(s).forEach((f) => {
    const st = flockStats(s, f.id);
    if (!st) return;
    const recs = s.daily
      .filter((d) => d.flockId === f.id)
      .sort(byDateAsc)
      .slice(-7);
    const m7 = sum(recs, 'mortality');

    if (st.alive && m7 / st.alive > 0.012) {
      out.push({
        level: 'danger',
        icon: '⚠️',
        title: 'تلفات بالای گله ' + f.name,
        text: `در ۷ روز گذشته ${m7} قطعه تلف شده است.`,
      });
    }
    if (recs.length === 0) {
      out.push({
        level: 'warn',
        icon: '📝',
        title: 'ثبت روزانه انجام نشده',
        text: `برای گله ${f.name} هیچ رکورد روزانه‌ای ثبت نشده است.`,
      });
    } else {
      const last = recs[recs.length - 1];
      const gap = J.diff(last.date, J.today());
      if (gap > 2) {
        out.push({
          level: 'warn',
          icon: '⏰',
          title: 'ثبت روزانه عقب افتاده',
          text: `${f.name} — آخرین ثبت ${J.ago(last.date)}`,
        });
      }
    }
    if (st.avgWeightG && st.age > 28 && st.avgWeightG < st.age * 60) {
      out.push({
        level: 'warn',
        icon: '⚖️',
        title: 'وزن گله عقب‌تر از انتظار',
        text: `${f.name} — وزن میانگین ${st.avgWeightG} گرم در روز ${st.age}`,
      });
    }
  });

  s.tasks
    .filter((t) => !t.done && J.diff(t.date, J.today()) >= 0)
    .slice(0, 3)
    .forEach((t) => {
      out.push({
        level: 'info',
        icon: '🔔',
        title: t.title,
        text: 'موعد: ' + J.format(t.date, 'long'),
      });
    });

  s.inventory.forEach((i) => {
    if (!i.expiry || i.active === false) return;
    const left = J.diff(J.today(), i.expiry);
    if (left < 0) {
      out.push({
        level: 'danger',
        icon: '⏳',
        title: `${i.name} منقضی شده است`,
        text: `تاریخ انقضا: ${J.format(i.expiry, 'long')}`,
      });
    } else if (left <= 30) {
      out.push({
        level: 'warn',
        icon: '⏳',
        title: `${i.name} نزدیک انقضا`,
        text: `${left} روز تا انقضا — ${J.format(i.expiry, 'long')}`,
      });
    }
  });

  const goodsExpenses = s.expenses.filter((e) => GOODS_CATS.includes(e.category));
  if (goodsExpenses.length && s.transactions.some((t) => t.type === 'purchase')) {
    out.push({
      level: 'warn',
      icon: '⚖️',
      title: 'احتمال دوباره‌شماری خرید',
      text: `${goodsExpenses.length} هزینه از دسته‌های کالایی (دان، جوجه، گوشت، واکسن) ثبت شده — اگر همان خرید در «معاملات» هم هست، سود دو بار کم می‌شود.`,
    });
  }

  const rec = receivables(s);
  if (rec.overdue > 0) {
    out.push({
      level: 'danger',
      icon: '⏳',
      title: 'مطالبات سررسیدگذشته',
      text:
        Math.round(rec.overdue).toLocaleString('en-US') +
        ' تومان از فاکتورهای فروش از سررسید گذشته است.',
    });
  }

  settlement(s).rows.forEach((r) => {
    if (r.balance < -1000000) {
      out.push({
        level: 'info',
        icon: '🧾',
        title: 'بدهی ' + r.name,
        text: 'مانده حساب منفی: ' + Math.round(Math.abs(r.balance)).toLocaleString('en-US') + ' تومان',
      });
    }
  });

  if (!out.length) {
    out.push({
      level: 'ok',
      icon: '✅',
      title: 'همه چیز مرتب است',
      text: 'هشدار فعالی وجود ندارد.',
    });
  }
  return out.slice(0, 5);
}

/* --------------------------- محاسبات خوراک --------------------------- */
export function formulaCost(fm: Formula) {
  let cost = 0;
  let protein = 0;
  let energy = 0;
  let pct = 0;
  (fm.items || []).forEach((it) => {
    const p = num(it.percent);
    pct += p;
    cost += (p / 100) * num(it.pricePerKg);
    protein += (p / 100) * num(it.protein);
    energy += (p / 100) * num(it.energyKcal || 0);
  });
  return { cost, protein, energy, pct };
}

export function batchCost(s: AppState, b: Batch): number {
  if (b.totalCost && num(b.totalCost) > 0) return num(b.totalCost);
  const fm = s.formulas.find((f) => f.id === b.formulaId);
  const rawCost = fm ? formulaCost(fm).cost * num(b.qtyKg) : 0;
  const millingCost = num(b.millingCostPerKg) * num(b.qtyKg);
  return rawCost + millingCost;
}

/* --------------------------- تسویه پیشنهادی --------------------------- */
export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

export function suggestTransfers(rows: Settlement['rows'], surplus = 0): Transfer[] {
  const bal = rows
    .map((r) => ({
      name: r.name,
      v:
        r.balance -
        (r.expectedShareBalance != null ? r.expectedShareBalance : (surplus * num(r.share)) / 100),
    }))
    .filter((r) => Math.abs(r.v) > 1000);

  const debtors = bal.filter((r) => r.v < 0).sort((a, b) => a.v - b.v);
  const creditors = bal.filter((r) => r.v > 0).sort((a, b) => b.v - a.v);

  const out: Transfer[] = [];
  let i = 0;
  let j = 0;
  let guard = 0;
  while (i < debtors.length && j < creditors.length && guard++ < 50) {
    const amt = Math.min(-debtors[i].v, creditors[j].v);
    if (amt > 1000) out.push({ from: debtors[i].name, to: creditors[j].name, amount: Math.round(amt) });
    debtors[i].v += amt;
    creditors[j].v -= amt;
    if (Math.abs(debtors[i].v) < 1000) i++;
    if (Math.abs(creditors[j].v) < 1000) j++;
  }
  return out;
}

/* ------------------ پارت‌های بازرگانی و تجارت گوشت (FEFO) ------------------ */

/** وضعیت انقضا و اولویت‌بندی خروج انبار بر اساس FEFO (First-Expired, First-Out) */
export function getLotFefoStatus(expiryDate: string): {
  daysLeft: number;
  status: 'safe' | 'warning' | 'critical' | 'expired';
  label: string;
  badgeClass: string;
} {
  if (!expiryDate) {
    return { daysLeft: 999, status: 'safe', label: 'بدون انقضا', badgeClass: 'gray' };
  }
  const t = J.today();
  const days = J.diff(t, expiryDate);
  if (days < 0) {
    return { daysLeft: days, status: 'expired', label: `منقضی شده (${Math.abs(days)} روز قبل)`, badgeClass: 'red' };
  }
  if (days <= 30) {
    return { daysLeft: days, status: 'critical', label: `بحرانی (${days} روز)`, badgeClass: 'red' };
  }
  if (days <= 60) {
    return { daysLeft: days, status: 'warning', label: `اولویت خروج (${days} روز)`, badgeClass: 'warn' };
  }
  return { daysLeft: days, status: 'safe', label: `سالم (${days} روز)`, badgeClass: 'green' };
}

/** خلاصه شاخص‌های سودآوری و بهای تمام‌شده یک پارت بازرگانی */
export function lotProfitSummary(lot: TradeLot): {
  remainingKg: number;
  soldKg: number;
  totalCost: number;
  effectiveCostPerKg: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  profitMarginPct: number;
  roiPct: number;
} {
  const initialW = num(lot.initialWeightKg);
  const soldKg = num(lot.soldWeightKg);
  const remainingKg = Math.max(0, initialW - soldKg);

  const buyTotal = initialW * num(lot.buyPricePerKg);
  const totalCost = buyTotal + num(lot.transportCost) + num(lot.storageCost) + num(lot.packagingCost);
  const effectiveCostPerKg =
    lot.effectiveCostPerKg > 0
      ? num(lot.effectiveCostPerKg)
      : initialW > 0
        ? Math.round(totalCost / initialW)
        : num(lot.buyPricePerKg);

  const revenue = (lot.sales || []).reduce((sum, s) => sum + num(s.qtyKg) * num(s.pricePerKg), 0);
  const cogs = Math.round(soldKg * effectiveCostPerKg);
  const grossProfit = revenue - cogs;
  const profitMarginPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0;
  const roiPct = cogs > 0 ? (grossProfit / cogs) * 100 : 0;

  return {
    remainingKg,
    soldKg,
    totalCost,
    effectiveCostPerKg,
    revenue,
    cogs,
    grossProfit,
    profitMarginPct: Math.round(profitMarginPct * 10) / 10,
    roiPct: Math.round(roiPct * 10) / 10,
  };
}

/* ------------------ خزانه‌داری: راس‌گیری چک‌ها و فاکتورها ------------------ */

/** محاسبه راس‌گیری زمانی چک‌ها (میانگین وزنی سررسید به روز و تاریخ موثر) */
export function calculateRaas(
  items: Array<{ amount: number; dueDate: string }>,
  baseDate?: string,
): {
  totalAmount: number;
  averageDays: number;
  effectiveDueDate: string;
} {
  const validItems = items.filter((it) => num(it.amount) > 0 && it.dueDate);
  const totalAmount = validItems.reduce((sum, it) => sum + num(it.amount), 0);
  if (totalAmount <= 0 || validItems.length === 0) {
    const todayStr = J.today();
    return { totalAmount: 0, averageDays: 0, effectiveDueDate: baseDate || todayStr };
  }

  const bDate = baseDate || J.today();
  let weightedDaysSum = 0;

  validItems.forEach((it) => {
    const daysFromBase = J.diff(bDate, it.dueDate);
    weightedDaysSum += num(it.amount) * daysFromBase;
  });

  const averageDays = Math.round(weightedDaysSum / totalAmount);
  const effectiveDueDate = J.addDays(bDate, averageDays);

  return {
    totalAmount,
    averageDays,
    effectiveDueDate,
  };
}
