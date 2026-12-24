// What a page shows until its data is there: a spinner, or what went wrong.
export default function Loading({ error, onRetry }) {
  if (!error) return <div className="spinner" role="status" aria-label="กำลังโหลด" />;
  return (
    <div className="empty" role="alert">
      <p className="error">โหลดข้อมูลไม่สำเร็จ: {error}</p>
      <button className="btn ghost" onClick={onRetry}>ลองอีกครั้ง</button>
    </div>
  );
}
