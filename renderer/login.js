document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const erro = document.getElementById('erro');
  erro.classList.add('oculto');
  try {
    const r = await fetch('/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: document.getElementById('user').value, password: document.getElementById('password').value }) });
    const j = await r.json();
    if (j.ok) { location.href = '/'; return; }
    erro.textContent = j.error || 'Could not sign in.';
  } catch { erro.textContent = 'No connection to the server.'; }
  erro.classList.remove('oculto');
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
