import { handleUpload } from '@vercel/blob/client';
import { currentUser, requireVerifiedOrganization } from '../server/auth.js';
import { fail, httpError, method, send } from '../server/http.js';

export const config = { api: { bodyParser: { sizeLimit: '1mb' } } };

export default async function handler(req, res) {
  if (!method(req, res, 'POST')) return;
  try {
    const body = req.body;
    const request = new Request(`https://${req.headers.host}${req.url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: req.headers.cookie || '' },
      body: JSON.stringify(body),
    });
    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const user = await currentUser(req);
        if (user.role !== 'donor') throw httpError(403, 'Only verified donor accounts can upload food photos.');
        requireVerifiedOrganization(user);
        if (!pathname.startsWith('food/')) throw httpError(400, 'Invalid food photo path.');
        return {
          allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
          maximumSizeInBytes: 4 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ organizationId: user.organization_id }),
        };
      },
      onUploadCompleted: async ({ blob }) => {
        if (!blob.url.startsWith('https://')) throw new Error('The uploaded image URL is invalid.');
      },
    });
    send(res, 200, response);
  } catch (error) { fail(res, error); }
}
