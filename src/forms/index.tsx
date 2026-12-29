/** همه فرم‌های ثبت/ویرایش — هر کدام یک مودال مستقل */
import { useState } from 'react';
import { FormModal, Field, type FieldDef, type FormValues } from '../components/Form';
import { Modal, useUI } from '../components/Modal';
import { Icon } from '../components/Icon';
import {
  PartnerShareEditor,
  rowsFromFlock,
  toFlockShares,
  validatePartnerShares,
  type PartnerShareRow,
} from '../components/PartnerSharePicker';
import { actions, flockStats, nextCode, num, partnerName, useApp } from '../data/store';
import {
  CHICK_AGE_DEFAULT,
  CHICK_TYPES,
  CATEGORIES,
  GOODS_CATS,
  STOCK_IN_REASONS,
  STOCK_OUT_REASONS,
  CAT_MAP,
  INVENTORY_CATS,
  INVENTORY_CAT_TO_EXPENSE,
  MEAT_TYPES,
  PARTNER_COLORS,
  TASK_TYPES,
  UNITS,
} from '../data/categories';
import { today, addDays } from '../lib/jalali';
import { money, n } from '../lib/format';
import type {
  Contribution,
  Deal,
  Expense,
  Flock,
  InventoryItem,
  Partner,
  Product,
  Sale,
  Task,
  Vaccine,
} from '../data/types';
import { TransactionForm } from './crm';

type NewOf<T> = Omit<T, 'id' | 'createdAt'> & { id?: string };
const asNew = <T,>(o: FormValues) => o as unknown as NewOf<T>;
const asPatch = <T,>(o: FormValues) => o as unknown as Partial<T>;

/* --------------------------------- هزینه -------------------------------- */
export function ExpenseForm({
  id,
  preset,
  onClose,
}: {
  id?: string;
  preset?: { category?: string; flockId?: string };
  onClose: () => void;
}) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.expenses.find((e) => e.id === id) : null;

  const initFlockId = editing?.flockId ?? preset?.flockId ?? '';
  const initFlock = initFlockId ? s.flocks.find((f) => f.id === initFlockId) : null;

  const [shareMode, setShareMode] = useState<'percent' | 'unit'>(() => {
    if (editing?.shareMode) return editing.shareMode;
    if (initFlock?.shareMode === 'unit') return 'unit';
    return 'percent';
  });
  const [shareRows, setShareRows] = useState<PartnerShareRow[]>(() => {
    if (editing?.shares && Object.keys(editing.shares).length > 0) {
      return Object.entries(editing.shares)
        .filter(([, v]) => num(v) > 0)
        .map(([partnerId, value]) => ({ partnerId, value: num(value) }));
    }
    if (initFlock) return rowsFromFlock(initFlock).rows;
    return [];
  });

  const initial: FormValues = editing
    ? { ...editing }
    : {
        date: today(),
        category: preset?.category || 'feed',
        sub: '',
        title: '',
        amount: 0,
        qty: 1,
        unit: 'کیلوگرم',
        vendor: '',
        flockId: preset?.flockId || '',
        paidBy: 'fund',
        split: 'share',
        note: '',
      };

  const fields: FieldDef[] = [
    { name: 'date', label: 'تاریخ (شمسی)', type: 'date', required: true, col: 'half' },
    {
      name: 'category',
      label: 'دسته هزینه',
      type: 'select',
      required: true,
      col: 'half',
      options: CATEGORIES.map((c) => ({ value: c.id, label: `${c.icon}  ${c.label}` })),
      hint: (v) =>
        GOODS_CATS.includes(String(v.category))
          ? 'توجه: خرید کالا بهتر است در «معاملات» ثبت شود؛ ثبت در هر دو جا سود را دو بار کم می‌کند.'
          : undefined,
    },
    {
      name: 'sub',
      label: 'زیر‌دسته',
      type: 'select',
      col: 'half',
      options: (v) => CAT_MAP[String(v.category)]?.subs ?? [],
    },
    {
      name: 'title',
      label: 'عنوان / شرح',
      type: 'text',
      required: true,
      col: 'half',
      placeholder: 'مثلاً خرید ۵۰۰۰ کیلو پیش‌دان',
    },
    { name: 'amount', label: 'مبلغ کل (تومان)', type: 'money', required: true, col: 'half' },
    { name: 'qty', label: 'مقدار', type: 'number', col: 'third' },
    { name: 'unit', label: 'واحد', type: 'select', col: 'third', options: UNITS },
    {
      name: 'flockId',
      label: 'گله مرتبط',
      type: 'select',
      col: 'third',
      options: [
        { value: '', label: 'خارج از گله (عمومی مزرعه)' },
        ...s.flocks.map((f) => ({ value: f.id, label: f.name })),
      ],
    },
    { name: 'vendor', label: 'فروشنده / طرف حساب', type: 'text', col: 'half', placeholder: 'اختیاری' },
    {
      name: 'paidBy',
      label: 'پرداخت‌کننده',
      type: 'select',
      col: 'half',
      options: (values) => {
        const fid = String(values.flockId || '');
        const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
        if (flock?.shares?.length) {
          const memberIds = new Set(flock.shares.map((sh) => sh.partnerId));
          const members = s.partners.filter((p) => memberIds.has(p.id));
          if (members.length > 0) {
            return [{ value: 'fund', label: 'صندوق مشترک' }].concat(
              members.map((p) => ({ value: p.id, label: p.name })),
            );
          }
        }
        return [
          { value: 'fund', label: 'صندوق مشترک' },
          ...s.partners.map((p) => ({ value: p.id, label: p.name })),
        ];
      },
    },
    {
      name: 'split',
      label: 'نحوه تقسیم بین شرکا',
      type: 'select',
      col: 'half',
      options: (values) =>
        values.flockId
          ? [
              { value: 'share', label: 'بر اساس سهم شرکای گله' },
              { value: 'equal', label: 'مساوی بین شرکای گله' },
              { value: 'custom', label: 'تعیین دستی برای همین سند' },
              { value: 'single', label: 'فقط پرداخت‌کننده' },
            ]
          : [
              { value: 'share', label: 'تعیین دستی شرکا (درصدی / سهمی)' },
              { value: 'equal', label: 'مساوی بین شرکای انتخابی' },
              { value: 'single', label: 'فقط پرداخت‌کننده' },
            ],
    },
    { name: 'note', label: 'یادداشت', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش هزینه' : 'ثبت هزینه جدید'}
      fields={fields}
      initial={initial}
      submitText={editing ? 'ذخیره تغییرات' : 'ثبت هزینه'}
      onClose={onClose}
      onChange={(name, value, values) => {
        if (name === 'category') {
          const subs = CAT_MAP[String(value)]?.subs ?? [];
          return { sub: subs[0] ?? '' };
        }
        if (name === 'flockId') {
          const fid = String(value || '');
          const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
          if (flock) {
            const loaded = rowsFromFlock(flock);
            setShareMode(loaded.mode);
            setShareRows(loaded.rows);
            const memberIds = new Set(loaded.rows.map((r) => r.partnerId));
            const curPaidBy = String(values.paidBy || 'fund');
            return {
              split: 'share',
              paidBy: curPaidBy !== 'fund' && !memberIds.has(curPaidBy) ? 'fund' : curPaidBy,
            };
          } else {
            setShareMode('percent');
            setShareRows([]);
            return { split: 'share' };
          }
        }
        if (name === 'split' && value === 'custom') {
          const fid = String(values.flockId || '');
          const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
          if (flock && shareRows.length === 0) {
            const loaded = rowsFromFlock(flock);
            setShareMode(loaded.mode);
            setShareRows(loaded.rows);
          }
        }
      }}
      extra={(values, setValue) => {
        const curFlockId = String(values.flockId || '');
        const curFlock = curFlockId ? s.flocks.find((f) => f.id === curFlockId) : null;
        const curSplit = String(values.split || 'share');
        const curAmt = num(values.amount);

        let partnerWidget = null;
        if (curSplit === 'single') {
          partnerWidget = (
            <div
              className="field full"
              style={{
                background: '#F5F3FF',
                border: '1px solid #DDD6FE',
                borderRadius: 10,
                padding: '10px 14px',
                fontSize: 13,
              }}
            >
              👤 ۱۰۰٪ این هزینه ({money(curAmt)}) فقط بر عهده <b>{partnerName(s, String(values.paidBy))}</b> ثبت می‌شود.
            </div>
          );
        } else if (curFlock && curSplit !== 'custom') {
          const loaded = rowsFromFlock(curFlock);
          const displayRows =
            curSplit === 'equal' && loaded.rows.length > 0
              ? loaded.rows.map((r, i) => ({
                  partnerId: r.partnerId,
                  value:
                    i === loaded.rows.length - 1
                      ? Math.round((100 - Math.round((100 / loaded.rows.length) * 100) / 100 * (loaded.rows.length - 1)) * 100) / 100
                      : Math.round((100 / loaded.rows.length) * 100) / 100,
                }))
              : loaded.rows;
          partnerWidget = (
            <div className="field full">
              <PartnerShareEditor
                readOnly
                partners={s.partners}
                rows={displayRows}
                mode={curSplit === 'equal' ? 'percent' : loaded.mode}
                onChangeMode={() => {}}
                onChangeRows={() => {}}
                totalAmount={curAmt}
                title={`شرکا و سهم آن‌ها در گله «${curFlock.name}»`}
                badgeText={curSplit === 'equal' ? 'مساوی بین شرکای گله' : 'خودکار از گله'}
              />
            </div>
          );
        } else {
          partnerWidget = (
            <div className="field full">
              <PartnerShareEditor
                readOnly={false}
                partners={s.partners}
                rows={shareRows}
                mode={shareMode}
                onChangeMode={setShareMode}
                onChangeRows={setShareRows}
                totalAmount={curAmt}
                title={
                  curFlock
                    ? `تعیین دستی شرکا برای هزینه گله «${curFlock.name}»`
                    : 'شرکا و سهم آن‌ها (خارج از گله / عمومی)'
                }
                badgeText={curFlock ? 'دستی همین سند' : 'ورود دستی'}
              />
            </div>
          );
        }

        return (
          <>
            <div className="field full" style={{ marginBottom: 8 }}>
              <label className="lbl">انتخاب از کالاها و محصولات تعریف‌شده (اختیاری)</label>
              <select
                className="input"
                value=""
                onChange={(e) => {
                  const prod = (s.products || []).find((p) => p.id === e.target.value);
                  if (prod && setValue) {
                    setValue('title', `خرید ${prod.name}`);
                    setValue('sub', prod.name);
                    setValue('unit', prod.unit);
                    if (prod.defaultPrice && num(values.qty) > 0) {
                      setValue('amount', num(values.qty) * num(prod.defaultPrice));
                    }
                    toast(`کالای «${prod.name}» بازخوانی شد`);
                  }
                }}
              >
                <option value="">انتخاب سریع از کاتالوگ کالاها و محصولات...</option>
                {(s.products || [])
                  .filter((p) => p.active !== false)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.category}] {p.name} ({p.unit})
                    </option>
                  ))}
              </select>
            </div>
            {partnerWidget}
          </>
        );
      }}
      onSubmit={(v) => {
        const curFlockId = String(v.flockId || '');
        const curSplit = String(v.split || 'share');
        const data: FormValues = {
          ...v,
          amount: num(v.amount),
          qty: num(v.qty),
        };

        if (curSplit === 'single') {
          if (!v.paidBy || v.paidBy === 'fund') {
            toast('در حالت «فقط پرداخت‌کننده»، نام یک شریک را انتخاب کنید', 'error');
            return false;
          }
          delete data.shares;
          delete data.shareMode;
        } else if (curFlockId && curSplit !== 'custom') {
          const fl = s.flocks.find((f) => f.id === curFlockId);
          if (!fl?.shares?.length) {
            toast('برای این گله هنوز شرکا تعیین نشده‌اند؛ ابتدا شرکای گله را مشخص کنید', 'error');
            return false;
          }
          delete data.shares;
          delete data.shareMode;
        } else {
          // خارج از گله یا حالت دستی برای همین هزینه
          const err = validatePartnerShares(shareRows, shareMode, { requireAtLeastOne: true });
          if (err) {
            toast(err, 'error');
            return false;
          }
          const shareMap: Record<string, number> = {};
          shareRows.forEach((r) => {
            shareMap[r.partnerId] = num(r.value);
          });
          data.shares = shareMap;
          data.shareMode = shareMode;
        }

        if (editing) {
          actions.update('expenses', editing.id, asPatch<Expense>(data));
          toast('هزینه ویرایش شد');
        } else {
          actions.add('expenses', asNew<Expense>(data));
          toast('هزینه ثبت شد');
        }
      }}
    />
  );
}

/* --------------------------------- فروش --------------------------------- */
export function SaleForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.sales.find((x) => x.id === id) : null;

  const initFlock = editing?.flockId ? s.flocks.find((f) => f.id === editing.flockId) : null;
  const [shareMode, setShareMode] = useState<'percent' | 'unit'>(() => {
    if (editing?.shareMode) return editing.shareMode;
    if (initFlock?.shareMode === 'unit') return 'unit';
    return 'percent';
  });
  const [shareRows, setShareRows] = useState<PartnerShareRow[]>(() => {
    if (editing?.shares && Object.keys(editing.shares).length > 0) {
      return Object.entries(editing.shares)
        .filter(([, v]) => num(v) > 0)
        .map(([partnerId, value]) => ({ partnerId, value: num(value) }));
    }
    if (initFlock) return rowsFromFlock(initFlock).rows;
    return [];
  });

  const productTypes = Array.from(
    new Set([
      ...MEAT_TYPES,
      ...(s.products || []).filter((p) => p.category === 'گوشت').map((p) => p.name),
      ...(s.products || []).map((p) => p.name),
    ]),
  );

  const initial: FormValues = editing
    ? { ...editing }
    : {
        date: today(),
        type: productTypes[0] || 'لاشه کامل',
        qtyKg: 0,
        pricePerKg: 0,
        amount: 0,
        buyer: '',
        flockId: '',
        paidTo: 'fund',
        note: '',
      };

  const fields: FieldDef[] = [
    { name: 'date', label: 'تاریخ', type: 'date', required: true, col: 'half' },
    { name: 'type', label: 'نوع محصول / کالا', type: 'select', required: true, col: 'half', options: productTypes },
    { name: 'qtyKg', label: 'وزن / تعداد', type: 'number', required: true, col: 'third' },
    { name: 'pricePerKg', label: 'قیمت واحد', type: 'money', required: true, col: 'third' },
    { name: 'amount', label: 'مبلغ کل', type: 'money', col: 'third', hint: 'خودکار محاسبه می‌شود' },
    { name: 'buyer', label: 'خریدار / طرف حساب', type: 'text', col: 'half' },
    {
      name: 'flockId',
      label: 'گله',
      type: 'select',
      col: 'half',
      options: [
        { value: '', label: 'خارج از گله (عمومی مزرعه)' },
        ...s.flocks.map((f) => ({ value: f.id, label: f.name })),
      ],
    },
    {
      name: 'paidTo',
      label: 'واریز به',
      type: 'select',
      col: 'half',
      options: (values) => {
        const fid = String(values.flockId || '');
        const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
        if (flock?.shares?.length) {
          const memberIds = new Set(flock.shares.map((sh) => sh.partnerId));
          const members = s.partners.filter((p) => memberIds.has(p.id));
          if (members.length > 0) {
            return [{ value: 'fund', label: 'صندوق مشترک' }].concat(
              members.map((p) => ({ value: p.id, label: p.name })),
            );
          }
        }
        return [
          { value: 'fund', label: 'صندوق مشترک' },
          ...s.partners.map((p) => ({ value: p.id, label: p.name })),
        ];
      },
    },
    { name: 'note', label: 'یادداشت', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش فروش' : 'ثبت فروش جدید'}
      fields={fields}
      initial={initial}
      submitText={editing ? 'ذخیره' : 'ثبت فروش'}
      onClose={onClose}
      extra={(values, setValue) => {
        const curFlockId = String(values.flockId || '');
        const curFlock = curFlockId ? s.flocks.find((f) => f.id === curFlockId) : null;
        const totalAmt = num(values.amount) || num(values.qtyKg) * num(values.pricePerKg);
        const flockLoaded = curFlock ? rowsFromFlock(curFlock) : null;

        return (
          <>
            <div className="field full" style={{ marginBottom: 8 }}>
              <label className="lbl">انتخاب سریع از کالاها و محصولات</label>
              <select
                className="input"
                value=""
                onChange={(e) => {
                  const prod = (s.products || []).find((p) => p.id === e.target.value);
                  if (prod && setValue) {
                    setValue('type', prod.name);
                    if (prod.defaultPrice) setValue('pricePerKg', prod.defaultPrice);
                    toast(`محصول «${prod.name}» بازخوانی شد`);
                  }
                }}
              >
                <option value="">انتخاب از کاتالوگ محصولات...</option>
                {(s.products || [])
                  .filter((p) => p.active !== false)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.category}] {p.name} ({p.unit})
                    </option>
                  ))}
              </select>
            </div>

            <div className="field full">
              <PartnerShareEditor
                readOnly={!!(curFlock && flockLoaded?.rows.length)}
                partners={s.partners}
                rows={curFlock && flockLoaded?.rows.length ? flockLoaded.rows : shareRows}
                mode={curFlock && flockLoaded?.rows.length ? flockLoaded.mode : shareMode}
                onChangeMode={setShareMode}
                onChangeRows={setShareRows}
                totalAmount={totalAmt}
                title={
                  curFlock
                    ? `شرکا و سهم آن‌ها در فروش گله «${curFlock.name}»`
                    : 'شرکا و سهم آن‌ها در این فروش (خارج از گله)'
                }
                badgeText={curFlock ? 'خودکار از گله' : 'ورود دستی'}
              />
            </div>
          </>
        );
      }}
      onChange={(name, value, values) => {
        if (name === 'qtyKg' || name === 'pricePerKg') {
          const amount = num(values.qtyKg) * num(values.pricePerKg);
          return { amount };
        }
        if (name === 'flockId') {
          const fid = String(value || '');
          const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
          if (flock) {
            const loaded = rowsFromFlock(flock);
            setShareMode(loaded.mode);
            setShareRows(loaded.rows);
          } else {
            setShareMode('percent');
            setShareRows([]);
          }
        }
      }}
      onSubmit={(v) => {
        const curFlockId = String(v.flockId || '');
        const curFlock = curFlockId ? s.flocks.find((f) => f.id === curFlockId) : null;
        const activeRows = curFlock?.shares?.length ? rowsFromFlock(curFlock).rows : shareRows;
        const activeMode = curFlock?.shares?.length ? rowsFromFlock(curFlock).mode : shareMode;

        const err = validatePartnerShares(activeRows, activeMode, { requireAtLeastOne: true });
        if (err) {
          toast(err, 'error');
          return false;
        }
        const shareMap: Record<string, number> = {};
        activeRows.forEach((r) => {
          shareMap[r.partnerId] = num(r.value);
        });

        const data: FormValues = {
          ...v,
          qtyKg: num(v.qtyKg),
          pricePerKg: num(v.pricePerKg),
          amount: num(v.amount) || num(v.qtyKg) * num(v.pricePerKg),
          shares: shareMap,
          shareMode: activeMode,
        };
        if (editing) {
          actions.update('sales', editing.id, asPatch<Sale>(data));
          toast('فروش ویرایش شد');
        } else {
          actions.add('sales', asNew<Sale>(data));
          toast('فروش ثبت شد');
        }
      }}
    />
  );
}

/* ------------------------------- ثبت روزانه ------------------------------ */
export { DailyForm } from './DailyForm';

/* ------------------------------ واکسیناسیون ------------------------------ */
export function VaccineForm({
  id,
  flockId,
  onClose,
}: {
  id?: string;
  flockId?: string;
  onClose: () => void;
}) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.vaccines.find((v) => v.id === id) : null;

  const initial: FormValues = editing
    ? { ...editing }
    : {
        date: today(),
        flockId: flockId || s.flocks.find((f) => f.status !== 'closed')?.id || '',
        name: '',
        method: 'آب آشامیدنی',
        count: '',
        cost: '',
        vet: '',
        note: '',
      };

  const fields: FieldDef[] = [
    { name: 'date', label: 'تاریخ', type: 'date', required: true, col: 'half' },
    {
      name: 'flockId',
      label: 'گله',
      type: 'select',
      required: true,
      col: 'half',
      options: s.flocks.map((f) => {
        const st = flockStats(s, f.id);
        const aliveText = st ? ` (موجودی زنده: ${n(st.alive)} قطعه)` : '';
        return { value: f.id, label: `${f.name}${aliveText}` };
      }),
    },
    { name: 'name', label: 'نام واکسن', type: 'text', required: true, col: 'half', placeholder: 'نیوکاسل، گامبورو ...' },
    {
      name: 'method',
      label: 'روش مصرف',
      type: 'select',
      col: 'half',
      options: ['قطره چشمی', 'آب آشامیدنی', 'اسپری', 'تزریق'],
    },
    { name: 'count', label: 'تعداد (قطعه)', type: 'number', col: 'third' },
    { name: 'cost', label: 'هزینه', type: 'money', col: 'third' },
    { name: 'vet', label: 'دامپزشک', type: 'text', col: 'third' },
    { name: 'note', label: 'یادداشت', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش واکسیناسیون' : 'ثبت واکسیناسیون'}
      fields={fields}
      initial={initial}
      onClose={onClose}
      onSubmit={(v) => {
        const data: FormValues = {
          ...v,
          count: num(v.count),
          cost: num(v.cost),
        };
        if (editing) {
          actions.update('vaccines', editing.id, asPatch<Vaccine>(data));
        } else {
          actions.add('vaccines', asNew<Vaccine>(data));
          if (num(v.cost) > 0) {
            actions.add('expenses', {
              date: String(v.date),
              category: 'vaccine',
              sub: String(v.name),
              title: 'واکسن ' + String(v.name),
              amount: num(v.cost),
              qty: num(v.count) || 1,
              unit: 'قطعه',
              vendor: '',
              paidBy: 'fund',
              split: 'share',
              flockId: String(v.flockId),
              note: 'ثبت خودکار از بخش واکسیناسیون',
            });
          }
        }
        toast('واکسیناسیون ثبت شد');
      }}
    />
  );
}

/* --------------------------------- کارها -------------------------------- */
export function TaskForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.tasks.find((t) => t.id === id) : null;

  const initial: FormValues = editing
    ? { ...editing }
    : { date: today(), type: 'عمومی', title: '', flockId: '', done: false, note: '' };

  const fields: FieldDef[] = [
    { name: 'date', label: 'تاریخ', type: 'date', required: true, col: 'half' },
    { name: 'type', label: 'نوع', type: 'select', col: 'half', options: TASK_TYPES },
    { name: 'title', label: 'عنوان کار', type: 'text', required: true, col: 'full' },
    {
      name: 'flockId',
      label: 'گله',
      type: 'select',
      col: 'half',
      options: [
        { value: '', label: 'عمومی مزرعه' },
        ...s.flocks.map((f) => ({ value: f.id, label: f.name })),
      ],
    },
    { name: 'done', label: 'انجام شده', type: 'checkbox', col: 'half' },
    { name: 'note', label: 'توضیح', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش کار' : 'کار / یادآور جدید'}
      fields={fields}
      initial={initial}
      onClose={onClose}
      onSubmit={(v) => {
        if (editing) actions.update('tasks', editing.id, asPatch<Task>(v));
        else actions.add('tasks', asNew<Task>(v));
        toast('ذخیره شد');
      }}
    />
  );
}

/* --------------------------------- شرکا --------------------------------- */
export function PartnerForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.partners.find((p) => p.id === id) : null;

  const initial: FormValues = editing
    ? { ...editing }
    : { name: '', phone: '', role: '', color: '#7C3AED', joined: today() };

  const fields: FieldDef[] = [
    { name: 'name', label: 'نام و نام خانوادگی', type: 'text', required: true, col: 'half' },
    { name: 'phone', label: 'موبایل', type: 'text', col: 'half' },
    { name: 'role', label: 'نقش / سمت', type: 'text', col: 'third', placeholder: 'مدیر مالی، فنی ...' },
    { name: 'color', label: 'رنگ', type: 'select', col: 'third', options: PARTNER_COLORS },
    { name: 'joined', label: 'تاریخ عضویت', type: 'date', col: 'third' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش مشخصات شریک' : 'افزودن شریک جدید'}
      fields={fields}
      initial={initial}
      onClose={onClose}
      extra={() => (
        <div className="hint" style={{ marginTop: 8, background: '#F8FAFC', padding: '8px 10px', borderRadius: 8 }}>
          💡 درصد یا میزان سهم هر شریک، به‌صورت کاملاً مجزا و مستقل هنگام تعریف <b>هر گله</b> یا ثبت اسناد خارج از گله مشخص می‌شود.
        </div>
      )}
      onSubmit={(v) => {
        const cleanName = String(v.name || '').trim();
        if (!cleanName) {
          toast('نام شریک الزامی است', 'error');
          return false;
        }
        const data: FormValues = { ...v, name: cleanName, share: 0 };
        if (editing) actions.update('partners', editing.id, asPatch<Partner>(data));
        else actions.add('partners', asNew<Partner>(data));
        toast(editing ? 'مشخصات شریک به‌روزرسانی شد' : 'شریک جدید به فهرست شرکا اضافه شد');
      }}
    />
  );
}

/* ----------------------------- آورده / برداشت ---------------------------- */
export function ContributionForm({
  partnerId,
  onClose,
}: {
  partnerId?: string;
  onClose: () => void;
}) {
  const s = useApp();
  const { toast } = useUI();

  const fields: FieldDef[] = [
    {
      name: 'flockId',
      label: 'گله مرتبط',
      type: 'select',
      col: 'half',
      options: [
        { value: '', label: 'خارج از گله (عمومی مزرعه)' },
        ...s.flocks.map((f) => ({ value: f.id, label: f.name })),
      ],
    },
    {
      name: 'partnerId',
      label: 'شریک',
      type: 'select',
      required: true,
      col: 'half',
      options: (values) => {
        const fid = String(values.flockId || '');
        const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
        if (flock?.shares?.length) {
          const memberIds = new Set(flock.shares.map((sh) => sh.partnerId));
          const members = s.partners.filter((p) => memberIds.has(p.id));
          if (members.length > 0) return members.map((p) => ({ value: p.id, label: p.name }));
        }
        return s.partners.map((p) => ({ value: p.id, label: p.name }));
      },
    },
    { name: 'date', label: 'تاریخ', type: 'date', required: true, col: 'half' },
    { name: 'amount', label: 'مبلغ', type: 'money', required: true, col: 'half' },
    {
      name: 'kind',
      label: 'نوع',
      type: 'select',
      col: 'half',
      options: [
        { value: 'in', label: 'آورده (واریز)' },
        { value: 'out', label: 'برداشت' },
      ],
    },
    { name: 'note', label: 'توضیح', type: 'text', col: 'half' },
  ];

  return (
    <FormModal
      title="ثبت آورده / برداشت شریک"
      fields={fields}
      initial={{
        flockId: '',
        partnerId: partnerId || s.partners[0]?.id || '',
        date: today(),
        kind: 'in',
        amount: 0,
        note: '',
      }}
      onClose={onClose}
      onChange={(name, value, values) => {
        if (name === 'flockId' && value) {
          const flock = s.flocks.find((f) => f.id === String(value));
          const memberIds = new Set((flock?.shares || []).map((sh) => sh.partnerId));
          if (memberIds.size > 0 && !memberIds.has(String(values.partnerId))) {
            return { partnerId: Array.from(memberIds)[0] };
          }
        }
      }}
      onSubmit={(v) => {
        const amt = v.kind === 'out' ? -Math.abs(num(v.amount)) : Math.abs(num(v.amount));
        actions.add('contributions', {
          partnerId: String(v.partnerId),
          flockId: String(v.flockId || ''),
          date: String(v.date),
          amount: amt,
          note: String(v.note ?? ''),
        } as Contribution);
        toast('ثبت شد');
      }}
    />
  );
}

/* --------------------------------- گله ---------------------------------- */
export function FlockForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.flocks.find((f) => f.id === id) : null;

  const [name, setName] = useState(editing?.name || '');
  const [code, setCode] = useState(editing?.code || 'F-' + (s.flocks.length + 1));
  const [breed, setBreed] = useState(editing?.breed || 'B.U.T 6');
  const [hall, setHall] = useState(editing?.hall || 'سالن ۱');
  const [startDate, setStartDate] = useState(editing?.startDate || today());
  const [startCount, setStartCount] = useState(num(editing?.startCount));
  const [chickType, setChickType] = useState(editing?.chickType || CHICK_TYPES[0]);
  const [chickAge, setChickAge] = useState(
    num(editing?.chickAge) || CHICK_AGE_DEFAULT[CHICK_TYPES[0]],
  );
  const [status, setStatus] = useState(editing?.status || 'active');
  const [endDate, setEndDate] = useState(editing?.endDate || '');
  const [notes, setNotes] = useState(editing?.notes || '');
  const [shareMode, setShareMode] = useState<'unit' | 'percent'>(
    editing?.shareMode === 'unit' ? 'unit' : 'percent',
  );
  const [rows, setRows] = useState<PartnerShareRow[]>(() => {
    if (editing?.shares?.length) {
      return editing.shares
        .filter((x) => num(x.units) > 0 || num(x.percent) > 0)
        .map((x) => ({
          partnerId: x.partnerId,
          value: editing.shareMode === 'unit' ? num(x.units) : num(x.percent),
        }));
    }
    return [];
  });

  const save = () => {
    if (!name.trim()) {
      toast('نام گله را وارد کنید', 'error');
      return;
    }

    const shareErr = validatePartnerShares(rows, shareMode, { requireAtLeastOne: true });
    if (shareErr) {
      toast(shareErr, 'error');
      return;
    }

    const shares = toFlockShares(rows, shareMode);

    const data = {
      name: name.trim(),
      code,
      breed,
      hall,
      startDate,
      startCount: num(startCount),
      chickType,
      chickAge: num(chickAge),
      status,
      endDate: status === 'closed' ? endDate : '',
      notes,
      shares,
      shareMode,
    };

    if (editing) actions.update('flocks', editing.id, data as Partial<Flock>);
    else actions.add('flocks', { ...data, soldCount: 0 } as unknown as Flock);
    toast('گله ذخیره شد');
    onClose();
  };

  return (
    <Modal
      title={editing ? 'ویرایش گله' : 'ایجاد گله جدید'}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" type="button" onClick={onClose}>
            انصراف
          </button>
          <button className="btn primary" type="button" onClick={save}>
            {editing ? 'ذخیره تغییرات' : 'ثبت گله'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        {editing ? (() => {
          const st = flockStats(s, editing.id);
          if (!st) return null;
          return (
            <div className="field full" style={{ background: '#F5F3FF', border: '1px solid #DDD6FE', padding: '10px 14px', borderRadius: 10 }}>
              <div style={{ fontSize: 12, color: '#6D28D9', fontWeight: 600, marginBottom: 6 }}>📊 آمار زنده گله «{editing.name}»:</div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13 }}>
                <span>تعداد اولیه شروع: <b>{n(st.flock.startCount)} قطعه</b></span>
                <span>تلفات و حذفی: <b style={{ color: '#DC2626' }}>{n(st.mortality + st.culled)} قطعه</b></span>
                <span>فروش‌رفته (معاملات): <b style={{ color: '#2563EB' }}>{n(st.sold)} قطعه</b></span>
                <span>موجودی زنده فعلی: <b style={{ color: '#059669', fontSize: 15 }}>{n(st.alive)} قطعه</b></span>
              </div>
            </div>
          );
        })() : null}
        <div className="field full">
          <label className="lbl">نام گله / دوره</label>
          <input
            className="input"
            id="fld-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="گله ۳ — زمستان ۱۴۰۵"
          />
        </div>
        <div className="field third">
          <label className="lbl">کد</label>
          <input className="input" value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
        <div className="field third">
          <label className="lbl">نژاد</label>
          <input className="input" value={breed} onChange={(e) => setBreed(e.target.value)} />
        </div>
        <div className="field third">
          <label className="lbl">سالن</label>
          <input
            className="input"
            list="flock-halls-list"
            value={hall}
            onChange={(e) => setHall(e.target.value)}
            placeholder="انتخاب یا تایپ سالن"
          />
          <datalist id="flock-halls-list">
            {s.halls.map((h) => (
              <option key={h.id} value={h.name}>
                {h.code} — ظرفیت {n(h.capacity)}
              </option>
            ))}
          </datalist>
        </div>

        <Field
          def={{
            name: 'startDate',
            label: 'تاریخ ورود به سالن',
            type: 'date',
            col: 'half',
            required: true,
          }}
          values={{ startDate }}
          setValue={(_n, v) => setStartDate(String(v))}
        />
        <div className="field half">
          <label className="lbl">تعداد اولیه</label>
          <input
            className="input num"
            inputMode="numeric"
            id="fld-startCount"
            value={startCount ? String(startCount) : ''}
            onChange={(e) => setStartCount(num(e.target.value))}
          />
        </div>

        <div className="field half">
          <label className="lbl">نوع جوجه</label>
          <select
            className="input"
            id="fld-chickType"
            value={chickType}
            onChange={(e) => {
              setChickType(e.target.value);
              setChickAge(CHICK_AGE_DEFAULT[e.target.value] ?? 1);
            }}
          >
            {CHICK_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="field half">
          <label className="lbl">سن جوجه هنگام ورود (روز)</label>
          <input
            className="input num"
            inputMode="numeric"
            id="fld-chickAge"
            value={chickAge ? String(chickAge) : ''}
            onChange={(e) => setChickAge(num(e.target.value))}
          />
        </div>

        <div className="field half">
          <label className="lbl">وضعیت</label>
          <select
            className="input"
            value={status}
            onChange={(e) => setStatus(e.target.value as 'active' | 'closed')}
          >
            <option value="active">در حال پرورش</option>
            <option value="closed">بسته شده</option>
          </select>
        </div>
        {status === 'closed' ? (
          <Field
            def={{ name: 'endDate', label: 'تاریخ پایان', type: 'date', col: 'half' }}
            values={{ endDate }}
            setValue={(_n, v) => setEndDate(String(v))}
          />
        ) : null}

        <div className="field full">
          <label className="lbl">توضیحات</label>
          <textarea
            className="input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </div>

      <PartnerShareEditor
        partners={s.partners}
        rows={rows}
        mode={shareMode}
        onChangeMode={setShareMode}
        onChangeRows={setRows}
        title="شرکای این گله و سهم آن‌ها"
        badgeText={rows.length > 0 ? `${n(rows.length)} شریک منتخب` : undefined}
      />
    </Modal>
  );
}

export function InventoryItemForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.inventory.find((i) => i.id === id) : null;

  const initial: FormValues = editing
    ? { ...editing }
    : {
        code: nextCode('K', s.inventory.map((i) => i.code)),
        name: '',
        cat: INVENTORY_CATS[0],
        unit: UNITS[0],
        qty: 0,
        entryDate: today(),
        min: 0,
        pricePerKg: 0,
        active: true,
        recordExpense: false,
        flockId: '',
        note: '',
        expiry: '',
      };

  const cats = Array.from(new Set([...INVENTORY_CATS, ...(s.settings.itemCats || [])]));
  const units = Array.from(new Set([...UNITS, ...(s.settings.units || [])]));

  const fields: FieldDef[] = [
    { name: 'code', label: 'کد کالا', type: 'text', col: 'third', hint: 'خودکار' },
    { name: 'name', label: 'نام کالا', type: 'text', required: true, col: 'half' },
    { name: 'active', label: 'کالا فعال است', type: 'checkbox', col: 'third' },
    { name: 'cat', label: 'دسته', type: 'select', col: 'half', options: cats },
    { name: 'unit', label: 'واحد', type: 'select', col: 'half', options: units },
    { name: 'qty', label: 'موجودی فعلی', type: 'number', col: 'third' },
    { name: 'min', label: 'حد هشدار', type: 'number', col: 'third' },
    { name: 'pricePerKg', label: 'قیمت واحد (تومان)', type: 'money', col: 'third' },
    ...(!editing
      ? [
          {
            name: 'warehouseId',
            label: 'انبار استقرار موجودی اولیه',
            type: 'select' as const,
            col: 'half' as const,
            options: (s.warehouses || []).map((w) => ({
              value: w.id,
              label: `${w.name} (${w.code})`,
            })),
          },
          {
            name: 'entryDate',
            label: 'تاریخ ورود / موجودی اولیه',
            type: 'date' as const,
            col: 'half' as const,
            hint: 'جهت درج در کاردکس گردش انبار',
          },
          {
            name: 'recordExpense',
            label: 'آیا خرید اولیه به عنوان هزینه در حسابداری ثبت شود؟',
            type: 'checkbox' as const,
            col: 'full' as const,
          },
        ]
      : []),
    {
      name: 'expiry',
      label: 'تاریخ انقضا',
      type: 'date',
      col: 'half',
      hint: 'برای دارو و واکسن — اختیاری',
    },
    { name: 'note', label: 'توضیحات', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش کالا' : 'افزودن کالای جدید'}
      fields={fields}
      initial={initial}
      onClose={onClose}
      extra={(_v, setValue) => (
        <>
          <div className="field full" style={{ marginBottom: 8 }}>
            <label className="lbl">بازخوانی از کالاها و محصولات تعریف‌شده (اختیاری)</label>
            <select
              className="input"
              value=""
              onChange={(e) => {
                const prod = (s.products || []).find((p) => p.id === e.target.value);
                if (prod && setValue) {
                  setValue('name', prod.name);
                  if (prod.category) setValue('cat', prod.category);
                  if (prod.unit) setValue('unit', prod.unit);
                  if (prod.defaultPrice) setValue('pricePerKg', prod.defaultPrice);
                  toast(`مشخصات «${prod.name}» بازخوانی شد`);
                }
              }}
            >
              <option value="">انتخاب از کاتالوگ کالاها و محصولات...</option>
              {(s.products || [])
                .filter((p) => p.active !== false)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.category}] {p.name} ({p.unit})
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-2" style={{ gap: 8, marginTop: 10 }}>
            <AddInline
              label="دسته جدید"
              placeholder="مثلاً بسته‌بندی"
              onAdd={(val) => {
                actions.setSettings({ itemCats: Array.from(new Set([...(s.settings.itemCats || []), val])) });
                setValue('cat', val);
              }}
            />
            <AddInline
              label="واحد جدید"
              placeholder="مثلاً کارتن"
              onAdd={(val) => {
                actions.setSettings({ units: Array.from(new Set([...(s.settings.units || []), val])) });
                setValue('unit', val);
              }}
            />
          </div>
        </>
      )}
      onSubmit={(v) => {
        const data: FormValues = {
          ...v,
          qty: num(v.qty),
          min: num(v.min),
          pricePerKg: num(v.pricePerKg),
          active: v.active !== false,
        };
        if (editing) {
          actions.update('inventory', editing.id, asPatch<InventoryItem>(data));
        } else {
          const initialWhId = String(v.warehouseId || s.warehouses?.[0]?.id || '');
          const newItem = asNew<InventoryItem>({
            ...data,
            warehouseQuantities:
              initialWhId && num(data.qty) > 0 ? { [initialWhId]: num(data.qty) } : {},
          });
          actions.add('inventory', newItem);
          if (num(newItem.qty) > 0) {
            actions.addInitialStockMove(newItem, String(v.entryDate || today()), undefined, initialWhId);
          }
          if (v.recordExpense && num(newItem.qty) * num(newItem.pricePerKg) > 0) {
            actions.add('expenses', {
              date: String(v.entryDate || today()),
              category: INVENTORY_CAT_TO_EXPENSE[newItem.cat] || 'other',
              sub: newItem.name,
              title: `خرید اولیه ${n(num(newItem.qty))} ${newItem.unit} ${newItem.name}`,
              amount: num(newItem.qty) * num(newItem.pricePerKg),
              qty: num(newItem.qty),
              unit: newItem.unit,
              vendor: '',
              paidBy: 'fund',
              split: 'share',
              flockId: '',
              note: 'ثبت خودکار همزمان با تعریف اولیه کالا در انبار',
            });
          }
        }
        toast('کالا ذخیره شد');
      }}
    />
  );
}

/** ورودی کوچک «افزودن مورد جدید» (دسته/واحد/نوع حساب) */
export function AddInline({
  label,
  placeholder,
  onAdd,
}: {
  label: string;
  placeholder: string;
  onAdd: (value: string) => void;
}) {
  const [val, setVal] = useState('');
  return (
    <div className="field full">
      <label className="lbl">{label}</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className="input"
          value={val}
          placeholder={placeholder}
          onChange={(e) => setVal(e.target.value)}
        />
        <button
          className="btn sm"
          type="button"
          onClick={() => {
            const v = val.trim();
            if (!v) return;
            onAdd(v);
            setVal('');
          }}
        >
          <Icon name="plus" size={14} /> افزودن
        </button>
      </div>
    </div>
  );
}

export function InventoryMoveForm({
  itemId,
  onClose,
}: {
  itemId?: string;
  onClose: () => void;
}) {
  const s = useApp();
  const { toast, open } = useUI();

  const [opKind, setOpKind] = useState<'in' | 'out' | 'transfer'>('in');
  const [selectedItemId, setSelectedItemId] = useState<string>(
    itemId || s.inventory[0]?.id || '',
  );
  const [sourceWhId, setSourceWhId] = useState<string>(s.warehouses?.[0]?.id || '');
  const [targetWhId, setTargetWhId] = useState<string>(
    s.warehouses?.[1]?.id || s.warehouses?.[0]?.id || '',
  );
  const [qty, setQty] = useState<number>(0);
  const [date, setDate] = useState<string>(today());
  const [refId, setRefId] = useState<string>('');
  const [batchNo, setBatchNo] = useState<string>('');
  const [reason, setReason] = useState<string>(STOCK_IN_REASONS[0]);
  const [note, setNote] = useState<string>('');

  const currentItem = s.inventory.find((i) => i.id === selectedItemId);
  const unit = currentItem?.unit || 'واحد';

  const sourceWhStock =
    currentItem && sourceWhId ? num(currentItem.warehouseQuantities?.[sourceWhId] || 0) : 0;
  const targetWhStock =
    currentItem && targetWhId ? num(currentItem.warehouseQuantities?.[targetWhId] || 0) : 0;
  const totalItemStock = currentItem ? num(currentItem.qty) : 0;

  const handleOpChange = (newOp: 'in' | 'out' | 'transfer') => {
    setOpKind(newOp);
    if (newOp === 'in') setReason(STOCK_IN_REASONS[0]);
    else if (newOp === 'out') setReason(STOCK_OUT_REASONS[0]);
    else setReason('انتقال به انبار دیگر');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentItem) {
      toast('لطفاً یک کالا را انتخاب کنید', 'error');
      return;
    }
    const q = num(qty);
    if (q <= 0) {
      toast('مقدار وارد شده باید بیشتر از صفر باشد', 'error');
      return;
    }

    if (opKind === 'in') {
      if (!targetWhId) {
        toast('انتخاب انبار مقصد برای ورود کالا الزامی است', 'error');
        return;
      }
      if (reason === 'خرید ثبت‌شده از مسیر معاملات') {
        toast(
          'خریدهای جدید باید از منوی «معاملات ← خرید» ثبت شوند تا طرف‌حساب و بهای تمام‌شده ثبت گردد',
          'error',
        );
        return;
      }
      const tgtWh = s.warehouses.find((w) => w.id === targetWhId);
      actions.adjustStock(
        { [currentItem.name.trim()]: q },
        {
          date,
          reason,
          refType: 'manual',
          refId,
          warehouseId: targetWhId,
          warehouseName: tgtWh?.name,
          targetWarehouseId: targetWhId,
          targetWarehouseName: tgtWh?.name,
          batchNo: batchNo || undefined,
          invoiceNo: refId || undefined,
          note: note || undefined,
        },
      );
      toast(
        `ورود ${n(q)} ${unit} «${currentItem.name}» به ${tgtWh?.name || 'انبار مقصد'} ثبت شد`,
      );
      onClose();
    } else if (opKind === 'out') {
      if (!sourceWhId) {
        toast('انتخاب انبار مبدأ برای خروج کالا الزامی است', 'error');
        return;
      }
      const srcWh = s.warehouses.find((w) => w.id === sourceWhId);
      if (q > sourceWhStock && totalItemStock < q) {
        toast(`موجودی کالا کافی نیست (موجودی کل مزرعه: ${n(totalItemStock)} ${unit})`, 'error');
        return;
      }
      actions.adjustStock(
        { [currentItem.name.trim()]: -q },
        {
          date,
          reason,
          refType: 'manual',
          refId,
          warehouseId: sourceWhId,
          warehouseName: srcWh?.name,
          sourceWarehouseId: sourceWhId,
          sourceWarehouseName: srcWh?.name,
          batchNo: batchNo || undefined,
          invoiceNo: refId || undefined,
          note: note || undefined,
        },
      );
      toast(
        `خروج ${n(q)} ${unit} «${currentItem.name}» از ${srcWh?.name || 'انبار مبدأ'} ثبت شد`,
      );
      onClose();
    } else if (opKind === 'transfer') {
      if (!sourceWhId || !targetWhId) {
        toast('انتخاب هر دو انبار مبدأ و مقصد برای انتقال الزامی است', 'error');
        return;
      }
      if (sourceWhId === targetWhId) {
        toast('انبار مبدأ و مقصد نمی‌توانند یکسان باشند', 'error');
        return;
      }
      const srcWh = s.warehouses.find((w) => w.id === sourceWhId);
      const tgtWh = s.warehouses.find((w) => w.id === targetWhId);
      const ok = actions.transferStock(currentItem.id, sourceWhId, targetWhId, q, {
        date,
        batchNo: batchNo || undefined,
        refId: refId || undefined,
        note: note || undefined,
      });
      if (ok) {
        toast(
          `انتقال ${n(q)} ${unit} «${currentItem.name}» از ${srcWh?.name} به ${tgtWh?.name} با موفقیت ثبت گردید`,
        );
        onClose();
      } else {
        toast('خطا در انجام عملیات انتقال بین انبارها', 'error');
      }
    }
  };

  return (
    <Modal title="ورود، خروج و انتقال انبار" onClose={onClose} size="md">
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* انتخاب نوع عملیات */}
        <div style={{ display: 'flex', gap: 8, background: '#F1F5F9', padding: 4, borderRadius: 10 }}>
          <button
            type="button"
            className={`btn sm ${opKind === 'in' ? 'primary' : 'ghost'}`}
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={() => handleOpChange('in')}
          >
            <Icon name="upload" size={14} /> ورود به انبار
          </button>
          <button
            type="button"
            className={`btn sm ${opKind === 'out' ? 'primary' : 'ghost'}`}
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={() => handleOpChange('out')}
          >
            <Icon name="download" size={14} /> خروج از انبار
          </button>
          <button
            type="button"
            className={`btn sm ${opKind === 'transfer' ? 'primary' : 'ghost'}`}
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={() => handleOpChange('transfer')}
          >
            <Icon name="exchange" size={14} /> انتقال بین انبارها
          </button>
        </div>

        {/* انتخاب کالا */}
        <div className="field">
          <label className="lbl">کالا *</label>
          <select
            className="input"
            value={selectedItemId}
            onChange={(e) => setSelectedItemId(e.target.value)}
            required
          >
            {s.inventory.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.code || 'بدون کد'}) — موجودی کل: {n(i.qty)} {i.unit}
              </option>
            ))}
          </select>
          {currentItem && (
            <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 4 }}>
              موجودی کل مزرعه: <b>{n(totalItemStock)} {unit}</b>
            </div>
          )}
        </div>

        {/* انتخاب انبارها بر اساس نوع عملیات */}
        <div className="grid grid-2" style={{ gap: 10 }}>
          {(opKind === 'out' || opKind === 'transfer') && (
            <div className="field">
              <label className="lbl">انبار مبدأ (الزامی) *</label>
              <select
                className="input"
                value={sourceWhId}
                onChange={(e) => setSourceWhId(e.target.value)}
                required
              >
                <option value="">-- انتخاب انبار مبدأ --</option>
                {s.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
              {sourceWhId && (
                <div style={{ fontSize: 11, color: '#475569', marginTop: 3 }}>
                  موجودی در این انبار: <b>{n(sourceWhStock)} {unit}</b>
                </div>
              )}
            </div>
          )}

          {(opKind === 'in' || opKind === 'transfer') && (
            <div className="field">
              <label className="lbl">انبار مقصد (الزامی) *</label>
              <select
                className="input"
                value={targetWhId}
                onChange={(e) => setTargetWhId(e.target.value)}
                required
              >
                <option value="">-- انتخاب انبار مقصد --</option>
                {s.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
              {targetWhId && (
                <div style={{ fontSize: 11, color: '#475569', marginTop: 3 }}>
                  موجودی فعلی در مقصد: <b>{n(targetWhStock)} {unit}</b>
                </div>
              )}
            </div>
          )}
        </div>

        {/* علت حرکت */}
        {opKind !== 'transfer' ? (
          <div className="field">
            <label className="lbl">علت {opKind === 'in' ? 'ورود' : 'خروج'} *</label>
            <select
              className="input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            >
              {(opKind === 'in' ? STOCK_IN_REASONS : STOCK_OUT_REASONS).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="field">
            <label className="lbl">نوع عملیات</label>
            <input className="input" value="انتقال بین انبارها" readOnly style={{ background: '#F8FAFC' }} />
          </div>
        )}

        {/* هشدار تفکیک خرید از ورود انبار */}
        {opKind === 'in' && reason === 'خرید ثبت‌شده از مسیر معاملات' && (
          <div
            style={{
              background: '#FEF2F2',
              border: '1px solid #FCA5A5',
              borderRadius: 8,
              padding: '10px 12px',
              color: '#991B1B',
              fontSize: 12,
              lineHeight: 1.6,
            }}
          >
            <b>⚠️ اصل تفکیک خرید از ورود دستی انبار:</b>
            <div>
              ثبت خرید کالا باید منحصراً از بخش <b>«معاملات ← خرید»</b> انجام گیرد تا سند مالی، بدهی فروشنده و بهای تمام‌شده ثبت شود.
              با تأیید خرید در معاملات، موجودی کالا به‌صورت خودکار در انبار انتخابی افزایش می‌یابد. ثبت مجدد در این فرم، موجودی را دوبار اضافه خواهد کرد!
            </div>
            <button
              type="button"
              className="btn sm"
              style={{ marginTop: 8, background: '#DC2626', color: '#FFF' }}
              onClick={() => {
                onClose();
                open(<TransactionForm presetType="purchase" onClose={onClose} />);
              }}
            >
              انتقال به ثبت خرید در بخش معاملات ➔
            </button>
          </div>
        )}

        {/* مقدار، تاریخ، بچ و سند مرجع */}
        <div className="grid grid-2" style={{ gap: 10 }}>
          <div className="field">
            <label className="lbl">مقدار ({unit}) *</label>
            <input
              className="input"
              type="number"
              min="0.001"
              step="any"
              placeholder="۰"
              value={qty || ''}
              onChange={(e) => setQty(num(e.target.value))}
              required
            />
          </div>
          <div className="field">
            <label className="lbl">تاریخ *</label>
            <input
              className="input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="grid grid-2" style={{ gap: 10 }}>
          <div className="field">
            <label className="lbl">شماره سند یا مرجع</label>
            <input
              className="input"
              placeholder="مثلاً شماره حواله، فاکتور یا رسید"
              value={refId}
              onChange={(e) => setRefId(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="lbl">شماره محموله یا بچ</label>
            <input
              className="input"
              placeholder="اختیاری — جهت ردیابی سری"
              value={batchNo}
              onChange={(e) => setBatchNo(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label className="lbl">توضیحات تکمیلی</label>
          <input
            className="input"
            placeholder="یادداشت و جزئیات بیشتر..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 10 }}>
          <button type="button" className="btn ghost" onClick={onClose}>
            انصراف
          </button>
          <button type="submit" className="btn primary">
            ثبت {opKind === 'in' ? 'ورود به انبار' : opKind === 'out' ? 'خروج از انبار' : 'انتقال بین انبارها'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------ معامله دلالی ----------------------------- */
export function DealForm({ onClose }: { onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();

  const fields: FieldDef[] = [
    { name: 'date', label: 'تاریخ', type: 'date', required: true, col: 'half' },
    {
      name: 'partnerId',
      label: 'شریک انجام‌دهنده',
      type: 'select',
      required: true,
      col: 'half',
      options: s.partners.map((p) => ({ value: p.id, label: p.name })),
    },
    { name: 'item', label: 'کالا / موضوع', type: 'text', required: true, col: 'full', placeholder: 'مثلاً ۵ تن ذرت' },
    { name: 'qty', label: 'مقدار', type: 'number', col: 'third' },
    { name: 'unit', label: 'واحد', type: 'select', col: 'third', options: UNITS },
    { name: 'commission', label: 'کمیسیون', type: 'money', col: 'third' },
    { name: 'buyPrice', label: 'قیمت خرید (واحد)', type: 'money', col: 'half' },
    { name: 'sellPrice', label: 'قیمت فروش (واحد)', type: 'money', col: 'half' },
    { name: 'note', label: 'یادداشت', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title="ثبت معامله / دلالی"
      fields={fields}
      initial={{
        date: today(),
        partnerId: s.partners[0]?.id || '',
        item: '',
        qty: 0,
        unit: 'کیلوگرم',
        commission: 0,
        buyPrice: 0,
        sellPrice: 0,
        note: '',
      }}
      onClose={onClose}
      extra={(v) => {
        const profit = (num(v.sellPrice) - num(v.buyPrice)) * num(v.qty) + num(v.commission);
        return (
          <div className="hint" style={{ marginTop: 8 }}>
            سود تخمینی این معامله:{' '}
            <b style={{ color: profit >= 0 ? '#059669' : '#DC2626' }}>{money(profit)}</b>
          </div>
        );
      }}
      onSubmit={(v) => {
        actions.add('deals', {
          date: String(v.date),
          partnerId: String(v.partnerId),
          item: String(v.item),
          qty: num(v.qty),
          unit: String(v.unit),
          buyPrice: num(v.buyPrice),
          sellPrice: num(v.sellPrice),
          commission: num(v.commission),
          note: String(v.note ?? ''),
        } as Deal);
        toast('معامله ثبت شد');
      }}
    />
  );
}

/* -------------------------- بچ خوراک و فرمولاسیون ------------------------- */
export { BatchForm, FormulaForm, FEED_STAGE_LABELS } from './FeedForms';

/** تاریخ پیش‌فرض برای فرم‌های وابسته به گله */
export const defaultFlockDate = (startDate: string, days: number) => addDays(startDate, days);

/* --------------------------- کالاها و محصولات --------------------------- */
export function ProductForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.products?.find((p) => p.id === id) : null;
  const [customCats, setCustomCats] = useState<string[]>([]);

  const baseCats = Array.from(
    new Set([
      'جوجه',
      'گوشت',
      'دان و خوراک',
      'دارو و واکسن',
      'لوازم و تجهیزات',
      'بسته‌بندی',
      ...(s.settings.productCategories || []),
      ...(s.products || []).map((p) => p.category).filter(Boolean),
    ]),
  );

  const units = Array.from(new Set([...UNITS, ...(s.settings.units || [])]));

  const initial: FormValues = editing
    ? { ...editing }
    : {
        code: nextCode('PRD', (s.products || []).map((p) => p.code || '')),
        category: baseCats[0] || 'جوجه',
        name: '',
        unit: 'قطعه',
        defaultPrice: 0,
        active: true,
        note: '',
      };

  const fields: FieldDef[] = [
    { name: 'code', label: 'کد کالا', type: 'text', col: 'third', hint: 'خودکار' },
    {
      name: 'category',
      label: 'دسته کالا',
      type: 'select',
      required: true,
      col: 'third',
      options: (values) => {
        const set = new Set([...baseCats, ...customCats]);
        if (values.category) set.add(String(values.category).trim());
        return Array.from(set);
      },
      hint: 'برای افزودن دسته جدید از کادر پایین فرم استفاده کنید',
    },
    {
      name: 'unit',
      label: 'واحد شمارش / سنجش',
      type: 'select',
      required: true,
      col: 'third',
      options: (values) => {
        const set = new Set(units);
        if (values.unit) set.add(String(values.unit).trim());
        return Array.from(set);
      },
    },
    {
      name: 'name',
      label: 'نام کالا / محصول',
      type: 'text',
      required: true,
      col: 'half',
      placeholder: 'مثلاً یک روزه، لاشه، سینه با پوست، ذرت...',
    },
    {
      name: 'defaultPrice',
      label: 'قیمت پیش‌فرض (تومان - اختیاری)',
      type: 'money',
      col: 'half',
    },
    {
      name: 'active',
      label: 'این کالا فعال است و در لیست‌ها نمایش داده شود',
      type: 'checkbox',
      col: 'full',
    },
    { name: 'note', label: 'توضیحات / مشخصات فنی', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش کالا / محصول' : 'تعریف کالا و محصول جدید'}
      fields={fields}
      initial={initial}
      onClose={onClose}
      extra={(_v, setValue) => (
        <div className="grid grid-2" style={{ gap: 8, marginTop: 10 }}>
          <AddInline
            label="تعریف دسته جدید"
            placeholder="مثلاً آلایش، پر، مکمل..."
            onAdd={(val) => {
              const updated = Array.from(new Set([...baseCats, ...customCats, val]));
              actions.setSettings({ productCategories: updated });
              setCustomCats((prev) => Array.from(new Set([...prev, val])));
              setValue('category', val);
              toast(`دسته «${val}» ایجاد و در فرم انتخاب شد`);
            }}
          />
          <AddInline
            label="تعریف واحد جدید"
            placeholder="مثلاً کارتن، شانه، کیسه..."
            onAdd={(val) => {
              const updated = Array.from(new Set([...(s.settings.units || []), val]));
              actions.setSettings({ units: updated });
              setValue('unit', val);
              toast(`واحد «${val}» اضافه و انتخاب شد`);
            }}
          />
        </div>
      )}
      onSubmit={(v) => {
        const cat = String(v.category || 'عمومی').trim();
        const updatedCats = Array.from(new Set([...(s.settings.productCategories || baseCats), cat]));
        actions.setSettings({ productCategories: updatedCats });

        const data: FormValues = {
          ...v,
          name: String(v.name || '').trim(),
          category: cat,
          unit: String(v.unit || 'کیلوگرم').trim(),
          defaultPrice: num(v.defaultPrice),
          active: v.active !== false,
        };
        if (!data.name) {
          toast('نام کالا الزامی است', 'error');
          return false;
        }
        if (editing) actions.update('products', editing.id, asPatch<Product>(data));
        else actions.add('products', asNew<Product>(data));
        toast('کالا ذخیره شد');
      }}
    />
  );
}

export * from './phase2';
export { SlaughterForm } from './SlaughterForm';
export { TradeLotForm, LotSaleForm } from './TradeLotForm';
export { ChequeForm, ChequeActionModal, CHEQUE_STATUS_INFO, IRAN_BANKS } from './ChequeForms';
