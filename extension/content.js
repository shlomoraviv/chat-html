/* content.js — floating panel inside Google Chat.
   Publishes the pasted HTML to GitHub Pages and drops the link into the composer. */
(function () {
  'use strict';
  if (window.__chatHtmlPanelInstalled) return;
  window.__chatHtmlPanelInstalled = true;

  var state = { busy: false, autoSend: true, lastUrl: '' };

  chrome.storage.sync.get({ autoSend: true }, function (stored) {
    state.autoSend = stored.autoSend !== false;
  });
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === 'sync' && changes.autoSend) state.autoSend = changes.autoSend.newValue !== false;
  });

  var host = document.createElement('div');
  host.setAttribute('data-chat-html-panel', '');
  var root = host.attachShadow({ mode: 'open' });

  root.innerHTML = [
    '<style>',
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.dock{position:fixed;right:20px;bottom:96px;z-index:2147483647;',
    'font-family:"Rubik","Segoe UI",system-ui,-apple-system,Arial,sans-serif;direction:rtl}',
    '.fab{display:flex;align-items:center;gap:8px;padding:10px 15px;border:none;border-radius:999px;',
    'background:linear-gradient(135deg,#5b5bd6,#8b5cf6);color:#fff;font:700 12px/1 inherit;letter-spacing:.08em;',
    'cursor:pointer;box-shadow:0 10px 24px rgba(91,91,214,.45);transition:transform .15s ease,box-shadow .15s ease}',
    '.fab:hover{transform:translateY(-1px);box-shadow:0 14px 30px rgba(91,91,214,.55)}',
    '.fab .dot{width:7px;height:7px;border-radius:50%;background:#a7f3d0;box-shadow:0 0 8px #34d399}',
    '.panel{position:absolute;right:0;bottom:54px;width:392px;max-width:calc(100vw - 40px);',
    'max-height:min(78vh,680px);overflow:auto;display:flex;flex-direction:column;gap:11px;padding:15px;',
    'border-radius:18px;background:#11141c;color:#e9edf7;border:1px solid #273044;',
    'box-shadow:0 24px 60px rgba(0,0,0,.55)}',
    '.panel[hidden]{display:none!important}',
    '.head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}',
    '.head strong{font-size:14px;letter-spacing:.01em}',
    '.head .sub{display:block;margin-top:3px;font-size:11px;color:#8b99b5}',
    '.icon{border:none;background:transparent;color:#8b99b5;font-size:15px;cursor:pointer;padding:2px 4px;border-radius:8px}',
    '.icon:hover{background:#1c2230;color:#e9edf7}',
    '.field{display:flex;flex-direction:column;gap:5px;font-size:11px;color:#93a1bd}',
    '.title,.html{width:100%;border:1px solid #273044;border-radius:11px;background:#0b0e14;color:#dbe6ff;',
    'padding:9px 11px;font-family:inherit;font-size:13px;outline:none}',
    '.title:focus,.html:focus{border-color:#5b5bd6;box-shadow:0 0 0 3px rgba(91,91,214,.18)}',
    '.html{min-height:150px;resize:vertical;direction:ltr;text-align:left;',
    'font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.55}',
    '.row{display:flex;gap:8px}',
    '.btn{border:none;border-radius:11px;padding:11px 14px;font:600 13px/1 inherit;cursor:pointer;transition:opacity .15s ease}',
    '.btn:disabled{opacity:.55;cursor:progress}',
    '.primary{flex:1;background:linear-gradient(135deg,#5b5bd6,#8b5cf6);color:#fff}',
    '.secondary{background:#1b2231;color:#c7d2e8;border:1px solid #2b3549}',
    '.secondary:hover{background:#212a3c}',
    '.status{margin:0;font-size:12px;line-height:1.45;color:#9aa8c4;min-height:16px}',
    '.status.ok{color:#6ee7b7}.status.warn{color:#fbbf24}.status.error{color:#f87171}',
    '.result{display:flex;gap:6px}',
    '.result[hidden]{display:none!important}',
    '.result-url{flex:1;min-width:0;border:1px solid #273044;border-radius:10px;background:#0b0e14;',
    'color:#9fb4dd;padding:8px 10px;font-size:11px;direction:ltr;text-align:left}',
    '.hint{margin:0;font-size:10.5px;color:#657291;line-height:1.5}',
    '.link{color:#a5b4fc;text-decoration:none}',
    '</style>',
    '<div class="dock">',
    '  <button class="fab" type="button" title="שליחת HTML לצ׳אט"><span class="dot"></span>HTML</button>',
    '  <section class="panel" hidden aria-label="שליחת HTML לצ׳אט">',
    '    <div class="head">',
    '      <div><strong>HTML לצ׳אט</strong><span class="sub">פרסום בגיטהאב + קישור בצ׳אט</span></div>',
    '      <div><button class="icon settings" type="button" title="הגדרות">&#9881;</button>',
    '      <button class="icon close" type="button" title="סגור">&#10005;</button></div>',
    '    </div>',
    '    <label class="field"><span>כותרת (אופציונלי)</span>',
    '      <input class="title" type="text" placeholder="למשל: לוח סטטוס הצוות" /></label>',
    '    <label class="field"><span>קוד HTML</span>',
    '      <textarea class="html" dir="ltr" spellcheck="false" placeholder="&lt;div&gt;...&lt;/div&gt;"></textarea></label>',
    '    <div class="row">',
    '      <button class="btn primary send" type="button">פרסם ושלח</button>',
    '      <button class="btn secondary copy" type="button">פרסם והעתק</button>',
    '    </div>',
    '    <p class="status" role="status"></p>',
    '    <div class="result" hidden>',
    '      <input class="result-url" type="text" readonly />',
    '      <button class="btn secondary copy-result" type="button" title="העתק קישור">העתק</button>',
    '    </div>',
    '    <p class="hint">&#8984;/Ctrl + Enter לפרסום ושליחה. הדף מתפרסם בגיטהאב — לא נשמר עותק במחשב.</p>',
    '  </section>',
    '</div>'
  ].join('\n');

  var ui = {
    fab: root.querySelector('.fab'),
    panel: root.querySelector('.panel'),
    close: root.querySelector('.close'),
    settings: root.querySelector('.settings'),
    title: root.querySelector('.title'),
    html: root.querySelector('.html'),
    send: root.querySelector('.send'),
    copy: root.querySelector('.copy'),
    status: root.querySelector('.status'),
    result: root.querySelector('.result'),
    resultUrl: root.querySelector('.result-url'),
    copyResult: root.querySelector('.copy-result')
  };

  function mount() {
    if (document.documentElement && !host.isConnected) document.documentElement.appendChild(host);
  }
  mount();
  new MutationObserver(mount).observe(document.documentElement, { childList: true });

  function setStatus(text, kind) {
    ui.status.textContent = text || '';
    ui.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function setBusy(busy) {
    state.busy = busy;
    ui.send.disabled = busy;
    ui.copy.disabled = busy;
  }

  function togglePanel(open) {
    ui.panel.hidden = !open;
    if (open) ui.html.focus();
  }

  function sendToBackground(message) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.runtime.sendMessage(message, function (response) {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function isVisible(element) {
    var rect = element.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 12) return false;
    var style = getComputedStyle(element);
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }

  /** Chat's composer is the lowest, widest editable box on the page. */
  function findComposer() {
    var nodes = Array.prototype.slice.call(
      document.querySelectorAll('[contenteditable="true"],[role="textbox"],textarea')
    );
    var scored = nodes.filter(isVisible).map(function (element) {
      var label = [
        element.getAttribute('aria-label'),
        element.getAttribute('data-placeholder'),
        element.getAttribute('placeholder')
      ]
        .join(' ')
        .toLowerCase();
      var rect = element.getBoundingClientRect();
      var score = 0;
      if (/message|הודעה|שלח|chat/.test(label)) score += 1000;
      if (element.getAttribute('role') === 'textbox') score += 200;
      if (element.isContentEditable) score += 100;
      score += Math.min(rect.bottom, 4000) / 1000;
      score += Math.min(rect.width, 1600) / 1000;
      return { element: element, score: score };
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.length ? scored[0].element : null;
  }

  function insertIntoComposer(text) {
    var composer = findComposer();
    if (!composer) {
      return { ok: false, error: 'לא נמצאה תיבת ההודעה של הצ׳אט — הקישור מוכן להעתקה למטה.' };
    }
    composer.focus();
    var tag = composer.tagName;

    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      var current = composer.value || '';
      composer.value = current ? current.replace(/\s*$/, '') + ' ' + text : text;
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true };
    }

    var selection = window.getSelection();
    var range = document.createRange();
    range.selectNodeContents(composer);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);

    var executed = false;
    try {
      executed = document.execCommand('insertText', false, text);
    } catch (error) {
      executed = false;
    }
    var inserted = (composer.innerText || composer.textContent || '').indexOf(text) !== -1;
    if (!inserted) {
      return {
        ok: false,
        error: 'הקישור לא הוכנס אוטומטית — העתק אותו מהשדה למטה והדבק בהודעה.'
      };
    }
    void executed;
    return { ok: true };
  }

  function clickSend() {
    var buttons = Array.prototype.slice
      .call(document.querySelectorAll('button,[role="button"]'))
      .filter(isVisible);
    var target = buttons.filter(function (button) {
      var label = [
        button.getAttribute('aria-label'),
        button.getAttribute('data-tooltip'),
        button.getAttribute('title')
      ]
        .join(' ')
        .toLowerCase();
      return /send|שלח|שליחה/.test(label);
    });
    if (!target.length) return false;
    target[0].click();
    return true;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return false; }
      );
    }
    return Promise.resolve(false);
  }

  function showResult(url) {
    state.lastUrl = url;
    ui.resultUrl.value = url;
    ui.result.hidden = false;
  }

  function publishNote(response) {
    var note = 'הדף פורסם.';
    if (!response.live) note += ' גיטהאב בונה את האתר — הקישור יהיה זמין תוך פחות מדקה.';
    var pages = response.pages || {};
    if (pages.status === 'mismatch') {
      note += ' שים לב: האתר במאגר מוגדר לשרת את ' + pages.source + ' ולא את שורש הענף.';
    } else if (pages.status === 'no-permission') {
      note += ' לא הייתה הרשאה להפעיל Pages — הפעל אותו ידנית בהגדרות המאגר.';
    } else if (pages.status === 'failed' && pages.error) {
      note += ' הפעלת Pages נכשלה: ' + pages.error;
    }
    return note;
  }

  async function publish(mode) {
    if (state.busy) return;
    var html = ui.html.value.trim();
    if (!html) {
      setStatus('הדבק קוד HTML קודם.', 'error');
      ui.html.focus();
      return;
    }

    setBusy(true);
    setStatus('מפרסם בגיטהאב…');
    try {
      var response = await sendToBackground({
        type: 'publish',
        html: html,
        title: ui.title.value.trim()
      });

      if (!response || !response.ok) {
        setStatus((response && response.error) || 'הפרסום נכשל.', 'error');
        return;
      }

      showResult(response.url);
      var note = publishNote(response);

      if (mode === 'copy') {
        var copied = await copyText(response.url);
        setStatus(note + (copied ? ' הקישור הועתק.' : ' הקישור מוכן בשדה למטה.'), 'ok');
        return;
      }

      var inserted = insertIntoComposer(response.url);
      if (!inserted.ok) {
        setStatus(note + ' ' + inserted.error, 'warn');
        return;
      }

      if (state.autoSend) {
        var sent = clickSend();
        setStatus(note + (sent ? ' ההודעה נשלחה.' : ' הקישור הוכנס לתיבה — לחץ שלח.'), sent ? 'ok' : 'warn');
      } else {
        setStatus(note + ' הקישור הוכנס לתיבה.', 'ok');
      }
    } catch (error) {
      setStatus((error && error.message) || 'שגיאה לא צפויה.', 'error');
    } finally {
      setBusy(false);
    }
  }

  ui.fab.addEventListener('click', function () {
    togglePanel(ui.panel.hidden);
  });
  ui.close.addEventListener('click', function () {
    togglePanel(false);
  });
  ui.settings.addEventListener('click', function () {
    sendToBackground({ type: 'openOptions' }).catch(function () {});
  });
  ui.send.addEventListener('click', function () {
    publish('send');
  });
  ui.copy.addEventListener('click', function () {
    publish('copy');
  });
  ui.copyResult.addEventListener('click', function () {
    copyText(ui.resultUrl.value).then(function (copied) {
      if (copied) setStatus('הקישור הועתק.', 'ok');
      else ui.resultUrl.select();
    });
  });
  ui.html.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      publish('send');
    }
  });

  // Google Chat re-renders the composer constantly; the panel lives outside that tree.
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !ui.panel.hidden) togglePanel(false);
  });
})();
