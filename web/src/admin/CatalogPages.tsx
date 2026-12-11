import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import { useShop, type Costume, type Item } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Empty, ErrorState, Field, Loading, Photo, Sheet, Stepper, TextInput, Toggle, TopBar, useAction, useToast } from '../components/ui';
import { ages, dateTime, dayMonth, formatPhone, heights, kg, money } from '../lib/format';

const COSTUME_STATUS: Record<string, [string, string]> = { SHOWN: ['Показано', 'success'], HIDDEN: ['Приховано', 'neutral'], TAKEN_OUT: ['Знято з оренди', 'muted'] };

/** O-11 catalog: costumes and knick-knacks. */
export function CatalogPage() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'costumes';
  const filter = sp.get('s') ?? '';
  const costumes = useQuery({ queryKey: ['admin', 'costumes'], queryFn: () => api.get<(Costume & { damageNotes: number })[]>('/admin/costumes') });
  const items = useQuery({ queryKey: ['admin', 'items'], queryFn: () => api.get<Item[]>('/admin/items') });
  const nav = useNavigate();
  const set = (p: Record<string, string>) => setSp({ tab, s: filter, ...p }, { replace: true });
  const cList = (costumes.data ?? []).filter((c) => !filter || c.status === filter);
  const iList = (items.data ?? []).filter((i) => !filter || i.status === filter);
  return (
    <main className="app">
      <TopBar title="Каталог" right={<button className="n-btn n-btn--primary n-btn--sm" onClick={() => nav(tab === 'costumes' ? '/admin/costumes/new' : '/admin/items/new')}><Icon name="plus" sm />{tab === 'costumes' ? 'Костюм' : 'Виріб'}</button>} />
      <section className="pad" style={{ marginTop: 4 }}>
        <div className="seg" role="tablist">
          <button className={tab === 'costumes' ? 'is-on' : ''} onClick={() => setSp({ tab: 'costumes' })}>Костюми · {costumes.data?.length ?? 0}</button>
          <button className={tab === 'items' ? 'is-on' : ''} onClick={() => setSp({ tab: 'items' })}>Вироби · {items.data?.length ?? 0}</button>
        </div>
      </section>
      <div className="hscroll" style={{ marginTop: 14 }}>
        {([['', 'Усі'], ['SHOWN', 'Показано'], ['HIDDEN', 'Приховано'], ...(tab === 'costumes' ? [['TAKEN_OUT', 'Знято з оренди']] : [])] as [string, string][]).map(([k, t]) => (
          <button key={k} className={`n-chip n-glass ${filter === k ? 'n-chip--selected' : ''}`} onClick={() => set({ s: k })}>{t}</button>
        ))}
      </div>
      <section className="pad sec">
        {tab === 'costumes' ? (
          costumes.isLoading ? <Loading /> : cList.length === 0 ? <Empty icon="hanger" title="Костюмів немає" /> : (
            <div className="n-list">
              {cList.map((c) => {
                const [t, tone] = COSTUME_STATUS[c.status];
                return (
                  <Link key={c.id} to={`/admin/costumes/${c.id}`} className="n-listrow">
                    <Photo src={c.photos[0]?.url} className="n-listrow__thumb" />
                    <div className="n-listrow__main"><p className="n-listrow__title">{c.name}</p><span className="n-meta">{ages(c.ageMin, c.ageMax)} · {heights(c.heightMin, c.heightMax)}</span></div>
                    <div className="n-listrow__end"><span className={`n-pill n-pill--${tone}`}>{t}</span>{c.damageNotes > 0 && <span className="n-pill n-pill--warning">Пошкодження</span>}</div>
                  </Link>
                );
              })}
            </div>
          )
        ) : items.isLoading ? <Loading /> : iList.length === 0 ? <Empty icon="candle" title="Виробів немає" /> : (
          <div className="n-list">
            {iList.map((i) => (
              <Link key={i.id} to={`/admin/items/${i.id}`} className="n-listrow">
                <Photo src={i.photos[0]?.url} className="n-listrow__thumb" alt2 />
                <div className="n-listrow__main"><p className="n-listrow__title">{i.name}</p><span className="n-meta">{money(i.price)}{i.unit ? ` / ${i.unit}` : ''} · {kg(i.weightGrams)}</span></div>
                <div className="n-listrow__end">
                  {i.stock > 0 ? <span className="n-meta">{i.stock} шт</span> : <span className="n-pill n-pill--muted">Розпродано</span>}
                  <span className={`n-pill n-pill--${i.status === 'SHOWN' ? 'success' : 'neutral'}`}>{i.status === 'SHOWN' ? 'Показано' : 'Приховано'}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

// ---------- photos (≤ 6, first is the cover — BR-49, FR-45) ----------

const MAX_PHOTOS = 6;

/** Uploads files to a saved costume/item (at most what still fits under BR-49). */
const uploadPhotos = (kind: 'costumes' | 'items', id: string, files: File[]) => {
  const fd = new FormData();
  files.forEach((f) => fd.append('file', f));
  return api.post(`/admin/${kind}/${id}/photos`, fd);
};

const moved = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
};

/** Object URLs for picked files, revoked when the files change or the page closes. */
function usePreviews(files: File[]) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f));
    setUrls(u);
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [files]);
  return urls;
}

/**
 * Saved record (id set): photos upload, reorder and delete right away.
 * New record (id null): picked files wait in `pending` and are uploaded by the editor right after the first save.
 */
function PhotoManager({ kind, id, name, photos, onChange, pending, onPending }: {
  kind: 'costumes' | 'items';
  /** the name being typed, shown on the preview tiles */
  name: string;
  id: string | null;
  photos: { id: string; url: string }[];
  onChange: () => void;
  pending: File[];
  onPending: (files: File[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const previews = usePreviews(pending);
  const saved = id !== null;
  const slots = saved ? photos.map((p) => ({ key: p.id, url: p.url })) : pending.map((f, i) => ({ key: `${f.name}-${f.lastModified}-${i}`, url: previews[i] }));

  const add = async (files: FileList | null) => {
    if (!files) return;
    const picked = Array.from(files).slice(0, MAX_PHOTOS - slots.length);
    if (!saved) return onPending([...pending, ...picked]);
    setBusy(true);
    try {
      await uploadPhotos(kind, id, picked);
      onChange();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Не вдалося завантажити', true);
    } finally {
      setBusy(false);
    }
  };
  const reorder = async (from: number, to: number) => {
    if (from === to || to < 0 || to >= slots.length) return;
    if (!saved) return onPending(moved(pending, from, to));
    await api.put(`/admin/${kind}/${id}/photos/order`, { ids: moved(photos.map((p) => p.id), from, to) });
    onChange();
  };
  const remove = async (i: number) => {
    if (!saved) return onPending(pending.filter((_, k) => k !== i));
    await api.del(`/admin/photos/${photos[i].id}`);
    onChange();
  };
  return (
    <div className="n-field">
      <span className="n-field__label">Фото · до 6, перше — обкладинка</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {slots.map((p, i) => (
          <div key={p.key} className="photo ph-slot" draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null) reorder(drag, i); setDrag(null); }}>
            {p.url && <img src={p.url} alt={`Фото ${i + 1}`} />}
            {i === 0 && <span className="n-badge n-glass" style={{ left: 6, top: 6 }}>Обкладинка</span>}
            <div style={{ position: 'absolute', left: 4, right: 4, bottom: 4, display: 'flex', justifyContent: 'space-between' }}>
              <button className="n-badge n-glass" style={{ position: 'static', pointerEvents: 'auto', border: 0, cursor: 'pointer' }} aria-label="Раніше" disabled={i === 0} onClick={() => reorder(i, i - 1)}><Icon name="back" sm /></button>
              <button className="n-badge n-glass" style={{ position: 'static', pointerEvents: 'auto', border: 0, cursor: 'pointer', color: 'var(--error)' }} aria-label="Видалити фото" onClick={() => remove(i)}><Icon name="close" sm /></button>
              <button className="n-badge n-glass" style={{ position: 'static', pointerEvents: 'auto', border: 0, cursor: 'pointer' }} aria-label="Пізніше" disabled={i === slots.length - 1} onClick={() => reorder(i, i + 1)}><Icon name="next" sm /></button>
            </div>
          </div>
        ))}
        {slots.length < MAX_PHOTOS && (
          <button className="ph-add" style={{ cursor: 'pointer' }} onClick={() => fileRef.current?.click()} disabled={busy} aria-label="Додати фото">
            {busy ? <span className="n-spinner" /> : <Icon name="plus" />}
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      {slots.length > 1 && <span className="n-field__hint">Перетягніть або змініть порядок стрілками</span>}
      {slots[0]?.url && <CoverPreview url={slots[0].url} name={name} kind={kind} />}
      {!saved && slots.length > 0 && <span className="n-field__hint">Фото завантажаться, коли ви збережете</span>}
    </div>
  );
}

/**
 * How the cover (first photo) is cut on the shop's tiles: the same tile styles as the catalogue, at its real sizes,
 * shown smaller. A photo fills its frame and is cropped from the centre, so what matters must be in the middle.
 */
const FRAMES: { label: string; w: number; h: number; cls: string }[] = [
  { label: 'Мала · телефон', w: 173, h: 228, cls: '' },
  { label: 'Широка · телефон', w: 358, h: 228, cls: 'n-tile--2x1' },
  { label: 'Велика · телефон', w: 358, h: 468, cls: 'n-tile--2x2' },
  { label: 'Мала · комп’ютер', w: 290, h: 228, cls: '' },
];
const PREVIEW_SCALE = 0.6;

function CoverPreview({ url, name, kind }: { url: string; name: string; kind: 'costumes' | 'items' }) {
  const detail = { label: 'Сторінка', w: 360, h: kind === 'costumes' ? 440 : 400 };
  return (
    <div className="stack" style={{ gap: 8, marginTop: 8 }}>
      <span className="n-field__label">Так обкладинка виглядатиме в каталозі</span>
      <div className="crop-preview">
        {FRAMES.map((f) => (
          <figure key={f.label}>
            <div className="crop-box" style={{ width: f.w * PREVIEW_SCALE, height: f.h * PREVIEW_SCALE }}>
              <div className={`n-tile ${f.cls}`} style={{ width: f.w, height: f.h, transform: `scale(${PREVIEW_SCALE})`, transformOrigin: 'top left' }} aria-hidden="true">
                <Photo src={url} className="n-tile__photo" />
                <div className="n-tile__body">
                  <p className="n-tile__name">{name.trim() || 'Назва'}</p>
                  <p className="n-tile__line">&nbsp;</p>
                </div>
              </div>
            </div>
            <figcaption className="n-meta">{f.label}</figcaption>
          </figure>
        ))}
        <figure>
          <div className="crop-box" style={{ width: detail.w * PREVIEW_SCALE, height: detail.h * PREVIEW_SCALE }}>
            <div style={{ width: detail.w, height: detail.h, transform: `scale(${PREVIEW_SCALE})`, transformOrigin: 'top left' }} aria-hidden="true">
              <Photo src={url} style={{ width: '100%', height: '100%' }} />
            </div>
          </div>
          <figcaption className="n-meta">{detail.label}</figcaption>
        </figure>
      </div>
      <span className="n-field__hint">Фото заповнює рамку й обрізається по краях: важливе тримайте посередині</span>
    </div>
  );
}

function CategoryPicker({ set, value, onChange }: { set: 'COSTUME' | 'ITEM'; value: string[]; onChange: (v: string[]) => void }) {
  const shop = useShop();
  const cats = shop.data?.categories.filter((c) => c.set === set) ?? [];
  return (
    <div className="n-field">
      <span className="n-field__label">Категорії {set === 'COSTUME' ? 'костюмів' : 'виробів'}</span>
      <div className="n-row-h">
        {cats.map((c) => {
          const on = value.includes(c.id);
          return <button key={c.id} type="button" className={`n-chip n-glass ${on ? 'n-chip--selected' : ''}`} onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])} aria-pressed={on}>{c.name}</button>;
        })}
        <Link to="/admin/categories" className="n-chip n-glass"><Icon name="plus" sm />Категорія</Link>
      </div>
    </div>
  );
}

const num = (s: string) => s.replace(/[^\d]/g, '').slice(0, 3);

/** O-12 costume editor. */
export function CostumeEditorPage() {
  const { id: rawId } = useParams();
  const isNew = rawId === 'new';
  const nav = useNavigate();
  const qc = useQueryClient();
  const { run, busy } = useAction();
  const q = useQuery({
    queryKey: ['admin', 'costume', rawId],
    queryFn: () => api.get<Costume & { damageNotes: { id: string; text: string; createdAt: string }[] }>(`/admin/costumes/${rawId}`),
    enabled: !isNew,
  });
  const [f, setF] = useState({ name: '', description: '', ageMin: '', ageMax: '', heightMin: '', heightMax: '', categoryIds: [] as string[], pieces: [] as string[], shown: true });
  const [pendingPhotos, setPendingPhotos] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();
  const [piece, setPiece] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Fill the form once per record. Refetches (after a photo or damage-note change) must not overwrite unsaved edits,
  // or a category picked before adding a photo is silently dropped on the next save.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  useEffect(() => {
    const c = q.data;
    if (!c || loadedFor === rawId) return;
    setLoadedFor(rawId!);
    setF({ name: c.name, description: c.description, ageMin: String(c.ageMin), ageMax: String(c.ageMax), heightMin: String(c.heightMin), heightMax: String(c.heightMax), categoryIds: c.categoryIds, pieces: c.pieces, shown: c.status === 'SHOWN' });
  }, [q.data, rawId, loadedFor]);
  if (!isNew && q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const c = q.data;
  const refresh = () => { qc.invalidateQueries({ queryKey: ['admin'] }); qc.invalidateQueries({ queryKey: ['shop'] }); };

  const save = async () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = 'Вкажіть назву';
    if (!f.ageMin || !f.ageMax || Number(f.ageMin) > Number(f.ageMax)) e.age = 'Вкажіть вік «від» і «до»';
    if (!f.heightMin || !f.heightMax || Number(f.heightMin) > Number(f.heightMax)) e.height = 'Вкажіть зріст «від» і «до»';
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = { name: f.name, description: f.description, ageMin: Number(f.ageMin), ageMax: Number(f.ageMax), heightMin: Number(f.heightMin), heightMax: Number(f.heightMax), categoryIds: f.categoryIds, pieces: f.pieces, shown: f.shown };
    const r = await run(() => (isNew ? api.post<{ id: string }>('/admin/costumes', body) : api.put(`/admin/costumes/${rawId}`, body)), 'Збережено');
    if (r) {
      if (isNew) {
        const newId = (r as { id: string }).id;
        if (pendingPhotos.length) {
          setUploading(true);
          await uploadPhotos('costumes', newId, pendingPhotos).catch(() => toast('Костюм збережено, але фото не завантажились — додайте їх ще раз', true));
          setUploading(false);
          setPendingPhotos([]);
        }
        refresh();
        nav(`/admin/costumes/${newId}`, { replace: true });
      } else refresh();
    }
  };

  return (
    <main className="app app--bar">
      <TopBar back="/admin/catalog" title={isNew ? 'Новий костюм' : 'Костюм'} right={c ? <span className={`n-pill n-pill--${COSTUME_STATUS[c.status][1]}`}>{COSTUME_STATUS[c.status][0]}</span> : undefined} />
      <section className="pad sec stack">
        <PhotoManager kind="costumes" name={f.name} id={isNew ? null : rawId!} photos={c?.photos ?? []} onChange={() => qc.invalidateQueries({ queryKey: ['admin', 'costume', rawId] })} pending={pendingPhotos} onPending={setPendingPhotos} />
        <Field label="Назва" id="c-n" error={errors.name}><TextInput id="c-n" value={f.name} onChange={(name) => setF({ ...f, name })} error={!!errors.name} /></Field>
        <Field label="Опис" id="c-d"><div className="n-input n-input--area"><textarea id="c-d" rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div></Field>
        <CategoryPicker set="COSTUME" value={f.categoryIds} onChange={(categoryIds) => setF({ ...f, categoryIds })} />
        <div className="grid2 grid2--stack">
          <Field label="Вік, років" id="c-a" error={errors.age}>
            <div className="row"><TextInput id="c-a" inputMode="numeric" value={f.ageMin} onChange={(v) => setF({ ...f, ageMin: num(v) })} aria-label="Вік від" /><span>–</span><TextInput inputMode="numeric" value={f.ageMax} onChange={(v) => setF({ ...f, ageMax: num(v) })} aria-label="Вік до" /></div>
          </Field>
          <Field label="Зріст, см" id="c-h" error={errors.height}>
            <div className="row"><TextInput id="c-h" inputMode="numeric" value={f.heightMin} onChange={(v) => setF({ ...f, heightMin: num(v) })} aria-label="Зріст від" /><span>–</span><TextInput inputMode="numeric" value={f.heightMax} onChange={(v) => setF({ ...f, heightMax: num(v) })} aria-label="Зріст до" /></div>
          </Field>
        </div>
        <span className="n-field__hint" style={{ marginTop: -4 }}>Обидві межі включно</span>

        <div className="n-field">
          <span className="n-field__label">У комплекті</span>
          <div className="n-list">
            {f.pieces.map((p, i) => (
              <div key={`${p}-${i}`} className="n-listrow" style={{ padding: '8px 12px' }}>
                <span style={{ flex: 1 }} className="title-sm">{p}</span>
                <button className="n-btn n-btn--ghost n-btn--icon" aria-label={`Прибрати ${p}`} onClick={() => setF({ ...f, pieces: f.pieces.filter((_, k) => k !== i) })}><Icon name="close" sm /></button>
              </div>
            ))}
          </div>
          <div className="row">
            <TextInput value={piece} onChange={setPiece} placeholder="Наприклад, крила" onKeyDown={(e) => { if (e.key === 'Enter' && piece.trim()) { setF({ ...f, pieces: [...f.pieces, piece.trim()] }); setPiece(''); } }} />
            <button className="n-btn n-btn--secondary n-btn--sm" disabled={!piece.trim()} onClick={() => { setF({ ...f, pieces: [...f.pieces, piece.trim()] }); setPiece(''); }}>Додати річ</button>
          </div>
        </div>

        {c?.status !== 'TAKEN_OUT' && (
          <div className="row-set">
            <span>Показувати в каталозі<br /><span className="n-meta">Якщо приховати, наявні бронювання залишаться</span></span>
            <Toggle on={f.shown} onChange={(shown) => setF({ ...f, shown })} label="Показувати в каталозі" />
          </div>
        )}
      </section>

      {c && (
        <section className="pad sec stack">
          <h2 className="h2">Пошкодження</h2>
          {c.damageNotes.map((d) => (
            <div key={d.id} className="note note--warn" style={{ justifyContent: 'space-between' }}>
              <span>{d.text}<br /><span className="n-meta">{dateTime(d.createdAt)}</span></span>
              <button className="n-btn n-btn--ghost n-btn--icon" aria-label="Видалити нотатку" onClick={async () => { await api.del(`/admin/damage-notes/${d.id}`); refresh(); }}><Icon name="close" sm /></button>
            </div>
          ))}
          <div className="row">
            <TextInput value={note} onChange={setNote} placeholder="Що пошкоджено" />
            <button className="n-btn n-btn--secondary n-btn--sm" disabled={!note.trim()} onClick={async () => { if (await run(() => api.post(`/admin/costumes/${rawId}/damage-notes`, { text: note }), 'Нотатку додано')) { setNote(''); refresh(); } }}>Додати</button>
          </div>
        </section>
      )}

      {c && c.status !== 'TAKEN_OUT' && (
        <section className="pad sec">
          <Link to={`/admin/costumes/${rawId}/takeout`} className="n-btn n-btn--destructive n-btn--block">Зняти з оренди</Link>
          <p className="n-meta center mt-2">Якщо костюм втрачено або його не відремонтувати</p>
        </section>
      )}

      <div className="fixed-bottom"><div className="n-actionbar n-glass"><button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy || uploading} onClick={save}>Зберегти</button></div></div>
    </main>
  );
}

interface TakeOut {
  costume: { id: string; name: string; status: string };
  bookings: { bookingId: string; lineId: string; date: string; status: string; feePaidBy: string | null; bookingFee: number; name: string; phone: string }[];
}

/** O-13 take a costume out of rental: MT-02 to each upcoming booking, then swap or cancel+refund each. */
export function TakeOutPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { run, busy } = useAction();
  const [confirm, setConfirm] = useState(false);
  const q = useQuery({ queryKey: ['admin', 'takeout', id], queryFn: () => api.get<TakeOut>(`/admin/costumes/${id}/takeout`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const t = q.data!;
  const out = t.costume.status === 'TAKEN_OUT';
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  return (
    <main className="app app--bar">
      <TopBar back={`/admin/costumes/${id}`} title="Зняти з оренди" />
      <section className="pad" style={{ marginTop: 8 }}>
        <h1 className="h1">{t.costume.name}</h1>
        <p className="n-meta" style={{ marginTop: 4 }}>{t.bookings.length} {t.bookings.length === 1 ? 'майбутнє бронювання' : 'майбутні бронювання'}</p>
      </section>
      <section className="pad sec">
        <div className={`note ${out ? 'note--ok' : 'note--warn'}`}><Icon name="info" sm /><span>
          {out ? 'Костюм знято з оренди, клієнти отримали MT-02. Для кожного бронювання оберіть: замінити (за згодою клієнта) або скасувати й повернути плату.'
            : 'Костюм зникне з каталогу. Для кожного бронювання оберіть: замінити (за згодою клієнта) або скасувати й повернути плату. Клієнт отримає повідомлення MT-02.'}
        </span></div>
      </section>
      <section className="pad sec n-list">
        {t.bookings.length === 0 && <Empty icon="calendar" title="Майбутніх бронювань немає" />}
        {t.bookings.map((b) => (
          <div key={b.lineId} className="n-listrow" style={{ flexWrap: 'wrap' }}>
            <div className="n-listrow__main">
              <p className="n-listrow__title">{dayMonth(b.date)} · {b.name}</p>
              <span className="n-meta">{formatPhone(b.phone)} · плата {money(b.bookingFee)} {b.status === 'AWAITING_PAYMENT' ? 'ще не оплачена' : b.feePaidBy === 'OWNER_MARKED' ? 'отримана напряму' : 'оплачена'}</span>
            </div>
            <a className="n-call" href={`tel:${b.phone}`} aria-label="Подзвонити"><Icon name="phone" /></a>
            {out && <Link to={`/admin/bookings/${b.bookingId}`} className="n-btn n-btn--secondary n-btn--sm" style={{ width: '100%' }}>Замінити або скасувати</Link>}
          </div>
        ))}
      </section>
      {!out && (
        <div className="fixed-bottom"><div className="n-actionbar n-glass"><button className="n-btn n-btn--primary n-btn--owner n-btn--block" style={{ background: 'var(--error)' }} onClick={() => setConfirm(true)}>Зняти з оренди</button></div></div>
      )}
      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Зняти назавжди?" footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setConfirm(false)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1, background: 'var(--error)' }} disabled={busy} onClick={async () => { if (await run(() => api.post(`/admin/costumes/${id}/takeout`), 'Знято з оренди · MT-02 надіслано')) { setConfirm(false); refresh(); } }}>Зняти з оренди</button>
      </>}>
        <p className="body">Костюм зникне з каталогу назавжди. {t.bookings.length ? `${t.bookings.length} клієнтів отримають MT-02 із пропозицією заміни.` : ''}</p>
      </Sheet>
    </main>
  );
}

/** O-14 knick-knack editor. */
export function ItemEditorPage() {
  const { id: rawId } = useParams();
  const isNew = rawId === 'new';
  const nav = useNavigate();
  const qc = useQueryClient();
  const { run, busy } = useAction();
  const q = useQuery({ queryKey: ['admin', 'item', rawId], queryFn: () => api.get<Item>(`/admin/items/${rawId}`), enabled: !isNew });
  const [pendingPhotos, setPendingPhotos] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();
  const [f, setF] = useState({ name: '', description: '', price: '', unit: '', weight: '', stock: 0, returnable: true, shown: true, categoryIds: [] as string[] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Fill the form once per record, so a refetch after a photo change can't overwrite unsaved edits (see CostumeEditorPage).
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  // The count the form started from: the server leaves an untouched count alone (orders may have moved it).
  const [stockSeen, setStockSeen] = useState(0);
  useEffect(() => {
    const i = q.data;
    if (!i || loadedFor === rawId) return;
    setLoadedFor(rawId!);
    setStockSeen(i.stock);
    setF({ name: i.name, description: i.description, price: String(i.price / 100), unit: i.unit ?? '', weight: String(i.weightGrams / 1000).replace('.', ','), stock: i.stock, returnable: i.returnable, shown: i.status === 'SHOWN', categoryIds: i.categoryIds });
  }, [q.data, rawId, loadedFor]);
  if (!isNew && q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const weightKg = Number(f.weight.replace(',', '.'));

  const save = async () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = 'Вкажіть назву';
    if (!(Number(f.price) > 0)) e.price = 'Вкажіть ціну';
    if (!(weightKg > 0)) e.weight = 'Вкажіть вагу — без неї виріб не зберегти';
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = { name: f.name, description: f.description, price: Number(f.price), unit: f.unit || null, weightKg, returnable: f.returnable, stock: f.stock, categoryIds: f.categoryIds, shown: f.shown };
    const showStock = (stock: number) => {
      setStockSeen(stock);
      setF((x) => ({ ...x, stock }));
    };
    const update = async () => {
      try {
        const saved = await api.put<{ stock: number }>(`/admin/items/${rawId}`, { ...body, stockSeen });
        showStock(saved.stock);
        return saved;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'stock_changed') showStock(err.details.stock);
        throw err;
      }
    };
    const r = await run<{ id?: string; stock?: number }>(() => (isNew ? api.post<{ id: string }>('/admin/items', body) : update()), 'Збережено');
    if (r) {
      if (isNew) {
        const newId = (r as { id: string }).id;
        if (pendingPhotos.length) {
          setUploading(true);
          await uploadPhotos('items', newId, pendingPhotos).catch(() => toast('Виріб збережено, але фото не завантажились — додайте їх ще раз', true));
          setUploading(false);
          setPendingPhotos([]);
        }
        qc.invalidateQueries({ queryKey: ['admin'] });
        nav(`/admin/items/${newId}`, { replace: true });
      } else qc.invalidateQueries({ queryKey: ['admin'] });
    }
  };

  return (
    <main className="app app--bar">
      <TopBar back="/admin/catalog?tab=items" title={isNew ? 'Новий виріб' : 'Виріб'} />
      <section className="pad sec stack">
        <PhotoManager kind="items" name={f.name} id={isNew ? null : rawId!} photos={q.data?.photos ?? []} onChange={() => qc.invalidateQueries({ queryKey: ['admin', 'item', rawId] })} pending={pendingPhotos} onPending={setPendingPhotos} />
        <Field label="Назва" id="i-n" error={errors.name}><TextInput id="i-n" value={f.name} onChange={(name) => setF({ ...f, name })} error={!!errors.name} /></Field>
        <Field label="Опис" id="i-d"><div className="n-input n-input--area"><textarea id="i-d" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div></Field>
        <CategoryPicker set="ITEM" value={f.categoryIds} onChange={(categoryIds) => setF({ ...f, categoryIds })} />
        <div className="grid2 grid2--stack">
          <Field label="Ціна" id="i-p" error={errors.price}><TextInput id="i-p" inputMode="decimal" value={f.price} onChange={(v) => setF({ ...f, price: v.replace(/[^\d]/g, '').slice(0, 6) })} error={!!errors.price} suffix={<span className="n-meta">₴</span>} /></Field>
          <Field label="За одиницю" optional id="i-u"><TextInput id="i-u" value={f.unit} onChange={(unit) => setF({ ...f, unit })} placeholder="набір" /></Field>
        </div>
        <Field label="Вага" id="i-w" error={errors.weight} hint="Потрібна для розрахунку доставки">
          <TextInput id="i-w" inputMode="decimal" value={f.weight} onChange={(v) => setF({ ...f, weight: v.replace(/[^\d,.]/g, '').slice(0, 6) })} error={!!errors.weight} placeholder="0,0" suffix={<span className="n-meta">кг</span>} />
        </Field>
        <div className="row-set"><span>Кількість в наявності</span><Stepper value={f.stock} min={0} max={9999} onChange={(stock) => setF({ ...f, stock })} label="Кількість в наявності" /></div>
        <div className="row-set"><span>Можна повернути за 14 днів<br /><span className="n-meta">Діє лише для нових замовлень</span></span><Toggle on={f.returnable} onChange={(returnable) => setF({ ...f, returnable })} label="Можна повернути" /></div>
        <div className="row-set"><span>Показувати в каталозі</span><Toggle on={f.shown} onChange={(shown) => setF({ ...f, shown })} label="Показувати в каталозі" /></div>
      </section>
      <div className="fixed-bottom"><div className="n-actionbar n-glass"><button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy || uploading} onClick={save}>Зберегти</button></div></div>
    </main>
  );
}
