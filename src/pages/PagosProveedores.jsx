import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Banknote, RefreshCw, Search } from "lucide-react";
import { api } from "../lib/api";
import DropdownSelect from "../components/ui/DropdownSelect";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import Toast from "../components/Toast";
import TableroPagos from "../components/pagos-proveedores/TableroPagos";
import DetallePago from "../components/pagos-proveedores/DetallePago";
import NuevaSolicitudPago from "../components/pagos-proveedores/NuevaSolicitudPago";
import { DIAS_POR_VENCER, clp, diaLocal, diasEntre, esAbierta, persona, sinTildes } from "../components/pagos-proveedores/pagosComun";
import CampoFecha from "../components/ui/CampoFecha";

/* ── Pagos a proveedores (2026-12-03) ────────────────────────────────────────
   Pedido de Ariel: «Módulo para generar pago a proveedores. Esto debe estar en
   el módulo de “Abastecimiento”. La notificación debe llegarle a Ruth y
   Damaris. El modelo debe seguir un timeline de actividades con las columnas:
   Solicitudes/Pendientes, En gestión, Resueltas».

   Un tablero de tres columnas con las solicitudes de pago. Cualquiera con el
   módulo pide un pago con «Nueva solicitud de pago» y ve las suyas; quienes
   gestionan los pagos (Ruth, Damaris y administración) ven todas, las toman y
   las resuelven (pagada o rechazada), con los botones o arrastrando la
   tarjeta. Al abrir una tarjeta se ven los datos del pago y su timeline de
   actividades, donde se comenta y se adjuntan archivos.

   Quién ve qué y quién puede mover una solicitud lo decide el servidor
   (backend/src/pagos-proveedores). Un aviso de la campana llega con ?pago=N y
   abre esa solicitud. */

export default function PagosProveedores() {
  const [params, setParams] = useSearchParams();
  const [contexto, setContexto] = useState(null);
  const [pagos, setPagos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [toast, setToast] = useState(null);
  const [nueva, setNueva] = useState(false);
  const [abierto, setAbierto] = useState(null); // { id, accion } de la ventana de detalle
  const [ocupadoId, setOcupadoId] = useState(null);
  const [q, setQ] = useState("");
  const [proveedor, setProveedor] = useState("");
  const [solicitante, setSolicitante] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");

  // El reloj de la pantalla («hace 5 min», vencimientos): avanza cada minuto.
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 60000);
    return () => clearInterval(reloj);
  }, []);
  const hoy = diaLocal(ahora);

  const cerrarToast = useCallback(() => setToast(null), []);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [c, r] = await Promise.all([api.get("/pagos-proveedores/contexto"), api.get("/pagos-proveedores")]);
      setContexto(c);
      setPagos(Array.isArray(r?.pagos) ? r.pagos : []);
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudieron cargar los pagos a proveedores." });
      setPagos((prev) => prev || []);
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  // (2026-12-17) La marca de la barra lateral se actualiza al crear, tomar, resolver o eliminar.
  useEffect(() => {
    if (pagos) window.dispatchEvent(new Event("pagos-proveedores:marcas"));
  }, [pagos]);

  // Aviso de la campana (?pago=N): abre esa solicitud y quita el parámetro.
  const pedido = Number(params.get("pago")) || null;
  useEffect(() => {
    if (!pedido) return undefined;
    const timer = setTimeout(() => {
      setAbierto({ id: pedido, accion: null });
      setParams((p) => { p.delete("pago"); return p; }, { replace: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [pedido, setParams]);

  const esGestor = !!contexto?.es_gestor;
  const limpiar = () => { setQ(""); setProveedor(""); setSolicitante(""); setDesde(""); setHasta(""); };

  const texto = sinTildes(q.trim());
  const filtradas = useMemo(
    () =>
      (pagos || []).filter((p) => {
        if (proveedor && p.proveedor_nombre !== proveedor) return false;
        if (solicitante && p.solicitada_por !== solicitante) return false;
        if (desde || hasta) {
          const dia = diaLocal(p.created_at);
          if (desde && dia < desde) return false;
          if (hasta && dia > hasta) return false;
        }
        if (!texto) return true;
        return sinTildes(`#${p.id} n°${p.id} ${p.proveedor_nombre} ${p.proveedor_rut || ""} ${p.concepto} ${p.documento_numero || ""} ${p.documento_tipo_nombre || ""} ${p.comprobante_numero || ""}`).includes(texto);
      }),
    [pagos, proveedor, solicitante, desde, hasta, texto],
  );

  const kpis = useMemo(() => {
    const lista = pagos || [];
    const suma = (l) => l.reduce((s, p) => s + (Number(p.monto) || 0), 0);
    const pendientes = lista.filter((p) => p.estado === "pendiente");
    const enGestion = lista.filter((p) => p.estado === "en_gestion");
    const conPlazo = lista.filter((p) => esAbierta(p.estado) && p.fecha_vencimiento).map((p) => ({ p, dias: diasEntre(hoy, p.fecha_vencimiento) })).filter((x) => x.dias !== null && x.dias <= DIAS_POR_VENCER);
    const pagadasMes = lista.filter((p) => p.resultado === "pagada" && String(p.fecha_pago || "").slice(0, 7) === hoy.slice(0, 7));
    return {
      pendientes: pendientes.length,
      pendientesMonto: suma(pendientes),
      urgentes: pendientes.filter((p) => p.prioridad === "urgente").length,
      enGestion: enGestion.length,
      enGestionMonto: suma(enGestion),
      porVencer: conPlazo.length,
      vencidas: conPlazo.filter((x) => x.dias < 0).length,
      porVencerMonto: suma(conPlazo.map((x) => x.p)),
      pagadoMes: suma(pagadasMes),
      pagosMes: pagadasMes.length,
    };
  }, [pagos, hoy]);

  const opcionesProveedor = useMemo(() => {
    const nombres = [...new Set((pagos || []).map((p) => p.proveedor_nombre).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    return [{ value: "", label: "Todos" }, ...nombres.map((n) => ({ value: n, label: n }))];
  }, [pagos]);
  const opcionesSolicitante = useMemo(() => {
    const porCorreo = new Map();
    for (const p of pagos || []) if (p.solicitada_por && !porCorreo.has(p.solicitada_por)) porCorreo.set(p.solicitada_por, persona(p.solicitada_por_nombre, p.solicitada_por));
    const lista = [...porCorreo.entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
    return [{ value: "", label: "Todos" }, ...lista.map(([email, nombre]) => ({ value: email, label: nombre, detalle: email }))];
  }, [pagos]);

  const alCambiar = useCallback((p) => {
    setPagos((prev) => {
      const lista = prev || [];
      return lista.some((x) => x.id === p.id) ? lista.map((x) => (x.id === p.id ? p : x)) : [p, ...lista];
    });
  }, []);

  async function tomar(pago) {
    if (ocupadoId) return;
    setOcupadoId(pago.id);
    try {
      const r = await api.post(`/pagos-proveedores/${pago.id}/tomar`, {});
      if (r?.pago) alCambiar(r.pago);
      setToast({ type: "success", message: `Tomaste la solicitud N° ${pago.id}: quedó «En gestión» a tu nombre.` });
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo tomar la solicitud." });
      if (e?.status === 409 || e?.status === 400) cargar(); // otra persona ya la movió
    } finally {
      setOcupadoId(null);
    }
  }

  const bloqueo = contexto?.listo === false ? contexto.mensaje : null;
  const hayFiltros = !!q.trim() || !!proveedor || !!solicitante || !!desde || !!hasta;
  const pie = { fontSize: 11.5, color: "var(--text-muted)", marginTop: 4, overflowWrap: "anywhere" };

  return (
    <div className="page pp-pagina">
      {/* Color de cada tarjeta según lo que cuenta: pendientes azul, en gestión ámbar, por vencer rojo, pagado verde. */}
      <style>{`
        .pp-pagina .stats-row .stat-card:nth-child(1)::after { background: #1d4ed8; }
        .pp-pagina .stats-row .stat-card:nth-child(2)::after { background: var(--warning); }
        .pp-pagina .stats-row .stat-card:nth-child(3)::after { background: var(--danger); }
        .pp-pagina .stats-row .stat-card:nth-child(4)::after { background: var(--success); }
        .pp-pagina .pp-fechas .input { min-width: 0; }
      `}</style>
      {toast && <Toast type={toast.type} message={toast.message} onClose={cerrarToast} />}
      {nueva && contexto && (
        <NuevaSolicitudPago
          contexto={contexto}
          onCerrar={() => setNueva(false)}
          onCreada={(r) => {
            setNueva(false);
            if (r?.pago) alCambiar(r.pago);
            limpiar();
            setToast(r?.aviso ? { type: "warning", message: r.aviso } : { type: "success", message: r?.pago ? `Solicitud de pago N° ${r.pago.id} registrada: quedó en «Solicitudes / Pendientes».` : "Solicitud de pago registrada." });
          }}
        />
      )}
      {abierto && (
        <DetallePago
          key={`${abierto.id}-${abierto.accion || ""}`}
          id={abierto.id}
          accionInicial={abierto.accion}
          contexto={contexto}
          hoy={hoy}
          onCerrar={() => setAbierto(null)}
          onCambio={alCambiar}
          onEliminada={(p) => {
            setAbierto(null);
            setPagos((prev) => (prev || []).filter((x) => x.id !== p.id));
            setToast({ type: "success", message: `Solicitud de pago N° ${p.id} eliminada, con su timeline y sus archivos.` });
          }}
        />
      )}

      <div className="page-header">
        <div style={{ minWidth: 0 }}>
          <h1 className="page-title">Pagos a proveedores</h1>
          <p className="page-subtitle">
            Solicitudes de pago a proveedores y su seguimiento: pendientes, en gestión y resueltas, cada una con su timeline de actividades.
            {contexto && !esGestor ? " Aquí ves las que solicitaste tú." : ""}
          </p>
        </div>
        <div className="page-actions" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" onClick={cargar} disabled={cargando} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><RefreshCw size={14} className={cargando ? "spin" : ""} /> Actualizar</button>
          <button type="button" className="btn btn-primary pp-btn-nueva" onClick={() => setNueva(true)} disabled={!contexto || contexto.listo === false} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Banknote size={15} /> Nueva solicitud de pago
          </button>
        </div>
      </div>

      {bloqueo && (
        <div className="pp-aviso-migracion" style={{ display: "flex", gap: 10, fontSize: 13, color: "#78350f", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1, color: "#d97706" }} /> {bloqueo}
        </div>
      )}

      <div className="stats-row">
        <div className="stat-card">
          <div className="stat-label">Pendientes</div>
          <div className="stat-value">{kpis.pendientes}</div>
          <div style={pie}>{clp(kpis.pendientesMonto)} por tomar{kpis.urgentes ? ` · ${kpis.urgentes} urgente${kpis.urgentes === 1 ? "" : "s"}` : ""}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">En gestión</div>
          <div className="stat-value">{kpis.enGestion}</div>
          <div style={pie}>{clp(kpis.enGestionMonto)} en curso</div>
        </div>
        <div className="stat-card" title={`Solicitudes abiertas que ya vencieron o vencen en ${DIAS_POR_VENCER} días o menos`}>
          <div className="stat-label">Por vencer / vencidas</div>
          <div className="stat-value" style={{ color: kpis.vencidas ? "#b91c1c" : undefined }}>{kpis.porVencer}</div>
          <div style={pie}>{kpis.porVencer ? `${clp(kpis.porVencerMonto)} · ${kpis.vencidas} vencida${kpis.vencidas === 1 ? "" : "s"}` : `nada vence en ${DIAS_POR_VENCER} días`}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pagado este mes</div>
          {/* Un monto largo ($245.000.000) no cabe al tamaño de los contadores: va más chico y sin partirse. */}
          <div className="stat-value" title={clp(kpis.pagadoMes)} style={{ fontSize: "clamp(15px, 1.9vw, 22px)", lineHeight: "36px", letterSpacing: "-.5px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontVariantNumeric: "tabular-nums" }}>{clp(kpis.pagadoMes)}</div>
          <div style={pie}>{kpis.pagosMes} pago{kpis.pagosMes === 1 ? "" : "s"} registrado{kpis.pagosMes === 1 ? "" : "s"}</div>
        </div>
      </div>

      <div className="filter-bar" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div className="filter-field" style={{ flex: "2 1 160px", minWidth: 0 }}>
          <label className="filter-label">Buscar</label>
          <span style={{ position: "relative", display: "block" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }} />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Proveedor, concepto…" title="Busca por proveedor, concepto, N° de documento o N° de solicitud" style={{ width: "100%", paddingLeft: 30 }} />
          </span>
        </div>
        <div className="filter-field" style={{ flex: "1 1 150px", minWidth: 0, maxWidth: 260 }}>
          <label className="filter-label">Proveedor</label>
          <DropdownSelect value={proveedor} onChange={setProveedor} minWidth={240} style={{ width: "100%" }} options={opcionesProveedor} />
        </div>
        {esGestor && (
          <div className="filter-field" style={{ flex: "1 1 140px", minWidth: 0, maxWidth: 240 }}>
            <label className="filter-label">Solicitante</label>
            <DropdownSelect value={solicitante} onChange={setSolicitante} minWidth={220} style={{ width: "100%" }} options={opcionesSolicitante} />
          </div>
        )}
        {/* Las fechas y «Limpiar» van juntas: si la barra se parte, bajan en bloque. */}
        <div className="pp-fechas" style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", marginLeft: "auto" }}>
          <div className="filter-field" style={{ flex: "0 0 132px", minWidth: 0 }}>
            <label className="filter-label">Solicitada desde</label>
            <CampoFecha type="date" className="input" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} />
          </div>
          <div className="filter-field" style={{ flex: "0 0 132px", minWidth: 0 }}>
            <label className="filter-label">Hasta</label>
            <CampoFecha type="date" className="input" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} />
          </div>
          <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={limpiar} />
        </div>
      </div>

      <TableroPagos
        pagos={filtradas}
        esGestor={esGestor}
        hoy={hoy}
        ahora={ahora}
        ocupadoId={ocupadoId}
        cargando={pagos === null}
        onAbrir={(id, accion = null) => setAbierto({ id, accion })}
        onTomar={tomar}
      />
      {pagos !== null && pagos.length > 0 && filtradas.length === 0 && (
        <div style={{ textAlign: "center", fontSize: 12.5, color: "var(--text-muted)", padding: "14px 0 0" }}>Ninguna solicitud calza con los filtros.</div>
      )}
      {pagos !== null && pagos.length === 0 && !bloqueo && (
        <div style={{ textAlign: "center", fontSize: 12.5, color: "var(--text-muted)", padding: "14px 0 0" }}>Todavía no hay solicitudes de pago. Registra la primera con «Nueva solicitud de pago».</div>
      )}
    </div>
  );
}
