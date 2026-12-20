const STORAGE_KEY = "travel_ai_db_v1";
const SETTINGS_KEY = "travel_ai_settings_v1";
const LAST_STATE_KEY = "travel_ai_last_state_v1";
const THEME_KEY = "travel_ai_theme_v1";

let db = loadDB();
let settings = loadSettings();
let currentTripId = db.trips[0]?.id || "";
let currentTab = "home";
let selectedDay = "all";
let navHistory = [];
let searchQuery = "";
let leafletMap = null;
let dayMaps = [];
let addModalMode = "note"; // "note" | "candidate"
let chatHistory = [];
let nearbyState = {
  anchorIndex: "0",
  gpsLat: null,
  gpsLng: null,
  useGps: false,
  categories: ["food", "spot", "rest"], // 預設多選：餐廳、景點、坐下來休息
  maxKm: "all", // "all" | 1 | 3 | 5 | 10
  prices: [], // 空陣列=不限；可複選 "free", "low", "mid", "high"
  tags: [], // 可複選 "人氣推薦", "適合休息", "有冷氣", "深夜營業", "米其林"
  sortBy: "distance" // "distance" | "rating" | "price"
};

// ---- Init ----
document.addEventListener("DOMContentLoaded", () => {
  applyTheme(localStorage.getItem(THEME_KEY) || "light");
  restoreLastState();
  bindEvents();
  renderAll();
  renderWelcomeAI();
});

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  const btn = document.getElementById("btnThemeToggle");
  if (btn) btn.textContent = isDark ? "☀️ 淺色" : "🌙 深色";
  localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
}

function saveLastState() {
  try {
    localStorage.setItem(
      LAST_STATE_KEY,
      JSON.stringify({ tripId: currentTripId, tab: currentTab, day: selectedDay })
    );
  } catch {}
}

function restoreLastState() {
  try {
    const raw = localStorage.getItem(LAST_STATE_KEY);
    if (!raw) return;
    const st = JSON.parse(raw);
    if (st.tripId && db.trips.some((t) => t.id === st.tripId)) currentTripId = st.tripId;
    if (st.tab) currentTab = st.tab;
    if (st.day) selectedDay = st.day;
  } catch {}
}

function navigateTo(tab, day = selectedDay, tripId = currentTripId, recordHistory = true) {
  if (recordHistory && (tab !== currentTab || day !== selectedDay || tripId !== currentTripId)) {
    navHistory.push({ tripId: currentTripId, tab: currentTab, day: selectedDay });
    if (navHistory.length > 30) navHistory.shift();
  }
  currentTripId = tripId;
  currentTab = tab;
  selectedDay = day;
  saveLastState();
  syncActiveTabUI();
  renderAll();
}

function goBack() {
  if (navHistory.length === 0) {
    return showToast("已經在最早的頁面了，可點「🏠 首頁」返回首頁");
  }
  const prev = navHistory.pop();
  currentTripId = prev.tripId;
  currentTab = prev.tab;
  selectedDay = prev.day;
  saveLastState();
  syncActiveTabUI();
  renderAll();
}

function goHome() {
  navigateTo("home", "all", currentTripId, true);
}

function toggleHeroMeta(btn) {
  const grid = document.getElementById("tripMetaGrid");
  if (!grid) return;
  const hidden = grid.classList.toggle("mobile-hidden");
  btn.textContent = hidden ? "✈️ 展開航班/住宿" : "🔼 收合航班/住宿";
}

function syncActiveTabUI() {
  document.querySelectorAll(".nav-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === currentTab);
  });
}

// 專案資料版本更新時：用新版行程取代同 id 的舊行程，保留使用者自己新增的行程與 AI 筆記
function mergeNewDefaults(saved, fallback) {
  const merged = structuredClone(fallback);
  const ids = new Set(merged.trips.map((t) => t.id));
  merged.trips.forEach((t) => {
    const old = saved.trips.find((s) => s.id === t.id);
    if (!old || !Array.isArray(old.aiNotes)) return;
    const noteIds = new Set((t.aiNotes || []).map((n) => n.id));
    t.aiNotes = (t.aiNotes || []).concat(old.aiNotes.filter((n) => !noteIds.has(n.id)));
  });
  saved.trips.forEach((s) => {
    if (!ids.has(s.id)) merged.trips.push(s);
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch (e) {
    console.warn("localStorage save failed:", e);
  }
  return merged;
}

function loadDB() {
  const fallback = window.TRAVEL_AI_DEFAULT_DATA || { version: "1.0.0", trips: [] };
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.trips) && parsed.trips.length > 0) {
        if (fallback.version && parsed.version !== fallback.version) {
          return mergeNewDefaults(parsed, fallback);
        }
        return parsed;
      }
    }
  } catch (e) {
    console.warn("localStorage load failed:", e);
  }
  return structuredClone(fallback);
}

function saveDB() {
  db.lastUpdated = new Date().toISOString();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (e) {
    console.warn("localStorage save failed:", e);
  }
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      return {
        provider: "gemini",
        apiKey: "",
        model: "gemini-2.5-flash",
        claudeKey: "",
        claudeModel: "claude-sonnet-4-5",
        ...JSON.parse(raw)
      };
    }
  } catch {}
  return {
    provider: "gemini",
    apiKey: "",
    model: "gemini-2.5-flash",
    claudeKey: "",
    claudeModel: "claude-sonnet-4-5"
  };
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function getCurrentTrip() {
  return db.trips.find((t) => t.id === currentTripId) || db.trips[0];
}

// ---- Events ----
function bindEvents() {
  document.getElementById("globalSearch").addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderTabContent();
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigateTo(btn.dataset.tab, selectedDay, currentTripId, true);
    });
  });

  document.getElementById("btnBack").addEventListener("click", goBack);
  document.getElementById("btnHome").addEventListener("click", goHome);
  document.getElementById("btnMobileCollapse").addEventListener("click", () => {
    const bar = document.querySelector(".topbar");
    const collapsed = bar.classList.toggle("mobile-collapsed");
    document.getElementById("btnMobileCollapse").textContent = collapsed ? "🔽 展開選單" : "🔼 收合選單";
  });

  document.getElementById("btnImportAny").addEventListener("click", () => {
    document.getElementById("importAnyFile").value = "";
    document.getElementById("importPasteText").value = "";
    openModal("importModal");
  });
  document.getElementById("btnConfirmImport").addEventListener("click", handleImportConfirm);
  document.getElementById("importAnyFile").addEventListener("change", handleAnyFileSelect);

  document.getElementById("btnSettings").addEventListener("click", () => {
    document.getElementById("aiProviderInput").value = settings.provider || "gemini";
    document.getElementById("geminiKeyInput").value = settings.apiKey || "";
    document.getElementById("geminiModelInput").value = settings.model || "gemini-2.5-flash";
    document.getElementById("claudeKeyInput").value = settings.claudeKey || "";
    document.getElementById("claudeModelInput").value = settings.claudeModel || "claude-sonnet-4-5";
    openModal("settingsModal");
  });

  document.getElementById("btnSaveSettings").addEventListener("click", () => {
    settings.provider = document.getElementById("aiProviderInput").value;
    settings.apiKey = document.getElementById("geminiKeyInput").value.trim();
    settings.model = document.getElementById("geminiModelInput").value;
    settings.claudeKey = document.getElementById("claudeKeyInput").value.trim();
    settings.claudeModel = document.getElementById("claudeModelInput").value;
    saveSettings();
    updateAIStatusBadge();
    closeModal("settingsModal");
    showToast("AI 設定已儲存於本機瀏覽器");
  });

  document.getElementById("btnCreateTrip").addEventListener("click", createNewTrip);
  document.getElementById("btnSaveAddItem").addEventListener("click", saveAddItem);

  document.getElementById("btnExport").addEventListener("click", exportJSON);
  document.getElementById("btnThemeToggle").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  document.getElementById("openClaude").addEventListener("click", () => {
    const trip = getCurrentTrip();
    const q = `我正在規劃「${trip.title}」（${trip.dates}）。請幫我根據以下行程提供最新建議與注意事項：\n${summarizeTripForPrompt(trip)}`;
    window.open(claudeUrl(q), "_blank");
  });

  document.getElementById("openPerplexity").addEventListener("click", () => {
    const trip = getCurrentTrip();
    const q = `${trip.destination} ${trip.dates} 最新旅遊攻略 必吃餐廳 交通注意事項`;
    window.open(`https://www.perplexity.ai/search?q=${encodeURIComponent(q)}`, "_blank");
  });

  document.getElementById("openGeminiWeb").addEventListener("click", () => {
    const trip = getCurrentTrip();
    const q = `我正在規劃「${trip.title}」（${trip.dates}），以下是我的行程與餐廳清單，請幫我回答問題或補充最新資訊：\n\n${summarizeTripForPrompt(trip)}`;
    openGeminiWithPrompt(q);
  });

  document.querySelectorAll(".prompt-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.getElementById("aiInput").value = chip.dataset.prompt;
      sendAIMessage();
    });
  });

  // AI 助理改為浮動按鈕：預設收起，點按鈕才展開
  const aiPanel = document.getElementById("aiPanel");
  const aiFab = document.getElementById("btnAIFab");
  aiFab.addEventListener("click", () => setAIPanelOpen(!aiPanel.classList.contains("open")));
  document.getElementById("btnCloseAIPanel").addEventListener("click", () => setAIPanelOpen(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && aiPanel.classList.contains("open")) setAIPanelOpen(false);
  });

  document.getElementById("btnSendAI").addEventListener("click", sendAIMessage);
  document.getElementById("aiInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendAIMessage();
    }
  });

  document.getElementById("btnSidebarMic").addEventListener("click", () => {
    toggleVoiceInput("aiInput", "btnSidebarMic", "🎤");
  });
  document.getElementById("btnAskMic").addEventListener("click", () => {
    toggleVoiceInput("askModalInput", "btnAskMic", "🎤 語音說話輸入");
  });
  document.getElementById("btnAskSendBuiltin").addEventListener("click", () => {
    const q = document.getElementById("askModalInput").value.trim();
    if (!q) return showToast("請先輸入或說出您的問題");
    closeModal("askModal");
    document.getElementById("aiInput").value = q;
    sendAIMessage();
  });
  document.getElementById("btnAskSendGemini").addEventListener("click", () => {
    const q = document.getElementById("askModalInput").value.trim();
    if (!q) return showToast("請先輸入或說出您的問題");
    closeModal("askModal");
    const trip = getCurrentTrip();
    openGeminiWithPrompt(`關於「${trip.title}」：\n${q}`);
  });
  document.getElementById("btnAskSendClaude").addEventListener("click", () => {
    const q = document.getElementById("askModalInput").value.trim();
    if (!q) return showToast("請先輸入或說出您的問題");
    closeModal("askModal");
    window.open(claudeUrl(q), "_blank");
  });
}

// ---- Render ----
function renderAll() {
  syncActiveTabUI();
  renderTripSwitcher();
  renderTripHero();
  renderTabContent();
  updateAIStatusBadge();
}

function renderTripSwitcher() {
  const container = document.getElementById("tripSwitcher");
  container.innerHTML = "";
  db.trips.forEach((trip) => {
    const btn = document.createElement("button");
    btn.className = `trip-pill ${trip.id === currentTripId ? "active" : ""}`;
    btn.textContent = trip.title;
    btn.onclick = () => {
      if (trip.id !== currentTripId) tripInfoDay = null;
      navigateTo(currentTab, "all", trip.id, true);
      renderWelcomeAI();
    };
    container.appendChild(btn);
  });

  const addBtn = document.createElement("button");
  addBtn.className = "trip-pill add-btn";
  addBtn.textContent = "+ 新增行程";
  addBtn.onclick = () => openModal("addTripModal");
  container.appendChild(addBtn);
}

function renderTripHero() {
  const trip = getCurrentTrip();
  if (!trip) return;
  const hero = document.getElementById("tripHero");

  hero.innerHTML = `
    <div class="trip-hero-top">
      <div>
        <h1>${esc(trip.title)}</h1>
        <p class="trip-subtitle">${esc(trip.destination)} ・ ${esc(trip.dates)} ・ ${esc(trip.subtitle || "")}</p>
      </div>
      <div class="trip-hero-actions">
        <button class="btn btn-sm" onclick="askAIAbout('${escAttr(trip.title)} 整體行程最新建議與避雷')">✨ AI 健檢行程</button>
        <button class="btn btn-sm" onclick="resetToDefaultData()" title="載入檔案預設資料">🔄 重置同步檔案</button>
      </div>
    </div>
    ${renderTripInfoSection(trip)}
  `;
}

// ---- 行程資訊：班機／飯店／日期（含當日天氣連結） ----
let tripInfoTab = null; // null | "flights" | "hotels" | "dates"
let tripInfoDay = null; // 已選的第幾天（數字）

function setTripInfoTab(tab) {
  tripInfoTab = tripInfoTab === tab ? null : tab;
  renderTripHero();
}

function setTripInfoDay(dayNum) {
  tripInfoDay = Number(dayNum);
  renderTripHero();
}

function renderTripInfoSection(trip) {
  const seg = (key, label) =>
    `<button class="info-seg info-seg--${key} ${tripInfoTab === key ? "active" : ""}" onclick="setTripInfoTab('${key}')" aria-expanded="${tripInfoTab === key}">${label}</button>`;

  let panel = "";
  if (tripInfoTab === "flights") panel = renderFlightsPanel(trip);
  else if (tripInfoTab === "hotels") panel = renderHotelsPanel(trip);
  else if (tripInfoTab === "dates") panel = renderDatesPanel(trip);

  return `
    <div class="trip-info">
      <div class="trip-info-tabs" role="tablist">
        ${seg("flights", "✈️ 班機資訊")}
        ${seg("hotels", "🏨 飯店資訊")}
        ${seg("dates", "📅 日期資訊")}
      </div>
      ${panel ? `<div class="trip-info-panel">${panel}</div>` : ""}
    </div>
  `;
}

function renderFlightsPanel(trip) {
  const flights = trip.flights || [];
  if (!flights.length) return '<div class="info-empty">這個行程尚未設定班機。</div>';
  return flights
    .map(
      (f) => `
      <div class="info-item info-flight">
        <div class="info-item-head">
          <span class="info-tag ${f.direction === "回程" ? "info-tag--return" : ""}">${esc(f.direction || "航班")}</span>
          <strong>${esc(f.flightNo || "")}</strong>
          <span class="info-muted">${esc(f.airline || "")}</span>
        </div>
        ${f.date ? `<div class="info-line">📅 ${esc(f.date)}</div>` : ""}
        ${f.route ? `<div class="info-line">🛫 ${esc(f.route)}</div>` : ""}
        ${f.duration ? `<div class="info-line">⏱️ ${esc(f.duration)}</div>` : ""}
        <div class="info-actions">
          <a class="btn btn-sm" href="${googleSearchUrl((f.flightNo || "") + " 航班動態")}" target="_blank" rel="noopener">🔎 查航班即時動態</a>
        </div>
      </div>`
    )
    .join("");
}

function renderHotelsPanel(trip) {
  const hotels = trip.hotels || [];
  if (!hotels.length) return '<div class="info-empty">這個行程尚未設定飯店。</div>';
  return `
    <div class="info-hint">點飯店名稱展開，可開啟 Google 地圖。</div>
    ${hotels
      .map(
        (h) => `
      <details class="info-item info-hotel">
        <summary>
          <span class="info-hotel-name">🏨 ${esc(h.name)}</span>
          ${h.nights ? `<span class="info-muted">${esc(h.nights)}</span>` : ""}
        </summary>
        ${h.address ? `<div class="info-line">📍 ${esc(h.address)}</div>` : ""}
        ${h.notes ? `<div class="info-line">📝 ${esc(h.notes)}</div>` : ""}
        <div class="info-actions">
          <a class="btn btn-sm btn-primary" href="${mapsUrl(h.mapQuery || h.name)}" target="_blank" rel="noopener">📍 開啟 Google 地圖</a>
          <a class="btn btn-sm" href="${googleSearchUrl(h.mapQuery || h.name)}" target="_blank" rel="noopener">🔎 Google 搜尋飯店</a>
        </div>
      </details>`
      )
      .join("")}
  `;
}

function renderDatesPanel(trip) {
  const days = trip.days || [];
  if (!days.length) return '<div class="info-empty">這個行程尚未設定日期。</div>';
  const chosen = days.find((d) => d.day === tripInfoDay);

  const chips = days
    .map(
      (d) =>
        `<button class="info-day-chip ${chosen && chosen.day === d.day ? "active" : ""}" onclick="setTripInfoDay(${d.day})">
          <span>第${d.day}天</span><small>${esc(d.date)}</small>
        </button>`
    )
    .join("");

  let detail = '<div class="info-hint">請先選擇日期，就會出現當天的天氣與行程按鈕。</div>';
  if (chosen) {
    const ymd = tripDayYMD(trip, chosen);
    const fullDate = ymd ? `${ymd.y}/${pad2(ymd.m)}/${pad2(ymd.d)}` : chosen.date;
    detail = `
      <div class="info-item info-day-detail">
        <div class="info-item-head"><strong>第${chosen.day}天 ・ ${esc(fullDate)}</strong></div>
        <div class="info-line">${esc(chosen.title || "")}</div>
        <div class="info-actions">
          <a class="btn btn-sm btn-weather" href="${weatherSearchUrl(trip, chosen)}" target="_blank" rel="noopener">🌤️ 查當天天氣</a>
          <a class="btn btn-sm" href="${weatherForecastUrl(trip)}" target="_blank" rel="noopener">🌦️ 當地 10 天預報</a>
          <button class="btn btn-sm" onclick="navigateTo('itinerary', '${chosen.day}')">📅 看這天行程</button>
        </div>
        <div class="info-muted info-small">天氣預報通常只能查到約 10 天內；日期還太遠時，會先顯示目前的預報。</div>
      </div>`;
  }

  return `<div class="info-day-grid">${chips}</div>${detail}`;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

// 由行程起始日期推算每一天的年/月/日（可跨年）
function tripDayYMD(trip, dayObj) {
  const start = String(trip.dates || "").match(/(\d{4})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{1,2})/);
  const md = String(dayObj.date || "").match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
  if (!start || !md) return null;
  const startY = Number(start[1]);
  const startM = Number(start[2]);
  const m = Number(md[1]);
  const d = Number(md[2]);
  return { y: m < startM ? startY + 1 : startY, m, d };
}

function tripPlaceName(trip) {
  return String(trip.destination || trip.title || "").split(/[（(]/)[0].trim();
}

function googleSearchUrl(q) {
  return `https://www.google.com/search?q=${encodeURIComponent(q || "")}`;
}

function weatherSearchUrl(trip, dayObj) {
  const ymd = tripDayYMD(trip, dayObj);
  const when = ymd ? `${ymd.y}年${ymd.m}月${ymd.d}日` : dayObj.date || "";
  return googleSearchUrl(`${tripPlaceName(trip)} 天氣 ${when}`);
}

function weatherForecastUrl(trip) {
  const c = trip.center;
  if (Array.isArray(c) && c.length === 2) {
    return `https://weather.com/zh-TW/weather/tenday/l/${Number(c[0]).toFixed(3)},${Number(c[1]).toFixed(3)}`;
  }
  return googleSearchUrl(`${tripPlaceName(trip)} 10天天氣預報`);
}

function renderTabContent() {
  const container = document.getElementById("tabContent");
  if (currentTab === "home") renderHomeTab(container);
  else if (currentTab === "itinerary") renderItinerary(container);
  else if (currentTab === "nearby") renderNearbyTab(container);
  else if (currentTab === "restaurants") renderRestaurants(container);
  else if (currentTab === "map") renderMapTab(container);
  else if (currentTab === "notes") renderNotesTab(container);
}

function renderHomeTab(container) {
  const trip = getCurrentTrip();
  const daysCount = (trip.days || []).length;
  const restCount = (trip.restaurants || []).length;
  const restSpotCount = (trip.restSpots || []).length;
  const notesCount = (trip.aiNotes || []).length;

  container.innerHTML = `
    <div class="day-card" style="margin-bottom:14px;">
      <div class="day-header" style="border-bottom:none; margin-bottom:4px; padding-bottom:0;">
        <h3 class="day-title">✨ ${esc(trip.title)} — 出國旅遊快速入口</h3>
        <span style="font-size:12.5px; color:var(--ink-muted);">下次開啟 Chrome 將自動回到您最後瀏覽的頁面</span>
      </div>
      <p style="margin:6px 0 0; font-size:13.5px; color:var(--ink-secondary);">
        潔淨首頁模式：選擇下方功能卡片立即出發，或隨時點上方「⬅️ 上一頁 / 🏠 首頁」切換。
      </p>
    </div>

    <div class="home-grid">
      <button class="home-tile home-tile--itinerary" onclick="navigateTo('itinerary', 'all')">
        <div class="home-tile-icon">📅</div>
        <div class="home-tile-title">每日行程規劃（${daysCount} 天）</div>
        <div class="home-tile-desc">查看每日時間軸、交通轉乘、備選清單與整日路線導航</div>
      </button>

      <button class="home-tile home-tile--nearby" onclick="navigateTo('nearby', 'all')">
        <div class="home-tile-icon">🧭</div>
        <div class="home-tile-title">周遭可用資源（複合篩選）</div>
        <div class="home-tile-desc">依 GPS 或地點，複選距離・價格・餐廳・景點・${restSpotCount} 處休息點</div>
      </button>

      <button class="home-tile home-tile--restaurants" onclick="navigateTo('restaurants', 'all')">
        <div class="home-tile-icon">🍜</div>
        <div class="home-tile-title">餐廳美食圖鑑（${restCount} 家）</div>
        <div class="home-tile-desc">評分、營業時間、必點招牌菜與一鍵 Google 地圖</div>
      </button>

      <button class="home-tile home-tile--map" onclick="navigateTo('map', 'all')">
        <div class="home-tile-icon">🗺️</div>
        <div class="home-tile-title">互動地圖總覽</div>
        <div class="home-tile-desc">綠點景點・橘點美食・藍點住宿，一眼掌握全島/全城位置</div>
      </button>

      <button class="home-tile home-tile--notes" onclick="navigateTo('notes', 'all')">
        <div class="home-tile-icon">🧠</div>
        <div class="home-tile-title">AI 累計知識庫（${notesCount} 筆）</div>
        <div class="home-tile-desc">免簽、換匯、禁忌與所有 AI 查詢累積的旅遊筆記</div>
      </button>

      <button class="home-tile home-tile--import" onclick="document.getElementById('btnImportAny').click()">
        <div class="home-tile-icon">📥</div>
        <div class="home-tile-title">匯入 AI 推薦 / 各種檔案</div>
        <div class="home-tile-desc">旅行中請 AI 推薦新行程後，直接貼上或選檔匯入</div>
      </button>
    </div>
  `;
}

function renderItinerary(container) {
  const trip = getCurrentTrip();
  const days = trip.days || [];

  const filterHtml = `
    <div class="day-filter">
      <button class="day-chip ${selectedDay === "all" ? "active" : ""}" onclick="setDayFilter('all')">全部天數</button>
      ${days
        .map(
          (d) =>
            `<button class="day-chip ${selectedDay === String(d.day) ? "active" : ""}" onclick="setDayFilter('${d.day}')">Day ${d.day} (${esc(d.date)})</button>`
        )
        .join("")}
    </div>
  `;

  const filteredDays = days.filter((d) => selectedDay === "all" || String(d.day) === selectedDay);

  // 行程總覽表（僅在顯示全部天數且無搜尋時顯示）
  const overviewHtml =
    selectedDay === "all" && !searchQuery
      ? `
    <div class="overview-table-card">
      <div class="overview-table-head">
        <div>行程日期（點開路線）</div>
        <div>當日核心景點（中英對照）</div>
        <div>收錄圖鑑餐廳（點擊直達 Google 地圖）</div>
      </div>
      ${days
        .map((d) => {
          const dayRests = (trip.restaurants || []).filter((r) => r.day === d.day);
          const pillCls = d.day % 2 === 1 ? "overview-day-pill--odd" : "overview-day-pill--even";
          return `
            <div class="overview-row">
              <button class="overview-day-pill ${pillCls}" onclick="setDayFilter('${d.day}')">第${d.day}天 ${esc(d.date)}</button>
              <div style="font-size:13.5px; font-weight:600; color:var(--ink-primary);">${esc(d.title)}</div>
              <div>
                ${dayRests.length
                  ? dayRests
                      .map(
                        (r) =>
                          `<a class="rest-pill-btn" href="${mapsUrl(r.mapQuery || r.englishName || r.name)}" target="_blank" rel="noopener">▸ ${esc(r.name)}</a>`
                      )
                      .join("")
                  : '<span style="font-size:12.5px; color:var(--ink-muted);">自由探索／飯店用餐</span>'}
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `
      : "";

  const daysHtml = filteredDays
    .map((d) => {
      const items = (d.items || []).filter((it) => matchesSearch(it.name, it.notes, it.transit));
      if (searchQuery && items.length === 0) return "";
      const routeUrl = buildDayRouteUrl(d.items || []);
      const dayRests = (trip.restaurants || []).filter((r) => r.day === d.day);
      const pillBg = d.day % 2 === 1 ? "#8F2424" : "#0F6E6E";
      const routeChain = items.map((it, i) => `${i + 1}. ${it.name}`).join(" → ");

      return `
        <div class="day-card">
          <div class="day-header">
            <h3 class="day-title">
              <span class="day-badge" style="background:${pillBg}; color:#fff; padding:5px 12px;">第${d.day}天 ${esc(d.date)}</span>
              ${esc(d.title)}
            </h3>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <a class="btn btn-sm btn-weather" href="${weatherSearchUrl(trip, d)}" target="_blank" rel="noopener">🌤️ 當天天氣</a>
              <button class="btn btn-sm" onclick="askAIAbout('Day ${d.day} (${escAttr(d.title)}) 的時間安排與交通建議')">✨ 問 AI 這天</button>
            </div>
          </div>
          <div class="day-body">
            <div>
              <div class="timeline">
                ${items
                  .map((it, idx) => {
                    const badgeBg =
                      it.type === "food" ? "#C86D28" : it.type === "hotel" ? "#8F2424" : it.type === "transport" ? "#4E5E63" : "#0F6E6E";
                    const badgeTxt = it.type === "food" || it.type === "hotel" ? "飯" : idx + 1;
                    return `
                    <div class="slide-timeline-row timeline-item--${esc(it.type || "spot")}">
                      <div class="slide-num-badge" style="background:${badgeBg};">${badgeTxt}</div>
                      <div class="item-time" style="padding-top:0;">${esc(it.time || "--:--")}</div>
                      <div>
                        <div class="item-name" style="font-size:14.5px;">${esc(it.name)}</div>
                        ${it.notes ? `<div class="item-notes" style="font-size:12.5px; margin-top:2px;">${esc(it.notes)}</div>` : ""}
                        <div class="item-actions" style="margin-top:5px;">
                          <a class="btn btn-sm" href="${mapsUrl(it.mapQuery || it.name)}" target="_blank" rel="noopener">📍 地圖</a>
                          <button class="btn btn-sm" onclick="askAIAbout('${escAttr(trip.destination + " " + it.name)} 最新營業資訊、必看/必點推薦與注意事項')">✨ 問 AI</button>
                          <a class="btn btn-sm" href="${claudeUrl(trip.destination + "「" + it.name + "」最新評價與攻略")}" target="_blank" rel="noopener">🟠 Claude</a>
                        </div>
                      </div>
                      ${it.transit ? `<div class="slide-transit-pill">${esc(it.transit)}</div>` : "<div></div>"}
                    </div>`;
                  })
                  .join("")}
              </div>

              ${
                dayRests.length
                  ? `
                <div class="today-food-box">
                  <div class="today-food-header">▸ 今日餐廳快速導航（點擊開啟 Google 地圖）</div>
                  <div class="today-food-grid">
                    ${dayRests
                      .map(
                        (r) =>
                          `<a class="rest-pill-btn" href="${mapsUrl(r.mapQuery || r.englishName || r.name)}" target="_blank" rel="noopener">▸ ${esc(r.name)}</a>`
                      )
                      .join("")}
                  </div>
                </div>`
                  : ""
              }
            </div>

            <div class="day-mini-map-box">
              <div class="day-map-header">
                <span>✦ 第${d.day}天 ${esc(d.date)} 路線與路程圖</span>
                ${routeUrl ? `<a class="day-map-route-btn" href="${routeUrl}" target="_blank" rel="noopener">▸ 開啟整日路線導航</a>` : ""}
              </div>
              <div class="day-map-chain">【第${d.day}天 路程總覽】${esc(routeChain)}</div>
              <div id="dayMap-${d.day}" class="day-mini-map"></div>
              <div class="day-mini-map-caption">
                <span>🟢 景點 ・ 🟠 美食 ・ 🔵 飯店 ・ --- 動線</span>
                <span>點擊編號看詳情</span>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  const candidates = (trip.candidates || []).filter((c) => matchesSearch(c.name, c.category, c.notes));
  const candidatesHtml = `
    <div class="day-card">
      <div class="day-header">
        <h3 class="day-title">📌 可能去的備選景點 / 餐廳候選清單</h3>
        <button class="btn btn-sm btn-primary" onclick="openAddModal('candidate')">+ 新增備選地點</button>
      </div>
      <div class="cards-grid">
        ${candidates
          .map(
            (c) => `
          <div class="info-card info-card--spot">
            <div>
              <span class="type-tag type-spot">${esc(c.category || "備選")}</span>
              <h3 style="margin-top:6px;">${esc(c.name)}</h3>
              <div class="info-meta" style="margin-top:4px;">${esc(c.notes || "")}</div>
            </div>
            <div class="item-actions">
              <a class="btn btn-sm" href="${mapsUrl(c.mapQuery || c.name)}" target="_blank" rel="noopener">📍 Google 地圖</a>
              <button class="btn btn-sm" onclick="askAIAbout('${escAttr(trip.destination + " " + c.name)} 值得去嗎？怎麼排進目前行程比較順？')">✨ 問 AI</button>
            </div>
          </div>`
          )
          .join("")}
      </div>
    </div>
  `;

  container.innerHTML = filterHtml + overviewHtml + (daysHtml || '<div class="day-card">找不到符合搜尋條件的行程。</div>') + candidatesHtml;
  setTimeout(() => initDayMiniMaps(filteredDays, trip), 30);
}

function initDayMiniMaps(filteredDays, trip) {
  dayMaps.forEach((m) => {
    try { m.remove(); } catch {}
  });
  dayMaps = [];
  if (typeof L === "undefined") return;

  filteredDays.forEach((d) => {
    const el = document.getElementById(`dayMap-${d.day}`);
    if (!el) return;
    const pts = (d.items || []).filter((it) => it.lat && it.lng);
    if (pts.length === 0) {
      el.innerHTML = '<div style="padding:20px; font-size:12.5px; color:var(--ink-muted);">此日尚無座標資料</div>';
      return;
    }

    const m = L.map(el, { zoomControl: true, scrollWheelZoom: false }).setView([pts[0].lat, pts[0].lng], 12);
    L.tileLayer("https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=zh-TW", {
      attribution: "&copy; Google Maps",
      subdomains: ["0", "1", "2", "3"],
      maxZoom: 19
    }).addTo(m);

    const latlngs = [];
    const validPts = [];
    (d.items || []).forEach((it, idx) => {
      if (!it.lat || !it.lng) return;
      latlngs.push([it.lat, it.lng]);
      validPts.push({ it, idx });
      const bg = it.type === "food" ? "#C86D28" : it.type === "hotel" ? "#1E3A5F" : it.type === "transport" ? "#4E5E63" : "#0F6E6E";
      const icon = L.divIcon({
        className: "",
        html: `<div class="map-num-pin" style="background:${bg};">${idx + 1}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
      const shortName = it.name.split(" (")[0].split("（")[0].slice(0, 14);
      L.marker([it.lat, it.lng], { icon })
        .addTo(m)
        .bindTooltip(shortName, {
          permanent: true,
          direction: idx % 2 === 0 ? "right" : "left",
          offset: [idx % 2 === 0 ? 10 : -10, 0],
          className: "map-pin-label"
        })
        .bindPopup(`<strong>${idx + 1}. ${esc(it.name)}</strong><br/><span style="font-size:12px;">${esc(it.time || "")} · ${esc(it.transit || "")}</span><br/><a href="${mapsUrl(it.mapQuery || it.name)}" target="_blank" rel="noopener">📍 Google 地圖</a>`);
    });

    for (let i = 0; i < validPts.length - 1; i++) {
      const a = validPts[i];
      const b = validPts[i + 1];
      const segColor = b.it.transit && b.it.transit.includes("纜車") ? "#C83E3E" : "#0F6E6E";
      L.polyline([[a.it.lat, a.it.lng], [b.it.lat, b.it.lng]], {
        color: segColor,
        weight: 3,
        dashArray: "6, 6",
        opacity: 0.9
      }).addTo(m);

      if (b.it.transit && (a.it.lat !== b.it.lat || a.it.lng !== b.it.lng)) {
        const midLat = (a.it.lat + b.it.lat) / 2;
        const midLng = (a.it.lng + b.it.lng) / 2;
        const tLabel = b.it.transit.replace("約 ", "").slice(0, 12);
        L.marker([midLat, midLng], {
          interactive: false,
          icon: L.divIcon({
            className: "",
            html: `<div class="map-transit-label">${a.idx + 1}→${b.idx + 1} ${esc(tLabel)}</div>`
          })
        }).addTo(m);
      }
    }
    if (latlngs.length === 1) {
      m.setView(latlngs[0], 14);
    } else {
      m.fitBounds(latlngs, { padding: [24, 24], maxZoom: 14 });
    }
    dayMaps.push(m);
  });
}

function renderRestaurants(container) {
  const trip = getCurrentTrip();
  const restaurants = (trip.restaurants || []).filter(
    (r) =>
      (selectedDay === "all" || String(r.day) === selectedDay) &&
      matchesSearch(r.name, r.englishName, r.signature, r.location, r.notes)
  );

  const days = [...new Set((trip.restaurants || []).map((r) => r.day).filter(Boolean))].sort((a, b) => a - b);

  const filterHtml = `
    <div class="day-filter">
      <button class="day-chip ${selectedDay === "all" ? "active" : ""}" onclick="setDayFilter('all')">全部餐廳 (${(trip.restaurants || []).length})</button>
      ${days.map((d) => `<button class="day-chip ${selectedDay === String(d) ? "active" : ""}" onclick="setDayFilter('${d}')">Day ${d}</button>`).join("")}
    </div>
  `;

  const gridHtml = `
    <div class="cards-grid">
      ${restaurants
        .map(
          (r) => `
        <div class="info-card info-card--food">
          <div>
            <div style="display:flex; justify-content:space-between; gap:6px; align-items:center;">
              <span class="type-tag type-food">${r.day ? `Day ${r.day}` : "推薦美食"}</span>
              <span style="font-size:12px; font-weight:600; color:var(--accent-amber);">${esc(r.rating || "")}</span>
            </div>
            <h3 style="margin-top:6px;">${esc(r.name)}</h3>
            ${r.englishName ? `<div class="en-name">${esc(r.englishName)}</div>` : ""}
            <div class="info-meta" style="margin-top:8px;">
              <div>🕒 ${esc(r.hours || "依現場為準")}</div>
              <div>📍 ${esc(r.location || "")}</div>
              <div>🍽️ <strong>必點：</strong>${esc(r.signature || "")}</div>
              ${r.notes ? `<div style="margin-top:4px; color:var(--ink-muted);">💡 ${esc(r.notes)}</div>` : ""}
            </div>
          </div>
          <div class="item-actions">
            <a class="btn btn-sm btn-amber" href="${mapsUrl(r.mapQuery || r.englishName || r.name)}" target="_blank" rel="noopener">📍 Google 地圖</a>
            <button class="btn btn-sm" onclick="askAIAbout('${escAttr(trip.destination + " 餐廳「" + r.name + "」")} 必點菜單、預約方式與最新評價？')">✨ 問 AI</button>
            <a class="btn btn-sm" href="${claudeUrl(trip.destination + "「" + r.name + "」必點菜色、人均消費與排隊攻略？")}" target="_blank" rel="noopener">🟠 Claude</a>
          </div>
        </div>`
        )
        .join("")}
    </div>
  `;

  container.innerHTML = filterHtml + (restaurants.length ? gridHtml : '<div class="day-card">找不到符合條件的餐廳。</div>');
}

function renderMapTab(container) {
  const trip = getCurrentTrip();
  const days = trip.days || [];

  container.innerHTML = `
    <div class="map-shell">
      <div class="map-toolbar">
        <div class="day-filter" style="margin-bottom:0;">
          <button class="day-chip ${selectedDay === "all" ? "active" : ""}" onclick="setDayFilter('all')">全部標記</button>
          ${days.map((d) => `<button class="day-chip ${selectedDay === String(d.day) ? "active" : ""}" onclick="setDayFilter('${d.day}')">Day ${d.day}</button>`).join("")}
        </div>
        <div style="font-size:12.5px; color:var(--ink-secondary);">
          🟢 景點 ・ 🟠 餐廳美食 ・ 🔵 飯店住宿
        </div>
      </div>
      <div id="tripMap"></div>
    </div>
  `;

  setTimeout(() => initLeafletMap(trip), 30);
}

function initLeafletMap(trip) {
  if (typeof L === "undefined") {
    document.getElementById("tripMap").innerHTML =
      '<div style="padding:24px; color:var(--ink-secondary);">地圖套件載入中或目前離線，您仍可直接點擊各景點的「Google 地圖」連結開啟導航。</div>';
    return;
  }

  if (leafletMap) {
    leafletMap.remove();
    leafletMap = null;
  }

  leafletMap = L.map("tripMap").setView(trip.center || [13.7367, 100.5331], trip.zoom || 12);
  L.tileLayer("https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=zh-TW", {
    attribution: "&copy; Google Maps",
    subdomains: ["0", "1", "2", "3"],
    maxZoom: 19
  }).addTo(leafletMap);

  const bounds = [];

  const addPin = (lat, lng, color, title, sub, query) => {
    if (!lat || !lng) return;
    bounds.push([lat, lng]);
    const marker = L.circleMarker([lat, lng], {
      radius: 8,
      fillColor: color,
      color: "#fff",
      weight: 2,
      opacity: 1,
      fillOpacity: 0.92
    }).addTo(leafletMap);

    marker.bindPopup(`
      <div style="min-width:190px; font-family:var(--font-sans);">
        <strong style="font-size:14px;">${esc(title)}</strong><br/>
        <span style="font-size:12px; color:#555;">${esc(sub)}</span><br/>
        <div style="margin-top:8px; display:flex; gap:6px; flex-wrap:wrap;">
          <a href="${mapsUrl(query || title)}" target="_blank" rel="noopener" style="font-size:12px; font-weight:600;">📍 Google 地圖</a>
          <a href="${claudeUrl(trip.destination + " " + title + " 旅遊攻略")}" target="_blank" rel="noopener" style="font-size:12px; font-weight:600;">🟠 問 Claude</a>
        </div>
      </div>
    `);
  };

  (trip.hotels || []).forEach((h) => addPin(h.lat, h.lng, "#1E3A5F", h.name, h.nights || "飯店", h.mapQuery));

  (trip.days || []).forEach((d) => {
    if (selectedDay !== "all" && String(d.day) !== selectedDay) return;
    (d.items || []).forEach((it) => {
      const color = it.type === "food" ? "#C86D28" : it.type === "hotel" ? "#1E3A5F" : "#0F6E6E";
      addPin(it.lat, it.lng, color, it.name, `Day ${d.day} ${it.time || ""}`, it.mapQuery);
    });
  });

  (trip.restaurants || []).forEach((r) => {
    if (selectedDay !== "all" && String(r.day) !== selectedDay) return;
    addPin(r.lat, r.lng, "#C86D28", r.name, `${r.rating || ""} · ${r.hours || ""}`, r.mapQuery);
  });

  if (bounds.length > 0) {
    leafletMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
  }
}

function renderNotesTab(container) {
  const trip = getCurrentTrip();
  const notes = (trip.aiNotes || []).filter((n) => matchesSearch(n.title, n.content, n.source));

  container.innerHTML = `
    <div class="day-card">
      <div class="day-header">
        <h3 class="day-title">🧠 AI 累計知識庫（自動保存您請 AI 查過的最新資料）</h3>
        <button class="btn btn-sm btn-primary" onclick="openAddModal('note')">+ 新增筆記 / AI 資料</button>
      </div>
      ${
        notes.length
          ? notes
              .map(
                (n) => `
          <div class="note-card">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong>${esc(n.title)}</strong>
              <span style="font-size:12px; color:var(--ink-muted);">${esc(n.date || "")} ・ 來源：${esc(n.source || "AI 整理")}</span>
            </div>
            <div class="note-content">${esc(n.content)}</div>
          </div>`
              )
              .join("")
          : '<p style="color:var(--ink-secondary);">目前尚未累積筆記。您可以在右側問 AI 後點擊「存入知識庫」，或點上方按鈕手動新增。</p>'
      }
    </div>
  `;
}

// ---- AI Assistant ----
function updateAIStatusBadge() {
  const badge = document.getElementById("aiStatusBadge");
  if (settings.provider === "claude") {
    badge.textContent = settings.claudeKey ? `🟠 ${settings.claudeModel}` : "Claude 未設 Key（外部可用）";
  } else {
    badge.textContent = settings.apiKey ? `♊ ${settings.model}` : "外部連結就緒（未設 Key）";
  }
}

function renderWelcomeAI() {
  const trip = getCurrentTrip();
  chatHistory = [
    {
      role: "assistant",
      text: `已載入「${trip.title}」的完整行程、餐廳與備選資料！\n您可以直接在下方輸入問題（需先於右上角「AI 設定」填入 Gemini API Key），或直接點擊上方「開啟 Gemini / Claude / Perplexity」一鍵帶入行程提問。`
    }
  ];
  renderChatMessages();
}

function renderChatMessages() {
  const box = document.getElementById("aiMessages");
  box.innerHTML = "";
  chatHistory.forEach((m, idx) => {
    const div = document.createElement("div");
    div.className = `ai-msg ${m.role}`;
    div.textContent = m.text;
    if (m.role === "assistant" && idx > 0) {
      const act = document.createElement("div");
      act.className = "ai-msg-actions";
      const saveBtn = document.createElement("button");
      saveBtn.className = "btn btn-sm";
      saveBtn.textContent = "💾 存入知識庫";
      saveBtn.onclick = () => saveAIResponseToNotes(m.text);
      act.appendChild(saveBtn);

      const impBtn = document.createElement("button");
      impBtn.className = "btn btn-sm btn-primary";
      impBtn.textContent = "➕ 匯入行程/備選";
      impBtn.onclick = () => openImportWithText(m.text);
      act.appendChild(impBtn);

      div.appendChild(act);
    }
    box.appendChild(div);
  });
  box.scrollTop = box.scrollHeight;
}

function setAIPanelOpen(open) {
  const panel = document.getElementById("aiPanel");
  const fab = document.getElementById("btnAIFab");
  if (!panel || !fab) return;
  panel.classList.toggle("open", open);
  fab.classList.toggle("active", open);
  fab.setAttribute("aria-expanded", open ? "true" : "false");
  fab.textContent = open ? "✕ 收起 AI" : "✨ AI 助理";
  if (open) {
    const box = document.getElementById("aiMessages");
    if (box) box.scrollTop = box.scrollHeight;
  }
}

async function sendAIMessage() {
  const input = document.getElementById("aiInput");
  const question = input.value.trim();
  if (!question) return;
  setAIPanelOpen(true);

  const useClaude = settings.provider === "claude";
  const activeKey = useClaude ? settings.claudeKey : settings.apiKey;
  const trip = getCurrentTrip();

  if (!activeKey) {
    const fullPrompt = `關於「${trip.title}」：\n${question}\n\n參考行程：\n${summarizeTripForPrompt(trip)}`;
    if (useClaude) {
      showToast("尚未設定 Claude API Key，已為您帶入問題並開啟 Claude 網頁版！");
      window.open(claudeUrl(fullPrompt), "_blank");
    } else {
      showToast("尚未設定 Gemini API Key，已為您帶入問題並開啟 Google AI！");
      openGeminiWithPrompt(fullPrompt);
    }
    return;
  }

  input.value = "";
  chatHistory.push({ role: "user", text: question });
  chatHistory.push({ role: "assistant", text: useClaude ? "Claude 思考中..." : "Gemini 思考中..." });
  renderChatMessages();

  const systemPrompt = `你是使用者的專屬繁體中文旅遊助理。請根據以下行程資料回答問題，若需要補充最新資訊請明確說明。\n\n${summarizeTripForPrompt(trip)}`;

  try {
    let reply = "";
    if (useClaude) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": settings.claudeKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify({
          model: settings.claudeModel || "claude-sonnet-4-5",
          max_tokens: 1500,
          system: systemPrompt,
          messages: [{ role: "user", content: question }]
        })
      });
      const data = await res.json();
      reply =
        data?.content?.[0]?.text ||
        data?.error?.message ||
        "無法取得 Claude 回應，請檢查 Claude API Key 或網路連線。";
    } else {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model || "gemini-2.5-flash")}:generateContent?key=${encodeURIComponent(settings.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: `${systemPrompt}\n\n使用者問題：${question}` }]
              }
            ]
          })
        }
      );
      const data = await res.json();
      reply =
        data?.candidates?.[0]?.content?.parts?.[0]?.text ||
        data?.error?.message ||
        "無法取得 Gemini 回應，請檢查 API Key 或網路連線。";
    }
    chatHistory[chatHistory.length - 1].text = reply;
  } catch (err) {
    chatHistory[chatHistory.length - 1].text = `連線失敗：${err.message}`;
  }
  renderChatMessages();
}

function askAIAbout(promptText) {
  openAskModal(promptText);
}

function openGeminiSingle(promptText) {
  openAskModal(promptText);
}

function openAskModal(initialPrompt) {
  const trip = getCurrentTrip();
  const baseTopic = initialPrompt || trip.title;
  const presets = [
    { label: `📌 ${baseTopic}`, text: baseTopic, defaultOn: true },
    { label: "🕒 最新營業時間、票價與公休日？", text: "最新營業時間、票價與公休日？", defaultOn: false },
    { label: "🍜 附近順路必吃餐廳、咖啡廳或休息點？", text: "這附近有什麼順路必吃餐廳、咖啡廳或適合坐下來休息的地方？", defaultOn: false },
    { label: "🚕 從飯店搭車／叫 Grab 怎麼去最順？", text: "從飯店出發怎麼搭車／叫 Grab 最順？大約多久？", defaultOn: false },
    { label: "⚠️ 容易踩雷的注意事項或必帶物品？", text: "有哪些容易踩雷的注意事項或必帶物品？", defaultOn: false }
  ];

  const selectedSet = new Set(presets.filter((p) => p.defaultOn).map((p) => p.text));

  const syncPromptBox = () => {
    const box = document.getElementById("askModalInput");
    const chosen = presets.filter((p) => selectedSet.has(p.text)).map((p) => p.text);
    if (chosen.length === 0) {
      box.value = "";
    } else if (chosen.length === 1) {
      box.value = chosen[0];
    } else {
      box.value = `關於「${trip.destination}」：\n` + chosen.map((c, i) => `${i + 1}. ${c}`).join("\n");
    }
  };

  document.getElementById("askModalTitle").textContent = `✨ 向 AI 提問 — ${trip.destination}（可複選問題）`;
  const chipsEl = document.getElementById("askPresetChips");
  chipsEl.innerHTML = "";

  presets.forEach((p) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ask-preset-chip ${selectedSet.has(p.text) ? "active" : ""}`;
    btn.textContent = p.label;
    btn.onclick = () => {
      if (selectedSet.has(p.text)) {
        selectedSet.delete(p.text);
        btn.classList.remove("active");
      } else {
        selectedSet.add(p.text);
        btn.classList.add("active");
      }
      syncPromptBox();
      document.getElementById("askModalInput").focus();
    };
    chipsEl.appendChild(btn);
  });

  syncPromptBox();
  openModal("askModal");
  setTimeout(() => document.getElementById("askModalInput").focus(), 60);
}

let activeRecognition = null;
let activeMicBtnId = null;
let activeMicDefaultLabel = "";

function toggleVoiceInput(textareaId, btnId, defaultLabel) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    return showToast("此瀏覽器不支援語音輸入，請使用最新版 Chrome 或 Edge。");
  }

  if (activeRecognition && activeMicBtnId === btnId) {
    activeRecognition.stop();
    return;
  }
  if (activeRecognition) {
    activeRecognition.stop();
  }

  const btn = document.getElementById(btnId);
  const textarea = document.getElementById(textareaId);
  const rec = new SpeechRec();
  rec.lang = "zh-TW";
  rec.interimResults = true;
  rec.continuous = false;

  const baseText = textarea.value ? textarea.value.trim() + " " : "";
  activeRecognition = rec;
  activeMicBtnId = btnId;
  activeMicDefaultLabel = defaultLabel;

  btn.classList.add("mic-listening");
  btn.textContent = "🔴 聆聽中...（點擊停止）";

  rec.onresult = (event) => {
    let transcript = "";
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    textarea.value = baseText + transcript;
  };

  rec.onerror = (e) => {
    showToast(`語音辨識錯誤：${e.error === "not-allowed" ? "請允許 Chrome 使用麥克風權限" : e.error}`);
  };

  rec.onend = () => {
    btn.classList.remove("mic-listening");
    btn.textContent = activeMicDefaultLabel || defaultLabel;
    activeRecognition = null;
    activeMicBtnId = null;
  };

  rec.start();
}

function saveAIResponseToNotes(text) {
  const trip = getCurrentTrip();
  if (!trip.aiNotes) trip.aiNotes = [];
  const firstLine = text.split("\n")[0].slice(0, 36) || "AI 旅遊查詢紀錄";
  trip.aiNotes.unshift({
    id: `note-${Date.now()}`,
    title: firstLine,
    date: new Date().toISOString().slice(0, 10),
    source: `內建 AI (${settings.model})`,
    content: text
  });
  saveDB();
  if (currentTab === "notes") renderTabContent();
  showToast("已存入「AI 累計知識庫」！別忘了匯出資料同步到 GitHub / Drive。");
}

// ---- Modals & CRUD ----
function setDayFilter(val) {
  navigateTo(currentTab, String(val), currentTripId, true);
}

function openModal(id) {
  document.getElementById(id).classList.add("open");
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
}

function createNewTrip() {
  const title = document.getElementById("newTripTitle").value.trim();
  const destination = document.getElementById("newTripDest").value.trim();
  const dates = document.getElementById("newTripDates").value.trim();
  if (!title) return showToast("請輸入行程名稱");

  const newTrip = {
    id: `trip-${Date.now()}`,
    title,
    subtitle: "自訂未來行程",
    destination: destination || title,
    dates: dates || "日期待定",
    center: [25.033, 121.5654],
    zoom: 12,
    flights: [],
    hotels: [],
    days: [{ day: 1, date: "Day 1", title: "第一天行程", items: [] }],
    candidates: [],
    restaurants: [],
    aiNotes: []
  };
  db.trips.push(newTrip);
  currentTripId = newTrip.id;
  saveDB();
  closeModal("addTripModal");
  renderAll();
  showToast(`已建立新行程「${title}」`);
}

function openAddModal(mode) {
  addModalMode = mode;
  document.getElementById("addItemName").value = "";
  document.getElementById("addItemSub").value = "";
  document.getElementById("addItemNotes").value = "";
  if (mode === "candidate") {
    document.getElementById("addItemModalTitle").textContent = "📌 新增備選景點 / 餐廳";
    document.getElementById("addItemNameLabel").textContent = "地點名稱";
    document.getElementById("addItemSubLabel").textContent = "分類（如：備選餐廳 / 想去景點）";
  } else {
    document.getElementById("addItemModalTitle").textContent = "🧠 新增 AI 累計知識筆記";
    document.getElementById("addItemNameLabel").textContent = "筆記標題";
    document.getElementById("addItemSubLabel").textContent = "資料來源（如：Gemini / Claude / YouTube）";
  }
  openModal("addItemModal");
}

function saveAddItem() {
  const name = document.getElementById("addItemName").value.trim();
  const sub = document.getElementById("addItemSub").value.trim();
  const notes = document.getElementById("addItemNotes").value.trim();
  if (!name) return showToast("請填寫名稱或標題");

  const trip = getCurrentTrip();
  if (addModalMode === "candidate") {
    if (!trip.candidates) trip.candidates = [];
    trip.candidates.push({
      name,
      category: sub || "備選地點",
      notes,
      mapQuery: `${trip.destination} ${name}`
    });
  } else {
    if (!trip.aiNotes) trip.aiNotes = [];
    trip.aiNotes.unshift({
      id: `note-${Date.now()}`,
      title: name,
      date: new Date().toISOString().slice(0, 10),
      source: sub || "手動累計",
      content: notes
    });
  }
  saveDB();
  closeModal("addItemModal");
  renderTabContent();
  showToast("已新增並保存！");
}

function exportJSON() {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "trips.json";
  a.click();
  URL.revokeObjectURL(url);
  showToast("已匯出 trips.json！放入 data/ 資料夾並執行同步即可跨裝置更新。");
}

function openImportWithText(text) {
  document.getElementById("importAnyFile").value = "";
  document.getElementById("importPasteText").value = text || "";
  openModal("importModal");
}

function handleAnyFileSelect(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const content = String(reader.result || "");
    if (file.name.toLowerCase().endsWith(".json")) {
      try {
        const parsed = JSON.parse(content);
        if (parsed && Array.isArray(parsed.trips)) {
          db = parsed;
          currentTripId = db.trips[0]?.id || "";
          saveDB();
          closeModal("importModal");
          renderAll();
          showToast(`已成功從 ${file.name} 匯入完整旅遊資料庫！`);
          return;
        }
      } catch {}
    }
    const cleanText = file.name.toLowerCase().match(/\.html?$/)
      ? content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
      : content;
    document.getElementById("importPasteText").value = `[檔案：${file.name}]\n` + cleanText;
    showToast(`已讀取 ${file.name}，請選擇匯入目標位置後按確認！`);
  };
  reader.readAsText(file, "UTF-8");
}

function handleImportConfirm() {
  const raw = document.getElementById("importPasteText").value.trim();
  const target = document.getElementById("importTarget").value;
  if (!raw) return showToast("請先選擇檔案或貼上 AI 推薦內容");

  const trip = getCurrentTrip();
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•\d.\s]+/, "").trim())
    .filter(Boolean);

  if (target === "note") {
    if (!trip.aiNotes) trip.aiNotes = [];
    trip.aiNotes.unshift({
      id: `note-${Date.now()}`,
      title: lines[0]?.slice(0, 40) || "匯入的旅遊資料",
      date: new Date().toISOString().slice(0, 10),
      source: "檔案 / AI 推薦匯入",
      content: raw
    });
    showToast("已存入「AI 累計知識庫」！");
  } else if (target === "candidate") {
    if (!trip.candidates) trip.candidates = [];
    const items = lines.slice(0, 12);
    items.forEach((line) => {
      trip.candidates.push({
        name: line.slice(0, 60),
        category: "AI 推薦匯入",
        notes: line.length > 60 ? line : "旅行中匯入的推薦備選",
        mapQuery: `${trip.destination} ${line.slice(0, 40)}`
      });
    });
    showToast(`已將 ${items.length} 筆推薦加入「備選清單」！`);
  } else if (target.startsWith("day")) {
    const dayNum = Number(target.replace("day", ""));
    const dayObj = (trip.days || []).find((d) => d.day === dayNum) || trip.days?.[0];
    if (dayObj) {
      const items = lines.slice(0, 10);
      items.forEach((line) => {
        dayObj.items.push({
          time: "彈性",
          name: line.slice(0, 50),
          type: "spot",
          transit: "AI 推薦匯入",
          notes: line,
          mapQuery: `${trip.destination} ${line.slice(0, 40)}`
        });
      });
      showToast(`已將 ${items.length} 筆行程加入 Day ${dayObj.day}！`);
    }
  }

  saveDB();
  closeModal("importModal");
  renderTabContent();
}

function importJSON(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (parsed && Array.isArray(parsed.trips)) {
        db = parsed;
        currentTripId = db.trips[0]?.id || "";
        saveDB();
        renderAll();
        showToast("已成功匯入旅遊資料！");
      } else {
        showToast("JSON 格式不符，請確認為 trips.json");
      }
    } catch {
      showToast("讀取 JSON 失敗");
    }
  };
  reader.readAsText(file);
}

function resetToDefaultData() {
  if (!confirm("確定要從專案的 data/trips-data.js 重新載入資料嗎？（瀏覽器內尚未匯出的暫存修改將會被覆蓋）")) return;
  localStorage.removeItem(STORAGE_KEY);
  db = loadDB();
  currentTripId = db.trips[0]?.id || "";
  renderAll();
  showToast("已重新載入最新專案資料");
}

// ---- Helpers ----
function mapsUrl(q) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q || "")}`;
}

function claudeUrl(q) {
  return `https://claude.ai/new?q=${encodeURIComponent(q || "")}`;
}

function copyTextFallback(text) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).catch(() => {});
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  try { document.execCommand("copy"); } catch {}
  document.body.removeChild(ta);
}

function openGeminiWithPrompt(prompt) {
  copyTextFallback(prompt);
  const aiUrl = `https://www.google.com/search?udm=50&q=${encodeURIComponent(prompt)}`;
  showToast("已將題目直接帶入 Google AI 模式（同時已複製到剪貼簿）！");
  window.open(aiUrl, "_blank");
}

function buildDayRouteUrl(items) {
  const queries = items.filter((i) => i.mapQuery).map((i) => i.mapQuery);
  if (queries.length < 2) return "";
  const origin = encodeURIComponent(queries[0]);
  const dest = encodeURIComponent(queries[queries.length - 1]);
  const waypoints = queries.slice(1, -1).map((q) => encodeURIComponent(q)).join("|");
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}${waypoints ? `&waypoints=${waypoints}` : ""}`;
}

function summarizeTripForPrompt(trip) {
  const daysSummary = (trip.days || [])
    .map((d) => `Day ${d.day} (${d.date}) ${d.title}: ${(d.items || []).map((i) => `${i.time} ${i.name}`).join(" -> ")}`)
    .join("\n");
  const restSummary = (trip.restaurants || []).map((r) => r.name).join("、");
  return `目的地：${trip.destination}\n日期：${trip.dates}\n每日行程：\n${daysSummary}\n收錄餐廳：${restSummary}`;
}

function typeLabel(t) {
  if (t === "food") return "美食";
  if (t === "hotel") return "住宿";
  if (t === "transport") return "交通";
  if (t === "rest") return "休息";
  return "景點";
}

// ---- Nearby Resources Explorer (複合式複選過濾) ----
function collectAllPlaces(trip) {
  const list = [];
  const seen = new Set();
  const pushUnique = (obj) => {
    if (!obj.lat || !obj.lng) return;
    const key = `${obj.kind}:${obj.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push(obj);
  };

  (trip.hotels || []).forEach((h) =>
    pushUnique({
      kind: "hotel",
      name: h.name,
      sub: h.nights || "住宿飯店",
      notes: h.notes || h.address || "",
      priceTier: "high",
      tags: ["有冷氣", "適合休息"],
      ratingScore: 4.5,
      lat: h.lat,
      lng: h.lng,
      mapQuery: h.mapQuery || h.name
    })
  );

  (trip.restaurants || []).forEach((r) =>
    pushUnique({
      kind: "food",
      name: r.name,
      sub: `${r.rating || "精選美食"} · ${r.hours || ""}`,
      notes: `${r.signature ? "必點：" + r.signature + "。" : ""}${r.notes || ""}`,
      priceTier: r.priceTier || "mid",
      tags: r.tags || ["人氣推薦"],
      ratingScore: parseRating(r.rating),
      lat: r.lat,
      lng: r.lng,
      mapQuery: r.mapQuery || r.englishName || r.name
    })
  );

  (trip.restSpots || []).forEach((rs) =>
    pushUnique({
      kind: "rest",
      name: rs.name,
      sub: `${rs.category || "休息地點"} · ${rs.hours || ""}`,
      notes: rs.notes || "",
      priceTier: rs.priceTier || "free",
      tags: rs.tags || ["適合休息"],
      ratingScore: 4.6,
      lat: rs.lat,
      lng: rs.lng,
      mapQuery: rs.mapQuery || rs.name
    })
  );

  (trip.days || []).forEach((d) => {
    (d.items || []).forEach((it) => {
      if (it.type === "spot") {
        pushUnique({
          kind: "spot",
          name: it.name,
          sub: `Day ${d.day} 景點 · ${it.time || ""}`,
          notes: it.notes || "",
          priceTier: it.priceTier || "mid",
          tags: it.tags || ["人氣推薦"],
          ratingScore: 4.5,
          lat: it.lat,
          lng: it.lng,
          mapQuery: it.mapQuery || it.name
        });
      }
    });
  });

  return list;
}

function renderNearbyTab(container) {
  const trip = getCurrentTrip();
  const allPlaces = collectAllPlaces(trip);

  // 決定中心座標
  let anchorLat = trip.center?.[0] || 13.7367;
  let anchorLng = trip.center?.[1] || 100.5331;
  let anchorName = "行程預設中心";

  if (nearbyState.useGps && nearbyState.gpsLat != null) {
    anchorLat = nearbyState.gpsLat;
    anchorLng = nearbyState.gpsLng;
    anchorName = "我的目前 GPS 位置";
  } else if (allPlaces.length > 0) {
    const idx = Math.min(Number(nearbyState.anchorIndex) || 0, allPlaces.length - 1);
    anchorLat = allPlaces[idx].lat;
    anchorLng = allPlaces[idx].lng;
    anchorName = allPlaces[idx].name;
  }

  // 計算距離與複合篩選
  const priceOrder = { free: 0, low: 1, mid: 2, high: 3 };
  const results = allPlaces
    .map((p) => ({
      ...p,
      distKm: haversineKm(anchorLat, anchorLng, p.lat, p.lng)
    }))
    .filter((p) => {
      if (nearbyState.categories.length > 0 && !nearbyState.categories.includes(p.kind)) return false;
      if (nearbyState.maxKm !== "all" && p.distKm > Number(nearbyState.maxKm)) return false;
      if (nearbyState.prices.length > 0 && !nearbyState.prices.includes(p.priceTier)) return false;
      if (nearbyState.tags.length > 0 && !nearbyState.tags.every((t) => (p.tags || []).includes(t))) return false;
      if (!matchesSearch(p.name, p.sub, p.notes, ...(p.tags || []))) return false;
      return true;
    })
    .sort((a, b) => {
      if (nearbyState.sortBy === "rating") return b.ratingScore - a.ratingScore || a.distKm - b.distKm;
      if (nearbyState.sortBy === "price") return (priceOrder[a.priceTier] ?? 2) - (priceOrder[b.priceTier] ?? 2) || a.distKm - b.distKm;
      return a.distKm - b.distKm;
    });

  const anchorOptions = allPlaces
    .map((p, i) => `<option value="${i}" ${!nearbyState.useGps && String(i) === String(nearbyState.anchorIndex) ? "selected" : ""}>📌 以「${esc(p.name)}」為中心</option>`)
    .join("");

  const catOptions = [
    ["food", "🍜 餐廳美食"],
    ["spot", "🏛️ 旅遊景點"],
    ["rest", "☕ 坐下來休息"],
    ["hotel", "🏨 住宿飯店"]
  ];
  const distOptions = [
    ["all", "不限距離"],
    ["1", "1 km 內（步行）"],
    ["3", "3 km 內"],
    ["5", "5 km 內"],
    ["10", "10 km 內"]
  ];
  const priceOptions = [
    ["free", "🆓 免費"],
    ["low", "$ 平價"],
    ["mid", "$$ 中價"],
    ["high", "$$$ 高價"]
  ];
  const tagOptions = ["人氣推薦", "適合休息", "有冷氣", "深夜營業", "米其林"];

  const liveMapCafeUrl = `https://www.google.com/maps/search/cafe+rest/@${anchorLat},${anchorLng},15z`;
  const liveMapFoodUrl = `https://www.google.com/maps/search/restaurant/@${anchorLat},${anchorLng},15z`;

  container.innerHTML = `
    <div class="nearby-filter-panel">
      <div class="nearby-anchor-bar">
        <button class="btn btn-sm ${nearbyState.useGps ? "btn-primary" : ""}" onclick="useCurrentGPS()">📍 使用目前 GPS 定位</button>
        <select onchange="setNearbyAnchor(this.value)">${anchorOptions}</select>
        <a class="btn btn-sm" href="${liveMapCafeUrl}" target="_blank" rel="noopener">☕ 地圖找附近咖啡廳</a>
        <a class="btn btn-sm" href="${liveMapFoodUrl}" target="_blank" rel="noopener">🍽️ 地圖找附近餐廳</a>
      </div>

      <div class="filter-row filter-row--cat">
        <span class="filter-label">種類（複選）</span>
        ${catOptions
          .map(
            ([val, label]) =>
              `<button class="multi-chip ${nearbyState.categories.includes(val) ? "active" : ""}" onclick="toggleNearbyMulti('categories', '${val}')">${label}</button>`
          )
          .join("")}
      </div>

      <div class="filter-row filter-row--dist">
        <span class="filter-label">距離範圍</span>
        ${distOptions
          .map(
            ([val, label]) =>
              `<button class="multi-chip ${String(nearbyState.maxKm) === val ? "active" : ""}" onclick="setNearbyDistance('${val}')">${label}</button>`
          )
          .join("")}
      </div>

      <div class="filter-row filter-row--price">
        <span class="filter-label">價格（複選）</span>
        ${priceOptions
          .map(
            ([val, label]) =>
              `<button class="multi-chip ${nearbyState.prices.includes(val) ? "active" : ""}" onclick="toggleNearbyMulti('prices', '${val}')">${label}</button>`
          )
          .join("")}
      </div>

      <div class="filter-row filter-row--tag">
        <span class="filter-label">特色（複選）</span>
        ${tagOptions
          .map(
            (t) =>
              `<button class="multi-chip ${nearbyState.tags.includes(t) ? "active" : ""}" onclick="toggleNearbyMulti('tags', '${t}')">${t}</button>`
          )
          .join("")}
      </div>

      <div class="filter-row" style="margin-bottom:0; justify-content:space-between; padding-top:6px; border-top:1px dashed var(--border-hairline);">
        <div style="font-size:13px; color:var(--ink-secondary);">
          基準點：<strong>${esc(anchorName)}</strong> ・ 共篩選出 <strong>${results.length}</strong> 筆資源
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <span style="font-size:12.5px; color:var(--ink-muted);">排序：</span>
          <select onchange="setNearbySort(this.value)" style="border:1px solid var(--border-hairline); border-radius:6px; padding:3px 8px; font-size:12.5px;">
            <option value="distance" ${nearbyState.sortBy === "distance" ? "selected" : ""}>距離最近優先</option>
            <option value="rating" ${nearbyState.sortBy === "rating" ? "selected" : ""}>人氣評分優先</option>
            <option value="price" ${nearbyState.sortBy === "price" ? "selected" : ""}>價格由低到高</option>
          </select>
          <button class="btn btn-sm" onclick="resetNearbyFilters()">清除條件</button>
        </div>
      </div>
    </div>

    <div class="cards-grid">
      ${
        results.length
          ? results
              .map(
                (p) => `
          <div class="info-card info-card--${esc(p.kind)}">
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                <div style="display:flex; gap:5px; align-items:center;">
                  <span class="type-tag type-${esc(p.kind)}">${typeLabel(p.kind)}</span>
                  <span class="price-badge">${priceLabel(p.priceTier)}</span>
                </div>
                <span class="distance-badge">距 ${formatDist(p.distKm)}</span>
              </div>
              <h3 style="margin-top:8px;">${esc(p.name)}</h3>
              <div class="en-name">${esc(p.sub)}</div>
              <div class="info-meta" style="margin-top:6px;">${esc(p.notes)}</div>
              <div style="margin-top:6px; display:flex; gap:4px; flex-wrap:wrap;">
                ${(p.tags || []).map((t) => `<span style="font-size:11px; background:var(--bg-subtle); padding:1px 6px; border-radius:4px; color:var(--ink-secondary);">#${esc(t)}</span>`).join("")}
              </div>
            </div>
            <div class="item-actions">
              <a class="btn btn-sm btn-primary" href="${mapsUrl(p.mapQuery)}" target="_blank" rel="noopener">📍 導航前往</a>
              <button class="btn btn-sm" onclick="askAIAbout('${escAttr(trip.destination + " " + p.name)} 目前營業狀態、評價與推薦重點？')">✨ 問 AI</button>
              <a class="btn btn-sm" href="${claudeUrl(trip.destination + "「" + p.name + "」評價與攻略")}" target="_blank" rel="noopener">🟠 Claude</a>
            </div>
          </div>`
              )
              .join("")
          : '<div class="day-card" style="grid-column:1/-1;">沒有符合目前複合篩選條件的地點，請嘗試放寬距離或取消部分勾選條件。</div>'
      }
    </div>
  `;
}

function toggleNearbyMulti(field, val) {
  const arr = nearbyState[field];
  const idx = arr.indexOf(val);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(val);
  renderTabContent();
}

function setNearbyDistance(val) {
  nearbyState.maxKm = val;
  renderTabContent();
}

function setNearbySort(val) {
  nearbyState.sortBy = val;
  renderTabContent();
}

function setNearbyAnchor(val) {
  nearbyState.useGps = false;
  nearbyState.anchorIndex = val;
  renderTabContent();
}

function resetNearbyFilters() {
  nearbyState.categories = ["food", "spot", "rest"];
  nearbyState.maxKm = "all";
  nearbyState.prices = [];
  nearbyState.tags = [];
  nearbyState.sortBy = "distance";
  renderTabContent();
}

function useCurrentGPS() {
  if (!navigator.geolocation) {
    return showToast("此瀏覽器不支援 GPS 定位，請改選行程地點作為中心。");
  }
  showToast("正在取得目前 GPS 位置...");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      nearbyState.gpsLat = pos.coords.latitude;
      nearbyState.gpsLng = pos.coords.longitude;
      nearbyState.useGps = true;
      renderTabContent();
      showToast("已切換為目前 GPS 定位！");
    },
    (err) => {
      showToast("無法取得 GPS 定位（請確認瀏覽器定位權限），將維持使用選定地點。");
      console.warn(err);
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDist(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

function priceLabel(tier) {
  if (tier === "free") return "🆓 免費";
  if (tier === "low") return "$ 平價";
  if (tier === "high") return "$$$ 高價";
  return "$$ 中價";
}

function parseRating(str) {
  const m = String(str || "").match(/(\d\.\d)/);
  return m ? parseFloat(m[1]) : 4.4;
}

function matchesSearch(...fields) {
  if (!searchQuery) return true;
  return fields.some((f) => String(f || "").toLowerCase().includes(searchQuery));
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escAttr(str) {
  return esc(str).replace(/'/g, "\\'");
}
