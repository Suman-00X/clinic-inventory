import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { can, requireAuth } from './auth.ts';
import { config } from './config.ts';
import { one, pool, type Db } from './db.ts';
import { HttpError } from './lib.ts';

const { cloudName, apiKey, apiSecret, folder } = config.cloudinary;
const useCloudinary = Boolean(cloudName && apiKey && apiSecret);
if (useCloudinary) cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
export const proofStorage = useCloudinary ? 'cloudinary' : 'local';

const uploadsDir = fileURLToPath(new URL('../uploads/', import.meta.url));

/** The real type, from the file's first bytes (the browser's claim isn't trusted). */
function sniff(b: Buffer): { mime: string; ext: string } | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return { mime: 'image/png', ext: 'png' };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (b.toString('latin1', 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

// Files are stored as "raw" and "authenticated": kept byte for byte, with no public link.
const RAW = { resource_type: 'raw', type: 'authenticated' } as const;

async function save(key: string, data: Buffer) {
  if (!useCloudinary) {
    await mkdir(uploadsDir, { recursive: true });
    await writeFile(uploadsDir + key, data);
    return key;
  }
  return new Promise<string>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream({ ...RAW, public_id: `${folder}/${key}` }, (err, r) => {
        if (r) return resolve(r.public_id);
        console.error('Cloudinary upload failed:', err?.message);
        reject(new HttpError(502, "The proof couldn't be uploaded. Please try again."));
      })
      .end(data);
  });
}

async function load(storage: string, key: string): Promise<Buffer> {
  if (storage === 'local') return readFile(uploadsDir + key);
  const url = cloudinary.utils.private_download_url(key, '', { ...RAW, expires_at: Math.floor(Date.now() / 1000) + 60 });
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) {
    console.error('Cloudinary download failed:', r.status, r.headers.get('x-cld-error'));
    throw new HttpError(502, "The proof couldn't be loaded from Cloudinary");
  }
  return Buffer.from(await r.arrayBuffer());
}

/** Checks that a proof about to be attached was uploaded by this user. */
export async function checkProof(db: Db, proofId: string | null | undefined, userId: number) {
  if (!proofId) return null;
  const row = await one(db, 'SELECT 1 FROM proofs WHERE id = $1 AND uploaded_by = $2', [proofId, userId]);
  if (!row) throw new HttpError(400, 'Please attach the proof again');
  return proofId;
}

export const proofsRouter = Router();
proofsRouter.use(requireAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } });

proofsRouter.post('/', (req, _res, next) => {
  if (!(['purchase', 'use', 'pay'] as const).some((p) => can(req.user, p))) throw new HttpError(403, "You don't have permission for this");
  next();
}, upload.single('file'), async (req, res) => {
  const type = req.file && sniff(req.file.buffer);
  if (!req.file || !type) throw new HttpError(400, 'Attach a photo (JPG, PNG, WebP) or a PDF');
  const id = randomUUID();
  const key = await save(`${id}.${type.ext}`, req.file.buffer);
  await pool.query('INSERT INTO proofs (id, storage, storage_key, mime, size, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6)', [
    id, proofStorage, key, type.mime, req.file.size, req.user.id,
  ]);
  res.status(201).json({ id, mime: type.mime });
});

proofsRouter.get('/:id', async (req, res) => {
  const row = await one(pool, 'SELECT * FROM proofs WHERE id = $1', [z.uuid().parse(req.params.id)]);
  if (!row) throw new HttpError(404, 'Proof not found');
  const data = await load(row.storage, row.storage_key);
  res.set({ 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=86400', 'Content-Disposition': 'inline' }).send(data);
});
