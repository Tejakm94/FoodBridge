import { requireRole } from '../../../server/auth.js';
import { sql } from '../../../server/db.js';
import { fail, httpError, method, send } from '../../../server/http.js';
import { isUuid } from '../../../server/ids.js';

export default async function handler(req, res) {
  if (!method(req, res, 'PATCH')) return;
  try {
    await requireRole(req, ['admin']);
    const id = req.query.id;
    if (!isUuid(id) || typeof req.body?.approved !== 'boolean') throw httpError(400, 'Invalid organisation review.');
    const [organization] = await sql`update organizations set verification_status = ${req.body.approved ? 'approved' : 'rejected'}, updated_at = now() where id = ${id} returning id, verification_status`;
    if (!organization) throw httpError(404, 'Organisation not found.');
    send(res, 200, organization);
  } catch (error) { fail(res, error); }
}
