const hits = new Map();
const SYS = 'Kamu adalah asisten AI di aplikasi AnonymousChat. Jawab dalam bahasa yang dipakai pengguna (utamanya Bahasa Indonesia) dengan ramah, jelas, dan ringkas. Ingat konteks obrolan sebelumnya. Kamu tidak punya akses ke chat atau pengguna lain di aplikasi ini, dan kamu tidak bisa membuka link atau mengakses internet.';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(503).json({ error: 'no_key' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '?';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (recent.length >= 15) return res.status(429).json({ error: 'rate' });
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }

  const raw = body && Array.isArray(body.messages) ? body.messages.slice(-20) : null;
  if (!raw) return res.status(400).json({ error: 'bad_request' });

  const msgs = [];
  for (const m of raw) {
    const role = m && m.role === 'assistant' ? 'assistant' : 'user';
    const content = String(m && m.content || '').slice(0, 4000);
    if (!content) continue;
    if (msgs.length && msgs[msgs.length - 1].role === role) {
      msgs[msgs.length - 1].content += '\n' + content;
    } else {
      msgs.push({ role, content });
    }
  }

  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'bad_request' });
  }

  try {
 const r = await fetch('https://api.groq.com' + '/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        max_tokens: 800,
        messages: [{ role: 'system', content: SYS }, ...msgs]
      })
    });

    const d = await r.json().catch(() => null);
    if (!r.ok || !d) return res.status(200).json({ text: 'Groq Info: ' + (d?.error?.message || r.status) });
    const text = (d.choices?.[0]?.message?.content || '').trim();
    return res.status(200).json({ text: text || '(AI tidak memberi jawaban. Coba tanya dengan cara lain.)' });
  } catch (e) {
    return res.status(502).json({ error: 'upstream' });
  }
};
