const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }
const initData = tg?.initData || "";

const state = {
  view: "market",
  category: "nft",
  kind: "rent",
  q: "",
  isAdmin: false,
  cardNumber: "",
  items: [],
  sort: "default",
  filters: {
    collection: null, model: null, background: null, symbol: null,
    priceMin: null, priceMax: null,
    numLength: "any", numDigits: {}, numUniqueMin: null, numMirror: false,
    unLength: "any", unDigits: "any", unUnderscore: "any",
  },
  options: { collections: [], models: [], backgrounds: [], symbols: [] },
  sheet: {
    type: null, selection: null, search: "",
    priceMin: "", priceMax: "",
    numLength: "any", numDigits: {}, numUniqueMin: null, numMirror: false,
    unLength: "any", unDigits: "any", unUnderscore: "any",
  },
};

const $grid      = document.getElementById("grid");
const $empty     = document.getElementById("empty");
const $fab       = document.getElementById("fab");
const $modal     = document.getElementById("modal");
const $form      = document.getElementById("add-form");
const $formErr   = document.getElementById("form-error");
const $kindSel   = document.getElementById("kind-select");
const $catSel    = document.getElementById("category-select");
const $daysFld   = document.getElementById("days-field");
const $search    = document.getElementById("search");
const $filters   = document.getElementById("filters");
const $sortBtn   = document.getElementById("sort-btn");
const $navMarket = document.getElementById("nav-market");
const $navMy     = document.getElementById("nav-my");
const $row       = document.querySelector(".row");
const $filtersRow= document.querySelector(".filters-row");
const $tabs      = document.getElementById("tabs");

const $overlay    = document.getElementById("sheet-overlay");
const $sheetTitle = document.getElementById("sheet-title");
const $sheetBody  = document.getElementById("sheet-body");
const $sheetClose = document.getElementById("sheet-close");
const $sheetReset = document.getElementById("sheet-reset");
const $sheetApply = document.getElementById("sheet-apply");

const $detailModal = document.getElementById("detail-modal");
const $detailBody  = document.getElementById("detail-body");

let lottieAnim = null;

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}), "X-Telegram-Init-Data": initData };
  const res = await fetch(path, { ...opts, headers });
  if (!res.ok) {
    let msg = `Ошибка ${res.status}`;
    try { msg = (await res.json()).detail || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => (
    { "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]
  ));
}

function formatPrice(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "0";
  return n % 1 === 0 ? String(n) : n.toFixed(2);
}

function pluralDays(n) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "день";
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return "дня";
  return "дней";
}

function showEmpty(text) {
  $grid.innerHTML = "";
  $empty.textContent = text;
  $empty.classList.remove("hidden");
}

function render() {
  if (!state.items.length) {
    showEmpty("Товара нет");
    return;
  }
  $empty.classList.add("hidden");
  $grid.innerHTML = state.items.map(it => {
    const badge = it.kind === "rent" ? `1–${it.rental_days} дн.` : "Продажа";
    const price = it.kind === "rent"
      ? `${formatPrice(it.price)} ₴ /день`
      : `${formatPrice(it.price)} ₴`;

    const img = it.preview_url
      ? `<img src="${escapeHtml(it.preview_url)}" alt="">`
      : `<div class="card-img-placeholder">🎁</div>`;

    let numberLine = "";
    if (it.category === "number") {
      numberLine = `<div class="card-number">${escapeHtml(it.number_value || it.number)}</div>`;
    } else if (it.category === "username") {
      numberLine = "";
    } else {
      numberLine = `<div class="card-number">#${escapeHtml(String(it.number))}</div>`;
    }

    let sub = "";
    if (it.category === "nft" && it.collection) sub = escapeHtml(it.collection);

    return `
      <div class="card" data-id="${it.id}">
        <div class="card-img-wrap">
          ${img}
          <span class="badge">${badge}</span>
        </div>
        <div class="card-body">
          <div class="card-title">${escapeHtml(it.title)}</div>
          ${numberLine}
          ${sub ? `<div class="card-coll">${sub}</div>` : ""}
          <button class="card-btn">${price}</button>
        </div>
      </div>
    `;
  }).join("");
  $grid.querySelectorAll(".card").forEach(card => {
    card.addEventListener("click", () => openDetail(Number(card.dataset.id)));
  });
}

function renderMyOrders() {
  if (!state.items.length) {
    showEmpty("У вас нет арендованных товаров");
    return;
  }
  $empty.classList.add("hidden");
  $grid.innerHTML = state.items.map(it => {
    const badge = it.kind === "rent"
      ? `${it.days} ${pluralDays(it.days)}`
      : "Куплено";
    const date = it.created_at ? it.created_at.slice(0, 10) : "";
    const img = it.preview_url
      ? `<img src="${escapeHtml(it.preview_url)}" alt="">`
      : `<div class="card-img-placeholder">🎁</div>`;
    let numberLine = "";
    if (it.category === "number") {
      numberLine = `<div class="card-number">${escapeHtml(it.number || "")}</div>`;
    } else if (it.category === "nft") {
      numberLine = `<div class="card-number">#${escapeHtml(String(it.number || ""))}</div>`;
    }
    return `
      <div class="card">
        <div class="card-img-wrap">
          ${img}
          <span class="badge">${badge}</span>
        </div>
        <div class="card-body">
          <div class="card-title">${escapeHtml(it.title || "")}</div>
          ${numberLine}
          <div class="card-coll">${formatPrice(it.amount)} ₴ · ${escapeHtml(date)}</div>
        </div>
      </div>
    `;
  }).join("");
}

async function loadMe() {
  try {
    const me = await api("/api/me");
    state.isAdmin = !!me.is_admin;
    state.cardNumber = me.card_number || "";
    console.log("[me]", me, "| initData.length =", initData.length);
    if (state.isAdmin) {
      $fab.classList.remove("hidden");
    } else {
      $fab.classList.add("hidden");
    }
  } catch (e) { console.error("[loadMe] error:", e); }
}

async function loadFilters() {
  try {
    const data = await api(
      "/api/filters?category=" + encodeURIComponent(state.category) +
      "&kind=" + encodeURIComponent(state.kind)
    );
    state.options = data;
  } catch (e) { console.error(e); }
}

async function loadListings() {
  const p = new URLSearchParams();
  p.set("category", state.category);
  p.set("kind", state.kind);
  if (state.q) p.set("q", state.q);
  if (state.sort) p.set("sort", state.sort);
  if (state.filters.collection) p.set("collection", state.filters.collection);
  if (state.filters.model) p.set("model", state.filters.model);
  if (state.filters.background) p.set("background", state.filters.background);
  if (state.filters.symbol) p.set("symbol", state.filters.symbol);
  if (state.filters.priceMin !== null) p.set("price_min", String(state.filters.priceMin));
  if (state.filters.priceMax !== null) p.set("price_max", String(state.filters.priceMax));
  if (state.category === "number") {
    if (state.filters.numLength && state.filters.numLength !== "any")
      p.set("num_length", state.filters.numLength);
    if (Object.keys(state.filters.numDigits).length)
      p.set("num_digits", JSON.stringify(state.filters.numDigits));
    if (state.filters.numUniqueMin)
      p.set("num_unique_min", String(state.filters.numUniqueMin));
    if (state.filters.numMirror) p.set("num_mirror", "true");
  }
  if (state.category === "username") {
    if (state.filters.unLength && state.filters.unLength !== "any")
      p.set("un_length", state.filters.unLength);
    if (state.filters.unDigits && state.filters.unDigits !== "any")
      p.set("un_digits", state.filters.unDigits);
    if (state.filters.unUnderscore && state.filters.unUnderscore !== "any")
      p.set("un_underscore", state.filters.unUnderscore);
  }
  try {
    const data = await api("/api/listings?" + p.toString());
    state.items = data.items;
    render();
  } catch (e) { console.error(e); }
}

async function loadMyOrders() {
  try {
    const data = await api("/api/my-orders");
    state.items = data.items || [];
    renderMyOrders();
  } catch (e) { console.error(e); }
}

async function switchView(newView) {
  if (state.view === newView) return;
  state.view = newView;
  $navMarket.classList.toggle("active", newView === "market");
  $navMy.classList.toggle("active", newView === "my");
  const marketHidden = newView === "my";
  $row.classList.toggle("hidden", marketHidden);
  $filtersRow.classList.toggle("hidden", marketHidden);
  $tabs.classList.toggle("hidden", marketHidden);
  $fab.classList.toggle("hidden", marketHidden || !state.isAdmin);
  if (newView === "my") await loadMyOrders();
  else await loadListings();
}

/* ─────────── Чипы ─────────── */

function getChipValue(key) {
  if (key === "collection") return state.filters.collection;
  if (key === "model") return state.filters.model;
  if (key === "background") return state.filters.background;
  if (key === "symbol") return state.filters.symbol;
  if (key === "price") {
    if (state.filters.priceMin !== null || state.filters.priceMax !== null) {
      return `${state.filters.priceMin ?? 0}–${state.filters.priceMax ?? "∞"}`;
    }
    return null;
  }
  if (key === "params") {
    const f = state.filters;
    if (state.category === "number") {
      const active = f.numLength !== "any" || Object.keys(f.numDigits).length > 0 ||
                     f.numUniqueMin !== null || f.numMirror;
      return active ? "активно" : null;
    }
    if (state.category === "username") {
      const active = f.unLength !== "any" || f.unDigits !== "any" || f.unUnderscore !== "any";
      return active ? "активно" : null;
    }
  }
  return null;
}

function renderChips() {
  const chips = [];
  if (state.category === "nft") {
    chips.push({ key: "collection", base: "Коллекция" });
    chips.push({ key: "model", base: "Модель" });
    chips.push({ key: "background", base: "Фон" });
    if (state.kind === "sale") chips.push({ key: "symbol", base: "Символ" });
    chips.push({ key: "price", base: "Цена" });
  } else if (state.category === "number") {
    chips.push({ key: "price", base: "Цена" });
    chips.push({ key: "params", base: "Параметры" });
  } else {
    chips.push({ key: "price", base: "Цена" });
    chips.push({ key: "params", base: "Параметры" });
  }
  $filters.innerHTML = chips.map(c => {
    const val = getChipValue(c.key);
    const active = !!val;
    const label = active ? `${c.base} · ${val}` : c.base;
    return `<button class="chip ${active ? "active" : ""}" data-filter="${c.key}"><span class="chip-label">${escapeHtml(label)}</span></button>`;
  }).join("");
  $filters.querySelectorAll(".chip").forEach(chip => {
    chip.addEventListener("click", () => openSheet(chip.dataset.filter));
  });
}

/* ─────────── Шторка ─────────── */

function openSheet(type) {
  state.sheet.type = type;
  state.sheet.selection = null;
  state.sheet.search = "";
  state.sheet.priceMin = state.filters.priceMin !== null ? String(state.filters.priceMin) : "";
  state.sheet.priceMax = state.filters.priceMax !== null ? String(state.filters.priceMax) : "";
  state.sheet.numLength = state.filters.numLength;
  state.sheet.numDigits = { ...state.filters.numDigits };
  state.sheet.numUniqueMin = state.filters.numUniqueMin;
  state.sheet.numMirror = state.filters.numMirror;
  state.sheet.unLength = state.filters.unLength;
  state.sheet.unDigits = state.filters.unDigits;
  state.sheet.unUnderscore = state.filters.unUnderscore;

  if (type === "collection") state.sheet.selection = state.filters.collection;
  if (type === "model")      state.sheet.selection = state.filters.model;
  if (type === "background") state.sheet.selection = state.filters.background;
  if (type === "symbol")     state.sheet.selection = state.filters.symbol;

  renderSheet();
  $overlay.classList.remove("hidden");
  requestAnimationFrame(() => $overlay.classList.add("open"));
}

function closeSheet() {
  $overlay.classList.remove("open");
  setTimeout(() => $overlay.classList.add("hidden"), 220);
}

function renderSheet() {
  const t = state.sheet.type;
  const titles = {
    collection: "Коллекция", model: "Модель", background: "Фон",
    symbol: "Символ", price: "Цена", params: "Параметры", sort: "Сортировка",
  };
  $sheetTitle.textContent = titles[t] || "Фильтр";
  if (t === "collection") renderCollectionSheet();
  else if (t === "model") renderModelSheet();
  else if (t === "background") renderBackgroundSheet();
  else if (t === "symbol") renderSymbolSheet();
  else if (t === "price") renderPriceSheet();
  else if (t === "params") renderParamsSheet();
  else if (t === "sort") renderSortSheet();
}

function bindListItems() {
  $sheetBody.querySelectorAll(".sheet-item").forEach(el => {
    el.addEventListener("click", () => {
      const name = el.dataset.name;
      if (state.sheet.selection && state.sheet.selection.toLowerCase() === name.toLowerCase()) {
        state.sheet.selection = null;
      } else {
        state.sheet.selection = name;
      }
      $sheetBody.querySelectorAll(".sheet-item").forEach(x => {
        const sel = state.sheet.selection
          && x.dataset.name.toLowerCase() === state.sheet.selection.toLowerCase();
        x.classList.toggle("selected", !!sel);
      });
    });
  });
}

function listItemHtml(item, selected, thumbHtml) {
  return `
    <div class="sheet-item ${selected ? "selected" : ""}" data-name="${escapeHtml(item.name)}">
      ${thumbHtml}
      <div class="name">${escapeHtml(item.name)}</div>
      <div class="check">✓</div>
    </div>
  `;
}

function renderCollectionSheet() {
  const list = state.options.collections || [];
  const q = state.sheet.search.trim().toLowerCase();
  const shown = q ? list.filter(c => c.name.toLowerCase().includes(q)) : list;
  $sheetBody.innerHTML = `
    <input id="sheet-search" class="sheet-search" type="text"
           placeholder="Поиск коллекции" value="${escapeHtml(state.sheet.search)}" />
    <div id="sheet-list">
      ${shown.length ? shown.map(c => listItemHtml(c,
        state.sheet.selection && c.name.toLowerCase() === state.sheet.selection.toLowerCase(),
        c.icon ? `<div class="thumb" style="background-image:url('${escapeHtml(c.icon)}')"></div>`
               : `<div class="thumb">🎁</div>`
      )).join("") : `<div class="sheet-empty">Нет коллекций</div>`}
    </div>
  `;
  const searchEl = document.getElementById("sheet-search");
  searchEl.addEventListener("input", () => {
    state.sheet.search = searchEl.value;
    const listEl = document.getElementById("sheet-list");
    const qq = state.sheet.search.trim().toLowerCase();
    const ss = qq ? list.filter(c => c.name.toLowerCase().includes(qq)) : list;
    listEl.innerHTML = ss.length ? ss.map(c => listItemHtml(c,
      state.sheet.selection && c.name.toLowerCase() === state.sheet.selection.toLowerCase(),
      c.icon ? `<div class="thumb" style="background-image:url('${escapeHtml(c.icon)}')"></div>`
             : `<div class="thumb">🎁</div>`
    )).join("") : `<div class="sheet-empty">Ничего не найдено</div>`;
    bindListItems();
  });
  bindListItems();
}

function renderModelSheet() {
  const coll = state.filters.collection;
  if (!coll) {
    $sheetBody.innerHTML = `<div class="sheet-empty">Сначала выберите коллекцию</div>`;
    return;
  }
  const models = (state.options.models || []).filter(m =>
    (m.collection || "").toLowerCase() === coll.toLowerCase()
  );
  const seen = new Set();
  const uniq = models.filter(m => {
    const k = m.name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!uniq.length) {
    $sheetBody.innerHTML = `<div class="sheet-empty">В этой коллекции нет моделей</div>`;
    return;
  }
  $sheetBody.innerHTML = uniq.map(m => listItemHtml(m,
    state.sheet.selection && m.name.toLowerCase() === state.sheet.selection.toLowerCase(),
    `<div class="thumb">🎁</div>`
  )).join("");
  bindListItems();
}

function renderBackgroundSheet() {
  const list = state.options.backgrounds || [];
  if (!list.length) {
    $sheetBody.innerHTML = `<div class="sheet-empty">Нет фонов</div>`;
    return;
  }
  $sheetBody.innerHTML = list.map(b => listItemHtml(b,
    state.sheet.selection && b.name.toLowerCase() === state.sheet.selection.toLowerCase(),
    `<div class="thumb" style="background:${escapeHtml(b.color)}"></div>`
  )).join("");
  bindListItems();
}

function renderSymbolSheet() {
  const list = state.options.symbols || [];
  if (!list.length) {
    $sheetBody.innerHTML = `<div class="sheet-empty">Нет символов</div>`;
    return;
  }
  const q = state.sheet.search.trim().toLowerCase();
  const shown = q ? list.filter(s => s.name.toLowerCase().includes(q)) : list;
  $sheetBody.innerHTML = `
    <input id="sheet-search" class="sheet-search" type="text"
           placeholder="Поиск символа" value="${escapeHtml(state.sheet.search)}" />
    <div id="sheet-list">
      ${shown.length ? shown.map(s => listItemHtml(s,
        state.sheet.selection && s.name.toLowerCase() === state.sheet.selection.toLowerCase(),
        s.icon ? `<div class="thumb" style="background-image:url('${escapeHtml(s.icon)}')"></div>`
               : `<div class="thumb">★</div>`
      )).join("") : `<div class="sheet-empty">Ничего не найдено</div>`}
    </div>
  `;
  const searchEl = document.getElementById("sheet-search");
  searchEl.addEventListener("input", () => {
    state.sheet.search = searchEl.value;
    const listEl = document.getElementById("sheet-list");
    const qq = state.sheet.search.trim().toLowerCase();
    const ss = qq ? list.filter(s => s.name.toLowerCase().includes(qq)) : list;
    listEl.innerHTML = ss.length ? ss.map(s => listItemHtml(s,
      state.sheet.selection && s.name.toLowerCase() === state.sheet.selection.toLowerCase(),
      s.icon ? `<div class="thumb" style="background-image:url('${escapeHtml(s.icon)}')"></div>`
             : `<div class="thumb">★</div>`
    )).join("") : `<div class="sheet-empty">Ничего не найдено</div>`;
    bindListItems();
  });
  bindListItems();
}

function renderPriceSheet() {
  const note = state.kind === "rent" ? "Цена аренды за день, ₴" : "Цена покупки, ₴";
  $sheetBody.innerHTML = `
    <div class="price-note">${note}</div>
    <div class="price-inputs">
      <label class="price-field">
        <span>От</span>
        <input id="price-min" type="number" min="0" step="1" placeholder="0"
               value="${escapeHtml(state.sheet.priceMin)}" />
      </label>
      <div class="price-dash">—</div>
      <label class="price-field">
        <span>До</span>
        <input id="price-max" type="number" min="0" step="1" placeholder="∞"
               value="${escapeHtml(state.sheet.priceMax)}" />
      </label>
    </div>
  `;
  document.getElementById("price-min").addEventListener("input", e => { state.sheet.priceMin = e.target.value; });
  document.getElementById("price-max").addEventListener("input", e => { state.sheet.priceMax = e.target.value; });
}

function renderParamsSheet() {
  if (state.category === "number") {
    $sheetTitle.textContent = "НОМЕРА";
    renderNumberParamsSheet();
  } else if (state.category === "username") {
    $sheetTitle.textContent = "ЮЗЕРНЕЙМЫ";
    renderUsernameParamsSheet();
  }
}

function renderNumberParamsSheet() {
  const s = state.sheet;
  const lengths = [
    ["any", "Без разницы"],
    ["short", "Короткие (менее 4 цифр)"],
    ["long", "Длинные (от 4 цифр)"],
  ];
  const digitsHtml = [0,1,2,3,4,5,6,7,8,9].map(d => {
    const mode = s.numDigits[String(d)] || "any";
    const cls = mode === "must" ? "must" : mode === "mustnot" ? "mustnot" : "";
    return `<button class="digit-btn ${cls}" data-digit="${d}">${d}</button>`;
  }).join("");
  const uniqueOpts = ["0","1","2","3","4","5","6","7","8","9","10"];
  const uniqueHtml = uniqueOpts.map(v => {
    const isSel = (v === "0" && s.numUniqueMin === null) ||
                  (v !== "0" && s.numUniqueMin === Number(v));
    return `<button class="unique-btn ${isSel ? "selected" : ""}" data-unique="${v}">${v === "0" ? "—" : v}</button>`;
  }).join("");

  $sheetBody.innerHTML = `
    <div class="param-section">
      <div class="param-title">Длина</div>
      ${lengths.map(([k, label]) => `
        <div class="sheet-item ${s.numLength === k ? "selected" : ""}" data-length="${k}">
          <div class="name">${label}</div>
          <div class="check">✓</div>
        </div>
      `).join("")}
    </div>

    <div class="param-section">
      <div class="param-title">Наличие цифр</div>
      <div class="param-hint">Нажимайте на цифру: без разницы → должна быть → не должна быть</div>
      <div class="digit-grid" id="digit-grid">${digitsHtml}</div>
      <div class="digit-legend">
        <span><i class="dot green"></i> Должна быть</span>
        <span><i class="dot red"></i> Не должна быть</span>
      </div>
    </div>

    <div class="param-section">
      <div class="param-title">Уникальных цифр (минимум)</div>
      <div class="unique-grid" id="unique-grid">${uniqueHtml}</div>
      <div class="param-hint">«—» — без разницы</div>
    </div>

    <div class="param-section">
      <label class="toggle-row">
        <div>
          <div class="param-title">Зеркальные половины</div>
          <div class="param-hint">число читается одинаково в обе стороны (1234-4321)</div>
        </div>
        <input type="checkbox" id="mirror-check" ${s.numMirror ? "checked" : ""} />
      </label>
    </div>
  `;

  $sheetBody.querySelectorAll("[data-length]").forEach(el => {
    el.addEventListener("click", () => {
      s.numLength = el.dataset.length;
      $sheetBody.querySelectorAll("[data-length]").forEach(x =>
        x.classList.toggle("selected", x.dataset.length === s.numLength));
    });
  });

  $sheetBody.querySelectorAll(".digit-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const d = btn.dataset.digit;
      const cur = s.numDigits[d] || "any";
      const next = cur === "any" ? "must" : cur === "must" ? "mustnot" : "any";
      if (next === "any") delete s.numDigits[d];
      else s.numDigits[d] = next;
      btn.classList.remove("must", "mustnot");
      if (next === "must") btn.classList.add("must");
      if (next === "mustnot") btn.classList.add("mustnot");
    });
  });

  $sheetBody.querySelectorAll(".unique-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const v = btn.dataset.unique;
      s.numUniqueMin = v === "0" ? null : Number(v);
      $sheetBody.querySelectorAll(".unique-btn").forEach(x => x.classList.remove("selected"));
      btn.classList.add("selected");
    });
  });

  const mirrorEl = document.getElementById("mirror-check");
  mirrorEl.addEventListener("change", () => { s.numMirror = mirrorEl.checked; });
}

function renderUsernameParamsSheet() {
  const s = state.sheet;
  const lengths = ["4","5","6","7","8","9","10+"];
  const digitsModes = [
    ["any", "Без разницы"],
    ["only_with", "Только с ними"],
    ["only_without", "Только без них"],
  ];
  const underscoreModes = [
    ["any", "Без разницы"],
    ["only_with", "Только с ними"],
    ["only_without", "Только без них"],
  ];

  $sheetBody.innerHTML = `
    <div class="param-section">
      <div class="param-title">Длина</div>
      <div class="length-grid" id="length-grid">
        ${lengths.map(v => `
          <button class="length-btn ${s.unLength === v ? "selected" : ""}" data-length="${v}">${v}</button>
        `).join("")}
      </div>
      <div class="length-hint">символов в юзернейме</div>
    </div>

    <div class="param-section">
      <div class="param-title">Цифры в никнейме</div>
      <div class="radio-list" id="digits-list">
        ${digitsModes.map(([k, label]) => `
          <div class="radio-item ${s.unDigits === k ? "selected" : ""}" data-mode="${k}">
            <span>${label}</span>
            <span class="radio-check">✓</span>
          </div>
        `).join("")}
      </div>
    </div>

    <div class="param-section">
      <div class="param-title">Символ «_»</div>
      <div class="radio-list" id="underscore-list">
        ${underscoreModes.map(([k, label]) => `
          <div class="radio-item ${s.unUnderscore === k ? "selected" : ""}" data-mode="${k}">
            <span>${label}</span>
            <span class="radio-check">✓</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;

  $sheetBody.querySelectorAll(".length-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const v = btn.dataset.length;
      s.unLength = (s.unLength === v) ? "any" : v;
      $sheetBody.querySelectorAll(".length-btn").forEach(x =>
        x.classList.toggle("selected", x.dataset.length === s.unLength));
    });
  });

  $sheetBody.querySelectorAll("#digits-list .radio-item").forEach(el => {
    el.addEventListener("click", () => {
      s.unDigits = el.dataset.mode;
      $sheetBody.querySelectorAll("#digits-list .radio-item").forEach(x =>
        x.classList.toggle("selected", x.dataset.mode === s.unDigits));
    });
  });

  $sheetBody.querySelectorAll("#underscore-list .radio-item").forEach(el => {
    el.addEventListener("click", () => {
      s.unUnderscore = el.dataset.mode;
      $sheetBody.querySelectorAll("#underscore-list .radio-item").forEach(x =>
        x.classList.toggle("selected", x.dataset.mode === s.unUnderscore));
    });
  });
}

function renderSortSheet() {
  const opts = [
    ["default", "По умолчанию"],
    ["updated", "Сначала недавно обновлённые"],
    ["price_asc", "Цена: сначала дешевле"],
    ["rent_days_asc", "Длительность аренды: по возрастанию"],
    ["rent_days_desc", "Длительность аренды: по убыванию"],
    ["number_asc", "Номер NFT: по возрастанию"],
    ["number_desc", "Номер NFT: по убыванию"],
  ];
  $sheetBody.innerHTML = opts.map(([k, label]) => `
    <div class="sheet-item ${state.sort === k ? "selected" : ""}" data-sort="${k}">
      <div class="name">${label}</div>
      <div class="check">✓</div>
    </div>
  `).join("");
  $sheetBody.querySelectorAll(".sheet-item").forEach(el => {
    el.addEventListener("click", () => {
      state.sort = el.dataset.sort;
      $sheetBody.querySelectorAll(".sheet-item").forEach(x =>
        x.classList.toggle("selected", x.dataset.sort === state.sort));
    });
  });
}

function applySheet() {
  const t = state.sheet.type;
  if (t === "collection") {
    state.filters.collection = state.sheet.selection;
    if (state.filters.model) {
      const coll = state.filters.collection;
      const ok = coll && (state.options.models || []).some(m =>
        m.name.toLowerCase() === state.filters.model.toLowerCase() &&
        (m.collection || "").toLowerCase() === coll.toLowerCase()
      );
      if (!ok) state.filters.model = null;
    }
  } else if (t === "model") {
    state.filters.model = state.sheet.selection;
  } else if (t === "background") {
    state.filters.background = state.sheet.selection;
  } else if (t === "symbol") {
    state.filters.symbol = state.sheet.selection;
  } else if (t === "price") {
    const minRaw = state.sheet.priceMin.trim();
    const maxRaw = state.sheet.priceMax.trim();
    const min = minRaw === "" ? null : Number(minRaw);
    const max = maxRaw === "" ? null : Number(maxRaw);
    state.filters.priceMin = (min !== null && Number.isFinite(min)) ? min : null;
    state.filters.priceMax = (max !== null && Number.isFinite(max)) ? max : null;
  } else if (t === "params") {
    if (state.category === "number") {
      state.filters.numLength = state.sheet.numLength;
      state.filters.numDigits = { ...state.sheet.numDigits };
      state.filters.numUniqueMin = state.sheet.numUniqueMin;
      state.filters.numMirror = state.sheet.numMirror;
    } else if (state.category === "username") {
      state.filters.unLength = state.sheet.unLength;
      state.filters.unDigits = state.sheet.unDigits;
      state.filters.unUnderscore = state.sheet.unUnderscore;
    }
  }
  closeSheet();
  renderChips();
  loadListings();
}

function resetSheet() {
  const t = state.sheet.type;
  if (t === "collection") {
    state.sheet.selection = null;
    state.filters.collection = null;
    state.filters.model = null;
  } else if (t === "model") {
    state.sheet.selection = null;
    state.filters.model = null;
  } else if (t === "background") {
    state.sheet.selection = null;
    state.filters.background = null;
  } else if (t === "symbol") {
    state.sheet.selection = null;
    state.filters.symbol = null;
  } else if (t === "price") {
    state.sheet.priceMin = "";
    state.sheet.priceMax = "";
    state.filters.priceMin = null;
    state.filters.priceMax = null;
  } else if (t === "params") {
    if (state.category === "number") {
      state.sheet.numLength = "any";
      state.sheet.numDigits = {};
      state.sheet.numUniqueMin = null;
      state.sheet.numMirror = false;
      state.filters.numLength = "any";
      state.filters.numDigits = {};
      state.filters.numUniqueMin = null;
      state.filters.numMirror = false;
    } else if (state.category === "username") {
      state.sheet.unLength = "any";
      state.sheet.unDigits = "any";
      state.sheet.unUnderscore = "any";
      state.filters.unLength = "any";
      state.filters.unDigits = "any";
      state.filters.unUnderscore = "any";
    }
  } else if (t === "sort") {
    state.sort = "default";
  }
  closeSheet();
  renderChips();
  loadListings();
}

$sortBtn.addEventListener("click", () => openSheet("sort"));
$sheetClose.addEventListener("click", closeSheet);
$sheetApply.addEventListener("click", applySheet);
$sheetReset.addEventListener("click", resetSheet);
$overlay.addEventListener("click", e => { if (e.target === $overlay) closeSheet(); });

/* ─────────── Детали ─────────── */

function openDetail(id) {
  $detailModal.classList.remove("hidden");
  $detailBody.innerHTML = `<div class="sheet-empty">Загрузка...</div>`;
  loadDetail(id);
}

function closeDetail() {
  if (lottieAnim) {
    try { lottieAnim.destroy(); } catch (e) {}
    lottieAnim = null;
  }
  $detailModal.classList.add("hidden");
}

async function loadDetail(id) {
  try {
    const item = await api(`/api/listings/${id}`);
    if (item.kind === "rent") renderRentDetail(item);
    else renderSaleDetail(item);
  } catch (e) {
    $detailBody.innerHTML = `<div class="sheet-empty">${escapeHtml(e.message || "Товар недоступен")}</div>`;
  }
}

function tagsHtml(item) {
  const parts = [];
  if (item.collection) parts.push(item.collection);
  if (item.background) parts.push(item.background);
  if (item.symbol) parts.push(item.symbol);
  if (!parts.length) return "";
  return `<div class="detail-tags">${parts.map(p =>
    `<span class="tag">${escapeHtml(p)}</span>`).join("")}</div>`;
}

function deleteBtnHtml() {
  if (!state.isAdmin) return "";
  return `<button class="delete-btn" id="detail-delete" title="Удалить с продажи">🗑</button>`;
}

async function confirmDelete() {
  if (tg && tg.showConfirm) {
    return new Promise((resolve) => {
      try {
        tg.showConfirm("Удалить товар с продажи?", (ok) => resolve(!!ok));
      } catch (e) {
        resolve(confirm("Удалить товар с продажи?"));
      }
    });
  }
  return confirm("Удалить товар с продажи?");
}

async function handleDelete(item) {
  const ok = await confirmDelete();
  if (!ok) return;
  try {
    await api(`/api/listings/${item.id}`, { method: "DELETE" });
    closeDetail();
    await loadFilters();
    await loadListings();
  } catch (e) {
    alert("Не удалось удалить: " + (e.message || "попробуйте ещё раз"));
  }
}

function setupLottie(item) {
  const el = document.getElementById("lottie-box");
  if (!el || !item.animation_url) return;
  if (lottieAnim) { try { lottieAnim.destroy(); } catch (e) {} }
  lottieAnim = lottie.loadAnimation({
    container: el,
    renderer: "svg",
    loop: true,
    autoplay: true,
    path: item.animation_url,
  });
}

async function submitOrder(item, days) {
  const btn = document.getElementById("detail-paid");
  if (btn) { btn.disabled = true; btn.textContent = "Отправляю..."; }
  try {
    const body = new FormData();
    body.append("listing_id", String(item.id));
    body.append("days", String(days));
    await api("/api/orders", { method: "POST", body });
    showSuccess();
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = "Я оплатил"; }
    alert("Не удалось отправить заявку: " + (e.message || "попробуйте ещё раз"));
  }
}

function renderRentDetail(item) {
  const maxDays = item.rental_days || 30;
  const media = item.animation_url
    ? `<div id="lottie-box" class="lottie-box"></div>`
    : item.preview_url
      ? `<div class="detail-img"><img src="${escapeHtml(item.preview_url)}" alt=""></div>`
      : `<div class="detail-img detail-img-placeholder">🎁</div>`;

  $detailBody.innerHTML = `
    <div class="detail-top">
      <div class="detail-top-title">Аренда</div>
      <div class="detail-top-actions">
        ${deleteBtnHtml()}
        <button class="close" id="detail-x">×</button>
      </div>
    </div>
    ${media}
    <div class="detail-title">${escapeHtml(item.title)} #${escapeHtml(String(item.number))}</div>
    <div class="detail-number">#${escapeHtml(String(item.number))}</div>
    ${tagsHtml(item)}
    <div class="rent-row">
      <div class="rent-label">⏱ Срок аренды</div>
      <div class="rent-value" id="rent-value">1 день</div>
    </div>
    <input type="range" class="rent-slider" id="rent-slider"
           min="1" max="${maxDays}" value="1" step="1" />
    <div class="pay-row">
      <span class="pay-label">К оплате</span>
      <span class="pay-value" id="pay-value">${formatPrice(item.price)} ₴</span>
    </div>
    <button class="submit" id="detail-pay">Выбрать способ оплаты</button>
    <div id="requisites-block" class="hidden">
      <div class="requisites-box">
        <div class="requisites-title">Реквизиты для оплаты</div>
        <div class="requisites-hint">Переведите <b id="req-amount"></b> на карту:</div>
        <div class="requisites-card" id="req-card">${escapeHtml(state.cardNumber)}</div>
        <div class="requisites-copy-hint">Нажмите на номер, чтобы скопировать</div>
      </div>
      <button class="submit" id="detail-paid">Я оплатил</button>
    </div>
  `;

  setupLottie(item);

  const slider = document.getElementById("rent-slider");
  const valueEl = document.getElementById("rent-value");
  const payEl = document.getElementById("pay-value");
  const payBtn = document.getElementById("detail-pay");
  const reqBlock = document.getElementById("requisites-block");
  const reqAmount = document.getElementById("req-amount");
  const reqCard = document.getElementById("req-card");

  function update() {
    const days = parseInt(slider.value, 10);
    valueEl.textContent = `${days} ${pluralDays(days)}`;
    const total = item.price * days;
    payEl.textContent = formatPrice(total) + " ₴";
    reqAmount.textContent = formatPrice(total) + " ₴";
  }
  slider.addEventListener("input", update);
  update();

  payBtn.addEventListener("click", () => {
    reqBlock.classList.remove("hidden");
    payBtn.classList.add("hidden");
  });

  reqCard.addEventListener("click", () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(state.cardNumber).then(() => {
        const orig = reqCard.textContent;
        reqCard.textContent = "✓ Скопировано";
        setTimeout(() => reqCard.textContent = orig, 1500);
      }).catch(() => {});
    }
  });

  document.getElementById("detail-x").addEventListener("click", closeDetail);
  document.getElementById("detail-paid").addEventListener("click", async () => {
    const days = parseInt(document.getElementById("rent-slider").value, 10);
    await submitOrder(item, days);
  });

  if (state.isAdmin) {
    const delBtn = document.getElementById("detail-delete");
    if (delBtn) delBtn.addEventListener("click", () => handleDelete(item));
  }
}

function renderSaleDetail(item) {
  const media = item.animation_url
    ? `<div id="lottie-box" class="lottie-box"></div>`
    : item.preview_url
      ? `<div class="detail-img"><img src="${escapeHtml(item.preview_url)}" alt=""></div>`
      : `<div class="detail-img detail-img-placeholder">🎁</div>`;

  $detailBody.innerHTML = `
    <div class="detail-top">
      <div class="detail-top-title">Покупка</div>
      <div class="detail-top-actions">
        ${deleteBtnHtml()}
        <button class="close" id="detail-x">×</button>
      </div>
    </div>
    ${media}
    <div class="detail-title">${escapeHtml(item.title)} #${escapeHtml(String(item.number))}</div>
    <div class="detail-number">#${escapeHtml(String(item.number))}</div>
    ${tagsHtml(item)}
    <div class="pay-row">
      <span class="pay-label">К оплате</span>
      <span class="pay-value">${formatPrice(item.price)} ₴</span>
    </div>
    <div class="requisites-box">
      <div class="requisites-title">Реквизиты для оплаты</div>
      <div class="requisites-hint">Переведите <b>${formatPrice(item.price)} ₴</b> на карту:</div>
      <div class="requisites-card" id="req-card">${escapeHtml(state.cardNumber)}</div>
      <div class="requisites-copy-hint">Нажмите на номер, чтобы скопировать</div>
    </div>
    <button class="submit" id="detail-paid">Я оплатил</button>
  `;

  setupLottie(item);

  const reqCard = document.getElementById("req-card");
  reqCard.addEventListener("click", () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(state.cardNumber).then(() => {
        const orig = reqCard.textContent;
        reqCard.textContent = "✓ Скопировано";
        setTimeout(() => reqCard.textContent = orig, 1500);
      }).catch(() => {});
    }
  });

  document.getElementById("detail-x").addEventListener("click", closeDetail);
  document.getElementById("detail-paid").addEventListener("click", async () => {
    await submitOrder(item, 1);
  });

  if (state.isAdmin) {
    const delBtn = document.getElementById("detail-delete");
    if (delBtn) delBtn.addEventListener("click", () => handleDelete(item));
  }
}

function showSuccess() {
  $detailBody.innerHTML = `
    <div class="detail-top">
      <div class="detail-top-title">Заявка</div>
      <button class="close" id="detail-x">×</button>
    </div>
    <div class="success-box">
      <div class="success-icon">✓</div>
      <div class="success-title">Заявка отправлена</div>
      <div class="success-text">Мы проверим оплату и обработаем заявку в течение 20 минут. С вами свяжутся в Telegram.</div>
      <button class="submit" id="success-close">Закрыть</button>
    </div>
  `;
  document.getElementById("detail-x").addEventListener("click", closeDetail);
  document.getElementById("success-close").addEventListener("click", closeDetail);
}

$detailModal.addEventListener("click", e => {
  if (e.target === $detailModal) closeDetail();
});

/* ─────────── Вкладки и сегменты ─────────── */

document.querySelectorAll("#tabs .tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll("#tabs .tab").forEach(t => t.classList.remove("active"));
    tab.classList.add("active");
    state.category = tab.dataset.category;
    resetAllFiltersForCategory();
    renderChips();
    loadFilters().then(loadListings);
  });
});

function resetAllFiltersForCategory() {
  state.filters.collection = null;
  state.filters.model = null;
  state.filters.background = null;
  state.filters.symbol = null;
  state.filters.priceMin = null;
  state.filters.priceMax = null;
  state.filters.numLength = "any";
  state.filters.numDigits = {};
  state.filters.numUniqueMin = null;
  state.filters.numMirror = false;
  state.filters.unLength = "any";
  state.filters.unDigits = "any";
  state.filters.unUnderscore = "any";
}

document.querySelectorAll(".seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.kind = btn.dataset.kind;
    if (state.kind !== "sale") state.filters.symbol = null;
    renderChips();
    loadFilters().then(loadListings);
  });
});

let searchTimer;
$search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.q = $search.value.trim(); loadListings(); }, 250);
});

$navMarket.addEventListener("click", () => switchView("market"));
$navMy.addEventListener("click", () => switchView("my"));

/* ─────────── Форма добавления ─────────── */

$fab.addEventListener("click", () => $modal.classList.remove("hidden"));
document.getElementById("close-modal").addEventListener("click", () => {
  $modal.classList.add("hidden");
  $formErr.classList.add("hidden");
});
$modal.addEventListener("click", e => { if (e.target === $modal) $modal.classList.add("hidden"); });

$kindSel.addEventListener("change", () => {
  if ($kindSel.value === "rent") $daysFld.classList.remove("hidden");
  else $daysFld.classList.add("hidden");
});

$catSel.addEventListener("change", () => {
  const c = $catSel.value;
  document.getElementById("nft-fields").classList.toggle("hidden", c !== "nft");
  document.getElementById("number-fields").classList.toggle("hidden", c !== "number");
  document.getElementById("username-fields").classList.toggle("hidden", c !== "username");
});

/* ─────────── АВТОЗАПОЛНЕНИЕ ПО ССЫЛКЕ НА NFT ─────────── */

let nftLinkTimer = null;

async function autofillFromNftLink(link) {
  const val = (link || "").trim();
  if (!val) return;

  // Ссылка вида t.me/nft/... или telegram.me/nft/...
  const m = val.match(/(?:t\.me|telegram\.me)\/nft\/([A-Za-z0-9_-]+)/i);
  if (!m) return;

  const slug = m[1];

  // Из ссылки вида "PlushPepe-12345" достаём модель и номер
  const dashIdx = slug.lastIndexOf("-");
  let modelFromUrl = slug;
  let numberFromUrl = "";
  if (dashIdx > 0 && /^\d+$/.test(slug.slice(dashIdx + 1))) {
    modelFromUrl = slug.slice(0, dashIdx);
    numberFromUrl = slug.slice(dashIdx + 1);
  }

  // "PlushPepe" → "Plush Pepe" для человекочитаемого заголовка
  const titleFromUrl = modelFromUrl.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

  // Сразу заполняем то, что можем достать из URL — даже если API не ответит
  const fillIfEmpty = (name, value) => {
    const el = $form.querySelector(`[name="${name}"]`);
    if (!el || !value || el.value) return;
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  fillIfEmpty("title", titleFromUrl);
  fillIfEmpty("number", numberFromUrl);

  // индикатор — блокируем поля и показываем сообщение
  const fields = ["title", "number", "collection", "symbol", "background"];
  const inputs = fields
    .map(n => $form.querySelector(`[name="${n}"]`))
    .filter(Boolean);
  const placeholder = "Загружаю...";
  const prevPlaceholders = inputs.map(el => el.placeholder);
  inputs.forEach(el => {
    el.disabled = true;
    el.placeholder = placeholder;
  });

  try {
    const data = await api("/api/nft-preview?link=" + encodeURIComponent(val));
    const set = (name, value) => {
      const el = $form.querySelector(`[name="${name}"]`);
      if (el && value) {
        el.value = value;
        // триггерим change на всякий случай
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };
    set("title", data.title);
    set("number", data.number);
    set("collection", data.collection);
    set("symbol", data.symbol);
    set("background", data.background || "Black");
  } catch (e) {
    console.warn("[nft-preview] error:", e);
  } finally {
    inputs.forEach((el, i) => {
      el.disabled = false;
      el.placeholder = prevPlaceholders[i];
    });
  }
}

// вешаем автозаполнение на поле nft_link
(function bindNftAutofill() {
  const linkInput = $form.querySelector('[name="nft_link"]');
  if (!linkInput) return;
  linkInput.addEventListener("input", () => {
    clearTimeout(nftLinkTimer);
    nftLinkTimer = setTimeout(() => autofillFromNftLink(linkInput.value), 600);
  });
  linkInput.addEventListener("blur", () => {
    clearTimeout(nftLinkTimer);
    autofillFromNftLink(linkInput.value);
  });
})();

$form.addEventListener("submit", async e => {
  e.preventDefault();
  $formErr.classList.add("hidden");
  const fd = new FormData($form);
  const category = (fd.get("category") || "nft").toString();
  const kind = (fd.get("kind") || "rent").toString();
  const price = parseFloat((fd.get("price") || "0").toString());
  const days = fd.get("rental_days");

  if (!price || price <= 0) return showErr("Укажи цену больше нуля");

  const body = new FormData();
  body.append("category", category);
  body.append("kind", kind);
  body.append("price", String(price));

  if (category === "nft") {
    const nft_link = (fd.get("nft_link") || "").toString().trim();
    const title = (fd.get("title") || "").toString().trim();
    const number = (fd.get("number") || "").toString().trim();
    const collection = (fd.get("collection") || "").toString().trim();
    const symbol = (fd.get("symbol") || "").toString().trim();
    const background = (fd.get("background") || "Black").toString().trim() || "Black";
    if (!nft_link) return showErr("Укажи ссылку на NFT");
    if (!title || !number) return showErr("Не удалось определить модель/номер — вставь корректную ссылку");
    if (!collection) return showErr("Укажи коллекцию");
    body.append("nft_link", nft_link);
    body.append("title", title);
    body.append("number", number);
    body.append("collection", collection);
    body.append("symbol", symbol);
    body.append("background", background);
  } else if (category === "number") {
    const nv = (fd.get("number_value") || "").toString().trim();
    const title = (fd.get("title_number") || nv).toString().trim();
    if (!nv) return showErr("Укажи номер");
    body.append("title", title || nv);
    body.append("number", nv.replace(/\D/g, "") || nv);
    body.append("number_value", nv);
  } else {
    const un = (fd.get("username_value") || "").toString().trim();
    if (!un) return showErr("Укажи юзернейм");
    const clean = un.replace(/^@/, "");
    body.append("title", "@" + clean);
    body.append("number", clean);
    body.append("number_value", un);
  }

  if (kind === "rent") {
    const d = parseInt(days, 10);
    if (!d || d <= 0) return showErr("Укажи срок аренды");
    body.append("rental_days", String(d));
  }

  try {
    await api("/api/listings", { method: "POST", body });
    $modal.classList.add("hidden");
    $form.reset();
    $catSel.value = "nft";
    $kindSel.value = "rent";
    $daysFld.classList.remove("hidden");
    document.getElementById("nft-fields").classList.remove("hidden");
    document.getElementById("number-fields").classList.add("hidden");
    document.getElementById("username-fields").classList.add("hidden");
    await loadFilters();
    await loadListings();
  } catch (err) {
    showErr(err.message || "Не удалось сохранить");
  }
});

function showErr(text) {
  $formErr.textContent = text;
  $formErr.classList.remove("hidden");
}

/* ─────────── Старт ─────────── */

(async () => {
  await loadMe();
  renderChips();
  await loadFilters();
  await loadListings();
})();
