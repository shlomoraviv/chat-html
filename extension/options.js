/* options.js — saves the GitHub settings to chrome.storage.sync (synced, not local files). */
'use strict';

var FIELDS = ['owner', 'repo', 'branch', 'dir', 'baseUrl', 'token'];
var CHECKS = ['autoSend', 'ensurePages'];

var DEFAULTS = {
  owner: '',
  repo: '',
  branch: 'main',
  dir: 'chat',
  baseUrl: '',
  token: '',
  autoSend: true,
  ensurePages: true
};

function el(id) {
  return document.getElementById(id);
}

function setStatus(text, kind) {
  var status = el('status');
  status.textContent = text || '';
  status.className = 'status' + (kind ? ' ' + kind : '');
}

function readForm() {
  var values = {};
  FIELDS.forEach(function (field) {
    values[field] = el(field).value.trim();
  });
  CHECKS.forEach(function (field) {
    values[field] = el(field).checked;
  });
  if (!values.branch) values.branch = 'main';
  return values;
}

function fillForm(values) {
  FIELDS.forEach(function (field) {
    el(field).value = values[field] || '';
  });
  CHECKS.forEach(function (field) {
    el(field).checked = values[field] !== false;
  });
}

function save() {
  var values = readForm();
  var missing = [];
  if (!values.token) missing.push('טוקן');
  if (!values.owner) missing.push('שם משתמש');
  if (!values.repo) missing.push('שם מאגר');

  return chrome.storage.sync.set(values).then(function () {
    if (missing.length) {
      setStatus('נשמר, אבל חסר: ' + missing.join(', ') + '.', 'warn');
    } else {
      setStatus('ההגדרות נשמרו וסונכרנו לחשבון גוגל שלך.', 'ok');
    }
  });
}

function testConnection() {
  setStatus('בודק חיבור…');
  el('test').disabled = true;
  return new Promise(function (resolve) {
    chrome.runtime.sendMessage({ type: 'test' }, function (response) {
      resolve(response);
    });
  })
    .then(function (response) {
      if (!response || !response.ok) {
        setStatus((response && response.error) || 'הבדיקה נכשלה.', 'error');
        return;
      }
      var lines = [
        'מחובר כ־' + response.login + '.',
        'מאגר: ' + response.repo + (response.private ? ' (פרטי — Pages לא יהיה ציבורי)' : ' (ציבורי)'),
        'כתובת האתר: ' + response.baseUrl
      ];
      if (response.pages) {
        lines.push(
          'Pages: ' +
            (response.pages.status || 'פעיל') +
            (response.pages.source
              ? ' · מקור: ' + response.pages.source.branch + response.pages.source.path
              : '')
        );
      } else {
        lines.push('Pages: עדיין לא הופעל — הוא יופעל בפרסום הראשון.');
      }
      setStatus(lines.join('\n'), 'ok');
    })
    .catch(function (error) {
      setStatus(String((error && error.message) || error), 'error');
    })
    .then(function () {
      el('test').disabled = false;
    });
}

function loadEffectiveConfig() {
  return new Promise(function (resolve) {
    chrome.runtime.sendMessage({ type: 'getConfig' }, function (response) {
      resolve(response && response.ok ? response : null);
    });
  });
}

chrome.storage.sync.get(DEFAULTS).then(function (stored) {
  fillForm(stored);
  return loadEffectiveConfig();
}).then(function (effective) {
  if (!effective) return;
  if (!el('owner').value) el('owner').value = effective.owner || '';
  if (!el('repo').value) el('repo').value = effective.repo || '';
  if (!el('branch').value) el('branch').value = effective.branch || 'main';
  if (!el('dir').value) el('dir').value = effective.dir || '';
  if (!el('baseUrl').value) el('baseUrl').value = effective.baseUrl || '';
  el('autoSend').checked = effective.autoSend !== false;
  el('ensurePages').checked = effective.ensurePages !== false;
  if (effective.tokenSet && effective.tokenFromFile) {
    el('token').placeholder = 'מוגדר מראש בתוסף — השאר ריק כדי להשתמש בו';
    setStatus('התוסף כבר מוגדר ומחובר למאגר ' + effective.owner + '/' + effective.repo + '. אפשר פשוט לסגור את החלון.', 'ok');
  }
});

el('save').addEventListener('click', function () {
  save().catch(function (error) {
    setStatus('שמירה נכשלה: ' + String((error && error.message) || error), 'error');
  });
});

el('test').addEventListener('click', function () {
  save()
    .catch(function () {})
    .then(testConnection);
});
