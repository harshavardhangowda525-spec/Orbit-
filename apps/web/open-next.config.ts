import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import assets from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';

/** Orbit's web app on Cloudflare: the finished pages ship with the app itself. */
export default { ...defineCloudflareConfig({ incrementalCache: assets, enableCacheInterception: true }), buildCommand: 'npm run build' };
