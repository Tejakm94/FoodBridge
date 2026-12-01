import { requireRole, requireVerifiedOrganization } from '../server/auth.js';
import { sql } from '../server/db.js';
import { fail, httpError, method, send } from '../server/http.js';
import { isUuid } from '../server/ids.js';

export default async function handler(req, res) {
  if (!method(req, res, 'POST')) return;
  try {
    const user = await requireRole(req, ['donor']);
    requireVerifiedOrganization(user);
    const { donationId, requestId } = req.body || {};
    if (!isUuid(donationId) || !isUuid(requestId)) throw httpError(400, 'Choose a valid food listing and receiver request.');
    const result = await sql.begin(async (tx) => {
      const [donation] = await tx`select * from donations where id = ${donationId} for update`;
      const [request] = await tx`select * from food_requests where id = ${requestId} for update`;
      if (!donation || donation.donor_org_id !== user.organization_id || donation.status !== 'available' || donation.safe_until <= new Date()) throw httpError(409, 'This listing is no longer available.');
      if (!request || !['open','reserved'].includes(request.status) || request.needed_by <= new Date()) throw httpError(409, 'This request is no longer open.');
      const [receiver] = await tx`select verification_status from organizations where id = ${request.receiver_org_id}`;
      if (receiver?.verification_status !== 'approved') throw httpError(403, 'This receiver is not verified.');
      if (donation.quantity_unit !== request.quantity_unit || (request.food_preferences !== 'any' && request.food_preferences !== donation.food_type)) throw httpError(409, 'Food type or unit does not match this request.');
      const [reserved] = await tx`select coalesce(sum(quantity),0)::numeric as quantity from allocations where request_id = ${requestId} and status in ('assigned','collected','in_transit')`;
      const remaining = Number(request.quantity) - Number(request.received_quantity) - Number(reserved.quantity);
      if (remaining <= 0 || Number(donation.quantity) < remaining) throw httpError(409, `This listing must cover the full remaining need of ${Math.max(0, remaining)} ${request.quantity_unit}.`);
      const [allocation] = await tx`
        insert into allocations (donation_id, request_id, quantity, status)
        values (${donation.id}, ${request.id}, ${remaining}, 'assigned') returning *`;
      const leftover = Number(donation.quantity) - remaining;
      await tx`update donations set quantity = ${leftover}, status = ${leftover > 0 ? 'available' : 'assigned'}, updated_at = now() where id = ${donation.id}`;
      await tx`update food_requests set status = 'reserved', updated_at = now() where id = ${request.id}`;
      await tx`insert into tracking_events (allocation_id, status, note) values (${allocation.id}, 'assigned', 'Donation matched to an outstanding request')`;
      return { ...allocation, allocated_quantity: remaining, surplus_quantity: leftover };
    });
    send(res, 201, result);
  } catch (error) { fail(res, error); }
}
