export function send(res, status, body) {
  res.status(status);
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
}

export function fail(res, error) {
  const status = Number(error?.status) || 500;
  if (status >= 500) console.error('FoodBridge API error:', error);
  send(res, status, { error: status >= 500 ? 'The server could not complete this request.' : error.message });
}

export function method(req, res, expected) {
  if (req.method !== expected) {
    res.setHeader('Allow', expected);
    send(res, 405, { error: 'Method not allowed.' });
    return false;
  }
  return true;
}

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function text(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

export function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}
