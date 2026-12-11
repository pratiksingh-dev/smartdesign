import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import './env.ts';

/** Where uploaded screens are kept. Set UPLOAD_DIR to a persistent disk when hosting. */
export const UPLOAD_DIR = (process.env.UPLOAD_DIR ?? fileURLToPath(new URL('../data/uploads/', import.meta.url))).replace(/\/?$/, '/');
mkdirSync(UPLOAD_DIR, { recursive: true });
