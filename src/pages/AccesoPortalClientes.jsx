import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  KeyRound,
  Search,
  Plus,
  RefreshCw,
  Power,
  CheckCircle2,
  Clock,
  Mail,
  Phone,
  X,
  ShieldCheck,
  ShieldOff,
  Inbox,
  UserPlus,
  Eye,
  EyeOff,
  Copy,
  Building2,
  AlertTriangle,
  Globe,
  Pencil,
  Trash2,
  Zap,
  LayoutGrid,
  Send,
} from "lucide-react";
import { api } from "../lib/api";
import Toast from "../components/Toast";
import ConfirmModal from "../components/ConfirmModal";
import DropdownSelect from "../components/ui/DropdownSelect";
import SolicitudesAccesoPortal from "../components/SolicitudesAccesoPortal";
import { REGIONES_CHILE } from "../constants/regiones";
import { rutVisual as formatoRut } from "../lib/solicitudAccesoPortal";

const TEAL = "#28aeb1"; // primary de la plataforma (var --primary)
const TEAL_DARK = "#1e9295"; // var --primary-dark (acentos/textos sobre fondo claro)

// Genera una contraseña temporal legible (evita caracteres ambiguos).
function generarClave() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const min = "abcdefghijkmnpqrstuvwxyz";
  const num = "23456789";
  const pick = (set, n) =>
    Array.from({ length: n }, () =>
      set[Math.floor(Math.random() * set.length)],
    ).join("");
  // Cumple la política del portal: 8+ caracteres con mayúscula, minúscula y
  // número (ej: "ABCdef-234").
  return `${pick(abc, 3)}${pick(min, 3)}-${pick(num, 3)}`;
}

// Política de contraseña del portal del cliente (debe coincidir con el backend
// y con PortalStockCliente): 8+ caracteres con mayúscula, minúscula y número.
function claveCumplePolitica(s) {
  const pw = String(s || "");
  return (
    pw.length >= 8 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[0-9]/.test(pw)
  );
}
const MSG_CLAVE_POLITICA =
  "La contraseña debe tener al menos 8 caracteres, con mayúscula, minúscula y número.";

const ROLES_PORTAL_ADMIN = [
  { value: "asistente", label: "Asistente", detalle: "Todo salvo aprobar y pagar" },
  { value: "admin", label: "Admin", detalle: "Incluye aprobar cotizaciones y pagar" },
];

function fmtFecha(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("es-CL", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

function fmtFechaHora(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("es-CL", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

const VIGENCIA_LABEL = { "1m": "1 mes", "3m": "3 meses", indefinido: "Indefinido" };

/* ── ¿Inició sesión desde que se le habilitó la cuenta? (2026-11-05) ─────────
   Pedido de Ariel: un indicador para confirmar si el cliente entró o no a su
   cuenta recién habilitada. «Ingresó» = su último acceso es posterior a la
   (última) habilitación; un ingreso anterior a volver a habilitarlo no cuenta.
   El último acceso del RUT lo marca cualquier persona de la cuenta. */
/* Estado de la cuenta: habilitado | expirado | deshabilitado (el mismo criterio del chip de la fila). */
function estadoAcceso(a) {
  if (!a?.acceso_habilitado) return "deshabilitado";
  if (!a.vigente) return "expirado";
  return "habilitado";
}
const ORDEN_ESTADO = { habilitado: 0, expirado: 1, deshabilitado: 2 };
function inicioSesion(a) {
  if (!a?.ultimo_acceso) return "sin_ingresar";
  if (!a.acceso_habilitado_en) return "ingreso";
  return new Date(a.ultimo_acceso).getTime() >= new Date(a.acceso_habilitado_en).getTime() ? "ingreso" : "sin_ingresar";
}
function diasDesde(iso) {
  if (!iso) return null;
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return Number.isFinite(d) && d >= 0 ? d : null;
}

/* Secciones del portal que se encienden o apagan por cliente (2026-10-05).
   Debe calzar con MODULOS_PORTAL del backend (portal-modulos.service.ts).
   `pide`: desde esa sección el cliente arma pedidos. */
const MODULOS_PORTAL = [
  { clave: "declaracion", nombre: "Gestión de Stock", detalle: "Inventario del cliente, declaraciones y sucursales.", pide: true },
  { clave: "solicitudes", nombre: "Mis cotizaciones", detalle: "Pedidos, cotizaciones, aprobación y pago.", pide: false },
  { clave: "ofertas", nombre: "Ofertas", detalle: "Ofertas especiales vigentes y sus precios.", pide: true },
  { clave: "showroom", nombre: "Showroom", detalle: "Catálogo de venta al público con precio sugerido.", pide: true },
  { clave: "explorador", nombre: "Explorador de precios", detalle: "Comparador de precios de otras tiendas dentales.", pide: true },
  { clave: "actividad", nombre: "Actividad", detalle: "Línea de tiempo de los pedidos de la cuenta.", pide: false },
  { clave: "facturas", nombre: "Facturas", detalle: "Facturas emitidas con su condición de pago, vencimiento, estado y PDF.", pide: false },
  // (2026-11-26) Solicitudes de postventa (reclamos) del cliente; encendida por defecto.
  { clave: "postventa", nombre: "Postventa", detalle: "Solicitudes de postventa: reclamos por productos, cantidades, cambios y su seguimiento.", pide: false },
];
const modulosCompletos = (m) => {
  const r = {};
  for (const x of MODULOS_PORTAL) r[x.clave] = !m || m[x.clave] !== false;
  if (MODULOS_PORTAL.some((x) => x.pide && r[x.clave])) r.solicitudes = true;
  return r;
};
const modulosApagados = (m) => MODULOS_PORTAL.filter((x) => modulosCompletos(m)[x.clave] === false).map((x) => x.nombre);

export default function AccesoPortalClientes() {
  // 'accesos' | 'solicitudes' | 'inactivos' | 'recuperaciones' | 'tiendas'. Los avisos de la campana abren ?tab=inactivos y ?tab=solicitudes.
  const [tab, setTab] = useState(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    return ["inactivos", "solicitudes"].includes(t) ? t : "accesos";
  });
  // (2026-12-22) Solicitudes de acceso que llegan del formulario público del portal.
  const [solicitudes, setSolicitudes] = useState(null); // { listo, mensaje, solicitudes }
  const [accesos, setAccesos] = useState([]);
  // (2026-11-17) Usuarios del portal que llevan 5 días o más sin iniciar sesión.
  const [inactivos, setInactivos] = useState({ dias: 5, personas: [], error: "" });
  const [recuperaciones, setRecuperaciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [toast, setToast] = useState(null);

  const [modalHabilitar, setModalHabilitar] = useState(null); // {cliente?} o {} para nuevo
  const [modalRegenerar, setModalRegenerar] = useState(null); // {rut, razon_social, recuperacion_id?}
  const [modalSucursales, setModalSucursales] = useState(null); // {rut, razon_social}
  const [modalUsuarios, setModalUsuarios] = useState(null); // {rut, razon_social}
  const [modalModulos, setModalModulos] = useState(null); // {rut, razon_social, modulos, listos}

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [acc, rec, ina, sol] = await Promise.all([
        api.get("/stock-clientes/accesos"),
        api.get("/stock-clientes/recuperaciones"),
        // Si esta lectura falla, el resto de la pantalla carga igual.
        api.get("/stock-clientes/accesos/inactivos").catch((e) => ({ error: e?.message || "No se pudo leer quiénes están sin iniciar sesión." })),
        api.get("/stock-clientes/accesos/solicitudes").catch((e) => ({ listo: false, mensaje: e?.message || "No se pudieron leer las solicitudes de acceso.", solicitudes: [] })),
      ]);
      setAccesos(Array.isArray(acc) ? acc : []);
      setSolicitudes(sol && Array.isArray(sol.solicitudes) ? sol : { listo: true, solicitudes: [] });
      setRecuperaciones(Array.isArray(rec) ? rec : []);
      setInactivos({ dias: Number(ina?.dias) || 5, personas: Array.isArray(ina?.personas) ? ina.personas : [], error: ina?.error || "" });
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No pudimos cargar los datos." });
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const pendientes = useMemo(
    () => recuperaciones.filter((r) => r.estado === "pendiente").length,
    [recuperaciones],
  );

  const solicitudesPendientes = (solicitudes?.solicitudes || []).filter((x) => x.estado === "pendiente").length;

  // (2026-11-05) Filtro por inicio de sesión (solo cuentas habilitadas).
  const [filtroIngreso, setFiltroIngreso] = useState("");
  const conteoIngreso = useMemo(() => {
    const habilitados = accesos.filter((a) => a.acceso_habilitado);
    const ingresaron = habilitados.filter((a) => inicioSesion(a) === "ingreso").length;
    return { ingresaron, sinIngresar: habilitados.length - ingresaron };
  }, [accesos]);
  /* (2026-11-09) Pedido de Ariel: el listado se veía desordenado porque las
     cuentas deshabilitadas figuraban mezcladas con las activas. Ahora hay un
     filtro de estado que parte en «Activas» (habilitadas y expiradas; las
     deshabilitadas quedan fuera, con un aviso de cuántas son) y el listado se
     ordena por estado —habilitadas, expiradas, deshabilitadas— y dentro de
     cada estado por razón social. */
  const [filtroEstado, setFiltroEstado] = useState("activas");
  const conteoEstado = useMemo(() => {
    const c = { habilitadas: 0, expiradas: 0, deshabilitadas: 0 };
    for (const a of accesos) c[estadoAcceso(a) === "habilitado" ? "habilitadas" : estadoAcceso(a) === "expirado" ? "expiradas" : "deshabilitadas"] += 1;
    return c;
  }, [accesos]);
  const accesosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const pasaEstado = (a) => {
      const e = estadoAcceso(a);
      if (filtroEstado === "todas") return true;
      if (filtroEstado === "activas") return e !== "deshabilitado";
      return e === filtroEstado;
    };
    return accesos
      .filter(
        (a) =>
          pasaEstado(a) &&
          (!filtroIngreso || (a.acceso_habilitado && inicioSesion(a) === filtroIngreso)) &&
          (!q ||
            String(a.razon_social || "").toLowerCase().includes(q) ||
            String(a.rut_formateado || "").toLowerCase().includes(q) ||
            String(a.email || "").toLowerCase().includes(q)),
      )
      .sort((a, b) => ORDEN_ESTADO[estadoAcceso(a)] - ORDEN_ESTADO[estadoAcceso(b)] || String(a.razon_social || "").localeCompare(String(b.razon_social || ""), "es", { sensitivity: "base" }));
  }, [accesos, busqueda, filtroIngreso, filtroEstado]);
  const deshabilitadasOcultas = filtroEstado === "activas" && !busqueda.trim() ? conteoEstado.deshabilitadas : 0;

  /* (2026-11-05) Las confirmaciones de esta pantalla (deshabilitar un acceso,
     eliminar un usuario, enviar el acceso) usaban el diálogo nativo del
     navegador; ahora van con la ventana de confirmación del sistema. */
  const [confirmar, setConfirmar] = useState(null); // { title, message, confirmText, confirmTone, onConfirm }
  function deshabilitar(rut, razon) {
    setConfirmar({
      title: "Deshabilitar acceso al portal",
      message: `${razon || rut} dejará de poder ingresar al portal del cliente: ninguno de sus usuarios podrá entrar hasta que lo vuelvas a habilitar. Sus datos (stock, pedidos y usuarios) se conservan.`,
      confirmText: "Deshabilitar acceso",
      onConfirm: () => deshabilitarAhora(rut),
    });
  }
  async function deshabilitarAhora(rut) {
    setConfirmar(null);
    try {
      await api.post("/stock-clientes/accesos/deshabilitar", { rut });
      setToast({ type: "success", message: "Acceso deshabilitado." });
      cargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo deshabilitar." });
    }
  }

  async function resolverRecuperacion(id) {
    try {
      await api.put(`/stock-clientes/recuperaciones/${id}/resolver`);
      setToast({ type: "success", message: "Solicitud marcada como resuelta." });
      cargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo actualizar." });
    }
  }

  return (
    <div style={s.page}>
      <header style={s.header}>
        <div style={s.headIcon}>
          <KeyRound size={22} />
        </div>
        <div>
          <h1 style={s.title}>Acceso al Portal del Cliente</h1>
          <p style={s.sub}>
            Habilite el acceso al portal de stock, defina la vigencia y atienda
            las solicitudes de acceso y de recuperación de clave.
          </p>
        </div>
        <button style={s.btnPrimario} onClick={() => setModalHabilitar({})}>
          <UserPlus size={16} /> Habilitar acceso
        </button>
      </header>

      <div style={s.tabs}>
        <button
          style={{ ...s.tab, ...(tab === "accesos" ? s.tabActiva : {}) }}
          onClick={() => setTab("accesos")}
        >
          <ShieldCheck size={15} /> Accesos
        </button>
        <button
          style={{ ...s.tab, ...(tab === "solicitudes" ? s.tabActiva : {}) }}
          onClick={() => setTab("solicitudes")}
          title="Empresas que pidieron acceso o una demo desde el ingreso del portal"
        >
          <UserPlus size={15} /> Solicitudes y demos
          {solicitudesPendientes > 0 && <span style={s.badge}>{solicitudesPendientes}</span>}
        </button>
        <button
          style={{ ...s.tab, ...(tab === "inactivos" ? s.tabActiva : {}) }}
          onClick={() => setTab("inactivos")}
          title={`Usuarios del portal que llevan ${inactivos.dias} días o más sin iniciar sesión`}
        >
          <Clock size={15} /> Sin iniciar sesión
          {inactivos.personas.length > 0 && <span style={{ ...s.badge, background: "#b45309" }}>{inactivos.personas.length}</span>}
        </button>
        <button
          style={{ ...s.tab, ...(tab === "recuperaciones" ? s.tabActiva : {}) }}
          onClick={() => setTab("recuperaciones")}
        >
          <Inbox size={15} /> Recuperaciones de clave
          {pendientes > 0 && <span style={s.badge}>{pendientes}</span>}
        </button>
        <button
          style={{ ...s.tab, ...(tab === "tiendas" ? s.tabActiva : {}) }}
          onClick={() => setTab("tiendas")}
        >
          <Globe size={15} /> Tiendas del Explorador
        </button>
      </div>

      {tab === "accesos" && (
        <section style={s.card}>
          <div style={s.infoNota}>
            <ShieldCheck size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Aquí ves los clientes con registro en el portal. Los que entraron
              antes aparecen como <strong>Deshabilitado</strong> hasta que les
              habilites el acceso. Para sumar un cliente nuevo usa{" "}
              <strong>“Habilitar acceso”</strong>.
            </span>
          </div>
          <div style={s.cardHead}>
            <div style={s.searchWrap}>
              <Search size={15} style={{ color: "#94a3b8" }} />
              <input
                style={s.searchInput}
                placeholder="Buscar por razón social, RUT o correo…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </div>
            <div className="filtro-inicio-sesion" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginLeft: "auto" }}>
              <DropdownSelect
                value={filtroEstado}
                onChange={setFiltroEstado}
                minWidth={230}
                style={{ width: 230, maxWidth: "100%", height: 38, fontSize: 13 }}
                title="Qué cuentas se muestran según su estado"
                options={[
                  { value: "activas", label: `Activas (${conteoEstado.habilitadas + conteoEstado.expiradas})`, detalle: "Habilitadas y expiradas; las deshabilitadas quedan fuera" },
                  { value: "habilitado", label: `Habilitadas (${conteoEstado.habilitadas})`, color: "#15803d" },
                  { value: "expirado", label: `Expiradas (${conteoEstado.expiradas})`, color: "#b45309" },
                  { value: "deshabilitado", label: `Deshabilitadas (${conteoEstado.deshabilitadas})`, color: "#64748b" },
                  { value: "todas", label: `Todas (${accesos.length})` },
                ]}
              />
              <DropdownSelect
                value={filtroIngreso}
                onChange={setFiltroIngreso}
                minWidth={230}
                style={{ width: 240, maxWidth: "100%", height: 38, fontSize: 13 }}
                title="Filtrar las cuentas habilitadas según si el cliente ya inició sesión"
                options={[
                  { value: "", label: "Inicio de sesión: todos" },
                  { value: "sin_ingresar", label: `Sin iniciar sesión (${conteoIngreso.sinIngresar})`, color: "#b45309" },
                  { value: "ingreso", label: `Ya iniciaron sesión (${conteoIngreso.ingresaron})`, color: "#15803d" },
                ]}
              />
              <button style={s.btnGhost} onClick={cargar}>
                <RefreshCw size={14} /> Actualizar
              </button>
            </div>
          </div>

          {cargando ? (
            <div style={s.vacio}>Cargando…</div>
          ) : accesosFiltrados.length === 0 ? (
            <div style={s.vacio}>
              {accesos.length === 0
                ? "Aún no hay clientes con acceso. Use “Habilitar acceso”."
                : filtroIngreso && !busqueda.trim()
                  ? filtroIngreso === "sin_ingresar"
                    ? "Todas las cuentas habilitadas ya iniciaron sesión."
                    : "Ninguna cuenta habilitada ha iniciado sesión todavía."
                  : filtroEstado !== "todas" && !busqueda.trim()
                    ? filtroEstado === "deshabilitado"
                      ? "No hay cuentas deshabilitadas."
                      : filtroEstado === "expirado"
                        ? "No hay cuentas expiradas."
                        : filtroEstado === "habilitado"
                          ? "No hay cuentas habilitadas."
                          : `No hay cuentas activas. ${conteoEstado.deshabilitadas} deshabilitada${conteoEstado.deshabilitadas === 1 ? "" : "s"}: elige «Deshabilitadas» o «Todas» para verlas.`
                    : "Sin resultados para su búsqueda."}
            </div>
          ) : (
            <div style={s.tablaWrap}>
              {deshabilitadasOcultas > 0 && (
                <div className="aviso-deshabilitadas" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 16px", fontSize: 12.5, color: "#64748b", borderBottom: "1px solid #f1f5f9" }}>
                  <ShieldOff size={13} style={{ flexShrink: 0 }} />
                  <span>{deshabilitadasOcultas} cuenta{deshabilitadasOcultas === 1 ? "" : "s"} deshabilitada{deshabilitadasOcultas === 1 ? "" : "s"} no se {deshabilitadasOcultas === 1 ? "muestra" : "muestran"}.</span>
                  <button type="button" onClick={() => setFiltroEstado("deshabilitado")} style={{ background: "none", border: "none", padding: 0, color: "var(--primary, #28aeb1)", fontWeight: 600, cursor: "pointer", fontSize: 12.5 }}>Ver deshabilitadas</button>
                </div>
              )}
              <table style={s.tabla}>
                <thead>
                  <tr>
                    <th style={s.th}>Cliente</th>
                    <th style={s.th}>Estado</th>
                    <th style={s.th}>Vigencia</th>
                    <th style={s.th}>Expira</th>
                    <th style={s.th}>Inicio de sesión</th>
                    <th style={{ ...s.th, textAlign: "right" }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {accesosFiltrados.map((a) => (
                    <FilaAcceso
                      key={a.rut}
                      a={a}
                      onRegenerar={() =>
                        setModalRegenerar({
                          rut: a.rut,
                          razon_social: a.razon_social,
                        })
                      }
                      onReHabilitar={() =>
                        setModalHabilitar({
                          cliente: {
                            rut: a.rut,
                            rut_formateado: a.rut_formateado,
                            nombre: a.razon_social,
                            email: a.email,
                          },
                        })
                      }
                      onDeshabilitar={() => deshabilitar(a.rut, a.razon_social)}
                      onSucursales={() =>
                        setModalSucursales({ rut: a.rut, razon_social: a.razon_social })
                      }
                      onUsuarios={() =>
                        setModalUsuarios({ rut: a.rut, razon_social: a.razon_social })
                      }
                      onModulos={() =>
                        setModalModulos({ rut: a.rut, razon_social: a.razon_social, modulos: a.modulos || null, listos: a.modulos_listos !== false })
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "inactivos" && (
        <SeccionSinIniciarSesion
          datos={inactivos}
          cargando={cargando}
          onActualizar={cargar}
          onUsuarios={(p) => setModalUsuarios({ rut: p.rut, razon_social: p.razon_social })}
        />
      )}

      {tab === "solicitudes" && (
        <SolicitudesAccesoPortal
          datos={solicitudes}
          cargando={cargando}
          onRecargar={cargar}
          onHabilitar={(sol) => setModalHabilitar({ cliente: { ...sol.cliente, rut_formateado: formatoRut(sol.cliente.rut) }, solicitud: sol })}
          setToast={setToast}
        />
      )}

      {tab === "recuperaciones" && (
        <section style={s.card}>
          <div style={s.cardHead}>
            <strong style={{ fontSize: 14, color: "#0f172a" }}>
              Solicitudes de recuperación
            </strong>
            <button style={s.btnGhost} onClick={cargar}>
              <RefreshCw size={14} /> Actualizar
            </button>
          </div>

          {cargando ? (
            <div style={s.vacio}>Cargando…</div>
          ) : recuperaciones.length === 0 ? (
            <div style={s.vacio}>No hay solicitudes de recuperación.</div>
          ) : (
            <div style={s.listaRec}>
              {recuperaciones.map((r) => (
                <FilaRecuperacion
                  key={r.id}
                  r={r}
                  onRegenerar={() =>
                    setModalRegenerar({
                      rut: r.rut,
                      razon_social: r.razon_social,
                      recuperacion_id: r.id,
                    })
                  }
                  onResolver={() => resolverRecuperacion(r.id)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "tiendas" && (
        <SeccionTiendasExplorador
          onOk={(msg) => setToast({ type: "success", message: msg })}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {modalHabilitar && (
        <ModalHabilitar
          clienteInicial={modalHabilitar.cliente || null}
          solicitud={modalHabilitar.solicitud || null}
          onCerrar={() => setModalHabilitar(null)}
          onHecho={(msg) => {
            setModalHabilitar(null);
            setToast({ type: "success", message: msg });
            cargar();
          }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {modalModulos && (
        <ModalModulosPortal
          {...modalModulos}
          onCerrar={() => setModalModulos(null)}
          onGuardado={(rut, modulos) => {
            setAccesos((prev) => prev.map((x) => (x.rut === rut ? { ...x, modulos } : x)));
            setModalModulos(null);
            setToast({ type: "success", message: "Módulos del portal actualizados: el cliente los ve al recargar su portal." });
          }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {modalSucursales && (
        <ModalSucursalesHabilitar
          rut={modalSucursales.rut}
          razonSocial={modalSucursales.razon_social}
          onCerrar={() => setModalSucursales(null)}
          onOk={(msg) => setToast({ type: "success", message: msg })}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {modalUsuarios && (
        <ModalUsuariosPortal
          rut={modalUsuarios.rut}
          razonSocial={modalUsuarios.razon_social}
          onCerrar={() => setModalUsuarios(null)}
          onOk={(msg) => setToast({ type: "success", message: msg })}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {modalRegenerar && (
        <ModalRegenerar
          datos={modalRegenerar}
          onCerrar={() => setModalRegenerar(null)}
          onHecho={(msg) => {
            setModalRegenerar(null);
            setToast({ type: "success", message: msg });
            cargar();
          }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      <ConfirmModal
        open={!!confirmar}
        title={confirmar?.title}
        message={confirmar?.message}
        confirmText={confirmar?.confirmText}
        confirmTone={confirmar?.confirmTone || "danger"}
        onConfirm={() => confirmar?.onConfirm?.()}
        onCancel={() => setConfirmar(null)}
      />
      {toast && (
        <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />
      )}
    </div>
  );
}

/* ── Usuarios del portal sin iniciar sesión (2026-11-17) ─────────────────────
   Pedido de Ariel: «notificación indicando si un usuario no ha iniciado sesión
   del portal cliente en 5 días» y «del listado de usuarios, descartar todos
   los que están desactivados». El aviso llega a la campana una vez al día y
   abre esta pestaña: una fila por persona (activa, de una cuenta habilitada y
   vigente) que lleva 5 días o más sin entrar. Los usuarios desactivados y las
   cuentas deshabilitadas o expiradas no aparecen: lo decide el servidor. */
const POR_PAGINA_INACTIVOS = 12;
function SeccionSinIniciarSesion({ datos, cargando, onActualizar, onUsuarios }) {
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(1);
  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return datos.personas;
    return datos.personas.filter((p) => [p.razon_social, p.rut_formateado, p.email, p.nombre].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [datos.personas, busqueda]);
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA_INACTIVOS));
  const actual = Math.min(pagina, paginas);
  const visibles = filtradas.slice((actual - 1) * POR_PAGINA_INACTIVOS, actual * POR_PAGINA_INACTIVOS);
  const nunca = datos.personas.filter((p) => p.sin_ingresar).length;

  return (
    <section style={s.card} className="seccion-sin-iniciar-sesion">
      <div style={s.infoNota}>
        <Clock size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          Personas con acceso vigente al portal que llevan <strong>{datos.dias} días o más sin iniciar sesión</strong>. No
          aparecen los usuarios desactivados ni las cuentas deshabilitadas o expiradas. Cada mañana llega un aviso a la
          campana (administradores y vendedor dueño de la cartera) con quienes cumplieron el plazo.
        </span>
      </div>
      <div style={s.cardHead}>
        <div style={s.searchWrap}>
          <Search size={15} style={{ color: "#94a3b8" }} />
          <input style={s.searchInput} placeholder="Buscar por cliente, RUT, correo o nombre…" value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setPagina(1); }} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginLeft: "auto", fontSize: 12.5, color: "#64748b" }}>
          <span>
            {datos.personas.length} persona{datos.personas.length === 1 ? "" : "s"}
            {nunca > 0 ? ` · ${nunca} nunca ${nunca === 1 ? "ha" : "han"} entrado` : ""}
          </span>
          <button style={s.btnGhost} onClick={onActualizar}>
            <RefreshCw size={14} /> Actualizar
          </button>
        </div>
      </div>

      {cargando ? (
        <div style={s.vacio}>Cargando…</div>
      ) : datos.error ? (
        <div style={{ ...s.vacio, color: "#b91c1c" }}>{datos.error}</div>
      ) : filtradas.length === 0 ? (
        <div style={s.vacio}>
          {datos.personas.length === 0
            ? `Todos los usuarios activos del portal iniciaron sesión en los últimos ${datos.dias} días.`
            : "Sin resultados para su búsqueda."}
        </div>
      ) : (
        <>
          <div style={s.tablaWrap}>
            <table style={{ ...s.tabla, minWidth: 720 }}>
              <thead>
                <tr>
                  <th style={s.th}>Cliente</th>
                  <th style={s.th}>Usuario</th>
                  <th style={s.th}>Último ingreso</th>
                  <th style={{ ...s.th, textAlign: "right" }}>Días sin entrar</th>
                  <th style={{ ...s.th, textAlign: "right" }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((p) => (
                  <tr key={p.clave} style={s.tr}>
                    <td style={s.td}>
                      <div style={{ fontWeight: 700, color: "#0f172a", overflowWrap: "anywhere" }}>{p.razon_social || "—"}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{p.rut_formateado}</div>
                    </td>
                    <td style={s.td}>
                      <div style={{ fontWeight: 600, color: "#0f172a", overflowWrap: "anywhere" }}>{p.email || "—"}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {p.usuario_id == null ? "Cuenta principal" : [p.nombre, p.rol === "admin" ? "Admin" : "Asistente"].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td style={s.td}>
                      {p.sin_ingresar ? (
                        <span style={{ ...s.estadoChip, background: "#fef3c7", color: "#b45309" }} title={p.ultimo_acceso ? `Su último ingreso (${fmtFechaHora(p.ultimo_acceso)}) fue antes de volver a habilitar la cuenta` : "No ha entrado desde que tiene acceso"}>
                          <Clock size={12} /> Nunca ha entrado
                        </span>
                      ) : (
                        fmtFechaHora(p.ultimo_acceso)
                      )}
                      {p.sin_ingresar && <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>Con acceso desde el {fmtFecha(p.desde)}</div>}
                    </td>
                    <td style={{ ...s.td, textAlign: "right", fontWeight: 700, color: p.dias >= 30 ? "#b91c1c" : "#b45309", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                      {p.dias} día{p.dias === 1 ? "" : "s"}
                    </td>
                    <td style={{ ...s.td, textAlign: "right" }}>
                      <button style={s.accBtn} onClick={() => onUsuarios(p)} title="Ver los usuarios de este cliente: enviar el acceso de nuevo, cambiar la clave o desactivar">
                        <UserPlus size={14} /> Usuarios
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtradas.length > POR_PAGINA_INACTIVOS && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 16px", fontSize: 12.5, color: "#64748b", borderTop: "1px solid #f1f5f9" }}>
              <span>{(actual - 1) * POR_PAGINA_INACTIVOS + 1}–{Math.min(actual * POR_PAGINA_INACTIVOS, filtradas.length)} de {filtradas.length}</span>
              <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                <button type="button" style={{ ...s.accBtn, opacity: actual <= 1 ? 0.5 : 1 }} disabled={actual <= 1} onClick={() => setPagina(actual - 1)}>Anterior</button>
                <span>Página {actual} de {paginas}</span>
                <button type="button" style={{ ...s.accBtn, opacity: actual >= paginas ? 0.5 : 1 }} disabled={actual >= paginas} onClick={() => setPagina(actual + 1)}>Siguiente</button>
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function FilaAcceso({ a, onRegenerar, onReHabilitar, onDeshabilitar, onSucursales, onUsuarios, onModulos }) {
  const apagados = modulosApagados(a.modulos);
  let estado;
  if (!a.acceso_habilitado) {
    estado = { txt: "Deshabilitado", bg: "#f1f5f9", color: "#64748b", Icon: ShieldOff };
  } else if (!a.vigente) {
    estado = { txt: "Expirado", bg: "#fef3c7", color: "#b45309", Icon: AlertTriangle };
  } else {
    estado = { txt: "Habilitado", bg: "#dcfce7", color: "#15803d", Icon: ShieldCheck };
  }
  const EstadoIcon = estado.Icon;
  const ingreso = inicioSesion(a) === "ingreso";
  const diasHabilitado = diasDesde(a.acceso_habilitado_en);
  return (
    <tr style={{ ...s.tr, ...(a.acceso_habilitado ? {} : { opacity: 0.72 }) }}>
      <td style={s.td}>
        <div style={{ fontWeight: 700, color: "#0f172a" }}>
          {a.razon_social || "—"}
        </div>
        <div style={{ fontSize: 12, color: "#64748b" }}>
          {a.rut_formateado}
          {a.email ? ` · ${a.email}` : ""}
        </div>
      </td>
      <td style={s.td}>
        <span style={{ ...s.estadoChip, background: estado.bg, color: estado.color }}>
          <EstadoIcon size={12} /> {estado.txt}
        </span>
        {a.acceso_habilitado && a.password_temporal && (
          <span style={s.tempChip} title="El cliente aún no cambia la clave temporal">
            <Clock size={11} /> Clave temporal
          </span>
        )}
        {apagados.length > 0 && (
          <div style={{ fontSize: 11.5, color: "#92400e", marginTop: 4, overflowWrap: "anywhere" }} title="Secciones del portal apagadas para este cliente">
            Sin: {apagados.join(", ")}
          </div>
        )}
      </td>
      <td style={s.td}>{VIGENCIA_LABEL[a.acceso_vigencia] || "—"}</td>
      <td style={s.td}>{a.acceso_expira ? fmtFecha(a.acceso_expira) : "Sin término"}</td>
      <td style={s.td}>
        {/* (2026-11-05) ¿Entró desde que se le habilitó la cuenta? */}
        {a.acceso_habilitado ? (
          ingreso ? (
            <span className="chip-inicio-sesion" style={{ ...s.estadoChip, background: "#dcfce7", color: "#15803d" }} title="Inició sesión después de que se le habilitó la cuenta">
              <CheckCircle2 size={12} /> Inició sesión
            </span>
          ) : (
            <span className="chip-inicio-sesion" style={{ ...s.estadoChip, background: "#fef3c7", color: "#b45309" }} title="Todavía no inicia sesión desde que se le habilitó la cuenta">
              <Clock size={12} /> Sin iniciar sesión
            </span>
          )
        ) : null}
        <div style={{ fontSize: 12, color: "#64748b", marginTop: a.acceso_habilitado ? 4 : 0 }}>
          {ingreso
            ? `Último acceso: ${fmtFechaHora(a.ultimo_acceso)}`
            : a.ultimo_acceso
              ? `Último acceso ${fmtFechaHora(a.ultimo_acceso)}, antes de volver a habilitarla`
              : a.acceso_habilitado && diasHabilitado != null
                ? `Habilitada hace ${diasHabilitado === 0 ? "menos de un día" : `${diasHabilitado} día${diasHabilitado === 1 ? "" : "s"}`}: nunca ha entrado`
                : "Nunca ha entrado"}
        </div>
      </td>
      <td style={s.td}>
        {/* Los botones envuelven en dos filas cuando no caben, en vez de
            empujar la tabla fuera de la pantalla. */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" }}>
          <button style={s.accBtn} onClick={onUsuarios} title="Usuarios del RUT en el portal (roles admin y asistente)">
            <UserPlus size={14} /> Usuarios
          </button>
          <button style={s.accBtn} onClick={onModulos} title="Qué secciones del portal ve este cliente">
            <LayoutGrid size={14} /> Módulos
          </button>
          <button style={s.accBtn} onClick={onSucursales} title="Habilitar sucursales para el portal">
            <Building2 size={14} /> Sucursales
          </button>
          <button style={s.accBtn} onClick={onRegenerar} title="Regenerar clave">
            <KeyRound size={14} /> Clave
          </button>
          {a.acceso_habilitado ? (
            <button
              style={{ ...s.accBtn, color: "#b91c1c" }}
              onClick={onDeshabilitar}
              title="Deshabilitar acceso"
            >
              <Power size={14} /> Deshabilitar
            </button>
          ) : (
            <button style={s.accBtn} onClick={onReHabilitar} title="Volver a habilitar">
              <Power size={14} /> Habilitar
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

function FilaRecuperacion({ r, onRegenerar, onResolver }) {
  const resuelta = r.estado === "resuelta";
  return (
    <div style={{ ...s.recCard, opacity: resuelta ? 0.7 : 1 }}>
      <div style={s.recTop}>
        <span
          style={{
            ...s.estadoChip,
            background: resuelta ? "#dcfce7" : "#fef3c7",
            color: resuelta ? "#15803d" : "#b45309",
          }}
        >
          {resuelta ? <CheckCircle2 size={12} /> : <Clock size={12} />}
          {resuelta ? "Resuelta" : "Pendiente"}
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 700, color: "#0f172a" }}>
            {r.razon_social || "Cliente"}{" "}
            <span style={{ color: "#94a3b8", fontWeight: 500 }}>· {r.rut_formateado}</span>
          </div>
          <div style={{ fontSize: 12, color: "#64748b" }}>{fmtFechaHora(r.created_at)}</div>
        </div>
        {!resuelta && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={s.btnPrimarioSm} onClick={onRegenerar}>
              <KeyRound size={14} /> Regenerar clave
            </button>
            <button style={s.btnGhost} onClick={onResolver}>
              <CheckCircle2 size={14} /> Marcar resuelta
            </button>
          </div>
        )}
      </div>
      <div style={s.recContacto}>
        {r.contacto_nombre && <span>👤 {r.contacto_nombre}</span>}
        {r.contacto_email && (
          <span>
            <Mail size={12} style={{ verticalAlign: -2 }} /> {r.contacto_email}
          </span>
        )}
        {r.contacto_telefono && (
          <span>
            <Phone size={12} style={{ verticalAlign: -2 }} /> {r.contacto_telefono}
          </span>
        )}
      </div>
      {r.mensaje && <div style={s.recMensaje}>{r.mensaje}</div>}
      {resuelta && r.resuelta_por && (
        <div style={{ fontSize: 12, color: "#15803d", marginTop: 6 }}>
          Resuelta por {r.resuelta_por} · {fmtFechaHora(r.resuelta_at)}
        </div>
      )}
    </div>
  );
}

/* ── Modal: Habilitar / re-habilitar acceso ─────────────────────────── */
function ModalHabilitar({ clienteInicial, solicitud, onCerrar, onHecho, onError }) {
  const [cliente, setCliente] = useState(clienteInicial);
  const [query, setQuery] = useState("");
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [clave, setClave] = useState(() => generarClave());
  const [verClave, setVerClave] = useState(true);
  const [vigencia, setVigencia] = useState("3m");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const debounce = useRef(null);

  useEffect(() => {
    if (cliente) return;
    if (query.trim().length < 2) {
      setResultados([]);
      return;
    }
    clearTimeout(debounce.current);
    debounce.current = setTimeout(async () => {
      setBuscando(true);
      try {
        const res = await api.get(
          `/stock-clientes/accesos/buscar-cliente?q=${encodeURIComponent(query.trim())}`,
        );
        setResultados(Array.isArray(res) ? res : []);
      } catch {
        setResultados([]);
      } finally {
        setBuscando(false);
      }
    }, 280);
    return () => clearTimeout(debounce.current);
  }, [query, cliente]);

  async function habilitar() {
    setError("");
    if (!cliente?.rut) {
      setError("Seleccione un cliente.");
      return;
    }
    if (!claveCumplePolitica(clave.trim())) {
      setError(MSG_CLAVE_POLITICA);
      return;
    }
    setEnviando(true);
    try {
      const res = await api.post("/stock-clientes/accesos/habilitar", {
        rut: cliente.rut,
        password: clave.trim(),
        vigencia,
        ...(solicitud ? { solicitud_id: solicitud.id } : {}),
      });
      const sufijo = res?.correo_enviado
        ? ` Correo de bienvenida enviado a ${res.correo_destino}.`
        : res?.correo_destino
          ? ` (No se pudo enviar el correo a ${res.correo_destino}${res?.correo_error ? `: ${res.correo_error}` : ""}).`
          : " (No se pudo enviar el correo: el cliente no tiene correo válido).";
      onHecho(`Acceso habilitado para ${cliente.nombre || cliente.rut_formateado}.${sufijo}`);
    } catch (e) {
      setError(e?.message || "No se pudo habilitar el acceso.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Overlay onCerrar={onCerrar}>
      <h2 style={s.modalTitle}>
        <UserPlus size={18} /> Habilitar acceso al portal
      </h2>

      {/* (2026-11-03) Cada vista lleva su key: al elegir un cliente React
          reemplaza el bloque completo en vez de reciclar la lista de
          resultados como fila de la contraseña (quedaban «fantasmas»). */}
      {!cliente ? (
        <div style={s.modalBody} key="buscar">
          <label style={s.label}>Buscar cliente (razón social o RUT)</label>
          <div style={s.searchWrap}>
            <Search size={15} style={{ color: "#94a3b8" }} />
            <input
              autoFocus
              style={s.searchInput}
              placeholder="Ej: Clínica Dental…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {buscando && <div style={s.hintMini}>Buscando…</div>}
          {resultados.length > 0 && (
            <div style={s.resultados}>
              {/* key por id: el maestro puede traer el mismo RUT varias veces
                  (escrito distinto) y las keys repetidas rompían el modal. */}
              {resultados.map((c, i) => (
                <button key={c.id || `${c.rut}-${i}`} style={s.resItem} onClick={() => setCliente(c)}>
                  <div style={{ fontWeight: 700, color: "#0f172a" }}>{c.nombre}</div>
                  <div style={{ fontSize: 12, color: "#64748b" }}>
                    {c.rut_formateado}
                    {c.email ? ` · ${c.email}` : " · sin correo"}
                  </div>
                </button>
              ))}
            </div>
          )}
          {!buscando && query.trim().length >= 2 && resultados.length === 0 && (
            <div style={s.hintMini}>Sin coincidencias en el maestro de clientes.</div>
          )}
        </div>
      ) : (
        <div style={s.modalBody} key="seleccionado">
          <div style={s.clienteSel}>
            <div>
              <div style={{ fontWeight: 700, color: "#0f172a" }}>
                {cliente.nombre || cliente.razon_social}
              </div>
              <div style={{ fontSize: 12, color: "#64748b" }}>
                {cliente.rut_formateado}
                {cliente.email ? ` · ${cliente.email}` : " · sin correo registrado"}
              </div>
            </div>
            {!clienteInicial && (
              <button style={s.linkBtn} onClick={() => setCliente(null)}>
                Cambiar
              </button>
            )}
          </div>

          {!cliente.email && (
            <div style={s.warnBox}>
              <AlertTriangle size={14} /> Este cliente no tiene correo en el maestro:
              no recibirá el correo de bienvenida. Entréguele la clave por otro medio.
            </div>
          )}
          {/* (2026-12-22) El correo de bienvenida va al registrado del cliente, no a quien llenó el formulario. */}
          {solicitud && cliente.email && cliente.email.trim().toLowerCase() !== solicitud.contacto_email && (
            <div style={s.warnBox}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>La clave se envía a <b>{cliente.email}</b>, el correo registrado del cliente. Quien pidió el acceso usa <b>{solicitud.contacto_email}</b>: después puede agregarlo en «Usuarios».</span>
            </div>
          )}

          <label style={s.label}>Contraseña temporal</label>
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ position: "relative", flex: 1 }}>
              <input
                type={verClave ? "text" : "password"}
                style={{ ...s.input, paddingRight: 38 }}
                value={clave}
                onChange={(e) => setClave(e.target.value)}
              />
              <button
                type="button"
                style={s.verBtn}
                onClick={() => setVerClave((v) => !v)}
                tabIndex={-1}
              >
                {verClave ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <button style={s.btnGhost} onClick={() => setClave(generarClave())} type="button">
              <RefreshCw size={14} /> Generar
            </button>
            <button
              style={s.btnGhost}
              type="button"
              onClick={() => navigator.clipboard?.writeText(clave)}
              title="Copiar"
            >
              <Copy size={14} />
            </button>
          </div>
          <div style={s.hintMini}>
            El cliente deberá cambiarla en su primer ingreso.
          </div>

          <label style={{ ...s.label, marginTop: 14 }}>Vigencia del acceso</label>
          <div style={s.vigRow}>
            {[
              { v: "1m", t: "1 mes" },
              { v: "3m", t: "3 meses" },
              { v: "indefinido", t: "Indefinido" },
            ].map((o) => (
              <button
                key={o.v}
                type="button"
                style={{ ...s.vigBtn, ...(vigencia === o.v ? s.vigBtnOn : {}) }}
                onClick={() => setVigencia(o.v)}
              >
                {o.t}
              </button>
            ))}
          </div>

          {error && <div style={s.errBox}>{error}</div>}

          <div style={s.modalFooter}>
            <button style={s.btnGhost} onClick={onCerrar} disabled={enviando}>
              Cancelar
            </button>
            <button style={s.btnPrimario} onClick={habilitar} disabled={enviando}>
              {enviando ? "Habilitando…" : "Habilitar y enviar correo"}
            </button>
          </div>
        </div>
      )}
    </Overlay>
  );
}

/* ── Modal: Regenerar clave (recuperación) ──────────────────────────── */
function ModalRegenerar({ datos, onCerrar, onHecho, onError }) {
  const [clave, setClave] = useState(() => generarClave());
  const [verClave, setVerClave] = useState(true);
  const [reenviar, setReenviar] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function regenerar() {
    setError("");
    if (!claveCumplePolitica(clave.trim())) {
      setError(MSG_CLAVE_POLITICA);
      return;
    }
    setEnviando(true);
    try {
      const res = await api.post("/stock-clientes/accesos/regenerar-clave", {
        rut: datos.rut,
        password: clave.trim(),
        reenviar_correo: reenviar,
        recuperacion_id: datos.recuperacion_id,
      });
      const sufijo =
        reenviar && res?.correo_enviado
          ? ` Correo enviado a ${res.correo_destino}.`
          : reenviar
            ? ` (No se pudo enviar el correo${res?.correo_error ? `: ${res.correo_error}` : ""}).`
            : "";
      onHecho(`Clave regenerada para ${datos.razon_social || datos.rut}.${sufijo}`);
    } catch (e) {
      setError(e?.message || "No se pudo regenerar la clave.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Overlay onCerrar={onCerrar}>
      <h2 style={s.modalTitle}>
        <KeyRound size={18} /> Regenerar clave temporal
      </h2>
      <div style={s.modalBody}>
        <div style={s.clienteSel}>
          <div>
            <div style={{ fontWeight: 700, color: "#0f172a" }}>
              {datos.razon_social || "Cliente"}
            </div>
            <div style={{ fontSize: 12, color: "#64748b" }}>{datos.rut}</div>
          </div>
        </div>

        <label style={s.label}>Nueva contraseña temporal</label>
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ position: "relative", flex: 1 }}>
            <input
              type={verClave ? "text" : "password"}
              style={{ ...s.input, paddingRight: 38 }}
              value={clave}
              onChange={(e) => setClave(e.target.value)}
            />
            <button
              type="button"
              style={s.verBtn}
              onClick={() => setVerClave((v) => !v)}
              tabIndex={-1}
            >
              {verClave ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          <button style={s.btnGhost} onClick={() => setClave(generarClave())} type="button">
            <RefreshCw size={14} /> Generar
          </button>
          <button
            style={s.btnGhost}
            type="button"
            onClick={() => navigator.clipboard?.writeText(clave)}
            title="Copiar"
          >
            <Copy size={14} />
          </button>
        </div>

        <label style={s.checkRow}>
          <input
            type="checkbox"
            checked={reenviar}
            onChange={(e) => setReenviar(e.target.checked)}
          />
          Reenviar correo con la nueva clave e instrucciones
        </label>

        {datos.recuperacion_id && (
          <div style={s.hintMini}>
            Al regenerar, la solicitud de recuperación se marcará como resuelta.
          </div>
        )}

        {error && <div style={s.errBox}>{error}</div>}

        <div style={s.modalFooter}>
          <button style={s.btnGhost} onClick={onCerrar} disabled={enviando}>
            Cancelar
          </button>
          <button style={s.btnPrimario} onClick={regenerar} disabled={enviando}>
            {enviando ? "Guardando…" : "Regenerar clave"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

function Overlay({ children, onCerrar, ancho }) {
  return (
    <div style={s.overlay} onClick={onCerrar}>
      <div style={{ ...s.modal, ...(ancho ? { maxWidth: ancho } : null) }} onClick={(e) => e.stopPropagation()}>
        <button style={s.modalClose} onClick={onCerrar} aria-label="Cerrar">
          <X size={18} />
        </button>
        {children}
      </div>
    </div>
  );
}

// Habilita/deshabilita las sucursales del cliente para el portal. Las sucursales
// se registran en la vista 360 del cliente; aquí solo se controla su visibilidad.
/* ── Módulos del portal de un cliente (2026-10-05) ──────────────────────
   Qué secciones ve: por ejemplo Showroom sí, Ofertas no. Mis cotizaciones
   queda encendida mientras el cliente pueda pedir desde alguna sección. */
function ModalModulosPortal({ rut, razon_social, modulos, listos = true, onCerrar, onGuardado, onError }) {
  const [valores, setValores] = useState(() => modulosCompletos(modulos));
  const [guardando, setGuardando] = useState(false);
  const efectivos = modulosCompletos(valores);
  const cotizacionesForzada = MODULOS_PORTAL.some((x) => x.pide && efectivos[x.clave]);
  const cambio = JSON.stringify(efectivos) !== JSON.stringify(modulosCompletos(modulos));

  async function guardar() {
    if (guardando) return;
    setGuardando(true);
    try {
      const r = await api.put("/stock-clientes/accesos/modulos", { rut, modulos: efectivos });
      onGuardado?.(rut, r?.modulos || efectivos);
    } catch (e) {
      onError?.(e?.message || "No se pudieron guardar los módulos.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Overlay onCerrar={onCerrar}>
      <h2 style={{ ...s.modalTitle, paddingRight: 36 }}>
        <LayoutGrid size={18} /> Módulos del portal · {razon_social || "Cliente"}
      </h2>
      <div style={s.modalBody}>
        <div style={{ fontSize: 12.5, color: "#64748b", marginBottom: 12 }}>
          Elige qué secciones ve este cliente en su portal. Resumen siempre está; Usuarios depende del rol de cada persona.
        </div>
        {!listos && (
          <div style={{ fontSize: 12.5, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "8px 12px", marginBottom: 10 }}>
            Falta aplicar la migración <b>20261006_portal_modulos.sql</b> en Supabase: hasta entonces todos los clientes ven todo y no se puede guardar.
          </div>
        )}
        <div className="lista-modulos-portal" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {MODULOS_PORTAL.map((m) => {
            const forzado = m.clave === "solicitudes" && cotizacionesForzada;
            const on = !!efectivos[m.clave];
            return (
              <label
                key={m.clave}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: forzado || guardando ? "default" : "pointer", background: on ? "#fff" : "#f8fafc" }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: on ? "#0f172a" : "#94a3b8" }}>{m.nombre}</div>
                  <div style={{ fontSize: 12, color: "#64748b" }}>
                    {forzado ? "Siempre encendida mientras el cliente pueda pedir desde otra sección: ahí llegan sus pedidos." : m.detalle}
                    {m.clave === "explorador" && !on && (efectivos.showroom || efectivos.ofertas || efectivos.declaracion) ? " Su carrito seguirá disponible como «Mi pedido»." : ""}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={forzado || guardando}
                  onChange={(e) => setValores((v) => ({ ...v, [m.clave]: e.target.checked }))}
                  aria-label={m.nombre}
                  style={{ width: 18, height: 18, cursor: forzado ? "default" : "pointer", flexShrink: 0 }}
                />
              </label>
            );
          })}
        </div>
      </div>
      <div style={{ ...s.modalFooter, flexWrap: "wrap" }}>
        <button style={s.btnGhost} onClick={onCerrar} disabled={guardando}>Cancelar</button>
        <button style={{ ...s.btnPrimario, opacity: cambio && listos && !guardando ? 1 : 0.5, cursor: cambio && listos && !guardando ? "pointer" : "not-allowed" }} onClick={guardar} disabled={!cambio || !listos || guardando}>
          {guardando ? "Guardando…" : "Guardar módulos"}
        </button>
      </div>
    </Overlay>
  );
}

function ModalSucursalesHabilitar({ rut, razonSocial, onCerrar, onOk, onError }) {
  const [sucursales, setSucursales] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [savingId, setSavingId] = useState(null);

  async function cargar() {
    setCargando(true);
    try {
      const data = await api.get(`/stock-clientes/sucursales-por-rut?rut=${encodeURIComponent(rut)}`);
      setSucursales((Array.isArray(data) ? data : []).filter((x) => x.activo !== false));
    } catch (e) {
      onError?.(e?.message || "No se pudieron cargar las sucursales.");
    } finally {
      setCargando(false);
    }
  }
  useEffect(() => { cargar(); /* eslint-disable-next-line */ }, [rut]);

  async function toggle(sc) {
    const nuevo = !sc.habilitada_portal;
    setSavingId(sc.id);
    // Optimista.
    setSucursales((prev) => prev.map((x) => (x.id === sc.id ? { ...x, habilitada_portal: nuevo } : x)));
    try {
      await api.put(`/stock-clientes/admin/sucursales/${sc.id}/habilitar`, { rut, habilitada: nuevo });
      onOk?.(nuevo ? "Sucursal habilitada en el portal." : "Sucursal deshabilitada del portal.");
    } catch (e) {
      // Revertir.
      setSucursales((prev) => prev.map((x) => (x.id === sc.id ? { ...x, habilitada_portal: !nuevo } : x)));
      onError?.(e?.message || "No se pudo actualizar la sucursal.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <Overlay onCerrar={onCerrar}>
      <h2 style={s.modalTitle}>
        <Building2 size={18} /> Sucursales · {razonSocial || "Cliente"}
      </h2>
      <div style={s.modalBody}>
        <div style={{ fontSize: 12.5, color: "#64748b", marginBottom: 12 }}>
          Marca las sucursales que estarán disponibles en el portal del cliente. Se registran en la vista 360 del cliente.
        </div>
        {cargando ? (
          <div style={{ fontSize: 13, color: "#64748b", padding: "10px 0" }}>Cargando…</div>
        ) : sucursales.length === 0 ? (
          <div style={{ fontSize: 13, color: "#94a3b8", padding: "10px 0" }}>
            Este cliente no tiene sucursales registradas. Regístralas en la vista 360 del cliente (sección «Sucursales — Portal de Stock»).
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {sucursales.map((sc) => (
              <label
                key={sc.id}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: savingId === sc.id ? "wait" : "pointer" }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: "#0f172a" }}>{sc.nombre}</div>
                  {(sc.direccion || sc.comuna) && (
                    <div style={{ fontSize: 12, color: "#64748b" }}>{[sc.direccion, sc.comuna].filter(Boolean).join(", ")}</div>
                  )}
                </div>
                <input
                  type="checkbox"
                  checked={!!sc.habilitada_portal}
                  disabled={savingId === sc.id}
                  onChange={() => toggle(sc)}
                  style={{ width: 18, height: 18, cursor: "pointer", flexShrink: 0 }}
                />
              </label>
            ))}
          </div>
        )}
      </div>
      <div style={s.modalFooter}>
        <button style={s.btnGhost} onClick={onCerrar}>Cerrar</button>
      </div>
    </Overlay>
  );
}

/* Aviso tras crear un usuario o regenerarle la clave: el correo con la clave
   temporal lo manda el servidor (2026-10-23). Si no salió, dice por qué para
   que el equipo sepa si falta el correo o se cayó el SMTP. */
function msgCorreoClave(prefijo, res, email) {
  if (res?.correo_enviado) {
    return `${prefijo} Correo con la clave temporal enviado a ${res.correo_destino || email}.`;
  }
  const motivo = res?.correo_error ? ` (${res.correo_error})` : "";
  return `${prefijo} No se pudo enviar el correo${motivo}: entréguele la clave, deberá cambiarla al entrar.`;
}

/* ── Usuarios del portal por RUT (2026-09-16) ───────────────────────────
   Un RUT puede tener varias personas con su propio correo y clave, con rol
   admin (aprueba y paga) o asistente (todo lo demás). El admin del cliente
   también los administra desde el portal; aquí lo hace el equipo Amsodent. */
function ModalUsuariosPortal({ rut, razonSocial, onCerrar, onOk, onError }) {
  const [usuarios, setUsuarios] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [email, setEmail] = useState("");
  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState("asistente");
  const [clave, setClave] = useState(() => generarClave());
  // Última clave generada. Desde el 2026-10-23 el servidor se la manda por
  // correo a la persona; el chip queda como respaldo (y por si el correo
  // no salió, para entregársela a mano).
  const [claveEntregar, setClaveEntregar] = useState(null); // {email, clave, enviado}
  /* (2026-11-17) Pedido de Ariel: «del listado de usuarios, descartar todos
     los que están desactivados». No se listan; un enlace los deja ver para
     poder reactivarlos o eliminarlos. */
  const [verDesactivados, setVerDesactivados] = useState(false);
  const desactivados = usuarios.filter((u) => u.activo === false).length;
  const usuariosVisibles = verDesactivados ? usuarios : usuarios.filter((u) => u.activo !== false);

  async function cargar() {
    setCargando(true);
    try {
      const data = await api.get(`/stock-clientes/accesos/usuarios?rut=${encodeURIComponent(rut)}`);
      setUsuarios(Array.isArray(data) ? data : []);
    } catch (e) {
      onError?.(e?.message || "No se pudieron cargar los usuarios.");
    } finally {
      setCargando(false);
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [rut]);

  async function crear() {
    const mail = email.trim().toLowerCase();
    if (!mail) return onError?.("Indique el correo del usuario.");
    if (!claveCumplePolitica(clave.trim())) return onError?.(MSG_CLAVE_POLITICA);
    setGuardando(true);
    try {
      const res = await api.post("/stock-clientes/accesos/usuarios", {
        rut, email: mail, nombre: nombre.trim(), rol, password: clave.trim(),
      });
      setClaveEntregar({ email: mail, clave: clave.trim(), enviado: !!res?.correo_enviado });
      setEmail(""); setNombre(""); setRol("asistente"); setClave(generarClave());
      onOk?.(msgCorreoClave("Usuario creado.", res, mail));
      cargar();
    } catch (e) {
      onError?.(e?.message || "No se pudo crear el usuario.");
    } finally {
      setGuardando(false);
    }
  }

  // Devuelve la respuesta del servidor, o null si falló (ya se avisó).
  async function actualizar(u, patch, msg) {
    setGuardando(true);
    try {
      const res = await api.post("/stock-clientes/accesos/usuarios", { rut, id: u.id, ...patch });
      if (msg) onOk?.(msg);
      cargar();
      return res;
    } catch (e) {
      onError?.(e?.message || "No se pudo actualizar el usuario.");
      return null;
    } finally {
      setGuardando(false);
    }
  }

  async function regenerarClaveUsuario(u) {
    const nueva = generarClave();
    const res = await actualizar(u, { password: nueva }, null);
    if (!res) return;
    setClaveEntregar({ email: u.email, clave: nueva, enviado: !!res?.correo_enviado });
    onOk?.(msgCorreoClave(`Clave nueva para ${u.email}.`, res, u.email));
  }

  // (2026-10-23) Manda a la persona el enlace al portal, su RUT y correo
  // de acceso y la vigencia. La clave no se puede recuperar (va con hash),
  // así que el correo lleva una clave temporal nueva y la anterior deja de
  // servir; por eso se confirma antes.
  const [confirmar, setConfirmar] = useState(null); // { title, message, confirmText, confirmTone, onConfirm }
  function enviarAcceso(u) {
    setConfirmar({
      title: "Enviar datos de acceso",
      message: `Se enviará a ${u.email} un correo con el enlace al portal, su correo de acceso y una clave temporal nueva. La clave actual dejará de servir.`,
      confirmText: "Enviar acceso",
      confirmTone: "primary",
      onConfirm: () => enviarAccesoAhora(u),
    });
  }
  async function enviarAccesoAhora(u) {
    setConfirmar(null);
    setGuardando(true);
    try {
      const res = await api.post(`/stock-clientes/accesos/usuarios/${u.id}/enviar-acceso`, { rut });
      if (res?.password) {
        setClaveEntregar({ email: u.email, clave: res.password, enviado: !!res?.correo_enviado });
      }
      onOk?.(msgCorreoClave(`Datos de acceso para ${u.email}.`, res, u.email));
      cargar();
    } catch (e) {
      onError?.(e?.message || "No se pudo enviar el acceso.");
    } finally {
      setGuardando(false);
    }
  }

  function eliminar(u) {
    setConfirmar({
      title: "Eliminar usuario del portal",
      message: `Se eliminará el usuario ${u.email}: dejará de poder ingresar al portal de inmediato. Sus pedidos y movimientos se conservan y puedes volver a crearlo cuando quieras. Si solo quieres suspenderlo, usa «Desactivar».`,
      confirmText: "Eliminar usuario",
      onConfirm: () => eliminarAhora(u),
    });
  }
  async function eliminarAhora(u) {
    setConfirmar(null);
    setGuardando(true);
    try {
      await api.delete(`/stock-clientes/accesos/usuarios/${u.id}?rut=${encodeURIComponent(rut)}`);
      onOk?.("Usuario eliminado.");
      cargar();
    } catch (e) {
      onError?.(e?.message || "No se pudo eliminar el usuario.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Overlay onCerrar={onCerrar} ancho={560}>
      <h2 style={s.modalTitle}>
        <UserPlus size={18} /> Usuarios del portal · {razonSocial || "Cliente"}
      </h2>
      <div style={s.modalBody}>
        <div style={{ fontSize: 12.5, color: "#64748b", marginBottom: 12 }}>
          Personas que entran al portal con este RUT, cada una con su correo y clave.
          El rol <strong>Admin</strong> aprueba cotizaciones y paga; el <strong>Asistente</strong> hace
          todo lo demás. Quien entra solo con RUT y clave sigue siendo la cuenta principal (admin).
        </div>

        {claveEntregar && (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: 10, background: "#ecfeff", border: "1px solid #a5f3fc", marginBottom: 12, fontSize: 13 }}>
            <KeyRound size={14} style={{ color: TEAL_DARK, flexShrink: 0 }} />
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              Clave de <strong>{claveEntregar.email}</strong>:{" "}
              <code style={{ fontWeight: 800, whiteSpace: "nowrap" }}>{claveEntregar.clave}</code>
              <span style={{ color: claveEntregar.enviado ? "#047857" : "#b45309", marginLeft: 6 }}>
                {claveEntregar.enviado ? "· enviada por correo" : "· el correo no salió: entréguesela"}
              </span>
            </span>
            <button
              style={{ ...s.accBtn, marginLeft: "auto", flexShrink: 0 }}
              onClick={() => {
                navigator.clipboard?.writeText(claveEntregar.clave);
                onOk?.("Clave copiada.");
              }}
            >
              <Copy size={13} /> Copiar
            </button>
          </div>
        )}

        {cargando ? (
          <div style={{ fontSize: 13, color: "#64748b", padding: "10px 0" }}>Cargando…</div>
        ) : usuarios.length === 0 ? (
          <div style={{ fontSize: 13, color: "#94a3b8", padding: "10px 0" }}>
            Este RUT aún no tiene usuarios propios: se entra con la cuenta principal.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 4 }}>
            {/* (2026-11-17) Los desactivados no se listan; quedan a un clic para poder reactivarlos. */}
            {desactivados > 0 && (
              <div className="aviso-usuarios-desactivados" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12.5, color: "#64748b" }}>
                <ShieldOff size={13} style={{ flexShrink: 0 }} />
                <span>
                  {verDesactivados
                    ? `Mostrando también ${desactivados} usuario${desactivados === 1 ? "" : "s"} desactivado${desactivados === 1 ? "" : "s"}.`
                    : `${desactivados} usuario${desactivados === 1 ? "" : "s"} desactivado${desactivados === 1 ? "" : "s"} no se ${desactivados === 1 ? "muestra" : "muestran"}.`}
                </span>
                <button type="button" onClick={() => setVerDesactivados((v) => !v)} style={{ background: "none", border: "none", padding: 0, color: "var(--primary, #28aeb1)", fontWeight: 600, cursor: "pointer", fontSize: 12.5 }}>
                  {verDesactivados ? "Ocultar desactivados" : "Ver desactivados"}
                </button>
              </div>
            )}
            {usuariosVisibles.length === 0 && (
              <div style={{ fontSize: 13, color: "#94a3b8", padding: "4px 0" }}>Este RUT no tiene usuarios activos: se entra con la cuenta principal.</div>
            )}
            {usuariosVisibles.map((u) => (
              /* El correo ocupa su propia línea y los controles envuelven
                 debajo: en un modal angosto los anchos fijos de los botones
                 aplastaban el texto hasta hacerlo ilegible. */
              <div key={u.id} style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", border: "1px solid #e2e8f0", borderRadius: 10, opacity: u.activo === false ? 0.55 : 1 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: "#0f172a", overflowWrap: "anywhere" }}>{u.email}</div>
                  <div style={{ fontSize: 12, color: "#64748b" }}>
                    {[u.nombre, u.ultimo_acceso ? `último acceso ${fmtFechaHora(u.ultimo_acceso)}` : "nunca ha entrado"].filter(Boolean).join(" · ")}
                    {u.password_temporal ? " · clave temporal" : ""}
                  </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <DropdownSelect
                    value={u.rol === "admin" ? "admin" : "asistente"}
                    disabled={guardando}
                    onChange={(v) => actualizar(u, { rol: v }, "Rol actualizado.")}
                    options={ROLES_PORTAL_ADMIN}
                    minWidth={230}
                    className=""
                    style={{ ...s.input, width: 128, height: 30, padding: "0 8px", fontSize: 12.5, marginBottom: 0 }}
                  />
                  <button
                    style={s.accBtn}
                    disabled={guardando}
                    title={u.activo === false ? "Reactivar usuario" : "Desactivar usuario (no podrá entrar)"}
                    onClick={() => actualizar(u, { activo: u.activo === false }, u.activo === false ? "Usuario reactivado." : "Usuario desactivado.")}
                  >
                    <Power size={13} /> {u.activo === false ? "Activar" : "Desactivar"}
                  </button>
                  <button style={s.accBtn} disabled={guardando} title="Generar una clave nueva" onClick={() => regenerarClaveUsuario(u)}>
                    <KeyRound size={13} /> Clave
                  </button>
                  <button
                    style={s.accBtn}
                    disabled={guardando || u.activo === false}
                    title={u.activo === false
                      ? "Active al usuario antes de enviarle el acceso"
                      : "Enviar por correo el enlace, el correo de acceso y una clave temporal nueva"}
                    onClick={() => enviarAcceso(u)}
                  >
                    <Send size={13} /> Enviar acceso
                  </button>
                  <button style={{ ...s.accBtn, color: "#b91c1c", marginLeft: "auto" }} disabled={guardando} title="Eliminar usuario" onClick={() => eliminar(u)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: 12, paddingTop: 14, borderTop: "1px solid #e2e8f0" }}>
          <div style={{ ...s.label, marginBottom: 8 }}>Agregar usuario</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
            <input style={s.input} type="email" placeholder="correo@empresa.cl" value={email} onChange={(e) => setEmail(e.target.value)} disabled={guardando} />
            <input style={s.input} placeholder="Nombre (opcional)" value={nombre} onChange={(e) => setNombre(e.target.value)} disabled={guardando} />
            <DropdownSelect
              value={rol}
              onChange={setRol}
              disabled={guardando}
              options={ROLES_PORTAL_ADMIN}
              minWidth={260}
              className=""
              style={s.input}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <input style={{ ...s.input, flex: 1 }} placeholder="Clave temporal" value={clave} onChange={(e) => setClave(e.target.value)} disabled={guardando} />
              <button style={s.accBtn} title="Generar otra clave" onClick={() => setClave(generarClave())} disabled={guardando}>
                <RefreshCw size={13} />
              </button>
            </div>
          </div>
          <button style={{ ...s.btnPrimarioSm, marginTop: 10 }} onClick={crear} disabled={guardando}>
            <UserPlus size={14} /> {guardando ? "Guardando…" : "Crear usuario"}
          </button>
        </div>
      </div>
      <div style={s.modalFooter}>
        <button style={s.btnGhost} onClick={onCerrar}>Cerrar</button>
      </div>
      <ConfirmModal
        open={!!confirmar}
        title={confirmar?.title}
        message={confirmar?.message}
        confirmText={confirmar?.confirmText}
        confirmTone={confirmar?.confirmTone || "danger"}
        onConfirm={() => confirmar?.onConfirm?.()}
        onCancel={() => setConfirmar(null)}
      />
    </Overlay>
  );
}

// Un solo lugar donde vive cómo se llama y se pinta cada tipo de tienda:
// así agregar un cuarto tipo no obliga a cazar ternarios por la pantalla.
/* (2026-10-01) En que explorador se ve cada tienda. 'ambos' es el valor por
   omision y es el comportamiento que habia hasta ahora. */
const AMBITOS_TIENDA = [
  { value: "ambos", label: "Los dos" },
  { value: "cliente", label: "Portal cliente" },
  { value: "plataforma", label: "Plataforma" },
];

const TIPO_TIENDA = {
  woo: { label: "WooCommerce", chip: { background: "#f0fdf4", color: "#15803d" } },
  shopify: { label: "Shopify", chip: { background: "#eef2ff", color: "#4f46e5" } },
  odoo: { label: "Odoo", chip: { background: "#faf5ff", color: "#7e22ce" } },
};

/* ── Tiendas del Explorador de Precios (mantenedor, 2026-09-10) ─────────
   Administra las páginas que consulta el buscador del portal cliente.
   Solo se soportan tiendas con vitrina pública consultable: Shopify
   (search/suggest.json), WooCommerce (Store API) y Odoo (microdatos
   schema.org de /shop); el botón "Probar" valida en vivo si el sitio
   responde antes de activarlo. Amsodent está protegida: no se puede
   eliminar ni desactivar y siempre encabeza los resultados. */
function SeccionTiendasExplorador({ onOk, onError }) {
  const [tiendas, setTiendas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");
  const [modal, setModal] = useState(null); // {} nueva | { tienda }
  const [guardandoId, setGuardandoId] = useState(null);

  async function cargarTiendas() {
    setCargando(true);
    setErrorCarga("");
    try {
      const data = await api.get("/stock-clientes/explorador/tiendas");
      setTiendas(Array.isArray(data) ? data : []);
    } catch (e) {
      setErrorCarga(e?.message || "No se pudieron cargar las tiendas.");
    } finally {
      setCargando(false);
    }
  }
  useEffect(() => { cargarTiendas(); }, []);

  /* (2026-10-01) En que explorador se ve esta tienda. */
  async function cambiarAmbito(t, ambito) {
    if ((t.ambito || "ambos") === ambito) return;
    setGuardandoId(t.id);
    const previo = t.ambito || "ambos";
    setTiendas((prev) => prev.map((x) => (x.id === t.id ? { ...x, ambito } : x)));
    try {
      await api.post("/stock-clientes/explorador/tiendas", { ...t, ambito });
      onOk?.(`${t.nombre}: ${AMBITOS_TIENDA.find((a) => a.value === ambito)?.label || ambito}.`);
    } catch (e) {
      setTiendas((prev) => prev.map((x) => (x.id === t.id ? { ...x, ambito: previo } : x)));
      onError?.(e?.message || "No se pudo cambiar el ámbito de la tienda.");
    } finally {
      setGuardandoId(null);
    }
  }

  async function toggleActiva(t) {
    setGuardandoId(t.id);
    try {
      await api.post("/stock-clientes/explorador/tiendas", { ...t, activa: !t.activa });
      setTiendas((prev) => prev.map((x) => (x.id === t.id ? { ...x, activa: !t.activa } : x)));
      onOk?.(!t.activa ? `${t.nombre} activada en el explorador.` : `${t.nombre} desactivada.`);
    } catch (e) {
      onError?.(e?.message || "No se pudo actualizar la tienda.");
    } finally {
      setGuardandoId(null);
    }
  }

  const [porEliminar, setPorEliminar] = useState(null);
  async function eliminar(t) {
    setPorEliminar(null);
    try {
      await api.delete(`/stock-clientes/explorador/tiendas/${t.id}`);
      setTiendas((prev) => prev.filter((x) => x.id !== t.id));
      onOk?.(`${t.nombre} eliminada.`);
    } catch (e) {
      onError?.(e?.message || "No se pudo eliminar la tienda.");
    }
  }

  return (
    <section style={s.card}>
      <div style={s.infoNota}>
        <Globe size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          Estas son las páginas que consulta el <strong>Explorador de Precios</strong> del portal cliente.
          Solo funcionan tiendas <strong>Shopify</strong>, <strong>WooCommerce</strong> u{" "}
          <strong>Odoo</strong> con vitrina pública consultable — usa <strong>Probar</strong> antes de
          activar una nueva. Amsodent siempre va primera y no se puede desactivar.
        </span>
      </div>
      <div style={s.cardHead}>
        <strong style={{ fontSize: 14, color: "#0f172a" }}>
          {tiendas.length} tienda{tiendas.length === 1 ? "" : "s"} configurada{tiendas.length === 1 ? "" : "s"}
        </strong>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={s.btnGhost} onClick={cargarTiendas}>
            <RefreshCw size={14} /> Actualizar
          </button>
          <button style={s.btnPrimario} onClick={() => setModal({})}>
            <Plus size={15} /> Agregar tienda
          </button>
        </div>
      </div>

      {cargando ? (
        <div style={s.vacio}>Cargando…</div>
      ) : errorCarga ? (
        <div style={{ ...s.vacio, color: "#b91c1c" }}>{errorCarga}</div>
      ) : tiendas.length === 0 ? (
        <div style={s.vacio}>Sin tiendas configuradas. Usa «Agregar tienda».</div>
      ) : (
        <div style={s.tablaWrap}>
          <table style={s.tabla}>
            <thead>
              <tr>
                <th style={{ ...s.th, width: 54 }}>Orden</th>
                <th style={s.th}>Tienda</th>
                <th style={s.th}>URL</th>
                <th style={{ ...s.th, width: 100 }}>Tipo</th>
                <th style={{ ...s.th, width: 140 }}>Se ve en</th>
                <th style={{ ...s.th, width: 150 }}>Región</th>
                <th style={{ ...s.th, width: 110 }}>Estado</th>
                <th style={{ ...s.th, textAlign: "right", width: 150 }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {tiendas.map((t) => {
                const esPropia = t.id === "amsodent";
                return (
                  <tr key={t.id} style={s.tr}>
                    <td style={{ ...s.td, textAlign: "center", color: "#94a3b8", fontWeight: 700 }}>{t.orden}</td>
                    <td style={s.td}>
                      <span style={{ fontWeight: 700, color: esPropia ? TEAL_DARK : "#0f172a" }}>
                        {esPropia ? "★ " : ""}{t.nombre}
                      </span>
                      {/* La nota puede ser una advertencia (por qué la tienda
                          quedó inactiva) o un dato de contexto de una tienda que
                          sí funciona. El color no basta para distinguirlas —se
                          leyeron como fallas—, así que cada una lleva su ícono:
                          ⚠ la que avisa de un problema, ℹ la que solo informa. */}
                      {t.nota ? (
                        <div style={{ display: "flex", gap: 5, fontSize: 11.5, color: t.activa ? "#64748b" : "#b45309", marginTop: 3, lineHeight: 1.4, maxWidth: 320 }}>
                          <span aria-hidden="true" style={{ flexShrink: 0 }}>{t.activa ? "ℹ" : "⚠"}</span>
                          <span>{t.nota}</span>
                        </div>
                      ) : null}
                    </td>
                    <td style={{ ...s.td, fontSize: 12 }}>
                      <a href={t.base_url} target="_blank" rel="noopener noreferrer" style={{ color: "#475569" }}>
                        {String(t.base_url).replace(/^https:\/\//, "")}
                      </a>
                    </td>
                    <td style={s.td}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 9px", borderRadius: 999, ...TIPO_TIENDA[t.tipo]?.chip }}>
                        {TIPO_TIENDA[t.tipo]?.label || t.tipo}
                      </span>
                    </td>
                    {/* (2026-10-01) Ambito: el explorador vive en dos lugares
                        con publicos distintos -- el portal del cliente y la
                        plataforma interna -- y no siempre conviene mostrarle
                        al cliente las mismas tiendas que miramos nosotros. */}
                    <td style={s.td}>
                      {/* (2026-10-09) Listbox ajustado a la celda (antes se salía de ella). */}
                      <DropdownSelect
                        value={t.ambito || "ambos"}
                        onChange={(v) => cambiarAmbito(t, v)}
                        disabled={guardandoId === t.id}
                        options={AMBITOS_TIENDA}
                        minWidth={120}
                        style={{ width: 128, fontSize: 12.5 }}
                      />
                    </td>
                    <td style={{ ...s.td, fontSize: 12.5 }}>{t.region || <span style={{ color: "#94a3b8" }}>Todo Chile</span>}</td>
                    <td style={s.td}>
                      <button
                        type="button"
                        onClick={() => !esPropia && toggleActiva(t)}
                        disabled={esPropia || guardandoId === t.id}
                        title={esPropia ? "Amsodent siempre está activa" : t.activa ? "Desactivar del explorador" : "Activar en el explorador"}
                        style={{
                          fontSize: 11.5, fontWeight: 700, padding: "3px 11px", borderRadius: 999, border: "none",
                          cursor: esPropia ? "default" : "pointer",
                          background: t.activa ? "#dcfce7" : "#f1f5f9",
                          color: t.activa ? "#15803d" : "#64748b",
                          opacity: guardandoId === t.id ? 0.6 : 1,
                        }}
                      >
                        {t.activa ? "Activa" : "Inactiva"}
                      </button>
                    </td>
                    <td style={{ ...s.td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button type="button" title="Editar" onClick={() => setModal({ tienda: t })} style={{ background: "none", border: "none", cursor: "pointer", color: TEAL_DARK, padding: 5 }}>
                        <Pencil size={14} />
                      </button>
                      {!esPropia && (
                        <button type="button" title="Eliminar" onClick={() => setPorEliminar(t)} style={{ background: "none", border: "none", cursor: "pointer", color: "#b91c1c", padding: 5 }}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <ModalTiendaExplorador
          tienda={modal.tienda || null}
          onCerrar={() => setModal(null)}
          onHecho={(msg) => {
            setModal(null);
            onOk?.(msg);
            cargarTiendas();
          }}
          onError={onError}
        />
      )}
      <ConfirmModal
        open={!!porEliminar}
        title="Eliminar tienda del explorador"
        message={`Se eliminará la tienda ${porEliminar?.nombre || ""} del explorador de precios. Su histórico de precios se conserva.`}
        confirmText="Eliminar tienda"
        onConfirm={() => eliminar(porEliminar)}
        onCancel={() => setPorEliminar(null)}
      />
    </section>
  );
}

function ModalTiendaExplorador({ tienda, onCerrar, onHecho, onError }) {
  const [nombre, setNombre] = useState(tienda?.nombre || "");
  const [baseUrl, setBaseUrl] = useState(tienda?.base_url || "https://");
  const [tipo, setTipo] = useState(tienda?.tipo || "woo");
  const [orden, setOrden] = useState(tienda?.orden ?? 100);
  const [activa, setActiva] = useState(tienda ? tienda.activa !== false : true);
  const [nota, setNota] = useState(tienda?.nota || "");
  // (2026-10-09) Antes el modal no tenía «Se ve en» y al editar se perdía (volvía a «Los dos»).
  const [ambito, setAmbito] = useState(tienda?.ambito || "ambos");
  const [region, setRegion] = useState(tienda?.region || "");
  const [guardando, setGuardando] = useState(false);
  const [probando, setProbando] = useState(false);
  const [prueba, setPrueba] = useState(null); // resultado de "Probar"
  const esPropia = tienda?.id === "amsodent";

  async function probar() {
    setProbando(true);
    setPrueba(null);
    try {
      const r = await api.post("/stock-clientes/explorador/tiendas/probar", {
        tipo,
        base_url: baseUrl.trim(),
      });
      setPrueba(r);
    } catch (e) {
      setPrueba({ ok: false, error: e?.message || "No se pudo probar la tienda." });
    } finally {
      setProbando(false);
    }
  }

  async function guardar() {
    if (guardando) return;
    setGuardando(true);
    try {
      await api.post("/stock-clientes/explorador/tiendas", {
        id: tienda?.id,
        nombre: nombre.trim(),
        tipo,
        base_url: baseUrl.trim(),
        activa,
        orden: Number(orden),
        nota: nota.trim(),
        ambito,
        region: region || null,
      });
      onHecho?.(tienda ? "Tienda actualizada." : "Tienda agregada al explorador.");
    } catch (e) {
      onError?.(e?.message || "No se pudo guardar la tienda.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Overlay onCerrar={onCerrar}>
      <h2 style={s.modalTitle}>
        <Globe size={18} /> {tienda ? `Editar ${tienda.nombre}` : "Agregar tienda al explorador"}
      </h2>
      <div style={s.modalBody}>
        <label style={s.label}>Nombre</label>
        <input style={s.input} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Gexa Chile" maxLength={80} />

        <label style={{ ...s.label, marginTop: 12 }}>URL base (https://…)</label>
        <input style={s.input} value={baseUrl} onChange={(e) => { setBaseUrl(e.target.value); setPrueba(null); }} placeholder="https://gexachile.cl" maxLength={200} disabled={esPropia} />

        <label style={{ ...s.label, marginTop: 12 }}>Tipo de tienda</label>
        <DropdownSelect
          value={tipo}
          onChange={(v) => { setTipo(v); setPrueba(null); }}
          disabled={esPropia}
          options={[
            { value: "woo", label: "WooCommerce", detalle: "WordPress — /wp-json/wc/store" },
            { value: "shopify", label: "Shopify", detalle: "/search/suggest.json" },
            { value: "odoo", label: "Odoo", detalle: "eCommerce — vitrina /shop" },
            { value: "amsodent", label: "Web Amsodent", detalle: "Sitio propio — /catalogo y fichas de producto" },
          ]}
          className=""
          style={s.input}
        />

        <div style={{ display: "flex", gap: 12, marginTop: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label style={s.label}>Orden</label>
            <input style={{ ...s.input, width: 90 }} type="number" value={orden} onChange={(e) => setOrden(e.target.value)} disabled={esPropia} />
          </div>
          {!esPropia && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13, color: "#0f172a", paddingBottom: 9, cursor: "pointer" }}>
              <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} style={{ width: 16, height: 16 }} />
              Activa en el explorador
            </label>
          )}
        </div>

        <div style={{ display: "flex", gap: 12, marginTop: 12, flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 160px", minWidth: 0 }}>
            <label style={s.label}>Se ve en</label>
            <DropdownSelect value={ambito} onChange={setAmbito} options={AMBITOS_TIENDA} className="" style={s.input} />
          </div>
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>
            <label style={s.label}>Región a la que vende</label>
            <DropdownSelect
              value={region}
              onChange={setRegion}
              options={[{ value: "", label: "Todo Chile" }, ...Object.keys(REGIONES_CHILE).map((r) => ({ value: r, label: r }))]}
              className=""
              style={s.input}
            />
          </div>
        </div>
        <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 4 }}>
          Con región, la tienda solo se consulta para clientes de esa región (portal) o cuando en el explorador se elige esa región.
        </div>

        <label style={{ ...s.label, marginTop: 12 }}>Nota (opcional)</label>
        <input
          style={s.input}
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Ej: la protege Cloudflare, no se puede consultar"
          maxLength={400}
        />
        <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 4 }}>
          Queda a la vista en la lista: por qué una tienda está inactiva, o qué ojo hay que tener con
          una que sí funciona.
        </div>

        {/* Probar conexión: consulta real ("resina") contra la API del sitio */}
        <div style={{ marginTop: 14, padding: "10px 12px", border: "1px dashed #cbd5e1", borderRadius: 10, background: "#f8fafc" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <button type="button" style={s.btnGhost} onClick={probar} disabled={probando || !/^https:\/\/.+/.test(baseUrl.trim())}>
              <Zap size={14} /> {probando ? "Probando…" : "Probar conexión"}
            </button>
            <span style={{ fontSize: 11.5, color: "#94a3b8" }}>
              Hace una búsqueda real («resina») contra la API del sitio.
            </span>
          </div>
          {prueba && (
            <div style={{ marginTop: 8, fontSize: 12.5, color: prueba.ok && prueba.resultados > 0 ? "#15803d" : "#b91c1c", fontWeight: 600 }}>
              {prueba.ok && prueba.resultados > 0 ? (
                <>
                  ✓ Responde: {prueba.resultados} resultado{prueba.resultados === 1 ? "" : "s"} para «{prueba.consulta}»
                  {prueba.ejemplo ? ` — ej: ${prueba.ejemplo.nombre} ($${Number(prueba.ejemplo.precio).toLocaleString("es-CL")})` : ""}
                </>
              ) : prueba.ok ? (
                <>⚠ El sitio responde pero sin resultados para «{prueba.consulta}» — puede ser el tipo equivocado o un catálogo sin ese término.</>
              ) : (
                <>✕ No responde como {TIPO_TIENDA[tipo]?.label || tipo}: {prueba.error || "sin detalle"}. Prueba con otro tipo o descarta el sitio.</>
              )}
            </div>
          )}
        </div>
      </div>
      <div style={s.modalFooter}>
        <button style={s.btnGhost} onClick={onCerrar}>Cancelar</button>
        <button style={s.btnPrimario} onClick={guardar} disabled={guardando || !nombre.trim() || !/^https:\/\/.+/.test(baseUrl.trim())}>
          {guardando ? "Guardando…" : "Guardar tienda"}
        </button>
      </div>
    </Overlay>
  );
}

const s = {
  page: { padding: "24px 28px", maxWidth: 1100, margin: "0 auto" },
  header: { display: "flex", alignItems: "center", gap: 16, marginBottom: 22 },
  headIcon: {
    width: 46,
    height: 46,
    borderRadius: 12,
    background: "#e8f7f7",
    color: TEAL,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  title: { margin: 0, fontSize: 21, fontWeight: 800, color: "#0f172a" },
  sub: { margin: "3px 0 0", fontSize: 13.5, color: "#64748b", maxWidth: 620 },
  tabs: { display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 16, borderBottom: "1px solid #e2e8f0" },
  tab: {
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    padding: "10px 12px",
    background: "transparent",
    border: "none",
    borderBottom: "2px solid transparent",
    color: "#64748b",
    fontSize: 13.5,
    fontWeight: 600,
    cursor: "pointer",
  },
  tabActiva: { color: TEAL, borderBottom: `2px solid ${TEAL}` },
  badge: {
    background: "#ef4444",
    color: "#fff",
    fontSize: 11,
    fontWeight: 800,
    borderRadius: 999,
    padding: "1px 7px",
    marginLeft: 2,
  },
  card: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 14,
    overflow: "hidden",
    boxShadow: "0 2px 8px rgba(15,23,42,0.04)",
  },
  cardHead: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "14px 16px",
    borderBottom: "1px solid #f1f5f9",
    justifyContent: "space-between",
    flexWrap: "wrap",
  },
  infoNota: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    padding: "11px 16px",
    background: "#e8f7f7",
    borderBottom: "1px solid #b2e4e5",
    fontSize: 12.5,
    color: TEAL_DARK,
    lineHeight: 1.5,
  },
  searchWrap: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    borderRadius: 10,
    padding: "8px 12px",
    flex: 1,
    minWidth: 220,
  },
  searchInput: { border: "none", outline: "none", background: "transparent", fontSize: 14, flex: 1, color: "#0f172a" },
  vacio: { padding: "44px 20px", textAlign: "center", color: "#94a3b8", fontSize: 14 },
  tablaWrap: { overflowX: "auto" },
  tabla: { width: "100%", borderCollapse: "collapse" },
  th: {
    textAlign: "left",
    padding: "11px 16px",
    fontSize: 11,
    fontWeight: 700,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    background: "#f8fafc",
    borderBottom: "1px solid #f1f5f9",
    whiteSpace: "nowrap",
  },
  tr: { borderBottom: "1px solid #f8fafc" },
  td: { padding: "12px 16px", fontSize: 13.5, color: "#334155", verticalAlign: "middle" },
  estadoChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "3px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 700,
  },
  tempChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "3px 8px",
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    background: "#eff6ff",
    color: "#1d4ed8",
    marginLeft: 6,
  },
  accBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "6px 10px",
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    borderRadius: 8,
    fontSize: 12.5,
    fontWeight: 600,
    color: "#334155",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  listaRec: { display: "flex", flexDirection: "column", gap: 10, padding: 14 },
  recCard: { border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#fff" },
  recTop: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" },
  recContacto: {
    display: "flex",
    gap: 16,
    flexWrap: "wrap",
    fontSize: 12.5,
    color: "#475569",
    marginTop: 8,
  },
  recMensaje: {
    marginTop: 8,
    padding: 10,
    background: "#f8fafc",
    borderRadius: 8,
    fontSize: 13,
    color: "#334155",
    whiteSpace: "pre-wrap",
  },

  btnPrimario: {
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    padding: "10px 16px",
    background: TEAL,
    color: "#fff",
    border: "none",
    borderRadius: 10,
    fontSize: 13.5,
    fontWeight: 700,
    cursor: "pointer",
  },
  btnPrimarioSm: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "7px 12px",
    background: TEAL,
    color: "#fff",
    border: "none",
    borderRadius: 8,
    fontSize: 12.5,
    fontWeight: 700,
    cursor: "pointer",
  },
  btnGhost: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "8px 12px",
    background: "#fff",
    color: "#334155",
    border: "1px solid #e2e8f0",
    borderRadius: 8,
    fontSize: 12.5,
    fontWeight: 600,
    cursor: "pointer",
  },
  linkBtn: {
    background: "transparent",
    border: "none",
    color: TEAL,
    fontWeight: 600,
    fontSize: 13,
    cursor: "pointer",
  },

  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.55)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    zIndex: 1000,
  },
  modal: {
    position: "relative",
    width: "100%",
    maxWidth: 480,
    maxHeight: "92vh",
    overflowY: "auto",
    background: "#fff",
    borderRadius: 16,
    padding: "22px 22px 20px",
    boxShadow: "0 24px 60px rgba(15,23,42,0.3)",
  },
  modalClose: {
    position: "absolute",
    top: 14,
    right: 14,
    width: 30,
    height: 30,
    borderRadius: 8,
    background: "#f1f5f9",
    border: "none",
    color: "#64748b",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    margin: "0 0 14px",
    fontSize: 17,
    fontWeight: 800,
    color: "#0f172a",
  },
  modalBody: { display: "flex", flexDirection: "column", gap: 4 },
  modalFooter: { display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 },
  label: { fontSize: 12, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 },
  input: {
    width: "100%",
    padding: "10px 12px",
    border: "1.5px solid #e2e8f0",
    borderRadius: 10,
    fontSize: 14,
    color: "#0f172a",
    outline: "none",
  },
  verBtn: {
    position: "absolute",
    right: 6,
    top: "50%",
    transform: "translateY(-50%)",
    background: "transparent",
    border: "none",
    color: "#94a3b8",
    cursor: "pointer",
    padding: 6,
  },
  hintMini: { fontSize: 12, color: "#94a3b8", marginTop: 6 },
  resultados: {
    marginTop: 8,
    border: "1px solid #e2e8f0",
    borderRadius: 10,
    overflow: "hidden",
    maxHeight: 240,
    overflowY: "auto",
  },
  resItem: {
    display: "block",
    width: "100%",
    textAlign: "left",
    padding: "10px 12px",
    background: "#fff",
    border: "none",
    borderBottom: "1px solid #f1f5f9",
    cursor: "pointer",
  },
  clienteSel: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: 12,
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    borderRadius: 10,
    marginBottom: 12,
  },
  warnBox: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    padding: "10px 12px",
    background: "#fffbeb",
    border: "1px solid #fde68a",
    borderRadius: 10,
    fontSize: 12.5,
    color: "#92400e",
    marginBottom: 12,
  },
  vigRow: { display: "flex", gap: 8 },
  vigBtn: {
    flex: 1,
    padding: "10px 8px",
    border: "1.5px solid #e2e8f0",
    background: "#fff",
    borderRadius: 10,
    fontSize: 13,
    fontWeight: 600,
    color: "#475569",
    cursor: "pointer",
  },
  vigBtnOn: { borderColor: TEAL, background: "#e8f7f7", color: TEAL },
  checkRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 13,
    color: "#334155",
    marginTop: 12,
    cursor: "pointer",
  },
  errBox: {
    marginTop: 12,
    padding: "10px 12px",
    background: "#fef2f2",
    border: "1px solid #fecaca",
    borderRadius: 8,
    fontSize: 13,
    color: "#991b1b",
  },
};
