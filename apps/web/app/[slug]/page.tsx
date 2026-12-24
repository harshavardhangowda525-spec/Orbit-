import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { WEEKDAYS, pickLanguage } from '@orbit/shared';
import { ShopChat } from '@/components/shop/ShopChat';
import { ShopPage, type PublicBusiness } from '@/components/shop/ShopPage';

const API = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

async function load(slug: string): Promise<PublicBusiness | null> {
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) return null;
  const res = await fetch(`${API}/public/businesses/${slug}`, { next: { revalidate: 60 } }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.json();
}

async function viewerLang(b: PublicBusiness) {
  const h = await headers();
  const prefs = (h.get('accept-language') ?? '').split(',').map((p) => p.split(';')[0].trim()).filter(Boolean);
  return pickLanguage(prefs, b.languages.length ? b.languages : ['en']);
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = await load((await params).slug);
  if (!b) return { title: 'Not found' };
  const desc = b.profile?.description ?? `Book ${b.name} online, see prices and timings.`;
  return { title: b.name, description: desc, openGraph: { title: b.name, description: desc, images: b.profile?.photos?.slice(0, 1) } };
}

export default async function PublicPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ chat?: string; embed?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const b = await load(slug);
  if (!b) notFound();
  const lang = await viewerLang(b);
  if (sp.embed === '1') return <main className="space-theme sky-liquid"><ShopChat slug={slug} businessName={b.name} lang={lang} embed /></main>;
  const p = b.profile;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: b.name,
    description: p?.description ?? undefined,
    telephone: p?.phone ?? undefined,
    address: p?.address ?? undefined,
    image: p?.photos?.[0],
    aggregateRating: b.rating ? { '@type': 'AggregateRating', ratingValue: b.rating.avg, reviewCount: b.rating.count } : undefined,
    openingHoursSpecification: p?.hours
      ? WEEKDAYS.flatMap((d) => (p.hours[d]?.open ? p.hours[d].ranges.map((r) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: d, opens: r.from, closes: r.to })) : []))
      : undefined,
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <ShopPage b={b} lang={lang} chat={sp.chat === '1'} />
    </>
  );
}
