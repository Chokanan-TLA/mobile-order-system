import { useRef, useState } from 'react';
import { api, baht, billNumber, dateTime, METHOD_LABEL, thaiDay } from '../../api.js';
import { useLoad } from '../../useLoad.js';
import { useSettled } from '../../useSettled.js';
import Button from '../../components/Button.jsx';
import { alertDialog } from '../../components/Dialog.jsx';
import Icon from '../../components/Icon.jsx';
import Loading from '../../components/Loading.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { useAdmin } from '../Admin.jsx';
import BillDetail from './BillDetail.jsx';
import SubTabs from './SubTabs.jsx';

const PERIODS = [
  ['ทั้งหมด', () => ({ from: '', to: '' })],
  ['วันนี้', () => ({ from: thaiDay(), to: thaiDay() })],
  ['เมื่อวาน', () => ({ from: thaiDay(1), to: thaiDay(1) })],
  ['7 วันล่าสุด', () => ({ from: thaiDay(6), to: thaiDay() })],
];

export default function BillsPage() {
  const { me } = useAdmin();
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [opened, setOpened] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const query = new URLSearchParams({ q: useSettled(search.trim()), ...period }).toString();
  const { data, error, loading, reload, setData } = useLoad(`/admin/bills?${query}`);
  const shownQuery = useRef(query);
  shownQuery.current = query;

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await api(`/admin/bills?${query}&offset=${data.bills.length}`);
      // Leave out bills that moved to this page because new ones came in before
      // them, and forget the answer when the search changed in the meantime.
      if (shownQuery.current === query) {
        setData((d) => ({ ...next, bills: [...d.bills, ...next.bills.filter((b) => !d.bills.some((x) => x.id === b.id))] }));
      }
    } catch (e) {
      alertDialog(e.message);
    }
    setLoadingMore(false);
  };
  const onVoided = (bill) => {
    toast(`ยกเลิกบิล ${billNumber(bill)} แล้ว`);
    setOpened(bill);
    setData(({ summary, ...d }) => ({
      ...d,
      bills: d.bills.map((b) => (b.id === bill.id ? bill : b)),
      summary: { ...summary, voided: summary.voided + 1, total: summary.total - bill.total },
    }));
  };

  const filtered = search.trim() || period.from || period.to;
  return (
    <>
      <h2 className="sr-only">ประวัติบิล</h2>
      <SubTabs tab="sales" label="มุมมองยอดขาย" />
      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" aria-label="ค้นหาบิล" placeholder="เลขที่บิล ชื่อโต๊ะ หรือชื่อเมนู" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <div className="date-range">
          <input type="date" aria-label="ตั้งแต่วันที่" value={period.from} max={period.to || undefined} onChange={(e) => setPeriod((p) => ({ ...p, from: e.target.value }))} />
          <span aria-hidden="true">ถึง</span>
          <input type="date" aria-label="ถึงวันที่" value={period.to} min={period.from || undefined} onChange={(e) => setPeriod((p) => ({ ...p, to: e.target.value }))} />
        </div>
      </div>
      <div className="chips" role="group" aria-label="ช่วงเวลา">
        {PERIODS.map(([label, days]) => (
          <button key={label} aria-pressed={JSON.stringify(days()) === JSON.stringify(period)} onClick={() => setPeriod(days())}>{label}</button>
        ))}
      </div>

      {(!data || error) && <Loading error={error} onRetry={reload}><Skeleton className="bill-list" count={6} height={60} /></Loading>}
      {data && !error && (
        <div className={loading ? 'refreshing' : ''}>
          <p className="bill-summary muted" role="status">
            {/* The total is only there for people who may see the sales. */}
            {(data.summary.count - (data.summary.voided ?? 0)).toLocaleString('th-TH')} บิล{data.summary.total !== undefined && <> รวม <strong>{baht(data.summary.total)}</strong></>}
            {data.summary.voided > 0 && ` · ยกเลิกแล้ว ${data.summary.voided} บิล ไม่รวมในยอดนี้`}
          </p>
          {data.bills.length === 0 && (
            <div className="empty"><p className="muted">{filtered ? 'ไม่พบบิลที่ตรงกับที่ค้นหา' : 'ยังไม่มีบิล บิลจะอยู่ที่นี่หลังจากรับชำระเงิน'}</p></div>
          )}
          <ul className="plain bill-list">
            {data.bills.map((b) => (
              <li key={b.id}>
                <button className={`card bill-row ${b.voided_at ? 'voided' : ''}`} onClick={() => setOpened(b)}>
                  <strong className="bill-no">{billNumber(b)}</strong>
                  <span className="bill-table one-line">{b.table_name}</span>
                  <span className="bill-meta muted small">{dateTime(b.paid_at)} · {METHOD_LABEL[b.payment_method] ?? b.payment_method}</span>
                  <span className="bill-state">{b.voided_at && <span className="tag void">ยกเลิกแล้ว</span>}</span>
                  <strong className="bill-amount">{baht(b.total)}</strong>
                </button>
              </li>
            ))}
          </ul>
          {data.bills.length < data.summary.count && (
            <div className="center"><Button loading={loadingMore} onClick={loadMore}>โหลดเพิ่ม</Button></div>
          )}
        </div>
      )}
      {opened && <BillDetail bill={{ ...opened, shop_name: data?.shop_name }} onClose={() => setOpened(null)} onVoided={me.can.includes('void') ? onVoided : null} />}
    </>
  );
}
