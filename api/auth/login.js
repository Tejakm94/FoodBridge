import bcrypt from 'bcryptjs';
import { sql } from '../../server/db.js';
import { issueSession } from '../../server/auth.js';
import { fail, httpError, method, send, text } from '../../server/http.js';

export default async function handler(req, res) {
  if (!method(req, res, 'POST')) return;
  try {
    const email = text(req.body?.email, 254).toLowerCase();
    const password = String(req.body?.password || '');
    const [user] = await sql`select id, password_hash from users where email = ${email} limit 1`;
    if (!user || !(await bcrypt.compare(password, user.password_hash))) throw httpError(401, 'Email or password is incorrect.');
    await issueSession(res, user.id);
    send(res, 200, { userId: user.id });
  } catch (error) { fail(res, error); }
}
