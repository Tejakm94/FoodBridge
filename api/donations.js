import { currentUser, requireVerifiedOrganization } from '../server/auth.js';
import { sql } from '../server/db.js';
import { fail, httpError, method, positiveNumber, send, text } from '../server/http.js';

export default async function handler(req, res) {
  if (!method(req, res, 'POST')) return;
  try {
    const user = await currentUser(req);
    if (user.role !== 'donor') throw httpError(403, 'Only donor accounts can list food.');
    requireVerifiedOrganization(user);
    const b = req.body || {};
    const quantity = positiveNumber(b.quantity);
    const unit = text(b.quantity_unit, 24);
    const foodType = text(b.food_type, 40);
    const safeUntil = new Date(b.safe_until);
    if (!quantity || Number.isNaN(safeUntil.valueOf()) || safeUntil <= new Date()) throw httpError(400, 'Enter a valid quantity and future safe-by time.');
    if (!['meals','kg','servings','packets'].includes(unit) || !['vegetarian','non_vegetarian','fresh_produce','packaged','bakery','other'].includes(foodType)) throw httpError(400, 'Choose a valid food type and quantity unit.');
    let photoUrl = null;
    try { photoUrl = b.photoUrl ? new URL(b.photoUrl) : null; }
    catch { throw httpError(400, 'Invalid food photo URL.'); }
    if (photoUrl && (!photoUrl.hostname.endsWith('.blob.vercel-storage.com') || photoUrl.protocol !== 'https:')) throw httpError(400, 'Food photos must be uploaded to the connected Vercel Blob store.');
    const foodName = text(b.food_name, 120);
    if (!foodName) throw httpError(400, 'Enter a food name.');
    const [donation] = await sql`
      insert into donations (donor_org_id, food_name, description, food_type, quantity, quantity_unit, safe_until, photo_url)
      values (${user.organization_id}, ${foodName}, ${text(b.description, 1500)}, ${foodType}, ${quantity}, ${unit}, ${safeUntil.toISOString()}, ${photoUrl?.toString() || null}) returning *`;
    send(res, 201, { donation });
  } catch (error) { fail(res, error); }
}
