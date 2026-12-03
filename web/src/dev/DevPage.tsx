import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { TopBar, useAction } from '../components/ui';
import { dateTime, POST_NAMES } from '../lib/format';

interface Msg { id: string; template: string; channel: string; recipient: string; subject: string | null; body: string; toOwner: boolean; createdAt: string }
interface Parcel { trackingNumber: string; service: string; state: string; updatedAt: string }

const STATES: [string, string][] = [['IN_TRANSIT', 'В дорозі'], ['AT_BRANCH', 'У відділенні'], ['RECEIVED', 'Отримано'], ['RETURNING', 'Повертається'], ['RETURNED', 'Повернулась']];

/**
 * Development tools (not part of the design): what the mock providers "sent" and the mock post service.
 * Lets you read sign-in codes and MT-01…MT-08, and move parcels along to trigger "received".
 */
export function DevPage() {
  const qc = useQueryClient();
  const { run } = useAction();
  const msgs = useQuery({ queryKey: ['dev-messages'], queryFn: () => api.get<Msg[]>('/dev/messages'), refetchInterval: 3000 });
  const parcels = useQuery({ queryKey: ['dev-parcels'], queryFn: () => api.get<Parcel[]>('/dev/parcels'), refetchInterval: 5000 });
  return (
    <main className="app app--wide" style={{ paddingBottom: 40 }}>
      <TopBar back="/" title="Dev · моки інтеграцій" right={<button className="n-btn n-btn--ghost n-btn--sm" onClick={() => run(() => api.post('/dev/run-jobs'), 'Задачі виконано')}>Run jobs</button>} />
      <section className="pad sec">
        <h2 className="h2">Посилки (мок пошти)</h2>
        {parcels.data?.length === 0 && <p className="n-meta">Посилок ще немає — позначте замовлення як надіслане в адмінці.</p>}
        <div className="n-list mt-3">
          {parcels.data?.map((p) => (
            <div key={p.trackingNumber} className="n-listrow" style={{ flexWrap: 'wrap' }}>
              <div className="n-listrow__main"><p className="n-listrow__title">ТТН {p.trackingNumber}</p><span className="n-meta">{POST_NAMES[p.service]} · {dateTime(p.updatedAt)}</span></div>
              <div className="n-row-h">
                {STATES.map(([k, t]) => (
                  <button key={k} className={`n-chip n-glass ${p.state === k ? 'n-chip--selected' : ''}`} style={{ height: 32 }} onClick={() => run(() => api.post(`/dev/parcels/${p.trackingNumber}`, { state: k })).then(() => qc.invalidateQueries())}>{t}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="pad sec">
        <h2 className="h2">Надіслані повідомлення</h2>
        <p className="n-meta">Листи, які надіслав магазин (з моком — лише записані тут). Найновіші зверху.</p>
        <div className="n-list mt-3">
          {msgs.data?.map((m) => (
            <div key={m.id} className="n-listrow" style={{ alignItems: 'flex-start' }}>
              <div className="n-listrow__main">
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <span className="n-pill n-pill--brand">{m.template}</span>
                  <span className="n-pill n-pill--neutral">{m.channel}</span>
                  {m.toOwner && <span className="n-pill n-pill--warning">власниці</span>}
                  <span className="n-meta">{m.recipient} · {dateTime(m.createdAt)}</span>
                </div>
                <p className="dev-msg" style={{ margin: '6px 0 0' }}>{m.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
