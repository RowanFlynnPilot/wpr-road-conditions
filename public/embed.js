// Host-side helper for the WPR road conditions embed. The WordPress snippet
// loads this file by address (<script src=".../embed.js">) instead of carrying
// the code inline: WPR's WordPress refuses to save a post whose content has an
// inline <script> body. Its security layer blocks the save request and the
// editor reports "Updating failed. The response is not a valid JSON response."
//
// What it does, for every road-conditions iframe on the page:
//  - sizes the frame to the height the page reports, so there is no inner
//    scrollbar and no gap;
//  - scrolls the article when the page asks (a tap on the route graphic: the
//    frame is full height and cannot scroll itself);
//  - passes the article's own #route (your-article-url#north) into the frame.
//
// Only messages from the origin this file was served from are honored, and the
// sender must be one of the page's own iframes, so nothing else can resize one.
(function () {
  if (window.wprRoadsEmbed) return;
  window.wprRoadsEmbed = 1;
  var origin = new URL(document.currentScript.src).origin;
  var ROUTES = /^#(county|region|south|north|west|east|marshfield|rapids|antigo|medford|rhinelander|fox-valley)$/;

  function frames() {
    var all = document.getElementsByTagName("iframe");
    var mine = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].src.indexOf(origin + "/wpr-road-conditions/") === 0 || all[i].hasAttribute("data-wpr-roads")) {
        mine.push(all[i]);
      }
    }
    return mine;
  }

  window.addEventListener("message", function (e) {
    if (e.origin !== origin) return;
    if (!e.data || e.data.source !== "wpr-road-conditions") return;
    var list = frames();
    for (var i = 0; i < list.length; i++) {
      var frame = list[i];
      if (frame.contentWindow !== e.source) continue;
      // A page is never legitimately 0px tall; keep the placeholder height.
      if (typeof e.data.height === "number" && e.data.height > 0) {
        frame.style.height = Math.ceil(e.data.height) + "px";
      }
      if (typeof e.data.scrollTo === "number") {
        window.scrollTo({
          top: frame.getBoundingClientRect().top + window.pageYOffset + e.data.scrollTo - 16,
          behavior: "smooth",
        });
      }
      return;
    }
  });

  // A fast frame can finish loading before this (async) file attaches its
  // listener, so ask every frame to report again.
  function ping() {
    var list = frames();
    for (var i = 0; i < list.length; i++) {
      try {
        list[i].contentWindow.postMessage("wpr-road-conditions?", origin);
      } catch (err) {}
    }
  }

  function passRoute() {
    if (!ROUTES.test(location.hash)) return;
    var list = frames();
    for (var i = 0; i < list.length; i++) {
      var base = list[i].src.split("#")[0];
      if (list[i].src !== base + location.hash) list[i].src = base + location.hash;
    }
  }

  passRoute();
  ping();
  window.addEventListener("load", ping);
  window.addEventListener("hashchange", passRoute);
})();
