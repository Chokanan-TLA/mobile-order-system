import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { baht, METHOD_ICON, METHOD_LABEL, printLater, thaiDay } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { useAdmin } from '../Admin.jsx';
import SalesChart from './SalesChart.jsx';
import SubTabs from './SubTabs.jsx';

const GROUPS = [['day', 'รายวัน', 'วันที่'], ['month', 'รายเดือน', 'เดือน'], ['year', 'รายปี', 'ปี']];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

const buddhistYear = (year) => Number(year) + 543;
const pad = (n) => String(n).padStart(2, '0');
const count = (n) => n.toLocaleString('th-TH');

// Every day of the month or month of the year, so the ones without sales show
// as 0. Years are only the ones that have sales.
function periodsOf({ group, year, month, buckets }) {
  if (group === 'year') return buckets.map((b) => b.period);
  const size = group === 'day' ? new Date(year, month, 0).getDate() : 12;
  const start = group === 'day' ? `${year}-${pad(month)}` : year;
  return Array.from({ length: size }, (_, i) => `${start}-${pad(i + 1)}`);
}

function names(group, period) {
  const [year, month, day] = period.split('-').map(Number);
  if (group === 'day') return { short: String(day), name: `${day} ${MONTHS[month - 1]} ${buddhistYear(year)}` };
  if (group === 'month') return { short: MONTHS[month - 1], name: `${MONTHS_FULL[month - 1]} ${buddhistYear(year)}` };
  return { short: String(buddhistYear(year)), name: `ปี ${buddhistYear(year)}` };
}

const titleOf = ({ group, year, month }) => ({
  day: `ยอดขายรายวัน · ${MONTHS_FULL[month - 1]} ${buddhistYear(year)}`,
  month: `ยอดขายรายเดือน · ปี ${buddhistYear(year)}`,
  year: 'สรุปยอดขายรายปี',
})[group];

function downloadCsv(report, rows) {
  const lines = [['ช่วงเวลา', 'จำนวนบิล', 'ยอดขาย (บาท)'], ...rows.map((r) => [r.name, r.bills, r.revenue]), ['รวม', report.totals.bills, report.totals.revenue]];
  // The mark at the start makes Excel read the Thai text correctly.
  const csv = '\uFEFF' + lines.map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const period = { day: `${report.year}-${pad(report.month)}`, month: report.year, year: 'all' }[report.group];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = `sales-${report.group}-${period}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export default function SalesPage() {
  const { base } = useAdmin();
  const [thisYear, thisMonth] = thaiDay().split('-').map(Number);
  const [period, setPeriod] = useState({ group: 'day', year: thisYear, month: thisMonth });
  const { data: report, error, loading, reload } = useLoad(`/admin/reports/sales?${new URLSearchParams(period)}`);

  const rows = useMemo(() => {
    if (!report) return [];
    const sales = new Map(report.buckets.map((b) => [b.period, b]));
    return periodsOf(report).map((key) => ({
      key, bills: 0, revenue: 0, ...sales.get(key), ...names(report.group, key), today: thaiDay().startsWith(key),
    }));
  }, [report]);

  const views = <SubTabs tab="sales" label="มุมมองยอดขาย" />;
  if (!report) {
    return (
      <>
        {views}
        <Loading error={error} onRetry={reload}><Skeleton className="stat-row" count={4} height={96} /><Skeleton height={330} /><Skeleton height={240} /></Loading>
      </>
    );
  }
  const { group, totals, quick, outstanding, unbilled, voided } = report;
  const change = (patch) => setPeriod((p) => ({ ...p, ...patch }));
  // From a year to its months, and from a month to its days.
  const zoomIn = (key) => {
    const [year, month] = key.split('-').map(Number);
    change(group === 'year' ? { group: 'month', year } : { group: 'day', year, month });
  };

  return (
    <>
      <h2 className="sr-only">สรุปยอดขาย</h2>
      <div className="page-head no-print">
        {views}
        <div className="row gap">
          <Button icon="download" className="small" onClick={() => downloadCsv(report, rows)}>ดาวน์โหลด CSV</Button>
          <Button icon="print" className="small" onClick={() => printLater()}>พิมพ์รายงาน</Button>
        </div>
      </div>

      <div className="stat-row">
        <Stat label="วันนี้" value={quick.today} />
        <Stat label="เดือนนี้" value={quick.this_month} />
        <Stat label="ปีนี้" value={quick.this_year} />
        <Stat className="unpaid" label="ยอดค้างชำระ" value={outstanding.total} note={outstanding.orders ? `${outstanding.tables} โต๊ะ ยังไม่นับเป็นยอดขาย` : 'ไม่มีโต๊ะค้างจ่าย'} />
      </div>

      <div className="row gap wrap no-print">
        <div className="seg" role="group" aria-label="ช่วงเวลาของรายงาน">
          {GROUPS.map(([key, text]) => <button key={key} aria-pressed={period.group === key} onClick={() => change({ group: key })}>{text}</button>)}
        </div>
        {period.group === 'day' && (
          <select aria-label="เดือน" value={period.month} onChange={(e) => change({ month: Number(e.target.value) })}>
            {MONTHS_FULL.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        )}
        {period.group !== 'year' && (
          <select aria-label="ปี" value={period.year} onChange={(e) => change({ year: Number(e.target.value) })}>
            {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>พ.ศ. {buddhistYear(y)}</option>)}
          </select>
        )}
      </div>

      {error && <Loading error={error} onRetry={reload} />}
      <div className={`reports ${loading ? 'refreshing' : ''}`}>
        <div className="card report-card">
          <div className="row between wrap gap">
            <h3>{titleOf(report)}</h3>
            <div className="row gap wrap small">
              <span>ยอดรวม <strong className="brand">{baht(totals.revenue)}</strong></span>
              <span className="muted">· {count(totals.bills)} บิล</span>
              <span className="muted">· เฉลี่ย {baht(totals.bills ? Math.round(totals.revenue / totals.bills) : 0)}/บิล</span>
            </div>
          </div>
          {report.payments.length > 0 && (
            <div className="row gap wrap small">
              <span className="muted">รับชำระด้วย:</span>
              {report.payments.map((p) => (
                <span key={p.method} className="pay-chip">
                  <Icon name={METHOD_ICON[p.method] ?? 'cash'} />
                  <span>{METHOD_LABEL[p.method] ?? p.method} <strong>{baht(p.total)}</strong> <span className="muted">· {p.bills} บิล</span></span>
                </span>
              ))}
            </div>
          )}
          {rows.length ? <SalesChart rows={rows} label={titleOf(report)} wide={group === 'year'} /> : <p className="muted center">ยังไม่มียอดขาย</p>}
        </div>

        <div className="report-grid">
          <table className="card grid">
            <thead><tr><th>{GROUPS.find(([key]) => key === group)[2]}</th><th className="num">บิล</th><th className="num">ยอดขาย</th></tr></thead>
            <tbody>
              {rows.filter((r) => r.bills > 0 || group !== 'day').map((r) => (
                <tr key={r.key} className={r.bills ? '' : 'dim'}>
                  <td>{group === 'day' ? r.name : <button className="link" onClick={() => zoomIn(r.key)}>{r.name}</button>}</td>
                  <td className="num">{count(r.bills)}</td>
                  <td className="num">{baht(r.revenue)}</td>
                </tr>
              ))}
              {group === 'day' && totals.bills === 0 && <tr><td colSpan={3} className="muted center">ยังไม่มียอดขายในเดือนนี้</td></tr>}
            </tbody>
            <tfoot><tr><th>รวม</th><th className="num">{count(totals.bills)}</th><th className="num">{baht(totals.revenue)}</th></tr></tfoot>
          </table>

          <table className="card grid">
            <thead><tr><th>เมนูขายดี</th><th className="num">จำนวน</th><th className="num">ยอดขาย</th></tr></thead>
            <tbody>
              {report.top.map((t, i) => (
                <tr key={t.name}><td>{i + 1}. {t.name}</td><td className="num">{count(t.qty)}</td><td className="num">{baht(t.revenue)}</td></tr>
              ))}
              {report.top.length === 0 && <tr><td colSpan={3} className="muted center">—</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="muted small">
          นับเฉพาะบิลที่ชำระแล้ว ตามเวลาที่ชำระ (เวลาประเทศไทย)
          {voided.bills > 0 && <> · ไม่รวมบิลที่ยกเลิก {count(voided.bills)} บิล {baht(voided.total)} ดูได้ที่<Link className="link" to={`${base}/admin/sales/bills`}>ประวัติบิล</Link></>}
          {unbilled.orders > 0 && ` · มีออเดอร์เก่าที่ไม่เคยเช็คบิล ${count(unbilled.orders)} ออเดอร์ รวม ${baht(unbilled.total)} ไม่รวมอยู่ในรายงานนี้`}
        </p>
      </div>
    </>
  );
}

function Stat({ label, value, note, className = '' }) {
  return (
    <div className={`card stat ${className}`}>
      <div className="muted small">{label}</div>
      <div className="stat-num">{baht(value)}</div>
      {note && <div className="muted small">{note}</div>}
    </div>
  );
}
