// Express backend to serve static UI and proxy n8n workflow calls
// Requires Node.js 18+ for global fetch

const express = require('express');

const app = express();
const port = process.env.PORT || 3000;
const DEFAULT_WEBHOOK_URL = "https://learnn8nwithamit.app.n8n.cloud/webhook/REDACTED";

// Serve static files (this directory)
app.use(express.static('.'));

// Start workflow: proxies to initial n8n webhook
app.post('/api/start-workflow', express.json(), async (req, res) => {
  // Allow override via body.webhookUrl or query ?url= or header
  const override = req.query.url || req.body?.webhookUrl || req.headers['x-n8n-webhook'];
  const primaryUrl = (override || process.env.N8N_WEBHOOK_URL || DEFAULT_WEBHOOK_URL || '').toString();
  if (!primaryUrl) return res.status(500).json({ error: 'Webhook URL not configured' });

  const tryFetch = async (url) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const ct = r.headers.get('content-type') || '';
    const payload = ct.includes('application/json')
      ? await r.json().catch(async () => ({ raw: await r.text() }))
      : { raw: await r.text() };
    return { r, payload };
  };

  try {
    // First attempt with provided URL
    let { r, payload } = await tryFetch(primaryUrl);

    // If test URL fails, try production URL automatically
    if (!r.ok && primaryUrl.includes('/webhook-test/')) {
      const alt = primaryUrl.replace('/webhook-test/', '/webhook/');
      ({ r, payload } = await tryFetch(alt));
      if (r.ok) payload.__usedAlternate = alt;
    }

    if (!r.ok) {
      return res.status(r.status).json({ error: 'Upstream webhook error', status: r.status, body: payload });
    }

    const resumeUrl = payload?.resumeUrl;
    if (!resumeUrl) {
      return res.status(502).json({ error: 'Missing resumeUrl in upstream response', body: payload });
    }

    return res.json({ resumeUrl, ...(payload.__usedAlternate ? { usedUrl: payload.__usedAlternate } : {}) });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

// Resume workflow with user input: stream body directly to n8n
app.post('/api/resume-workflow', async (req, res) => {
  const resumeUrl = req.query.resumeUrl;
  if (!resumeUrl) {
    return res.status(400).json({ error: 'Missing resumeUrl query parameter' });
  }
  try {
    const headers = {
      'Content-Type': req.headers['content-type'] || 'application/octet-stream'
    };
    if (req.headers['content-length']) headers['Content-Length'] = req.headers['content-length'];

    const upstream = await fetch(resumeUrl, {
      method: 'POST',
      body: req,               // stream the original request
      duplex: 'half',          // required for Node.js streaming
      headers
    });

    // Mirror status and content type; forward body as-is (as text)
    res.status(upstream.status);
    const ct = upstream.headers.get('content-type');
    if (ct) res.setHeader('content-type', ct);
    const text = await upstream.text();
    res.send(text);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.listen(port, () => {
  console.log(`App listening at http://localhost:${port}`);
});
