// The built page: files from dist/, and index.html for every other path.
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { Reply } from './router.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

export async function serveStatic(dist: string, pathname: string): Promise<Reply> {
  let file = join(dist, normalize(pathname));
  const inside = file.startsWith(dist + sep);
  if (!inside || !(await stat(file).then((s) => s.isFile(), () => false))) file = join(dist, 'index.html');
  try {
    const data = await readFile(file);
    // Built files carry a hash in their name, so a new build is a new name.
    const cache = pathname.startsWith('/assets/') && !file.endsWith('index.html') ? { 'Cache-Control': 'public, max-age=31536000, immutable' } : { 'Cache-Control': 'no-cache' };
    return new Reply(200, data, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', ...cache });
  } catch {
    return new Reply(404, Buffer.from('UI not built — run `npm run build`, or use `npm run dev` for development.'), { 'Content-Type': 'text/plain; charset=utf-8' });
  }
}
