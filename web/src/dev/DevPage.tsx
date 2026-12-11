import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { TopBar, useAction } from '../components/ui';
import { useParams } from 'react-router-dom';
import { dateTime, money } from '../lib/format';

interface Msg { id: string; template: string; channel: string; recipient: string; subject: string | null; body: string; toOwner: boolean; createdAt: string }
interface BankInvoice { invoiceId: string; status: string; amount: number; reference: string; modifiedDate: string; cancelList?: { status: string; amount: number; extRef: string }[] }
interface Bank { refundMode: 'ok' | 'declined' | 'processing'; invoices: BankInvoice[] }
const REFUND_MODES: [Bank['refundMode'], string][] = [['ok', 'Повернення проходять'], ['declined', 'Банк відхиляє повернення'], ['processing', 'Повернення в обробці']];
const SCENARIOS: [string, string][] = [
  ['pay', 'Оплатити'],
  ['decline', 'Відхилити картку'],
  ['processing', 'Залишити в обробці (3-D Secure)'],
  ['pay-lost-callback', 'Оплатити, але callback загубився'],
];


/**
 * Development tools (not part of the design): what the mock providers "sent" and the mock bank.
 * Lets you read sign-in codes and MT-01…MT-08, and steer the bank's refunds.
 */
export function DevPage() {
  const qc = useQueryClient();
  const { run } = useAction();
  const msgs = useQuery({ queryKey: ['dev-messages'], queryFn: () => api.get<Msg[]>('/dev/messages'), refetchInterval: 3000 });
  const bank = useQuery({ queryKey: ['dev-bank'], queryFn: () => api.get<Bank>('/dev/bank'), refetchInterval: 3000 });
  const refresh = () => qc.invalidateQueries();
  return (
    <main className="app app--wide" style={{ paddingBottom: 40 }}>
      <TopBar back="/" title="Dev · моки інтеграцій" right={<button className="n-btn n-btn--ghost n-btn--sm" onClick={() => run(() => api.post('/dev/run-jobs'), 'Задачі виконано')}>Run jobs</button>} />
      <section className="pad sec">
        <h2 className="h2">Банк (мок plata by mono)</h2>
        <p className="n-meta">Той самий адаптер, що й у продакшені, але «банк» відповідає з пам'яті. Сторінка оплати — /dev/bank/…</p>
        <div className="n-row-h mt-3" style={{ flexWrap: 'wrap' }}>
          {REFUND_MODES.map(([k, t]) => (
            <button key={k} className={`n-chip n-glass ${bank.data?.refundMode === k ? 'n-chip--selected' : ''}`} style={{ height: 32 }} onClick={() => run(() => api.post('/dev/bank/refunds', { mode: k })).then(refresh)}>{t}</button>
          ))}
          <button className="n-btn n-btn--ghost n-btn--sm" onClick={() => run(() => api.post('/dev/bank/refunds', { settle: 'success' }), 'Повернення завершено').then(refresh)}>Завершити повернення в обробці</button>
        </div>
        {bank.data?.invoices.length === 0 && <p className="n-meta mt-3">Рахунків ще немає.</p>}
        <div className="n-list mt-3">
          {bank.data?.invoices.map((i) => (
            <div key={i.invoiceId} className="n-listrow" style={{ flexWrap: 'wrap' }}>
              <div className="n-listrow__main">
                <p className="n-listrow__title">{i.invoiceId} · {i.status} · {money(i.amount)}</p>
                <span className="n-meta">{i.reference} · {dateTime(i.modifiedDate)}{i.cancelList?.length ? ` · повернень: ${i.cancelList.map((c) => `${money(c.amount)} ${c.status}`).join(', ')}` : ''}</span>
              </div>
              {i.status === 'processing' && (
                <div className="n-row-h">
                  <button className="n-chip n-glass" style={{ height: 32 }} onClick={() => run(() => api.post(`/dev/bank/invoices/${i.invoiceId}/finish`, { outcome: 'pay' })).then(refresh)}>Завершити: оплачено</button>
                  <button className="n-chip n-glass" style={{ height: 32 }} onClick={() => run(() => api.post(`/dev/bank/invoices/${i.invoiceId}/finish`, { outcome: 'decline' })).then(refresh)}>Завершити: відхилено</button>
                </div>
              )}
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

/**
 * The mock bank's hosted page: where the customer is sent from C-06 in development and in the browser tests.
 * Plays what the customer does there, then sends them back to the shop as monobank does.
 */
export function DevBankPage() {
  const { invoiceId } = useParams();
  const { run } = useAction();
  const q = useQuery({ queryKey: ['dev-bank-invoice', invoiceId], queryFn: () => api.get<BankInvoice>(`/dev/bank/invoices/${invoiceId}`) });
  const act = (scenario: string) =>
    run(async () => {
      const r = await api.post<{ resultUrl: string }>(`/dev/bank/invoices/${invoiceId}/act`, { scenario });
      window.location.assign(r.resultUrl);
    });
  return (
    <main className="app" style={{ paddingBottom: 40 }}>
      <TopBar title="Мок банку · plata by mono" />
      <section className="pad sec center">
        <span className="n-label">Рахунок {invoiceId}</span>
        {q.data && <p style={{ font: '600 44px/48px var(--font-display)', margin: '8px 0 4px' }}>{money(q.data.amount)}</p>}
        <p className="n-meta">{q.error ? 'Рахунок не знайдено або вже недоступний' : q.data ? `Статус: ${q.data.status}` : '…'}</p>
      </section>
      <section className="pad sec stack" style={{ gap: 10 }}>
        {SCENARIOS.map(([k, t]) => (
          <button key={k} className={`n-btn n-btn--block ${k === 'pay' ? 'n-btn--primary' : 'n-btn--secondary'}`} disabled={!q.data} onClick={() => act(k)}>{t}</button>
        ))}
      </section>
    </main>
  );
}
