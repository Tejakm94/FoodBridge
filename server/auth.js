import { SignJWT, jwtVerify } from 'jose';
import { sql } from './db.js';
import { httpError } from './http.js';

const COOKIE = 'foodbridge_session';
const secret = () => {
  if (!process.env.FOODBRIDGE_SESSION_SECRET) throw new Error('Set FOODBRIDGE_SESSION_SECRET in the Vercel project settings.');
  return new TextEncoder().encode(process.env.FOODBRIDGE_SESSION_SECRET);
};

export async function issueSession(res, userId) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secret());
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=604800`);
}

export function clearSession(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=0`);
}

function cookieValue(req, name) {
  const value = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return value ? decodeURIComponent(value.slice(name.length + 1)) : null;
}

export async function currentUser(req, required = true) {
  const token = cookieValue(req, COOKIE);
  if (!token) {
    if (!required) return null;
    throw httpError(401, 'Sign in to continue.');
  }
  let payload;
  try { ({ payload } = await jwtVerify(token, secret())); }
  catch {
    if (!required) return null;
    throw httpError(401, 'Your session expired. Please sign in again.');
  }
  const [user] = await sql`
    select p.user_id, p.role, p.full_name, p.phone, p.organization_id,
           o.name as organization_name, o.kind as organization_kind,
           o.city, o.address, o.latitude, o.longitude, o.verification_status
    from profiles p left join organizations o on o.id = p.organization_id
    where p.user_id = ${payload.sub} limit 1`;
  if (!user) throw httpError(401, 'This account is no longer active.');
  return user;
}

export async function requireRole(req, roles) {
  const user = await currentUser(req);
  if (!roles.includes(user.role)) throw httpError(403, 'You do not have permission to perform this action.');
  return user;
}

export function requireVerifiedOrganization(user) {
  if (user.role !== 'admin' && user.verification_status !== 'approved') {
    throw httpError(403, 'Your organisation must be verified by FoodBridge admin first.');
  }
}
