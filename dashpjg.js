/*
 * DashPJG — script de rastreamento client-side (Fase 2)
 *
 * Uso:
 * <script src=".../dashpjg.js"
 *   data-tracking-key="SEU_PUBLIC_TRACKING_KEY"
 *   data-endpoint="https://dtewakwyinkfjjlcomtw.supabase.co/functions/v1/track-click"
 *   data-checkout-domain="pay.exemplo.com,checkout.exemplo.com"
 * ></script>
 *
 * O Pixel do Meta deve estar instalado na mesma página (para o dedup
 * client×server funcionar — PRD 5.7). Este script NÃO substitui o Pixel.
 */
(function () {
  "use strict";

  var MARKETING_PARAMS = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
    "campaign_id",
    "adset_id",
    "ad_id",
    "fbclid",
    "ttclid",
    "gclid",
  ];

  function currentScriptTag() {
    return document.currentScript || document.querySelector("script[data-tracking-key]");
  }

  function getCookie(name) {
    var match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : null;
  }

  function setCookie(name, value, days) {
    var expires = new Date(Date.now() + days * 864e5).toUTCString();
    document.cookie = name + "=" + encodeURIComponent(value) + "; expires=" + expires + "; path=/";
  }

  function generateId() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function readUrlParams() {
    var params = new URLSearchParams(window.location.search);
    var out = {};
    MARKETING_PARAMS.forEach(function (key) {
      var value = params.get(key);
      if (value) out[key] = value;
    });
    return out;
  }

  function hasMarketingParams(params) {
    return Object.keys(params).length > 0;
  }

  function resolveFbc(urlParams) {
    var existing = getCookie("_fbc");
    if (existing) return existing;
    if (urlParams.fbclid) {
      // Algoritmo documentado pelo Meta para reconstruir o fbc quando só
      // se tem o fbclid (ex: pixel ainda não rodou nesta página).
      var fbc = "fb.1." + Date.now() + "." + urlParams.fbclid;
      setCookie("_fbc", fbc, 90);
      return fbc;
    }
    return null;
  }

  function loadStored(storageKey) {
    try {
      var raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveStored(storageKey, data) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
    } catch (e) {
      /* localStorage indisponível (modo privado etc.) — segue sem persistir */
    }
  }

  function buildClick(urlParams) {
    return {
      click_id: generateId(),
      utm_source: urlParams.utm_source || null,
      utm_medium: urlParams.utm_medium || null,
      utm_campaign: urlParams.utm_campaign || null,
      utm_content: urlParams.utm_content || null,
      utm_term: urlParams.utm_term || null,
      campaign_id: urlParams.campaign_id || null,
      adset_id: urlParams.adset_id || null,
      ad_id: urlParams.ad_id || null,
      fbclid: urlParams.fbclid || null,
      ttclid: urlParams.ttclid || null,
      gclid: urlParams.gclid || null,
      fbp: getCookie("_fbp"),
      fbc: resolveFbc(urlParams),
    };
  }

  function sendClick(endpoint, trackingKey, click) {
    var payload = Object.assign({ public_tracking_key: trackingKey }, click);
    fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(function () {
      /* falha de rede não deve quebrar a página do produto */
    });
  }

  function decorateCheckoutLinks(checkoutDomains, click) {
    if (!checkoutDomains.length) return;

    function decorate(root) {
      var anchors = root.querySelectorAll("a[href]");
      anchors.forEach(function (a) {
        try {
          var url = new URL(a.href, window.location.href);
          if (checkoutDomains.indexOf(url.hostname) === -1) return;
          Object.keys(click).forEach(function (key) {
            if (click[key]) url.searchParams.set(key, click[key]);
          });
          a.href = url.toString();
        } catch (e) {
          /* href inválido, ignora */
        }
      });
    }

    decorate(document);

    // Páginas com checkout renderizado depois do load (SPA, builders de
    // página) — reaplica a decoração quando o DOM mudar.
    var observer = new MutationObserver(function () {
      decorate(document);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    var script = currentScriptTag();
    if (!script) return;

    var trackingKey = script.getAttribute("data-tracking-key");
    var endpoint = script.getAttribute("data-endpoint");
    var checkoutDomainsAttr = script.getAttribute("data-checkout-domain") || "";
    var checkoutDomains = checkoutDomainsAttr
      .split(",")
      .map(function (d) { return d.trim(); })
      .filter(Boolean);

    if (!trackingKey || !endpoint) {
      console.warn("[DashPJG] data-tracking-key e data-endpoint são obrigatórios no script.");
      return;
    }

    var storageKey = "dashpjg_click_" + trackingKey;
    var urlParams = readUrlParams();
    var stored = loadStored(storageKey);

    var click;
    if (hasMarketingParams(urlParams) || !stored) {
      // Novo touchpoint com origem identificável (ou primeira visita sem
      // nenhum parâmetro ainda) — gera um novo click_id.
      click = buildClick(urlParams);
      saveStored(storageKey, click);
      sendClick(endpoint, trackingKey, click);
    } else {
      // Navegação dentro do mesmo site sem novo parâmetro de campanha —
      // reaproveita o click_id já atribuído a este visitante.
      click = stored;
    }

    window.DashPJG = {
      getClick: function () { return click; },
      decorateUrl: function (rawUrl) {
        var url = new URL(rawUrl, window.location.href);
        Object.keys(click).forEach(function (key) {
          if (click[key]) url.searchParams.set(key, click[key]);
        });
        return url.toString();
      },
    };

    decorateCheckoutLinks(checkoutDomains, click);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
