// Passes /api/* to the API from the Netlify location nearest the visitor. Without this, Netlify
// runs the rewrite in next.config.ts inside a function in the US, which adds about half a second.
const API = 'https://clinic-inventory-1.onrender.com'; // keep the same as web/.env.production

export default async function api(request) {
  const { pathname, search } = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('accept-encoding', 'identity'); // Netlify compresses the reply for the browser
  try {
    return await fetch(API + pathname + search, { method: request.method, headers, body: request.body, redirect: 'manual' });
  } catch {
    return Response.json({ error: "Can't reach the server. Please try again." }, { status: 502 });
  }
}

export const config = { path: '/api/*' };
