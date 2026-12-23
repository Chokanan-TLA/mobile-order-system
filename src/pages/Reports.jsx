import { useEffect, useRef, useState } from 'react';
import { api, baht, printLater, METHOD_LABEL } from '../api.js';

const MODES = [
  ['day', 'รายวัน'],
  ['month', 'รายเดือน'],
  ['year', 'รายปี'],
];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const be = (y) => Number(y) + 543; // Thai Buddhist year

const pad = (n) => String(n).padStart(2, '0');

// Every day of the month / month of the year, so days without sales show as 0.
function fillBuckets(data) {
  const byKey = new Map(data.buckets.map((b) => [b.period, b]));
  let keys;
  if (data.group === 'day') {
    const days = new Date(data.year, data.month, 0).getDate();
    keys = Array.from({ length: days }, (_, i) => `${data.year}-${pad(data.month)}-${pad(i + 1)}`);
  } else if (data.group === 'month') {
    keys = Array.from({ length: 12 }, (_, i) => `${data.year}-${pad(i + 1)}`);
  } else {
    keys = data.buckets.map((b) => b.period);
  }
  return keys.map((k) => byKey.get(k) ?? { period: k, bills: 0, revenue: 0 });
}

function label(group, period, short = false) {
  const [y, m, d] = period.split('-').map(Number);
  if (group === 'day') return short ? String(d) : `${d} ${MONTHS[m - 1]} ${be(y)}`;
  if (group === 'month') return short ? MONTHS[m - 1] : `${MONTHS_FULL[m - 1]} ${be(y)}`;
  return `${be(y)}`;
}

export default function Reports() {
  const today = new Date();
  const [group, setGroup] = useState('day');
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api(`/admin/reports/sales?group=${group}&year=${year}&month=${month}`, { staff: true })
      .then(setData)
      .catch((e) => setError(e.message));
  }, [group, year, month]);

  // A month of bars is wider than a phone: start at today, not at the 1st.
  const barsRef = useRef(null);
  useEffect(() => {
    const box = barsRef.current;
    const bar = box?.querySelector('.today');
    if (box) box.scrollLeft = bar ? bar.offsetLeft + bar.offsetWidth - box.clientWidth * 0.8 : 0;
  }, [data]);

  const rows = data ? fillBuckets(data) : [];
  const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const max = Math.max(1, ...rows.map((r) => r.revenue));
  const years = Array.from({ length: 6 }, (_, i) => today.getFullYear() - i);

  const title =
    group === 'day' ? `ยอดขายรายวัน · ${MONTHS_FULL[month - 1]} ${be(year)}`
      : group === 'month' ? `ยอดขายรายเดือน · ปี ${be(year)}`
        : 'สรุปยอดขายรายปี';

  const downloadCsv = () => {
    const lines = [['ช่วงเวลา', 'จำนวนบิล', 'ยอดขาย (บาท)'], ...rows.map((r) => [label(group, r.period), r.bills, r.revenue]),
      ['รวม', data.totals.bills, data.totals.revenue]];
    const csv = '﻿' + lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `sales-${group}-${group === 'day' ? `${year}-${pad(month)}` : group === 'month' ? year : 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="reports">
      <div className="page-head no-print">
        <h2>สรุปยอดขาย</h2>
        <div className="row gap">
          <button className="btn ghost small" disabled={!data} onClick={downloadCsv}>ดาวน์โหลด CSV</button>
          <button className="btn ghost small" disabled={!data} onClick={() => printLater()}>พิมพ์รายงาน</button>
        </div>
      </div>

      {data && (
        <div className="stat-row">
          <div className="stat"><div className="muted small">วันนี้</div><div className="stat-num">{baht(data.quick.today)}</div></div>
          <div className="stat"><div className="muted small">เดือนนี้</div><div className="stat-num">{baht(data.quick.this_month)}</div></div>
          <div className="stat"><div className="muted small">ปีนี้</div><div className="stat-num">{baht(data.quick.this_year)}</div></div>
          <div className="stat unpaid">
            <div className="muted small">ยอดค้างชำระ</div>
            <div className="stat-num">{baht(data.outstanding.total)}</div>
            <div className="muted small">{data.outstanding.orders ? `${data.outstanding.tables} โต๊ะ ยังไม่นับเป็นยอดขาย` : 'ไม่มีโต๊ะค้างจ่าย'}</div>
          </div>
        </div>
      )}

      <div className="row gap wrap no-print">
        <nav className="seg">
          {MODES.map(([k, l]) => (
            <button key={k} className={group === k ? 'active' : ''} onClick={() => setGroup(k)}>{l}</button>
          ))}
        </nav>
        {group === 'day' && (
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS_FULL.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
          </select>
        )}
        {group !== 'year' && (
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y} value={y}>พ.ศ. {be(y)}</option>)}
          </select>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {!data && !error && <div className="spinner" />}
      {data && (
        <>
          <div className="report-card">
            <div className="row between wrap gap">
              <h3>{title}</h3>
              <div className="row gap wrap small">
                <span>ยอดรวม <strong className="brand">{baht(data.totals.revenue)}</strong></span>
                <span className="muted">· {data.totals.bills.toLocaleString('th-TH')} บิล</span>
                <span className="muted">· เฉลี่ย {baht(data.totals.bills ? Math.round(data.totals.revenue / data.totals.bills) : 0)}/บิล</span>
              </div>
            </div>
            {data.payments.length > 0 && (
              <div className="row gap wrap small pay-split">
                <span className="muted">รับชำระด้วย:</span>
                {data.payments.map((p) => (
                  <span key={p.method} className="pay-chip">
                    {p.method === 'promptpay' ? '📱' : '💵'} {METHOD_LABEL[p.method] ?? p.method} <strong>{baht(p.total)}</strong>
                    <span className="muted"> · {p.bills} บิล</span>
                  </span>
                ))}
              </div>
            )}
            {rows.length === 0 ? (
              <p className="muted center">ยังไม่มียอดขาย</p>
            ) : (
              <div ref={barsRef} className={`bars bars-${group}`}>
                {rows.map((r) => (
                  <div key={r.period} className={`bar-col ${r.period === todayKey ? 'today' : ''}`} title={`${label(group, r.period)}: ${baht(r.revenue)} (${r.bills} บิล)`}>
                    <div className="bar-track"><div className="bar" style={{ height: `${(r.revenue / max) * 100}%` }} /></div>
                    <div className="bar-label">{label(group, r.period, true)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="report-grid">
            <table className="grid">
              <thead><tr><th>{group === 'day' ? 'วันที่' : group === 'month' ? 'เดือน' : 'ปี'}</th><th className="num">บิล</th><th className="num">ยอดขาย</th></tr></thead>
              <tbody>
                {rows.filter((r) => r.bills > 0 || group !== 'day').map((r) => (
                  <tr key={r.period} className={r.bills ? '' : 'dim'}>
                    <td>
                      {group === 'year' || group === 'month' ? (
                        <button className="link" onClick={() => {
                          const [y, m] = r.period.split('-').map(Number);
                          setYear(y);
                          if (group === 'month') { setMonth(m); setGroup('day'); } else setGroup('month');
                        }}>{label(group, r.period)}</button>
                      ) : label(group, r.period)}
                    </td>
                    <td className="num">{r.bills.toLocaleString('th-TH')}</td>
                    <td className="num">{baht(r.revenue)}</td>
                  </tr>
                ))}
                {group === 'day' && data.totals.bills === 0 && <tr><td colSpan={3} className="muted center">ยังไม่มียอดขายในเดือนนี้</td></tr>}
              </tbody>
              <tfoot><tr><th>รวม</th><th className="num">{data.totals.bills.toLocaleString('th-TH')}</th><th className="num">{baht(data.totals.revenue)}</th></tr></tfoot>
            </table>

            <table className="grid">
              <thead><tr><th>เมนูขายดี</th><th className="num">จำนวน</th><th className="num">ยอดขาย</th></tr></thead>
              <tbody>
                {data.top.map((t, i) => (
                  <tr key={t.name}><td>{i + 1}. {t.name}</td><td className="num">{t.qty.toLocaleString('th-TH')}</td><td className="num">{baht(t.revenue)}</td></tr>
                ))}
                {data.top.length === 0 && <tr><td colSpan={3} className="muted center">—</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            นับเฉพาะบิลที่ชำระแล้ว ตามเวลาที่ชำระ (เวลาประเทศไทย)
            {data.unbilled.orders > 0 && ` · มีออเดอร์เก่าที่ไม่เคยเช็คบิล ${data.unbilled.orders.toLocaleString('th-TH')} ออเดอร์ รวม ${baht(data.unbilled.total)} ไม่รวมอยู่ในรายงานนี้`}
          </p>
        </>
      )}
    </div>
  );
}
