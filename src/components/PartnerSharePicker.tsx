/**
 * کامپوننت مشترک و هوشمند انتخاب شرکا و تعیین سهم (کلید دو حالته: درصدی / سهمی)
 * پشتیبانی یکپارچه در فرم گله، معاملات، هزینه‌ها و فروش — با جداسازی کامل گله‌ها
 */
import { Icon } from './Icon';
import { DecimalInput } from './ui';
import { num } from '../data/store';
import { splitAmount } from '../lib/money';
import { money, n } from '../lib/format';
import type { Flock, Partner } from '../data/types';

export interface PartnerShareRow {
  partnerId: string;
  value: number;
}

/** تبدیل بین حالت «سهمی» و «درصدی» با تضمین جمع دقیق ۱۰۰٪ هنگام تبدیل به درصدی */
export function convertPartnerShareMode(
  rows: PartnerShareRow[],
  fromMode: 'percent' | 'unit',
  toMode: 'percent' | 'unit',
): PartnerShareRow[] {
  if (fromMode === toMode || !rows.length) return rows;
  const tot = rows.reduce((a, r) => a + num(r.value), 0);
  if (tot <= 0) return rows;

  if (toMode === 'percent') {
    const rawPcts = rows.map((r) => Math.round((num(r.value) / tot) * 10000) / 100);
    const sumExceptLast = rawPcts.slice(0, -1).reduce((a, v) => a + v, 0);
    if (rawPcts.length > 0) {
      rawPcts[rawPcts.length - 1] = Math.max(0, Math.round((100 - sumExceptLast) * 100) / 100);
    }
    return rows.map((r, idx) => ({ ...r, value: rawPcts[idx] }));
  }

  return rows;
}

/** نرمال‌سازی به فرمت استاندارد ذخیره در گله (تضمین جمع ۱۰۰٪ در درصد معادل) */
export function toFlockShares(rows: PartnerShareRow[], mode: 'percent' | 'unit') {
  const valid = rows.filter((r) => num(r.value) > 0);
  const total = valid.reduce((a, r) => a + num(r.value), 0);
  if (total <= 0) return [];
  return valid.map((r) => {
    const val = num(r.value);
    const exactPct = (val / total) * 100;
    return {
      partnerId: r.partnerId,
      units: mode === 'unit' ? val : Math.round(exactPct * 10000) / 10000,
      percent: Math.round(exactPct * 10000) / 10000,
    };
  });
}

/** اعتبارسنجی سهم شرکا — در حالت درصدی اگر جمع دقیقاً ۱۰۰ نباشد پیام خطا برمی‌گرداند */
export function validatePartnerShares(
  rows: PartnerShareRow[],
  mode: 'percent' | 'unit',
  opts?: { requireAtLeastOne?: boolean },
): string | null {
  const requireOne = opts?.requireAtLeastOne !== false;
  if (requireOne && rows.length === 0) {
    return 'لطفاً حداقل یک شریک را انتخاب کنید';
  }
  for (const r of rows) {
    if (num(r.value) <= 0) {
      return 'سهم هر شریک انتخاب‌شده باید بزرگتر از صفر باشد (یا شریک بدون سهم را حذف کنید)';
    }
  }
  const total = rows.reduce((a, r) => a + num(r.value), 0);
  if (rows.length > 0 && mode === 'percent') {
    if (Math.abs(total - 100) > 0.05) {
      return `جمع سهم شرکا در حالت درصدی باید دقیقاً ۱۰۰٪ باشد (جمع فعلی: ${n(total, 2)}٪)`;
    }
  } else if (rows.length > 0 && mode === 'unit') {
    if (total <= 0) {
      return 'مجموع سهام باید بزرگتر از صفر باشد';
    }
  }
  return null;
}

/** ساخت آرایه ردیف سهم از گله انتخاب‌شده */
export function rowsFromFlock(flock: Flock | null | undefined): {
  mode: 'percent' | 'unit';
  rows: PartnerShareRow[];
} {
  if (!flock || !flock.shares?.length) return { mode: 'percent', rows: [] };
  const mode: 'percent' | 'unit' = flock.shareMode === 'unit' ? 'unit' : 'percent';
  const rows = flock.shares
    .filter((sh) => num(sh.units) > 0 || num(sh.percent) > 0)
    .map((sh) => ({
      partnerId: sh.partnerId,
      value: mode === 'unit' ? num(sh.units) || num(sh.percent) : num(sh.percent) || num(sh.units),
    }));
  return { mode, rows };
}

/** انتخابگر تعاملی شرکا با کلید دو حالته «درصدی» و «سهمی» */
export function PartnerShareEditor({
  partners,
  rows,
  mode,
  onChangeMode,
  onChangeRows,
  totalAmount,
  title = 'تعیین شرکا و سهم آن‌ها',
  readOnly = false,
  badgeText,
}: {
  partners: Partner[];
  rows: PartnerShareRow[];
  mode: 'percent' | 'unit';
  onChangeMode: (nextMode: 'percent' | 'unit') => void;
  onChangeRows: (nextRows: PartnerShareRow[]) => void;
  totalAmount?: number;
  title?: string;
  readOnly?: boolean;
  badgeText?: string;
}) {
  const total = rows.reduce((a, r) => a + num(r.value), 0);
  const availablePartners = partners.filter((p) => !rows.some((r) => r.partnerId === p.id));

  const pctList = rows.map((r) => (total > 0 ? (num(r.value) / total) * 100 : 0));
  const splitAmounts =
    totalAmount != null && rows.length > 0
      ? splitAmount(
          totalAmount,
          rows.map((r) => num(r.value)),
        )
      : [];

  const isPercentOk = mode === 'percent' && rows.length > 0 && Math.abs(total - 100) <= 0.05;
  const isUnitOk = mode === 'unit' && rows.length > 0 && total > 0;
  const isValid = isPercentOk || isUnitOk;

  const addPartner = (partnerId: string) => {
    if (!partnerId || rows.some((r) => r.partnerId === partnerId)) return;
    let defaultVal = 0;
    if (mode === 'percent') {
      const rem = Math.max(0, Math.round((100 - total) * 100) / 100);
      defaultVal = rows.length === 0 ? 100 : rem;
    } else {
      defaultVal = 1;
    }
    onChangeRows([...rows, { partnerId, value: defaultVal }]);
  };

  return (
    <div
      style={{
        border: `1px solid ${rows.length === 0 || isValid ? 'var(--border)' : '#FCA5A5'}`,
        background: readOnly ? '#F5F3FF' : 'var(--surface-sunken, #F8FAFC)',
        borderRadius: 12,
        padding: '12px 14px',
        marginTop: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 10,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>{title}</h4>
            {badgeText && (
              <span className="badge purple" style={{ fontSize: 11 }}>
                {badgeText}
              </span>
            )}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
            {rows.length === 0 ? (
              <span>هنوز شریکی انتخاب نشده است</span>
            ) : mode === 'unit' ? (
              <span>
                جمع سهام: <b>{n(total, 2)} سهم</b> ➔ معادل <b>۱۰۰٪</b> کل
              </span>
            ) : (
              <span style={{ color: isPercentOk ? '#059669' : '#DC2626', fontWeight: 600 }}>
                جمع درصدها: {n(total, 2)}٪{' '}
                {isPercentOk
                  ? '✓ (دقیقاً ۱۰۰٪)'
                  : total < 100
                    ? `— ${n(100 - total, 2)}٪ باقی‌مانده تا ۱۰۰٪`
                    : `— ${n(total - 100, 2)}٪ بیشتر از ۱۰۰٪ است!`}
              </span>
            )}
          </div>
        </div>

        {/* کلید دو حالته: درصدی / سهمی */}
        {!readOnly && (
          <div
            role="group"
            aria-label="حالت محاسبه سهم"
            style={{
              display: 'inline-flex',
              background: '#E2E8F0',
              borderRadius: 10,
              padding: 3,
              gap: 3,
            }}
          >
            <button
              type="button"
              className={`btn sm ${mode === 'percent' ? 'primary' : 'ghost'}`}
              style={{
                borderRadius: 8,
                padding: '5px 12px',
                background: mode === 'percent' ? undefined : 'transparent',
              }}
              onClick={() => {
                if (mode !== 'percent') {
                  onChangeRows(convertPartnerShareMode(rows, mode, 'percent'));
                  onChangeMode('percent');
                }
              }}
            >
              درصدی (٪)
            </button>
            <button
              type="button"
              className={`btn sm ${mode === 'unit' ? 'primary' : 'ghost'}`}
              style={{
                borderRadius: 8,
                padding: '5px 12px',
                background: mode === 'unit' ? undefined : 'transparent',
              }}
              onClick={() => {
                if (mode !== 'unit') {
                  onChangeRows(convertPartnerShareMode(rows, mode, 'unit'));
                  onChangeMode('unit');
                }
              }}
            >
              سهمی (نسبتی)
            </button>
          </div>
        )}
      </div>

      {/* افزودن شریک از لیست شرکا */}
      {!readOnly && (
        <div style={{ marginBottom: rows.length > 0 ? 12 : 4 }}>
          {partners.length === 0 ? (
            <div style={{ fontSize: 12, color: '#DC2626', background: '#FEF2F2', padding: '8px 10px', borderRadius: 8 }}>
              هیچ شریکی در سیستم تعریف نشده است. ابتدا در منوی «شرکا و تسویه»، نام شرکا را ثبت کنید.
            </div>
          ) : availablePartners.length > 0 ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="input"
                style={{ flex: 1, minWidth: 200 }}
                value=""
                onChange={(e) => addPartner(e.target.value)}
              >
                <option value="">＋ انتخاب و افزودن شریک از لیست شرکا...</option>
                {availablePartners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.role ? `(${p.role})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              همه شرکای تعریف‌شده به این لیست اضافه شده‌اند.
            </div>
          )}
        </div>
      )}

      {/* کارت‌های شرکای انتخاب‌شده */}
      {rows.length > 0 && (
        <div className="form-grid" style={{ gap: 10 }}>
          {rows.map((r, idx) => {
            const p = partners.find((x) => x.id === r.partnerId);
            const val = num(r.value);
            const eqPct = pctList[idx] || 0;
            const shareAmt = splitAmounts[idx] || 0;

            return (
              <div
                className="field third"
                key={r.partnerId}
                style={{
                  background: '#FFF',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: '8px 10px',
                  margin: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                    gap: 6,
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13, color: p?.color || 'var(--text)' }}>
                    {p?.name || 'شریک'}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      className="icon-btn sm"
                      title="حذف این شریک از این فهرست"
                      onClick={() => onChangeRows(rows.filter((x) => x.partnerId !== r.partnerId))}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  )}
                </div>

                {readOnly ? (
                  <div style={{ fontSize: 13 }}>
                    {mode === 'unit' ? (
                      <div>
                        <b style={{ color: 'var(--brand, #6D28D9)' }}>
                          {n(val, 2)} از {n(total, 2)} سهم
                        </b>{' '}
                        <span className="badge gray" style={{ fontSize: 11 }}>
                          {n(eqPct, 2)}٪
                        </span>
                      </div>
                    ) : (
                      <b style={{ color: 'var(--brand, #6D28D9)' }}>{n(val, 2)}٪</b>
                    )}
                    {totalAmount != null && (
                      <div style={{ fontSize: 12, color: '#059669', fontWeight: 700, marginTop: 4 }}>
                        سهم ریالی: {money(shareAmt)}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <DecimalInput
                        min={0}
                        max={mode === 'percent' ? 100 : undefined}
                        value={r.value}
                        placeholder={mode === 'unit' ? 'سهم (مثلاً ۲)' : 'درصد (مثلاً ۵۰)'}
                        onChange={(nextVal) =>
                          onChangeRows(
                            rows.map((x) => (x.partnerId === r.partnerId ? { ...x, value: nextVal } : x)),
                          )
                        }
                      />
                      <span style={{ fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                        {mode === 'unit' ? 'سهم' : '٪'}
                      </span>
                    </div>
                    <div className="hint" style={{ fontSize: 11.5, marginTop: 5 }}>
                      {mode === 'unit' ? (
                        total > 0 ? (
                          <span style={{ display: 'block', color: 'var(--brand, #6D28D9)', fontWeight: 600 }}>
                            {n(val, 2)} از {n(total, 2)} کل = <b>{n(eqPct, 2)}٪</b>
                          </span>
                        ) : (
                          <span>تعداد سهم را وارد کنید</span>
                        )
                      ) : total > 0 ? (
                        <span>سهم از ۱۰۰: {n(val, 2)}٪</span>
                      ) : null}
                      {totalAmount != null && (
                        <div style={{ color: '#059669', fontWeight: 600, marginTop: 2 }}>
                          سهم مبلغ: {money(shareAmt)}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
