/* Bil Patch Bahasa Indonesia — service worker PWA.
 *
 * File ini harus duduk di root repo, sejajar index.html, supaya scope-nya
 * mencakup seluruh web. Naikkan CACHE_VERSION kalau daftar file inti atau
 * strategi cache berubah; perubahan index.html saja tidak perlu, karena
 * isinya dicek ulang ke server di belakang layar pada tiap kunjungan.
 *
 * Strategi: cache-first untuk index.html, manifest, dan ikon, jadi web
 * terbuka seketika dan tetap bisa dibuka offline setelah kunjungan pertama.
 * Bersamaan dengan itu versi server dicek (revalidasi): kalau index.html
 * berubah, cache diganti dan halaman dikabari untuk muat ulang sekali,
 * jadi pengunjung tidak pernah nyangkut di versi lama. Library animasi dari
 * CDN ikut disimpan saat pertama dimuat supaya offline tetap beranimasi;
 * URL-nya berversi tetap (gsap@3.15, lenis@1.3.27) jadi tidak dicek ulang
 * ke server pada tiap kunjungan. Link download dan situs lain tidak
 * pernah disentuh.
 */
"use strict";

/* v3 (2026-12-27): detail dibalikin normal (satu DOWNLOAD utuh,
 * DESKRIPSI, BASIS GAME). Naik versi memaksa cache lama (desain
 * detail percobaan) dibuang seluruhnya saat activate, jadi HP
 * pengunjung tidak lagi menampilkan campuran versi lama/baru. */
var CACHE_VERSION = "bil-patch-v3";
var CACHE_NAME = CACHE_VERSION + "-static";
var INDEX_URL = new URL("./index.html", self.location.href).href;
var CORE = [
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];
var CDN_HOSTS = ["cdn.jsdelivr.net", "unpkg.com"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(CORE.map(function (path) {
        return new Request(new URL(path, self.location.href).href, { cache: "reload" });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (name !== CACHE_NAME && name.indexOf("bil-patch-") === 0) {
          return caches.delete(name);
        }
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function penandaVersi(response) {
  if (!response) return null;
  return response.headers.get("etag") ||
    response.headers.get("last-modified") ||
    null;
}

function kabariUpdate() {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true })
    .then(function (clients) {
      clients.forEach(function (client) {
        client.postMessage({ type: "BIL_PWA_UPDATED" });
      });
    });
}

/* Cache-first + revalidasi di belakang layar. `kunci` adalah URL yang
 * dipakai sebagai kunci cache, `kabari` true cuma untuk index.html.
 * `revalidasi` false untuk file berversi tetap (library CDN): yang
 * tersimpan dipakai apa adanya tanpa fetch pengecekan tiap kunjungan. */
function cacheFirst(event, kunci, kabari, revalidasi) {
  return caches.open(CACHE_NAME).then(function (cache) {
    return cache.match(kunci).then(function (tersimpan) {
      if (tersimpan && revalidasi === false) return tersimpan;
      var dariServer = fetch(new Request(kunci, {
        cache: "no-cache",
        credentials: "same-origin"
      })).then(function (segar) {
        if (!segar || !segar.ok) return segar;
        var lama = penandaVersi(tersimpan);
        var baru = penandaVersi(segar);
        var berubah = !!(tersimpan && lama && baru && lama !== baru);
        return cache.put(kunci, segar.clone()).then(function () {
          if (kabari && berubah) return kabariUpdate().then(function () { return segar; });
          return segar;
        });
      });

      if (tersimpan) {
        /* Tampilkan cache sekarang; pengecekan server jalan sendiri dan
         * kegagalannya (offline) bukan urusan pengunjung. */
        event.waitUntil(dariServer.catch(function () { return null; }));
        return tersimpan;
      }
      return dariServer;
    });
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  /* Navigasi ke web ini ("/" atau "/index.html") selalu dijawab
   * index.html yang tersimpan, jadi start_url PWA jalan offline juga. */
  if (request.mode === "navigate") {
    if (url.origin !== self.location.origin) return;
    var root = new URL("./", self.location.href).pathname;
    if (url.pathname !== root && url.pathname !== root + "index.html") return;
    event.respondWith(
      cacheFirst(event, INDEX_URL, true).catch(function () {
        return caches.match(INDEX_URL);
      })
    );
    return;
  }

  if (url.origin === self.location.origin) {
    var inti = CORE.some(function (path) {
      return new URL(path, self.location.href).href === url.href;
    });
    if (!inti) return;
    event.respondWith(cacheFirst(event, url.href, url.href === INDEX_URL));
    return;
  }

  /* Library animasi CDN saja. Download patch, Facebook, Sociabuzz, dan
   * situs lain lewat apa adanya. */
  if (url.protocol === "https:" && CDN_HOSTS.indexOf(url.hostname) !== -1) {
    event.respondWith(
      cacheFirst(event, url.href, false, false).catch(function () {
        return caches.match(url.href);
      })
    );
  }
});
