import { currentUser, requireVerifiedOrganization } from '../../server/auth.js';
import { sql } from '../../server/db.js';
import { fail, httpError, method, send } from '../../server/http.js';
import { isUuid } from '../../server/ids.js';

const transitions = { assigned: 'collected', collected: 'in_transit', in_transit: 'delivered' };

export default async function handler(req, res) {
  if (!method(req, res, 'PATCH')) return;
  try {
    const user = await currentUser(req);
    if (!['donor','receiver'].includes(user.role)) throw httpError(403, 'Admin accounts cannot update delivery events.');
    requireVerifiedOrganization(user);
    const id = req.query.id;
    if (!isUuid(id)) throw httpError(400, 'Invalid delivery id.');
    const status = req.body?.status;
    const [allocation] = await sql`
      select a.*, d.donor_org_id, r.receiver_org_id
      from allocations a join donations d on d.id = a.donation_id join food_requests r on r.id = a.request_id
      where a.id = ${id}`;
    if (!allocation) throw httpError(404, 'Delivery not found.');
    const owns = user.role === 'donor' ? allocation.donor_org_id === user.organization_id : allocation.receiver_org_id === user.organization_id;
    if (!owns || transitions[allocation.status] !== status || (status === 'delivered' && user.role !== 'receiver') || (status !== 'delivered' && user.role !== 'donor')) {
      throw httpError(403, 'Only the donor can record pickup/transit and only the receiver can confirm receipt.');
    }
    const rawLatitude = req.body?.latitude;
    const rawLongitude = req.body?.longitude;
    const latitude = Number(rawLatitude);
    const longitude = Number(rawLongitude);
    const validLocation = rawLatitude != null && rawLongitude != null && Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
    await sql.begin(async (tx) => {
      const [locked] = await tx`select status from allocations where id = ${id} for update`;
      if (locked?.status !== allocation.status) throw httpError(409, 'Delivery status changed. Refresh and try again.');
      await tx`update allocations set status = ${status}, updated_at = now() where id = ${id}`;
      await tx`insert into tracking_events (allocation_id, status, latitude, longitude)
        values (${id}, ${status}, ${validLocation ? latitude : null}, ${validLocation ? longitude : null})`;
      if (status === 'delivered') {
        await tx`update food_requests set received_quantity = received_quantity + ${allocation.quantity},
          status = case when received_quantity + ${allocation.quantity} >= quantity then 'fulfilled' else 'open' end, updated_at = now()
          where id = ${allocation.request_id}`;
      }
    });
    send(res, 200, { ok: true, status });
  } catch (error) { fail(res, error); }
}
