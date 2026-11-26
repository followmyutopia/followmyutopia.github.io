self.addEventListener('install', () => {
	self.skipWaiting();
});

self.addEventListener('activate', (event) => {
	event.waitUntil(self.clients.claim());
});

const appUrl = (path) => new URL(path.replace(/^\//, ''), self.registration.scope).href;

const LANGUAGE_DB = 'nevka-service-worker';
const LANGUAGE_STORE = 'settings';

const getLanguage = () =>
	new Promise((resolve) => {
		const request = indexedDB.open(LANGUAGE_DB, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(LANGUAGE_STORE);
		request.onsuccess = () => {
			const db = request.result;
			const transaction = db.transaction(LANGUAGE_STORE, 'readonly');
			const getRequest = transaction.objectStore(LANGUAGE_STORE).get('language');
			getRequest.onsuccess = () => resolve(getRequest.result || 'en');
			getRequest.onerror = () => resolve('en');
			transaction.oncomplete = () => db.close();
		};
		request.onerror = () => resolve('en');
	});

const saveLanguage = (language) =>
	new Promise((resolve) => {
		const request = indexedDB.open(LANGUAGE_DB, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(LANGUAGE_STORE);
		request.onsuccess = () => {
			const db = request.result;
			const transaction = db.transaction(LANGUAGE_STORE, 'readwrite');
			transaction.objectStore(LANGUAGE_STORE).put(['en', 'sv', 'ru'].includes(language) ? language : 'en', 'language');
			transaction.oncomplete = () => { db.close(); resolve(); };
			transaction.onerror = () => { db.close(); resolve(); };
		};
		request.onerror = () => resolve();
	});

const localizedNewMessage = (language) => ({
	en: 'You have a new message',
	sv: 'Du har fått ett nytt meddelande',
	ru: 'У вас новое сообщение'
})[language] || 'You have a new message';

const isEncryptedMessage = (body) => {
	if (typeof body !== 'string') return false;

	try {
		const parsed = JSON.parse(body);
		return (
			typeof parsed === 'object' &&
			parsed !== null &&
			typeof parsed.iv === 'string' &&
			parsed.iv.length > 0
		);
	} catch {
		return false;
	}
};

self.addEventListener('message', (event) => {
	if (event.data?.type === 'SET_LANGUAGE') {
		event.waitUntil(saveLanguage(event.data.language));
	}
});


self.addEventListener('push', (event) => {
	if (!event.data) return;

	let payload = {
		title: 'Nevka',
		body: 'You have a new message',
		url: 'messages',
		tag: 'message'
	};

	try {
		payload = { ...payload, ...(event.data.json() ?? {}) };
	} catch {
		const text = event.data.text();
		if (text) {
			payload = { ...payload, body: text };
		}
	}

	event.waitUntil(
		(async () => {
			const language = await getLanguage();
			const isPrivateMessage = typeof payload.tag === 'string' && payload.tag.startsWith('private-');
			const body = isPrivateMessage && isEncryptedMessage(payload.body)
				? localizedNewMessage(language)
				: payload.body;
			return self.registration.showNotification(payload.title, {
			body,
			icon: appUrl('pwa-192x192.png'),
			badge: appUrl('pwa-192x192.png'),
			tag: payload.tag,
			data: { url: appUrl(payload.url) }
			});
		})()
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = event.notification.data?.url || appUrl('messages');

	event.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
			for (const client of clients) {
				if ('focus' in client) {
					client.navigate(url);
					return client.focus();
				}
			}
			if (self.clients.openWindow) {
				return self.clients.openWindow(url);
			}
			return undefined;
		})
	);
});
