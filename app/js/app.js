import {
  buildChecklistMarkdown,
  buildChecklistMeta,
  buildChecklistPrintHtml,
  buildChecklistWhatsappText,
  renderChecklistToPngDataUrl,
} from "./checklist_export.js";
import {
  APPROVED_MODELS,
  AUDITED_CANDIDATES,
  CHECKLIST_GROUPS,
  DEALERSHIPS,
  REJECTED_MODELS,
} from "./data.js";
import { evaluateCar } from "./evaluator.js";
import { formatBrl, lookupFipe, lookupFipeByCode } from "./fipe.js";
import { analyzePlate, lookupPlateViaApi, normalizePlate } from "./plate.js";
import {
  clearVisionCache,
  deleteCarEntry,
  exportBackupJson,
  getVisionCacheCount,
  importBackupJson,
  listSavedCars,
  loadChecklistMeta,
  loadChecklistState,
  loadSettings,
  loadVisionUsage,
  resetTodayVisionUsage,
  saveCarEntry,
  saveChecklistMeta,
  saveChecklistState,
  saveSettings,
} from "./storage.js";
import { identifyCarFromImage } from "./vision.js";

const $ = (id) => document.getElementById(id);

let lastEvaluationPayload = null;

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2600);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    return true;
  }
}

/* ========================= TABS ========================= */
function switchTab(tabName) {
  document.querySelectorAll(".tab-panel").forEach((el) => {
    el.classList.toggle("active", el.id === `tab-${tabName}`);
  });
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  if (tabName === "plan") renderSavedCars();
}

/* ========================= PLACA ========================= */
function renderPlateState() {
  const raw = $("plateInput").value;
  const clean = normalizePlate(raw);
  if ($("plateInput").value !== clean) {
    $("plateInput").value = clean;
  }
  const info = analyzePlate(clean);
  const meta = $("plateMeta");
  if (!clean) {
    meta.innerHTML = `<span class="muted">Aceita Mercosul (ITH5D38) ou antiga (ABC1234).</span>`;
    return info;
  }
  if (!info.valid) {
    meta.innerHTML = `<span class="pill pill-red">${escapeHtml(info.message)}</span>`;
    return info;
  }
  const rsPill = info.isRS
    ? `<span class="pill pill-green">✅ Prefixo RS (${clean.slice(0, 3)})</span>`
    : `<span class="pill pill-amber">⚠️ Prefixo fora do RS</span>`;
  const eqLabel = info.format === "MERCOSUL" ? `Antiga: ${info.old}` : `Mercosul: ${info.mercosul}`;
  meta.innerHTML = `
    <span class="pill">${info.format}</span>
    <span class="pill">${escapeHtml(eqLabel)}</span>
    ${rsPill}
  `;
  return info;
}

async function openPlatePortal(portalKey) {
  const info = renderPlateState();
  if (info.valid) {
    await copyText(info.clean);
    showToast(`Placa ${info.clean} copiada! Cole na consulta.`);
  }
  const urls = {
    buscaplacas: "https://buscaplacas.com.br/",
    olhonocarro: "https://www.olhonocarro.com.br/",
    detranRs: "https://www.detran.rs.gov.br/consulta-veiculos",
  };
  window.open(urls[portalKey], "_blank", "noopener,noreferrer");
}

async function handlePlateApiLookup() {
  const info = renderPlateState();
  const statusEl = $("plateApiStatus");
  if (!info.valid) {
    showToast("Digite uma placa válida primeiro.");
    return;
  }
  statusEl.textContent = `Consultando ${info.clean} em /api/plate...`;
  try {
    const res = await lookupPlateViaApi(info.clean);
    if (!res.configured) {
      statusEl.textContent = res.message;
      return;
    }
    const d = res.data;
    if (d.brand) $("brandInput").value = d.brand;
    if (d.model) $("modelInput").value = d.model;
    if (d.year) $("yearInput").value = d.year;
    statusEl.textContent = `Dados encontrados (${d.cached ? "cache D1" : "API"}): ${d.brand || ""} ${d.model || ""} ${d.year || ""}`;
    await handleEvaluate();
  } catch (err) {
    statusEl.textContent = err.message;
  }
}

/* ========================= FOTO / VISÃO ========================= */
function renderVisionQuota() {
  const s = loadSettings();
  const u = loadVisionUsage();
  const limit = Number(s.dailyVisionLimit);
  const limitLabel = limit > 0 ? `${u.calls}/${limit}` : `${u.calls}/∞`;
  const pill = $("visionQuotaPill");
  if (pill) {
    pill.textContent = `Fotos hoje: ${limitLabel} • ${u.tokens.toLocaleString("pt-BR")} tokens`;
    pill.className = `pill ${limit > 0 && u.calls >= limit ? "pill-red" : ""}`;
  }
  const summary = $("visionUsageSummary");
  if (summary) {
    const cacheCount = getVisionCacheCount();
    summary.innerHTML = `Hoje (${escapeHtml(u.date)}): <strong>${limitLabel}</strong> chamadas • <strong>${u.tokens.toLocaleString("pt-BR")}</strong> tokens • <strong>${u.cacheHits}</strong> acertos de cache (0 tokens) • <strong>${cacheCount}</strong> fotos em cache local.`;
  }
}

async function handlePhotoSelected(file) {
  if (!file) return;
  const statusEl = $("visionStatus");
  const previewEl = $("photoPreview");
  const settings = loadSettings();

  statusEl.textContent = "Comprimindo foto (768px) e identificando carro com IA...";
  try {
    const { source, previewUrl, data, tokensUsed } = await identifyCarFromImage(file, {
      clientApiKey: settings.geminiApiKey,
      dailyLimit: settings.dailyVisionLimit,
    });
    renderVisionQuota();
    previewEl.src = previewUrl;
    previewEl.classList.remove("hidden");

    if (data.brand) $("brandInput").value = data.brand;
    if (data.model) $("modelInput").value = data.model;
    if (data.year) $("yearInput").value = data.year;
    if (data.askingPrice) $("askingInput").value = data.askingPrice;
    if (data.storeName) $("storeInput").value = data.storeName;
    if (data.transmission) {
      const t = String(data.transmission).toLowerCase();
      $("transmissionInput").value = t.includes("manual")
        ? "Manual"
        : t.includes("auto") || t.includes("cvt")
          ? "Automático / CVT"
          : "Desconhecido";
    }
    if (data.plate) {
      $("plateInput").value = normalizePlate(data.plate);
      renderPlateState();
    }

    const tokenNote = source === "cache" ? "cache, 0 tokens" : `${tokensUsed || 0} tokens`;
    statusEl.textContent = `Identificado (${source}, ${tokenNote}, confiança ${data.confidence || "média"}): ${data.brand || "?"} ${data.model || "?"} ${data.year || ""}${data.notes ? ` — ${data.notes}` : ""}`;
    await handleEvaluate(data.notes || "");
  } catch (err) {
    renderVisionQuota();
    statusEl.textContent = err.message;
    showToast("Não foi possível ler a foto automaticamente.");
  }
}

/* ========================= FIPE + VEREDITO ========================= */
async function handleEvaluate(extraNotes = "") {
  const settings = loadSettings();
  const budget = Number(settings.budget) || 59900;
  const brand = $("brandInput").value.trim();
  const model = $("modelInput").value.trim();
  const year = $("yearInput").value.trim();
  const code = $("codeInput").value.trim();
  const askingRaw = $("askingInput").value.trim();
  const asking = askingRaw ? Number(askingRaw) : null;
  const transmission = $("transmissionInput").value;
  const storeName = $("storeInput").value.trim();
  const plate = normalizePlate($("plateInput").value);

  if (!code && (!brand || !model)) {
    showToast("Informe Marca + Modelo ou um Código FIPE.");
    return;
  }

  const btn = $("btnEvaluate");
  const out = $("resultContainer");
  btn.disabled = true;
  btn.textContent = "⏳ Consultando Tabela FIPE...";
  out.classList.remove("hidden");
  out.innerHTML = `<div class="card muted">Buscando cotação oficial na Tabela FIPE...</div>`;

  let fipeResults = [];
  let fipeError = "";
  let resolvedBrand = brand;
  let resolvedModel = model;
  let resolvedYear = year;

  try {
    if (code) {
      fipeResults = await lookupFipeByCode(code, { year, asking, budget, limit: 4 });
      if (fipeResults[0]) {
        resolvedBrand = fipeResults[0].brand;
        resolvedModel = fipeResults[0].model;
        resolvedYear = fipeResults[0].modelYear;
      }
    } else {
      const res = await lookupFipe({ brand, model, year, asking, budget, limit: 5 });
      fipeResults = res.results;
      resolvedBrand = res.brand?.name || brand;
    }
  } catch (err) {
    fipeError = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "🚀 Consultar FIPE & Avaliar no Plano";
  }

  const primaryFipe = fipeResults[0] || null;
  const evaluation = evaluateCar({
    brand: resolvedBrand,
    model: primaryFipe?.model || resolvedModel,
    year: primaryFipe?.modelYear || resolvedYear,
    transmission,
    asking,
    fipeValue: primaryFipe?.fipeValue || null,
    budget,
    storeName,
    notes: extraNotes,
  });

  lastEvaluationPayload = {
    brand: resolvedBrand,
    model: primaryFipe?.model || resolvedModel,
    year: primaryFipe?.modelYear || resolvedYear || "",
    plate,
    transmission,
    asking,
    fipeValue: primaryFipe?.fipeValue || null,
    fipeCode: primaryFipe?.codeFipe || code || "",
    storeName,
    verdict: evaluation.verdict,
    headline: evaluation.headline,
  };

  // Preenche metadados do relatório de checklist se ainda estiverem vazios
  const chkVehicleEl = $("chkVehicle");
  const chkPlateStoreEl = $("chkPlateStore");
  const metaPatch = {};
  if (chkVehicleEl && !chkVehicleEl.value.trim()) {
    const label = `${lastEvaluationPayload.brand} ${lastEvaluationPayload.model} ${lastEvaluationPayload.year}`.trim();
    if (label) {
      chkVehicleEl.value = label;
      metaPatch.vehicle = label;
    }
  }
  if (chkPlateStoreEl && !chkPlateStoreEl.value.trim()) {
    const ps = [plate, storeName].filter(Boolean).join(" — ");
    if (ps) {
      chkPlateStoreEl.value = ps;
      metaPatch.plateStore = ps;
    }
  }
  if (Object.keys(metaPatch).length) {
    saveChecklistMeta(metaPatch);
  }

  renderEvaluationResult(evaluation, fipeResults, fipeError);
}

function renderEvaluationResult(evaluation, fipeResults, fipeError) {
  const out = $("resultContainer");
  const reasonsHtml = evaluation.reasons
    .map((r) => `<li>${escapeHtml(r)}</li>`)
    .join("");
  const checksHtml = evaluation.checks.length
    ? `<h3>Pontos obrigatórios para checar</h3><ul class="clean-list">${evaluation.checks
        .map((c) => `<li>${escapeHtml(c)}</li>`)
        .join("")}</ul>`
    : "";

  const fipeHtml = fipeResults.length
    ? fipeResults
        .map((item) => {
          const a = item.analysis;
          const diffLine = a
            ? `<div class="muted" style="margin-top:4px;">
                 Pedido: <strong>${formatBrl(a.asking)}</strong> (${formatBrl(a.diffFromFipe, { signed: true })} | ${a.diffFromFipePct > 0 ? "+" : ""}${a.diffFromFipePct.toFixed(1)}% vs FIPE)<br/>
                 ${escapeHtml(a.signal)}<br/>
                 ${
                   a.discountNeededForBudget > 0
                     ? `Para teto de ${formatBrl(a.budget)}: precisa baixar <strong>${formatBrl(a.discountNeededForBudget)}</strong> (${a.discountNeededForBudgetPct.toFixed(1)}%).`
                     : `Já cabe no teto de ${formatBrl(a.budget)} com folga de <strong>${formatBrl(Math.abs(a.discountNeededForBudget))}</strong>.`
                 }
               </div>`
            : "";
          return `
            <div class="fipe-item">
              <div class="item-top">
                <div class="item-title">${escapeHtml(item.brand)} ${escapeHtml(item.model)} (${escapeHtml(item.modelYear)})</div>
                <span class="pill">${escapeHtml(item.codeFipe)}</span>
              </div>
              <div class="fipe-price">${escapeHtml(item.price)}</div>
              <div class="muted">Ref.: ${escapeHtml(item.referenceMonth)} • ${escapeHtml(item.fuel)}</div>
              ${diffLine}
            </div>
          `;
        })
        .join("")
    : `<div class="muted" style="margin-top:8px;">${escapeHtml(
        fipeError || "Nenhuma versão exata encontrada na FIPE — tente simplificar o campo Modelo (ex.: 'Versa 1.6 Aut' ou 'Duster 1.6')."
      )}</div>`;

  const pixHtml = evaluation.pixOffer
    ? `<div class="fipe-item"><strong>💰 Estratégia Pix:</strong> ${escapeHtml(evaluation.pixOffer.text)}</div>`
    : "";

  out.innerHTML = `
    <div class="card verdict-card verdict-${evaluation.verdict}">
      <div class="verdict-headline">${escapeHtml(evaluation.headline)}</div>
      <ul class="clean-list">${reasonsHtml}</ul>
      ${checksHtml}
      ${pixHtml}
      <h3>📈 Cotações Tabela FIPE</h3>
      ${fipeHtml}
      <div class="btn-row" style="margin-top:12px;">
        <button id="btnSaveRadar" class="btn-primary" type="button">💾 Salvar no Radar</button>
        <button id="btnSendToWa" type="button">💬 Gerar WhatsApp</button>
      </div>
    </div>
  `;

  $("btnSaveRadar").addEventListener("click", async () => {
    if (!lastEvaluationPayload) return;
    await saveCarEntry(lastEvaluationPayload);
    showToast("Salvo no seu Radar!");
    renderSavedCars();
  });

  $("btnSendToWa").addEventListener("click", () => {
    if (!lastEvaluationPayload) return;
    $("waModel").value = `${lastEvaluationPayload.brand} ${lastEvaluationPayload.model} ${lastEvaluationPayload.year}`.trim();
    $("waFipe").value = lastEvaluationPayload.fipeValue ? formatBrl(lastEvaluationPayload.fipeValue) : "";
    updateWhatsappPreview();
    switchTab("yard");
  });
}

/* ========================= ABA PLANO ========================= */
async function renderSavedCars() {
  const container = $("savedCarsList");
  const badge = $("storageBadge");
  const { source, cars } = await listSavedCars();
  badge.textContent = source === "cloudflare" ? "Cloudflare D1" : "Client-side";
  badge.className = `pill ${source === "cloudflare" ? "pill-green" : ""}`;

  if (!cars.length) {
    container.innerHTML = `<div class="muted">Nenhum carro salvo ainda. Avalie um carro na aba Raio-X e toque em "Salvar no Radar".</div>`;
    return;
  }

  container.innerHTML = cars
    .map((c) => {
      const pillClass =
        c.verdict === "NO_PLANO" ? "pill-green" : c.verdict === "ATENCAO" ? "pill-amber" : "pill-red";
      return `
        <div class="list-item">
          <div class="item-top">
            <div class="item-title">${escapeHtml(c.brand)} ${escapeHtml(c.model)} ${escapeHtml(c.year || "")}</div>
            <span class="pill ${pillClass}">${escapeHtml(c.verdict || "SALVO")}</span>
          </div>
          <div class="muted">
            ${c.plate ? `Placa: <strong>${escapeHtml(c.plate)}</strong> • ` : ""}
            ${c.asking ? `Pedido: <strong>${formatBrl(c.asking)}</strong> • ` : ""}
            ${c.fipeValue ? `FIPE: ${formatBrl(c.fipeValue)}` : ""}
            ${c.storeName ? ` • ${escapeHtml(c.storeName)}` : ""}
          </div>
          <div class="btn-row">
            <button class="btn-sm" data-load-car="${escapeHtml(c.id)}" type="button">Abrir no Raio-X</button>
            <button class="btn-sm btn-danger" data-del-car="${escapeHtml(c.id)}" type="button">Remover</button>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-del-car]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await deleteCarEntry(btn.dataset.delCar);
      showToast("Removido do Radar.");
      renderSavedCars();
    });
  });

  container.querySelectorAll("[data-load-car]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const car = cars.find((x) => x.id === btn.dataset.loadCar);
      if (!car) return;
      $("brandInput").value = car.brand || "";
      $("modelInput").value = car.model || "";
      $("yearInput").value = car.year || "";
      $("askingInput").value = car.asking || "";
      $("codeInput").value = car.fipeCode || "";
      $("storeInput").value = car.storeName || "";
      $("plateInput").value = car.plate || "";
      renderPlateState();
      switchTab("scan");
      handleEvaluate();
    });
  });
}

function renderStaticPlanTab() {
  $("approvedModelsList").innerHTML = APPROVED_MODELS.map(
    (m) => `
      <div class="list-item">
        <div class="item-top">
          <div class="item-title">${escapeHtml(m.brand)} ${escapeHtml(m.model)}</div>
          <span class="pill pill-green">${escapeHtml(m.fipeRange)}</span>
        </div>
        <div class="muted">${escapeHtml(m.gearbox)} • ${escapeHtml(m.cityKmL)}</div>
        <div style="font-size:0.84rem; margin-top:4px;">${escapeHtml(m.why)}</div>
      </div>
    `
  ).join("");

  $("rejectedModelsList").innerHTML = REJECTED_MODELS.map(
    (m) => `
      <div class="list-item">
        <div class="item-title">${escapeHtml(m.name)}</div>
        <div class="muted">${escapeHtml(m.reason)}</div>
      </div>
    `
  ).join("");

  $("auditedCandidatesList").innerHTML = AUDITED_CANDIDATES.map((c) => {
    const pillClass = c.badge === "NO_PLANO" ? "pill-green" : "pill-amber";
    return `
      <div class="list-item">
        <div class="item-top">
          <div class="item-title">${escapeHtml(c.title)} (${escapeHtml(c.color)})</div>
          <span class="pill ${pillClass}">${escapeHtml(c.status)}</span>
        </div>
        <div class="muted">
          <strong>${formatBrl(c.asking)}</strong> (FIPE ${formatBrl(c.fipe)}) • ${c.km.toLocaleString("pt-BR")} km • ${escapeHtml(c.city)} • ${escapeHtml(c.store)}
        </div>
        <div style="font-size:0.83rem; margin-top:4px;">${escapeHtml(c.notes)}</div>
        <div class="btn-row">
          <a class="btn btn-sm btn-primary" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">🔗 Abrir no ${escapeHtml(c.portal)}</a>
        </div>
      </div>
    `;
  }).join("");

  $("storesApprovedList").innerHTML = DEALERSHIPS.approved
    .map(
      (s) => `
        <div class="list-item">
          <div class="item-top">
            <div class="item-title">${escapeHtml(s.name)}</div>
            <span class="pill pill-green">${escapeHtml(s.rating)}</span>
          </div>
          <div class="muted">${escapeHtml(s.city)} — ${escapeHtml(s.note)}</div>
        </div>
      `
    )
    .join("");

  $("storesCautionList").innerHTML = DEALERSHIPS.caution
    .map(
      (s) => `
        <div class="list-item">
          <div class="item-title">${escapeHtml(s.name)} <span class="muted">(${escapeHtml(s.city)})</span></div>
          <div class="muted">${escapeHtml(s.reason)}</div>
        </div>
      `
    )
    .join("");

  $("storesBlockedList").innerHTML = DEALERSHIPS.blocked
    .map(
      (s) => `
        <div class="list-item">
          <div class="item-title">${escapeHtml(s.name)} <span class="muted">(${escapeHtml(s.city)})</span></div>
          <div class="muted">${escapeHtml(s.reason)}</div>
        </div>
      `
    )
    .join("");
}

/* ========================= ABA PÁTIO & WHATSAPP ========================= */
function renderChecklistMetaInputs() {
  const meta = loadChecklistMeta();
  if ($("chkVehicle")) $("chkVehicle").value = meta.vehicle || "";
  if ($("chkPlateStore")) $("chkPlateStore").value = meta.plateStore || "";
  if ($("chkNotes")) $("chkNotes").value = meta.notes || "";
}

function getCurrentChecklistMeta() {
  const vehicle = $("chkVehicle")?.value || "";
  const plateStore = $("chkPlateStore")?.value || "";
  const notes = $("chkNotes")?.value || "";
  return buildChecklistMeta({
    groups: CHECKLIST_GROUPS,
    checkedState: loadChecklistState(),
    vehicle,
    plateStore,
    notes,
  });
}

function renderChecklist() {
  const state = loadChecklistState();
  const allItems = CHECKLIST_GROUPS.flatMap((g) => g.items);
  const doneCount = allItems.filter((it) => state[it.id]).length;
  const pct = allItems.length ? Math.round((doneCount / allItems.length) * 100) : 0;

  $("checklistSummary").textContent = `${doneCount} de ${allItems.length} itens conferidos (${pct}%)`;
  $("checklistFill").style.width = `${pct}%`;

  $("checklistContainer").innerHTML = CHECKLIST_GROUPS.map(
    (g) => `
      <h3>${escapeHtml(g.group)}</h3>
      ${g.items
        .map((it) => {
          const checked = Boolean(state[it.id]);
          return `
            <label class="check-row ${checked ? "done" : ""}">
              <input type="checkbox" data-check-id="${escapeHtml(it.id)}" ${checked ? "checked" : ""} />
              <span>${escapeHtml(it.label)}</span>
            </label>
          `;
        })
        .join("")}
    `
  ).join("");

  $("checklistContainer").querySelectorAll("input[data-check-id]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const next = loadChecklistState();
      next[cb.dataset.checkId] = cb.checked;
      saveChecklistState(next);
      renderChecklist();
    });
  });
}

function updateWhatsappPreview() {
  const model = $("waModel").value.trim() || "[modelo/ano do anúncio]";
  const kmCity = $("waKmCity").value.trim();
  const fipe = $("waFipe").value.trim();
  const gearbox = $("waGearbox").value;
  const gearboxNote =
    gearbox === "CVT"
      ? " (e se há registro de troca do fluido do câmbio CVT)"
      : gearbox === "AT"
        ? " (e se há registro de troca do fluido do câmbio automático)"
        : "";
  const fipeNote = fipe ? ` (vi que a FIPE dele está em ${fipe})` : "";
  const where = kmCity ? ` (${kmCity})` : "";

  $("waOutput").value = [
    `Olá! Vi o anúncio do ${model}${where}. Estou com pagamento 100% à vista no Pix, sem troca, para fechar rápido se o carro estiver íntegro.`,
    `Antes de ir até aí para o test-drive, você consegue me passar:`,
    `1) A placa para consulta prévia;`,
    `2) Confirmação de laudo cautelar 100% aprovado (zero GNV, leilão ou enchente);`,
    `3) Foto do manual com os carimbos de revisão${gearboxNote};`,
    `4) Qual o menor valor à vista no Pix sem troca${fipeNote}?`,
  ].join("\n");
}

async function handlePastePlate() {
  try {
    const raw = await navigator.clipboard.readText();
    const clean = normalizePlate(raw);
    if (!clean) {
      showToast("Área de transferência vazia ou sem placa.");
      return;
    }
    $("plateInput").value = clean;
    const info = renderPlateState();
    showToast(info.valid ? `Placa ${info.clean} colada!` : `Texto colado (${clean}) — confira o formato.`);
  } catch {
    showToast("Permissão de leitura da área de transferência bloqueada — cole manualmente.");
  }
}

async function checkCloudflareHealth() {
  const statusEl = $("healthStatus");
  const hintEl = $("healthHint");
  const btnD1 = $("btnEnableD1");
  if (!statusEl || !hintEl || !btnD1) return;

  statusEl.innerHTML = `<span class="muted">Verificando /api/health...</span>`;
  hintEl.textContent = "";
  btnD1.classList.add("hidden");

  try {
    const resp = await fetch("/api/health", { headers: { Accept: "application/json" } });
    const ct = resp.headers.get("content-type") || "";
    if (!resp.ok || !ct.includes("application/json")) {
      statusEl.innerHTML = `<span class="pill">Modo estático (local)</span>`;
      hintEl.textContent = "Rodando sem Cloudflare Pages Functions — tudo funciona client-side (FIPE ao vivo + localStorage + atalhos de placa).";
      return;
    }
    const h = await resp.json();
    statusEl.innerHTML = [
      `<span class="pill pill-green">✅ Functions OK</span>`,
      h.d1Connected ? `<span class="pill pill-green">✅ D1 Database</span>` : `<span class="pill pill-amber">⏳ D1 off</span>`,
      h.geminiConfigured ? `<span class="pill pill-green">✅ Gemini Server</span>` : `<span class="pill">⏳ Gemini key local</span>`,
      h.plateApiConfigured ? `<span class="pill pill-green">✅ API Placas</span>` : `<span class="pill">⏳ BuscaPlacas 1-toque</span>`,
      h.writeProtected ? `<span class="pill pill-green">🔒 Escrita protegida</span>` : `<span class="pill">🔓 Sem X-App-Token</span>`,
    ].join("");
    hintEl.textContent = h.d1Connected
      ? "D1 conectado! Você pode ativar a sincronização remota com 1 clique."
      : "D1 ainda não vinculado — o app segue salvo 100% no seu aparelho (localStorage).";
    if (h.d1Connected && loadSettings().storageMode !== "cloudflare") {
      btnD1.classList.remove("hidden");
    }
  } catch {
    statusEl.innerHTML = `<span class="pill">Modo offline / estático</span>`;
    hintEl.textContent = "Sem acesso a /api/health — usando modo client-side (localStorage).";
  }
}

/* ========================= CONFIG ========================= */
function renderConfig() {
  const s = loadSettings();
  $("budgetPill").textContent = `Teto ${formatBrl(s.budget).replace(",00", "")}`;
  $("cfgBudget").value = s.budget;
  $("cfgStorageMode").value = s.storageMode;
  $("cfgWriteToken").value = s.appWriteToken || "";
  $("cfgGeminiKey").value = s.geminiApiKey || "";
  if ($("cfgDailyVisionLimit")) {
    $("cfgDailyVisionLimit").value = Number.isFinite(Number(s.dailyVisionLimit)) ? s.dailyVisionLimit : 10;
  }
  renderVisionQuota();
}

/* ========================= BOOT ========================= */
function init() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  $("btnCamera").addEventListener("click", () => $("photoInput").click());
  $("btnGallery").addEventListener("click", () => $("galleryInput").click());
  $("photoInput").addEventListener("change", (e) => handlePhotoSelected(e.target.files?.[0]));
  $("galleryInput").addEventListener("change", (e) => handlePhotoSelected(e.target.files?.[0]));

  $("plateInput").addEventListener("input", renderPlateState);
  $("btnPastePlate").addEventListener("click", handlePastePlate);
  $("btnBuscaPlacas").addEventListener("click", () => openPlatePortal("buscaplacas"));
  $("btnOlhoNoCarro").addEventListener("click", () => openPlatePortal("olhonocarro"));
  $("btnDetranRs").addEventListener("click", () => openPlatePortal("detranRs"));
  $("btnPlateApi").addEventListener("click", handlePlateApiLookup);

  document.querySelectorAll("[data-quick-brand]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("brandInput").value = btn.dataset.quickBrand;
      $("modelInput").value = btn.dataset.quickModel;
      $("yearInput").value = btn.dataset.quickYear;
      $("codeInput").value = "";
      $("transmissionInput").value = "Automático / CVT";
      handleEvaluate();
    });
  });

  ["brandInput", "modelInput", "yearInput", "askingInput", "storeInput", "codeInput"].forEach((id) => {
    $(id).addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleEvaluate();
      }
    });
  });

  $("btnEvaluate").addEventListener("click", () => handleEvaluate());

  $("btnCheckHealth").addEventListener("click", checkCloudflareHealth);
  $("btnEnableD1").addEventListener("click", () => {
    saveSettings({ storageMode: "cloudflare" });
    renderConfig();
    renderSavedCars();
    checkCloudflareHealth();
    showToast("Sincronização Cloudflare D1 ativada!");
  });

  $("btnResetChecklist").addEventListener("click", () => {
    saveChecklistState({});
    renderChecklist();
    showToast("Checklist zerado.");
  });

  ["chkVehicle", "chkPlateStore", "chkNotes"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
      saveChecklistMeta({
        vehicle: $("chkVehicle")?.value || "",
        plateStore: $("chkPlateStore")?.value || "",
        notes: $("chkNotes")?.value || "",
      });
    });
  });

  $("btnChecklistWa")?.addEventListener("click", async () => {
    const text = buildChecklistWhatsappText(getCurrentChecklistMeta());
    await copyText(text);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    showToast("Checklist copiado e aberto no WhatsApp!");
  });

  $("btnChecklistMd")?.addEventListener("click", async () => {
    const md = buildChecklistMarkdown(getCurrentChecklistMeta());
    await copyText(md);
    showToast("Checklist em Markdown copiado!");
  });

  $("btnChecklistPdf")?.addEventListener("click", () => {
    const printEl = $("printReport");
    if (!printEl) return;
    printEl.innerHTML = buildChecklistPrintHtml(getCurrentChecklistMeta());
    window.print();
  });

  $("btnChecklistPng")?.addEventListener("click", () => {
    try {
      const { dataUrl, filename } = renderChecklistToPngDataUrl(getCurrentChecklistMeta());
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast("Imagem PNG do checklist baixada!");
    } catch (err) {
      showToast(`Erro ao gerar imagem: ${err.message}`);
    }
  });

  ["waModel", "waKmCity", "waFipe", "waGearbox"].forEach((id) => {
    $(id).addEventListener("input", updateWhatsappPreview);
    $(id).addEventListener("change", updateWhatsappPreview);
  });
  $("btnCopyWa").addEventListener("click", async () => {
    await copyText($("waOutput").value);
    showToast("Mensagem de WhatsApp copiada!");
  });

  $("btnSaveConfig").addEventListener("click", () => {
    const rawLimit = Number($("cfgDailyVisionLimit")?.value);
    saveSettings({
      budget: Number($("cfgBudget").value) || 59900,
      storageMode: $("cfgStorageMode").value,
      appWriteToken: $("cfgWriteToken").value.trim(),
      geminiApiKey: $("cfgGeminiKey").value.trim(),
      dailyVisionLimit: Number.isFinite(rawLimit) && rawLimit >= 0 ? Math.floor(rawLimit) : 10,
    });
    renderConfig();
    showToast("Configurações salvas!");
  });

  $("btnResetVisionUsage")?.addEventListener("click", () => {
    resetTodayVisionUsage();
    renderVisionQuota();
    showToast("Contador de fotos de hoje zerado!");
  });

  $("btnClearVisionCache")?.addEventListener("click", () => {
    clearVisionCache();
    renderVisionQuota();
    showToast("Cache local de fotos limpo!");
  });

  $("btnExportJson").addEventListener("click", () => {
    const blob = new Blob([exportBackupJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `car-hunter-rs-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Backup JSON exportado!");
  });

  $("btnImportJson").addEventListener("click", () => $("importFileInput").click());
  $("importFileInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      importBackupJson(await file.text());
      renderConfig();
      renderChecklistMetaInputs();
      renderChecklist();
      renderSavedCars();
      showToast("Backup importado com sucesso!");
    } catch {
      showToast("Arquivo JSON inválido.");
    }
  });

  renderConfig();
  renderPlateState();
  renderStaticPlanTab();
  renderSavedCars();
  renderChecklistMetaInputs();
  renderChecklist();
  updateWhatsappPreview();
  checkCloudflareHealth();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

init();
