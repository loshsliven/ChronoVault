(function () {
  var isBg = document.documentElement.lang === 'bg';
  var STR = isBg
    ? {
        chipsChange: [
          'Добави нова функция за сортиране',
          'Подобри изчистването на Android',
          'Добави клавишна комбинация',
          'Подобри експортирането на снимки'
        ],
        chipsBug: [
          'Нещо изглежда счупено на екрана ми',
          'Проблем при сканиране на папка',
          'Дубликати / Подобни снимки не се показват правилно',
          'Проблем с инсталирането на Android APK'
        ],
        titlePhChange: 'напр. Сортиране по най-големи видеа и снимки',
        titlePhBug: 'напр. Снимките не се зареждат след отваряне на папка',
        detailsPhChange: 'Опиши идеята си — как би ти спестила време?',
        detailsPhBug: 'Какво се случи и какво очакваше да се случи? Прикачи скрийншот по-долу, ако можеш!',
        submitChange: '✨ Изпрати предложение',
        submitBug: '🐞 Изпрати сигнал за проблем',
        sending: 'Изпращане…',
        sentOk: 'Благодарим ти! Записано е директно при Крис. Ще го прегледам скоро.',
        errEmpty: 'Моля, опиши идеята или проблема преди изпращане.',
        errNet: 'Неуспешно изпращане. Опитай отново след момент.',
        maxFiles: 'Може да прикачиш до 3 изображения.',
        dlStarted: 'Изтеглянето започна!'
      }
    : {
        chipsChange: [
          'Add a faster cleanup workflow',
          'Improve Android duplicate review',
          'Add a keyboard shortcut / filter',
          'Improve folder export options'
        ],
        chipsBug: [
          'Something looks off on my screen',
          'Folder scan or indexing issue',
          'Duplicates / Similar Shots unexpected behavior',
          'Android APK install or permission issue'
        ],
        titlePhChange: 'e.g. Add a Largest Videos & Files cleanup view',
        titlePhBug: 'e.g. Thumbnails freeze after linking a 5,000-photo folder',
        detailsPhChange: 'Describe your idea — how would this save you time?',
        detailsPhBug: 'What happened vs. what you expected? Drop or paste a screenshot below if you have one!',
        submitChange: '✨ Submit Change Request',
        submitBug: '🐞 Submit Bug Report',
        sending: 'Sending…',
        sentOk: 'Thank you! Sent straight to Chris — I review every submission personally.',
        errEmpty: 'Please describe your idea or bug before submitting.',
        errNet: 'Could not send right now. Please try again in a moment.',
        maxFiles: 'You can attach up to 3 screenshots.',
        dlStarted: 'Your download has started!'
      };

  // --- 1. Interactive Feedback Hub ---
  var mode = 'change';
  var platform = 'Android';
  var attachments = []; // { name, mimeType, dataBase64, previewUrl }

  var form = document.getElementById('cvFeedbackForm');
  var choiceCards = document.querySelectorAll('.fb-choice-card');
  var chipsEl = document.getElementById('fbChips');
  var titleInput = document.getElementById('fbTitle');
  var detailsInput = document.getElementById('fbDetails');
  var contactInput = document.getElementById('fbContact');
  var honeyInput = document.getElementById('fbWebsite');
  var fileInput = document.getElementById('fbFiles');
  var dropzone = document.getElementById('fbDropzone');
  var previewsEl = document.getElementById('fbPreviews');
  var submitBtn = document.getElementById('fbSubmitBtn');
  var statusEl = document.getElementById('fbStatus');
  var guardrailEl = document.getElementById('fbGuardrail');
  var platBtns = document.querySelectorAll('.fb-plat-btn');

  // Auto-detect visitor platform for default pill
  (function detectDefaultPlat() {
    var ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) platform = 'Android';
    else if (/Windows/i.test(ua)) platform = 'Windows';
    else if (/Mac OS|Macintosh/i.test(ua)) platform = 'macOS';
    else if (/Linux/i.test(ua)) platform = 'Linux';
    else platform = 'All';
  })();

  function renderChips() {
    if (!chipsEl) return;
    var list = mode === 'bug' ? STR.chipsBug : STR.chipsChange;
    chipsEl.innerHTML = '';
    list.forEach(function (txt) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'fb-chip';
      b.textContent = '+ ' + txt;
      b.addEventListener('click', function () {
        if (titleInput) {
          titleInput.value = txt;
          titleInput.focus();
        }
      });
      chipsEl.appendChild(b);
    });
  }

  function syncModeUI() {
    choiceCards.forEach(function (c) {
      var active = c.getAttribute('data-fb-mode') === mode;
      c.classList.toggle('active', active);
      c.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (titleInput) titleInput.placeholder = mode === 'bug' ? STR.titlePhBug : STR.titlePhChange;
    if (detailsInput) detailsInput.placeholder = mode === 'bug' ? STR.detailsPhBug : STR.detailsPhChange;
    if (submitBtn) submitBtn.textContent = mode === 'bug' ? STR.submitBug : STR.submitChange;
    if (guardrailEl) guardrailEl.style.display = mode === 'change' ? 'flex' : 'none';
    renderChips();
  }

  function syncPlatUI() {
    platBtns.forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-fb-plat') === platform);
    });
  }

  choiceCards.forEach(function (c) {
    c.addEventListener('click', function () {
      mode = c.getAttribute('data-fb-mode') || 'change';
      syncModeUI();
      if (titleInput) titleInput.focus();
    });
  });

  platBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      platform = b.getAttribute('data-fb-plat') || 'All';
      syncPlatUI();
    });
  });

  function renderPreviews() {
    if (!previewsEl) return;
    previewsEl.innerHTML = '';
    attachments.forEach(function (att, idx) {
      var wrap = document.createElement('div');
      wrap.className = 'fb-thumb';
      var img = document.createElement('img');
      img.src = att.previewUrl;
      img.alt = att.name;
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'fb-thumb-rm';
      rm.textContent = '×';
      rm.setAttribute('aria-label', 'Remove image');
      rm.addEventListener('click', function () {
        attachments.splice(idx, 1);
        renderPreviews();
      });
      wrap.appendChild(img);
      wrap.appendChild(rm);
      previewsEl.appendChild(wrap);
    });
  }

  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var maxDim = 1600;
          var w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            var ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          var outMime = file.type === 'image/png' && file.size < 900000 ? 'image/png' : 'image/jpeg';
          var dataUrl = canvas.toDataURL(outMime, 0.84);
          var base64 = dataUrl.split(',')[1] || '';
          resolve({
            name: (file.name || 'screenshot').replace(/\.[^.]+$/, ''),
            mimeType: outMime,
            dataBase64: base64,
            previewUrl: dataUrl
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function handleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    var incoming = Array.prototype.slice.call(fileList).filter(function (f) {
      return f && f.type && f.type.indexOf('image/') === 0;
    });
    if (attachments.length + incoming.length > 3) {
      if (statusEl) {
        statusEl.className = 'fb-status err';
        statusEl.textContent = STR.maxFiles;
      }
      incoming = incoming.slice(0, Math.max(0, 3 - attachments.length));
    }
    incoming.forEach(function (file) {
      compressImageFile(file).then(function (item) {
        if (attachments.length < 3) {
          attachments.push(item);
          renderPreviews();
        }
      }).catch(function () {});
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', function () {
      handleFiles(fileInput.files);
      fileInput.value = '';
    });
  }

  if (dropzone) {
    ['dragenter', 'dragover'].forEach(function (ev) {
      dropzone.addEventListener(ev, function (e) {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dropzone.addEventListener(ev, function (e) {
        e.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
    });
  }

  // Allow pasting screenshots anywhere inside the feedback section!
  var fbSec = document.getElementById('feedback');
  if (fbSec) {
    fbSec.addEventListener('paste', function (e) {
      var items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      var imgs = [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var f = items[i].getAsFile();
          if (f) imgs.push(f);
        }
      }
      if (imgs.length) handleFiles(imgs);
    });
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var title = (titleInput && titleInput.value || '').trim();
      var details = (detailsInput && detailsInput.value || '').trim();
      if (!title && !details) {
        if (statusEl) {
          statusEl.className = 'fb-status err';
          statusEl.textContent = STR.errEmpty;
        }
        return;
      }
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = STR.sending;
      }
      if (statusEl) {
        statusEl.className = 'fb-status';
        statusEl.textContent = '';
      }

      var verEl = document.querySelector('[data-cv="version-label"]');
      var payload = {
        type: mode,
        title: title,
        details: details,
        platform: platform,
        language: isBg ? 'BG' : 'EN',
        contact: (contactInput && contactInput.value || '').trim(),
        website: (honeyInput && honeyInput.value || '').trim(),
        version: verEl ? verEl.textContent.trim() : 'v2.10.14',
        attachments: attachments.map(function (a) {
          return { name: a.name, mimeType: a.mimeType, dataBase64: a.dataBase64 };
        })
      };

      fetch('/api/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok) {
            if (statusEl) {
              statusEl.className = 'fb-status ok';
              statusEl.textContent = STR.sentOk;
            }
            if (titleInput) titleInput.value = '';
            if (detailsInput) detailsInput.value = '';
            attachments = [];
            renderPreviews();
          } else {
            if (statusEl) {
              statusEl.className = 'fb-status err';
              statusEl.textContent = (d && d.error) || STR.errNet;
            }
          }
        })
        .catch(function () {
          if (statusEl) {
            statusEl.className = 'fb-status err';
            statusEl.textContent = STR.errNet;
          }
        })
        .finally(function () {
          if (submitBtn) submitBtn.disabled = false;
          syncModeUI();
        });
    });
  }

  // Deep-link support: #feedback?type=bug&platform=Android
  (function applyDeepLink() {
    var h = window.location.hash || '';
    var qIdx = h.indexOf('?');
    if (qIdx >= 0) {
      var params = new URLSearchParams(h.slice(qIdx + 1));
      var t = params.get('type');
      var p = params.get('platform');
      if (t === 'bug' || t === 'change') mode = t;
      if (p) platform = p;
    }
  })();

  syncModeUI();
  syncPlatUI();

  // --- 2. Download-Started Peak Gratitude Ko-fi Toast ---
  var coffeeToast = document.getElementById('coffeeToast');
  var coffeeClose = document.getElementById('coffeeToastClose');
  var coffeeTimer = null;

  function showCoffeeToast() {
    if (!coffeeToast) return;
    coffeeToast.classList.add('show');
    if (coffeeTimer) clearTimeout(coffeeTimer);
    coffeeTimer = setTimeout(function () {
      coffeeToast.classList.remove('show');
    }, 18000);
  }

  if (coffeeClose && coffeeToast) {
    coffeeClose.addEventListener('click', function () {
      coffeeToast.classList.remove('show');
    });
  }

  document.querySelectorAll('[data-os-dl], [data-cv="hero-download"]').forEach(function (el) {
    el.addEventListener('click', function () {
      var href = el.getAttribute('href') || '';
      if (href && href !== '#download') {
        setTimeout(showCoffeeToast, 450);
      }
    });
  });

  // --- 3. Changelog expand/collapse ---
  var clMoreBtn = document.getElementById('clToggleMore');
  var clExtra = document.getElementById('clExtraList');
  if (clMoreBtn && clExtra) {
    clMoreBtn.addEventListener('click', function () {
      var open = !clExtra.hidden;
      clExtra.hidden = open;
      clMoreBtn.textContent = open
        ? (isBg ? 'Покажи по-старите версии ↓' : 'Show older releases ↓')
        : (isBg ? 'Скрий по-старите версии ↑' : 'Hide older releases ↑');
    });
  }
})();
