import { useSyncExternalStore } from 'react';

/**
 * Links to the guest pages (/b/<secret>, /o/<secret>) kept on the device where they were paid, so a guest
 * can get back to them from «Мої» (decisions.md, «Every payer leaves with their link»). Only the kind, the secret and when it was saved: no name, phone or email.
 */
export type DeviceLink = { kind: 'b' | 'o'; token: string; savedAt: number };

export const LINKS_KEY = 'nazva.links';
export const MAX_DEVICE_LINKS = 20;
/** The shape every link secret has (server randomToken(24), base64url); anything else in storage is not ours to open. */
const SECRET = /^[A-Za-z0-9_-]{32}$/;

/** What storage holds is untrusted (any script on the origin or the user may have edited it): keep only well-formed entries. */
export function parseLinks(raw: string | null): DeviceLink[] {
  let data: unknown;
  try {
    data = raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: DeviceLink[] = [];
  for (const e of data) {
    if (!e || typeof e !== 'object') continue;
    const { kind, token, savedAt } = e as Record<string, unknown>;
    if (kind !== 'b' && kind !== 'o') continue;
    if (typeof token !== 'string' || !SECRET.test(token) || seen.has(token)) continue;
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) continue;
    seen.add(token);
    out.push({ kind, token, savedAt });
  }
  return out.sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_DEVICE_LINKS);
}

/** Newest first; saving a token again moves it to the top; past the limit the oldest go. */
export function addLink(list: DeviceLink[], link: DeviceLink): DeviceLink[] {
  if (!SECRET.test(link.token)) return list;
  return [link, ...list.filter((l) => l.token !== link.token)].slice(0, MAX_DEVICE_LINKS);
}

const CLOSED_BOOKING = ['FINISHED', 'CANCELED', 'NO_SHOW'];
const CLOSED_ORDER = ['CANCELED', 'RETURNED'];
/** Collected or received: done, except that the order's link is what starts or follows a return (BR-27). */
const DONE_ORDER = ['COLLECTED', 'RECEIVED'];
const OPEN_RETURN = ['REQUESTED', 'APPROVED', 'ITEMS_RECEIVED'];

/** A finished, canceled or no-show booking, or a canceled or returned order, has nothing left to do with its link. */
export const isClosed = (kind: DeviceLink['kind'], status: string) => (kind === 'b' ? CLOSED_BOOKING : CLOSED_ORDER).includes(status);

/** A collected or received order stays listed while a return can still be asked for or one is open, then drops. */
export const isOrderDone = (o: { status: string; canReturn: boolean; returns: { status: string }[] }) =>
  isClosed('o', o.status) || (DONE_ORDER.includes(o.status) && !o.canReturn && !o.returns.some((r) => OPEN_RETURN.includes(r.status)));

// ---- the stored list ----

// Storage is the one copy: every tab of the site shares it, so each read and change starts from what storage holds now
// (a tab that wrote back its own old copy would erase a link another tab just saved, or bring back what «Вийти» cleared).
// The parsed list is cached by the raw string, so a snapshot stays the same object until storage changes.
let rawSeen: string | null | undefined;
let parsed: DeviceLink[] = [];

const stored = () => {
  try {
    return localStorage.getItem(LINKS_KEY);
  } catch {
    return undefined; // storage blocked: the list lives in memory until the page closes
  }
};
const read = () => {
  const raw = stored();
  if (raw !== undefined && raw !== rawSeen) {
    rawSeen = raw;
    parsed = parseLinks(raw);
  }
  return parsed;
};
const subs = new Set<() => void>();
const write = (next: DeviceLink[]) => {
  try {
    if (next.length) localStorage.setItem(LINKS_KEY, JSON.stringify(next));
    else localStorage.removeItem(LINKS_KEY);
  } catch {
    parsed = next; // storage full or blocked
  }
  subs.forEach((s) => s());
};

const subscribe = (cb: () => void) => {
  subs.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === LINKS_KEY || e.key === null) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    subs.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
};

export const deviceLinks = {
  remember: (kind: DeviceLink['kind'], token: string) => write(addLink(read(), { kind, token, savedAt: Date.now() })),
  forget: (token: string) => {
    if (read().some((l) => l.token === token)) write(read().filter((l) => l.token !== token));
  },
  clear: () => write([]),
  use: () => useSyncExternalStore(subscribe, read),
};
