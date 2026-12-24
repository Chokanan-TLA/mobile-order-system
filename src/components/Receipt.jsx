import { baht, billNumber, dateTime, METHOD_LABEL } from '../api.js';

// One bill as it is printed on 80mm paper: what a table owes now, the receipt
// after it paid, or a copy from the history. `children` go under the total.
export default function Receipt({ bill, copy = false, printedAt, children }) {
  const paid = Boolean(bill.paid_at);
  const quantity = bill.items.reduce((sum, line) => sum + line.qty, 0);
  return (
    <div className="receipt">
      <div className="center">
        {bill.shop_name && <div className="receipt-shop">{bill.shop_name}</div>}
        <h2>{paid ? 'ใบเสร็จรับเงิน' : 'บิลค่าอาหาร'}{copy && ' (สำเนา)'}</h2>
        <div className="receipt-table">{bill.table_name}</div>
        {paid && <div className="small">เลขที่บิล {billNumber(bill.id)}</div>}
        <div className="small muted">
          เปิดโต๊ะ {dateTime(bill.opened_at)} · {paid ? `ชำระ ${dateTime(bill.paid_at)}` : `พิมพ์ ${dateTime(printedAt)}`}
        </div>
      </div>
      <table className="receipt-lines">
        <tbody>
          {bill.items.map((line, i) => (
            <tr key={i}>
              <td className="nowrap">{line.qty}×</td>
              <td>
                {line.name}
                {line.options.length > 0 && <div className="small muted">{line.options.map((o) => o.choice).join(', ')}</div>}
              </td>
              <td className="num">{baht(line.line_total)}</td>
            </tr>
          ))}
          {bill.items.length === 0 && <tr><td colSpan={3} className="muted center">ไม่มีรายการ</td></tr>}
        </tbody>
      </table>
      <div className="row between receipt-total"><span>รวมทั้งหมด</span><strong>{baht(bill.total)}</strong></div>
      {bill.cash_received != null && (
        <>
          <div className="row between"><span>รับเงินสด</span><span>{baht(bill.cash_received)}</span></div>
          <div className="row between"><span>เงินทอน</span><strong>{baht(bill.cash_received - bill.total)}</strong></div>
        </>
      )}
      <div className="small muted center">{bill.order_count} ออเดอร์ · {quantity} รายการ</div>
      {paid && !bill.voided_at && <div className="center paid-stamp">ชำระเงินแล้ว · {METHOD_LABEL[bill.payment_method] ?? bill.payment_method}</div>}
      {bill.voided_at && (
        <div className="center paid-stamp void-stamp">
          ยกเลิกบิลแล้ว
          <div className="small">{dateTime(bill.voided_at)} · {bill.void_reason}</div>
        </div>
      )}
      {children}
      <div className="center small print-only">ขอบคุณที่ใช้บริการ</div>
    </div>
  );
}
