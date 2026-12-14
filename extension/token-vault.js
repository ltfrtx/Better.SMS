/* Per-profile API token handling. Never logs or sends a token to a tab. */
(function attachBetterSMSTokenVault(root) {
    'use strict';
    const TOKEN_KEY = 'betterSmsApiToken119';
    const RATE_KEY = 'betterSmsApiRate119';
    function create(storage) {
        const local = storage && storage.local;
        const session = storage && storage.session;
        let mutationQueue = Promise.resolve();
        function mutate(operation) {
            const pending = mutationQueue.catch(() => {}).then(operation);
            mutationQueue = pending.catch(() => {});
            return pending;
        }
        async function restrictAccess() {
            for (const area of [local, session]) {
                if (!area || typeof area.setAccessLevel !== 'function') continue;
                try { await area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }); } catch (_error) { /* Older Chrome: keep normal extension isolation. */ }
            }
        }
        function get(area, keys) {
            if (!area || typeof area.get !== 'function') return Promise.reject(new Error('儲存空間不可用。'));
            return new Promise((resolve, reject) => {
                try { area.get(keys, value => {
                    const error = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError;
                    if (error) reject(new Error('無法讀取儲存空間。')); else resolve(value || {});
                }); } catch (_error) { reject(new Error('無法讀取儲存空間。')); }
            });
        }
        function set(area, values) {
            if (!area || typeof area.set !== 'function') return Promise.reject(new Error('儲存空間不可用。'));
            return new Promise((resolve, reject) => {
                try { area.set(values, () => {
                    const error = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError;
                    if (error) reject(new Error('無法寫入儲存空間。')); else resolve();
                }); } catch (_error) { reject(new Error('無法寫入儲存空間。')); }
            });
        }
        function remove(area, keys) {
            if (!area || typeof area.remove !== 'function') return Promise.reject(new Error('儲存空間不可用。'));
            return new Promise((resolve, reject) => {
                try { area.remove(keys, () => {
                    const error = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError;
                    if (error) reject(new Error('無法移除儲存資料。')); else resolve();
                }); } catch (_error) { reject(new Error('無法移除儲存資料。')); }
            });
        }
        async function read() {
            await mutationQueue;
            await restrictAccess();
            if (session) {
                const stored = await get(session, [TOKEN_KEY]);
                if (typeof stored[TOKEN_KEY] === 'string' && stored[TOKEN_KEY]) return { token: stored[TOKEN_KEY], mode: 'session' };
            }
            const stored = await get(local, [TOKEN_KEY]);
            return typeof stored[TOKEN_KEY] === 'string' && stored[TOKEN_KEY]
                ? { token: stored[TOKEN_KEY], mode: 'local' } : { token: '', mode: 'none' };
        }
        async function token() { return (await read()).token; }
        async function status() { return (await read()).mode; }
        function save(value, remember) {
            return mutate(async () => {
                await restrictAccess();
                const tokenValue = typeof value === 'string' ? value.trim() : '';
                if (!tokenValue || tokenValue.length > 4096 || /\s/.test(tokenValue) || /^Bearer\s/i.test(tokenValue)) {
                    throw new Error('請輸入權杖本身，不要包含 Bearer、換行或空白內容。');
                }
                if (!remember && !session) throw new Error('此瀏覽器不支援工作階段儲存；請更新 Chrome 或選擇本機保存。');
                // Snapshot both existing slots before changing either one. A
                // failed new persistent write must not discard a legacy
                // session-only token; rollback both areas if a later step fails.
                const oldLocal = await get(local, [TOKEN_KEY]);
                const oldSession = session ? await get(session, [TOKEN_KEY]) : null;
                const restore = async (area, old) => {
                    if (Object.prototype.hasOwnProperty.call(old, TOKEN_KEY)) await set(area, { [TOKEN_KEY]: old[TOKEN_KEY] });
                    else await remove(area, [TOKEN_KEY]);
                };
                try {
                    if (remember) {
                        await set(local, { [TOKEN_KEY]: tokenValue });
                        if (session) await remove(session, [TOKEN_KEY]);
                    } else {
                        // Never silently fall back to disk for a session choice.
                        await set(session, { [TOKEN_KEY]: tokenValue });
                        await remove(local, [TOKEN_KEY]);
                    }
                } catch (_error) {
                    const results = await Promise.allSettled([restore(local, oldLocal), session ? restore(session, oldSession) : Promise.resolve()]);
                    if (results.some(result => result.status === 'rejected')) throw new Error('未能確認權杖是否部分更新；請檢查儲存權限並重試。');
                    throw new Error('未能儲存權杖；原有權杖已保留。');
                }
            });
        }
        function clear() {
            return mutate(async () => {
                await restrictAccess();
                const results = await Promise.allSettled([remove(local, [TOKEN_KEY]), session ? remove(session, [TOKEN_KEY]) : Promise.resolve()]);
                if (results.some(result => result.status === 'rejected')) throw new Error('未能完全刪除權杖，請再試一次。');
            });
        }
        const rateStore = {
            async read() {
                if (!session) return null;
                return (await get(session, [RATE_KEY]))[RATE_KEY] || null;
            },
            async write(value) {
                if (session) await set(session, { [RATE_KEY]: value });
            }
        };
        return { token, status, save, clear, rateStore, sessionSupported: Boolean(session) };
    }
    const api = { create, TOKEN_KEY, RATE_KEY };
    root.BetterSMSTokenVault = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
