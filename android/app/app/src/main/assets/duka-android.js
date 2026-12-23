(() => {
  if (window.top !== window || !window.DukaAndroid) return;
  const host = window.DukaAndroid;
  let last = '';
  window.webkit = {
    messageHandlers: {
      dukaShell: {
        postMessage(state) {
          if (state.glass) return;
          last = JSON.stringify(state);
          host.post(last);
        },
      },
    },
  };
  window.dukaResend = () => { if (last) host.post(last); };

  const withRoot = (run) => {
    if (document.documentElement) { run(document.documentElement); return; }
    const wait = new MutationObserver(() => {
      if (!document.documentElement) return;
      wait.disconnect();
      run(document.documentElement);
    });
    wait.observe(document, { childList: true });
  };
  const sides = ['top', 'right', 'bottom', 'left'];
  window.dukaInsets = (text) => withRoot((root) => {
    text.split(',').forEach((value, i) => root.style.setProperty(`--safe-area-inset-${sides[i]}`, `${value}px`));
  });
  window.dukaInsets(host.insets());

  const panes = [];
  window.dukaBars = (bars) => {
    if (!document.body) return;
    while (panes.length < bars.length) {
      const pane = document.createElement('div');
      pane.className = 'android-pane';
      pane.setAttribute('aria-hidden', 'true');
      document.body.append(pane);
      panes.push(pane);
    }
    panes.forEach((pane, i) => {
      const bar = bars[i];
      pane.style.display = bar ? 'block' : 'none';
      if (!bar) return;
      const [x, y, w, h] = bar;
      Object.assign(pane.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    });
  };

  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
      .android-pane { position: fixed; z-index: 36; border-radius: 999px; pointer-events: none; contain: strict; background: rgb(255 255 255 / 0.66); border: 1px solid rgb(255 255 255 / 0.7); box-shadow: 0 6px 22px rgb(0 0 0 / 0.14); -webkit-backdrop-filter: blur(16px) saturate(1.7); backdrop-filter: blur(16px) saturate(1.7); }
      html[data-theme='dark'] .android-pane { background: rgb(38 38 41 / 0.62); border-color: rgb(255 255 255 / 0.14); box-shadow: 0 6px 22px rgb(0 0 0 / 0.4); }
    `;
    document.head.append(style);
    host.barsReset();
  });

  window.dukaBack = (noTabs) => {
    const modals = document.querySelectorAll('[aria-modal="true"]');
    if (modals.length) {
      const target = document.activeElement && modals[modals.length - 1].contains(document.activeElement) ? document.activeElement : document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }
    if (noTabs && window.history.state && window.history.state.idx > 0) {
      window.history.back();
      return true;
    }
    return false;
  };

  const read = (file) => new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] || '');
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(file);
  });
  const define = (name, value) => Object.defineProperty(navigator, name, { configurable: true, value });
  define('canShare', (data) => !data || !data.files || data.files.length === 1);
  define('share', async (data) => {
    if (data.files && data.files.length) {
      const file = data.files[0];
      host.shareFile(file.name || 'duka', file.type || 'application/octet-stream', await read(file));
      return;
    }
    host.share(data.title || '', [data.text, data.url].filter(Boolean).join('\n'));
  });
})();
