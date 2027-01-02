import { useState } from 'react';
import { api, dateTime } from '../../api.js';
import { copyText } from '../../copy.js';
import { forgetSession } from '../../session.js';
import { useLoad } from '../../useLoad.js';
import Button from '../../components/Button.jsx';
import { alertDialog, confirmDialog } from '../../components/Dialog.jsx';
import Loading from '../../components/Loading.jsx';
import Modal from '../../components/Modal.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { toast } from '../../components/Toast.jsx';
import { KEEP_DAYS } from '../../../shared/application.js';
import OpenShop from './OpenShop.jsx';

const STATES = { pending: 'รอตรวจ', approved: 'อนุมัติแล้ว', rejected: 'ไม่อนุมัติ' };
const TAG = { pending: 'state-busy', approved: 'state-free', rejected: 'void' };
const NOTHING = { pending: 'ไม่มีใบสมัครที่รอตรวจ', approved: 'ยังไม่มีใบสมัครที่อนุมัติ', rejected: 'ไม่มีใบสมัครที่ไม่อนุมัติ' };

// People who ask for a shop (/apply). `onOpened` gets the answer about the new
// shop and its owner, `tabs` shows how many are still waiting.
export default function ApplicationsPage({ tabs, onOpened }) {
  const { data, error, reload } = useLoad('/platform/applications');
  const [state, setState] = useState('pending');
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const count = (s) => data?.filter((a) => a.status === s).length;
  const decided = (done) => {
    forgetSession(); // it also says how many are waiting
    reload();
    if (done) toast(done);
  };
  const send = async (a, path, method, done) => {
    try {
      await api(`/platform/applications/${a.id}${path}`, { method });
      decided(done);
    } catch (e) {
      alertDialog(e.message, { title: 'ทำรายการไม่สำเร็จ' });
      reload();
    }
  };
  const remove = async (a) => {
    const ok = await confirmDialog(
      `ชื่อ เบอร์โทร อีเมล และทุกอย่างในใบสมัครจะหายถาวร${a.status === 'approved' ? ' ส่วนร้านที่เปิดแล้วยังอยู่เหมือนเดิม' : ''}`,
      { title: `ลบใบสมัครของ${a.shop_name}?`, danger: true, okText: 'ลบถาวร' });
    if (ok) send(a, '', 'DELETE', 'ลบใบสมัครแล้ว');
  };
  const shown = data?.filter((a) => a.status === state) ?? [];

  return (
    <>
      {tabs(count('pending'))}
      <div className="page-head">
        <h2>ใบสมัครเปิดร้าน</h2>
        <Button icon="copy" onClick={() => copyText(`${window.location.origin}/apply`, 'คัดลอกลิงก์หน้าสมัครแล้ว')}>คัดลอกลิงก์หน้าสมัคร</Button>
      </div>
      {!data && <Loading error={error} onRetry={reload}><Skeleton className="item-list" count={3} height={220} /></Loading>}
      {data && error && <Loading error={error} onRetry={reload} />}
      {data && (
        <>
          <div className="chips" role="group" aria-label="สถานะใบสมัคร">
            {Object.entries(STATES).map(([s, label]) => (
              <button key={s} type="button" aria-pressed={state === s} onClick={() => setState(s)}>{label} {count(s)}</button>
            ))}
          </div>
          {!shown.length && (
            <div className="card empty">
              <p>{NOTHING[state]}</p>
              {state === 'pending' && <p className="muted small">ส่งลิงก์หน้าสมัครให้เจ้าของร้าน หรือใส่ไว้ในโฆษณา ใบสมัครจะขึ้นที่นี่</p>}
            </div>
          )}
          <ul className="item-list" aria-label="ใบสมัคร">
            {shown.map((a) => (
              <li key={a.id} className="card shop-card">
                <div className="page-head">
                  <div className="item-text">
                    <h3>{a.shop_name}</h3>
                    <div className="muted small">{[a.kind, a.province, a.table_count].filter(Boolean).join(' · ')}</div>
                  </div>
                  <span className={`tag ${TAG[a.status]}`}>{STATES[a.status]}</span>
                </div>
                <dl className="facts">
                  <dt>ผู้สมัคร</dt><dd>{a.name}</dd>
                  <dt>โทร</dt><dd><a className="link" href={`tel:${a.phone}`}>{a.phone}</a></dd>
                  {a.line_id && <><dt>LINE</dt><dd>{a.line_id}</dd></>}
                  <dt>อีเมล</dt><dd>{a.email}</dd>
                  {a.page_url && <><dt>เพจร้าน</dt><dd><a className="link" href={a.page_url} target="_blank" rel="noopener noreferrer nofollow">{a.page_url}</a></dd></>}
                  {a.message && <><dt>ข้อความ</dt><dd>{a.message}</dd></>}
                  <dt>ส่งเมื่อ</dt><dd>{dateTime(a.created_at)}</dd>
                  {a.decided_at && <><dt>{STATES[a.status]}</dt><dd>{dateTime(a.decided_at)} โดย {a.decided_by}{a.slug && ` · /s/${a.slug}`}</dd></>}
                  {a.reason && <><dt>เหตุผล</dt><dd>{a.reason}</dd></>}
                </dl>
                {a.status === 'pending' && a.twins > 0 && <p className="warn-box">อีเมลหรือเบอร์นี้มีใบสมัครอื่นอีก {a.twins} ใบ อาจส่งซ้ำ</p>}
                {a.status === 'pending' && a.has_account && <p className="warn-box">อีเมลนี้มีบัญชีอยู่แล้ว ถ้าอนุมัติ ร้านใหม่จะไปอยู่ในบัญชีเดิม โทรยืนยันก่อนว่าเป็นคนเดียวกัน</p>}
                <div className="row gap wrap">
                  {a.status === 'pending' && (
                    <>
                      <Button className="small" icon="check" aria-label={`อนุมัติ ${a.shop_name}`} onClick={() => setApproving(a)}>อนุมัติและเปิดร้าน</Button>
                      <Button kind="ghost" className="small" aria-label={`ไม่อนุมัติ ${a.shop_name}`} onClick={() => setRejecting(a)}>ไม่อนุมัติ</Button>
                    </>
                  )}
                  {a.status === 'rejected' && <Button className="small" aria-label={`พิจารณาใหม่ ${a.shop_name}`} onClick={() => send(a, '/reopen', 'POST', 'ย้ายกลับไปรอตรวจแล้ว')}>พิจารณาใหม่</Button>}
                  {a.status !== 'pending' && <Button kind="ghost" className="small" icon="trash" aria-label={`ลบใบสมัคร ${a.shop_name}`} onClick={() => remove(a)}>ลบใบสมัคร</Button>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {approving && <OpenShop application={approving} onClose={() => setApproving(null)} onOpened={(answer) => { setApproving(null); decided(); onOpened(answer); }} />}
      {rejecting && <Reject application={rejecting} onClose={() => setRejecting(null)} onRejected={() => { setRejecting(null); decided('บันทึกว่าไม่อนุมัติแล้ว'); }} />}
    </>
  );
}

function Reject({ application: a, onClose, onRejected }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await api(`/platform/applications/${a.id}/reject`, { method: 'POST', body: { reason } });
      onRejected();
    } catch (err) {
      alertDialog(err.message, { title: 'บันทึกไม่สำเร็จ' });
      setSaving(false);
    }
  };
  return (
    <Modal
      size="sm" title={`ไม่อนุมัติ${a.shop_name}?`} onClose={onClose} onSubmit={save}
      footer={<><Button onClick={onClose}>ยกเลิก</Button><Button kind="danger" type="submit" loading={saving}>ไม่อนุมัติ</Button></>}
    >
      <label className="field">
        <span>เหตุผล (ไม่บังคับ ผู้สมัครจะเห็นข้อความนี้)</span>
        <textarea data-autofocus rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <p className="muted small">เปลี่ยนใจกด "พิจารณาใหม่" ได้ ใบสมัครที่ไม่อนุมัติจะถูกลบเองหลังครบ {KEEP_DAYS} วัน</p>
    </Modal>
  );
}
