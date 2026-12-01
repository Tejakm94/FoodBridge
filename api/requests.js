import { currentUser, requireVerifiedOrganization } from '../server/auth.js';
import { sql } from '../server/db.js';
import { fail, httpError, method, positiveNumber, send, text } from '../server/http.js';

export default async function handler(req, res) {
  if (!method(req, res, 'POST')) return;
  try {
    const user = await currentUser(req);
    if (user.role !== 'receiver') throw httpError(403, 'Only receiver accounts can submit food requests.');
    requireVerifiedOrganization(user);
    const b = req.body || {};
    const quantity = positiveNumber(b.quantity);
    const unit = text(b.quantity_unit, 24);
    const preference = text(b.food_preferences || 'any', 40);
    const neededBy = new Date(b.needed_by);
    if (!quantity || Number.isNaN(neededBy.valueOf()) || neededBy <= new Date()) throw httpError(400, 'Enter a valid quantity and future required-by time.');
    if (!['meals','kg','servings','packets'].includes(unit) || !['any','vegetarian','non_vegetarian','fresh_produce','packaged','bakery','other'].includes(preference)) throw httpError(400, 'Choose a valid food preference and quantity unit.');
    const [request] = await sql`
      insert into food_requests (receiver_org_id, food_preferences, quantity, quantity_unit, needed_by, notes)
      values (${user.organization_id}, ${preference}, ${quantity}, ${unit}, ${neededBy.toISOString()}, ${text(b.notes, 1500)}) returning *`;
    send(res, 201, { request });
  } catch (error) { fail(res, error); }
}
