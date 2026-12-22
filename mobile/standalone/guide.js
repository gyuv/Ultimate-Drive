(() => {
  const style = document.createElement('style');
  style.textContent = `
    .ud-guide-btn {
      position: fixed; right: 16px; bottom: max(16px, env(safe-area-inset-bottom)); z-index: 900;
      background: var(--accent); color: var(--accent-ink); font-weight: 700;
      border: none; border-radius: 999px; padding: 12px 18px; font-size: 14px; cursor: pointer;
      box-shadow: 0 10px 28px -8px rgba(140,190,30,.6); display: flex; align-items: center; gap: 6px;
    }
    body:not(.deslogado) .ud-guide-btn { display: none; }
    .ud-guide-backdrop {
      position: fixed; inset: 0; z-index: 950; background: var(--scrim);
      display: none; align-items: flex-end; justify-content: center; padding: 12px;
    }
    .ud-guide-backdrop.open { display: flex; }
    @media (min-width: 640px) { .ud-guide-backdrop { align-items: center; } }
    .ud-guide-card {
      width: 100%; max-width: 560px; max-height: 86vh; overflow-y: auto;
      background: var(--surface-2); border: 1px solid var(--line-2); border-radius: 18px; padding: 18px;
      color: var(--text); box-shadow: var(--shadow-pop);
    }
    .ud-guide-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .ud-guide-head h2 { margin: 0; font-size: 18px; }
    .ud-guide-close {
      background: var(--surface-3); color: var(--text); border: 1px solid var(--line-2); border-radius: 10px;
      padding: 8px 14px; font-size: 14px; cursor: pointer; min-height: 40px;
    }
    .ud-guide-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
    .ud-gtab {
      flex: 1 1 auto; min-height: 42px; padding: 8px 12px; border-radius: 10px;
      background: var(--surface); color: var(--text-2); border: 1px solid var(--line); font-size: 13px;
      font-weight: 600; cursor: pointer; text-align: center;
    }
    .ud-gtab.active { background: var(--accent-soft); color: var(--accent-text); border-color: var(--accent); }
    .ud-gpanel { display: none; font-size: 14px; line-height: 1.55; color: var(--text-2); }
    .ud-gpanel.active { display: block; }
    .ud-gpanel ol { padding-left: 20px; margin: 8px 0 14px; }
    .ud-gpanel li { margin-bottom: 8px; }
    .ud-glink {
      display: block; text-align: center; text-decoration: none; font-weight: 700;
      background: var(--surface-3); color: var(--accent-text); border: 1px solid var(--line-2); border-radius: 12px;
      padding: 12px 14px; margin: 10px 0; font-size: 14px;
    }
    .ud-glink.primary { background: var(--accent); color: var(--accent-ink); border: none; }
  `;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.className = 'ud-guide-btn';
  btn.type = 'button';
  btn.textContent = '📖 Setup Guide';

  const modal = document.createElement('div');
  modal.className = 'ud-guide-backdrop';
  modal.innerHTML = `
    <div class="ud-guide-card" role="dialog" aria-label="Ultimate Drive Setup Guide">
      <div class="ud-guide-head">
        <h2>Ultimate Drive Guide</h2>
        <button type="button" class="ud-guide-close" id="udGuideClose">Done</button>
      </div>
      <div class="ud-guide-tabs">
        <button type="button" class="ud-gtab active" data-tab="key">1. API Key</button>
        <button type="button" class="ud-gtab" data-tab="ios">iPhone / iPad</button>
        <button type="button" class="ud-gtab" data-tab="android">Android &amp; TV</button>
        <button type="button" class="ud-gtab" data-tab="desktop">Desktop</button>
      </div>
      <div class="ud-gpanel active" data-panel="key">
        <p>Sign in with your own free Telegram app key (stored only on this device):</p>
        <ol>
          <li>Tap the button below and sign in with your Telegram phone number.</li>
          <li>Open <b>API development tools</b> and create an app (any name/short name).</li>
          <li>Copy <b>App api_id</b> and <b>App api_hash</b>, then paste them here.</li>
          <li>Sign in with <b>Phone</b> (recommended on mobile) or <b>QR Code</b>.</li>
        </ol>
        <a class="ud-glink primary" href="https://my.telegram.org" target="_blank" rel="noopener">Open my.telegram.org ↗</a>
      </div>
      <div class="ud-gpanel" data-panel="ios">
        <p>Install as a standalone app on iPhone or iPad (works on 4G/5G &amp; any Wi-Fi, no laptop needed):</p>
        <ol>
          <li>Open this site in <b>Safari</b>.</li>
          <li>Tap the <b>Share</b> button (square with up arrow).</li>
          <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
          <li>Launch <b>Ultimate Drive</b> from your Home Screen.</li>
        </ol>
        <a class="ud-glink" href="https://github.com/gyuv/Ultimate-Drive/releases/latest" target="_blank" rel="noopener">Download Unsigned iOS IPA (AltStore / Sideloadly) ↗</a>
      </div>
      <div class="ud-gpanel" data-panel="android">
        <p>Use on Android Phones, Tablets, and Android TV:</p>
        <ol>
          <li>Download the universal APK (supports touch &amp; Android TV remote D-pad).</li>
          <li>Open the downloaded APK and allow <b>Install unknown apps</b> if prompted.</li>
          <li>Or use this web app directly in Chrome → <b>Install app</b>.</li>
        </ol>
        <a class="ud-glink primary" href="https://github.com/gyuv/Ultimate-Drive/releases/latest/download/UltimateDrive-android-phone-tv.apk" target="_blank" rel="noopener">Download Android &amp; TV APK ↗</a>
      </div>
      <div class="ud-gpanel" data-panel="desktop">
        <p>Mount Telegram as a drive on Windows, macOS (with FUSE-T), and Linux:</p>
        <ol>
          <li>Download the installer for your OS from GitHub Releases.</li>
          <li>All devices signed into the same Telegram account share the same <b>Ultimate Drive</b> channel automatically.</li>
        </ol>
        <a class="ud-glink primary" href="https://github.com/gyuv/Ultimate-Drive/releases/latest" target="_blank" rel="noopener">Open All Downloads (GitHub Releases) ↗</a>
      </div>
    </div>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(modal);

  btn.onclick = () => modal.classList.add('open');
  modal.querySelector('#udGuideClose').onclick = () => modal.classList.remove('open');
  modal.onclick = (e) => { if (e.target === modal) modal.classList.remove('open'); };
  modal.querySelectorAll('.ud-gtab').forEach((t) => {
    t.onclick = () => {
      const id = t.dataset.tab;
      modal.querySelectorAll('.ud-gtab').forEach((x) => x.classList.toggle('active', x === t));
      modal.querySelectorAll('.ud-gpanel').forEach((p) => p.classList.toggle('active', p.dataset.panel === id));
    };
  });
})();
