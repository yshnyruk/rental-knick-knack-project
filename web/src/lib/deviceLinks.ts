import { useSyncExternalStore } from 'react';

/**
 * Links to the guest pages (/b/<secret>, /o/<secret>) kept on the device where they were paid, so a guest
 * can get back to them from «Мої» (REKK-21). Only the kind, the secret and when it was saved: no name, phone or email.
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
const CLOSED_ORDER = ['CANCELED', 'RETURNED', 'RECEIVED'];

/** A finished, canceled or no-show booking, or a canceled, returned or fully received order, has nothing left to do with its link. */
export const isClosed = (kind: DeviceLink['kind'], status: string) => (kind === 'b' ? CLOSED_BOOKING : CLOSED_ORDER).includes(status);

// ---- the stored list ----

let value: DeviceLink[] | null = null;
const subs = new Set<() => void>();

const read = () => {
  if (value) return value;
  try {
    value = parseLinks(localStorage.getItem(LINKS_KEY));
  } catch {
    value = [];
  }
  return value;
};
const write = (next: DeviceLink[]) => {
  value = next;
  try {
    if (next.length) localStorage.setItem(LINKS_KEY, JSON.stringify(next));
    else localStorage.removeItem(LINKS_KEY);
  } catch {
    /* storage full or blocked: the list lives until the page closes */
  }
  subs.forEach((s) => s());
};

export const deviceLinks = {
  remember: (kind: DeviceLink['kind'], token: string) => write(addLink(read(), { kind, token, savedAt: Date.now() })),
  forget: (token: string) => {
    if (read().some((l) => l.token === token)) write(read().filter((l) => l.token !== token));
  },
  clear: () => write([]),
  use: () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), read),
};
