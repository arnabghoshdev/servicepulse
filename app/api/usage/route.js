import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { cleanUsage } from '../../../lib/usage.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const source = await readFile(path.join(process.cwd(), 'data', 'service-usage.json'), 'utf8');
    const raw = JSON.parse(source.replace(/^\uFEFF/, ''));
    if (!Array.isArray(raw)) throw new Error('Dataset must be an array');
    const result = cleanUsage(raw);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Unable to load usage data', error);
    return Response.json({ error: 'Unable to load usage data.' }, { status: 500 });
  }
}
