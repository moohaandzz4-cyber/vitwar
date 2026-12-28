/* The /menu/ pages are written out as static HTML so they can be crawled and so
   they open instantly, but the prices in them are only true on the day they were
   written: the owner changes a price in the panel and the page keeps the old one
   until someone rebuilds it. This reads the live menu once and corrects the
   numbers in place. If the read fails the page stays exactly as written, which is
   the same page it was before this script existed. */
(function () {
  var KEY = "AIzaSyBSNmsuYYpWppLfFMrKkpC_wPytZl0-DHA";
  var URL_ = "https://firestore.googleapis.com/v1/projects/vitwar-egypt/databases/(default)/documents/vitwar_menu?key=" + KEY + "&pageSize=300";
  /* The shop asked for Western numerals across the site, so this page speaks
     the same numerals the menu on the home page does. */
  function ar(n) { return String(n); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  function readDoc(d) {
    var f = d.fields || {};
    var sizes = ((f.sizes && f.sizes.arrayValue && f.sizes.arrayValue.values) || []).map(function (v) {
      var s = (v.mapValue && v.mapValue.fields) || {};
      return {
        k: (s.k && s.k.stringValue) || "",
        label: (s.label && s.label.stringValue) || (s.k && s.k.stringValue) || "",
        price: num(s.price && (s.price.integerValue || s.price.doubleValue))
      };
    });
    return {
      id: d.name.split("/").pop(),
      ar: (f.ar && f.ar.stringValue) || "",
      cat: (f.cat && f.cat.stringValue) || "",
      available: !(f.available && f.available.booleanValue === false),
      sizes: sizes
    };
  }

  function rangeOf(list) {
    var min = Infinity, max = 0;
    list.forEach(function (it) {
      it.sizes.forEach(function (s) {
        if (!s.price) return;
        if (s.price < min) min = s.price;
        if (s.price > max) max = s.price;
      });
    });
    return { min: isFinite(min) ? min : 0, max: max };
  }

  fetch(URL_).then(function (r) { return r.json(); }).then(function (j) {
    var items = ((j && j.documents) || []).map(readDoc);
    if (!items.length) return;
    var byCat = {};
    items.forEach(function (it) { (byCat[it.cat] = byCat[it.cat] || []).push(it); });

    /* ---- the index: one card per category ---- */
    var cards = document.querySelectorAll(".pg-cat");
    if (cards.length) {
      var shown = 0;
      cards.forEach(function (a) {
        var cat = (a.getAttribute("href") || "").replace(/\/$/, "").split("/").pop();
        shown++;
        /* Add-ons live in the site's code rather than in the menu, so a
           category with no menu items keeps the line it was written with
           instead of being hidden - the page is still there and still right. */
        var list = byCat[cat] || [];
        if (!list.length) return;
        var span = a.querySelector("span"), em = a.querySelector("em");
        var r = rangeOf(list);
        if (span) span.textContent = ar(list.length) + (cat === "extras" ? " إضافة" : " صنف");
        if (em) em.textContent = r.min === r.max
          ? ar(r.min) + " ج.م"
          : "من " + ar(r.min) + " لـ " + ar(r.max) + " ج.م";
      });
      var lead = document.querySelector(".pg-lead");
      if (lead) {
        /* the add-on count lives in the site's code, not in the menu, so only
           the two numbers this page can check are replaced */
        lead.textContent = lead.textContent
          .replace(/^[٠-٩\d]+\s*صنف/, ar(items.length) + " صنف")
          .replace(/في\s*[٠-٩\d]+\s*أقسام/, "في " + ar(shown) + " أقسام");
      }
      return;
    }

    /* ---- a category page: correct each card ---- */
    var byName = {};
    items.forEach(function (it) { if (it.ar) byName[it.ar] = it; });
    var pageItems = [];
    document.querySelectorAll(".pg-card").forEach(function (card) {
      var nameEl = card.querySelector(".pg-card__name");
      var it = nameEl && byName[nameEl.textContent.trim()];
      if (!it) { card.style.display = "none"; return; }
      pageItems.push(it);
      var box = card.querySelector(".pg-card__sizes");
      if (box && it.sizes.length) {
        box.innerHTML = it.sizes.map(function (s) {
          return '<span class="pg-size">' + (s.label || s.k) + ' · <b>' + ar(s.price) + " ج.م</b></span>";
        }).join("");
      }
      if (!it.available) {
        card.classList.add("pg-card--sold");
        if (!card.querySelector(".pg-card__sold")) {
          var sold = document.createElement("span");
          sold.className = "pg-card__sold";
          sold.textContent = "مش متاح حاليًا";
          card.appendChild(sold);
        }
      }
    });
    var meta = document.querySelector(".pg-meta");
    if (meta && pageItems.length) {
      var rr = rangeOf(pageItems);
      meta.textContent = meta.textContent
        .replace(/^[٠-٩\d]+\s*صنف/, ar(pageItems.length) + " صنف")
        .replace(/من\s*[٠-٩\d]+\s*لـ\s*[٠-٩\d]+/, "من " + ar(rr.min) + " لـ " + ar(rr.max));
    }
  }).catch(function () { /* the page is already complete without this */ });
})();
