/** فرم‌های اشخاص (CRM)، معاملات و دریافت/پرداخت */
import { useEffect, useMemo, useState } from 'react';
import { FormModal, Field, type FieldDef, type FormValues } from '../components/Form';
import { Modal, useUI } from '../components/Modal';
import { AddInline } from './index';
import { Icon } from '../components/Icon';
import {
  PartnerShareEditor,
  rowsFromFlock,
  validatePartnerShares,
  type PartnerShareRow,
} from '../components/PartnerSharePicker';
import {
  actions,
  nextCode,
  num,
  flockStats,
  personById,
  personLabel,
  txStockDelta,
  txTotal,
  useApp,
} from '../data/store';
import {
  ACCOUNT_KINDS,
  PAY_MODES,
  PAYMENT_METHODS,
  PERSON_TYPES,
  TX_TYPES,
  TX_TYPE_LABEL,
  UNITS,
  WAREHOUSES,
} from '../data/categories';
import { toEn, today } from '../lib/jalali';
import { splitAmount } from '../lib/money';
import { money, n } from '../lib/format';
import type {
  Account,
  PaymentDoc,
  Transfer,
  Person,
  Transaction,
  TxItem,
  TxShare,
} from '../data/types';

/* --------------------------------- اشخاص -------------------------------- */
export function PersonForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.persons.find((p) => p.id === id) : null;

  const initial: FormValues = editing
    ? { ...editing }
    : {
        code: nextCode('P', s.persons.map((p) => p.code)),
        firstName: '',
        lastName: '',
        company: '',
        type: 'customer',
        nationalId: '',
        phone: '',
        address: '',
        note: '',
      };

  const fields: FieldDef[] = [
    { name: 'code', label: 'کد شخص', type: 'text', col: 'third', hint: 'خودکار ساخته می‌شود' },
    {
      name: 'type',
      label: 'نوع شخص',
      type: 'select',
      required: true,
      col: 'third',
      options: PERSON_TYPES,
    },
    { name: 'phone', label: 'شماره تماس', type: 'text', col: 'third' },
    { name: 'firstName', label: 'نام', type: 'text', col: 'half' },
    { name: 'lastName', label: 'نام خانوادگی', type: 'text', col: 'half' },
    {
      name: 'company',
      label: 'نام شرکت (اختیاری)',
      type: 'text',
      col: 'full',
      placeholder: 'اگر شخص حقوقی است، نام شرکت را وارد کنید',
    },
    { name: 'nationalId', label: 'کد ملی / شناسه ملی', type: 'text', col: 'half' },
    { name: 'address', label: 'آدرس', type: 'text', col: 'half' },
    { name: 'note', label: 'توضیحات', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش شخص' : 'شخص جدید'}
      fields={fields}
      initial={initial}
      onClose={onClose}
      onSubmit={(v) => {
        const data: FormValues = { ...v, code: String(v.code || nextCode('P', s.persons.map((p) => p.code))) };
        if (editing) actions.update('persons', editing.id, data as Partial<Person>);
        else actions.add('persons', data as unknown as Person);
        toast('شخص ذخیره شد');
      }}
    />
  );
}

/* -------------------------------- حساب‌ها ------------------------------- */
export function AccountForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.accounts.find((a) => a.id === id) : null;

  const kinds = Array.from(new Set([...ACCOUNT_KINDS, ...(s.settings.accountKinds || [])]));

  const fields: FieldDef[] = [
    { name: 'code', label: 'کد حساب', type: 'text', col: 'third', hint: 'خودکار' },
    { name: 'kind', label: 'نوع حساب', type: 'select', required: true, col: 'third', options: kinds },
    { name: 'active', label: 'حساب فعال است', type: 'checkbox', col: 'third' },
    { name: 'name', label: 'نام حساب', type: 'text', required: true, col: 'half' },
    {
      name: 'partnerId',
      label: 'شریک (برای جیب شریک)',
      type: 'select',
      col: 'half',
      options: [{ value: '', label: '—' }].concat(
        s.partners.map((p) => ({ value: p.id, label: p.name })),
      ),
      hint: (v) =>
        v.kind === 'جیب شریک' ? 'برای جیب شریک، شریک مربوطه را انتخاب کنید' : undefined,
    },
    { name: 'opening', label: 'موجودی اولیه', type: 'money', col: 'half' },
    { name: 'note', label: 'توضیحات', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? 'ویرایش حساب' : 'حساب جدید'}
      fields={fields}
      initial={
        editing
          ? { ...editing }
          : {
              code: nextCode('A', s.accounts.map((a) => a.code)),
              kind: ACCOUNT_KINDS[0],
              name: '',
              opening: 0,
              partnerId: '',
              note: '',
              active: true,
            }
      }
      onClose={onClose}
      extra={(_v, setValue) => (
        <AddInline
          label="نوع حساب جدید"
          placeholder="مثلاً صندوق ارزی"
          onAdd={(val) => {
            actions.setSettings({
              accountKinds: Array.from(new Set([...(s.settings.accountKinds || []), val])),
            });
            setValue('kind', val);
          }}
        />
      )}
      onSubmit={(v) => {
        const data: FormValues = { ...v, opening: num(v.opening), active: v.active !== false };
        if (editing) actions.update('accounts', editing.id, data as unknown as Partial<Account>);
        else actions.add('accounts', data as unknown as Account);
        toast('حساب ذخیره شد');
      }}
    />
  );
}

export function DecimalInput({
  value,
  onChange,
  className = 'input num',
  placeholder = '۰',
  min,
  max,
}: {
  value: number;
  onChange: (v: number) => void;
  className?: string;
  placeholder?: string;
  min?: number;
  max?: number;
}) {
  const [text, setText] = useState<string>(value ? String(value) : '');

  useEffect(() => {
    const cur = num(text);
    if (value !== cur && !(value === 0 && (text === '' || text === '0' || text === '۰'))) {
      setText(value ? String(value) : '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <input
      type="text"
      className={className}
      inputMode="decimal"
      placeholder={placeholder}
      value={text}
      onKeyDown={(e) => {
        if (e.key === 'Decimal' || e.key === '.' || e.key === '/' || e.key === '،' || e.key === ',' || e.key === '٫') {
          // اجازه درج ممیز از صفحه کلید ماشین‌حسابی
        }
      }}
      onChange={(e) => {
        let val = toEn(e.target.value)
          .replace(/[/٫،,٬]/g, '.')
          .replace(/[^0-9.-]/g, '');
        const parts = val.split('.');
        if (parts.length > 2) {
          val = parts[0] + '.' + parts.slice(1).join('');
        }
        setText(val);
        if (val.endsWith('.')) {
          return;
        }
        const parsed = num(val);
        if (min !== undefined && parsed < min) return;
        if (max !== undefined && parsed > max) return;
        onChange(parsed);
      }}
      onBlur={() => {
        const parsed = num(text);
        setText(parsed ? String(parsed) : '');
        onChange(parsed);
      }}
    />
  );
}

/* -------------------------------- معامله -------------------------------- */
interface TxRow extends TxItem {
  key: number;
}

export function TransactionForm({
  id,
  presetType,
  presetFlockId,
  onClose,
}: {
  id?: string;
  presetType?: string;
  presetFlockId?: string;
  onClose: () => void;
}) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.transactions.find((t) => t.id === id) : null;

  const units = useMemo(() => Array.from(new Set([...UNITS, ...(s.settings.units || [])])), [s.settings.units]);

  const [code, setCode] = useState(
    editing?.code || nextCode('T', s.transactions.map((t) => t.code)),
  );
  const [date, setDate] = useState(editing?.date || today());
  const [type, setType] = useState(editing?.type || presetType || 'sale');
  const [personId, setPersonId] = useState(editing?.personId || '');
  const [personName, setPersonName] = useState(editing?.personName || '');
  const [payMode, setPayMode] = useState<string>(editing?.payMode || 'cash');
  const [dueDate, setDueDate] = useState(editing?.dueDate || '');
  const [deposit, setDeposit] = useState(num(editing?.deposit));
  const [hall, setHall] = useState(editing?.hall || '');
  const [flockId, setFlockId] = useState(editing?.flockId || presetFlockId || '');
  const [warehouse, setWarehouse] = useState(
    editing?.warehouse || (s.warehouses?.[0]?.name ?? WAREHOUSES[0]),
  );
  const [batchNo, setBatchNo] = useState(editing?.batchNo || '');
  const [note, setNote] = useState(editing?.note || '');
  const [discount, setDiscount] = useState(num(editing?.discount));
  const [extraCost, setExtraCost] = useState(num(editing?.extraCost));
  const initFlockId = editing?.flockId || presetFlockId || '';
  const initFlock = initFlockId ? s.flocks.find((f) => f.id === initFlockId) : null;
  const [shareMode, setShareMode] = useState<'percent' | 'unit'>(() => {
    if (editing?.shareMode) return editing.shareMode;
    if (initFlock?.shareMode === 'unit') return 'unit';
    return 'percent';
  });
  const [rows, setRows] = useState<TxRow[]>(() =>
    (editing?.items?.length ? editing.items : [{ name: '', unit: units[0], qty: 1, price: 0 }]).map(
      (i, k) => ({ ...i, key: k }),
    ),
  );
  const [shareRows, setShareRows] = useState<PartnerShareRow[]>(() => {
    if (editing?.shares?.length) {
      return editing.shares
        .filter((x) => num(x.percent) > 0 || num(x.units) > 0 || num(x.amount) > 0)
        .map((x) => ({
          partnerId: x.partnerId,
          value:
            editing.shareMode === 'unit'
              ? num(x.units) || num(x.percent)
              : num(x.percent),
        }));
    }
    if (initFlock) return rowsFromFlock(initFlock).rows;
    return [];
  });
  const [customFlockOverride, setCustomFlockOverride] = useState<boolean>(false);

  const selectedFlock = flockId ? s.flocks.find((f) => f.id === flockId) : null;
  const flockLoaded = selectedFlock ? rowsFromFlock(selectedFlock) : null;
  const useFlockLock = !!(selectedFlock && flockLoaded?.rows.length && !customFlockOverride);
  const effectiveShareMode = useFlockLock ? flockLoaded!.mode : shareMode;
  const effectiveShareRows = useFlockLock ? flockLoaded!.rows : shareRows;

  const total = txTotal(rows, discount, extraCost);

  const handleFlockChange = (fid: string) => {
    setFlockId(fid);
    setCustomFlockOverride(false);
    if (fid) {
      const fl = s.flocks.find((f) => f.id === fid);
      const loaded = rowsFromFlock(fl);
      setShareMode(loaded.mode);
      setShareRows(loaded.rows);
    } else {
      setShareMode('percent');
      setShareRows([]);
    }
  };

  const setRow = (key: number, patch: Partial<TxRow>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = () => {
    if (!rows.some((r) => r.name.trim() && num(r.qty) > 0)) {
      toast('حداقل یک قلم کالا با تعداد لازم است', 'error');
      return;
    }

    if (type === 'purchase' && !String(warehouse || '').trim()) {
      toast('انتخاب انبار مقصد در ثبت خرید الزامی است', 'error');
      return;
    }

    const shareErr = validatePartnerShares(effectiveShareRows, effectiveShareMode, {
      requireAtLeastOne: true,
    });
    if (shareErr) {
      toast(shareErr, 'error');
      return;
    }

    const items: TxItem[] = rows
      .filter((r) => r.name.trim())
      .map((r) => ({ name: r.name.trim(), unit: r.unit, qty: num(r.qty), price: num(r.price) }));

    const finalTotal = txTotal(items, discount, extraCost);
    // تخصیص دقیق: جمع سهم‌ها همیشه برابر مبلغ کل است
    const totalVal = effectiveShareRows.reduce((a, r) => a + num(r.value), 0);
    const amounts = splitAmount(
      finalTotal,
      effectiveShareRows.map((r) => num(r.value)),
    );
    const txShares: TxShare[] = effectiveShareRows.map((r, i) => ({
      partnerId: r.partnerId,
      percent:
        effectiveShareMode === 'unit'
          ? totalVal > 0
            ? (num(r.value) / totalVal) * 100
            : 0
          : num(r.value),
      units: effectiveShareMode === 'unit' ? num(r.value) : undefined,
      amount: amounts[i] || 0,
    }));

    const selectedWh = (s.warehouses || []).find((w) => w.name === warehouse || w.id === warehouse);
    const whId = selectedWh?.id || (s.warehouses?.[0]?.id ?? '');
    const whName = selectedWh?.name || warehouse;

    const totalQty = items.reduce((a, it) => a + num(it.qty), 0);
    const costOfGoods = type === 'purchase' && totalQty > 0 ? finalTotal / totalQty : undefined;

    const data = {
      code,
      date,
      type,
      personId,
      personName: personName || personLabel(personById(s, personId)),
      payMode,
      dueDate: payMode === 'cash' ? '' : dueDate,
      deposit: payMode === 'mixed' ? num(deposit) : payMode === 'cash' ? finalTotal : 0,
      hall,
      flockId,
      warehouse: whName,
      warehouseId: whId,
      batchNo: batchNo || undefined,
      invoiceNo: code,
      items,
      discount: num(discount),
      extraCost: num(extraCost),
      total: finalTotal,
      shares: txShares,
      shareMode: effectiveShareMode,
      note,
    };

    const reasonLabel =
      type === 'purchase'
        ? 'خرید ثبت‌شده از مسیر معاملات'
        : type === 'sale'
        ? 'فروش'
        : type === 'purchase_return'
        ? 'برگشت به فروشنده'
        : type === 'sale_return'
        ? 'برگشت از فروش'
        : (TX_TYPE_LABEL[type] || 'معامله');

    const stockMeta = {
      date,
      reason: reasonLabel,
      refType: 'transaction' as const,
      refId: code,
      warehouseId: whId,
      warehouseName: whName,
      targetWarehouseId: type === 'purchase' || type === 'sale_return' ? whId : undefined,
      targetWarehouseName: type === 'purchase' || type === 'sale_return' ? whName : undefined,
      sourceWarehouseId: type === 'sale' || type === 'purchase_return' ? whId : undefined,
      sourceWarehouseName: type === 'sale' || type === 'purchase_return' ? whName : undefined,
      batchNo: batchNo || undefined,
      invoiceNo: code,
      note: note || undefined,
      unitPrice: items[0] ? num(items[0].price) : undefined,
      totalCost: finalTotal,
      costOfGoods,
    };

    // به‌روزرسانی موجودی انبار: ابتدا اثر قبلی برگشت، سپس اثر جدید اعمال می‌شود
    if (editing) {
      const back = txStockDelta(editing, -1);
      const fwd = txStockDelta(data as unknown as Transaction, 1);
      const merged: Record<string, number> = { ...back };
      Object.entries(fwd).forEach(([k, v]) => {
        merged[k] = (merged[k] || 0) + v;
      });
      actions.adjustStock(merged, stockMeta);
      actions.update('transactions', editing.id, data as Partial<Transaction>);
    } else {
      actions.adjustStock(txStockDelta(data as unknown as Transaction, 1), stockMeta);
      actions.add('transactions', data as Transaction);
    }
    toast(editing ? 'معامله ویرایش شد' : 'معامله ثبت شد');
    onClose();
  };

  const numInput = (
    value: number,
    onChange: (v: number) => void,
    placeholder = '۰',
  ) => (
    <DecimalInput
      value={value}
      onChange={onChange}
      placeholder={placeholder}
    />
  );

  return (
    <Modal
      title={editing ? `ویرایش معامله ${code}` : 'معامله جدید'}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" type="button" onClick={onClose}>
            انصراف
          </button>
          <button className="btn primary" type="button" onClick={save}>
            {editing ? 'ذخیره تغییرات' : 'ثبت معامله'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className="field third">
          <label className="lbl">کد سند</label>
          <input className="input num" value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
        <Field
          def={{ name: 'date', label: 'تاریخ', type: 'date', col: 'third', required: true }}
          values={{ date }}
          setValue={(_n, v) => setDate(String(v))}
        />
        <div className="field third">
          <label className="lbl">نوع سند</label>
          <select
            className="input"
            id="fld-type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {TX_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field half">
          <label className="lbl">طرف حساب (از اشخاص)</label>
          <select
            className="input"
            id="fld-personId"
            value={personId}
            onChange={(e) => {
              setPersonId(e.target.value);
              const p = personById(s, e.target.value);
              if (p) setPersonName(personLabel(p));
            }}
          >
            <option value="">— انتخاب نشده —</option>
            {s.persons.map((p) => (
              <option key={p.id} value={p.id}>
                {personLabel(p)} ({p.code})
              </option>
            ))}
          </select>
        </div>
        <div className="field half">
          <label className="lbl">نام طرف حساب (دستی)</label>
          <input
            className="input"
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            placeholder="اگر در لیست اشخاص نیست"
          />
        </div>

        <div className="field third">
          <label className="lbl">نوع پرداخت</label>
          <select
            className="input"
            id="fld-payMode"
            value={payMode}
            onChange={(e) => setPayMode(e.target.value)}
          >
            {PAY_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        {payMode !== 'cash' ? (
          <Field
            def={{ name: 'dueDate', label: 'تاریخ سررسید', type: 'date', col: 'third' }}
            values={{ dueDate }}
            setValue={(_n, v) => setDueDate(String(v))}
          />
        ) : null}
        {payMode === 'mixed' ? (
          <div className="field third">
            <label className="lbl">بیعانه</label>
            {numInput(deposit, setDeposit)}
          </div>
        ) : null}

        <div className="field third">
          <label className="lbl">سالن</label>
          <input
            className="input"
            list="tx-halls-list"
            value={hall}
            onChange={(e) => setHall(e.target.value)}
            placeholder="انتخاب یا تایپ سالن"
          />
          <datalist id="tx-halls-list">
            {s.halls.map((h) => (
              <option key={h.id} value={h.name}>
                {h.code} — ظرفیت {n(h.capacity)}
              </option>
            ))}
          </datalist>
        </div>
        <div className="field third">
          <label className="lbl">دوره پرورش (گله)</label>
          <select
            className="input"
            id="fld-flockId"
            value={flockId}
            onChange={(e) => handleFlockChange(e.target.value)}
          >
            <option value="">خارج از گله (عمومی مزرعه)</option>
            {s.flocks.map((f) => {
              const st = flockStats(s, f.id);
              const aliveText = st ? ` (موجودی زنده: ${n(st.alive)} قطعه)` : '';
              return (
                <option key={f.id} value={f.id}>
                  {f.name} {aliveText}
                </option>
              );
            })}
          </select>
          {selectedFlock && flockLoaded?.rows.length ? (
            <div
              style={{
                marginTop: 6,
                background: '#F5F3FF',
                border: '1px solid #DDD6FE',
                padding: '6px 10px',
                borderRadius: 8,
                fontSize: 11.5,
                color: '#5B21B6',
              }}
            >
              <b>👥 شرکای گله:</b>{' '}
              {flockLoaded.rows
                .map((r) => {
                  const p = s.partners.find((x) => x.id === r.partnerId);
                  const totU = flockLoaded.rows.reduce((a, x) => a + num(x.value), 0);
                  const pctVal = totU > 0 ? (num(r.value) / totU) * 100 : 0;
                  return `${p?.name || 'شریک'} (${n(pctVal, 1)}٪)`;
                })
                .join(' · ')}
            </div>
          ) : null}
          {flockId ? (() => {
            const currentSt = flockStats(s, flockId);
            if (!currentSt) return null;
            const currentTxBirdCount = rows.reduce((acc: number, it: TxRow) => {
              const u = (it.unit || '').trim();
              if (u === 'قطعه' || u === 'عدد' || u === 'رأس' || u === 'راس') return acc + num(it.qty);
              return acc;
            }, 0);
            const editingOldBirdCount =
              editing && editing.flockId === flockId
                ? (editing.items || []).reduce((acc, it) => {
                    const u = (it.unit || '').trim();
                    if (u === 'قطعه' || u === 'عدد' || u === 'رأس' || u === 'راس') return acc + num(it.qty);
                    return acc;
                  }, 0)
                : 0;
            const netBirdChange = currentTxBirdCount - editingOldBirdCount;
            const remainingAfter = Math.max(0, currentSt.alive - (type === 'sale' ? netBirdChange : -netBirdChange));
            return (
              <div
                style={{
                  marginTop: 6,
                  background: '#F0FDF4',
                  border: '1px solid #BBF7D0',
                  padding: '6px 10px',
                  borderRadius: 8,
                  fontSize: 12,
                  color: '#166534',
                }}
              >
                <div>
                  🐥 موجودی زنده این گله: <b>{n(currentSt.alive)} قطعه</b>
                </div>
                {type === 'sale' && currentTxBirdCount > 0 && (
                  <div style={{ marginTop: 2, color: '#DC2626', fontWeight: 500 }}>
                    📉 با کسر {n(currentTxBirdCount)} قطعه در این فاکتور ➔ موجودی جدید: <b>{n(remainingAfter)} قطعه</b> می‌شود.
                  </div>
                )}
                {type === 'purchase' && currentTxBirdCount > 0 && (
                  <div style={{ marginTop: 2, color: '#16A34A', fontWeight: 500 }}>
                    📈 با ورود {n(currentTxBirdCount)} قطعه به گله ➔ موجودی جدید: <b>{n(currentSt.alive + currentTxBirdCount)} قطعه</b> می‌شود.
                  </div>
                )}
              </div>
            );
          })() : null}
        </div>
        <div className="field third">
          <label className="lbl">
            {type === 'purchase' ? 'انبار مقصد (الزامی) *' : 'انبار مرتبط'}
          </label>
          <select
            className="input"
            value={warehouse}
            onChange={(e) => setWarehouse(e.target.value)}
            style={type === 'purchase' && !warehouse ? { borderColor: '#DC2626' } : undefined}
          >
            <option value="">-- انتخاب انبار --</option>
            {s.warehouses && s.warehouses.length > 0
              ? s.warehouses.map((w) => (
                  <option key={w.id} value={w.name}>
                    {w.name} ({w.code})
                  </option>
                ))
              : WAREHOUSES.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
          </select>
        </div>
      </div>

      <div className="grid grid-2" style={{ gap: 10, marginTop: 4 }}>
        <div className="field half">
          <label className="lbl">شماره محموله یا بچ (اختیاری)</label>
          <input
            className="input"
            placeholder="مثلاً B-1405-01 یا بارنامه ۵۰ تن"
            value={batchNo}
            onChange={(e) => setBatchNo(e.target.value)}
          />
        </div>
        <div className="field half">
          <label className="lbl">شماره سند یا فاکتور</label>
          <input
            className="input"
            placeholder="کد فاکتور"
            value={code}
            readOnly
            style={{ background: '#F1F5F9', color: '#64748B' }}
          />
        </div>
      </div>

      {/* اقلام فاکتور */}
      <div className="sec-head" style={{ marginTop: 16 }}>
        <div>
          <h3>اقلام فاکتور</h3>
          <span className="sec-sub">{n(rows.length)} قلم</span>
        </div>
      </div>

      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>کالا / شرح</th>
              <th style={{ width: 96 }}>واحد</th>
              <th style={{ width: 78 }}>تعداد</th>
              <th style={{ width: 110 }}>قیمت واحد</th>
              <th style={{ width: 110 }}>جمع</th>
              <th style={{ width: 34 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>
                  <input
                    className="input"
                    list="inv-item-names"
                    value={r.name}
                    placeholder="انتخاب از کالاها و محصولات یا تایپ دستی"
                    onChange={(e) => {
                      const name = e.target.value;
                      const prodHit = (s.products || []).find(
                        (x) => x.name.trim().toLowerCase() === name.trim().toLowerCase() && x.active !== false,
                      );
                      const invHit = s.inventory.find(
                        (x) => x.name.trim().toLowerCase() === name.trim().toLowerCase() && x.active !== false,
                      );
                      setRow(r.key, {
                        name,
                        ...(prodHit
                          ? {
                              unit: prodHit.unit || r.unit,
                              price: num(r.price) || num(prodHit.defaultPrice),
                            }
                          : invHit
                            ? {
                                unit: invHit.unit || r.unit,
                                price: num(r.price) || num(invHit.pricePerKg),
                              }
                            : {}),
                      });
                    }}
                  />
                </td>
                <td>
                  <select
                    className="input"
                    value={r.unit}
                    onChange={(e) => setRow(r.key, { unit: e.target.value })}
                  >
                    {units.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <DecimalInput
                    value={r.qty}
                    onChange={(val) => setRow(r.key, { qty: val })}
                  />
                </td>
                <td>
                  <DecimalInput
                    value={r.price}
                    onChange={(val) => setRow(r.key, { price: val })}
                  />
                </td>
                <td className="num-cell">{n(num(r.qty) * num(r.price))}</td>
                <td>
                  <button
                    className="icon-btn sm"
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <datalist id="inv-item-names">
        {(s.products || [])
          .filter((p) => p.active !== false)
          .map((p) => (
            <option key={p.id} value={p.name}>
              {p.category ? `[${p.category}] ` : ''}{p.code ? p.code + ' — ' : ''}واحد: {p.unit}
            </option>
          ))}
        {s.inventory
          .filter((i) => i.active !== false && !(s.products || []).some((p) => p.name.trim() === i.name.trim()))
          .map((i) => (
            <option key={i.id} value={i.name}>
              [موجودی انبار] {i.code ? i.code + ' — ' : ''}{n(i.qty)} {i.unit}
            </option>
          ))}
      </datalist>

      <button
        className="btn sm mt-sm"
        type="button"
        onClick={() =>
          setRows((prev) => [
            ...prev,
            { key: Date.now(), name: '', unit: units[0], qty: 1, price: 0 },
          ])
        }
      >
        <Icon name="plus" size={14} /> افزودن قلم
      </button>

      {/* مبالغ */}
      <div className="form-grid mt">
        <div className="field third">
          <label className="lbl">تخفیف</label>
          {numInput(discount, setDiscount)}
        </div>
        <div className="field third">
          <label className="lbl">هزینه جانبی</label>
          {numInput(extraCost, setExtraCost)}
        </div>
        <div className="field third">
          <label className="lbl">مبلغ کل</label>
          <input className="input num" value={money(total)} readOnly />
        </div>
      </div>

      {/* سهم شرکا */}
      <PartnerShareEditor
        readOnly={useFlockLock}
        partners={s.partners}
        rows={effectiveShareRows}
        mode={effectiveShareMode}
        onChangeMode={setShareMode}
        onChangeRows={setShareRows}
        totalAmount={total}
        title={
          selectedFlock
            ? `شرکا و سهم آن‌ها در گله «${selectedFlock.name}»`
            : 'تعیین دستی شرکا و سهم آن‌ها (خارج از گله)'
        }
        badgeText={useFlockLock ? 'خودکار از گله' : selectedFlock ? 'تغییر دستی' : 'خارج از گله'}
      />

      {selectedFlock && flockLoaded?.rows.length ? (
        <div style={{ marginTop: 6, display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => {
              if (customFlockOverride) {
                setCustomFlockOverride(false);
                setShareMode(flockLoaded.mode);
                setShareRows(flockLoaded.rows);
              } else {
                setShareMode(flockLoaded.mode);
                setShareRows(flockLoaded.rows);
                setCustomFlockOverride(true);
              }
            }}
          >
            {customFlockOverride
              ? 'بازگردانی به سهام استاندارد گله'
              : 'ویرایش دستی سهم‌ها فقط برای همین فاکتور'}
          </button>
        </div>
      ) : null}

      <div className="field full mt-sm">
        <label className="lbl">توضیحات</label>
        <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

/* ---------------------------- انتقال بین حساب‌ها --------------------------- */
export function TransferForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.transfers.find((t) => t.id === id) : null;
  const accOpts = s.accounts
    .filter((a) => a.active !== false)
    .map((a) => ({ value: a.id, label: `${a.name} (${a.kind})` }));

  const fields: FieldDef[] = [
    { name: 'code', label: 'کد سند', type: 'text', col: 'third', hint: 'خودکار' },
    { name: 'date', label: 'تاریخ', type: 'date', required: true, col: 'third' },
    { name: 'amount', label: 'مبلغ', type: 'money', required: true, col: 'third' },
    {
      name: 'fromAccountId',
      label: 'از حساب',
      type: 'select',
      required: true,
      col: 'half',
      options: accOpts,
    },
    {
      name: 'toAccountId',
      label: 'به حساب',
      type: 'select',
      required: true,
      col: 'half',
      options: accOpts,
    },
    {
      name: 'flockId',
      label: 'گله مرتبط',
      type: 'select',
      col: 'full',
      options: [
        { value: '', label: 'خارج از گله (عمومی مزرعه)' },
        ...s.flocks.map((f) => ({ value: f.id, label: f.name })),
      ],
    },
    { name: 'note', label: 'توضیحات', type: 'textarea', col: 'full' },
  ];

  const first = s.accounts[0]?.id || '';
  const second = s.accounts[1]?.id || first;

  return (
    <FormModal
      title={editing ? `ویرایش انتقال ${editing.code}` : 'انتقال بین حساب‌ها'}
      fields={fields}
      initial={
        editing
          ? { flockId: '', ...editing }
          : {
              code: nextCode('TR', s.transfers.map((t) => t.code)),
              date: today(),
              fromAccountId: first,
              toAccountId: second,
              flockId: '',
              amount: 0,
              note: '',
            }
      }
      onClose={onClose}
      onSubmit={(v) => {
        if (String(v.fromAccountId) === String(v.toAccountId)) {
          toast('حساب مبدأ و مقصد نباید یکی باشند', 'error');
          return false;
        }
        if (num(v.amount) <= 0) {
          toast('مبلغ انتقال را وارد کنید', 'error');
          return false;
        }
        const data: FormValues = { ...v, amount: num(v.amount) };
        if (editing) actions.update('transfers', editing.id, data as unknown as Partial<Transfer>);
        else actions.add('transfers', data as unknown as Transfer);
        toast('انتقال ثبت شد');
      }}
    />
  );
}

/* --------------------------- دریافت و پرداخت --------------------------- */
export function PaymentForm({
  id,
  presetKind,
  onClose,
}: {
  id?: string;
  presetKind?: 'in' | 'out';
  onClose: () => void;
}) {
  const s = useApp();
  const { toast } = useUI();
  const editing = id ? s.payments.find((p) => p.id === id) : null;

  const partnerOptsFor = (v: FormValues) => {
    const fid = String(v.flockId || '');
    const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
    if (flock?.shares?.length) {
      const ids = new Set(flock.shares.map((sh) => sh.partnerId));
      const members = s.partners.filter((p) => ids.has(p.id));
      if (members.length > 0) {
        return [{ value: '', label: '—' }].concat(
          members.map((p) => ({ value: p.id, label: p.name })),
        );
      }
    }
    return [{ value: '', label: '—' }].concat(
      s.partners.map((p) => ({ value: p.id, label: p.name })),
    );
  };

  const fields: FieldDef[] = [
    { name: 'code', label: 'شماره سند', type: 'text', col: 'third', hint: 'خودکار' },
    { name: 'date', label: 'تاریخ', type: 'date', required: true, col: 'third' },
    {
      name: 'kind',
      label: 'نوع',
      type: 'select',
      required: true,
      col: 'third',
      options: [
        { value: 'in', label: 'دریافت' },
        { value: 'out', label: 'پرداخت' },
      ],
    },
    {
      name: 'transactionId',
      label: 'معامله مرتبط',
      type: 'select',
      col: 'half',
      options: [{ value: '', label: '— بدون اتصال به فاکتور —' }].concat(
        s.transactions.map((t) => {
          const fn = t.flockId ? s.flocks.find((f) => f.id === t.flockId)?.name : '';
          return {
            value: t.id,
            label: `${t.code} · ${TX_TYPE_LABEL[t.type] || t.type} · ${n(t.total)}${fn ? ' (' + fn + ')' : ''}`,
          };
        }),
      ),
    },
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
      name: 'accountId',
      label: 'حساب',
      type: 'select',
      required: true,
      col: 'half',
      options: s.accounts
        .filter((a) => a.active !== false)
        .map((a) => ({ value: a.id, label: `${a.name} (${a.kind})` })),
      hint: 'حساب‌ها را از منوی «حساب‌ها» مدیریت کنید',
    },
    {
      name: 'payerId',
      label: (v) =>
        v.kind === 'in' ? 'دریافت‌کننده (شریک)' : 'پرداخت‌کننده (شریک)',
      type: 'select',
      col: 'half',
      options: partnerOptsFor,
    },
    {
      name: 'ownerId',
      label: 'مالک معامله (شریک)',
      type: 'select',
      col: 'half',
      options: partnerOptsFor,
    },
    {
      name: 'personId',
      label: 'شخص (مشتری / تامین‌کننده)',
      type: 'select',
      col: 'half',
      options: [{ value: '', label: '—' }].concat(
        s.persons.map((p) => ({ value: p.id, label: personLabel(p) })),
      ),
    },
    { name: 'amount', label: 'مبلغ', type: 'money', required: true, col: 'half' },
    {
      name: 'method',
      label: 'روش پرداخت',
      type: 'select',
      col: 'half',
      options: PAYMENT_METHODS,
    },
    { name: 'note', label: 'توضیحات', type: 'textarea', col: 'full' },
  ];

  return (
    <FormModal
      title={editing ? `ویرایش سند ${editing.code}` : 'سند دریافت / پرداخت جدید'}
      fields={fields}
      initial={
        editing
          ? { flockId: '', ...editing }
          : {
              code: nextCode('D', s.payments.map((p) => p.code)),
              date: today(),
              kind: presetKind || 'in',
              accountId: s.accounts.find((a) => a.kind === 'صندوق مشترک')?.id || s.accounts[0]?.id || '',
              accountType: 'fund',
              partnerId: '',
              flockId: '',
              payerId: '',
              ownerId: '',
              personId: '',
              amount: 0,
              method: 'cash',
              transactionId: '',
              note: '',
            }
      }
      onClose={onClose}
      onChange={(name, value, values) => {
        if (name === 'transactionId' && value) {
          const tx = s.transactions.find((t) => t.id === String(value));
          if (tx) {
            return {
              flockId: tx.flockId || '',
              personId: tx.personId || values.personId,
            };
          }
        }
        if (name === 'flockId') {
          const fid = String(value || '');
          const flock = fid ? s.flocks.find((f) => f.id === fid) : null;
          if (flock?.shares?.length) {
            const memberIds = new Set(flock.shares.map((sh) => sh.partnerId));
            return {
              payerId: memberIds.has(String(values.payerId)) ? values.payerId : '',
              ownerId: memberIds.has(String(values.ownerId)) ? values.ownerId : '',
            };
          }
        }
      }}
      onSubmit={(v) => {
        const acc = s.accounts.find((a) => a.id === String(v.accountId));
        const isPocket = acc?.kind === 'جیب شریک' && !!acc?.partnerId;
        const data: FormValues = {
          ...v,
          amount: num(v.amount),
          accountType: isPocket ? 'partner' : 'fund',
          partnerId: isPocket ? acc!.partnerId : '',
        };
        if (editing) actions.update('payments', editing.id, data as Partial<PaymentDoc>);
        else actions.add('payments', data as unknown as PaymentDoc);
        toast('سند ثبت شد');
      }}
    />
  );
}
