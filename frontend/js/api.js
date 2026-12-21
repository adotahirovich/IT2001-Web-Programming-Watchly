const WatchlyApi = (() => {
    const TOKEN_KEY = 'watchly_token';
    const USER_KEY = 'watchly_user';
    const API_BASE = new URL('../backend/api', window.location.href).toString().replace(/\/$/, '');

    function getToken() {
        return localStorage.getItem(TOKEN_KEY) || '';
    }

    function getUser() {
        try {
            return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
        } catch (_) {
            return null;
        }
    }

    function saveSession(result) {
        localStorage.setItem(TOKEN_KEY, result.token);
        localStorage.setItem(USER_KEY, JSON.stringify(result.user));
    }

    function clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
    }

    async function request(path, options = {}) {
        const headers = new Headers(options.headers || {});
        if (options.body !== undefined) headers.set('Content-Type', 'application/json');
        const token = getToken();
        if (token) headers.set('Authorization', `Bearer ${token}`);

        let response;
        try {
            response = await fetch(API_BASE + path, { ...options, headers });
        } catch (error) {
            throw new Error('The server could not be reached.');
        }

        let payload = null;
        try {
            payload = await response.json();
        } catch (_) {
            payload = null;
        }

        if (response.status === 401) {
            clearSession();
            window.dispatchEvent(new CustomEvent('watchly:unauthorized'));
        }

        if (!response.ok) {
            const error = new Error(payload?.message || `Request failed (HTTP ${response.status}).`);
            error.status = response.status;
            throw error;
        }

        return payload;
    }

    return {
        getToken,
        getUser,
        saveSession,
        clearSession,
        login: (email, password) => request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password })
        }),
        register: (name, email, password) => request('/auth/register', {
            method: 'POST',
            body: JSON.stringify({ name, email, password })
        }),
        list: entity => request(`/${entity}`).then(result => result.data || []),
        get: (entity, id) => request(`/${entity}/${id}`).then(result => result.data),
        create: (entity, input) => request(`/${entity}`, {
            method: 'POST',
            body: JSON.stringify(input)
        }).then(result => result.data),
        update: (entity, id, input) => request(`/${entity}/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(input)
        }).then(result => result.data),
        remove: (entity, id) => request(`/${entity}/${id}`, { method: 'DELETE' }),
        exchangeRate: (base, quote, amount) => {
            const query = new URLSearchParams({ base, quote, amount: String(amount) }).toString();
            return request('/exchange-rate?' + query);
        }
    };
})();
