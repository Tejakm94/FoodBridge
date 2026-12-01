import bcrypt from 'bcryptjs';
import { sql } from '../../server/db.js';
import { issueSession } from '../../server/auth.js';
import { fail, httpError, method, send, text } from '../../server/http.js';

const donorKinds = new Set(['hotel','restaurant','convention_hall','caterer','corporate_cafeteria','individual','other']);
const receiverKinds = new Set(['ngo','ashram','orphanage','old_age_home','community_kitchen','shelter','other']);

export default async function handler(req, res) {
  if (!method(req, res, 'POST')) return;
  try {
    const body = req.body || {};
    const email = text(body.email, 254).toLowerCase();
    const password = String(body.password || '');
    const role = body.role;
    const name = text(body.organizationName, 160);
    const kind = text(body.organizationKind, 48);
    const fullName = text(body.fullName, 120);
    const city = text(body.city, 100);
    const address = text(body.address, 300);
    const phone = text(body.phone, 32);
    const hasLatitude = body.latitude !== '' && body.latitude != null;
    const hasLongitude = body.longitude !== '' && body.longitude != null;
    const latitude = hasLatitude ? Number(body.latitude) : null;
    const longitude = hasLongitude ? Number(body.longitude) : null;
    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 12 || !fullName || !name || !city || !address || !phone) {
      throw httpError(400, 'Enter all required fields and use a password with at least 12 characters.');
    }
    if (!['donor','receiver'].includes(role) || !(role === 'donor' ? donorKinds : receiverKinds).has(kind)) {
      throw httpError(400, 'Choose a valid donor or receiver organisation type.');
    }
    if (hasLatitude !== hasLongitude || (hasLatitude && (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180))) {
      throw httpError(400, 'Enter both map coordinates in valid latitude and longitude ranges, or leave both blank.');
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const [created] = await sql.begin(async (tx) => {
      const [user] = await tx`insert into users (email, password_hash) values (${email}, ${passwordHash}) returning id`;
      const [org] = await tx`
        insert into organizations (owner_user_id, organization_type, name, kind, city, address, latitude, longitude)
        values (${user.id}, ${role}, ${name}, ${kind}, ${city}, ${address}, ${latitude}, ${longitude}) returning id`;
      const [profile] = await tx`
        insert into profiles (user_id, organization_id, role, full_name, phone)
        values (${user.id}, ${org.id}, ${role}, ${fullName}, ${phone}) returning user_id`;
      return [{ userId: profile.user_id, orgId: org.id }];
    });
    await issueSession(res, created.userId);
    send(res, 201, { userId: created.userId, organizationId: created.orgId, pendingVerification: true });
  } catch (error) {
    if (error.code === '23505') error = httpError(409, 'An account with that email already exists.');
    fail(res, error);
  }
}
