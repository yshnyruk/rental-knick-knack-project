import { deviceLinks } from '../lib/deviceLinks';
import { Icon } from './Icon';
import { useToast } from './ui';

/** Domain and the last 4 characters: enough to tell links apart, not enough to read the secret over a shoulder. */
export const shortLink = (link: string) => {
  try {
    const u = new URL(link);
    return `${u.host}${u.pathname.slice(0, 3)}…${u.pathname.slice(-4)}`;
  } catch {
    return '…' + link.slice(-4);
  }
};

/** The shortened page address with «Копіювати» (the full address) and, where the browser has it, «Поділитися». */
export function PageLinkActions({ link, testId = 'client-link', children }: { link: string; testId?: string; children?: React.ReactNode }) {
  const toast = useToast();
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const copy = () => navigator.clipboard.writeText(link).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати', true));
  const share = () => navigator.share({ url: link }).catch(() => {}); // closing the share menu rejects
  return (
    <>
      <p className="body" data-testid={testId} style={{ margin: '0 0 12px', wordBreak: 'break-all' }}>{shortLink(link)}</p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="n-btn n-btn--secondary n-btn--sm" onClick={copy}>Копіювати</button>
        {canShare && <button className="n-btn n-btn--secondary n-btn--sm" onClick={share}>Поділитися</button>}
        {children}
      </div>
    </>
  );
}

/** C-07, C-15: the payer's own page address, so they can leave with it whether or not we hold an email for them (BR-31). */
export function YourLink({ kind, token, emailed }: { kind: 'b' | 'o'; token: string; emailed: boolean }) {
  const link = `${window.location.origin}/${kind}/${token}`;
  const kept = deviceLinks.use().some((l) => l.token === token);
  return (
    <section className="pad sec">
      <div className="card">
        <p className="n-label" style={{ margin: '0 0 8px' }}>Ваше посилання</p>
        <PageLinkActions link={link} testId="your-link" />
        <div className="note note--warn mt-3"><Icon name="alert" sm /><span>Не передавайте посилання іншим: хто його має, може змінити або скасувати.</span></div>
        {!emailed && <div className="note mt-3"><Icon name="info" sm /><span>Ми не маємо вашого email — збережіть посилання зараз.</span></div>}
        {kept && <p className="n-meta" style={{ margin: '12px 0 0' }}>Збережено на цьому пристрої — знайдете в «Мої».</p>}
      </div>
    </section>
  );
}
