// Admins type in the total ad spend for a day (optionally split Meta / Google).
// Stored in the app's own store (Upstash Redis), never in the live Google Sheet.
const { getEmail, callScript, clearCookie, storeReady, redis, readSpend, SPEND_KEY } = require('./_lib');
const money = v => {
  if (v === '' || v == null) return null;
  const n = Math.round(Number(v) * 100) / 100;
  return isFinite(n) && n >= 0 && n < 1e9 ? n : NaN;
};
module.exports = async (req, res) => {
  const email = getEmail(req);
  if (!email) return res.status(401).json({ error: 'login' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!storeReady()) return res.status(503).json({ error: 'no_store' });
  try {
    // only admins: the Apps Script already answers "not_admin" for anyone else asking for the user list
    const who = await callScript({ api: 'listusers', email });
    if (who && who.error === 'forbidden') { res.setHeader('Set-Cookie', clearCookie); return res.status(401).json({ error: 'forbidden' }); }
    if (!who || who.error) return res.status(403).json({ error: 'not_admin' });

    const b = req.body || {}, date = String(b.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00Z'))) return res.status(400).json({ error: 'bad_date' });
    if (b.remove) await redis(['HDEL', SPEND_KEY, date]);
    else {
      let total = money(b.total), meta = money(b.meta), google = money(b.google);
      if ([total, meta, google].some(Number.isNaN)) return res.status(400).json({ error: 'bad_amount' });
      if (total === null) {
        if (meta === null && google === null) return res.status(400).json({ error: 'bad_amount' });
        total = (meta || 0) + (google || 0);
      }
      const v = { total };
      if (meta !== null) v.meta = meta;
      if (google !== null) v.google = google;
      v.by = email; v.at = new Date().toISOString();
      await redis(['HSET', SPEND_KEY, date, JSON.stringify(v)]);
    }
    res.status(200).json({ ok: true, spend: await readSpend() });
  } catch (e) { res.status(502).json({ error: e.message }); }
};
