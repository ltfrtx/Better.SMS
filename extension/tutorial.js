/* global chrome */
(function initializeBetterSMSTutorial() {
    'use strict';

    const KEY = 'betterSmsTutorialV1';
    const DISMISS_MESSAGE = 'BETTER_SMS_TUTORIAL_DISMISS_V1';
    const steps = [
        {
            title: '歡迎使用 Better.SMS',
            description: '用幾個簡短步驟認識這個插件。教程會指出現有按鈕，並提供一個獨立的虛構示例。',
            hint: '可隨時跳過；之後可在右下角「設定」重看。',
            target: null
        },
        {
            title: '選擇同步方式',
            description: '首次或更新後可選網頁或 API 優先，稍後亦可在設定更改。移到或點擊同步狀態，可查看來源、載入範圍及分類警告；有警告時會顯示小警號。',
            hint: '網頁及留堂需要登入 SMS；教程不會替你登入、輸入權杖或按下同步按鈕。',
            target: '.sync-actions'
        },
        {
            title: '查看功課與提醒',
            description: '切換「功課」或「提醒」查看清單；可在真實清單勾選完成。試試以下示例：',
            stackedDescription: '「功課＋提醒」同時顯示兩個清單；可在真實清單勾選完成。試試以下示例：',
            hint: '',
            target: '#list-tabs',
            example: true
        },
        {
            title: '篩選想看的內容',
            description: '日期與選科位於同一條篩選列；可分別開啟日期範圍或選科設定。',
            hint: '「下個上學天」只跳過週末，未計算公眾或學校假期。教程不會更改篩選設定。',
            target: '.quick-filter-row'
        },
        {
            title: '時間分析與月曆',
            description: '「時間分析」查看篩選後未完成的功課；未提供時間的項目不會被當成完整估算。',
            hint: '「月曆」可查看留堂或小測。',
            target: '#list-tabs'
        },
        {
            title: '完成！隨時回來重看',
            description: '右下角「設定」可調整外觀及清單顯示方式，也可以在那裏按「重看新手教程」。',
            hint: '示例不會更改真實功課、提醒或完成狀態。',
            target: '#settings-button'
        }
    ];

    const $ = id => document.getElementById(id);
    const layer = $('tutorial-layer');
    const card = $('tutorial-card');
    const spot = $('tutorial-spotlight');
    const settings = $('settings-panel');
    const settingsButton = $('settings-button');
    let step = 0;
    let autoHandled = false;
    let returnFocus = null;
    let inertState = [];
    let observed = false;
    let observedState;
    let dismissedHere = false;
    let observationRevision = 0;
    const notifyLifecycle = () => document.dispatchEvent(new Event('bettersms:tutorial-state'));

    function setBackgroundInert(active) {
        if (active) {
            inertState = Array.from(document.body.children)
                .filter(element => element !== layer && element.tagName !== 'SCRIPT')
                .map(element => ({ element, inert: element.hasAttribute('inert') }));
            inertState.forEach(({ element }) => element.setAttribute('inert', ''));
        } else {
            inertState.forEach(({ element, inert }) => {
                if (!inert) element.removeAttribute('inert');
            });
            inertState = [];
        }
    }

    function placeGuide() {
        if (layer.hidden) return;
        const selected = steps[step];
        const target = selected.target && document.querySelector(selected.target);
        const rect = target && target.getBoundingClientRect();
        const valid = rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
        const viewportHeight = window.innerHeight;
        // On a short popup, keep the real highlighted control visible and let
        // the tutorial card scroll rather than covering the control entirely.
        card.style.maxHeight = 'calc(100vh - 24px)';
        let cardHeight = card.getBoundingClientRect().height;
        let top = (viewportHeight - cardHeight) / 2;
        if (valid) {
            const pad = 5;
            const left = Math.max(3, rect.left - pad);
            const right = Math.min(window.innerWidth - 3, rect.right + pad);
            const upper = Math.max(3, rect.top - pad);
            const lower = Math.min(viewportHeight - 3, rect.bottom + pad);
            spot.style.left = `${left}px`;
            spot.style.top = `${upper}px`;
            spot.style.width = `${Math.max(0, right - left)}px`;
            spot.style.height = `${Math.max(0, lower - upper)}px`;
            spot.hidden = false;
            layer.classList.remove('no-spotlight');
            const below = viewportHeight - rect.bottom - 28;
            const above = rect.top - 28;
            if (cardHeight <= below) {
                top = viewportHeight - cardHeight - 14;
            } else if (cardHeight <= above) {
                top = rect.top - 16 - cardHeight;
            } else if (Math.max(below, above) >= 130) {
                card.style.maxHeight = `${Math.max(below, above)}px`;
                cardHeight = card.getBoundingClientRect().height;
                top = below >= above ? rect.bottom + 16 : rect.top - 16 - cardHeight;
            } else {
                // Tiny viewports may not have enough room on either side.
                top = (viewportHeight - cardHeight) / 2;
            }
        } else {
            spot.hidden = true;
            layer.classList.add('no-spotlight');
        }
        card.style.top = `${Math.max(12, Math.min(top, viewportHeight - cardHeight - 12))}px`;
    }

    function showStep() {
        const selected = steps[step];
        $('tutorial-progress').textContent = `第 ${step + 1} 步，共 ${steps.length} 步`;
        $('tutorial-title').textContent = selected.title;
        $('tutorial-description').textContent = selected.stackedDescription && $('tab-reminders').hidden
            ? selected.stackedDescription : selected.description;
        $('tutorial-hint').textContent = selected.hint;
        $('tutorial-hint').hidden = !selected.hint;
        $('tutorial-example').hidden = !selected.example;
        if (selected.example) $('tutorial-demo-check').checked = false;
        $('tutorial-previous').disabled = step === 0;
        $('tutorial-next').textContent = step === steps.length - 1 ? '開始使用' : '下一步';
        layer.dataset.guideTarget = selected.target || '';
        document.querySelector('.tutorial-main').scrollTop = 0;
        const target = selected.target && document.querySelector(selected.target);
        if (target && typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
        }
        placeGuide();
        requestAnimationFrame(placeGuide);
    }

    function openGuide(manual) {
        if (!layer.hidden) return;
        autoHandled = true;
        returnFocus = manual ? settingsButton : document.activeElement;
        if (!settings.hidden) {
            // Let the popup release its settings-modal inert state first. The
            // fallback keeps standalone tutorial tests and older hosts usable.
            document.dispatchEvent(new Event('bettersms:close-settings'));
            if (!settings.hidden) {
                settings.hidden = true;
                settingsButton.setAttribute('aria-expanded', 'false');
            }
        }
        step = 0;
        setBackgroundInert(true);
        layer.hidden = false;
        showStep();
        card.focus();
        notifyLifecycle();
    }

    function displaySaveWarning() {
        const text = '未能記住教程選擇，下次開啟時可能會再次顯示。';
        if (globalThis.BetterSMSWarnings) globalThis.BetterSMSWarnings.report('tutorial', '新手教程', text);
        else { // Standalone fallback if the popup warning center did not load.
            const notice = $('tutorial-notice'); notice.textContent = text; notice.hidden = false;
        }
    }
    function clearSaveWarning() {
        if (globalThis.BetterSMSWarnings) globalThis.BetterSMSWarnings.clear('tutorial');
    }

    function saveDismissed() {
        const directFallback = () => {
            try {
                chrome.storage.local.set({ [KEY]: 'done' }, () => {
                    if (chrome.runtime.lastError) displaySaveWarning(); else clearSaveWarning();
                });
            } catch (_error) { displaySaveWarning(); }
        };
        try {
            chrome.runtime.sendMessage({ type: DISMISS_MESSAGE }, response => {
                if (chrome.runtime.lastError || !response || !response.ok) directFallback(); else clearSaveWarning();
            });
        } catch (_error) { directFallback(); }
    }

    function closeGuide() {
        if (layer.hidden) return;
        layer.hidden = true;
        setBackgroundInert(false);
        dismissedHere = true;
        const focusTarget = returnFocus && returnFocus.isConnected && typeof returnFocus.focus === 'function'
            ? returnFocus : settingsButton;
        focusTarget.focus();
        saveDismissed();
        // The first-run source dialog may open only after this focus/inert
        // cleanup; a failure to persist dismissal still ends this viewing.
        notifyLifecycle();
    }

    function observeTutorialState(value) {
        // Installation never intentionally changes done back to pending. A
        // delayed older notification must not cover the already-open choice.
        if (value === 'pending' && (dismissedHere || (observed && observedState === 'done'))) return;
        observed = true;
        observedState = value;
        if (value === 'pending' && !autoHandled) openGuide(false);
        notifyLifecycle();
    }

    $('tutorial-replay').addEventListener('click', () => openGuide(true));
    $('tutorial-skip').addEventListener('click', closeGuide);
    $('tutorial-previous').addEventListener('click', () => { if (step > 0) { step -= 1; showStep(); } });
    $('tutorial-next').addEventListener('click', () => {
        if (step < steps.length - 1) { step += 1; showStep(); }
        else closeGuide();
    });
    layer.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); closeGuide(); return; }
        if (event.key !== 'Tab') return;
        const focusable = Array.from(card.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]'))
            .filter(element => !element.hidden && !element.closest('[hidden]'));
        if (!focusable.length) { event.preventDefault(); card.focus(); return; }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === card)) {
            event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault(); first.focus();
        }
    });
    window.addEventListener('resize', placeGuide);
    document.body.addEventListener('scroll', placeGuide, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(placeGuide);
        const header = document.querySelector('.header');
        if (header) observer.observe(header);
    }

    // The popup coordinates the mandatory source choice with this lifecycle.
    // An unknown state is not a completed tutorial: if installation has not
    // written its state after a short grace period, starting the guide is the
    // safe fallback. A late pending write cannot reopen a guide dismissed here.
    globalThis.BetterSMSTutorial = {
        isOpen: () => !layer.hidden,
        decisionMade: () => dismissedHere || (observed && observedState === 'done'),
        ensureStarted: () => { if (!dismissedHere && !autoHandled) openGuide(false); }
    };

    // Subscribe before the initial read: install/update can complete before OR
    // after the popup opens. Ignore a stale read if a change arrived first.
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[KEY]) {
            observationRevision += 1;
            observeTutorialState(changes[KEY].newValue);
        }
    });
    const initialRevision = observationRevision;
    try {
        chrome.storage.local.get([KEY], values => {
            if (!chrome.runtime.lastError && initialRevision === observationRevision) observeTutorialState(values[KEY]);
        });
    } catch (_error) {
        // The popup can start the tutorial without assuming it was completed.
    }
})();
