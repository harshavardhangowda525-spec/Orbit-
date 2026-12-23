import { MetaError, graph } from '../channels/meta';

/** Publishing to Facebook Pages and Instagram professional accounts (Graph API). */

/** Meta said no because the account or app may not post: the owner can still share it by hand. */
export const notAllowed = (e: unknown) => e instanceof MetaError && (e.code === 10 || e.code === 190 || e.code === 3 || (!!e.code && e.code >= 200 && e.code < 300) || e.status === 401 || e.status === 403);
/** Meta is busy or down: safe to try again, because it answered that nothing was posted. */
export const tryLater = (e: unknown) => e instanceof MetaError && (e.status >= 500 || e.status === 429 || [1, 2, 4, 17, 32, 341].includes(e.code ?? -1));

const id = encodeURIComponent;

export async function facebookPhoto(pageId: string, token: string, url: string, caption: string): Promise<string> {
  const d = await graph(`/${id(pageId)}/photos`, token, { body: { url, caption, published: true } });
  return String(d.post_id ?? d.id ?? '');
}

/** Step 1: Instagram fetches the picture. Nothing is public yet. */
export async function instagramContainer(igId: string, token: string, imageUrl: string, caption: string): Promise<string> {
  const d = await graph(`/${id(igId)}/media`, token, { body: { image_url: imageUrl, caption: caption.slice(0, 2200) } });
  return String(d.id);
}
export async function containerStatus(container: string, token: string): Promise<string> {
  return String((await graph(`/${id(container)}?fields=status_code`, token)).status_code ?? '');
}
/** Step 2: it becomes public. */
export async function instagramPublish(igId: string, token: string, container: string): Promise<string> {
  return String((await graph(`/${id(igId)}/media_publish`, token, { body: { creation_id: container } })).id ?? '');
}
export async function link(kind: 'instagram' | 'facebook', postId: string, token: string): Promise<string | null> {
  const field = kind === 'instagram' ? 'permalink' : 'permalink_url';
  return graph(`/${id(postId)}?fields=${field}`, token).then((d) => d[field] ?? null, () => null);
}
/** Views and saves. Needs one more permission than posting, so nothing depends on it. */
export async function instagramInsights(mediaId: string, token: string): Promise<{ views?: number; saves?: number } | null> {
  const d = await graph(`/${id(mediaId)}/insights?metric=views,saved`, token).catch(() => null);
  if (!d?.data) return null;
  const of = (name: string) => { const m = d.data.find((x: any) => x.name === name); return m ? Number(m.values?.[0]?.value ?? m.total_value?.value ?? 0) : undefined; };
  return { views: of('views'), saves: of('saved') };
}
