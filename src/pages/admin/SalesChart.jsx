import { useEffect, useRef, useState } from 'react';
import { baht } from '../../api.js';
import { axisTicks } from './axis.js';

const axisLabel = (n) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('th-TH')} ล้าน` : n.toLocaleString('th-TH'));

// Sales per day, month or year as bars. Point at a bar, tap it or use the arrow
// keys to see its amount. rows: [{ key, name, short, bills, revenue, today }]
export default function SalesChart({ rows, label, wide }) {
  const [active, setActive] = useState(null); // { index, left }
  const chartRef = useRef(null);
  const barsRef = useRef(null);

  // A month of bars is wider than a phone: start at today, not at the 1st.
  useEffect(() => {
    const bars = barsRef.current;
    const today = bars.querySelector('.today');
    bars.scrollLeft = today ? today.offsetLeft + today.offsetWidth - bars.clientWidth * 0.8 : 0;
    setActive(null);
  }, [rows]);

  const ticks = axisTicks(Math.max(0, ...rows.map((r) => r.revenue)));
  const share = (value) => value / ticks.at(-1);

  const columnAt = (index) => barsRef.current.querySelectorAll('.bar-col')[index];
  // Puts the tooltip over a bar, or away when the bar is scrolled out of view.
  const show = (index) => {
    const column = columnAt(index).getBoundingClientRect();
    const bars = barsRef.current.getBoundingClientRect();
    const middle = column.left + column.width / 2;
    const visible = middle >= bars.left && middle <= bars.right;
    setActive(visible ? { index, left: middle - chartRef.current.getBoundingClientRect().left } : null);
  };
  const onKeyDown = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const start = Math.max(0, rows.findIndex((r) => r.today));
    const index = Math.min(rows.length - 1, Math.max(0, active ? active.index + step : start));
    columnAt(index).scrollIntoView({ block: 'nearest', inline: 'nearest' });
    show(index);
  };
  const byMouse = (action) => (e) => { if (e.pointerType === 'mouse') action(); };

  const row = active && rows[active.index];
  return (
    <div className="chart" ref={chartRef}>
      <span className="chart-unit" aria-hidden="true">บาท</span>
      <div className="chart-axis" aria-hidden="true">
        {ticks.map((t) => <span key={t}>{axisLabel(t)}</span>)}
      </div>
      <div className="chart-plot">
        <div className="chart-grid" aria-hidden="true">{ticks.map((t) => <i key={t} />)}</div>
        <div
          ref={barsRef} className={`bars ${wide ? 'bars-wide' : ''}`} tabIndex={0} role="img"
          aria-label={`กราฟ${label} ตัวเลขทั้งหมดอยู่ในตารางด้านล่าง`}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
          onPointerLeave={byMouse(() => setActive(null))}
          onScroll={() => active && show(active.index)}
        >
          {rows.map((r, i) => (
            <div
              key={r.key} className={`bar-col ${r.today ? 'today' : ''} ${active?.index === i ? 'active' : ''}`}
              onPointerEnter={byMouse(() => show(i))} onClick={() => show(i)}
            >
              <div className="bar-track"><div className="bar" style={{ height: `${share(r.revenue) * 100}%` }} /></div>
              <div className="bar-label">{r.short}</div>
            </div>
          ))}
        </div>
      </div>
      {row && (
        <div className="chart-tip" role="status" style={{ '--x': `${active.left}px`, '--share': share(row.revenue) }}>
          <strong>{baht(row.revenue)}</strong>
          <span>{row.name} · {row.bills.toLocaleString('th-TH')} บิล</span>
        </div>
      )}
    </div>
  );
}
