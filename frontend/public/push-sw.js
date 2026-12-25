/* Push handling for the PWA's service worker (imported by the Workbox SW —
 * vite.config.ts `workbox.importScripts`). Plain JS: it runs inside the
 * service worker, not the app bundle.
 *
 * A push carries a CallPushPayload (shared/calls/alerts.ts):
 *   { type: 'call' | 'call_missed' | 'test', call_id, title, body, url, tag }
 * Every open tab is told at once (so its banner / ring appear without waiting
 * for the next poll). The notification is skipped only when a tab is in front
 * and can show the call itself (a normal page, not a full-screen one such as a
 * study session — the app's banner doesn't show there).
 *
 * A chat message (docs/CHAT.md §3) carries
 *   { type: 'chat_message', title: sender name, body: preview, url, tag: 'chat-<convId>',
 *     conversation_id, relationship_id, sender_picture_url? }
 * A `chat_correction` ("✏️ <tutor> corrected your message", same fields + message_id) is shown
 * by the same rules.
 * With `message` + `recipient_id` the push carries the whole message (never a preview): it is kept
 * for the app (pushKeepMessage), which shows it before any request when the chat opens
 * (docs/CHAT.md "Opening a chat fast", services/chatThreadStore.ts).
 * It is skipped only when a focused, visible tab is on that very chat; otherwise one
 * notification per conversation (the tag replaces the previous one, renotify buzzes again).
 */

/* Keep in step with IMMERSIVE in frontend/src/components/nav/tabs.ts. */
var PUSH_IMMERSIVE = [
  /^\/study\/?$/,
  /^\/quests\/[^/]+\/?$/,
  /^\/readers\/(?!generate$)[^/]+(\/(edit|print))?\/?$/,
  /^\/library\/[^/]+\/(edit|print|try)\/?$/,
  /^\/library\/catalogue\/[^/]+\/?$/,
  /^\/decks\/[^/]+\/try\/?$/,
  /^\/lessons\/[^/]+\/(edit|print)\/?$/,
  /^\/connections\/[^/]+\/chat\//,
  /^\/join\//,
  /^\/calls\/[^/]+\/?$/,
  /^\/homework\/[^/]+\/?$/,
];

function pushPathOf(url) {
  try {
    return new URL(url).pathname;
  } catch (e) {
    return '/';
  }
}

/* Keep in step with chatOpenInFront in frontend/src/services/chatNotifications.ts (tested there). */
function pushChatPath(url) {
  try {
    return new URL(url, 'https://app.invalid').pathname.replace(/\/+$/, '') || '/';
  } catch (e) {
    return null;
  }
}

function pushChatOpenInFront(data, list) {
  var target = data && data.url ? pushChatPath(data.url) : null;
  if (!target) return false;
  return list.some(function (c) {
    return !!c.focused && c.visibilityState === 'visible' && pushChatPath(c.url) === target;
  });
}

function pushShowChat(data, list) {
  if (pushChatOpenInFront(data, list)) return undefined;
  var tag = data.tag || (data.conversation_id ? 'chat-' + data.conversation_id : undefined);
  return self.registration.showNotification(data.title || 'New message', {
    body: data.body || '',
    tag: tag,
    renotify: !!tag,
    icon: data.sender_picture_url || '/icon-192.png',
    badge: '/badge-72.png',
    vibrate: [200],
    data: { url: data.url || '/', conversation_id: data.conversation_id || null, type: data.type || 'chat_message' },
  });
}

/* Same name, version and stores as openPushed in frontend/src/services/chatThreadStore.ts (which takes
 * the messages out, and says in `owner` who is signed in on this browser: gone after signing out).
 * Kept only for that person; the newest PUSHED_MAX. Never fails the push. */
var PUSHED_MAX = 100;
function pushKeepMessage(data) {
  if (!data || data.type !== 'chat_message' || !data.recipient_id || !data.message || !data.message.id || !data.conversation_id) return Promise.resolve();
  return new Promise(function (resolve) {
    try {
      var req = self.indexedDB.open('chat-pushed', 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore('messages', { keyPath: 'id' });
        req.result.createObjectStore('owner', { keyPath: 'id' });
      };
      req.onerror = function () { resolve(); };
      req.onsuccess = function () {
        var db = req.result;
        var done = function () { db.close(); resolve(); };
        try {
          var tx = db.transaction(['messages', 'owner'], 'readwrite');
          var messages = tx.objectStore('messages');
          tx.oncomplete = tx.onerror = tx.onabort = done;
          var owner = tx.objectStore('owner').get('me');
          owner.onsuccess = function () {
            if (!owner.result || owner.result.user_id !== data.recipient_id) return;
            messages.put({ id: data.message.id, recipient_id: data.recipient_id, conversation_id: data.conversation_id, message: data.message });
            var all = messages.getAll();
            all.onsuccess = function () {
              var when = function (p) { return (p.message && p.message.created_at) || ''; };
              all.result
                .sort(function (a, b) { return when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0; })
                .slice(0, Math.max(0, all.result.length - PUSHED_MAX))
                .forEach(function (p) { messages.delete(p.id); });
            };
          };
        } catch (e) {
          done();
        }
      };
    } catch (e) {
      resolve();
    }
  });
}

self.addEventListener('push', function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: event.data ? event.data.text() : 'Chinese Learning' };
  }
  var kept = pushKeepMessage(data);
  event.waitUntil(kept);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      list.forEach(function (c) {
        c.postMessage({ type: 'push', data: data });
      });
      // A tutor's correction (docs/CHAT.md PR 3) follows the same rules as a chat message.
      if (data.type === 'chat_message' || data.type === 'chat_correction') return pushShowChat(data, list);
      var inFront = list.some(function (c) {
        if (!c.focused || c.visibilityState !== 'visible') return false;
        var path = pushPathOf(c.url);
        // Already on this call's page, or on a normal page that shows the banner and rings.
        if (data.call_id && path === '/calls/' + data.call_id) return true;
        return data.type === 'call' && !PUSH_IMMERSIVE.some(function (re) { return re.test(path); });
      });
      if (inFront) return undefined;
      var isCall = data.type === 'call';
      return self.registration.showNotification(data.title || 'Chinese Learning', {
        body: data.body || '',
        tag: data.tag || undefined,
        renotify: isCall,
        requireInteraction: isCall,
        vibrate: isCall ? [400, 200, 400, 200, 400, 1000, 400, 200, 400] : [200],
        icon: '/icon-192.png',
        badge: '/badge-72.png',
        data: { url: data.url || '/', call_id: data.call_id || null, type: data.type || null },
        actions: isCall ? [{ action: 'join', title: 'Join' }] : [],
      });
    }),
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || '/';
  // Usage analytics: which kind of notification was opened (an enum, docs/ANALYTICS.md).
  var notifKind = (event.notification.data && event.notification.data.type) || 'push';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      var targetUrl = new URL(url, self.location.origin);
      targetUrl.searchParams.set('notif', notifKind);
      var target = targetUrl.href;
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
          // The open app navigates itself (components/calls/CallAlerts.tsx) — no reload, the call keeps its state.
          c.postMessage({ type: 'navigate', url: url, notification: notifKind });
          return c.focus();
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    }),
  );
});
