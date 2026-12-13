import { useState } from 'react';
import { api } from '../api/client';
import { Icon } from '../components/Icon';
import { Sheet, useAction, useToast } from '../components/ui';

/** Domain and the last 4 characters: enough to tell links apart, not enough to read the secret over a shoulder. */
export const shortLink = (link: string) => {
  try {
    const u = new URL(link);
    return `${u.host}${u.pathname.slice(0, 3)}…${u.pathname.slice(-4)}`;
  } catch {
    return '…' + link.slice(-4);
  }
};

/** O-05, O-06, O-08: the client's own page address, to copy into any chat; a new one kills the old (FR-49 logs it). */
export function ClientLink({ kind, id, link, onReplaced }: { kind: 'bookings' | 'orders'; id: string; link: string; onReplaced?: () => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const [fresh, setFresh] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const shown = fresh ?? link;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = () => navigator.clipboard.writeText(shown).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати', true));
  const share = () => navigator.share({ url: shown }).catch(() => {}); // closing the share menu rejects
  const replace = async () => {
    const r = await run(() => api.post<{ link: string }>(`/admin/${kind}/${id}/new-link`), 'Посилання замінено');
    if (r) { setFresh(r.link); setConfirm(false); onReplaced?.(); }
  };

  return (
    <section className="pad sec">
      <div className="card">
        <p className="n-label" style={{ margin: '0 0 8px' }}>Посилання для клієнта</p>
        <p className="body" data-testid="client-link" style={{ margin: '0 0 12px', wordBreak: 'break-all' }}>{shortLink(shown)}</p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="n-btn n-btn--secondary n-btn--sm" onClick={copy}>Копіювати</button>
          {canShare && <button className="n-btn n-btn--secondary n-btn--sm" onClick={share}>Поділитися</button>}
          <button className="n-btn n-btn--ghost n-btn--sm" onClick={() => setConfirm(true)}>Нове посилання</button>
        </div>
        <div className="note note--warn mt-3"><Icon name="alert" sm /><span>Надсилайте посилання лише клієнту: хто його має, може змінити або скасувати.</span></div>
      </div>
      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Створити нове посилання?" footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setConfirm(false)}>Скасувати</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={busy} onClick={replace}>Нове посилання</button>
      </>}>
        <p className="body">Старе посилання, зокрема в листі клієнта, перестане відкриватися. Новим треба буде поділитися з клієнтом знову.</p>
      </Sheet>
    </section>
  );
}
