import { api } from '../../api.js';
import { useLiveData } from '../../useLiveData.js';

// The tables, the calls and the new orders, on every page of the back office.
export function useLive({ announce, onSignedOut }) {
  const { data, error, reload, change } = useLiveData('/admin/live', 5000, {
    staff: true,
    initial: { tables: null, requests: [], orders: [] },
    onData: ({ requests, orders }) => announce([...requests.map((r) => `call-${r.id}`), ...orders.map((o) => `order-${o.id}`)]),
    onSignedOut,
  });

  // Staff have seen these calls and orders: the kitchen screen shows that too.
  const acknowledge = ({ requests = [], orders = [] }) => {
    const calls = requests.map((r) => r.id);
    const ids = orders.map((o) => o.id);
    return change(
      (live) => ({
        ...live,
        requests: live.requests.filter((r) => !calls.includes(r.id)),
        orders: live.orders.filter((o) => !ids.includes(o.id)),
      }),
      () => Promise.all([
        ...calls.map((call) => api(`/staff/requests/${call}`, { method: 'PATCH', body: {}, staff: true })),
        ids.length && api('/staff/orders/ack', { method: 'POST', body: { ids }, staff: true }),
      ]),
      `รับทราบ${orders.length > 1 ? `ออเดอร์ใหม่ ${orders.length} รายการ` : [...requests, ...orders][0].table_name} แล้ว`,
    );
  };

  return { ...data, error, reload, acknowledge };
}
