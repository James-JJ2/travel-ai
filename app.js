const STORAGE_KEY = "travel_ai_db_v1";
const SETTINGS_KEY = "travel_ai_settings_v1";

let db = loadDB();
let settings = loadSettings();
let currentTripId = db.trips[0]?.id || "";
let currentTab = "itinerary";
let selectedDay = "all";
let searchQuery = "";
let leafletMap = null;
let addModalMode = "note"; // "note" | "candidate"
let chatHistory = [];

// ---- Init ----
document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  renderAll();
  renderWelcomeAI();
});

function loadDB() {
  const fallback = window.TRAVEL_AI_DEFAULT_DATA || { version: "1.0.0", trips: [] };
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.trips) && parsed.trips.length > 0) {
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
    if (raw) return JSON.parse(raw);
  } catch {}
  return { apiKey: "", model: "gemini-2.5-flash" };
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
      document.querySelectorAll(".nav-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentTab = btn.dataset.tab;
      renderTabContent();
    });
  });

  document.getElementById("btnSettings").addEventListener("click", () => {
    document.getElementById("geminiKeyInput").value = settings.apiKey || "";
    document.getElementById("geminiModelInput").value = settings.model || "gemini-2.5-flash";
    openModal("settingsModal");
  });

  document.getElementById("btnSaveSettings").addEventListener("click", () => {
    settings.apiKey = document.getElementById("geminiKeyInput").value.trim();
    settings.model = document.getElementById("geminiModelInput").value;
    saveSettings();
    updateAIStatusBadge();
    closeModal("settingsModal");
    showToast("AI 設定已儲存於本機瀏覽器");
  });

  document.getElementById("btnCreateTrip").addEventListener("click", createNewTrip);
  document.getElementById("btnSaveAddItem").addEventListener("click", saveAddItem);

  document.getElementById("btnExport").addEventListener("click", exportJSON);
  document.getElementById("importFile").addEventListener("change", importJSON);

  document.getElementById("openChatGPT").addEventListener("click", () => {
    const trip = getCurrentTrip();
    const q = `我正在規劃「${trip.title}」（${trip.dates}）。請幫我根據以下行程提供最新建議與注意事項：\n${summarizeTripForPrompt(trip)}`;
    window.open(`https://chatgpt.com/?q=${encodeURIComponent(q)}`, "_blank");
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

  document.getElementById("btnSendAI").addEventListener("click", sendAIMessage);
  document.getElementById("aiInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendAIMessage();
    }
  });
}

// ---- Render ----
function renderAll() {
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
      currentTripId = trip.id;
      selectedDay = "all";
      renderAll();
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

  const flightsHtml = (trip.flights || [])
    .map(
      (f) =>
        `<div class="meta-line"><strong>${esc(f.direction)}</strong> ${esc(f.airline)} ${esc(f.flightNo)}｜${esc(f.route)}</div>`
    )
    .join("");

  const hotelsHtml = (trip.hotels || [])
    .map(
      (h) =>
        `<div class="meta-line">
          <strong>${esc(h.nights || "住宿")}</strong>：
          <a href="${mapsUrl(h.mapQuery || h.name)}" target="_blank" rel="noopener">${esc(h.name)}</a>
          <span style="color:var(--ink-muted)">(${esc(h.notes || "")})</span>
        </div>`
    )
    .join("");

  hero.innerHTML = `
    <div class="trip-hero-top">
      <div>
        <h1>${esc(trip.title)}</h1>
        <p class="trip-subtitle">${esc(trip.destination)} ・ ${esc(trip.dates)} ・ ${esc(trip.subtitle || "")}</p>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button class="btn btn-sm" onclick="askAIAbout('${escAttr(trip.title)} 整體行程最新建議與避雷')">✨ AI 健檢行程</button>
        <button class="btn btn-sm" onclick="resetToDefaultData()" title="載入檔案預設資料">🔄 重置同步檔案</button>
      </div>
    </div>
    <div class="trip-meta-grid">
      <div class="meta-box">
        <div class="meta-box-title">✈️ 航班資訊</div>
        ${flightsHtml || '<div class="meta-line">尚未設定航班</div>'}
      </div>
      <div class="meta-box">
        <div class="meta-box-title">🏨 住宿資訊（點擊開啟地圖）</div>
        ${hotelsHtml || '<div class="meta-line">尚未設定飯店</div>'}
      </div>
    </div>
  `;
}

function renderTabContent() {
  const container = document.getElementById("tabContent");
  if (currentTab === "itinerary") renderItinerary(container);
  else if (currentTab === "restaurants") renderRestaurants(container);
  else if (currentTab === "map") renderMapTab(container);
  else if (currentTab === "notes") renderNotesTab(container);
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

  const daysHtml = filteredDays
    .map((d) => {
      const items = (d.items || []).filter((it) => matchesSearch(it.name, it.notes, it.transit));
      if (searchQuery && items.length === 0) return "";
      const routeUrl = buildDayRouteUrl(d.items || []);

      return `
        <div class="day-card">
          <div class="day-header">
            <h3 class="day-title"><span class="day-badge">DAY ${d.day} · ${esc(d.date)}</span>${esc(d.title)}</h3>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${routeUrl ? `<a class="btn btn-sm btn-primary" href="${routeUrl}" target="_blank" rel="noopener">🧭 開啟整日 Google 路線</a>` : ""}
              <button class="btn btn-sm" onclick="askAIAbout('Day ${d.day} (${escAttr(d.title)}) 的時間安排與交通建議')">✨ 問 AI 這天</button>
            </div>
          </div>
          <div class="timeline">
            ${items
              .map(
                (it) => `
              <div class="timeline-item">
                <div class="item-time">${esc(it.time || "--:--")}</div>
                <div>
                  <div class="item-head">
                    <span class="item-name">${esc(it.name)}</span>
                    <span class="type-tag type-${esc(it.type || "spot")}">${typeLabel(it.type)}</span>
                  </div>
                  ${it.transit ? `<div class="item-transit">🚌 ${esc(it.transit)}</div>` : ""}
                  ${it.notes ? `<div class="item-notes">${esc(it.notes)}</div>` : ""}
                  <div class="item-actions">
                    <a class="btn btn-sm" href="${mapsUrl(it.mapQuery || it.name)}" target="_blank" rel="noopener">📍 Google 地圖</a>
                    <button class="btn btn-sm" onclick="askAIAbout('${escAttr(trip.destination + " " + it.name)} 最新營業資訊、必看/必點推薦與注意事項')">✨ 問內建 AI</button>
                    <a class="btn btn-sm" href="${chatgptUrl(trip.destination + "「" + it.name + "」最新評價、營業時間與必吃必玩推薦？")}" target="_blank" rel="noopener">💬 ChatGPT</a>
                    <button class="btn btn-sm" onclick="openGeminiSingle('${escAttr(trip.destination + "「" + it.name + "」最新評價、營業時間與必吃必玩推薦？")}')">♊ Gemini</button>
                  </div>
                </div>
              </div>`
              )
              .join("")}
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
          <div class="info-card">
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

  container.innerHTML = filterHtml + (daysHtml || '<div class="day-card">找不到符合搜尋條件的行程。</div>') + candidatesHtml;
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
        <div class="info-card">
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
            <a class="btn btn-sm" href="${chatgptUrl(trip.destination + "「" + r.name + "」必點菜色、人均消費與排隊攻略？")}" target="_blank" rel="noopener">💬 ChatGPT</a>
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
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors"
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
          <a href="${chatgptUrl(trip.destination + " " + title + " 旅遊攻略")}" target="_blank" rel="noopener" style="font-size:12px; font-weight:600;">💬 問 ChatGPT</a>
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
  badge.textContent = settings.apiKey ? `✅ ${settings.model}` : "外部連結就緒（未設 API Key）";
}

function renderWelcomeAI() {
  const trip = getCurrentTrip();
  chatHistory = [
    {
      role: "assistant",
      text: `已載入「${trip.title}」的完整行程、餐廳與備選資料！\n您可以直接在下方輸入問題（需先於右上角「AI 設定」填入 Gemini API Key），或直接點擊上方「開啟 Gemini / ChatGPT / Perplexity」一鍵帶入行程提問。`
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
      div.appendChild(act);
    }
    box.appendChild(div);
  });
  box.scrollTop = box.scrollHeight;
}

async function sendAIMessage() {
  const input = document.getElementById("aiInput");
  const question = input.value.trim();
  if (!question) return;

  if (!settings.apiKey) {
    showToast("尚未設定 Gemini API Key，已為您複製問題並開啟 Gemini 網頁版！");
    const trip = getCurrentTrip();
    openGeminiWithPrompt(`關於「${trip.title}」：\n${question}\n\n參考行程：\n${summarizeTripForPrompt(trip)}`);
    return;
  }

  input.value = "";
  chatHistory.push({ role: "user", text: question });
  chatHistory.push({ role: "assistant", text: "思考與查詢中..." });
  renderChatMessages();

  const trip = getCurrentTrip();
  const systemPrompt = `你是使用者的專屬繁體中文旅遊助理。請根據以下行程資料回答問題，若需要補充最新資訊請明確說明。\n\n${summarizeTripForPrompt(trip)}`;

  try {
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
    const reply =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      data?.error?.message ||
      "無法取得 AI 回應，請檢查 API Key 或網路連線。";
    chatHistory[chatHistory.length - 1].text = reply;
  } catch (err) {
    chatHistory[chatHistory.length - 1].text = `連線失敗：${err.message}`;
  }
  renderChatMessages();
}

function askAIAbout(promptText) {
  const input = document.getElementById("aiInput");
  input.value = promptText;
  input.focus();
  if (settings.apiKey) {
    sendAIMessage();
  } else {
    showToast("已填入問題！按「送出」即可開啟 Gemini，或在設定填入 API Key。");
  }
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
  selectedDay = String(val);
  renderTabContent();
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
    document.getElementById("addItemSubLabel").textContent = "資料來源（如：Gemini / ChatGPT / YouTube）";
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

function chatgptUrl(q) {
  return `https://chatgpt.com/?q=${encodeURIComponent(q || "")}`;
}

function openGeminiSingle(prompt) {
  openGeminiWithPrompt(prompt);
}

function openGeminiWithPrompt(prompt) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(prompt).catch(() => {});
  }
  showToast("已複製問題與行程資料！即將開啟 Gemini，直接貼上 (Ctrl+V) 即可提問。");
  setTimeout(() => {
    window.open("https://gemini.google.com/app", "_blank");
  }, 450);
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
  return "景點";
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
