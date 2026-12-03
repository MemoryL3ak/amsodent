import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FileText, MessageSquare, MessageSquareWarning, Receipt, RotateCcw, Truck } from "lucide-react";
import { api } from "../../lib/api";
import { estadoPostventa, fechaHora, numero, quien, textoDocumentoAfectado } from "./postventaComun";

/* ── Historia de postventa de una cotización (2026-12-03) ────────────────────
   Pedido de Ariel: «Generar una historia de postventa para cada cotización».

   Va como pestaña «Postventa» del Historial de la cotización (DetalleLicitacion).
   Muestra todas las solicitudes de postventa de esa cotización, de la más
   antigua a la más nueva, cada una con su reclamo y su bitácora completa
   (cambios de estado, notas de crédito, facturas, guías y comentarios).
   Es solo lectura y la ve cualquiera del equipo; el enlace «Abrir en
   Postventa» solo aparece para quien puede entrar a ese módulo.

   `useHistoriaPostventa(id)` trae los datos (para poner el contador en la
   pestaña) y el componente los dibuja. */

const ICONO = { nota_credito: FileText, factura: Receipt, guia_despacho: Truck, comentario: MessageSquare, cambio_estado: RotateCcw };

export function useHistoriaPostventa(licitacionId) {
  const [estado, setEstado] = useState({ id: null, datos: null, error: "" });
  useEffect(() => {
    if (!licitacionId) return undefined;
    let vivo = true;
    api
      .get(`/postventa-historia/cotizacion/${licitacionId}`)
      .then((r) => vivo && setEstado({ id: licitacionId, datos: r, error: "" }))
      .catch((e) => vivo && setEstado({ id: licitacionId, datos: null, error: e?.message || "No se pudo cargar la historia de postventa." }));
    return () => { vivo = false; };
  }, [licitacionId]);
  const vigente = estado.id === licitacionId;
  return {
    cargando: !!licitacionId && !vigente,
    error: vigente ? estado.error : "",
    datos: vigente ? estado.datos : null,
    total: vigente ? Number(estado.datos?.resumen?.total) || 0 : 0,
    abiertas: vigente ? Number(estado.datos?.resumen?.abiertas) || 0 : 0,
  };
}

const chip = (texto, color, bg) => (
  <span style={{ display: "inline-block", fontSize: 11, fontWeight: 700, color, background: bg, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>{texto}</span>
);

export default function HistoriaPostventaCotizacion({ historia, puedeAbrir = false }) {
  if (historia.cargando) return <div style={{ color: "var(--text-muted)", fontSize: 13, padding: "20px 0" }}>Cargando la historia de postventa…</div>;
  if (historia.error) return <div style={{ color: "var(--danger, #dc2626)", fontSize: 13, padding: "20px 0" }}>{historia.error}</div>;
  const datos = historia.datos;
  if (datos?.listo === false) return <div style={{ color: "#92400e", fontSize: 13, padding: "20px 0" }}>{datos.mensaje}</div>;
  const solicitudes = Array.isArray(datos?.solicitudes) ? datos.solicitudes : [];
  if (!solicitudes.length) {
    return (
      <div className="historia-postventa-vacia" style={{ color: "var(--text-muted)", fontSize: 13, padding: "20px 0", display: "flex", gap: 8, alignItems: "center" }}>
        <MessageSquareWarning size={16} /> Esta cotización no tiene solicitudes de postventa.
      </div>
    );
  }
  return (
    <div className="historia-postventa" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {solicitudes.map((s) => {
        const est = estadoPostventa(s.estado);
        const doc = textoDocumentoAfectado(s);
        return (
          <div key={s.id} className="historia-postventa-solicitud" style={{ border: "1px solid var(--border, #e2e8f0)", borderRadius: 12, overflow: "hidden" }}>
            <div style={{ display: "flex", gap: "4px 10px", flexWrap: "wrap", alignItems: "center", padding: "9px 12px", background: "var(--bg, #f8fafc)", borderBottom: "1px solid var(--border, #e2e8f0)" }}>
              <strong style={{ fontSize: 13 }}>Solicitud N° {s.id}</strong>
              <span style={{ fontSize: 12.5, fontWeight: 600, overflowWrap: "anywhere" }}>{s.categoria_nombre}</span>
              {chip(est.nombre, est.color, est.bg)}
              {s.origen === "portal" && chip("Portal", "#0f766e", "#ccfbf1")}
              <span style={{ fontSize: 11.5, color: "var(--text-muted)", marginLeft: "auto" }}>{fechaHora(s.created_at)}</span>
              {puedeAbrir && (
                <Link to={`/postventa?solicitud=${s.id}`} target="_blank" rel="noopener noreferrer" className="table-link" style={{ fontSize: 12 }} title="Abrir la solicitud en Postventa, en una pestaña nueva">Abrir en Postventa</Link>
              )}
            </div>
            <div style={{ padding: "10px 12px 12px" }}>
              <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "var(--text)" }}>{s.descripcion}</div>
              <div style={{ display: "flex", gap: "2px 14px", flexWrap: "wrap", fontSize: 11.5, color: "var(--text-muted)", marginTop: 6 }}>
                <span>Levantó: <strong style={{ color: "var(--text-soft, #475569)" }}>{s.origen === "portal" ? `cliente (${s.creada_por_nombre || "cuenta principal"})` : s.creada_por_nombre || quien(s.creada_por)}</strong></span>
                <span>Responsable: <strong style={{ color: "var(--text-soft, #475569)" }}>{s.vendedor_email ? quien(s.vendedor_email) : "sin asignar"}</strong></span>
                {doc && <span>Documento afectado: <strong style={{ color: "var(--text-soft, #475569)" }}>{doc}</strong></span>}
              </div>
              {s.productos.length > 0 && (
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4, overflowWrap: "anywhere" }}>
                  Productos: {s.productos.map((p) => `${p.sku ? `${p.sku} · ` : ""}${p.nombre}${p.cantidad != null ? ` (${numero(p.cantidad)})` : ""}`).join("; ")}
                </div>
              )}

              {/* Bitácora de la solicitud, con el mismo riel de la línea de tiempo de la cotización. */}
              <div style={{ position: "relative", paddingLeft: 24, marginTop: 12 }}>
                <div style={{ position: "absolute", left: 8, top: 4, bottom: 4, width: 2, background: "linear-gradient(180deg,#fde68a,#e2e8f0)", borderRadius: 2 }} />
                <Hito icono={MessageSquareWarning} color="#1d4ed8" titulo="Solicitud ingresada" fecha={s.created_at} persona={s.origen === "portal" ? "Portal del cliente" : s.creada_por_nombre || quien(s.creada_por)} ultimo={s.gestiones.length === 0} />
                {s.gestiones.map((g, i) => {
                  const esAccion = g.es_accion;
                  const tituloHito = g.tipo === "cambio_estado" && g.estado_nuevo ? `Pasó a «${estadoPostventa(g.estado_nuevo).nombre}»` : `${g.tipo_nombre}${g.documento_numero ? ` · N° ${g.documento_numero}` : esAccion ? " (sin documento asociado)" : ""}`;
                  const color = esAccion ? "var(--primary, #0f766e)" : g.tipo === "cambio_estado" ? estadoPostventa(g.estado_nuevo).color : "#64748b";
                  const ocultarDetalle = g.tipo === "cambio_estado" && g.estado_nuevo === "en_gestion";
                  return (
                    <Hito key={g.id} icono={ICONO[g.tipo] || RotateCcw} color={color} titulo={tituloHito} fecha={g.created_at} persona={g.usuario_nombre || quien(g.usuario_email)} detalle={ocultarDetalle ? null : g.detalle} ultimo={i === s.gestiones.length - 1} />
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Hito({ icono, color, titulo, fecha, persona, detalle, ultimo }) {
  const Icono = icono;
  return (
    <div style={{ position: "relative", paddingBottom: ultimo ? 0 : 12 }}>
      <span style={{ position: "absolute", left: -24, top: 0, width: 18, height: 18, borderRadius: 9, background: "#fff", border: `2px solid ${color}`, color, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 1px 3px rgba(15,23,42,.15)" }}>
        <Icono size={10} />
      </span>
      <div style={{ display: "flex", alignItems: "baseline", gap: "2px 8px", flexWrap: "wrap" }}>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text)", overflowWrap: "anywhere" }}>{titulo}</span>
        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{fechaHora(fecha)}{persona ? ` · ${persona}` : ""}</span>
      </div>
      {detalle && <div style={{ fontSize: 12, color: "var(--text-soft, #475569)", marginTop: 1, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detalle}</div>}
    </div>
  );
}
