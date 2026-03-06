(() => {
  // third.js — видео-движок + текст для 3-й секции (story).
  // API для second.js:
  // window.TALSStory.enter()
  // window.TALSStory.leave()
  // window.TALSStory.step(+1 / -1)
  // window.TALSStory.canGoBack()

  const story = document.querySelector(".story");
  if (!story) return;

  // =========================
  // TEXT (type / erase)
  // =========================
  const hDefault = story.querySelector(".text__default");
  const hVzlet = story.querySelector(".text__vzlet"); // может быть удалён из HTML

  const DEFAULT_HTML = hDefault ? hDefault.innerHTML.trim() : "";
  // если .text__vzlet удалят — берём текст из константы
  const VZLET_FALLBACK_HTML = `<span class="stroke">A new chapter begins</span><br /><span class="color">not in books, but forever<br />on the blockchain</span>`;
  const VZLET_HTML =
    hVzlet && hVzlet.innerHTML.trim()
      ? hVzlet.innerHTML.trim()
      : VZLET_FALLBACK_HTML;

  // 1) Изначально показываем только default
  if (hVzlet) hVzlet.style.display = "none";
  if (hDefault) hDefault.style.display = "";

  function tokenizeHTML(html) {
    // делим на теги и текст
    // (теги вставляем сразу, текст печатаем/стираем по символам)
    return String(html)
      .split(/(<[^>]+>)/g)
      .filter(Boolean);
  }

  function totalTextChars(tokens) {
    let n = 0;
    for (const t of tokens) {
      if (t.startsWith("<")) continue;
      n += t.length;
    }
    return n;
  }

  function renderTokens(tokens, visibleChars) {
    let left = Math.max(0, visibleChars | 0);
    let out = "";
    for (const t of tokens) {
      if (t.startsWith("<")) {
        out += t;
        continue;
      }
      if (left <= 0) continue;
      out += t.slice(0, left);
      left -= t.length;
    }
    return out;
  }

  const TextFX = (() => {
    if (!hDefault) return null;

    let currentTokens = tokenizeHTML(DEFAULT_HTML);
    let currentLen = totalTextChars(currentTokens);
    let currentVisible = currentLen;

    // на старте НЕ трогаем контент (он нужен в HTML, но story скрыт),
    // а при enter() будем печатать заново.
    let animId = 0;

    const TYPE_MS = 18; // скорость набора (мс на символ)
    const ERASE_MS = 10; // скорость стирания

    function setHTMLByVisible(visible) {
      hDefault.innerHTML = renderTokens(currentTokens, visible);
    }

    async function animateVisible(from, to, msPerChar) {
      const myId = ++animId;
      let v = from;
      const dir = to >= from ? 1 : -1;

      const step = () => new Promise((r) => setTimeout(r, msPerChar));

      while (true) {
        if (myId !== animId) return; // отмена
        if (v === to) break;

        v += dir;
        setHTMLByVisible(v);

        await step();
      }
      currentVisible = to;
    }

    async function eraseAll() {
      await animateVisible(currentVisible, 0, ERASE_MS);
    }

    async function typeToFull() {
      const full = totalTextChars(currentTokens);
      await animateVisible(currentVisible, full, TYPE_MS);
    }

    async function swapTo(html) {
      const nextTokens = tokenizeHTML(html);
      const nextLen = totalTextChars(nextTokens);

      // если уже тот же текст и он показан — ничего не делаем
      if (
        renderTokens(currentTokens, currentLen) ===
          renderTokens(nextTokens, nextLen) &&
        currentVisible === currentLen
      ) {
        return;
      }

      // стираем текущий
      await eraseAll();

      // меняем цель и печатаем
      currentTokens = nextTokens;
      currentLen = nextLen;
      currentVisible = 0;
      setHTMLByVisible(0);
      await typeToFull();
    }

    async function showDefaultTyped() {
      // печать default при входе в story
      currentTokens = tokenizeHTML(DEFAULT_HTML);
      currentLen = totalTextChars(currentTokens);
      currentVisible = 0;
      setHTMLByVisible(0);
      await typeToFull();
    }

    return {
      enterDefault: showDefaultTyped,
      toDefault: () => swapTo(DEFAULT_HTML),
      toVzlet: () => swapTo(VZLET_HTML),
      cancel: () => {
        animId++;
      },
    };
  })();

  // =========================
  // VIDEO ENGINE
  // =========================
  const vSidit = story.querySelector(".story__sidit");
  const vVzlet = story.querySelector(".story__vzlet");
  const vRev = story.querySelector(".story__vzlet-reverse");
  const vVzletel = story.querySelector(".story__vzletel");
  if (!vSidit || !vVzlet || !vRev || !vVzletel) return;

  const all = [vSidit, vVzlet, vRev, vVzletel];

  // ---- helpers ----
  function safePlay(v) {
    const p = v.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  }
  function safePause(v) {
    try {
      v.pause();
    } catch (_) {}
  }
  function safeSeek0(v) {
    try {
      v.currentTime = 0;
    } catch (_) {}
  }

  function show(el) {
    el.style.visibility = "visible";
    el.style.opacity = "1"; // держим в compositor
  }
  function hide(el) {
    el.style.visibility = "hidden";
    el.style.opacity = "1";
  }

  function waitForEvent(el, name, timeoutMs = 15000) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        cleanup();
        resolve(ok);
      };
      const on = () => finish(true);
      const cleanup = () => {
        el.removeEventListener(name, on);
        if (t) clearTimeout(t);
      };
      el.addEventListener(name, on, { once: true });
      const t = setTimeout(() => finish(false), timeoutMs);
    });
  }

  async function ensureFirstFrame(video) {
    try {
      video.load?.();
    } catch (_) {}
    if (video.readyState < 2) {
      await waitForEvent(video, "loadeddata", 15000);
    }

    // прогреваем кадр, если возможно
    if (typeof video.requestVideoFrameCallback === "function") {
      await new Promise((resolve) => {
        let done = false;
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          resolve();
        }, 350);
        try {
          video.requestVideoFrameCallback(() => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve();
          });
        } catch (_) {
          clearTimeout(timer);
          resolve();
        }
      });
    }
  }

  async function waitPaint(video, timeoutMs = 500) {
    // после play() ждём хотя бы один отрисованный кадр (если есть API)
    if (typeof video.requestVideoFrameCallback !== "function") {
      await new Promise((r) => setTimeout(r, 50));
      return;
    }
    await new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve();
      }, timeoutMs);
      try {
        video.requestVideoFrameCallback(() => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve();
        });
      } catch (_) {
        clearTimeout(timer);
        resolve();
      }
    });
  }

  // ---- base video setup ----
  all.forEach((v) => {
    v.muted = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.playsInline = true;
    v.setAttribute("preload", "auto");

    // важное: держим compositor стабильным
    v.style.willChange = "transform";
    v.style.transform = "translateZ(0)";
    v.style.backfaceVisibility = "hidden";
    v.style.opacity = "1";
  });

  // лупы
  vSidit.loop = true;
  vVzletel.loop = true;
  vVzlet.loop = false;
  vRev.loop = false;

  // слойность: базовые внизу, прокладки сверху
  vSidit.style.zIndex = "1";
  vVzletel.style.zIndex = "1";
  vVzlet.style.zIndex = "2";
  vRev.style.zIndex = "2";

  // старт: всё спрятано до enter()
  hide(vSidit);
  hide(vVzletel);
  hide(vVzlet);
  hide(vRev);

  // ---- state machine ----
  // states: 'sidit' | 'vzletel' | 'transition'
  let state = "sidit";
  let active = false;
  let locked = false;
  let queued = null; // +1 | -1 | null

  function pauseAll() {
    all.forEach(safePause);
  }

  async function startLoopSidit() {
    state = "sidit";
    queued = null;

    hide(vVzlet);
    hide(vRev);
    hide(vVzletel);

    safePause(vVzlet);
    safePause(vRev);
    safePause(vVzletel);

    safeSeek0(vVzlet);
    safeSeek0(vRev);

    await ensureFirstFrame(vSidit);
    show(vSidit);
    safePlay(vSidit);
  }

  async function startLoopVzletel() {
    state = "vzletel";
    queued = null;

    hide(vVzlet);
    hide(vRev);
    hide(vSidit);

    safePause(vVzlet);
    safePause(vRev);
    safePause(vSidit);

    safeSeek0(vVzlet);
    safeSeek0(vRev);

    await ensureFirstFrame(vVzletel);
    show(vVzletel);
    safePlay(vVzletel);
  }

  async function playOverlayOnce(overlayVideo, baseToPause) {
    safePause(overlayVideo);
    safeSeek0(overlayVideo);
    await ensureFirstFrame(overlayVideo);

    show(overlayVideo);
    safePlay(overlayVideo);

    // дождаться реального рисования кадра, и только потом можно паузить базу
    await waitPaint(overlayVideo, 600);
    if (baseToPause) safePause(baseToPause);

    if (!(isFinite(overlayVideo.duration) && overlayVideo.duration > 0)) {
      await waitForEvent(overlayVideo, "loadedmetadata", 12000);
    }
    const d =
      isFinite(overlayVideo.duration) && overlayVideo.duration > 0
        ? overlayVideo.duration
        : 2.5;

    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        overlayVideo.onended = null;
        resolve();
      };
      const t = setTimeout(finish, Math.min(Math.max(d, 0.6), 20) * 1000 + 250);
      overlayVideo.onended = () => {
        clearTimeout(t);
        finish();
      };
    });

    // ВАЖНО: НЕ hide() здесь. Спрячем оверлей только после paint целевого loop.
  }

  async function toVzletel() {
    if (!active || locked) return;
    if (state === "transition") {
      queued = +1;
      return;
    }
    if (state === "vzletel") return;

    // 3) при скролле вниз: default -> vzlet (стирание/набор)
    try {
      TextFX && TextFX.toVzlet();
    } catch (_) {}

    locked = true;
    state = "transition";
    queued = null;

    // sidit держим видимым до тех пор, пока vzletel не нарисует кадр
    show(vSidit);

    // заранее прогреваем целевой loop в фоне (пока идет прокладка)
    const warmTarget = ensureFirstFrame(vVzletel);

    // прокладка поверх
    await playOverlayOnce(vVzlet, vSidit);

    if (!active) {
      pauseAll();
      locked = false;
      return;
    }

    // гарантируем, что первый кадр vzletel готов
    await warmTarget;

    // включаем vzletel ПОД прокладкой
    show(vVzletel);
    safePlay(vVzletel);
    await waitPaint(vVzletel, 600);

    // теперь можно убрать прокладку и старый loop
    hide(vVzlet);
    hide(vSidit);
    safePause(vSidit);

    state = "vzletel";
    locked = false;

    if (queued === -1) {
      queued = null;
      toSidit();
    }
  }

  async function toSidit() {
    if (!active || locked) return;
    if (state === "transition") {
      queued = -1;
      return;
    }
    if (state === "sidit") return;

    // 4) при скролле вверх: vzlet -> default
    try {
      TextFX && TextFX.toDefault();
    } catch (_) {}

    locked = true;
    state = "transition";
    queued = null;

    // vzletel держим видимым, пока sidit не нарисует кадр
    show(vVzletel);

    // заранее прогреваем sidit в фоне
    const warmTarget = ensureFirstFrame(vSidit);

    // reverse прокладка поверх
    await playOverlayOnce(vRev, vVzletel);

    if (!active) {
      pauseAll();
      locked = false;
      return;
    }

    await warmTarget;

    show(vSidit);
    safePlay(vSidit);
    await waitPaint(vSidit, 600);

    hide(vRev);
    hide(vVzletel);
    safePause(vVzletel);

    state = "sidit";
    locked = false;

    if (queued === +1) {
      queued = null;
      toVzletel();
    }
  }

  async function enter() {
    active = true;

    // 2) при входе в story — печатаем default
    try {
      TextFX && TextFX.enterDefault();
    } catch (_) {}

    // прогреваем все заранее (уменьшает шанс черного тика)
    await Promise.allSettled([
      ensureFirstFrame(vSidit),
      ensureFirstFrame(vVzlet),
      ensureFirstFrame(vRev),
      ensureFirstFrame(vVzletel),
    ]);

    if (state === "vzletel") await startLoopVzletel();
    else await startLoopSidit();
  }

  function leave() {
    active = false;
    queued = null;
    locked = false;
    pauseAll();
    // не обязательно всё прятать, но лучше чтобы не жрало ресурсы под narrative
    hide(vSidit);
    hide(vVzletel);
    hide(vVzlet);
    hide(vRev);

    // если уходят из story — отменяем анимацию текста, чтобы не доедала CPU
    try {
      TextFX && TextFX.cancel();
    } catch (_) {}
  }

  function step(dir) {
    if (!active) return false;

    if (dir > 0) {
      if (state === "sidit") {
        toVzletel();
        return true;
      }
      return false;
    } else {
      // назад из vzletel/transition -> к sidit
      if (state === "vzletel" || state === "transition") {
        toSidit();
        return true;
      }
      // sidit: отдаём назад second.js (выход из story)
      return false;
    }
  }

  function canGoBack() {
    return state === "sidit" && !locked;
  }

  window.TALSStory = {
    enter,
    leave,
    step,
    canGoBack,
    _getState: () => ({ state, active, locked, queued }),
  };
})();
