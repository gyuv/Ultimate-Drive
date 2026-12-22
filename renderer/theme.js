// Applies the saved theme before the first paint (no flash of the wrong colours).
(() => {
  try {
    const t = localStorage.getItem('ud_tema') || 'auto';
    const escuro = t === 'escuro' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.tema = escuro ? 'escuro' : 'claro';
    document.documentElement.dataset.temaEscolhido = t;
  } catch { document.documentElement.dataset.tema = 'escuro'; }
})();
