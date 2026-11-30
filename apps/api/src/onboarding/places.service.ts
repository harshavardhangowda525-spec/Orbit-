import { Injectable } from '@nestjs/common';
import { WEEKDAYS, toE164, type WeeklyHours } from '@orbit/shared';
import { badRequest } from '../common/errors';
import { logger } from '../logger';

const API = 'https://places.googleapis.com/v1';
const key = () => process.env.GOOGLE_PLACES_API_KEY ?? '';

export interface PlaceCandidate { placeId: string; name: string; address: string | null; rating: number | null; reviews: number | null; category: string | null }
export interface PlaceImport {
  placeId: string; name: string; address: string | null; city: string | null; phone: string | null; website: string | null;
  hours: WeeklyHours | null; photos: string[]; reviewUrl: string; mapsUrl: string | null; rating: number | null; reviews: number | null;
}

/** Google's periods (day 0 = Sunday) as Orbit's weekly hours. Open 24 hours = 00:00–24:00. */
export function hoursFromPeriods(periods: any[] | undefined): WeeklyHours | null {
  if (!Array.isArray(periods) || !periods.length) return null;
  const pad = (n: number) => String(n ?? 0).padStart(2, '0');
  const h = Object.fromEntries(WEEKDAYS.map((d) => [d, { open: false, ranges: [] as { from: string; to: string }[] }])) as WeeklyHours;
  for (const p of periods) {
    if (!p?.open) continue;
    const day = WEEKDAYS[((p.open.day ?? 0) + 6) % 7];
    const from = `${pad(p.open.hour)}:${pad(p.open.minute)}`;
    // No close = open all day; a close on another day = open until midnight.
    const to = !p.close ? '24:00' : p.close.day !== p.open.day ? '24:00' : `${pad(p.close.hour)}:${pad(p.close.minute)}`;
    h[day].open = true;
    h[day].ranges.push({ from, to });
  }
  for (const d of WEEKDAYS) h[d].ranges.sort((a, b) => (a.from < b.from ? -1 : 1));
  return h;
}

/** A place name from a Google Maps link (…/maps/place/Glow+Studio/@12.9,77.6…) or ?q=…; null if none. */
export function nameFromMapsUrl(u: string): { name: string | null; lat: number | null; lng: number | null } {
  try {
    const url = new URL(u);
    const place = /\/place\/([^/]+)/.exec(url.pathname)?.[1];
    const at = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url.pathname + url.hash);
    const q = url.searchParams.get('q') ?? url.searchParams.get('query');
    const name = place ? decodeURIComponent(place.replace(/\+/g, ' ')) : q;
    return { name: name?.trim() || null, lat: at ? Number(at[1]) : null, lng: at ? Number(at[2]) : null };
  } catch {
    return { name: null, lat: null, lng: null };
  }
}

/**
 * "Set up from Google Maps": find the business on Google and fill in its name,
 * address, phone, hours, photos and review link. Needs GOOGLE_PLACES_API_KEY;
 * without it, onboarding keeps the simple link import.
 */
@Injectable()
export class PlacesService {
  get available() {
    return !!key();
  }

  private async call(path: string, init: { method?: string; body?: unknown; fields: string }) {
    const res = await fetch(`${API}${path}`, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': key(), 'X-Goog-FieldMask': init.fields },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(12_000),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      logger.warn(`Places API ${res.status}: ${d?.error?.message ?? ''}`, 'Places');
      throw badRequest('places_failed', 'Google could not find that right now. Try again, or type your details.');
    }
    return d;
  }

  /** Short links (maps.app.goo.gl) redirect to the full Maps link, which names the place. */
  private async resolve(u: string): Promise<string> {
    let cur = u;
    for (let i = 0; i < 4; i++) {
      const host = new URL(cur).hostname;
      if (!/(^|\.)(goo\.gl|google\.[a-z.]+|maps\.app\.goo\.gl|g\.page)$/.test(host)) break;
      const r = await fetch(cur, { redirect: 'manual', signal: AbortSignal.timeout(8_000) }).catch(() => null);
      const next = r?.headers.get('location');
      if (!next) break;
      cur = new URL(next, cur).toString();
    }
    return cur;
  }

  async search(input: string, near?: { lat: number; lng: number } | null): Promise<PlaceCandidate[]> {
    if (!this.available) throw badRequest('places_off', 'Google search is not switched on yet. Type your details instead.');
    let query = input.trim();
    let bias = near ?? null;
    if (/^https?:\/\//i.test(query)) {
      const full = await this.resolve(query);
      const p = nameFromMapsUrl(full);
      if (!p.name) throw badRequest('not_a_place', 'That link does not point to a business. Search by name instead.');
      query = p.name;
      if (p.lat != null && p.lng != null) bias = { lat: p.lat, lng: p.lng };
    }
    const d = await this.call('/places:searchText', {
      method: 'POST',
      fields: 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.primaryTypeDisplayName',
      body: {
        textQuery: query, maxResultCount: 5, languageCode: 'en', regionCode: 'IN',
        ...(bias ? { locationBias: { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 3000 } } } : {}),
      },
    });
    return (d.places ?? []).map((p: any) => ({
      placeId: p.id, name: p.displayName?.text ?? '', address: p.formattedAddress ?? null,
      rating: p.rating ?? null, reviews: p.userRatingCount ?? null, category: p.primaryTypeDisplayName?.text ?? null,
    }));
  }

  async details(placeId: string): Promise<PlaceImport> {
    if (!this.available) throw badRequest('places_off', 'Google search is not switched on yet. Type your details instead.');
    if (!/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) throw badRequest('place_id', 'That is not a Google place.');
    const p = await this.call(`/places/${encodeURIComponent(placeId)}`, {
      fields: 'id,displayName,formattedAddress,addressComponents,nationalPhoneNumber,internationalPhoneNumber,websiteUri,regularOpeningHours,rating,userRatingCount,photos,googleMapsUri',
    });
    // Photo links that work without the key (Google gives a public URL per photo).
    const photos: string[] = [];
    for (const ph of (p.photos ?? []).slice(0, 6)) {
      try {
        const m = await this.call(`/${ph.name}/media?maxWidthPx=1200&skipHttpRedirect=true`, { fields: 'photoUri' });
        if (m.photoUri) photos.push(m.photoUri);
      } catch {
        /* a missing photo is fine */
      }
    }
    const city = (p.addressComponents ?? []).find((c: any) => (c.types ?? []).includes('locality'))?.longText ?? null;
    const phone = toE164(p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? '', 'IN');
    return {
      placeId: p.id, name: p.displayName?.text ?? '', address: p.formattedAddress ?? null, city, phone, website: p.websiteUri ?? null,
      hours: hoursFromPeriods(p.regularOpeningHours?.periods), photos,
      reviewUrl: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(p.id)}`,
      mapsUrl: p.googleMapsUri ?? null, rating: p.rating ?? null, reviews: p.userRatingCount ?? null,
    };
  }
}
