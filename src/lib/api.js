import { upload } from '@vercel/blob/client';

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...options.headers },
    credentials: 'same-origin',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const getSession = () => request('/api/auth/me');
export const signIn = (email, password) => request('/api/auth/login', json('POST', { email, password }));
export const signUp = (form) => request('/api/auth/signup', json('POST', form));
export const signOut = () => request('/api/auth/logout', { method: 'POST' });
export const loadWorkspace = () => request('/api/workspace');
export const createRequest = (orgId, form) => request('/api/requests', json('POST', { ...form, orgId }));
export const allocateDonation = (donationId, requestId) => request('/api/matches', json('POST', { donationId, requestId }));
export const advanceDelivery = (allocationId, status, position) => request(`/api/deliveries/${allocationId}`, json('PATCH', {
  status,
  latitude: position?.coords?.latitude ?? null,
  longitude: position?.coords?.longitude ?? null,
}));
export const verifyOrganization = (id, approved) => request(`/api/admin/organizations/${id}`, json('PATCH', { approved }));

export async function createDonation(orgId, form) {
  let photoUrl = null;
  if (form.photo) {
    const blob = await upload(`food/${crypto.randomUUID()}-${form.photo.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`, form.photo, {
      access: 'public', handleUploadUrl: '/api/uploads',
      onUploadProgress: (event) => window.dispatchEvent(new CustomEvent('foodbridge-upload-progress', { detail: event })),
    });
    photoUrl = blob.url;
  }
  return request('/api/donations', json('POST', { ...form, photo: undefined, photoUrl, orgId }));
}

export const photoUrl = async (url) => url || null;
