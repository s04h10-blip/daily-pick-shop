/* =====================================================================
   행쇼매 (HSM1004) — app.js
   순수 Vanilla JS · 빌드 없음 · GitHub Pages에서 바로 동작
   상품 데이터는 products.js 에서 수정하세요.
===================================================================== */
(function () {
  "use strict";

  /* ───────────── Config & data ───────────── */
  var CFG = window.HSM_CONFIG || {};
  var CATEGORIES = window.HSM_CATEGORIES || [];
  var PRODUCTS = (window.HSM_PRODUCTS || []).map(function (p, i) {
    p._index = i;
    return p;
  });
  var STORE = window.STORE_CONFIG || {};
  var STORE_URL = String(CFG.storeUrl || STORE.storeUrl || "").trim();

  var FREE_SHIP = Number(CFG.freeShippingThreshold) || 20000;
  var SHIP_FEE = CFG.defaultShippingFee == null ? 3000 : Number(CFG.defaultShippingFee);
  var RETURN_DAYS = Number(CFG.returnDays) || 7;
  var DEMO = CFG.demo !== false;
  var CART_KEY = "hsm_cart_v1";

  var QUICK_FILTERS = [
    { id: "budget", icon: "💸", label: "1만원대 이하", test: function (p) { return p.price <= 10000; } },
    { id: "discount30", icon: "🔥", label: "할인율 30%+", test: function (p) { return discountRate(p) >= 30; } },
    { id: "freeship", icon: "🚚", label: "무료배송", test: function (p) { return isFreeShipping(p); } }
  ];

  /* ───────────── Helpers ───────────── */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function won(n) { return Math.round(Number(n) || 0).toLocaleString("ko-KR") + "원"; }
  function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, ""); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function byId(id) { for (var i = 0; i < PRODUCTS.length; i++) if (PRODUCTS[i].id === id) return PRODUCTS[i]; return null; }
  function discountRate(p) {
    if (!p.originalPrice || p.originalPrice <= p.price) return 0;
    return Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100);
  }
  function optionsOf(p) {
    var list = (p.options && p.options.length) ? p.options : [{ label: "기본", addPrice: 0 }];
    return list.map(function (o) {
      if (typeof o === "string") return { label: o, addPrice: 0 };
      return { label: o.label || "기본", addPrice: Number(o.addPrice) || 0 };
    });
  }
  function optionPrice(p, optionIndex) {
    var opts = optionsOf(p);
    var o = opts[optionIndex] || opts[0];
    return p.price + (o.addPrice || 0);
  }
  function isFreeShipping(p) { return p.freeShipping === true || p.price >= FREE_SHIP; }
  function hasStore(p) {
    return typeof p.storeUrl === "string" && /^https?:\/\//i.test(p.storeUrl.trim()) && p.storeUrl.trim() !== "#demo";
  }
  /* 행쇼매 스마트스토어 대표 주소(STORE_CONFIG.storeUrl)로 여는 바로가기 링크 */
  function storeLinkHTML(label, cls) {
    if (!/^https?:\/\//i.test(STORE_URL)) return "";
    return '<a class="' + (cls || "btn btn-primary") + '" href="' + esc(STORE_URL) + '" target="_blank" rel="noopener noreferrer">' +
      esc(label || "행쇼매 스마트스토어 바로가기") + ' <span aria-hidden="true">↗</span></a>';
  }
  function storeUrlText() {
    return STORE_URL.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  }
  function shipBadgeHTML(p) {
    if (isFreeShipping(p)) return '<span class="ship-badge free">✓ 배송비 포함 · 무료배송</span>';
    return '<span class="ship-badge paid">✓ 배송비 포함 ' + won(p.price + SHIP_FEE) + "</span>";
  }

  /* ───────────── State ───────────── */
  var state = { category: "전체", query: "", sort: "price-asc", quick: {} };
  var detailState = { productId: null, optionIndex: 0, qty: 1 };
  var guideContext = null;
  var toastTimer = null;
  var searchScrolled = false;

  /* ───────────── Toast ───────────── */
  function showToast(msg) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2200);
  }

  /* ───────────── Overlay stack ───────────── */
  var overlayStack = [];
  var overlayFocus = {};

  function openOverlay(id, focusTarget) {
    var ov = document.getElementById(id);
    if (!ov || overlayStack.indexOf(id) >= 0) return;
    overlayFocus[id] = document.activeElement;
    ov.hidden = false;
    ov.style.zIndex = String(1000 + overlayStack.length);
    overlayStack.push(id);
    document.body.classList.add("lock");
    var target = (typeof focusTarget === "string" && $(focusTarget, ov)) || ov.querySelector(".modal, .cart-drawer") || ov;
    requestAnimationFrame(function () {
      try { target.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    });
  }
  function closeOverlay(id) {
    var ov = document.getElementById(id);
    if (!ov) return;
    var idx = overlayStack.indexOf(id);
    if (idx >= 0) overlayStack.splice(idx, 1);
    ov.hidden = true;
    ov.style.zIndex = "";
    if (!overlayStack.length) document.body.classList.remove("lock");
    var back = overlayFocus[id];
    delete overlayFocus[id];
    if (back && document.contains(back) && typeof back.focus === "function") {
      requestAnimationFrame(function () {
        try { back.focus({ preventScroll: true }); } catch (e) { /* noop */ }
      });
    }
  }

  /* ───────────── Cart storage ───────────── */
  var cart = loadCart();

  function loadCart() {
    try {
      var raw = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      var out = [];
      raw.forEach(function (it) {
        var p = byId(it.productId);
        var q = Math.floor(Number(it.qty));
        if (!p || !(q > 0)) return;
        var oi = Math.floor(Number(it.optionIndex)) || 0;
        if (oi < 0 || oi >= optionsOf(p).length) oi = 0;
        q = Math.min(q, 99);
        var found = out.filter(function (x) { return x.productId === it.productId && x.optionIndex === oi; })[0];
        if (found) found.qty = Math.min(99, found.qty + q);
        else out.push({ productId: it.productId, optionIndex: oi, qty: q });
      });
      return out;
    } catch (e) { return []; }
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* noop */ }
    updateCartUI();
    if (overlayStack.indexOf("cartOverlay") >= 0) renderCart();
    if (overlayStack.indexOf("checkoutOverlay") >= 0) renderCheckout();
  }
  function addToCart(productId, optionIndex, qty) {
    var p = byId(productId);
    if (!p) return;
    var oi = Math.max(0, Math.min(optionsOf(p).length - 1, Number(optionIndex) || 0));
    var q = Math.max(1, Math.min(99, Math.floor(Number(qty) || 1)));
    var found = cart.filter(function (x) { return x.productId === productId && x.optionIndex === oi; })[0];
    if (found) found.qty = Math.min(99, found.qty + q);
    else cart.push({ productId: productId, optionIndex: oi, qty: q });
    saveCart();
  }
  function cartLines() {
    return cart.map(function (it) {
      var p = byId(it.productId);
      var opt = optionsOf(p)[it.optionIndex] || optionsOf(p)[0];
      var unit = optionPrice(p, it.optionIndex);
      return { item: it, product: p, option: opt, unit: unit, lineTotal: unit * it.qty };
    });
  }
  function cartTotals() {
    var lines = cartLines();
    var subtotal = 0, count = 0, allFree = true;
    lines.forEach(function (l) {
      subtotal += l.lineTotal;
      count += l.item.qty;
      if (!isFreeShipping(l.product)) allFree = false;
    });
    var shipping = 0;
    if (lines.length && !allFree && subtotal < FREE_SHIP) shipping = SHIP_FEE;
    return {
      lines: lines, subtotal: subtotal, count: count, shipping: shipping, total: subtotal + shipping,
      remaining: Math.max(0, FREE_SHIP - subtotal)
    };
  }
  function summaryHTML(t) {
    return '<dl class="cart-summary">' +
      '<div><dt>총 상품금액 (' + t.count + '개)</dt><dd>' + won(t.subtotal) + '</dd></div>' +
      '<div><dt>배송비</dt><dd class="' + (t.shipping === 0 ? "free-text" : "") + '">' + (t.shipping === 0 ? "무료" : won(t.shipping)) + '</dd></div>' +
      '<div class="total"><dt>최종 결제예정금액</dt><dd>' + won(t.total) + '</dd></div>' +
      '</dl>';
  }
  function progressHTML(t) {
    if (t.shipping === 0) {
      return '<div class="cart-progress done">🎉 무료배송 조건을 달성했어요! 배송비 0원' +
        '<div class="cart-progress-bar"><i style="width:100%"></i></div></div>';
    }
    var pct = Math.min(100, Math.round((t.subtotal / FREE_SHIP) * 100));
    return '<div class="cart-progress">무료배송까지 <strong>' + won(t.remaining) + '</strong> 남았어요! (' + won(FREE_SHIP) + ' 이상 무료배송)' +
      '<div class="cart-progress-bar"><i style="width:' + pct + '%"></i></div></div>';
  }

  function updateCartUI() {
    var t = cartTotals();
    var badge = $("#cartBadge");
    if (badge) {
      badge.textContent = t.count > 99 ? "99+" : String(t.count);
      badge.hidden = t.count === 0;
    }
    var fc = $("#floatingCart");
    if (fc) {
      fc.hidden = t.count === 0;
      if (t.count > 0) {
        var c = $("#fcCount"), tot = $("#fcTotal");
        if (c) c.textContent = String(t.count);
        if (tot) tot.textContent = won(t.total);
      }
    }
  }

  /* ───────────── Filtering / sorting ───────────── */
  function filteredProducts() {
    var q = norm(state.query);
    var list = PRODUCTS.filter(function (p) {
      if (state.category !== "전체" && p.category !== state.category) return false;
      var ids = Object.keys(state.quick);
      for (var i = 0; i < ids.length; i++) {
        var qf = QUICK_FILTERS.filter(function (f) { return f.id === ids[i]; })[0];
        if (qf && state.quick[qf.id] && !qf.test(p)) return false;
      }
      if (!q) return true;
      var hay = [p.name, p.summary, p.category, p.compareNote, p.unitPrice, p.tag, p.valueBadge]
        .concat(optionsOf(p).map(function (o) { return o.label; })).join(" ");
      return norm(hay).indexOf(q) >= 0;
    });
    list.sort(function (a, b) {
      if (state.sort === "price-asc") return a.price - b.price || a._index - b._index;
      if (state.sort === "price-desc") return b.price - a.price || a._index - b._index;
      if (state.sort === "discount-desc") return discountRate(b) - discountRate(a) || a.price - b.price;
      return a._index - b._index;
    });
    return list;
  }

  /* ───────────── Render shop ───────────── */
  function renderCategories() {
    var wrap = $("#categoryTabs");
    if (!wrap) return;
    var cats = ["전체"].concat(CATEGORIES.filter(function (c) { return PRODUCTS.some(function (p) { return p.category === c; }); }));
    PRODUCTS.forEach(function (p) {
      if (cats.indexOf(p.category) < 0) cats.push(p.category);
    });
    wrap.innerHTML = cats.map(function (c) {
      var n = c === "전체" ? PRODUCTS.length : PRODUCTS.filter(function (p) { return p.category === c; }).length;
      return '<button type="button" class="cat-tab" role="tab" data-cat="' + esc(c) + '" aria-selected="' + (state.category === c) + '">' +
        esc(c) + ' <span class="count">' + n + '</span></button>';
    }).join("");
  }

  function renderQuickFilters() {
    var wrap = $("#quickFilters");
    if (!wrap) return;
    wrap.innerHTML = '<span class="quick-label">빠른 필터</span>' + QUICK_FILTERS.map(function (f) {
      return '<button type="button" class="quick-chip" data-quick="' + f.id + '" aria-pressed="' + (!!state.quick[f.id]) + '">' +
        '<span aria-hidden="true">' + f.icon + '</span>' + esc(f.label) + '</button>';
    }).join("");
  }

  function cardHTML(p) {
    var rate = discountRate(p);
    var badgeCls = p.valueBadge === "최저가 픽" ? "" : " hot";
    var discount = rate > 0
      ? '<span class="discount-badge"><strong>' + rate + '<small>%</small></strong><span>할인</span></span>'
      : "";
    var valueBadge = p.valueBadge ? '<span class="value-badge' + badgeCls + '">' + esc(p.valueBadge) + "</span>" : "";
    var tag = p.tag ? '<span class="card-tag">' + esc(p.tag) + "</span>" : "";
    var original = p.originalPrice && p.originalPrice > p.price
      ? '<span class="price-original">' + won(p.originalPrice) + "</span>"
      : "";
    return '<article class="product-card" data-product-id="' + esc(p.id) + '" tabindex="0" role="button" aria-label="' + esc(p.name) + ' 상세 보기">' +
      '<div class="card-media">' +
        '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" width="600" height="600" loading="lazy" />' +
        discount + valueBadge +
      "</div>" +
      '<div class="card-body">' +
        '<div class="card-meta"><span>' + esc(p.category) + "</span>" + tag + "</div>" +
        '<h3 class="card-name">' + esc(p.name) + "</h3>" +
        '<p class="card-summary">' + esc(p.summary) + "</p>" +
        '<div class="card-price">' + original +
          '<div class="price-sale">' + (rate > 0 ? '<span class="price-rate">' + rate + "%</span>" : "") +
          "<strong>" + won(p.price) + "</strong></div>" +
        "</div>" +
        (p.compareNote ? '<p class="card-compare">' + esc(p.compareNote) + "</p>" : "") +
        (p.unitPrice ? '<p class="card-unit"><b>단가</b> ' + esc(p.unitPrice) + "</p>" : "") +
        shipBadgeHTML(p) +
      "</div>" +
    "</article>";
  }

  function renderProducts() {
    var grid = $("#productGrid");
    var empty = $("#emptyState");
    var countEl = $("#resultCount");
    var activeEl = $("#activeFilter");
    if (!grid) return;

    var list = filteredProducts();
    grid.innerHTML = list.map(cardHTML).join("");
    if (empty) empty.hidden = list.length > 0;

    if (countEl) {
      countEl.innerHTML = state.query
        ? "‘" + esc(state.query) + "’ 검색 결과 <strong>" + list.length + "</strong>개"
        : "총 <strong>" + list.length + "</strong>개 상품";
    }

    // 검색 결과 수 (검색 바 안)
    var sc = $("#searchCount");
    if (sc) {
      sc.hidden = !state.query;
      sc.textContent = state.query ? list.length + "개 찾음" : "";
    }

    // 현재 적용된 필터 요약
    if (activeEl) {
      var parts = [];
      if (state.category !== "전체") parts.push(state.category);
      if (state.query) parts.push("검색 ‘" + state.query + "’");
      QUICK_FILTERS.forEach(function (f) { if (state.quick[f.id]) parts.push(f.label); });
      if (parts.length) {
        activeEl.innerHTML = "<span>" + esc(parts.join(" · ")) + "</span>" +
          '<button type="button" class="filter-reset" data-reset-filters>필터 초기화</button>';
      } else {
        activeEl.innerHTML = "";
      }
    }

    // 빈 결과 문구
    var em = $("#emptyMessage");
    if (em) {
      if (state.query) em.textContent = "‘" + state.query + "’에 맞는 상품이 없어요. 다른 검색어로 찾아보거나 전체 상품을 둘러보세요.";
      else em.textContent = "선택한 조건에 맞는 상품이 없어요. 필터를 초기화하고 전체 상품을 둘러보세요.";
    }
  }

  function renderAll() {
    renderCategories();
    renderQuickFilters();
    renderProducts();
    var sel = $("#sortSelect");
    if (sel) sel.value = state.sort;
  }

  function resetFilters() {
    state.category = "전체";
    state.query = "";
    state.quick = {};
    searchScrolled = false;
    var input = $("#searchInput");
    if (input) input.value = "";
    var clr = $("#searchClear");
    if (clr) clr.hidden = true;
    renderAll();
  }

  /* ───────────── Detail modal ───────────── */
  function detailHTML(p) {
    var rate = discountRate(p);
    var opts = optionsOf(p);
    var badgeCls = p.valueBadge === "최저가 픽" ? "" : " hot";
    var freeShip = isFreeShipping(p);
    var shipBoxBadge = shipBadgeHTML(p);
    var shipText = freeShip
      ? "이 상품은 단품으로도 무료배송이에요. (기본 배송비 " + won(SHIP_FEE) + " · " + won(FREE_SHIP) + " 이상 구매 시 무료배송)"
      : "단품 구매 시 배송비 " + won(SHIP_FEE) + " (배송비 포함 " + won(p.price + SHIP_FEE) + ") · " + won(FREE_SHIP) + " 이상 구매하면 무료배송!";

    return '<div class="detail-grid">' +
      '<div class="detail-media">' +
        '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" width="800" height="800" />' +
        (rate > 0 ? '<span class="discount-badge lg"><strong>' + rate + '<small>%</small></strong><span>할인</span></span>' : "") +
        (p.valueBadge ? '<span class="value-badge' + badgeCls + '">' + esc(p.valueBadge) + "</span>" : "") +
      "</div>" +
      '<div class="detail-info">' +
        '<div class="detail-meta"><span>' + esc(p.category) + "</span>" + (p.tag ? '<span class="card-tag">' + esc(p.tag) + "</span>" : "") + "</div>" +
        '<h2 id="detailTitle">' + esc(p.name) + "</h2>" +
        '<p class="detail-summary">' + esc(p.summary) + "</p>" +
        '<div class="detail-price">' +
          '<div class="detail-price-row">' +
            (p.originalPrice && p.originalPrice > p.price ? '<span class="price-original">' + won(p.originalPrice) + "</span>" : "") +
            (rate > 0 ? '<span class="price-rate">' + rate + "% 할인</span>" : "") +
          "</div>" +
          '<strong class="detail-sale">' + won(p.price) + "</strong>" +
        "</div>" +
        (p.compareNote ? '<p class="detail-compare"><span aria-hidden="true">💡</span> ' + esc(p.compareNote) + "</p>" : "") +
        (p.unitPrice ? '<p class="detail-unit"><b>단가 비교</b> · ' + esc(p.unitPrice) + "</p>" : "") +
        '<div class="detail-ship-box">' + shipBoxBadge + "<p>" + esc(shipText) + "</p></div>" +
        '<div class="detail-options">' +
          '<div class="detail-label">옵션 선택</div>' +
          '<div class="opt-list" role="radiogroup" aria-label="옵션 선택">' +
            opts.map(function (o, i) {
              return '<button type="button" class="opt-pill' + (i === 0 ? " selected" : "") + '" role="radio" aria-checked="' + (i === 0) + '" data-option-index="' + i + '">' +
                esc(o.label) + (o.addPrice > 0 ? ' <span class="opt-add">+' + won(o.addPrice) + "</span>" : "") + "</button>";
            }).join("") +
          "</div>" +
        "</div>" +
        '<div class="detail-buy-row">' +
          '<div class="qty-box" aria-label="수량 선택">' +
            '<button type="button" id="detailMinus" data-qty-act="minus" aria-label="수량 줄이기" disabled>−</button>' +
            '<span id="detailQty" aria-live="polite">1</span>' +
            '<button type="button" id="detailPlus" data-qty-act="plus" aria-label="수량 늘리기">+</button>' +
          "</div>" +
          '<div class="detail-line-total">총 <strong id="detailTotal">' + won(p.price) + "</strong></div>" +
        "</div>" +
        '<div class="detail-actions">' +
          '<button type="button" class="btn btn-outline" id="detailAddCart">장바구니 담기</button>' +
          '<button type="button" class="btn btn-primary" id="detailBuyNow">스마트스토어에서 구매하기</button>' +
        "</div>" +
        '<div class="detail-desc">' +
          "<h3>상품 설명</h3><p>" + esc(p.description) + "</p>" +
          (p.highlights && p.highlights.length ? "<h3>이런 점이 좋아요</h3><ul>" + p.highlights.map(function (h) { return "<li>" + esc(h) + "</li>"; }).join("") + "</ul>" : "") +
        "</div>" +
        '<div class="detail-policy">' +
          "<h3>배송 · 반품 안내</h3>" +
          "<ul>" +
            "<li>배송비: " + won(SHIP_FEE) + " (상품별 무료배송 또는 " + won(FREE_SHIP) + " 이상 구매 시 무료)</li>" +
            "<li>배송: 평일 오후 2시 이전 주문 시 2~3일 내 출고 (택배사 사정에 따라 달라질 수 있어요)</li>" +
            "<li>반품: 수령 후 " + RETURN_DAYS + "일 이내 미개봉 상품 (단순 변심 반품 배송비 " + won(SHIP_FEE) + ")</li>" +
          "</ul>" +
        "</div>" +
      "</div>" +
    "</div>";
  }

  function renderDetail() {
    var wrap = $("#detailContent");
    var p = byId(detailState.productId);
    if (!wrap || !p) return;
    wrap.innerHTML = detailHTML(p);
    var modal = $("#detailModal");
    if (modal) modal.scrollTop = 0;
    wrap.scrollTop = 0;
    updateDetailSelection();
  }

  function updateDetailSelection() {
    var p = byId(detailState.productId);
    if (!p) return;
    $$("#detailContent .opt-pill").forEach(function (el, i) {
      var on = i === detailState.optionIndex;
      el.classList.toggle("selected", on);
      el.setAttribute("aria-checked", on ? "true" : "false");
    });
    var qtyEl = $("#detailQty");
    if (qtyEl) qtyEl.textContent = String(detailState.qty);
    var totalEl = $("#detailTotal");
    if (totalEl) totalEl.textContent = won(optionPrice(p, detailState.optionIndex) * detailState.qty);
    var minus = $("#detailMinus");
    if (minus) minus.disabled = detailState.qty <= 1;
  }

  function openDetail(id) {
    var p = byId(id);
    if (!p) return;
    detailState.productId = id;
    detailState.optionIndex = 0;
    detailState.qty = 1;
    renderDetail();
    openOverlay("detailOverlay", "#detailModal");
  }

  /* ───────────── Info / guide modal ───────────── */
  function openGuide(product) {
    var wrap = $("#infoContent");
    if (!wrap) return;
    guideContext = product ? { productId: product.id, optionIndex: detailState.optionIndex, qty: detailState.qty } : null;
    wrap.innerHTML =
      '<div class="info-icon" aria-hidden="true">🛒</div>' +
      '<h2 id="infoTitle">스마트스토어 상품 등록 준비 중이에요</h2>' +
      '<p>' + (product ? "<strong>" + esc(product.name) + "</strong>은(는) " : "") + '아직 샘플 상품이에요. 상품 1개 이상 등록 후 <code>' + esc(storeUrlText()) + '</code> 주소가 활성화됩니다. 실제 상품별 URL이 생기면 <code>products.js</code>에 넣어 주세요.</p>' +
      '<p>지금은 아래 버튼으로 <strong>행쇼매 스마트스토어</strong>를 먼저 둘러볼 수 있어요. 이 상품의 ‘스마트스토어에서 구매하기’ 버튼은 상품별 주소가 연결되면 실제 구매 페이지로 열려요.</p>' +
      '<p class="guide-note">이 쇼핑몰은 샘플 상품·데모 가격으로 구성된 미리보기용 데모예요. 실제 결제·배송은 스마트스토어에서 이루어지며, 표시된 가격은 실제 시세와 다를 수 있어요.</p>' +
      '<div class="info-actions info-actions-stack">' +
        storeLinkHTML("행쇼매 스마트스토어 바로가기", "btn btn-primary") +
        (product ? '<button type="button" class="btn btn-outline" id="guideAddCart">장바구니에 담기</button>' : "") +
        '<button type="button" class="btn btn-ghost" data-close="infoOverlay">확인</button>' +
      "</div>";
    openOverlay("infoOverlay", ".info-modal");
  }

  function openInfo(kind) {
    var wrap = $("#infoContent");
    if (!wrap) return;
    guideContext = null;
    if (kind === "policy") {
      wrap.innerHTML =
        '<div class="info-icon" aria-hidden="true">📦</div>' +
        '<h2 id="infoTitle">배송·교환·반품 안내</h2>' +
        '<ul class="info-list">' +
          "<li><strong>배송비</strong><span>기본 " + won(SHIP_FEE) + " · " + won(FREE_SHIP) + " 이상 구매 시 무료배송 (무료배송 상품은 단품도 무료)</span></li>" +
          "<li><strong>배송 기간</strong><span>평일 오후 2시 이전 주문 시 2~3일 내 출고 (택배사 사정에 따라 달라질 수 있어요)</span></li>" +
          "<li><strong>반품</strong><span>수령 후 " + RETURN_DAYS + "일 이내 미개봉 상품 · 단순 변심 반품 배송비 " + won(SHIP_FEE) + "</span></li>" +
          "<li><strong>교환·환불</strong><span>상품 하자·오배송은 판매자 부담으로 교환 또는 환불해 드려요</span></li>" +
        "</ul>" +
        '<p class="guide-note">지금은 데모 쇼핑몰이라 실제 결제·배송은 이루어지지 않아요. 실제 판매·배송 정책은 스마트스토어 연동 후 판매자 정책에 따라 달라집니다.</p>' +
        '<div class="info-actions"><button type="button" class="btn btn-primary" data-close="infoOverlay">확인</button></div>';
    } else {
      var linked = PRODUCTS.filter(hasStore).length;
      wrap.innerHTML =
        '<div class="info-icon" aria-hidden="true">🔗</div>' +
        '<h2 id="infoTitle">스마트스토어 연동 안내</h2>' +
        '<p>행쇼매는 지금 <strong>샘플 상품·데모 가격</strong>으로 미리 보는 데모 쇼핑몰이에요. 네이버 스마트스토어 <strong>' + esc(storeUrlText()) + '</strong>가 연결돼 있고, 상품별 주소를 연결하면 ‘스마트스토어에서 구매하기’ 버튼이 실제 결제 페이지로 열려요.</p>' +
        '<ol class="guide-steps">' +
          "<li>네이버 스마트스토어(hsm1004)에 상품을 등록해요.</li>" +
          "<li>products.js의 각 상품 <b>storeUrl</b>에 상품 주소를 붙여넣어요.</li>" +
          "<li>깃허브에 다시 올리면(커밋·푸시) 1~2분 안에 ‘스마트스토어에서 구매하기’ 버튼이 실제 결제 페이지로 연결돼요.</li>" +
        "</ol>" +
        '<p class="info-status">현재 연결된 상품: ' + linked + " / " + PRODUCTS.length + "개 · 스토어 바로가기: " + esc(storeUrlText()) + "</p>" +
        '<p class="guide-note">실제 가격·단가·할인 문구도 products.js에서 실제 시세로 바꿔 주세요. 이 사이트는 외부 쇼핑몰의 최저가를 직접 검증하지 않으며, 표시된 가격은 모두 샘플(데모) 가격이에요.</p>' +
        '<div class="info-actions info-actions-stack">' +
          storeLinkHTML("행쇼매 스마트스토어 바로가기", "btn btn-primary") +
          '<button type="button" class="btn btn-ghost" data-close="infoOverlay">확인</button>' +
        "</div>";
    }
    openOverlay("infoOverlay", ".info-modal");
  }

  /* ───────────── Cart drawer ───────────── */
  function renderCart() {
    var body = $("#cartBody");
    var foot = $("#cartFoot");
    var countEl = $("#cartTitleCount");
    if (!body || !foot) return;
    var t = cartTotals();
    if (countEl) countEl.textContent = t.count ? t.count + "개" : "";

    if (!t.lines.length) {
      body.innerHTML =
        '<div class="cart-empty">' +
          '<div class="cart-empty-icon" aria-hidden="true">🛒</div>' +
          "<h3>장바구니가 비어 있어요</h3>" +
          "<p>알뜰한 생필품을 골라 담아 보세요.<br>" + won(FREE_SHIP) + " 이상 구매하면 무료배송이에요.</p>" +
          '<button type="button" class="btn btn-primary btn-sm" data-cart-empty-close>상품 보러 가기</button>' +
        "</div>";
      foot.hidden = true;
      foot.innerHTML = "";
      return;
    }

    body.innerHTML = progressHTML(t) +
      '<ul class="cart-list">' +
      t.lines.map(function (l, i) {
        return '<li class="cart-item" data-index="' + i + '">' +
          '<img src="' + esc(l.product.image) + '" alt="' + esc(l.product.name) + '" width="82" height="82" />' +
          '<div class="ci-info">' +
            '<button type="button" class="ci-name" data-cart-open="' + esc(l.product.id) + '">' + esc(l.product.name) + "</button>" +
            '<p class="ci-option">' + esc(l.option.label) + "</p>" +
            '<p class="ci-price">' + won(l.unit) + " × " + l.item.qty + "개</p>" +
            '<div class="ci-bottom">' +
              '<div class="qty-box sm" aria-label="수량 변경">' +
                '<button type="button" data-cart-act="dec" aria-label="수량 줄이기"' + (l.item.qty <= 1 ? " disabled" : "") + ">−</button>" +
                "<span>" + l.item.qty + "</span>" +
                '<button type="button" data-cart-act="inc" aria-label="수량 늘리기">+</button>' +
              "</div>" +
              '<button type="button" class="ci-remove" data-cart-act="remove">삭제</button>' +
            "</div>" +
          "</div>" +
          '<strong class="ci-total">' + won(l.lineTotal) + "</strong>" +
        "</li>";
      }).join("") +
      "</ul>";

    foot.hidden = false;
    foot.innerHTML = summaryHTML(t) +
      '<button type="button" class="btn btn-primary btn-block" id="checkoutBtn">주문서 미리보기 / 스마트스토어 연결 안내</button>' +
      '<button type="button" class="btn btn-ghost btn-block" id="cartContinueBtn">쇼핑 계속하기</button>';
  }

  /* ───────────── Checkout preview ───────────── */
  function renderCheckout() {
    var wrap = $("#checkoutContent");
    if (!wrap) return;
    var t = cartTotals();
    if (!t.lines.length) {
      wrap.innerHTML = '<div class="modal-heading"><p class="section-kicker">ORDER PREVIEW</p><h2 id="checkoutTitle">주문서 미리보기</h2></div><p class="modal-sub">장바구니가 비어 있어요.</p>';
      return;
    }

    var linkedLines = t.lines.filter(function (l) { return hasStore(l.product); });
    var demoCount = t.lines.length - linkedLines.length;

    var listHTML = '<ul class="checkout-list">' + t.lines.map(function (l) {
      return "<li>" +
        '<img src="' + esc(l.product.image) + '" alt="" width="44" height="44" />' +
        '<div class="cl-info"><strong>' + esc(l.product.name) + "</strong><span>" + esc(l.option.label) + " · " + l.item.qty + "개</span></div>" +
        '<span class="cl-total">' + won(l.lineTotal) + "</span>" +
      "</li>";
    }).join("") + "</ul>";

    var noticeHTML = "";
    var actionsHTML = "";

    if (linkedLines.length) {
      var groups = {};
      var order = [];
      linkedLines.forEach(function (l) {
        var u = l.product.storeUrl.trim();
        if (!groups[u]) { groups[u] = []; order.push(u); }
        groups[u].push(l.product.name);
      });
      noticeHTML = '<div class="checkout-notice connected"><h3>✅ 스마트스토어로 연결할 준비가 됐어요</h3>' +
        "<p>아래 버튼을 누르면 스마트스토어 상품 페이지가 새 창으로 열려요. 결제와 배송은 스마트스토어에서 진행됩니다.</p>" +
        (demoCount > 0 ? '<p class="notice-small">※ ' + demoCount + "개 상품은 아직 연동 전(샘플)이라 연결 버튼이 없어요.</p>" : "") +
        "</div>";
      actionsHTML = order.map(function (u, idx) {
        var names = groups[u];
        var label = "스마트스토어에서 구매하기";
        if (order.length > 1 || names.length > 1) {
          label += " · " + names[0] + (names.length > 1 ? " 외 " + (names.length - 1) + "개" : "");
        }
        return '<a class="btn btn-primary btn-block" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + " →</a>";
      }).join("") + storeLinkHTML("행쇼매 스마트스토어 바로가기", "btn btn-outline btn-block") +
        '<button type="button" class="btn btn-ghost btn-block" data-close="checkoutOverlay">장바구니로 돌아가기</button>';
    } else {
      noticeHTML = '<div class="checkout-notice demo">' +
        '<h3>🛠 아직 상품별 스마트스토어 주소가 연결되지 않았어요</h3>' +
        "<p>지금은 샘플 상품·데모 가격으로 구성된 데모 쇼핑몰이라 실제 결제가 진행되지 않아요. 상품 1개 이상 등록 후 <code>" + esc(storeUrlText()) + "</code> 주소가 활성화됩니다. 실제 상품별 URL이 생기면 <code>products.js</code>에 넣어 주세요.</p>" +
        "<ol>" +
          "<li>네이버 스마트스토어(hsm1004)에 상품을 등록해요.</li>" +
          "<li>products.js의 storeUrl에 상품 주소를 붙여넣어요.</li>" +
          "<li>다시 배포하면 ‘스마트스토어에서 구매하기’ 버튼이 실제 결제 페이지로 연결돼요.</li>" +
        "</ol>" +
        '<p class="notice-small">※ 표시된 가격은 모두 샘플(데모) 가격이며 실제 시세와 다를 수 있어요.</p>' +
        "</div>";
      actionsHTML = storeLinkHTML("행쇼매 스마트스토어 바로가기", "btn btn-primary btn-block") +
        '<button type="button" class="btn btn-ghost btn-block" data-close="checkoutOverlay">확인</button>' +
        '<button type="button" class="btn btn-ghost btn-block" data-close="checkoutOverlay" data-scroll-shop>쇼핑 계속하기</button>';
    }

    wrap.innerHTML =
      '<div class="modal-heading">' +
        '<p class="section-kicker">ORDER PREVIEW</p>' +
        '<h2 id="checkoutTitle">주문서 미리보기</h2>' +
        '<p class="modal-sub">주문 내용을 확인하고, 스마트스토어 연결 방법을 안내해 드려요.</p>' +
      "</div>" +
      listHTML +
      summaryHTML(t) +
      noticeHTML +
      '<div class="checkout-actions">' + actionsHTML + "</div>";
  }

  /* ───────────── Margin calculator ───────────── */
  function parseNum(v) {
    var n = parseFloat(String(v == null ? "" : v).replace(/,/g, "").replace(/[^\d.]/g, ""));
    return isFinite(n) ? n : 0;
  }
  function buildMarginProducts() {
    var sel = $("#mcProduct");
    if (!sel) return;
    sel.innerHTML = '<option value="">직접 입력</option>' + PRODUCTS.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + " — " + won(p.price) + "</option>";
    }).join("");
  }
  function computeMargin() {
    var cost = parseNum($("#mcCost") && $("#mcCost").value);
    var price = parseNum($("#mcPrice") && $("#mcPrice").value);
    var feePct = parseNum($("#mcFee") && $("#mcFee").value);
    var ship = parseNum($("#mcShip") && $("#mcShip").value);

    var fee = Math.round(price * feePct / 100);
    var profit = price - cost - fee - ship;
    var rate = price > 0 ? (profit / price) * 100 : 0;

    var hero = $("#marginHero");
    if (hero) hero.classList.toggle("negative", profit < 0);
    var profitEl = $("#mcProfit");
    if (profitEl) profitEl.textContent = (profit < 0 ? "−" : "") + won(Math.abs(profit));
    var rateEl = $("#mcRate");
    if (rateEl) rateEl.textContent = (rate > 0 ? "" : rate < 0 ? "−" : "") + Math.abs(rate).toFixed(1) + "%";

    var bd = $("#mcBreakdown");
    if (bd) {
      var rows = [
        { cls: "", label: "목표 판매가", val: "+" + won(price) },
        { cls: "minus", label: "도매 원가", val: "−" + won(cost) },
        { cls: "minus", label: "플랫폼 수수료 (" + feePct + "%)", val: "−" + won(fee) },
        { cls: "minus", label: "배송비 (내가 부담)", val: "−" + won(ship) },
        { cls: "row-total", label: "예상 순수익 (목표 판매가에서 남는 돈)", val: (profit < 0 ? "−" : "") + won(Math.abs(profit)) }
      ];
      bd.innerHTML = rows.map(function (r) {
        return '<li class="' + r.cls + '"><span>' + esc(r.label) + "</span><strong>" + r.val + "</strong></li>";
      }).join("");
    }

    var beEl = $("#mcBreakeven");
    var beNote = $("#mcBreakevenNote");
    var beCard = $("#mcBreakevenCard");
    if (feePct >= 100) {
      if (beEl) beEl.textContent = "계산 불가";
      if (beNote) beNote.textContent = "수수료율이 100% 이상이면 손익분기 가격을 계산할 수 없어요.";
      if (beCard) beCard.style.opacity = "0.75";
    } else {
      var breakeven = Math.ceil((cost + ship) / (1 - feePct / 100));
      if (beEl) beEl.textContent = won(breakeven);
      if (beNote) beNote.textContent = "이 가격 이상이어야 본전이에요 · 수수료 " + feePct + "% 반영";
      if (beCard) beCard.style.opacity = "1";
    }

    var warn = $("#mcWarn");
    if (warn) warn.hidden = !(profit < 0 && price > 0);
  }

  function bindMarginInputs() {
    var form = $("#marginForm");
    if (!form) return;
    var intIds = ["mcCost", "mcPrice", "mcShip"];
    intIds.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", function () {
        el.value = el.value.replace(/[^\d]/g, "").slice(0, 10);
        computeMargin();
      });
      el.addEventListener("blur", function () {
        if (el.value !== "") el.value = Number(el.value).toLocaleString("ko-KR");
        computeMargin();
      });
      el.addEventListener("focus", function () {
        el.value = el.value.replace(/,/g, "");
      });
    });
    var fee = $("#mcFee");
    if (fee) {
      fee.addEventListener("input", function () {
        fee.value = fee.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 6);
        computeMargin();
      });
      fee.addEventListener("blur", computeMargin);
    }
    var prod = $("#mcProduct");
    if (prod) {
      prod.addEventListener("change", function () {
        var p = byId(prod.value);
        if (p) {
          var priceEl = $("#mcPrice");
          if (priceEl) priceEl.value = String(p.price);
          computeMargin();
          showToast(p.name + " 판매가를 불러왔어요");
        }
      });
    }
  }

  /* ───────────── Events ───────────── */
  function bindEvents() {
    // Global delegated clicks
    document.addEventListener("click", function (e) {
      var closer = e.target.closest("[data-close]");
      if (closer) {
        var id = closer.getAttribute("data-close");
        closeOverlay(id);
        if (closer.hasAttribute("data-scroll-shop")) {
          if (overlayStack.indexOf("cartOverlay") >= 0) closeOverlay("cartOverlay");
          var shop = document.getElementById("shop");
          if (shop) shop.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }
      var marginBtn = e.target.closest("[data-open-margin]");
      if (marginBtn) {
        e.preventDefault();
        computeMargin();
        openOverlay("marginOverlay", ".modal");
        return;
      }
      var infoBtn = e.target.closest("[data-open-info]");
      if (infoBtn) {
        e.preventDefault();
        openInfo(infoBtn.getAttribute("data-open-info"));
        return;
      }
    });

    // Backdrop click closes that overlay
    $$(".overlay").forEach(function (ov) {
      ov.addEventListener("mousedown", function (e) {
        if (e.target === ov) closeOverlay(ov.id);
      });
    });

    // Escape closes top overlay
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && overlayStack.length) {
        closeOverlay(overlayStack[overlayStack.length - 1]);
      }
    });

    // Header search
    var searchToggle = $("#searchToggle");
    var searchBar = $("#searchBar");
    var searchInput = $("#searchInput");
    var searchClear = $("#searchClear");

    if (searchToggle && searchBar) {
      searchToggle.addEventListener("click", function () {
        var willOpen = searchBar.hidden;
        searchBar.hidden = !willOpen;
        searchToggle.setAttribute("aria-expanded", String(willOpen));
        if (willOpen && searchInput) searchInput.focus();
      });
    }
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        state.query = searchInput.value.trim();
        if (searchClear) searchClear.hidden = state.query.length === 0;
        if (!state.query) searchScrolled = false;
        renderProducts();
        if (state.query && !searchScrolled) {
          var shop = document.getElementById("shop");
          if (shop) {
            var r = shop.getBoundingClientRect();
            if (r.top > window.innerHeight - 140 || r.bottom < 90) {
              shop.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          }
          searchScrolled = true;
        }
      });
      searchInput.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && searchInput.value) {
          e.stopPropagation();
          searchInput.value = "";
          state.query = "";
          if (searchClear) searchClear.hidden = true;
          renderProducts();
        }
      });
    }
    if (searchClear) {
      searchClear.addEventListener("click", function () {
        if (searchInput) { searchInput.value = ""; searchInput.focus(); }
        state.query = "";
        searchScrolled = false;
        searchClear.hidden = true;
        renderProducts();
      });
    }

    // Category tabs
    var tabs = $("#categoryTabs");
    if (tabs) {
      tabs.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-cat]");
        if (!btn) return;
        state.category = btn.getAttribute("data-cat");
        renderCategories();
        renderProducts();
      });
    }

    // Quick filters
    var qf = $("#quickFilters");
    if (qf) {
      qf.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-quick]");
        if (!btn) return;
        var id = btn.getAttribute("data-quick");
        if (state.quick[id]) delete state.quick[id];
        else state.quick[id] = true;
        renderQuickFilters();
        renderProducts();
      });
    }

    // Active filter reset + empty reset
    var active = $("#activeFilter");
    if (active) {
      active.addEventListener("click", function (e) {
        if (e.target.closest("[data-reset-filters]")) resetFilters();
      });
    }
    var emptyReset = $("#emptyResetBtn");
    if (emptyReset) emptyReset.addEventListener("click", resetFilters);

    // Sort
    var sortSel = $("#sortSelect");
    if (sortSel) {
      sortSel.addEventListener("change", function () {
        state.sort = sortSel.value;
        renderProducts();
      });
    }

    // Product grid (open detail)
    var grid = $("#productGrid");
    if (grid) {
      grid.addEventListener("click", function (e) {
        var card = e.target.closest(".product-card");
        if (card) openDetail(card.getAttribute("data-product-id"));
      });
      grid.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        var card = e.target.closest(".product-card");
        if (!card) return;
        e.preventDefault();
        openDetail(card.getAttribute("data-product-id"));
      });
    }

    // Detail modal interactions
    var detailContent = $("#detailContent");
    if (detailContent) {
      detailContent.addEventListener("click", function (e) {
        var p = byId(detailState.productId);
        if (!p) return;
        var opt = e.target.closest("[data-option-index]");
        if (opt) {
          detailState.optionIndex = Number(opt.getAttribute("data-option-index")) || 0;
          updateDetailSelection();
          return;
        }
        var qtyBtn = e.target.closest("[data-qty-act]");
        if (qtyBtn) {
          if (qtyBtn.getAttribute("data-qty-act") === "plus") detailState.qty = Math.min(99, detailState.qty + 1);
          else detailState.qty = Math.max(1, detailState.qty - 1);
          updateDetailSelection();
          return;
        }
        if (e.target.closest("#detailAddCart")) {
          addToCart(p.id, detailState.optionIndex, detailState.qty);
          showToast("장바구니에 담았어요 · " + won(optionPrice(p, detailState.optionIndex) * detailState.qty));
          return;
        }
        if (e.target.closest("#detailBuyNow")) {
          if (hasStore(p)) {
            window.open(p.storeUrl.trim(), "_blank", "noopener,noreferrer");
          } else {
            openGuide(p);
          }
          return;
        }
      });
    }

    // Guide add-cart button (inside info modal)
    var infoContent = $("#infoContent");
    if (infoContent) {
      infoContent.addEventListener("click", function (e) {
        if (!e.target.closest("#guideAddCart") || !guideContext) return;
        addToCart(guideContext.productId, guideContext.optionIndex, guideContext.qty);
        closeOverlay("infoOverlay");
        showToast("장바구니에 담았어요");
      });
    }

    // Header cart button + floating cart
    var cartBtn = $("#cartOpenBtn");
    if (cartBtn) cartBtn.addEventListener("click", openCart);
    var floatBtn = $("#floatingCartBtn");
    if (floatBtn) floatBtn.addEventListener("click", openCart);

    // Cart drawer interactions
    var cartBody = $("#cartBody");
    if (cartBody) {
      cartBody.addEventListener("click", function (e) {
        if (e.target.closest("[data-cart-empty-close]")) {
          closeOverlay("cartOverlay");
          var shop = document.getElementById("shop");
          if (shop) shop.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        var openBtn = e.target.closest("[data-cart-open]");
        if (openBtn) {
          openDetail(openBtn.getAttribute("data-cart-open"));
          return;
        }
        var actBtn = e.target.closest("[data-cart-act]");
        if (!actBtn) return;
        var itemEl = actBtn.closest(".cart-item");
        if (!itemEl) return;
        var idx = Number(itemEl.getAttribute("data-index"));
        var it = cart[idx];
        if (!it) return;
        var act = actBtn.getAttribute("data-cart-act");
        if (act === "inc") {
          it.qty = Math.min(99, it.qty + 1);
          saveCart();
        } else if (act === "dec") {
          if (it.qty > 1) { it.qty -= 1; saveCart(); }
        } else if (act === "remove") {
          cart.splice(idx, 1);
          saveCart();
          showToast("장바구니에서 삭제했어요");
        }
      });
    }

    var cartFoot = $("#cartFoot");
    if (cartFoot) {
      cartFoot.addEventListener("click", function (e) {
        if (e.target.closest("#checkoutBtn")) {
          renderCheckout();
          openOverlay("checkoutOverlay", ".modal");
          return;
        }
        if (e.target.closest("#cartContinueBtn")) {
          closeOverlay("cartOverlay");
        }
      });
    }

    // Margin calculator inputs
    bindMarginInputs();
  }

  function openCart() {
    renderCart();
    openOverlay("cartOverlay", ".cart-drawer");
  }

  /* ───────────── Init ───────────── */
  function applyConfig() {
    $$("[data-brand-name]").forEach(function (el) { if (CFG.brandName) el.textContent = CFG.brandName; });
    $$("[data-brand-en]").forEach(function (el) { if (CFG.brandEn) el.textContent = CFG.brandEn; });
    if (/^https?:\/\//i.test(STORE_URL)) {
      $$("[data-store-link]").forEach(function (el) { el.setAttribute("href", STORE_URL); });
    }
    var note = $("#heroNote");
    if (note && !DEMO) note.hidden = true;
  }

  function init() {
    applyConfig();
    buildMarginProducts();
    bindEvents();
    renderAll();
    computeMargin();
    updateCartUI();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
