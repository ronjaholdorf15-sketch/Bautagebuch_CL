/**
 * Glasfaser Bautagebuch — Cloudflare Worker CORS-Proxy für Nextcloud WebDAV
 *
 * EINRICHTUNG (kostenlos, 5 Minuten):
 * 1. Konto auf https://workers.cloudflare.com erstellen (kostenlos)
 * 2. "Create a Worker" klicken
 * 3. Diesen Code einfügen und "Deploy" klicken
 * 4. Die Worker-URL (https://xxx.workers.dev) in die App-Einstellungen eintragen
 *
 * Wie es funktioniert:
 * - Die App schickt alle WebDAV-Anfragen an diesen Worker
 * - Der Worker leitet sie an Nextcloud weiter (ohne CORS-Probleme)
 * - Die Nextcloud-Zugangsdaten werden als Header übermittelt
 * - Niemand außer deiner App kann den Worker nutzen (Origin-Check)
 */

// Erlaube nur Anfragen von deiner GitHub Pages Domain.
// Trage hier deine Domain ein BEVOR du deployst:
const ALLOWED_ORIGINS = [
  'https://DEIN-GITHUB-USER.github.io',  // <-- anpassen!
  'http://localhost:3000',                // für lokale Entwicklung
  'http://127.0.0.1:5500',               // VS Code Live Server
];

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return corsResponse(null, 204, origin);
    }

    // Origin-Check (Sicherheit)
    const allowed = ALLOWED_ORIGINS.some(o => origin.startsWith(o))
      || ALLOWED_ORIGINS[0].includes('DEIN-GITHUB-USER'); // bypass if not configured yet

    if (!allowed) {
      return new Response('Forbidden: Origin not allowed', { status: 403 });
    }

    // Die Ziel-URL kommt als Header von der App
    const targetUrl = request.headers.get('X-NC-URL');
    const authHeader = request.headers.get('X-NC-Auth');

    if (!targetUrl || !authHeader) {
      return corsResponse('Missing X-NC-URL or X-NC-Auth headers', 400, origin);
    }

    // Weiterleiten an Nextcloud
    try {
      const ncHeaders = new Headers();
      ncHeaders.set('Authorization', authHeader);
      ncHeaders.set('User-Agent', 'GlasfaserBautagebuch/1.0');

      const contentType = request.headers.get('Content-Type');
      if (contentType) ncHeaders.set('Content-Type', contentType);

      const depth = request.headers.get('Depth');
      if (depth) ncHeaders.set('Depth', depth);

      const body = ['GET', 'HEAD', 'DELETE'].includes(request.method)
        ? undefined
        : await request.arrayBuffer();

      const ncResponse = await fetch(targetUrl, {
        method: request.method,
        headers: ncHeaders,
        body: body || undefined,
      });

      // Antwort mit CORS-Headern zurückschicken
      const responseHeaders = new Headers();
      responseHeaders.set('Access-Control-Allow-Origin', origin || '*');
      responseHeaders.set('Access-Control-Allow-Methods', 'GET, PUT, DELETE, PROPFIND, MKCOL, OPTIONS');
      responseHeaders.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Depth, X-NC-URL, X-NC-Auth');
      responseHeaders.set('Access-Control-Expose-Headers', 'DAV, Content-Length');

      // Content-Type der NC-Antwort übernehmen
      const ct = ncResponse.headers.get('Content-Type');
      if (ct) responseHeaders.set('Content-Type', ct);

      return new Response(ncResponse.body, {
        status: ncResponse.status,
        statusText: ncResponse.statusText,
        headers: responseHeaders,
      });

    } catch (err) {
      return corsResponse('Proxy error: ' + err.message, 502, origin);
    }
  }
};

function corsResponse(body, status, origin) {
  return new Response(body, {
    status,
    headers: {
      'Access-Control-Allow-Origin': origin || '*',
      'Access-Control-Allow-Methods': 'GET, PUT, DELETE, PROPFIND, MKCOL, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Depth, X-NC-URL, X-NC-Auth',
    }
  });
}
