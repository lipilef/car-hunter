/**
 * Exportação profissional do Checklist de Pátio do Car Hunter RS.
 * Gera:
 *  - Markdown limpo (GFM)
 *  - Texto formatado para WhatsApp
 *  - HTML semântico em fundo branco puro (#ffffff) para PDF (A4)
 *  - Imagem PNG de alta resolução (1200px, fundo branco, zero azul)
 */

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function buildChecklistMeta({
  groups = [],
  checkedState = {},
  vehicle = "",
  plateStore = "",
  notes = "",
  now = new Date(),
} = {}) {
  const dt = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const isoDate = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  const dateStr = `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}/${dt.getFullYear()} ${pad2(
    dt.getHours()
  )}:${pad2(dt.getMinutes())}`;

  const normalizedGroups = (Array.isArray(groups) ? groups : []).map((g) => ({
    group: String(g?.group || ""),
    items: (Array.isArray(g?.items) ? g.items : []).map((it) => ({
      id: String(it?.id || ""),
      label: String(it?.label || ""),
      done: Boolean(checkedState?.[it?.id]),
    })),
  }));

  const flat = normalizedGroups.flatMap((g) => g.items);
  const total = flat.length;
  const doneCount = flat.filter((it) => it.done).length;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  return {
    dateStr,
    isoDate,
    vehicle: String(vehicle || "").trim(),
    plateStore: String(plateStore || "").trim(),
    notes: String(notes || "").trim(),
    total,
    doneCount,
    pct,
    groups: normalizedGroups,
  };
}

export function buildChecklistMarkdown(meta) {
  const lines = [
    "# Checklist de Inspeção de Pátio — Car Hunter RS",
    "",
    `- **Data:** ${meta.dateStr}`,
    `- **Veículo:** ${meta.vehicle || "Não informado"}`,
    `- **Placa / Loja:** ${meta.plateStore || "Não informado"}`,
    `- **Progresso:** ${meta.doneCount}/${meta.total} itens conferidos (${meta.pct}%)`,
    "",
  ];

  for (const g of meta.groups) {
    lines.push(`## ${g.group}`);
    for (const it of g.items) {
      lines.push(`- [${it.done ? "x" : " "}] ${it.label}`);
    }
    lines.push("");
  }

  if (meta.notes) {
    lines.push("## Observações");
    lines.push(meta.notes);
    lines.push("");
  }

  lines.push("---");
  lines.push("*Gerado pelo Car Hunter RS — compra segura à vista no RS.*");
  return lines.join("\n").trimEnd();
}

export function buildChecklistWhatsappText(meta) {
  const lines = [
    "*Checklist de Inspeção — Car Hunter RS*",
    `Data: ${meta.dateStr}`,
    `Veículo: ${meta.vehicle || "Não informado"}`,
    `Placa / Loja: ${meta.plateStore || "Não informado"}`,
    `*Progresso:* ${meta.doneCount}/${meta.total} (${meta.pct}%)`,
    "",
  ];

  for (const g of meta.groups) {
    lines.push(`*${g.group}*`);
    for (const it of g.items) {
      lines.push(`${it.done ? "✅" : "⬜"} ${it.label}`);
    }
    lines.push("");
  }

  if (meta.notes) {
    lines.push("*Observações:*");
    lines.push(meta.notes);
    lines.push("");
  }

  lines.push("_Car Hunter RS_");
  return lines.join("\n").trimEnd();
}

export function buildChecklistPrintHtml(meta) {
  const groupsHtml = meta.groups
    .map(
      (g) => `
      <section class="pr-group">
        <h2 class="pr-group-title">${escapeHtml(g.group)}</h2>
        <ul class="pr-list">
          ${g.items
            .map(
              (it) => `
            <li class="pr-item ${it.done ? "pr-item-done" : ""}">
              <span class="pr-box ${it.done ? "pr-box-checked" : ""}" aria-hidden="true">${
                it.done ? "✓" : ""
              }</span>
              <span class="pr-label">${escapeHtml(it.label)}</span>
            </li>`
            )
            .join("")}
        </ul>
      </section>`
    )
    .join("");

  const notesHtml = meta.notes
    ? `
      <section class="pr-notes">
        <h2 class="pr-group-title">Observações de Pátio</h2>
        <p class="pr-notes-text">${escapeHtml(meta.notes).replace(/\n/g, "<br/>")}</p>
      </section>`
    : "";

  return `
    <div class="pr-sheet">
      <header class="pr-header">
        <div>
          <h1 class="pr-title">Checklist de Inspeção de Pátio</h1>
          <div class="pr-sub">Car Hunter RS — Verificação pré-compra, enchente, ex-GNV e test-drive</div>
        </div>
        <div class="pr-score">
          <div class="pr-score-num">${meta.doneCount}/${meta.total}</div>
          <div class="pr-score-label">${meta.pct}% concluído</div>
        </div>
      </header>

      <div class="pr-meta-grid">
        <div class="pr-meta-cell">
          <span class="pr-meta-k">Data</span>
          <span class="pr-meta-v">${escapeHtml(meta.dateStr)}</span>
        </div>
        <div class="pr-meta-cell">
          <span class="pr-meta-k">Veículo / Ano</span>
          <span class="pr-meta-v">${escapeHtml(meta.vehicle || "Não informado")}</span>
        </div>
        <div class="pr-meta-cell">
          <span class="pr-meta-k">Placa / Loja</span>
          <span class="pr-meta-v">${escapeHtml(meta.plateStore || "Não informado")}</span>
        </div>
      </div>

      <div class="pr-progress">
        <div class="pr-progress-fill" style="width:${meta.pct}%"></div>
      </div>

      ${groupsHtml}
      ${notesHtml}

      <footer class="pr-footer">
        <span>Car Hunter RS — Checklist Técnico de Compra Segura</span>
        <span>Impresso em ${escapeHtml(meta.dateStr)}</span>
      </footer>
    </div>
  `;
}

function wrapTextLines(ctx, text, maxWidth) {
  const paragraphs = String(text || "").split(/\r?\n/);
  const result = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      result.push("");
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        result.push(current);
        current = words[i];
      }
    }
    result.push(current);
  }
  return result;
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderChecklistToPngDataUrl(meta) {
  const WIDTH = 1200;
  const PAD = 64;
  const INNER = WIDTH - PAD * 2;
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  // Paleta limpa (fundo branco puro, texto grafite, zero fundo azul)
  const C_BG = "#ffffff";
  const C_INK = "#111827";
  const C_SUB = "#4b5563";
  const C_MUTED = "#6b7280";
  const C_BORDER = "#d1d5db";
  const C_LIGHT = "#f9fafb";
  const C_RULE = "#e5e7eb";
  const C_CHECK = "#059669";

  // 1ª passada: medir altura exata
  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = 1;
  measureCanvas.height = 1;
  const mctx = measureCanvas.getContext("2d");

  let y = 56;
  // Cabeçalho
  y += 88;
  // Caixa de metadados
  y += 96;
  // Barra de progresso
  y += 38;

  const groupLayouts = meta.groups.map((g) => {
    mctx.font = `400 22px ${FONT}`;
    const itemLayouts = g.items.map((it) => {
      const lines = wrapTextLines(mctx, it.label, INNER - 52);
      const rowH = Math.max(36, lines.length * 30 + 14);
      return { ...it, lines, rowH };
    });
    const blockH = 44 + itemLayouts.reduce((acc, it) => acc + it.rowH, 0) + 18;
    y += blockH;
    return { group: g.group, items: itemLayouts };
  });

  let notesLines = [];
  let notesBoxH = 0;
  if (meta.notes) {
    mctx.font = `400 21px ${FONT}`;
    notesLines = wrapTextLines(mctx, meta.notes, INNER - 40);
    notesBoxH = 56 + notesLines.length * 29 + 22;
    y += notesBoxH + 20;
  }

  // Rodapé
  const totalHeight = y + 76;

  // 2ª passada: renderização real
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = totalHeight;
  const ctx = canvas.getContext("2d");

  // Fundo branco puro
  ctx.fillStyle = C_BG;
  ctx.fillRect(0, 0, WIDTH, totalHeight);

  // Linha fina de topo grafite (sem azul)
  ctx.fillStyle = C_INK;
  ctx.fillRect(0, 0, WIDTH, 6);

  let cy = 56;

  // Título + selo de progresso
  ctx.fillStyle = C_INK;
  ctx.font = `800 34px ${FONT}`;
  ctx.fillText("Checklist de Inspeção de Pátio", PAD, cy + 28);

  ctx.fillStyle = C_SUB;
  ctx.font = `400 19px ${FONT}`;
  ctx.fillText("Car Hunter RS  •  Pré-visita, enchente, ex-GNV e test-drive", PAD, cy + 60);

  // Resumo à direita
  ctx.textAlign = "right";
  ctx.fillStyle = C_INK;
  ctx.font = `800 34px ${FONT}`;
  ctx.fillText(`${meta.doneCount}/${meta.total}`, WIDTH - PAD, cy + 28);
  ctx.fillStyle = meta.pct === 100 ? C_CHECK : C_SUB;
  ctx.font = `600 18px ${FONT}`;
  ctx.fillText(`${meta.pct}% concluído`, WIDTH - PAD, cy + 56);
  ctx.textAlign = "left";

  cy += 88;

  // Grade de metadados
  roundRectPath(ctx, PAD, cy, INNER, 78, 8);
  ctx.fillStyle = C_LIGHT;
  ctx.fill();
  ctx.strokeStyle = C_BORDER;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cols = [
    { k: "DATA", v: meta.dateStr, w: 0.24 },
    { k: "VEÍCULO / ANO", v: meta.vehicle || "Não informado", w: 0.41 },
    { k: "PLACA / LOJA", v: meta.plateStore || "Não informado", w: 0.35 },
  ];
  let colX = PAD;
  cols.forEach((col, idx) => {
    const colW = INNER * col.w;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(colX, cy + 14);
      ctx.lineTo(colX, cy + 64);
      ctx.strokeStyle = C_RULE;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = C_MUTED;
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText(col.k, colX + 18, cy + 29);

    ctx.fillStyle = C_INK;
    ctx.font = `600 18px ${FONT}`;
    const trimmed = wrapTextLines(ctx, col.v, colW - 32)[0] || "";
    ctx.fillText(trimmed, colX + 18, cy + 56);
    colX += colW;
  });

  cy += 96;

  // Barra de progresso discreta
  roundRectPath(ctx, PAD, cy, INNER, 10, 5);
  ctx.fillStyle = C_RULE;
  ctx.fill();
  if (meta.pct > 0) {
    const fillW = Math.max(10, Math.round((INNER * meta.pct) / 100));
    roundRectPath(ctx, PAD, cy, fillW, 10, 5);
    ctx.fillStyle = C_CHECK;
    ctx.fill();
  }
  cy += 38;

  // Grupos e itens
  for (const g of groupLayouts) {
    ctx.fillStyle = C_INK;
    ctx.font = `700 22px ${FONT}`;
    ctx.fillText(g.group, PAD, cy + 22);

    ctx.beginPath();
    ctx.moveTo(PAD, cy + 32);
    ctx.lineTo(WIDTH - PAD, cy + 32);
    ctx.strokeStyle = C_INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    cy += 44;

    for (let idx = 0; idx < g.items.length; idx += 1) {
      const it = g.items[idx];
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(PAD, cy);
        ctx.lineTo(WIDTH - PAD, cy);
        ctx.strokeStyle = C_RULE;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Checkbox vetorial
      const bx = PAD + 2;
      const by = cy + 9;
      roundRectPath(ctx, bx, by, 22, 22, 4);
      if (it.done) {
        ctx.fillStyle = C_CHECK;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(bx + 5, by + 11.5);
        ctx.lineTo(bx + 9.5, by + 16);
        ctx.lineTo(bx + 17, by + 6.5);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.8;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.lineCap = "butt";
        ctx.lineJoin = "miter";
      } else {
        ctx.fillStyle = C_BG;
        ctx.fill();
        ctx.strokeStyle = "#9ca3af";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.fillStyle = it.done ? C_MUTED : C_INK;
      ctx.font = `400 22px ${FONT}`;
      it.lines.forEach((ln, li) => {
        ctx.fillText(ln, PAD + 40, cy + 27 + li * 30);
      });

      cy += it.rowH;
    }

    cy += 18;
  }

  // Observações (opcional)
  if (meta.notes) {
    roundRectPath(ctx, PAD, cy, INNER, notesBoxH, 8);
    ctx.fillStyle = C_LIGHT;
    ctx.fill();
    ctx.strokeStyle = C_BORDER;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = C_INK;
    ctx.font = `700 18px ${FONT}`;
    ctx.fillText("Observações de Pátio", PAD + 20, cy + 32);

    ctx.fillStyle = C_SUB;
    ctx.font = `400 21px ${FONT}`;
    notesLines.forEach((ln, li) => {
      ctx.fillText(ln, PAD + 20, cy + 64 + li * 29);
    });
    cy += notesBoxH + 20;
  }

  // Rodapé discreto
  const footY = totalHeight - 46;
  ctx.beginPath();
  ctx.moveTo(PAD, footY - 14);
  ctx.lineTo(WIDTH - PAD, footY - 14);
  ctx.strokeStyle = C_BORDER;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = C_MUTED;
  ctx.font = `400 15px ${FONT}`;
  ctx.fillText("Car Hunter RS  •  Documento técnico de verificação pré-compra", PAD, footY + 8);
  ctx.textAlign = "right";
  ctx.fillText(`Gerado em ${meta.dateStr}`, WIDTH - PAD, footY + 8);
  ctx.textAlign = "left";

  return {
    dataUrl: canvas.toDataURL("image/png"),
    filename: `checklist-car-hunter-${meta.isoDate}.png`,
  };
}
