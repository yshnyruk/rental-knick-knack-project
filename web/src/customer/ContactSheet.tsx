import { useState } from 'react';
import { useShop } from '../api/hooks';
import { Icon, type IconName } from '../components/Icon';
import { ErrorState, Sheet } from '../components/ui';
import { formatPhone } from '../lib/format';

/** "Зв'язатися з нами" sheet (design: Contact). */
export function ContactSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const shop = useShop();
  const c = shop.data?.contacts;
  if (!c) return null;
  const digits = (p: string) => p.replace(/\D/g, '');
  const rows: [IconName, string, string, string][] = [
    c.phone && ['phone', 'Подзвонити', formatPhone(c.phone), `tel:${c.phone}`],
    c.viber && ['chat', 'Написати у Viber', formatPhone(c.viber), `viber://chat?number=%2B${digits(c.viber)}`],
    c.telegram && ['telegram', 'Написати у Telegram', `@${c.telegram.replace('@', '')}`, `https://t.me/${c.telegram.replace('@', '')}`],
    c.whatsapp && ['whatsapp', 'Написати у WhatsApp', formatPhone(c.whatsapp), `https://wa.me/${digits(c.whatsapp)}`],
    c.email && ['mail', 'Написати на email', c.email, `mailto:${c.email}`],
  ].filter(Boolean) as [IconName, string, string, string][];
  return (
    <Sheet open={open} onClose={onClose} title="Зв'язатися з нами">
      <p className="n-meta" style={{ marginTop: -8, marginBottom: 12 }}>Оберіть, як вам зручніше</p>
      <div className="n-list">
        {rows.map(([icon, title, sub, href]) => (
          <a key={title} className="n-listrow" href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">
            <span className="n-call"><Icon name={icon} /></span>
            <div className="n-listrow__main"><p className="n-listrow__title">{title}</p><span className="n-meta">{sub}</span></div>
            <Icon name="external" sm style={{ color: 'var(--rose)' }} />
          </a>
        ))}
      </div>
    </Sheet>
  );
}

/** What a guest page shows when it cannot load; a link that answers not found (replaced, or never ours) offers a way to reach the shop. */
export function GuestError({ error, retry }: { error: unknown; retry?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ErrorState error={error} retry={retry} onContact={() => setOpen(true)} />
      <ContactSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
