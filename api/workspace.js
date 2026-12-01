import { currentUser } from '../server/auth.js';
import { sql } from '../server/db.js';
import { fail, method, send } from '../server/http.js';

export default async function handler(req, res) {
  if (!method(req, res, 'GET')) return;
  try {
    const user = await currentUser(req);
    const admin = user.role === 'admin';
    const organizations = await sql`
      select o.id, o.organization_type, o.name, o.kind, o.city, o.address, o.latitude, o.longitude,
             o.verification_status, o.created_at,
             case when ${admin} then json_build_object('full_name', p.full_name, 'phone', p.phone) else null end as contact
      from organizations o left join profiles p on p.organization_id = o.id
      where ${admin} or o.verification_status = 'approved' or o.id = ${user.organization_id}
      order by o.created_at desc`;
    const donations = await sql`
      select d.*, d.photo_url as photo_path, json_build_object('id', o.id, 'name', o.name, 'kind', o.kind, 'city', o.city, 'address', o.address, 'latitude', o.latitude, 'longitude', o.longitude) as organization
      from donations d join organizations o on o.id = d.donor_org_id
      where ${admin}
        or d.donor_org_id = ${user.organization_id}
        or (d.status = 'available' and d.safe_until > now() and o.verification_status = 'approved')
        or d.id in (select a.donation_id from allocations a join food_requests r on r.id = a.request_id where r.receiver_org_id = ${user.organization_id})
      order by d.created_at desc`;
    const requests = await sql`
      select r.*, json_build_object('id', o.id, 'name', o.name, 'kind', o.kind, 'city', o.city, 'address', o.address, 'latitude', o.latitude, 'longitude', o.longitude) as organization
      from food_requests r join organizations o on o.id = r.receiver_org_id
      where ${admin} or r.receiver_org_id = ${user.organization_id}
        or (r.status in ('open','reserved') and r.needed_by > now() and o.verification_status = 'approved')
      order by r.created_at desc`;
    const allocations = await sql`
      select a.*, json_build_object('id', d.id, 'donor_org_id', d.donor_org_id, 'food_name', d.food_name, 'quantity', a.quantity, 'quantity_unit', d.quantity_unit, 'safe_until', d.safe_until, 'photo_path', d.photo_url,
        'organization', json_build_object('id', donor.id, 'name', donor.name, 'city', donor.city, 'address', donor.address, 'latitude', donor.latitude, 'longitude', donor.longitude)) as donation,
        json_build_object('id', r.id, 'receiver_org_id', r.receiver_org_id, 'quantity', r.quantity, 'quantity_unit', r.quantity_unit, 'food_preferences', r.food_preferences, 'needed_by', r.needed_by,
        'organization', json_build_object('id', receiver.id, 'name', receiver.name, 'city', receiver.city, 'address', receiver.address, 'latitude', receiver.latitude, 'longitude', receiver.longitude)) as request
      from allocations a join donations d on d.id = a.donation_id join organizations donor on donor.id = d.donor_org_id
      join food_requests r on r.id = a.request_id join organizations receiver on receiver.id = r.receiver_org_id
      where ${admin} or d.donor_org_id = ${user.organization_id} or r.receiver_org_id = ${user.organization_id}
      order by a.created_at desc`;
    const events = await sql`
      select e.* from tracking_events e join allocations a on a.id = e.allocation_id
      join donations d on d.id = a.donation_id join food_requests r on r.id = a.request_id
      where ${admin} or d.donor_org_id = ${user.organization_id} or r.receiver_org_id = ${user.organization_id}
      order by e.recorded_at asc`;
    const byId = new Map(organizations.map((org) => [org.id, org]));
    const donationRows = donations.map((d) => ({ ...d, photo_path: d.photo_url, organization: byId.get(d.donor_org_id) || d.organization }));
    const requestRows = requests.map((r) => ({ ...r, organization: byId.get(r.receiver_org_id) || r.organization }));
    const eventMap = new Map();
    for (const event of events) eventMap.set(event.allocation_id, [...(eventMap.get(event.allocation_id) || []), event]);
    send(res, 200, {
      profile: user,
      organizations,
      donations: donationRows,
      requests: requestRows,
      allocations: allocations.map((a) => ({ ...a, events: eventMap.get(a.id) || [] })),
    });
  } catch (error) { fail(res, error); }
}
