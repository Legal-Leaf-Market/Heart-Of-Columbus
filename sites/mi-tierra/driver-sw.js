// Network-only driver PWA: never cache authenticated pages, addresses, API responses or tokens.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.mode==='navigate'&&u.origin===self.location.origin&&u.pathname==='/driver.html'){
  event.respondWith(fetch(event.request).catch(()=>new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HOC Driver</title><body style="font:17px/1.5 system-ui;margin:0;padding:22vh 24px;background:#f7f2e7;color:#17302a"><h1 style="font:600 32px/1.2 Georgia,serif;margin:0 0 8px">No connection</h1><p>HOC Driver needs the internet for orders. Reconnect, then try again. No orders or customer details are kept on this device.</p><p><a style="display:inline-block;padding:14px 22px;border-radius:12px;background:#b4471f;color:#fff;font-weight:600;text-decoration:none" href="/driver.html">Try again</a></p></body></html>',{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}})));
 }
});
