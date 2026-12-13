/* Only tutorial lifecycle state is handled here; SMS data stays in the existing popup. */
'use strict';

// Keep local and session storage unavailable to content-script contexts when
// supported. Tokens still are not an encrypted password vault on disk.
for (const area of [chrome.storage && chrome.storage.local, chrome.storage && chrome.storage.session]) {
    if (!area || typeof area.setAccessLevel !== 'function') continue;
    try {
        const result = area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
        if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (_error) { /* Older Chrome keeps normal extension isolation. */ }
}

const TUTORIAL_KEY = 'betterSmsTutorialV1';
const DISMISS_MESSAGE = 'BETTER_SMS_TUTORIAL_DISMISS_V1';
let installationWrite = Promise.resolve();

function readTutorialState() {
    return new Promise((resolve, reject) => {
        chrome.storage.local.get([TUTORIAL_KEY], values => {
            const error = chrome.runtime.lastError;
            if (error) reject(new Error(error.message));
            else resolve(values[TUTORIAL_KEY]);
        });
    });
}

function writeTutorialState(value) {
    return new Promise((resolve, reject) => {
        chrome.storage.local.set({ [TUTORIAL_KEY]: value }, () => {
            const error = chrome.runtime.lastError;
            if (error) reject(new Error(error.message));
            else resolve();
        });
    });
}

chrome.runtime.onInstalled.addListener(details => {
    if (!['install', 'update'].includes(details.reason)) return;
    // Preserve any prior choice, including a fresh install still in progress.
    // An update from 1.10.1 must not display the tutorial automatically, even
    // if that old installation never saved any settings or records.
    installationWrite = readTutorialState().then(existing => {
        if (existing !== undefined) return;
        return writeTutorialState(details.reason === 'install' ? 'pending' : 'done');
    }).catch(() => {
        // The popup retains a manual replay entry if storage is unavailable.
        console.warn('Better.SMS: unable to initialize tutorial preference.');
    });
});

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (!message || message.type !== DISMISS_MESSAGE) return false;
    // Serialize dismissal after the installation write, including a very fast
    // manual opening, so the old pending state cannot overwrite the choice.
    installationWrite.then(() => writeTutorialState('done'))
        .then(() => respond({ ok: true }))
        .catch(() => respond({ ok: false }));
    return true;
});
