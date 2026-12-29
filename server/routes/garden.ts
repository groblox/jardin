// The garden, its versions and its photos.
import { isJpegBase64, referencedPhotoIds } from '../../src/core/gardenfile/fullbackup.ts';
import { badRequest, HttpError, messageOf, notFound } from '../http/errors.ts';
import { Reply, type Router } from '../http/router.ts';
import type { Services } from '../app.ts';

const headerText = (v: string | string[] | undefined) => (typeof v === 'string' && v !== '' ? v : undefined);

export function gardenRoutes(router: Router, { garden, backups, photos }: Services) {
  router
    .on('GET', '/api/garden', () => garden.current())
    .on('GET', '/api/garden/version', () => ({ updatedAt: garden.current().updatedAt }))
    .on('PUT', '/api/garden', async ({ req, body }) =>
      garden.save(await body(), { base: headerText(req.headers['x-jardin-base']), overwrite: !!req.headers['x-jardin-overwrite'] }))
    .on('GET', '/api/backups', () => backups.list())
    .on('GET', '/api/backups/:name', ({ params }) => backups.read(params.name));

  router
    .on('GET', '/api/photos/:id.jpg', async ({ params }) => {
      let data: Buffer | undefined;
      try {
        data = await photos.read(params.id);
      } catch (e) {
        // A bad id can't name a photo; anything else is a file we have but can't read right now.
        if (e instanceof HttpError) throw notFound('No such photo');
        console.error(`Reading photo ${params.id}:`, messageOf(e));
        throw new HttpError(500, 'Couldn’t read the photo');
      }
      if (!data) throw notFound('No such photo');
      return new Reply(200, data, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    })
    .on('PUT', '/api/photos/:id', async ({ params, body }) => {
      const m = /^data:image\/jpeg;base64,(.+)$/.exec(String((await body()).dataUrl ?? ''));
      if (!m || !isJpegBase64(m[1])) throw badRequest('Expected a JPEG data URL');
      await photos.save(params.id, Buffer.from(m[1], 'base64'));
      return { ok: true };
    })
    .on('DELETE', '/api/photos/:id', async ({ params }) => {
      await photos.trash(params.id);
      await emptyTrash({ garden, backups, photos });
      return { ok: true };
    });
}

/** Delete old photos from the trash, except those the garden or any backup still refers to. */
export async function emptyTrash({ garden, backups, photos }: Pick<Services, 'garden' | 'backups' | 'photos'>) {
  try {
    const keep = await backups.photoIds();
    if (!keep) return;
    for (const id of referencedPhotoIds(garden.current())) keep.add(id);
    await photos.purge(keep);
  } catch (e) {
    console.error('Emptying the photo trash failed:', messageOf(e));
  }
}
