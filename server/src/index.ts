import { app } from './app.ts';
import { ensureAdmin } from './auth.ts';
import { config } from './config.ts';
import { migrate } from './db.ts';
import { proofStorage } from './proofs.ts';

await migrate();
await ensureAdmin();
app.listen(config.port, (err) => {
  if (err) throw err;
  console.log(`API on http://localhost:${config.port} · proofs: ${proofStorage}`);
});
