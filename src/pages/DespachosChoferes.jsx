import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Truck,
  UserPlus,
  KeyRound,
  RefreshCw,
  Power,
  Search,
  X,
  Copy,
  Eye,
  EyeOff,
  Plus,
  MapPin,
  Inbox,
  Phone,
  Mail,
  Pencil,
  ShieldCheck,
  ShieldOff,
  Package,
  BarChart3,
  Trash2,
  Route,
  StickyNote,
  CopyPlus,
} from "lucide-react";
import { api } from "../lib/api";
import Toast from "../components/Toast";
import DropdownSelect from "../components/ui/DropdownSelect";
import MultiSelect from "../components/ui/MultiSelect";
import DateFilter from "../components/DateFilter";
import AutocompleteDireccion from "../components/AutocompleteDireccion";
import BotonLimpiarFiltros from "../components/BotonLimpiarFiltros";
import ConfirmModal from "../components/ConfirmModal";
import RutaChofer from "../components/RutaChofer";
import { hoyChile, marcaPedidosCompra, pedidosDeRetiro, textoPedidosCompra } from "../lib/rutaChofer";

/* ── Catálogos ──────────────────────────────────────────────────────── */
const ESTADOS_VIAJE = [
  { value: "Asignado", color: "#1d4ed8", bg: "#dbeafe" },
  { value: "En ruta", color: "#0d9488", bg: "#ccfbf1" },
  { value: "Entregado", color: "#15803d", bg: "#dcfce7" },
  { value: "No entregado", color: "#b91c1c", bg: "#fee2e2" },
  { value: "Cancelado", color: "#64748b", bg: "#f1f5f9" },
];
const ESTADO_MAP = {
  ...Object.fromEntries(ESTADOS_VIAJE.map((e) => [e.value, e])),
  // Estado sintético (no es un estado real de viaje): guía interna sin chofer.
  "Por despachar": { value: "Por despachar", color: "#b45309", bg: "#fef3c7" },
};
const VIGENCIAS = [
  { value: "1m", label: "1 mes" },
  { value: "3m", label: "3 meses" },
  { value: "indefinido", label: "Indefinido" },
];

function generarClave() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const num = "23456789";
  const pick = (set, n) =>
    Array.from({ length: n }, () => set[Math.floor(Math.random() * set.length)]).join("");
  return `${pick(abc, 4)}-${pick(num, 4)}`;
}

function fmtFechaHora(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function EstadoBadge({ estado }) {
  const m = ESTADO_MAP[estado] || ESTADO_MAP.Asignado;
  return (
    <span style={{ display: "inline-block", fontSize: 11.5, fontWeight: 700, padding: "2px 10px", borderRadius: 999, color: m.color, background: m.bg, whiteSpace: "nowrap" }}>
      {estado}
    </span>
  );
}

/* ── Página ─────────────────────────────────────────────────────────── */
export default function DespachosChoferes() {
  const [tab, setTab] = useState("choferes");
  const [toast, setToast] = useState(null);

  const [choferes, setChoferes] = useState([]);
  const [viajes, setViajes] = useState([]);
  const [porDespachar, setPorDespachar] = useState([]);
  const [recuperaciones, setRecuperaciones] = useState([]);
  // (2026-12-08) Pedido de Ariel: se sacó la pestaña «Saldo OC» (el saldo de
  // cada cotización se ve en Trazabilidad → Saldo por consumir).
  const [cargando, setCargando] = useState(true);
  // (2026-12-08) Quitar del listado «Por despachar» (la guía no se borra).
  const [quitar, setQuitar] = useState(null); // { todos } | { guia }
  const [recargaRuta, setRecargaRuta] = useState(0);

  // Filtros viajes
  const [fChofer, setFChofer] = useState("");
  const [fEstado, setFEstado] = useState("");
  const [fDesde, setFDesde] = useState("");
  const [fHasta, setFHasta] = useState("");

  // Modales
  const [modalChofer, setModalChofer] = useState(null); // {} nuevo | {chofer}
  const [modalClave, setModalClave] = useState(null); // {chofer, modo:'habilitar'|'regenerar', recuperacion_id?}
  const [modalViaje, setModalViaje] = useState(null); // {}

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [ch, vi, pend, rec] = await Promise.all([
        api.get("/choferes"),
        api.get("/choferes/viajes"),
        api.get("/choferes/despachos/pendientes").catch(() => []),
        api.get("/choferes/recuperaciones"),
      ]);
      setChoferes(Array.isArray(ch) ? ch : []);
      setViajes(Array.isArray(vi) ? vi : []);
      setPorDespachar(Array.isArray(pend) ? pend : []);
      setRecuperaciones(Array.isArray(rec) ? rec : []);
      setRecargaRuta((n) => n + 1);
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudieron cargar los datos." });
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const pendientes = useMemo(
    () => recuperaciones.filter((r) => r.estado === "pendiente").length,
    [recuperaciones],
  );

  const stats = useMemo(() => ({
    choferes: choferes.length,
    porDespachar: porDespachar.length,
    activos: viajes.filter((v) => v.estado === "Asignado" || v.estado === "En ruta").length,
    enRuta: viajes.filter((v) => v.estado === "En ruta").length,
  }), [choferes, viajes, porDespachar]);

  const viajesFiltrados = useMemo(() => {
    return viajes.filter((v) => {
      if (fChofer && v.chofer_id !== fChofer) return false;
      if (fEstado && v.estado !== fEstado) return false;
      const dia = (v.created_at || "").slice(0, 10);
      if (fDesde && (!dia || dia < fDesde)) return false;
      if (fHasta && (!dia || dia > fHasta)) return false;
      return true;
    });
  }, [viajes, fChofer, fEstado, fDesde, fHasta]);

  async function cancelarViaje(viaje) {
    if (!window.confirm("¿Cancelar este viaje?")) return;
    try {
      await api.post(`/choferes/viajes/${viaje.id}/cancelar`, {});
      setToast({ type: "success", message: "Viaje cancelado." });
      cargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo cancelar." });
    }
  }

  async function quitarDelListado() {
    const q = quitar;
    setQuitar(null);
    if (!q) return;
    try {
      const r = await api.post("/choferes/despachos/descartar", q.todos ? { todos: true } : q.guia.adicional_id ? { adicional_ids: [q.guia.adicional_id] } : { documento_ids: [q.guia.documento_id] });
      setToast({ type: "success", message: `${r?.quitados || 0} despacho(s) fuera del listado. Las guías no se borraron.` });
      cargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo quitar del listado." });
    }
  }

  async function devolverAlListado() {
    try {
      await api.post("/choferes/despachos/restaurar", { todos: true });
      setToast({ type: "success", message: "Los despachos quitados volvieron al listado." });
      cargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudieron devolver." });
    }
  }

  async function desactivarChofer(chofer) {
    if (!window.confirm(`¿Desactivar al chofer ${chofer.nombre}? No podrá ingresar al portal.`)) return;
    try {
      await api.post(`/choferes/${chofer.id}/desactivar`, {});
      setToast({ type: "success", message: "Chofer desactivado." });
      cargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo desactivar." });
    }
  }

  async function deshabilitarAcceso(chofer) {
    try {
      await api.post("/choferes/accesos/deshabilitar", { chofer_id: chofer.id });
      setToast({ type: "success", message: "Acceso deshabilitado." });
      cargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo deshabilitar." });
    }
  }

  const TABS = [
    { id: "choferes", label: "Choferes", icon: Truck, count: choferes.length },
    { id: "despachos", label: "Despachos", icon: MapPin, count: viajes.length + porDespachar.length },
    { id: "rutas", label: "Rutas", icon: Route, count: 0 },
    { id: "estadisticas", label: "Estadísticas", icon: BarChart3, count: 0 },
    { id: "recuperaciones", label: "Recuperaciones de clave", icon: Inbox, count: pendientes },
  ];


  return (
    <div className="page">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
        <div style={{ display: "flex", gap: 13, alignItems: "center" }}>
          <span style={{ width: 44, height: 44, borderRadius: 13, background: "linear-gradient(135deg, var(--primary), var(--primary-dark))", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 8px 18px rgba(40,174,177,.28)" }}>
            <Truck size={22} />
          </span>
          <div>
            <h1 className="page-title">Despachos y Choferes</h1>
            <p className="page-subtitle">Registra choferes, habilita su acceso al portal y asigna viajes (despachos internos o libres).</p>
          </div>
        </div>
        {tab === "choferes" && (
          <button className="btn btn-primary" onClick={() => setModalChofer({})}>
            <UserPlus size={16} /> Nuevo chofer
          </button>
        )}
        {tab === "despachos" && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-secondary" onClick={() => setModalViaje({ tipo: "retiro" })} title="Un viaje a demanda para ir a buscar algo">
              <Plus size={16} /> Nuevo retiro
            </button>
            <button className="btn btn-primary" onClick={() => setModalViaje({})}>
              <Plus size={16} /> Asignar viaje
            </button>
          </div>
        )}
      </div>

      {/* KPIs */}
      <div className="stats-row" style={{ marginBottom: 16 }}>
        <div className="stat-card">
          <div className="stat-label">Choferes</div>
          <div className="stat-value" style={{ color: "var(--primary-dark)" }}>{stats.choferes}</div>
          <div className="stat-sub">registrados</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Por despachar</div>
          <div className="stat-value" style={{ color: "#b45309" }}>{stats.porDespachar}</div>
          <div className="stat-sub">sin chofer asignado</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Viajes activos</div>
          <div className="stat-value" style={{ color: "#1d4ed8" }}>{stats.activos}</div>
          <div className="stat-sub">asignados o en ruta</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">En ruta ahora</div>
          <div className="stat-value" style={{ color: "#0d9488" }}>{stats.enRuta}</div>
          <div className="stat-sub">en camino</div>
        </div>
      </div>

      {/* Pestañas */}
      <div style={{ display: "flex", gap: 4, borderBottom: "1px solid var(--border)", marginBottom: 16 }}>
        {TABS.map((t) => {
          const activo = tab === t.id;
          const Icono = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 16px",
                border: "none", background: "none", cursor: "pointer", fontSize: 13.5, fontWeight: 700,
                color: activo ? "var(--primary-dark)" : "var(--text-muted)",
                borderBottom: `2.5px solid ${activo ? "var(--primary)" : "transparent"}`, marginBottom: -1,
              }}
            >
              <Icono size={15} /> {t.label}
              {t.count > 0 && (
                <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 8px", borderRadius: 999, background: activo ? "var(--primary-light)" : "var(--bg)", color: activo ? "var(--primary-dark)" : "var(--text-muted)" }}>
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {cargando ? (
        <p className="text-gray-500 text-sm">Cargando…</p>
      ) : tab === "choferes" ? (
        <ChoferesTab
          choferes={choferes}
          onEditar={(c) => setModalChofer({ chofer: c })}
          onHabilitar={(c) => setModalClave({ chofer: c, modo: "habilitar" })}
          onRegenerar={(c) => setModalClave({ chofer: c, modo: "regenerar" })}
          onDeshabilitar={deshabilitarAcceso}
          onDesactivar={desactivarChofer}
        />
      ) : tab === "despachos" ? (
        <DespachosTab
          viajes={viajesFiltrados}
          porDespachar={porDespachar}
          choferes={choferes}
          fChofer={fChofer} setFChofer={setFChofer}
          fEstado={fEstado} setFEstado={setFEstado}
          fDesde={fDesde} setFDesde={setFDesde}
          fHasta={fHasta} setFHasta={setFHasta}
          onCancelar={cancelarViaje}
          onAsignarChofer={(guia) => setModalViaje({ guia })}
          onEditar={(v) => setModalViaje({ viaje: v })}
          onOtroDespacho={(v) => setModalViaje({ guia: { documento_id: v.licitacion_documento_id, numero_amso: v.numero_amso, numero_guia: null, cliente_nombre: v.titulo, otro: true } })}
          onQuitar={(guia) => setQuitar({ guia })}
          onQuitarTodos={() => setQuitar({ todos: true })}
          onDevolver={devolverAlListado}
        />
      ) : tab === "rutas" ? (
        <RutaChofer
          choferes={choferes}
          porDespachar={porDespachar}
          setToast={setToast}
          recarga={recargaRuta}
          onCambio={cargar}
          onNuevoRetiro={({ choferId, fecha }) => setModalViaje({ tipo: "retiro", choferId, fecha })}
        />
      ) : tab === "estadisticas" ? (
        <EstadisticasTab setToast={setToast} />
      ) : (
        <RecuperacionesTab
          recuperaciones={recuperaciones}
          onRegenerar={(r) => {
            const ch = choferes.find((c) => c.rut === r.rut) || { rut: r.rut, nombre: r.nombre };
            setModalClave({ chofer: ch, modo: "regenerar", recuperacion_id: r.id });
          }}
          onResolver={async (r) => {
            try {
              await api.put(`/choferes/recuperaciones/${r.id}/resolver`, {});
              setToast({ type: "success", message: "Solicitud marcada como resuelta." });
              cargar();
            } catch (e) {
              setToast({ type: "error", message: e?.message || "No se pudo actualizar." });
            }
          }}
        />
      )}

      {modalChofer && (
        <ModalChofer
          chofer={modalChofer.chofer}
          onCerrar={() => setModalChofer(null)}
          onGuardado={() => { setModalChofer(null); cargar(); }}
          onError={(m) => setToast({ type: "error", message: m })}
        />
      )}
      {modalClave && (
        <ModalClave
          chofer={modalClave.chofer}
          modo={modalClave.modo}
          recuperacionId={modalClave.recuperacion_id}
          onCerrar={() => setModalClave(null)}
          onListo={(msg) => { setModalClave(null); setToast({ type: "success", message: msg }); cargar(); }}
          onError={(m) => setToast({ type: "error", message: m })}
        />
      )}
      <ConfirmModal
        open={!!quitar}
        title={quitar?.todos ? "Quitar todos los despachos del listado" : "Quitar el despacho del listado"}
        message={quitar?.todos
          ? `Salen del listado los ${porDespachar.length} despacho(s) «Por despachar». Las guías NO se borran (siguen en sus cotizaciones y en Bsale) y se pueden devolver con «Devolver los quitados».`
          : quitar?.guia ? (quitar.guia.adicional_id
            ? `Sale del listado el despacho adicional${quitar.guia.post_venta ? " Post Venta" : ""} de la guía ${quitar.guia.numero_amso || quitar.guia.numero_guia || quitar.guia.documento_id}. La guía y sus otros despachos no cambian.`
            : `Sale del listado el despacho ${quitar.guia.numero_amso || quitar.guia.numero_guia || quitar.guia.documento_id}. La guía no se borra.`) : ""}
        confirmText="Quitar del listado"
        onConfirm={quitarDelListado}
        onCancel={() => setQuitar(null)}
      />
      {modalViaje && (
        <ModalViaje
          choferes={choferes.filter((c) => c.activo)}
          guiaInicial={modalViaje.guia}
          viaje={modalViaje.viaje}
          tipoInicial={modalViaje.tipo}
          choferInicial={modalViaje.choferId}
          rutaFecha={modalViaje.fecha}
          onCerrar={() => setModalViaje(null)}
          onGuardado={() => { setModalViaje(null); cargar(); }}
          onError={(m) => setToast({ type: "error", message: m })}
        />
      )}
    </div>
  );
}

/* ── Tab: Choferes ──────────────────────────────────────────────────── */
function ChoferesTab({ choferes, onEditar, onHabilitar, onRegenerar, onDeshabilitar, onDesactivar }) {
  const [q, setQ] = useState("");
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return choferes;
    return choferes.filter((c) =>
      `${c.nombre} ${c.rut_formateado} ${c.email || ""} ${c.patente || ""}`.toLowerCase().includes(t),
    );
  }, [choferes, q]);

  return (
    <div className="surface">
      <div className="surface-body">
        <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px", maxWidth: 360, marginBottom: 14 }}>
          <Search size={15} style={{ color: "#94a3b8" }} />
          <input placeholder="Buscar por nombre, RUT o patente…" value={q} onChange={(e) => setQ(e.target.value)} style={{ border: "none", outline: "none", background: "transparent", flex: 1, fontSize: 14 }} />
        </div>
        {lista.length === 0 ? (
          <div style={{ padding: "40px 0", textAlign: "center", color: "var(--text-muted)" }}>Sin choferes registrados.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Chofer</th>
                  <th style={{ textAlign: "left" }}>Contacto</th>
                  <th style={{ textAlign: "left" }}>Patente</th>
                  <th style={{ textAlign: "left" }}>Acceso portal</th>
                  <th style={{ textAlign: "right" }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id} style={{ opacity: c.activo ? 1 : 0.55 }}>
                    <td>
                      <div style={{ fontWeight: 700, color: "#0f172a" }}>{c.nombre}</div>
                      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{c.rut_formateado}</div>
                    </td>
                    <td style={{ fontSize: 12.5, color: "#475569" }}>
                      {c.telefono && <div style={{ display: "flex", alignItems: "center", gap: 5 }}><Phone size={11} /> {c.telefono}</div>}
                      {c.email && <div style={{ display: "flex", alignItems: "center", gap: 5 }}><Mail size={11} /> {c.email}</div>}
                      {!c.telefono && !c.email && "—"}
                    </td>
                    <td style={{ fontSize: 13 }}>{c.patente || "—"}</td>
                    <td>
                      {c.acceso_vigente ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 700, color: "#15803d" }}>
                          <ShieldCheck size={13} /> Habilitado
                          {c.password_temporal && <span style={{ fontWeight: 500, color: "#b45309" }}>(clave temporal)</span>}
                        </span>
                      ) : (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, color: "#64748b" }}>
                          <ShieldOff size={13} /> {c.acceso_expira && !c.acceso_vigente && c.acceso_habilitado ? "Expirado" : "Deshabilitado"}
                        </span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => onEditar(c)} title="Editar"><Pencil size={13} /></button>
                        {c.acceso_vigente ? (
                          <>
                            <button className="btn btn-secondary btn-sm" onClick={() => onRegenerar(c)} title="Regenerar clave"><KeyRound size={13} /></button>
                            <button className="btn btn-secondary btn-sm" onClick={() => onDeshabilitar(c)} title="Deshabilitar acceso"><Power size={13} /></button>
                          </>
                        ) : (
                          <button className="btn btn-primary btn-sm" onClick={() => onHabilitar(c)}><KeyRound size={13} /> Habilitar</button>
                        )}
                        {c.activo && <button className="btn btn-secondary btn-sm" onClick={() => onDesactivar(c)} title="Desactivar chofer" style={{ color: "#b91c1c" }}><X size={13} /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Tab: Despachos ─────────────────────────────────────────────────── */
function DespachosTab({ viajes, porDespachar, choferes, fChofer, setFChofer, fEstado, setFEstado, fDesde, setFDesde, fHasta, setFHasta, onCancelar, onAsignarChofer, onEditar, onOtroDespacho, onQuitar, onQuitarTodos, onDevolver }) {
  // Las guías de despacho interno sin chofer caen aquí como "Por despachar".
  // Se muestran arriba salvo que se filtre por un chofer o por otro estado.
  const mostrarPendientes = !fChofer && (!fEstado || fEstado === "Por despachar");
  const soloPendientes = fEstado === "Por despachar";
  const viajesVisibles = soloPendientes ? [] : viajes;
  const pendientes = (mostrarPendientes ? porDespachar : []).filter((g) => {
    const dia = (g.fecha_guia || "").slice(0, 10);
    if (fDesde && (!dia || dia < fDesde)) return false;
    if (fHasta && (!dia || dia > fHasta)) return false;
    return true;
  });
  const hayFiltros = fChofer || fEstado || fDesde || fHasta;
  const sinFilas = pendientes.length === 0 && viajesVisibles.length === 0;
  const limpiar = () => { setFChofer(""); setFEstado(""); setFDesde(""); setFHasta(""); };

  return (
    <>
      <div className="filter-bar">
        <div className="filter-field">
          <label className="filter-label">Chofer</label>
          <DropdownSelect
            value={fChofer}
            onChange={setFChofer}
            placeholder="Todos"
            options={[{ value: "", label: "Todos" }, ...choferes.map((c) => ({ value: c.id, label: c.nombre }))]}
          />
        </div>
        <div className="filter-field">
          <label className="filter-label">Estado</label>
          <DropdownSelect
            value={fEstado}
            onChange={setFEstado}
            placeholder="Todos"
            options={[
              { value: "", label: "Todos" },
              { value: "Por despachar", label: "Por despachar", color: "#b45309" },
              ...ESTADOS_VIAJE.map((e) => ({ value: e.value, label: e.value, color: e.color })),
            ]}
          />
        </div>
        <div className="filter-field">
          <label className="filter-label">Desde</label>
          <DateFilter value={fDesde} onChange={setFDesde} placeholder="Desde" maxDate={fHasta ? new Date(`${fHasta}T00:00:00`) : undefined} />
        </div>
        <div className="filter-field">
          <label className="filter-label">Hasta</label>
          <DateFilter value={fHasta} onChange={setFHasta} placeholder="Hasta" minDate={fDesde ? new Date(`${fDesde}T00:00:00`) : undefined} />
        </div>
        {hayFiltros && (
          <div className="filter-field" style={{ display: "flex", alignItems: "flex-end" }}>
            <button className="btn btn-secondary btn-sm" onClick={limpiar}><X size={13} /> Limpiar</button>
          </div>
        )}
        <BotonLimpiarFiltros hay={hayFiltros} onLimpiar={limpiar} />
      </div>

      {/* (2026-12-08) Limpiar el listado «Por despachar» sin borrar las guías. */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
        {porDespachar.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onQuitarTodos} style={{ color: "#b91c1c" }} title="Saca del listado todos los despachos «Por despachar» (las guías no se borran)">
            <Trash2 size={13} /> Quitar todos los «Por despachar» ({porDespachar.length})
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDevolver} title="Devuelve al listado los despachos que se quitaron">
          <RefreshCw size={13} /> Devolver los quitados
        </button>
      </div>

      <div className="table-wrap" style={{ marginTop: 12 }}>
        {/* (2026-12-10) tabla-texto: con notas y direcciones largas, las celdas parten línea (sin scroll lateral en 13"). */}
        <table className="data-table tabla-texto">
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Despacho / Viaje</th>
              <th style={{ textAlign: "left" }}>Chofer</th>
              <th style={{ textAlign: "left" }}>Destino</th>
              <th style={{ textAlign: "left" }}>Estado</th>
              <th style={{ textAlign: "left" }}>Fecha</th>
              <th style={{ textAlign: "right" }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {sinFilas && (
              <tr><td colSpan="6" style={{ textAlign: "center", padding: "44px 0", color: "var(--text-muted)" }}>Sin despachos con los filtros aplicados.</td></tr>
            )}

            {/* Por despachar: guías internas sin chofer asignado */}
            {pendientes.map((g) => (
              <tr key={g.adicional_id ? `adic-${g.adicional_id}` : `pend-${g.documento_id}`} style={{ background: "#fffbeb" }}>
                <td>
                  {g.numero_amso ? (
                    <span style={{ fontWeight: 700, color: "var(--primary-dark)" }}>{g.numero_amso}</span>
                  ) : (
                    <span style={{ fontSize: 12.5, color: "#1f2937" }}>{g.numero_guia || `Doc ${g.documento_id}`}</span>
                  )}
                  {/* (2026-12-10) Despacho adicional de la guía (p. ej. pedido desde Postventa). */}
                  {g.adicional_id && (
                    <span style={{ marginLeft: 6, display: "inline-flex", gap: 4, flexWrap: "wrap", verticalAlign: "middle" }}>
                      {g.post_venta && <MarcaPostVenta />}
                      <span style={{ fontSize: 11, fontWeight: 700, color: "#475569" }}>Otro despacho de la guía</span>
                    </span>
                  )}
                  <div style={{ fontSize: 12.5, color: "#1f2937", marginTop: 2 }}>{g.cliente_nombre || "—"}</div>
                  {g.postventa_solicitud_id && <div style={{ fontSize: 11.5, color: "#9d174d", fontWeight: 700 }}>Solicitud de postventa N° {g.postventa_solicitud_id}</div>}
                  {g.nota && <div className="ruta-chofer-nota"><StickyNote size={11} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{g.nota}</span></div>}
                </td>
                <td style={{ fontSize: 12.5, color: "#b45309", fontStyle: "italic" }}>Sin asignar</td>
                <td style={{ fontSize: 12.5, color: "#475569" }}>{g.comuna || "—"}</td>
                <td><EstadoBadge estado="Por despachar" /></td>
                <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{g.fecha_guia ? fmtFechaHora(g.fecha_guia) : "—"}</td>
                <td>
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    <button className="btn btn-primary btn-sm" onClick={() => onAsignarChofer(g)}>
                      <Truck size={13} /> Asignar chofer
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => onQuitar(g)} title="Quitar del listado (la guía no se borra)" aria-label="Quitar del listado" style={{ color: "#b91c1c" }}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {/* Viajes ya asignados */}
            {viajesVisibles.map((v) => (
              <tr key={v.id}>
                <td>
                  {v.tipo === "retiro" ? (
                    <span style={{ fontSize: 11, fontWeight: 700, color: "#7c2d12", background: "#ffedd5", padding: "1px 8px", borderRadius: 999 }}>Retiro</span>
                  ) : v.numero_amso ? (
                    <span style={{ fontWeight: 700, color: "var(--primary-dark)" }}>{v.numero_amso}</span>
                  ) : (
                    <span style={{ fontSize: 11, fontWeight: 700, color: "#7c3aed", background: "#f3e8ff", padding: "1px 8px", borderRadius: 999 }}>Viaje libre</span>
                  )}
                  {v.post_venta && <span style={{ marginLeft: 6 }}><MarcaPostVenta /></span>}
                  {/* (2026-12-17) Retiro de pedidos de compra de Gestión de compras ((2026-12-18) puede ser más de uno). */}
                  {pedidosDeRetiro(v).length > 0 && <span className="despachos-pedido-chip" style={{ marginLeft: 6 }} title={`${textoPedidosCompra(pedidosDeRetiro(v))}: lo que este retiro va a buscar (Consolidado de Gestión de compras)`}>{marcaPedidosCompra(pedidosDeRetiro(v))}</span>}
                  {v.ruta_fecha && v.ruta_orden != null && (
                    <span style={{ marginLeft: 6, fontSize: 11, color: "#0f766e", fontWeight: 700, whiteSpace: "nowrap" }} title="Parada de la ruta armada en «Rutas»">Ruta {v.ruta_fecha.split("-").reverse().join("-")} · parada {v.ruta_orden}</span>
                  )}
                  <div style={{ fontSize: 12.5, color: "#1f2937", marginTop: 2 }}>{v.titulo || "—"}</div>
                  {v.proveedor_nombre && <div style={{ fontSize: 12, color: "#475569" }}>Proveedor: <b>{v.proveedor_nombre}</b></div>}
                  {v.postventa_solicitud_id && <div style={{ fontSize: 11.5, color: "#9d174d", fontWeight: 700 }}>Solicitud de postventa N° {v.postventa_solicitud_id}</div>}
                  {(v.bultos || v.detalle_carga) && (
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, color: "#475569", marginTop: 3, background: "var(--bg)", borderRadius: 6, padding: "2px 8px" }}>
                      <Package size={12} />
                      {v.bultos ? `${v.bultos} ${v.bultos === 1 ? "caja" : "cajas"}` : "Carga"}
                      {v.detalle_carga ? ` · ${v.detalle_carga}` : ""}
                    </div>
                  )}
                  {v.notas && <div className="ruta-chofer-nota"><StickyNote size={11} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{v.notas}</span></div>}
                </td>
                <td style={{ fontSize: 13 }}>{v.chofer_nombre || "—"}</td>
                <td style={{ fontSize: 12.5, color: "#475569" }}>
                  {v.destino_direccion || v.destino_comuna || "—"}
                  {v.destino_comuna && v.destino_direccion ? <div style={{ color: "var(--text-muted)" }}>{v.destino_comuna}</div> : null}
                </td>
                <td><EstadoBadge estado={v.estado} /></td>
                <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{fmtFechaHora(v.created_at)}</td>
                <td>
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => onEditar(v)} title="Editar viaje"><Pencil size={13} /></button>
                    {/* (2026-12-10) Punto 14: más de un despacho por guía. */}
                    {v.licitacion_documento_id && (
                      <button className="btn btn-secondary btn-sm" onClick={() => onOtroDespacho?.(v)} title="Agregar otro despacho a esta misma guía (con nota y, si corresponde, «Post Venta»)">
                        <CopyPlus size={13} /> Otro despacho
                      </button>
                    )}
                    {(v.estado === "Asignado" || v.estado === "En ruta") && (
                      <button className="btn btn-secondary btn-sm" onClick={() => onCancelar(v)} style={{ color: "#b91c1c" }}>Cancelar</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ── Tab: Recuperaciones ────────────────────────────────────────────── */
function RecuperacionesTab({ recuperaciones, onRegenerar, onResolver }) {
  if (recuperaciones.length === 0) {
    return <div className="surface"><div className="surface-body" style={{ textAlign: "center", color: "var(--text-muted)", padding: "40px 0" }}>No hay solicitudes de recuperación.</div></div>;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {recuperaciones.map((r) => {
        const resuelta = r.estado === "resuelta";
        return (
          <div key={r.id} className="surface">
            <div className="surface-body" style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div>
                <span style={{ fontSize: 11.5, fontWeight: 700, padding: "2px 10px", borderRadius: 999, background: resuelta ? "#dcfce7" : "#fef3c7", color: resuelta ? "#15803d" : "#b45309" }}>
                  {resuelta ? "Resuelta" : "Pendiente"}
                </span>
                <div style={{ fontWeight: 700, color: "#0f172a", marginTop: 6 }}>
                  {r.nombre || "Chofer"} <span style={{ color: "#94a3b8", fontWeight: 500 }}>· {r.rut_formateado}</span>
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{fmtFechaHora(r.created_at)}</div>
                <div style={{ fontSize: 12.5, color: "#475569", marginTop: 4 }}>
                  {r.contacto_email && <span style={{ marginRight: 12 }}><Mail size={11} /> {r.contacto_email}</span>}
                  {r.contacto_telefono && <span><Phone size={11} /> {r.contacto_telefono}</span>}
                </div>
                {r.mensaje && <div style={{ fontSize: 13, color: "#334155", marginTop: 6, background: "var(--bg)", borderRadius: 8, padding: "8px 12px" }}>{r.mensaje}</div>}
              </div>
              {!resuelta && (
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn-primary btn-sm" onClick={() => onRegenerar(r)}><KeyRound size={13} /> Regenerar clave</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => onResolver(r)}>Marcar resuelta</button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Tab: Estadísticas (mapa de calor de viajes por chofer) ─────────── */
const PERIODOS = [
  { value: 30, label: "30 días" },
  { value: 90, label: "90 días" },
  { value: 180, label: "180 días" },
];
// Escala teal para el calendario (de menos a más viajes en el día).
const ESCALA_CALOR = ["#d6eeef", "#9bdce0", "#5cc6ca", "#2aa7ab", "#16797c"];

function colorCalor(n, max) {
  if (!n) return "#f1f5f9";
  const idx = Math.min(
    ESCALA_CALOR.length - 1,
    Math.max(0, Math.ceil((n / Math.max(max, 1)) * ESCALA_CALOR.length) - 1),
  );
  return ESCALA_CALOR[idx];
}

function hexToRgba(hex, a) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

function fmtDiaCorto(iso) {
  // iso = "YYYY-MM-DD"
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

// Fecha local (no UTC) a "YYYY-MM-DD".
function isoLocal(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function hoyISO() { return isoLocal(new Date()); }
function hoyMenosISO(n) { const d = new Date(); d.setDate(d.getDate() - n); return isoLocal(d); }

function EstadisticasTab({ setToast }) {
  const [desde, setDesde] = useState(() => hoyMenosISO(29));
  const [hasta, setHasta] = useState(() => hoyISO());
  const [data, setData] = useState(null);
  const [cargando, setCargando] = useState(true);

  // Aplica un preset rápido (últimos N días hasta hoy).
  function aplicarPreset(n) {
    setHasta(hoyISO());
    setDesde(hoyMenosISO(n - 1));
  }
  const presetActivo = (n) => hasta === hoyISO() && desde === hoyMenosISO(n - 1);

  useEffect(() => {
    if (!desde || !hasta) return;
    let cancel = false;
    setCargando(true);
    api
      .get(`/choferes/estadisticas?desde=${desde}&hasta=${hasta}`)
      .then((r) => { if (!cancel) setData(r); })
      .catch((e) => { if (!cancel) setToast?.({ type: "error", message: e?.message || "No se pudieron cargar las estadísticas." }); })
      .finally(() => { if (!cancel) setCargando(false); });
    return () => { cancel = true; };
  }, [desde, hasta, setToast]);

  const choferesActivos = useMemo(
    () => (data?.choferes || []).filter((c) => c.total_historico > 0),
    [data],
  );

  if (cargando && !data) {
    return <div className="surface"><div className="surface-body" style={{ padding: "40px 0", textAlign: "center", color: "var(--text-muted)" }}>Cargando estadísticas…</div></div>;
  }
  if (!data) return null;

  const { dias_lista = [], max_por_dia = 0, max_por_estado = 0, totales, rango } = data;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, opacity: cargando ? 0.6 : 1, transition: "opacity .15s" }}>
      {/* Selector de período (presets + rango con calendario) + resumen */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
          Período: <strong style={{ color: "#0f172a" }}>{rango?.desde && fmtDiaCorto(rango.desde)} → {rango?.hasta && fmtDiaCorto(rango.hasta)}</strong>{" · "}
          <strong style={{ color: "var(--primary-dark)" }}>{totales?.total || 0}</strong> viaje{totales?.total === 1 ? "" : "s"} en el período
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 4, background: "var(--bg)", borderRadius: 999, padding: 3 }}>
            {PERIODOS.map((p) => (
              <button key={p.value} type="button" onClick={() => aplicarPreset(p.value)} style={{
                border: "none", cursor: "pointer", fontSize: 12.5, fontWeight: 700, padding: "6px 14px", borderRadius: 999,
                background: presetActivo(p.value) ? "var(--primary)" : "transparent",
                color: presetActivo(p.value) ? "#fff" : "var(--text-muted)",
              }}>{p.label}</button>
            ))}
          </div>
          <div className="filter-field">
            <label className="filter-label">Desde</label>
            <DateFilter value={desde} onChange={(v) => v && setDesde(v)} placeholder="Desde" maxDate={hasta ? new Date(`${hasta}T00:00:00`) : new Date()} />
          </div>
          <div className="filter-field">
            <label className="filter-label">Hasta</label>
            <DateFilter value={hasta} onChange={(v) => v && setHasta(v)} placeholder="Hasta" minDate={desde ? new Date(`${desde}T00:00:00`) : undefined} maxDate={new Date()} />
          </div>
        </div>
      </div>

      {/* KPIs por estado (período) */}
      <div className="stats-row stats-5">
        {ESTADOS_VIAJE.map((e) => (
          <div key={e.value} className="stat-card">
            <div className="stat-label">{e.value}</div>
            <div className="stat-value" style={{ color: e.color }}>{totales?.por_estado?.[e.value] || 0}</div>
            <div className="stat-sub">en el período</div>
          </div>
        ))}
      </div>

      {choferesActivos.length === 0 ? (
        <div className="surface"><div className="surface-body" style={{ padding: "36px 0", textAlign: "center", color: "var(--text-muted)" }}>No hay viajes registrados para mostrar.</div></div>
      ) : (
        <>
          {/* Mapa de calor tipo calendario: choferes × días */}
          <div className="surface">
            <div className="surface-body">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>Mapa de calor · viajes por día</h3>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "var(--text-muted)" }}>
                  Menos
                  <span style={{ width: 13, height: 13, borderRadius: 3, background: "#f1f5f9", border: "1px solid #e2e8f0" }} />
                  {ESCALA_CALOR.map((c) => <span key={c} style={{ width: 13, height: 13, borderRadius: 3, background: c }} />)}
                  Más
                </div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "separate", borderSpacing: 3 }}>
                  <thead>
                    <tr>
                      <th style={{ position: "sticky", left: 0, background: "var(--surface)", zIndex: 1 }} />
                      {dias_lista.map((d, i) => (
                        <th key={d} style={{ fontSize: 9, fontWeight: 600, color: "#94a3b8", height: 22, verticalAlign: "bottom", whiteSpace: "nowrap" }}>
                          {/* etiqueta cada ~5 días para no saturar */}
                          {i % 5 === 0 ? <span style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}>{fmtDiaCorto(d)}</span> : ""}
                        </th>
                      ))}
                      <th style={{ fontSize: 10.5, fontWeight: 700, color: "var(--text-muted)", paddingLeft: 8 }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {choferesActivos.map((c) => (
                      <tr key={c.chofer_id}>
                        <td style={{ position: "sticky", left: 0, background: "var(--surface)", zIndex: 1, paddingRight: 10, fontSize: 12.5, fontWeight: 600, color: "#0f172a", whiteSpace: "nowrap", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis" }} title={c.nombre}>
                          {c.nombre}
                        </td>
                        {dias_lista.map((d) => {
                          const n = c.por_dia?.[d] || 0;
                          return (
                            <td key={d} title={`${c.nombre} · ${fmtDiaCorto(d)}: ${n} viaje${n === 1 ? "" : "s"}`}
                              style={{ width: 15, height: 15, borderRadius: 3, background: colorCalor(n, max_por_dia), cursor: "default" }} />
                          );
                        })}
                        <td style={{ paddingLeft: 8, fontSize: 12.5, fontWeight: 800, color: "var(--primary-dark)", textAlign: "right" }}>{c.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Matriz choferes × estado */}
          <div className="surface">
            <div className="surface-body">
              <h3 style={{ margin: "0 0 12px", fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>Viajes por estado y chofer</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left" }}>Chofer</th>
                      {ESTADOS_VIAJE.map((e) => <th key={e.value} style={{ textAlign: "center" }}>{e.value}</th>)}
                      <th style={{ textAlign: "right" }}>Total</th>
                      <th style={{ textAlign: "right" }}>Histórico</th>
                      <th style={{ textAlign: "left" }}>Último viaje</th>
                    </tr>
                  </thead>
                  <tbody>
                    {choferesActivos.map((c) => (
                      <tr key={c.chofer_id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "#0f172a" }}>{c.nombre}</div>
                          <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{c.rut_formateado}{c.patente ? ` · ${c.patente}` : ""}</div>
                        </td>
                        {ESTADOS_VIAJE.map((e) => {
                          const n = c.por_estado?.[e.value] || 0;
                          const ratio = max_por_estado ? n / max_por_estado : 0;
                          return (
                            <td key={e.value} style={{ textAlign: "center", padding: 4 }}>
                              <span style={{
                                display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 30, height: 26, padding: "0 8px", borderRadius: 7,
                                fontSize: 12.5, fontWeight: 800,
                                color: n ? e.color : "#cbd5e1",
                                background: n ? hexToRgba(e.color, 0.12 + 0.5 * ratio) : "transparent",
                              }}>{n}</span>
                            </td>
                          );
                        })}
                        <td style={{ textAlign: "right", fontWeight: 800, color: "var(--primary-dark)" }}>{c.total}</td>
                        <td style={{ textAlign: "right", fontSize: 12.5, color: "var(--text-muted)" }}>{c.total_historico}</td>
                        <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{fmtFechaHora(c.ultimo_viaje_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ── Modal: crear / editar chofer ───────────────────────────────────── */
function ModalChofer({ chofer, onCerrar, onGuardado, onError }) {
  const editando = !!chofer?.id;
  const [nombre, setNombre] = useState(chofer?.nombre || "");
  const [rut, setRut] = useState(chofer?.rut_formateado || "");
  const [telefono, setTelefono] = useState(chofer?.telefono || "");
  const [email, setEmail] = useState(chofer?.email || "");
  const [patente, setPatente] = useState(chofer?.patente || "");
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    setGuardando(true);
    try {
      const body = { nombre, telefono, email, patente };
      if (editando) {
        await api.put(`/choferes/${chofer.id}`, body);
      } else {
        await api.post("/choferes", { ...body, rut });
      }
      onGuardado();
    } catch (e) {
      onError(e?.message || "No se pudo guardar el chofer.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <ModalShell titulo={editando ? "Editar chofer" : "Nuevo chofer"} onCerrar={onCerrar} ancho={460}>
      <Campo label="Nombre *"><input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre del chofer" /></Campo>
      <Campo label="RUT *"><input className="input" value={rut} onChange={(e) => setRut(e.target.value)} placeholder="12.345.678-9" disabled={editando} /></Campo>
      <div style={{ display: "flex", gap: 10 }}>
        <Campo label="Teléfono" flex><input className="input" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="+56 9 ..." /></Campo>
        <Campo label="Patente" flex><input className="input" value={patente} onChange={(e) => setPatente(e.target.value)} placeholder="ABCD12" /></Campo>
      </div>
      <Campo label="Correo (para enviar la clave)"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="chofer@correo.cl" /></Campo>
      <FooterModal onCerrar={onCerrar}>
        <button className="btn btn-primary" onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
      </FooterModal>
    </ModalShell>
  );
}

/* ── Modal: habilitar / regenerar clave ─────────────────────────────── */
function ModalClave({ chofer, modo, recuperacionId, onCerrar, onListo, onError }) {
  const [password, setPassword] = useState(generarClave());
  const [vigencia, setVigencia] = useState("indefinido");
  const [verClave, setVerClave] = useState(true);
  const [reenviar, setReenviar] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const esHabilitar = modo === "habilitar";

  async function guardar() {
    if ((password || "").length < 6) { onError("La clave debe tener al menos 6 caracteres."); return; }
    setGuardando(true);
    try {
      if (esHabilitar) {
        const r = await api.post("/choferes/accesos/habilitar", { chofer_id: chofer.id, password, vigencia });
        onListo(r?.correo_enviado ? `Acceso habilitado. Correo enviado a ${r.correo_destino}.` : "Acceso habilitado (sin correo: el chofer no tiene email válido).");
      } else {
        const r = await api.post("/choferes/accesos/regenerar-clave", {
          chofer_id: chofer.id, rut: chofer.rut, password, reenviar_correo: reenviar, recuperacion_id: recuperacionId,
        });
        onListo(r?.correo_enviado ? `Clave regenerada. Correo enviado a ${r.correo_destino}.` : "Clave regenerada.");
      }
    } catch (e) {
      onError(e?.message || "No se pudo completar la operación.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <ModalShell titulo={esHabilitar ? "Habilitar acceso" : "Regenerar clave"} onCerrar={onCerrar} ancho={440}>
      <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 14px" }}>
        {esHabilitar ? "Se generará una clave temporal para " : "Nueva clave temporal para "}
        <strong>{chofer.nombre}</strong>{chofer.rut_formateado ? ` (${chofer.rut_formateado})` : ""}. El chofer deberá cambiarla al ingresar.
      </p>
      <Campo label="Clave temporal">
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ position: "relative", flex: 1 }}>
            <input className="input" type={verClave ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 64 }} />
            <div style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", display: "flex", gap: 2 }}>
              <button type="button" onClick={() => setVerClave((v) => !v)} style={iconBtn} title={verClave ? "Ocultar" : "Ver"}>{verClave ? <EyeOff size={15} /> : <Eye size={15} />}</button>
              <button type="button" onClick={() => navigator.clipboard?.writeText(password)} style={iconBtn} title="Copiar"><Copy size={15} /></button>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPassword(generarClave())} title="Generar otra"><RefreshCw size={14} /></button>
        </div>
      </Campo>
      {esHabilitar && (
        <Campo label="Vigencia del acceso">
          {/* (2026-12-10) Sin <select> nativo: listbox de la plataforma. */}
          <DropdownSelect value={vigencia} onChange={setVigencia} options={VIGENCIAS} style={{ width: "100%" }} />
        </Campo>
      )}
      {!esHabilitar && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#475569", cursor: "pointer", marginTop: 4 }}>
          <input type="checkbox" checked={reenviar} onChange={(e) => setReenviar(e.target.checked)} /> Reenviar la clave por correo
        </label>
      )}
      <FooterModal onCerrar={onCerrar}>
        <button className="btn btn-primary" onClick={guardar} disabled={guardando}>{guardando ? "Procesando…" : esHabilitar ? "Habilitar y enviar" : "Regenerar"}</button>
      </FooterModal>
    </ModalShell>
  );
}

/* (2026-12-10) El campo de dirección con autocompletado de Google pasó a
   components/AutocompleteDireccion.jsx (también lo usan los proveedores). */

/* (2026-12-10) Etiquetas «Post Venta» y de despacho adicional. */
function MarcaPostVenta() {
  return <span className="ruta-chofer-postventa" title="Despacho marcado «Post Venta»">Post Venta</span>;
}

/* ── Modal: asignar / editar viaje ──────────────────────────────────── */
function ModalViaje({ choferes, guiaInicial, viaje, tipoInicial, choferInicial, rutaFecha, onCerrar, onGuardado, onError }) {
  const editando = !!viaje;
  const fijarGuia = !editando && !!guiaInicial; // "Asignar chofer" a un despacho pendiente
  // En edición, un viaje vinculado a guía tiene numero_amso (no se cambia el vínculo).
  const esLibre = editando ? !viaje.numero_amso : false;

  const [choferId, setChoferId] = useState(viaje?.chofer_id || choferInicial || "");
  // Solo para creación: 'guia' | 'libre' | 'retiro' (2026-12-08: retiro a demanda).
  const [tipo, setTipo] = useState(tipoInicial === "retiro" ? "retiro" : "guia");
  const esRetiroViaje = editando ? viaje?.tipo === "retiro" : tipo === "retiro";
  const [fechaRetiro, setFechaRetiro] = useState(rutaFecha || (viaje?.programado_para ? String(viaje.programado_para).slice(0, 10) : ""));
  const [guias, setGuias] = useState([]);
  const [docId, setDocId] = useState(guiaInicial?.documento_id || "");
  const [busca, setBusca] = useState("");
  const [titulo, setTitulo] = useState(viaje?.titulo || "");
  const [direccion, setDireccion] = useState(viaje?.destino_direccion || "");
  const [comuna, setComuna] = useState(viaje?.destino_comuna || "");
  const [lat, setLat] = useState(viaje?.destino_lat ?? null);
  const [lng, setLng] = useState(viaje?.destino_lng ?? null);
  const [receptor, setReceptor] = useState(viaje?.receptor_nombre || "");
  const [bultos, setBultos] = useState(viaje?.bultos ?? "");
  const [detalleCarga, setDetalleCarga] = useState(viaje?.detalle_carga || "");
  const [notas, setNotas] = useState(viaje?.notas || guiaInicial?.nota || "");
  const [guardando, setGuardando] = useState(false);
  // (2026-12-10) Punto 14: «Post Venta» al despachar una guía (también un
  // segundo despacho de la misma guía). Un adicional pedido desde Postventa
  // ya viene marcado.
  const esAdicional = !editando && !!guiaInicial?.adicional_id;
  const otroDespacho = !editando && !!guiaInicial?.otro;
  const [postVenta, setPostVenta] = useState(editando ? viaje?.post_venta === true : !!guiaInicial?.post_venta);
  // (2026-12-10) Punto 10: proveedor en el viaje libre y el retiro.
  const [proveedores, setProveedores] = useState(null); // null = sin cargar
  const [proveedorId, setProveedorId] = useState(viaje?.proveedor_id ? String(viaje.proveedor_id) : "");
  const [buscaProv, setBuscaProv] = useState("");
  const [dirProv, setDirProv] = useState("");
  // (2026-12-17) Pedido de Ariel: «cuando se genera un nuevo retiro, se debe
  // permitir asignar a uno de los pedidos que se crea en consolidado de compra».
  // El pedido de compra es el cierre numerado (Pedido N° X) de Gestión de compras.
  // (2026-12-18) «debe permitir asignar más de 1 pedido» y «el pedido se debe
  // seleccionar después que se selecciona el proveedor»: una lista de números,
  // y solo se ofrecen los pedidos del proveedor elegido.
  const [pedidosCompra, setPedidosCompra] = useState(null); // null = sin cargar
  const [pedidoNumeros, setPedidoNumeros] = useState(() => pedidosDeRetiro(viaje).map(String));

  useEffect(() => {
    if (!esRetiroViaje || pedidosCompra) return;
    api.get("/choferes/pedidos-compra")
      .then((r) => setPedidosCompra({ listo: r?.listo !== false, mensaje: r?.mensaje || "", pedidos: Array.isArray(r?.pedidos) ? r.pedidos : [] }))
      .catch((e) => setPedidosCompra({ listo: false, mensaje: e?.message || "No se pudieron cargar los pedidos de compra.", pedidos: [] }));
  }, [esRetiroViaje, pedidosCompra]);

  useEffect(() => {
    if (editando || fijarGuia) return; // no hace falta el listado de guías
    api.get("/choferes/guias-disponibles").then((g) => setGuias(Array.isArray(g) ? g : [])).catch(() => {});
  }, [editando, fijarGuia]);

  const usaProveedor = editando ? esLibre : !fijarGuia && (tipo === "libre" || tipo === "retiro");
  useEffect(() => {
    if (!usaProveedor || proveedores) return;
    api.get("/choferes/proveedores").then((r) => setProveedores(Array.isArray(r) ? r : [])).catch(() => setProveedores([]));
  }, [usaProveedor, proveedores]);

  const proveedor = useMemo(() => (proveedores || []).find((p) => String(p.id) === String(proveedorId)) || null, [proveedores, proveedorId]);
  const opcionesProv = useMemo(() => {
    const t = buscaProv.trim().toLowerCase();
    const lista = (proveedores || []).filter((p) => !t || `${p.razon_social} ${p.rut || ""} ${(p.direcciones || []).map((d) => `${d.direccion} ${d.comuna}`).join(" ")}`.toLowerCase().includes(t));
    if (proveedor && !lista.includes(proveedor)) lista.unshift(proveedor);
    return [
      { value: "", label: "Sin proveedor" },
      ...lista.slice(0, 200).map((p) => ({
        value: String(p.id),
        label: p.razon_social,
        detalle: (p.direcciones || []).length > 1 ? `${p.direcciones.length} direcciones` : (p.direcciones || [])[0]?.direccion || "Sin dirección registrada",
      })),
    ];
  }, [proveedores, buscaProv, proveedor]);
  const textoDirProv = (d) => [d?.direccion, d?.comuna && !String(d.direccion || "").toLowerCase().includes(String(d.comuna).toLowerCase()) ? d.comuna : null].filter(Boolean).join(", ");

  // Al elegir la dirección del proveedor, pasa a ser el destino del viaje.
  function usarDireccionProveedor(d) {
    if (!d) return;
    setDireccion(d.direccion || "");
    setComuna(d.comuna || "");
    setLat(d.lat ?? null);
    setLng(d.lng ?? null);
  }
  function elegirProveedor(id) {
    setProveedorId(id);
    // (2026-12-18) Los pedidos son del proveedor: al cambiarlo, se van los que no son suyos.
    setPedidoNumeros((antes) => antes.filter((n) => (pedidosCompra?.pedidos || []).some((p) => String(p.numero) === n && String(p.proveedor_id || "") === String(id || ""))));
    const p = (proveedores || []).find((x) => String(x.id) === String(id));
    const ds = p?.direcciones || [];
    if (!ds.length) { setDirProv(""); return; }
    const i = Math.max(0, ds.findIndex((d) => d.principal));
    setDirProv(String(i));
    usarDireccionProveedor(ds[i]);
  }

  // (2026-12-17) Pedidos de compra del retiro. (2026-12-18) Varios, y los del
  // proveedor elegido; el título queda libre y, vacío, lo arma el servidor.
  const pedidosElegidos = useMemo(
    () => pedidoNumeros.map((n) => (pedidosCompra?.pedidos || []).find((p) => String(p.numero) === n) || { numero: Number(n), ausente: true, productos: [], cotizaciones: [], retiros: [], unidades: 0 }),
    [pedidosCompra, pedidoNumeros],
  );
  const pedidosDelProveedor = useMemo(
    () => (pedidosCompra?.pedidos || []).filter((p) => String(p.proveedor_id || "") === String(proveedorId || "")),
    [pedidosCompra, proveedorId],
  );
  const opcionesPedido = useMemo(() => {
    const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
    const opciones = pedidosDelProveedor.slice(0, 200).map((p) => {
      const otros = (p.retiros || []).filter((r) => r.id !== viaje?.id).length;
      const cots = p.cotizaciones || [];
      return {
        value: String(p.numero),
        label: `Pedido N° ${p.numero}`,
        detalle: `${plural((p.productos || []).length, "producto", "productos")} · ${plural(p.unidades || 0, "unidad", "unidades")}${cots.length ? ` · cotizaciones ${cots.slice(0, 4).map((c) => `#${c}`).join(", ")}${cots.length > 4 ? "…" : ""}` : ""}${otros ? ` · ya tiene ${otros === 1 ? "un retiro" : `${otros} retiros`}` : ""}`,
      };
    });
    // Un pedido ya asignado se conserva aunque se haya deshecho en Gestión de compras o sea de otro proveedor.
    const fuera = pedidosElegidos.filter((p) => !pedidosDelProveedor.includes(p)).map((p) => ({
      value: String(p.numero),
      label: `Pedido N° ${p.numero}`,
      detalle: p.ausente ? "Ya no figura entre los pedidos gestionados" : `De ${p.proveedor_nombre || "otro proveedor"}`,
    }));
    return [...fuera, ...opciones];
  }, [pedidosDelProveedor, pedidosElegidos, viaje]);
  const textoSinPedidos = pedidosCompra === null ? "Cargando pedidos…"
    : pedidosCompra.listo === false ? "No disponible"
      : opcionesPedido.length ? "Elige uno o más pedidos…"
        : proveedorId ? "Este proveedor no tiene pedidos" : "Elige primero el proveedor";

  const guiasFiltradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    if (!t) return guias;
    return guias.filter((g) => `${g.numero_amso || ""} ${g.numero_guia || ""} ${g.cliente_nombre || ""} ${g.comuna || ""}`.toLowerCase().includes(t));
  }, [guias, busca]);

  const numeroAmso = editando ? viaje.numero_amso : null;
  const mostrarTitulo = editando || (!fijarGuia && (tipo === "libre" || tipo === "retiro"));
  const mostrarEntrega = editando || fijarGuia || (!fijarGuia && (tipo === "libre" || tipo === "retiro"));

  async function guardar() {
    if (!choferId) { onError("Selecciona un chofer."); return; }
    setGuardando(true);
    try {
      if (editando) {
        if (esLibre && !titulo.trim() && !direccion.trim()) {
          onError("Indica un título o dirección de destino."); setGuardando(false); return;
        }
        await api.put(`/choferes/viajes/${viaje.id}`, {
          chofer_id: choferId,
          titulo: titulo.trim() || null,
          destino_direccion: direccion.trim() || null,
          destino_comuna: comuna.trim() || null,
          destino_lat: lat,
          destino_lng: lng,
          receptor_nombre: receptor.trim() || null,
          bultos: bultos !== "" ? Number(bultos) : null,
          detalle_carga: detalleCarga.trim() || null,
          notas: notas.trim() || null,
          // (2026-12-10) Proveedor (viaje libre / retiro) y «Post Venta» (despacho con guía).
          ...(esLibre ? { proveedor_id: proveedorId ? Number(proveedorId) : null } : {}),
          // (2026-12-17) Pedido de compra del retiro (se puede cambiar o quitar).
          ...(esRetiroViaje ? { pedido_compra_numeros: pedidoNumeros.map(Number) } : {}),
          ...(viaje.licitacion_documento_id ? { post_venta: postVenta } : {}),
        });
      } else {
        if (!fijarGuia && tipo === "guia" && !docId) { onError("Selecciona una guía interna."); setGuardando(false); return; }
        const conPedido = tipo === "retiro" && pedidoNumeros.length > 0;
        if (!fijarGuia && (tipo === "libre" || tipo === "retiro") && !titulo.trim() && !direccion.trim() && !proveedorId && !conPedido) { onError(tipo === "retiro" ? "Indica qué se retira, el pedido de compra, el proveedor o la dirección donde se retira." : "Indica un título o dirección de destino."); setGuardando(false); return; }
        const conGuia = fijarGuia || tipo === "guia";
        await api.post("/choferes/viajes", {
          chofer_id: choferId,
          tipo: !fijarGuia && tipo === "retiro" ? "retiro" : "despacho",
          programado_para: !fijarGuia && tipo === "retiro" && fechaRetiro ? `${fechaRetiro}T12:00:00-03:00` : null,
          ruta_fecha: rutaFecha || (!fijarGuia && tipo === "retiro" && fechaRetiro ? fechaRetiro : null),
          // (2026-12-10) Un adicional (Post Venta pedido desde Postventa) se asigna por su id: el servidor pone su guía, su nota y la marca.
          ...(esAdicional ? { despacho_adicional_id: guiaInicial.adicional_id } : {}),
          ...(conGuia ? { post_venta: postVenta } : {}),
          ...(!conGuia && proveedorId ? { proveedor_id: Number(proveedorId) } : {}),
          ...(!fijarGuia && conPedido ? { pedido_compra_numeros: pedidoNumeros.map(Number) } : {}),
          licitacion_documento_id: esAdicional ? null : fijarGuia ? guiaInicial.documento_id : tipo === "guia" ? docId : null,
          titulo: titulo.trim() || null,
          destino_direccion: direccion.trim() || null,
          destino_comuna: comuna.trim() || null,
          destino_lat: lat,
          destino_lng: lng,
          receptor_nombre: receptor.trim() || null,
          bultos: bultos !== "" ? Number(bultos) : null,
          detalle_carga: detalleCarga.trim() || null,
          notas: notas.trim() || null,
        });
      }
      onGuardado();
    } catch (e) {
      onError(e?.message || (editando ? "No se pudo guardar el viaje." : "No se pudo crear el viaje."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <ModalShell titulo={editando ? (esRetiroViaje ? "Editar retiro" : "Editar viaje") : otroDespacho ? "Otro despacho de la misma guía" : fijarGuia ? "Asignar chofer al despacho" : tipo === "retiro" ? "Nuevo retiro" : "Asignar viaje"} onCerrar={onCerrar} ancho={560}>
      {fijarGuia && (
        <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", marginBottom: 14, background: "#fffbeb" }}>
          <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em", color: "#b45309", marginBottom: 4 }}>{otroDespacho ? "Guía de despacho" : "Despacho a asignar"}</div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontWeight: 800, color: "var(--primary-dark)", fontSize: 15 }}>{guiaInicial.numero_amso || guiaInicial.numero_guia || `Doc ${guiaInicial.documento_id}`}</span>
            {esAdicional && guiaInicial.post_venta && <MarcaPostVenta />}
          </div>
          <div style={{ fontSize: 12.5, color: "#475569" }}>{guiaInicial.cliente_nombre || "—"}{guiaInicial.comuna ? ` · ${guiaInicial.comuna}` : ""}</div>
          {esAdicional && guiaInicial.postventa_solicitud_id && <div style={{ fontSize: 12, color: "#9d174d", fontWeight: 700 }}>Pedido desde la solicitud de postventa N° {guiaInicial.postventa_solicitud_id}</div>}
          {otroDespacho && <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>Se agrega un despacho más a esta guía (re-envío, faltante, cambio…). Los anteriores no cambian.</div>}
        </div>
      )}
      {editando && numeroAmso && (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 12, fontSize: 12.5, color: "#475569" }}>
          Despacho <span style={{ fontWeight: 800, color: "var(--primary-dark)" }}>{numeroAmso}</span>
        </div>
      )}

      <Campo label="Chofer *">
        <DropdownSelect
          value={choferId}
          onChange={setChoferId}
          placeholder="Selecciona un chofer…"
          options={choferes.map((c) => ({ value: c.id, label: `${c.nombre} — ${c.rut_formateado}` }))}
        />
      </Campo>

      {!editando && !fijarGuia && (
        <div style={{ display: "flex", gap: 8, margin: "4px 0 12px" }}>
          {[{ id: "guia", label: "Vincular guía interna" }, { id: "libre", label: "Viaje libre" }, { id: "retiro", label: "Retiro" }].map((op) => (
            <button key={op.id} type="button" onClick={() => setTipo(op.id)} style={{
              flex: 1, padding: "9px 12px", borderRadius: 8, cursor: "pointer", fontWeight: 700, fontSize: 13,
              border: `1.5px solid ${tipo === op.id ? "var(--primary)" : "var(--border)"}`,
              background: tipo === op.id ? "var(--primary-light)" : "#fff",
              color: tipo === op.id ? "var(--primary-dark)" : "var(--text-muted)",
            }}>{op.label}</button>
          ))}
        </div>
      )}

      {!editando && !fijarGuia && tipo === "guia" && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px", marginBottom: 8 }}>
            <Search size={15} style={{ color: "#94a3b8" }} />
            <input placeholder="Buscar por N° AMSO, cliente o comuna…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ border: "none", outline: "none", background: "transparent", flex: 1, fontSize: 14 }} />
          </div>
          <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
            {guiasFiltradas.length === 0 ? (
              <div style={{ padding: 16, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>No hay guías internas disponibles para asignar.</div>
            ) : guiasFiltradas.map((g) => {
              const sel = String(docId) === String(g.documento_id);
              return (
                <button key={g.documento_id} type="button" onClick={() => setDocId(g.documento_id)} style={{
                  display: "flex", justifyContent: "space-between", width: "100%", textAlign: "left", gap: 8,
                  padding: "10px 12px", border: "none", borderBottom: "1px solid var(--border)", cursor: "pointer",
                  background: sel ? "var(--primary-light)" : "#fff",
                }}>
                  <div>
                    <div style={{ fontWeight: 700, color: "var(--primary-dark)" }}>{g.numero_amso || g.numero_guia || `Doc ${g.documento_id}`}</div>
                    <div style={{ fontSize: 12, color: "#475569" }}>{g.cliente_nombre || "—"}{g.comuna ? ` · ${g.comuna}` : ""}</div>
                    {/* (2026-12-10) Una guía puede tener más de un despacho. */}
                    {g.despachos_en_curso > 0 && <div style={{ fontSize: 11.5, color: "#b45309", fontWeight: 700 }}>Ya tiene {g.despachos_en_curso} despacho{g.despachos_en_curso === 1 ? "" : "s"} en curso: este será otro</div>}
                  </div>
                  {sel && <span style={{ color: "var(--primary)", fontWeight: 700, fontSize: 12 }}>✓ Seleccionada</span>}
                </button>
              );
            })}
          </div>
        </>
      )}

      {mostrarTitulo && (
        <Campo label={esRetiroViaje ? "Qué se retira" : "Título del viaje"}><input className="input" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={esRetiroViaje ? (pedidoNumeros.length && !editando ? `Vacío queda «Retiro · ${textoPedidosCompra(pedidoNumeros)}${proveedor ? ` · ${proveedor.razon_social}` : ""}»` : "Ej: Devolución de equipo en Clínica Dental Sur") : "Ej: Entrega de muestras"} /></Campo>
      )}
      {!editando && !fijarGuia && tipo === "retiro" && (
        <Campo label="Día del retiro (opcional)">
          <DateFilter value={fechaRetiro} onChange={setFechaRetiro} placeholder="Cuándo" minDate={new Date(`${hoyChile()}T00:00:00`)} />
        </Campo>
      )}

      {/* (2026-12-10) Punto 10: el proveedor del viaje libre o del retiro; su
          dirección (la elegida, si tiene varias) pasa a ser el destino. */}
      {usaProveedor && (
        <div className="despachos-extra-proveedor">
          <Campo label="Proveedor (opcional)">
            <div className="despachos-extra-fila">
              <input className="input" style={{ flex: "1 1 140px", minWidth: 120 }} value={buscaProv} onChange={(e) => setBuscaProv(e.target.value)} placeholder="Buscar proveedor…" />
              <div style={{ flex: "2 1 220px", minWidth: 200 }}>
                <DropdownSelect
                  value={proveedorId}
                  onChange={elegirProveedor}
                  placeholder={proveedores === null ? "Cargando proveedores…" : "Elige un proveedor…"}
                  disabled={proveedores === null}
                  minWidth={260}
                  style={{ width: "100%" }}
                  options={opcionesProv}
                />
              </div>
            </div>
          </Campo>
          {proveedor && (proveedor.direcciones || []).length > 1 && (
            <Campo label="Dirección del proveedor">
              <DropdownSelect
                value={dirProv}
                onChange={(i) => { setDirProv(i); usarDireccionProveedor(proveedor.direcciones[Number(i)]); }}
                placeholder="Elige la dirección…"
                minWidth={260}
                style={{ width: "100%" }}
                options={proveedor.direcciones.map((d, i) => ({ value: String(i), label: d.etiqueta || (d.principal ? "Principal" : `Dirección ${i + 1}`), detalle: textoDirProv(d) }))}
              />
            </Campo>
          )}
          {proveedor && !(proveedor.direcciones || []).length && (
            <div style={{ fontSize: 12, color: "#b45309" }}>Este proveedor no tiene dirección registrada: escríbela abajo o agrégala en Proveedores.</div>
          )}
          {proveedor && (proveedor.direcciones || []).length > 0 && (
            <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>La dirección del proveedor queda como destino; puedes ajustarla abajo.</div>
          )}
        </div>
      )}

      {/* (2026-12-17) El retiro puede ir a buscar pedidos de compra: los cierres
          numerados («Pedido Gestionado») del Consolidado de Gestión de compras.
          (2026-12-18) Más de uno, y se eligen después del proveedor: por eso
          van debajo de él y solo se ofrecen los suyos. */}
      {esRetiroViaje && !fijarGuia && (
        <div className="despachos-extra-proveedor">
          <Campo label="Pedidos de compra del proveedor (opcional)">
            <MultiSelect
              value={pedidoNumeros}
              onChange={(vals) => setPedidoNumeros(vals.map(String).sort((a, b) => Number(a) - Number(b)))}
              options={opcionesPedido}
              placeholder={textoSinPedidos}
              resumen={() => (pedidoNumeros.length ? textoPedidosCompra(pedidoNumeros) : textoSinPedidos)}
              disabled={pedidosCompra === null || !opcionesPedido.length}
              minWidth={260}
              style={{ width: "100%" }}
            />
          </Campo>
          {pedidosCompra && pedidosCompra.listo === false && (
            <div style={{ fontSize: 12, color: "#b45309" }}>{pedidosCompra.mensaje || "Los pedidos de compra no están disponibles."}</div>
          )}
          {pedidosCompra?.listo && !opcionesPedido.length && (
            <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
              {proveedorId
                ? `${proveedor?.razon_social || "Este proveedor"} no tiene pedidos: aparecen al marcar «Pedido Gestionado» en el Consolidado de Gestión de compras.`
                : "Elige arriba el proveedor y acá aparecen sus pedidos de compra."}
            </div>
          )}
          {pedidosElegidos.length > 0 && (
            <div className="despachos-pedidos-compra">
              {pedidosElegidos.length > 1 && (
                <div className="despachos-pedidos-compra-total">
                  {pedidosElegidos.length} pedidos · {pedidosElegidos.reduce((a, p) => a + (p.productos || []).length, 0)} productos · {pedidosElegidos.reduce((a, p) => a + (Number(p.unidades) || 0), 0)} unidades
                </div>
              )}
              <div className="despachos-pedidos-compra-lista">
                {pedidosElegidos.map((p) => {
                  const otros = (p.retiros || []).filter((r) => r.id !== viaje?.id);
                  return (
                    <div key={p.numero} className="despachos-pedido-compra">
                      <div className="despachos-pedido-compra-cab">
                        <b>Pedido N° {p.numero}</b>
                        {p.ausente
                          ? <span>Ya no figura entre los pedidos gestionados</span>
                          : <span>{(p.productos || []).length} producto{(p.productos || []).length === 1 ? "" : "s"} · {p.unidades || 0} unidad{p.unidades === 1 ? "" : "es"}</span>}
                        {(p.cotizaciones || []).length > 0 && <span>Cotizaciones {p.cotizaciones.slice(0, 6).map((c) => `#${c}`).join(", ")}{p.cotizaciones.length > 6 ? ` y ${p.cotizaciones.length - 6} más` : ""}</span>}
                        <button type="button" className="despachos-pedido-compra-quitar" onClick={() => setPedidoNumeros((antes) => antes.filter((n) => n !== String(p.numero)))} title={`Quitar el pedido N° ${p.numero} de este retiro`}>Quitar</button>
                      </div>
                      {(p.productos || []).length > 0 && (
                        <ul>
                          {p.productos.map((x, i) => (
                            <li key={`${x.sku}-${i}`}><b>{x.cantidad > 0 ? `${x.cantidad} ×` : "—"}</b> <span>{x.producto || "Sin nombre"}{x.sku ? ` (${x.sku})` : ""}</span></li>
                          ))}
                        </ul>
                      )}
                      {otros.length > 0 && (
                        <div style={{ fontSize: 12, color: "#b45309", fontWeight: 700 }}>
                          Este pedido ya tiene {otros.length === 1 ? "un retiro" : `${otros.length} retiros`}: {otros.map((r) => `${r.chofer_nombre || "sin chofer"} (${r.estado})`).join(", ")}. Este será otro.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Estos productos los ve el chofer en su portal y salen en el PDF de la ruta.</div>
            </div>
          )}
        </div>
      )}

      {mostrarEntrega && (
        <>
          <Campo label={esRetiroViaje ? "Dirección donde se retira" : fijarGuia || numeroAmso ? "Dirección de entrega (opcional)" : "Dirección de destino"}>
            <AutocompleteDireccion
              value={direccion}
              placeholder="Busca la dirección en Google Maps…"
              onChange={(v) => { setDireccion(v); setLat(null); setLng(null); }}
              onPlace={({ direccion: d, comuna: cm, lat: la, lng: ln }) => {
                setDireccion(d);
                if (cm) setComuna(cm);
                setLat(la);
                setLng(ln);
              }}
            />
            {lat != null && lng != null && (
              <div style={{ fontSize: 11, color: "#15803d", marginTop: 4 }}>
                ✓ Ubicación exacta capturada (el chofer podrá navegar directo).
              </div>
            )}
          </Campo>
          <div style={{ display: "flex", gap: 10 }}>
            <Campo label="Comuna" flex><input className="input" value={comuna} onChange={(e) => setComuna(e.target.value)} /></Campo>
            <Campo label="Receptor" flex><input className="input" value={receptor} onChange={(e) => setReceptor(e.target.value)} /></Campo>
          </div>
        </>
      )}

      {/* Carga a entregar */}
      <div style={{ borderTop: "1px dashed var(--border)", margin: "4px 0 14px", paddingTop: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em", color: "var(--primary-dark)", marginBottom: 10 }}>
          <Package size={14} /> {esRetiroViaje ? "Carga a retirar" : "Carga a entregar"}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ width: 130 }}>
            <Campo label="N° de cajas"><input className="input" type="number" min="0" value={bultos} onChange={(e) => setBultos(e.target.value)} placeholder="Ej: 3" /></Campo>
          </div>
          <Campo label="Detalle (qué se entrega)" flex>
            <input className="input" value={detalleCarga} onChange={(e) => setDetalleCarga(e.target.value)} placeholder="Ej: cajas de insumos dentales, equipo, etc." />
          </Campo>
        </div>
        <Campo label="Nota (opcional: la ve el chofer y sale en la ruta)"><textarea className="input" rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} style={{ resize: "vertical" }} /></Campo>
        {/* (2026-12-10) Punto 14: casilla «Post Venta» en los despachos con guía. */}
        {(editando ? !!viaje.licitacion_documento_id : fijarGuia || tipo === "guia") && (
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "#475569", cursor: esAdicional ? "default" : "pointer" }} title={esAdicional ? "Viene marcado desde Postventa" : "Márcalo si es un re-envío, cambio o faltante de una venta ya despachada"}>
            <input type="checkbox" checked={postVenta} disabled={esAdicional} onChange={(e) => setPostVenta(e.target.checked)} /> Post Venta
          </label>
        )}
      </div>

      <FooterModal onCerrar={onCerrar}>
        <button className="btn btn-primary" onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando…" : editando ? "Guardar cambios" : tipo === "retiro" && !fijarGuia ? "Crear retiro" : "Asignar viaje"}
        </button>
      </FooterModal>
    </ModalShell>
  );
}

/* ── Helpers UI de modal ────────────────────────────────────────────── */
const iconBtn = { background: "transparent", border: "none", cursor: "pointer", color: "#94a3b8", padding: 4, display: "inline-flex" };

function Campo({ label, children, flex }) {
  return (
    <div className="field" style={{ marginBottom: 12, flex: flex ? 1 : undefined }}>
      <label className="field-label" style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>{label}</label>
      {children}
    </div>
  );
}

function ModalShell({ titulo, children, onCerrar, ancho = 480 }) {
  return createPortal(
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", backdropFilter: "blur(2px)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div style={{ background: "#fff", borderRadius: 14, width: ancho, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 24px 60px rgba(15,23,42,.35)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "#0f172a" }}>{titulo}</h3>
          <button type="button" onClick={onCerrar} style={{ ...iconBtn, color: "var(--text-muted)" }}><X size={18} /></button>
        </div>
        <div style={{ padding: 18 }}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

function FooterModal({ children, onCerrar }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
      <button type="button" className="btn btn-secondary" onClick={onCerrar}>Cancelar</button>
      {children}
    </div>
  );
}
