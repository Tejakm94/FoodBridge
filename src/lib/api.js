import { supabase } from './supabase';
import { demoSeed } from '../data/demo';

export const isDemo = new URLSearchParams(window.location.search).get('demo') === '1';

export async function signUp({ email, password, role, organizationName, organizationKind, city, address, fullName, phone, latitude, longitude }) {
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { data: { role, organization_name: organizationName, organization_kind: organizationKind, city, address, full_name: fullName, phone, latitude, longitude } },
  });
  if (error) throw error;
  return data;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function loadWorkspace(user) {
  if (isDemo) {
    const saved = JSON.parse(localStorage.getItem('foodbridge-demo') || 'null');
    return saved || demoSeed;
  }
  const results = await Promise.all([
    supabase.from('profiles').select('*').eq('user_id', user.id).single(),
    supabase.from('organizations').select('*').order('created_at', { ascending: false }),
    supabase.from('donations').select('*').order('created_at', { ascending: false }),
    supabase.from('food_requests').select('*').order('created_at', { ascending: false }),
    supabase.from('allocations').select('*').order('created_at', { ascending: false }),
    supabase.from('tracking_events').select('*').order('recorded_at', { ascending: true }),
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [profileResult, orgResult, donationResult, requestResult, allocationResult, eventResult] = results;
  let people = [];
  if (profileResult.data?.role === 'admin') {
    const peopleResult = await supabase.from('profiles').select('user_id,organization_id,role,full_name,phone');
    if (peopleResult.error) throw peopleResult.error;
    people = peopleResult.data || [];
  }
  const orgs = (orgResult.data || []).map((org) => ({ ...org, contact: people.find((p) => p.organization_id === org.id) || null }));
  const donations = donationResult.data || [];
  const requests = requestResult.data || [];
  const eventsByAllocation = Object.groupBy ? Object.groupBy(eventResult.data || [], (e) => e.allocation_id) : (eventResult.data || []).reduce((map, event) => ((map[event.allocation_id] ||= []).push(event), map), {});
  const enrichOrg = (id) => orgs.find((o) => o.id === id) || null;
  const allocations = (allocationResult.data || []).map((a) => {
    const donation = donations.find((d) => d.id === a.donation_id);
    const request = requests.find((r) => r.id === a.request_id);
    return { ...a, donation: donation ? { ...donation, organization: enrichOrg(donation.donor_org_id) } : null, request: request ? { ...request, organization: enrichOrg(request.receiver_org_id) } : null, events: eventsByAllocation[a.id] || [] };
  });
  return { profile: profileResult.data, organizations: orgs, donations: donations.map((d) => ({ ...d, organization: enrichOrg(d.donor_org_id), receiver: enrichOrg(d.receiver_org_id) })), requests: requests.map((r) => ({ ...r, organization: enrichOrg(r.receiver_org_id) })), allocations };
}

export async function createDonation(user, orgId, form) {
  let photoPath = null;
  if (form.photo) {
    const ext = form.photo.name.split('.').pop().toLowerCase();
    photoPath = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage.from('food-photos').upload(photoPath, form.photo, { contentType: form.photo.type, upsert: false });
    if (uploadError) throw uploadError;
  }
  const { error } = await supabase.from('donations').insert({ donor_org_id: orgId, food_name: form.food_name, description: form.description, food_type: form.food_type, quantity: Number(form.quantity), quantity_unit: form.quantity_unit, safe_until: form.safe_until, photo_path: photoPath });
  if (error) throw error;
}

export async function createRequest(orgId, form) {
  const { error } = await supabase.from('food_requests').insert({ receiver_org_id: orgId, food_preferences: form.food_preferences, quantity: Number(form.quantity), quantity_unit: form.quantity_unit, needed_by: form.needed_by, notes: form.notes });
  if (error) throw error;
}

export async function allocateDonation(donationId, requestId) {
  const { data, error } = await supabase.rpc('allocate_donation', { p_donation_id: donationId, p_request_id: requestId });
  if (error) throw error;
  return data?.[0];
}

export async function advanceDelivery(allocationId, status, position) {
  const { error } = await supabase.rpc('update_delivery_status', {
    p_allocation_id: allocationId, p_status: status, p_note: '',
    p_latitude: position?.coords?.latitude ?? null, p_longitude: position?.coords?.longitude ?? null,
  });
  if (error) throw error;
}

export async function verifyOrganization(id, approved) {
  const { error } = await supabase.rpc('admin_verify_organization', { p_organization_id: id, p_approved: approved });
  if (error) throw error;
}

export async function photoUrl(path) {
  if (!path || isDemo) return null;
  const { data, error } = await supabase.storage.from('food-photos').createSignedUrl(path, 900);
  if (error) return null;
  return data.signedUrl;
}
