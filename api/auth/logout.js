import { clearSession } from '../../server/auth.js';
import { method, send } from '../../server/http.js';

export default async function handler(req, res) {
  if (!method(req, res, 'POST')) return;
  clearSession(res);
  send(res, 200, { ok: true });
}
