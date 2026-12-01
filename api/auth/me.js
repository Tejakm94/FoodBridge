import { currentUser } from '../../server/auth.js';
import { fail, method, send } from '../../server/http.js';

export default async function handler(req, res) {
  if (!method(req, res, 'GET')) return;
  try {
    const user = await currentUser(req, false);
    send(res, 200, { user });
  } catch (error) { fail(res, error); }
}
