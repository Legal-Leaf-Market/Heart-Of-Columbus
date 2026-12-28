// Network-only driver PWA: never cache authenticated pages, addresses, API responses or tokens.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.mode==='navigate'&&u.origin===self.location.origin&&u.pathname==='/driver.html'){
  event.respondWith(fetch(event.request).catch(()=>new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>HOC Driver offline</title><body style="font:18px system-ui;padding:25px;background:#f5f1e7;color:#193729"><h1>Connection lost</h1><p>Delivery operations require an internet connection. Reconnect and reopen the driver app. No customer records are stored offline.</p><a href="/driver.html">Try again</a></body>',{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}})));
 }
});
