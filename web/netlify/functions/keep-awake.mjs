// Render's free plan puts the API to sleep after 15 minutes without a request, and waking it takes
// about a minute. This calls it every 5 minutes, so one or two missed calls don't matter.
// /api/health doesn't touch the database, so the database can still rest.
const API = 'https://clinic-inventory-1.onrender.com'; // keep the same as web/.env.production

export default async function keepAwake() {
  const started = Date.now();
  try {
    // Netlify stops a scheduled function at 30 seconds. A sleeping server still wakes if we give up first.
    const res = await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(25_000) });
    console.log(`API answered ${res.status} in ${Date.now() - started} ms`);
  } catch (err) {
    console.error(`API didn't answer in ${Date.now() - started} ms: ${err.message}`);
  }
}

export const config = { schedule: '*/5 * * * *' };
