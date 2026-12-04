const hits = new Map();
const SYS = 'Kamu adalah asisten AI di aplikasi AnonymousChat. Jawab dalam bahasa yang dipakai pengguna (utamanya Bahasa Indonesia) dengan ramah, jelas, dan ringkas. Ingat konteks obrolan sebelumnya. Kamu tidak punya akses ke chat atau pengguna lain di aplikasi ini, dan kamu tidak bisa membuka link atau mengakses internet.';
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) { res.status(503).json({ error: 'no_key' }); return; }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '?';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (recent.length >= 15) { res.status(429).json({ error: 'rate' }); return; }
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  const raw = body && Array.isArray(body.messages) ? body.messages.slice(-20) : null;
  if (!raw) { res.status(400).json({ error: 'bad_request' }); return; }
  const msgs = [];
  for (const m of raw) {
    const role = m && m.role === 'assistant' ? 'assistant' : 'user';
    const content = String((m && m.content) || '').slice(0, 4000);
    if (!content) continue;
    if (msgs.length && msgs[msgs.length - 1].role === role) msgs[msgs.length - 1].content += '\n' + content;
    else msgs.push({ role, content });
  }
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') { res.status(400).json({ error: 'bad_request' }); return; }
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: 800, system: SYS, messages: msgs })
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) { res.status(502).json({ error: 'upstream', status: r.status }); return; }
    const text = (d.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
    res.status(200).json({ text: text || '(AI tidak memberi jawaban. Coba tanya dengan cara lain.)' });
  } catch (e) {
    res.status(502).json({ error: 'upstream' });
  }
};
