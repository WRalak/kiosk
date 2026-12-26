import { uploadBody, uploadResponse } from '@kiosk/validation';
import express from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, held } from '../middleware/auth';
import { stopped } from '../services/accounts';
import { Upload } from '../models/delivery';
import { photoFor, photoSize } from '../services/photos';
import { consume } from '../services/rate-limit';
import { DiskStorage, FILE_KEY, MAX_UPLOAD } from '../services/storage';

const EXTENSION = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
} as const;

export function fileRoutes(api: Api, deps: Deps): void {
  const { evenHeld } = guards(deps);

  api.route({
    method: 'post',
    path: '/v1/uploads',
    summary: 'Get a one-time link to send a photo or document straight to storage',
    tag: 'Files',
    security: 'session',
    use: [evenHeld],
    status: 201,
    body: uploadBody,
    response: uploadResponse,
    handler: async ({ body }, req) => {
      const { account, activeRole, app } = auth(req);
      if (body.contentType === 'application/pdf' && !['document', 'evidence'].includes(body.purpose))
        throw new ApiError(400, 'NOT_A_PHOTO', 'Choose a photo.');
      if (body.purpose !== 'evidence' && stopped(account, 'everything')) throw held();
      if (body.purpose === 'proof' && activeRole !== 'rider' && activeRole !== 'business') throw notFound();
      if (body.purpose === 'product' && activeRole !== 'business') throw notFound();
      if (body.purpose === 'document' && app === 'customer') throw notFound();
      await consume(`upload:${account.id}`, 60, 3600);
      const key = `${body.purpose}/${account.id}/${crypto.randomUUID()}.${EXTENSION[body.contentType]}`;
      await Upload.create({ ...body, key, accountId: account.id });
      return { key, url: await deps.storage.putUrl(key, body.contentType, body.size) };
    },
  });

  // Product photos are public, but never the file as sent: that can hold where it was taken.
  // Documents and proof photos are only ever linked to from the admin console.
  api.router.get('/v1/photos/product/:owner/:name', async (req, res) => {
    const key = `product/${req.params.owner}/${req.params.name}`;
    const size = photoSize(req.query.size);
    if (!FILE_KEY.test(key) || !size || !(await Upload.exists({ key, attached: true }))) throw notFound();
    const photo = await photoFor(deps.storage, key, size);
    if (!photo) throw notFound();
    // A changed photo gets a new name, so phones and any CDN in front can keep this one.
    res
      .type('image/webp')
      .set('Cache-Control', 'public, max-age=604800, immutable')
      .set('Cross-Origin-Resource-Policy', 'cross-origin')
      .send(photo);
  });

  const { storage } = deps;
  if (!(storage instanceof DiskStorage) || deps.env.KIOSK_ENV === 'production') return;
  const path = '/v1/files/:purpose/:owner/:name';
  const keyOf = (req: express.Request, action: 'get' | 'put') => {
    const key = [req.params.purpose, req.params.owner, req.params.name].join('/');
    if (!FILE_KEY.test(key) || !storage.check(action, key, req.query)) throw notFound();
    return key;
  };
  api.router.get(path, async (req, res) => {
    const key = keyOf(req, 'get');
    if ((await storage.size(key)) === null) throw notFound();
    res.type(key.split('.').pop()!).set('Cross-Origin-Resource-Policy', 'cross-origin');
    storage.read(key).pipe(res);
  });
  api.router.put(path, express.raw({ type: () => true, limit: MAX_UPLOAD }), async (req, res) => {
    const key = keyOf(req, 'put');
    const data = z.instanceof(Buffer).parse(req.body);
    if (`${req.headers['content-type']}:${data.length}` !== req.query.extra)
      throw new ApiError(400, 'WRONG_FILE', 'That isn’t the file this link was made for.');
    await storage.put(key, data);
    res.status(200).end();
  });
}
