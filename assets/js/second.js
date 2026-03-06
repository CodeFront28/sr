(() => {
  if (!window.gsap) return;

  gsap.registerPlugin(Observer);

  const home = document.querySelector(".home");
  const narrative = document.querySelector(".narrative");
  const story = document.querySelector(".story");

  const portal =
    document.querySelector("#homePortal") ||
    document.querySelector(".narrative .screen.active .media");

  const screensTrack = document.querySelector(".screens");
  const screens = screensTrack
    ? Array.from(screensTrack.querySelectorAll(".screen"))
    : [];

  if (!home || !narrative || !portal || !screensTrack || screens.length === 0)
    return;

  const lastScreen = screens[screens.length - 1];
  const lastPortal = lastScreen ? lastScreen.querySelector(".media") : null;

  // ====== Rules:
  // - active screen can start from the FIRST screen (index 0)
  const MIN_ACTIVE = 0;

  // phase 0: home
  // phase 1: horizontal narrative screens
  // phase 2: story
  let phase = 0;

  let homeTl = null;
  let homeTween = null;

  let storyTl = null;
  let storyTween = null;

  let activeIndex = MIN_ACTIVE;
  let lastActiveIndex = -1;

  let quickX = null;
  let isStepping = false;

  // ===== HOME proxy (как у story: сначала двигаем «скрин», потом живой секшен)
  // ВАЖНО: мы НЕ трансформим реальную .home (тяжело для рендера и может фризить),
  // а анимируем fixed-прокси с PNG (nar_1.png), который в конце «прилетает» в #homePortal.
  // Реальную .home мы просто скрываем/показываем в нужные моменты.
  const scene = document.querySelector(".scene__container") || document.body;
  const homePortalImg = portal.querySelector("img");
  const HOME_SNAPSHOT_SRC =
    homePortalImg?.getAttribute("src") || "assets/img/nar_1.png";

  let homeProxy = document.querySelector("#homeProxy");
  if (!homeProxy) {
    homeProxy = document.createElement("div");
    homeProxy.id = "homeProxy";
    homeProxy.className = "transition-proxy";
    homeProxy.setAttribute("aria-hidden", "true");
    homeProxy.innerHTML = `<img src="${HOME_SNAPSHOT_SRC}" alt="" draggable="false" />`;
    scene.appendChild(homeProxy);
  }

  // ---------- helpers ----------
  function setNarrativeInteractive(on) {
    if (on) narrative.classList.add("is-active");
    else narrative.classList.remove("is-active");
  }

  function setStoryInteractive(on) {
    if (!story) return;
    story.style.pointerEvents = on ? "auto" : "none";
  }

  // z-index layer control
  function setLayer(mode) {
    // mode: "home" | "narrative" | "story"
    if (mode === "story") {
      gsap.set(narrative, { zIndex: 5 });
      gsap.set(home, { zIndex: 10 });
      gsap.set(homeProxy, { zIndex: 40 });
      if (story) gsap.set(story, { zIndex: 50 });
    } else if (mode === "narrative") {
      gsap.set(narrative, { zIndex: 10 });
      gsap.set(home, { zIndex: 5 });
      gsap.set(homeProxy, { zIndex: 40 });
      if (story) gsap.set(story, { zIndex: 8 });
    } else {
      // home
      gsap.set(narrative, { zIndex: 5 });
      gsap.set(home, { zIndex: 20 });
      gsap.set(homeProxy, { zIndex: 40 });
      if (story) gsap.set(story, { zIndex: 8 });
    }
  }

  function calcTransformTo(el) {
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // cover
    const s = Math.max(r.width / vw, r.height / vh);

    const scaledW = vw * s;
    const scaledH = vh * s;

    const x = r.left + (r.width - scaledW) / 2;
    const y = r.top + (r.height - scaledH) / 2;

    return { x, y, s };
  }

  function calcHomePortalTransform() {
    return calcTransformTo(portal);
  }

  function calcLastPortalTransform() {
    return lastPortal ? calcTransformTo(lastPortal) : { x: 0, y: 0, s: 1 };
  }

  // ---------- screens active ----------
  function setActiveScreen(i, immediate = false) {
    i = Math.max(MIN_ACTIVE, Math.min(screens.length - 1, i));
    if (i === lastActiveIndex) return;

    const prev = screens[lastActiveIndex];
    const next = screens[i];

    if (prev) prev.classList.remove("active");
    if (next) next.classList.add("active");

    if (prev) {
      gsap.to(prev, {
        scale: 1,
        duration: immediate ? 0 : 0.35,
        ease: "power2.out",
        overwrite: true,
      });
    }

    if (next) {
      gsap.fromTo(
        next,
        { scale: immediate ? 1 : 0.995 },
        {
          scale: 1.015,
          duration: immediate ? 0 : 0.5,
          ease: "power2.out",
          overwrite: true,
        },
      );
    }

    lastActiveIndex = i;
  }

  function centerOnIndex(i, immediate = false) {
    i = Math.max(MIN_ACTIVE, Math.min(screens.length - 1, i));

    const viewport = screensTrack.parentElement;
    const viewportRect = viewport.getBoundingClientRect();
    const viewportCenterX = viewportRect.left + viewportRect.width / 2;

    const r = screens[i].getBoundingClientRect();
    const targetCenter = r.left + r.width / 2;

    const delta = viewportCenterX - targetCenter;

    const currentX = gsap.getProperty(screensTrack, "x") || 0;
    const nextX = currentX + delta;

    if (immediate || !quickX) gsap.set(screensTrack, { x: nextX });
    else quickX(nextX);
  }

  function forceActiveFirstScreen() {
    screens.forEach((el) => el.classList.remove("active"));
    activeIndex = MIN_ACTIVE;
    lastActiveIndex = -1;
    setActiveScreen(activeIndex, true);
    centerOnIndex(activeIndex, true);
  }

  // ---------- HOME <-> PORTAL (proxy) ----------
  function buildHomeTimeline() {
    if (homeTl) homeTl.kill();

    gsap.set(home, { autoAlpha: 1, x: 0, y: 0, scale: 1 });
    gsap.set(homeProxy, {
      autoAlpha: 0,
      x: 0,
      y: 0,
      scale: 1,
      borderRadius: 0,
      boxShadow: "none",
      transformOrigin: "0 0",
      force3D: true,
    });

    const proxy = { p: 0 };

    homeTl = gsap.timeline({
      paused: true,
      defaults: { ease: "none" },
      onUpdate: () => {
        const p = proxy.p;

        if (p > 0.02) {
          setNarrativeInteractive(true);
          forceActiveFirstScreen();
        } else {
          setNarrativeInteractive(false);
        }

        const { x, y, s } = calcHomePortalTransform();

        // Мягкий кроссфейд: в начале ещё видна настоящая home, дальше остаётся прокси.
        const proxyAlpha = p > 0 ? 1 : 0;
        const homeAlpha = p < 0.05 ? 1 : 0;

        gsap.set(home, { autoAlpha: homeAlpha });
        gsap.set(homeProxy, {
          autoAlpha: proxyAlpha,
          x: x * p,
          y: y * p,
          scale: 1 + (s - 1) * p,
          borderRadius: 12 * p,
          boxShadow: p > 0 ? "0 4px 20px rgba(162, 235, 255, 0.35)" : "none",
          force3D: true,
        });
      },
    });

    homeTl.call(() => home.classList.add("is-portal"), null, 0.001);
    homeTl.to(proxy, { p: 1, duration: 1 }, 0);
    homeTl.progress(0);
  }

  function goHome(toPortal) {
    const target = toPortal ? 1 : 0;
    if (homeTween) homeTween.kill();

    homeTween = gsap.to(homeTl, {
      progress: target,
      duration: toPortal ? 0.95 : 0.85,
      ease: toPortal ? "power2.inOut" : "power2.out",
      overwrite: true,
      onStart: () => {
        setLayer(toPortal ? "home" : "narrative");

        if (story) {
          gsap.set(story, { autoAlpha: 0 });
          setStoryInteractive(false);
        }

        // Обратный ход: стартуем из позиции портала
        if (!toPortal) {
          const { x, y, s } = calcHomePortalTransform();
          gsap.set(home, { autoAlpha: 0 });
          gsap.set(homeProxy, {
            autoAlpha: 1,
            x,
            y,
            scale: s,
            borderRadius: 12,
            boxShadow: "0 4px 20px rgba(162, 235, 255, 0.35)",
          });
        } else {
          // forward: прокси сверху, но home ещё на старте видна (см buildHomeTimeline onUpdate)
          gsap.set(homeProxy, { autoAlpha: 1 });
        }
      },
      onComplete: () => {
        if (toPortal) {
          phase = 1;
          setNarrativeInteractive(true);
          initHorizontal(true);
          setLayer("narrative");

          // В narrative реальная .home не нужна (в #homePortal уже лежит nar_1.png)
          gsap.set(home, { autoAlpha: 0 });
          gsap.set(homeProxy, { autoAlpha: 0 });
        } else {
          phase = 0;
          setNarrativeInteractive(false);
          setLayer("home");

          gsap.set(homeProxy, { autoAlpha: 0 });
          gsap.set(home, { autoAlpha: 1 });
        }
      },
    });
  }

  // ---------- HORIZONTAL ----------
  function initHorizontal(immediate = false) {
    quickX = gsap.quickTo(screensTrack, "x", {
      duration: 0.9,
      ease: "power3.out",
    });

    forceActiveFirstScreen();
    centerOnIndex(activeIndex, immediate);
  }

  function stepScreen(dir) {
    if (isStepping) return;

    // назад с 1-й -> домой
    if (dir < 0 && activeIndex === MIN_ACTIVE) {
      phase = 0;
      goHome(false);
      return;
    }

    // вперёд с последней -> в story
    if (dir > 0 && activeIndex === screens.length - 1) {
      if (story && lastPortal) {
        phase = 2;
        goStory(true);
      }
      return;
    }

    const next = activeIndex + dir;
    activeIndex = Math.max(MIN_ACTIVE, Math.min(screens.length - 1, next));

    isStepping = true;

    setActiveScreen(activeIndex);
    gsap.delayedCall(0.01, () => centerOnIndex(activeIndex));
    gsap.delayedCall(0.95, () => (isStepping = false));
  }

  // ---------- STORY (3rd section) ----------
  function buildStoryTimeline() {
    if (!story || !lastPortal) return;
    if (storyTl) storyTl.kill();

    gsap.set(story, {
      autoAlpha: 0,
      x: 0,
      y: 0,
      scale: 1,
      transformOrigin: "0 0",
      force3D: true,
    });
    setStoryInteractive(false);

    const proxy = { p: 0 }; // 0 = в портале, 1 = fullscreen

    storyTl = gsap.timeline({
      paused: true,
      defaults: { ease: "none" },
      onUpdate: () => {
        const p = proxy.p;

        // портал может двигаться, берём актуально
        const { x, y, s } = calcLastPortalTransform();

        // из портала -> в fullscreen
        const ix = x * (1 - p);
        const iy = y * (1 - p);
        const is = s + (1 - s) * p;

        gsap.set(story, {
          autoAlpha: p > 0 ? 1 : 0,
          x: ix,
          y: iy,
          scale: is,
          borderRadius: 18 * (1 - p),
          force3D: true,
        });
      },
    });

    storyTl.to(proxy, { p: 1, duration: 1 }, 0);
    storyTl.progress(0);
  }

  function goStory(toStory) {
    if (!story || !lastPortal) return;

    isStepping = false;

    // фиксируем: мы точно на последнем экране перед переходом
    activeIndex = screens.length - 1;
    setActiveScreen(activeIndex, true);
    centerOnIndex(activeIndex, true);

    if (!storyTl) buildStoryTimeline();

    const target = toStory ? 1 : 0;
    if (storyTween) storyTween.kill();

    storyTween = gsap.to(storyTl, {
      progress: target,
      duration: toStory ? 0.95 : 0.85,
      ease: toStory ? "power2.inOut" : "power2.out",
      overwrite: true,
      onStart: () => {
        if (toStory) {
          setLayer("story");
          gsap.set(story, { autoAlpha: 1 });
          setStoryInteractive(false);

          try {
            window.TALSStory &&
              window.TALSStory.enter &&
              window.TALSStory.enter();
          } catch (e) {}
          gsap.killTweensOf(home);
          gsap.set(home, { autoAlpha: 0 });
        } else {
          // leaving story back to narrative
          try {
            window.TALSStory &&
              window.TALSStory.leave &&
              window.TALSStory.leave();
          } catch (e) {}
          setStoryInteractive(false);
        }
      },
      onComplete: () => {
        if (toStory) {
          phase = 2;
          setStoryInteractive(true);
        } else {
          phase = 1;

          gsap.set(story, { autoAlpha: 0 });
          setStoryInteractive(false);

          setLayer("narrative");
          gsap.to(home, { autoAlpha: 1, duration: 0.2, ease: "power2.out" });

          // гарантируем что активный всё ещё последний
          activeIndex = screens.length - 1;
          setActiveScreen(activeIndex, true);
          centerOnIndex(activeIndex, true);
        }
      },
    });
  }

  // ---------- INPUT (one gesture = one step) ----------
  let scrollAcc = 0;
  let locked = false;
  const SCROLL_THRESHOLD = 70;

  function lockFor(ms) {
    locked = true;
    gsap.delayedCall(ms / 1000, () => (locked = false));
  }

  function handleDir(dir) {
    if (locked) return;

    // dir: +1 = вниз, -1 = вверх
    if (dir > 0) {
      if (phase === 0) {
        goHome(true);
        lockFor(950);
      } else if (phase === 1) {
        stepScreen(+1);
        lockFor(980);
      } else if (phase === 2) {
        // внутри story сначала переключаем видео (sidit -> vzlet -> vzletel)
        let consumed = false;
        try {
          consumed = !!(
            window.TALSStory &&
            window.TALSStory.step &&
            window.TALSStory.step(+1)
          );
        } catch (e) {}
        if (consumed) lockFor(650);
      }
    } else {
      if (phase === 0) return;

      if (phase === 1) {
        stepScreen(-1);
        lockFor(980);
      } else if (phase === 2) {
        // вверх из story:
        // 1) если мы НЕ на самом первом состоянии, откатываем видео (vzletel -> rev -> sidit)
        // 2) если уже sidit, тогда выходим обратно в narrative (портал)
        let canGoBack = true;
        try {
          canGoBack = !!(
            window.TALSStory &&
            window.TALSStory.canGoBack &&
            window.TALSStory.canGoBack()
          );
        } catch (e) {}

        if (!canGoBack) {
          let consumed = false;
          try {
            consumed = !!(
              window.TALSStory &&
              window.TALSStory.step &&
              window.TALSStory.step(-1)
            );
          } catch (e) {}
          if (consumed) {
            lockFor(650);
            return;
          }
        }

        goStory(false);
        lockFor(900);
      }
    }
  }

  Observer.create({
    target: window,
    type: "wheel,touch,pointer",
    preventDefault: true,
    tolerance: 2,
    wheelSpeed: 1.2,
    onChangeY(self) {
      if (locked) return;

      scrollAcc += self.deltaY;
      if (Math.abs(scrollAcc) < SCROLL_THRESHOLD) return;

      const dir = scrollAcc > 0 ? +1 : -1;
      scrollAcc = 0;
      handleDir(dir);
    },
    onStop() {
      scrollAcc = 0;
    },
  });

  // ---------- RESIZE ----------
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      buildHomeTimeline();
      buildStoryTimeline();

      if (phase === 1) {
        initHorizontal(true);
        setLayer("narrative");
      } else if (phase === 2) {
        setLayer("story");
        if (storyTl) storyTl.progress(1);
      } else {
        forceActiveFirstScreen();
        setLayer("home");
      }
    }, 120);
  });

  // ---------- LOAD ----------
  window.addEventListener("load", () => {
    setLayer("home");

    if (story) {
      gsap.set(story, { autoAlpha: 0 });
      setStoryInteractive(false);
    }

    buildHomeTimeline();
    buildStoryTimeline();

    phase = 0;
    setNarrativeInteractive(false);
    forceActiveFirstScreen();

    gsap.set(homeProxy, { autoAlpha: 0 });
  });
})();
