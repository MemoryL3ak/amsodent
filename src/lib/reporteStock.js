// Utilidades compartidas para exportar reportes de stock desde el portal del
// cliente y el portal de gestión:
//   - descargarCSV: archivo .csv compatible con Excel chileno (separador ";" + BOM)
//   - descargarExcel: libro .xlsx de verdad (una o varias hojas, números como
//     números, filtros y anchos de columna)
//   - descargarReportePDF: genera y descarga un PDF VECTORIAL (texto seleccionable,
//     ajustado a la página) con la identidad de Amsodent, directamente como archivo.

const LOGO_URL =
  "/logo-amsodent.png";

const C = {
  teal: "#0f766e",
  tealLight: "#25b7bd",
  titulo: "#0f172a",
  texto: "#334155",
  suave: "#64748b",
  tenue: "#94a3b8",
  borde: "#e3e9ef",
  bordeSuave: "#eef2f6",
  zebra: "#f8fafc",
  panel: "#f8fafc",
  blanco: "#ffffff",
  sombra: "#1e293b",
};

const TONOS = {
  rojo: { color: "#dc2626", bg: "#fef2f2", borde: "#fecaca" },
  amarillo: { color: "#d97706", bg: "#fffbeb", borde: "#fde68a" },
  verde: { color: "#16a34a", bg: "#f0fdf4", borde: "#bbf7d0" },
  neutro: { color: "#0f766e", bg: "#f0fdfa", borde: "#cdeceb" },
};

function rgb(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mezcla(h1, h2, t) {
  const a = rgb(h1);
  const b = rgb(h2);
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}
function tonoDeEstado(texto) {
  const t = String(texto || "").trim().toLowerCase();
  if (t === "crítico" || t === "critico") return "rojo";
  if (t === "bajo") return "amarillo";
  if (t === "ok") return "verde";
  return null;
}

export function descargarCSV(filename, headers, rows) {
  const enc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [headers, ...rows]
    .map((fila) => fila.map(enc).join(";"))
    .join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* Celda de fecha para descargarExcel a partir de "AAAA-MM-DD…". El número de
   serie se calcula a mano (días desde el 30-12-1899) en vez de pasar un Date:
   la conversión de la librería depende de la zona horaria del equipo y en
   Chile corre la fecha unos minutos, o un día entero. Sin fecha → celda vacía. */
export function celdaFecha(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const serie = (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000;
  return { t: "n", v: serie, z: "dd-mm-yyyy" };
}

// Celda suelta con formato de pesos (para una tabla de resumen, donde el
// formato no es de la columna entera).
export const celdaMonto = (n) => ({ t: "n", v: Math.round(Number(n) || 0), z: "$#,##0" });

/* Libro Excel (.xlsx). `hojas` = [{ nombre, headers, rows, formatos }]:
     · rows: filas de valores; los números van como número (Excel los suma) y
       una celda puede venir ya armada (celdaFecha);
     · formatos: { índiceDeColumna: "$#,##0" } para las columnas numéricas.
   Devuelve true/false, igual que descargarReportePDF. */
export async function descargarExcel(filename, hojas = []) {
  try {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const largoDe = (v) => {
      if (v && typeof v === "object") return v.z === "dd-mm-yyyy" ? 10 : Math.round(Number(v.v) || 0).toLocaleString("es-CL").length + 3;
      if (typeof v === "number") return Math.round(v).toLocaleString("es-CL").length + 2;
      return String(v ?? "").length;
    };
    hojas.filter(Boolean).forEach((h) => {
      const headers = h.headers || [];
      const rows = h.rows || [];
      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      ws["!cols"] = headers.map((enc, i) => ({
        wch: Math.min(60, Math.max(8, String(enc).length, ...rows.map((f) => largoDe(f[i]))) + 2),
      }));
      Object.entries(h.formatos || {}).forEach(([col, formato]) => {
        rows.forEach((_, r) => {
          const celda = ws[XLSX.utils.encode_cell({ r: r + 1, c: Number(col) })];
          if (celda && celda.t === "n") celda.z = formato;
        });
      });
      if (rows.length && headers.length > 2) {
        ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: headers.length - 1 } }) };
      }
      // Excel no acepta nombres de hoja de más de 31 caracteres ni con \ / ? * [ ] :
      XLSX.utils.book_append_sheet(wb, ws, String(h.nombre || "Hoja").replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
    });
    XLSX.writeFile(wb, filename);
    return true;
  } catch {
    return false;
  }
}

function cargarLogo() {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext("2d").drawImage(img, 0, 0);
          resolve({
            dataUrl: c.toDataURL("image/png"),
            w: img.naturalWidth,
            h: img.naturalHeight,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = LOGO_URL;
    } catch {
      resolve(null);
    }
  });
}

export async function descargarReportePDF({
  filename = "reporte.pdf",
  titulo = "Reporte",
  subtitulo = "",
  meta = [],
  ficha = null,
  resumen = [],
  headers = [],
  rows = [],
  aligns = [],
  // Anchos relativos por columna (opcional). Sin ellos se reparten según la
  // alineación; con muchas columnas conviene darlos para que quepan los montos.
  pesos = null,
  compacto = false,
  orientation = "landscape",
}) {
  try {
    const logo = await cargarLogo();
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", format: "a4", orientation });

    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 36;
    const contentW = pageW - margin * 2;
    const FONT = "helvetica";

    const setColor = (hex) => doc.setTextColor(...rgb(hex));
    const setFill = (hex) => doc.setFillColor(...rgb(hex));
    const setDraw = (hex) => doc.setDrawColor(...rgb(hex));

    // Barra con degradado teal → tealLight.
    const gradBar = (x, yy, w, h) => {
      const steps = 64;
      const seg = w / steps;
      for (let i = 0; i < steps; i++) {
        const [r, g, b] = mezcla(C.teal, C.tealLight, i / (steps - 1));
        doc.setFillColor(r, g, b);
        doc.rect(x + seg * i, yy, seg + 0.7, h, "F");
      }
    };

    // Sombra suave (usa transparencia si está disponible).
    const sombra = (x, yy, w, h, r) => {
      try {
        doc.setGState(new doc.GState({ opacity: 0.1 }));
        setFill(C.sombra);
        doc.roundedRect(x + 1.5, yy + 2.5, w, h, r, r, "F");
        doc.setGState(new doc.GState({ opacity: 1 }));
      } catch {
        setFill("#e9edf2");
        doc.roundedRect(x + 1.5, yy + 2.5, w, h, r, r, "F");
      }
    };

    // ── Encabezado ──────────────────────────────────────────────────────
    let y = margin + 6;
    let brandX = margin;
    if (logo) {
      const logoH = 28;
      const logoW = logoH * (logo.w / logo.h);
      doc.addImage(logo.dataUrl, "PNG", margin, y, logoW, logoH);
      const divX = margin + logoW + 14;
      setDraw(C.borde);
      doc.setLineWidth(1);
      doc.line(divX, y + 1, divX, y + 29);
      brandX = divX + 14;
    }
    doc.setFont(FONT, "bold");
    doc.setFontSize(11.5);
    setColor(C.titulo);
    doc.text("AMSODENT MEDICAL", brandX, y + 8, { baseline: "top" });
    doc.setFont(FONT, "normal");
    doc.setFontSize(8);
    setColor(C.tenue);
    doc.text("INSUMOS Y EQUIPAMIENTO DENTAL", brandX, y + 22, { baseline: "top" });

    const rx = pageW - margin;
    doc.setFont(FONT, "bold");
    doc.setFontSize(8);
    setColor(C.tealLight);
    doc.text("REPORTE", rx, y, { align: "right", baseline: "top" });
    doc.setFont(FONT, "bold");
    doc.setFontSize(17);
    setColor(C.titulo);
    doc.text(titulo, rx, y + 11, { align: "right", baseline: "top" });
    let ry = y + 33;
    if (subtitulo) {
      doc.setFont(FONT, "normal");
      doc.setFontSize(9.5);
      setColor(C.suave);
      doc.text(subtitulo, rx, ry, { align: "right", baseline: "top" });
      ry += 13;
    }
    doc.setFont(FONT, "normal");
    doc.setFontSize(8);
    setColor(C.tenue);
    const fechaEmision = new Date().toLocaleString("es-CL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    doc.text(`Emitido el ${fechaEmision}`, rx, ry, { align: "right", baseline: "top" });

    y = Math.max(y + 44, ry + 16);

    // Regla con degradado y extremos redondeados.
    gradBar(margin, y, contentW, 4);
    y += 18;

    // ── Meta (datos de cabecera) ────────────────────────────────────────
    const metaItems = (meta || []).filter((m) => m && (m.valor || m.valor === 0));
    if (metaItems.length) {
      const metaH = 42;
      sombra(margin, y, contentW, metaH, 10);
      setFill(C.blanco);
      setDraw(C.borde);
      doc.setLineWidth(1);
      doc.roundedRect(margin, y, contentW, metaH, 10, 10, "FD");
      let mx = margin + 20;
      metaItems.forEach((m) => {
        doc.setFont(FONT, "bold");
        doc.setFontSize(7.5);
        setColor(C.tenue);
        const label = String(m.label || "").toUpperCase();
        doc.text(label, mx, y + 11, { baseline: "top" });
        doc.setFont(FONT, "bold");
        doc.setFontSize(12.5);
        setColor(C.titulo);
        const valor = String(m.valor);
        doc.text(valor, mx, y + 22, { baseline: "top" });
        doc.setFontSize(12.5);
        const wv = doc.getTextWidth(valor);
        doc.setFontSize(7.5);
        const wl = doc.getTextWidth(label);
        mx += Math.max(wv, wl) + 38;
      });
      y += metaH + 16;
    }

    // ── Ficha (2026-12-08): bloque de datos en dos columnas, con título ─
    // (p. ej. los datos del proveedor en la solicitud de compra).
    const fichaCampos = (ficha?.campos || []).filter((c) => c && c.valor);
    if (fichaCampos.length) {
      const colW = (contentW - 40 - 20) / 2;
      doc.setFont(FONT, "normal");
      doc.setFontSize(9.5);
      const celdas = fichaCampos.map((c) => ({ label: String(c.label || "").toUpperCase(), lineas: doc.splitTextToSize(String(c.valor), colW) }));
      const altoCelda = (c) => 11 + c.lineas.length * 12 + 6;
      const filasFicha = [];
      for (let i = 0; i < celdas.length; i += 2) filasFicha.push([celdas[i], celdas[i + 1]].filter(Boolean));
      const altoTitulo = ficha.titulo ? 20 : 4;
      const fichaH = altoTitulo + filasFicha.reduce((a, f) => a + Math.max(...f.map(altoCelda)), 0) + 8;
      sombra(margin, y, contentW, fichaH, 10);
      setFill(C.blanco);
      setDraw(C.borde);
      doc.setLineWidth(1);
      doc.roundedRect(margin, y, contentW, fichaH, 10, 10, "FD");
      let fy = y + 12;
      if (ficha.titulo) {
        doc.setFont(FONT, "bold");
        doc.setFontSize(10.5);
        setColor(C.titulo);
        doc.text(String(ficha.titulo), margin + 20, fy, { baseline: "top" });
        fy += altoTitulo - 4;
      }
      filasFicha.forEach((f) => {
        f.forEach((c, j) => {
          const fx = margin + 20 + j * (colW + 20);
          doc.setFont(FONT, "bold");
          doc.setFontSize(7.5);
          setColor(C.tenue);
          doc.text(c.label, fx, fy, { baseline: "top" });
          doc.setFont(FONT, "normal");
          doc.setFontSize(9.5);
          setColor(C.titulo);
          doc.text(c.lineas, fx, fy + 11, { baseline: "top", lineHeightFactor: 1.25 });
        });
        fy += Math.max(...f.map(altoCelda));
      });
      y += fichaH + 16;
    }

    // ── Tarjetas de resumen (KPIs) ──────────────────────────────────────
    const kpis = (resumen || []).filter(Boolean);
    if (kpis.length) {
      const gap = 14;
      const cardW = (contentW - gap * (kpis.length - 1)) / kpis.length;
      const cardH = 58;
      kpis.forEach((k, i) => {
        const t = TONOS[k.tono] || TONOS.neutro;
        const cx = margin + i * (cardW + gap);
        sombra(cx, y, cardW, cardH, 12);
        setFill(C.blanco);
        setDraw(C.borde);
        doc.setLineWidth(1);
        doc.roundedRect(cx, y, cardW, cardH, 12, 12, "FD");
        // Barra de acento a la izquierda.
        setFill(t.color);
        doc.roundedRect(cx + 14, y + 14, 5, cardH - 28, 2.5, 2.5, "F");
        // Valor grande (se achica si no cabe en la tarjeta: montos largos).
        doc.setFont(FONT, "bold");
        doc.setFontSize(23);
        const anchoValor = doc.getTextWidth(String(k.valor));
        const cabeValor = cardW - 30 - 12;
        if (anchoValor > cabeValor) doc.setFontSize(Math.max(12, (23 * cabeValor) / anchoValor));
        setColor(t.color);
        doc.text(String(k.valor), cx + 30, y + 15, { baseline: "top" });
        // Etiqueta.
        doc.setFont(FONT, "bold");
        doc.setFontSize(8);
        setColor(C.suave);
        doc.text(String(k.label || "").toUpperCase(), cx + 30, y + cardH - 19, {
          baseline: "top",
        });
      });
      y += cardH + 18;
    }

    // ── Tabla ───────────────────────────────────────────────────────────
    const pesosValidos =
      Array.isArray(pesos) && pesos.length === headers.length && pesos.every((p) => Number(p) > 0);
    const weights = pesosValidos
      ? pesos.map(Number)
      : headers.map((h, i) => {
          const a = aligns[i] || "left";
          if (i === 0) return 2.4;
          if (a === "right") return 1;
          if (a === "center") return 1.15;
          return 1.35;
        });
    const sumW = weights.reduce((a, b) => a + b, 0) || 1;
    const colW = weights.map((w) => (w / sumW) * contentW);
    const colX = [];
    let acc = margin;
    colW.forEach((w) => {
      colX.push(acc);
      acc += w;
    });

    const padX = 10;
    // `compacto`: filas más bajas y letra un punto menor, para listados largos
    // (un inventario completo): caben cerca del doble de filas por página.
    const padY = compacto ? 5.5 : 8;
    const headerH = 26;
    const lineH = compacto ? 9.5 : 11;
    const fuenteFila = compacto ? 8 : 9;
    const altoMinFila = compacto ? 20 : 26;
    const footerReserva = 44;
    let regionTop = 0;

    const cerrarMarco = (bottom) => {
      // Marco exterior redondeado de la tabla en la página actual.
      setDraw(C.borde);
      doc.setLineWidth(1);
      doc.roundedRect(margin, regionTop, contentW, bottom - regionTop, 8, 8, "S");
    };

    const dibujarEncabezadoTabla = () => {
      regionTop = y;
      setFill(C.teal);
      doc.roundedRect(margin, y, contentW, headerH, 8, 8, "F");
      doc.rect(margin, y + headerH - 8, contentW, 8, "F"); // base recta
      doc.setFont(FONT, "bold");
      doc.setFontSize(8);
      setColor(C.blanco);
      headers.forEach((h, i) => {
        const a = aligns[i] || "left";
        const tx =
          a === "right"
            ? colX[i] + colW[i] - padX
            : a === "center"
              ? colX[i] + colW[i] / 2
              : colX[i] + padX;
        // Un encabezado más ancho que su columna se achica en vez de pisar al vecino.
        const rotulo = String(h).toUpperCase();
        doc.setFontSize(8);
        const anchoRotulo = doc.getTextWidth(rotulo);
        const cabeRotulo = colW[i] - padX - 4;
        if (anchoRotulo > cabeRotulo) doc.setFontSize(Math.max(6, (8 * cabeRotulo) / anchoRotulo));
        doc.text(rotulo, tx, y + headerH / 2 + 0.5, {
          align: a === "left" ? "left" : a,
          baseline: "middle",
        });
      });
      y += headerH;
    };

    dibujarEncabezadoTabla();
    doc.setFont(FONT, "normal");
    doc.setFontSize(fuenteFila);

    rows.forEach((fila, ri) => {
      const celdas = fila.map((c, i) => {
        const a = aligns[i] || "left";
        // (2026-12-18) Celda con enlaces: { texto, enlaces: { [n° de línea del texto]: url } }.
        // Esas líneas se dibujan como enlace (color y subrayado) y abren su dirección.
        const rica = c && typeof c === "object" && !Array.isArray(c) ? c : null;
        const texto = String((rica ? rica.texto : c) ?? "");
        if (a === "center" && tonoDeEstado(texto)) {
          return { tipo: "pill", texto };
        }
        const cabe = colW[i] - padX * 2;
        // Un monto o una cantidad (a la derecha, sin espacios) nunca se parte en
        // dos líneas —"$187.500.00 / 0" se lee mal—: si no cabe, se achica.
        if (a === "right" && !/\s/.test(texto)) {
          const ancho = doc.getTextWidth(texto);
          return { tipo: "texto", lineas: [texto], align: a, tam: ancho > cabe ? Math.max(5.5, (fuenteFila * cabe) / ancho) : null };
        }
        // La primera columna se dibuja en negrita: se mide en negrita para que
        // el corte de línea calce con lo que se imprime.
        if (i === 0) doc.setFont(FONT, "bold");
        let lineas;
        let urls = null;
        if (rica?.enlaces && a === "left") {
          // Se corta párrafo por párrafo para saber a qué línea del texto pertenece cada renglón.
          lineas = [];
          urls = [];
          texto.split("\n").forEach((parrafo, n) => {
            for (const renglon of doc.splitTextToSize(parrafo || " ", cabe)) {
              lineas.push(renglon);
              urls.push(rica.enlaces[n] || null);
            }
          });
        } else {
          lineas = doc.splitTextToSize(texto, cabe);
        }
        if (i === 0) doc.setFont(FONT, "normal");
        return { tipo: "texto", lineas, align: a, urls };
      });
      const maxLineas = Math.max(1, ...celdas.map((c) => c.lineas?.length || 1));
      const rowH = Math.max(altoMinFila, maxLineas * lineH + padY * 2);

      if (y + rowH > pageH - margin - footerReserva) {
        cerrarMarco(y);
        doc.addPage();
        y = margin + 6;
        dibujarEncabezadoTabla();
        doc.setFont(FONT, "normal");
        doc.setFontSize(fuenteFila);
      }

      if (ri % 2 === 1) {
        setFill(C.zebra);
        doc.rect(margin, y, contentW, rowH, "F");
      }

      celdas.forEach((celda, i) => {
        if (celda.tipo === "pill") {
          const tono = TONOS[tonoDeEstado(celda.texto)];
          doc.setFont(FONT, "bold");
          doc.setFontSize(7.5);
          const txt = celda.texto.toUpperCase();
          const tw = doc.getTextWidth(txt);
          const pillW = tw + 18;
          const pillH = 15;
          const px = colX[i] + colW[i] / 2 - pillW / 2;
          const py = y + (rowH - pillH) / 2;
          setFill(tono.bg);
          setDraw(tono.borde);
          doc.setLineWidth(0.8);
          doc.roundedRect(px, py, pillW, pillH, 7.5, 7.5, "FD");
          setColor(tono.color);
          doc.text(txt, colX[i] + colW[i] / 2, py + pillH / 2 + 0.5, {
            align: "center",
            baseline: "middle",
          });
          doc.setFont(FONT, "normal");
          doc.setFontSize(fuenteFila);
        } else {
          const a = celda.align;
          doc.setFont(FONT, i === 0 ? "bold" : "normal");
          setColor(i === 0 ? C.titulo : C.texto);
          const tx =
            a === "right"
              ? colX[i] + colW[i] - padX
              : a === "center"
                ? colX[i] + colW[i] / 2
                : colX[i] + padX;
          if (celda.tam) doc.setFontSize(celda.tam);
          celda.lineas.forEach((ln, li) => {
            const url = celda.urls?.[li];
            const ly = y + padY + li * lineH;
            if (url) setColor(C.teal);
            doc.text(ln, tx, ly, {
              align: a === "left" ? "left" : a,
              baseline: "top",
            });
            if (url) {
              const ancho = doc.getTextWidth(ln);
              setDraw(C.teal);
              doc.setLineWidth(0.5);
              doc.line(tx, ly + fuenteFila + 0.3, tx + ancho, ly + fuenteFila + 0.3);
              doc.link(tx, ly - 1, ancho, lineH, { url });
              setColor(i === 0 ? C.titulo : C.texto);
            }
          });
          if (celda.tam) doc.setFontSize(fuenteFila);
          doc.setFont(FONT, "normal");
        }
      });

      setDraw(C.bordeSuave);
      doc.setLineWidth(0.7);
      doc.line(margin + 6, y + rowH, margin + contentW - 6, y + rowH);
      y += rowH;
    });

    cerrarMarco(y);

    // ── Decoración por página (cinta superior + pie) ────────────────────
    const totalPaginas = doc.getNumberOfPages();
    for (let p = 1; p <= totalPaginas; p++) {
      doc.setPage(p);
      gradBar(0, 0, pageW, 6); // cinta de marca superior
      doc.setFont(FONT, "normal");
      doc.setFontSize(7.5);
      setColor(C.tenue);
      doc.text(
        "AMSODENT MEDICAL · Insumos y equipamiento dental · amsodentmedical.cl · +56 2 2854 0000",
        pageW / 2,
        pageH - 22,
        { align: "center", baseline: "top" },
      );
      doc.text(`Página ${p} de ${totalPaginas}`, pageW - margin, pageH - 22, {
        align: "right",
        baseline: "top",
      });
    }

    doc.save(filename);
    return true;
  } catch {
    return false;
  }
}
