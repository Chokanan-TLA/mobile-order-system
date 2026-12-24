import Button from './Button.jsx';

// What a page shows until its data is there: its Skeleton (the children), or
// what went wrong.
export default function Loading({ error, onRetry, children }) {
  if (!error) return <div className="loading" role="status" aria-label="กำลังโหลด">{children}</div>;
  return (
    <div className="empty" role="alert">
      <p className="error">โหลดข้อมูลไม่สำเร็จ: {error}</p>
      <Button onClick={onRetry}>ลองอีกครั้ง</Button>
    </div>
  );
}
