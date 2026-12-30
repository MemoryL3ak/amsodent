import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Check, ChevronDown, Copy, Mail, Phone, RefreshCw, RotateCcw, Search, UserPlus } from "lucide-react";
import { api } from "../lib/api";
import DropdownSelect from "./ui/DropdownSelect";
import ConfirmModal from "./ConfirmModal";
import { RUTA_SOLICITAR_ACCESO, RUTA_SOLICITAR_DEMO, nombreCompra, nombreInteres, nombreTipo, rutVisual } from "../lib/solicitudAccesoPortal";

/* ── Acceso Portal Clientes → «Solicitudes y demos» (2026-12-22) ─────────────
   Pedido de Ariel: el portal del cliente tiene un enlace para solicitar acceso
   que lleva a un formulario. Aquí se revisa lo que llega: los datos de quien
   pide, si el RUT ya es cliente y si ya tiene acceso.
     · El RUT ya es cliente → «Habilitar acceso» (abre la ventana de siempre).
     · No es cliente → «Crear cliente» con los datos ya puestos; al volver, el
       botón pasa a «Habilitar acceso».
   Habilitar deja la solicitud aprobada. Rechazar solo la cierra aquí: no se
   le escribe a nadie.
   (2026-12-29) También llegan las de «Solicitar demo gratis» (clase «demo»):
   se contacta a la persona y se marca atendida; si después quiere entrar, los
   mismos botones crean el cliente o habilitan su acceso. */
const ESTADOS = {
  pendiente: { texto: "Pendiente", clase: "badge-warning" },
  aprobada: { texto: "Aprobada", clase: "badge-success" },
  rechazada: { texto: "Rechazada", clase: "badge-neutral" },
};
const estadoDe = (s) => (s.clase === "demo" && s.estado === "aprobada" ? { ...ESTADOS.aprobada, texto: "Atendida" } : ESTADOS[s.estado] || ESTADOS.pendiente);
const ACCESO = { habilitado: "ya tiene acceso vigente", expirado: "su acceso expiró", deshabilitado: "su acceso está deshabilitado" };
const POR_PAGINA = 12;
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const fecha = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

function Dato({ titulo, children }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{titulo}</div>
      <div style={{ fontSize: 13, overflowWrap: "anywhere" }}>{children || "—"}</div>
    </div>
  );
}

export default function SolicitudesAccesoPortal({ datos, cargando, onRecargar, onHabilitar, setToast }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState("pendiente");
  const [clase, setClase] = useState(""); // "" | "acceso" | "demo"
  const [abierta, setAbierta] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [rechazar, setRechazar] = useState(null); // { solicitud, nota }
  const [ocupado, setOcupado] = useState(null);

  const todas = useMemo(() => datos?.solicitudes || [], [datos]);
  const deClase = useMemo(() => (clase ? todas.filter((s) => (s.clase === "demo" ? "demo" : "acceso") === clase) : todas), [todas, clase]);
  const cuenta = useMemo(() => deClase.reduce((m, s) => ({ ...m, [s.estado]: (m[s.estado] || 0) + 1 }), {}), [deClase]);
  const lista = useMemo(() => {
    const t = sinTildes(q.trim());
    const soloDigitos = t.replace(/[^0-9k]/g, "");
    return deClase.filter((s) => (!estado || s.estado === estado) && (!t || sinTildes(`${s.razon_social} ${s.contacto_nombre} ${s.contacto_email} ${s.comuna}`).includes(t) || (soloDigitos.length >= 3 && s.rut.includes(soloDigitos))));
  }, [deClase, q, estado]);
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pag = Math.min(pagina, paginas);

  async function resolver(s, nuevo, nota) {
    setOcupado(s.id);
    try {
      await api.put(`/stock-clientes/accesos/solicitudes/${s.id}`, { estado: nuevo, ...(nota !== undefined ? { nota } : {}) });
      setToast({ type: "success", message: nuevo === "rechazada" ? "Solicitud rechazada. No se le envió ningún aviso a quien la pidió." : nuevo === "aprobada" ? (s.clase === "demo" ? "Demo marcada como atendida." : "Solicitud marcada como aprobada.") : "La solicitud volvió a quedar pendiente." });
      await onRecargar();
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo guardar." });
    } finally {
      setOcupado(null);
      setRechazar(null);
    }
  }

  function crearCliente(s) {
    navigate("/clientes/nuevo", {
      state: {
        desdeSolicitud: {
          rut: rutVisual(s.rut), nombre: s.razon_social, giro: s.giro || "", region: s.region || "", comuna: s.comuna || "", direccion: s.direccion || "",
          contacto: s.contacto_nombre, email: s.contacto_email, telefono: s.contacto_telefono, tipo_cliente: s.tipo === "salud_publica" ? "Entidad Pública" : "Cliente Particular",
        },
      },
    });
  }

  async function copiarEnlace(ruta) {
    const enlace = `${window.location.origin}${ruta}`;
    try {
      await navigator.clipboard.writeText(enlace);
      setToast({ type: "success", message: `Enlace copiado: ${enlace}` });
    } catch {
      setToast({ type: "warning", message: `Copia a mano: ${enlace}` });
    }
  }

  if (datos && datos.listo === false) return <div className="sol-acceso-aviso">{datos.mensaje || "No se pudieron leer las solicitudes."}</div>;
  return (
    <section className="surface sol-acceso">
      <div className="sol-acceso-barra">
        <span className="sol-acceso-buscar">
          <Search size={14} />
          <input className="input" value={q} onChange={(e) => { setQ(e.target.value); setPagina(1); }} placeholder="Empresa, RUT, contacto o correo…" aria-label="Buscar solicitudes" />
        </span>
        <DropdownSelect
          value={clase}
          onChange={(v) => { setClase(v); setPagina(1); }}
          minWidth={150}
          style={{ width: 160 }}
          options={[{ value: "", label: "Acceso y demos" }, { value: "acceso", label: "Solo acceso" }, { value: "demo", label: "Solo demos" }]}
        />
        <DropdownSelect
          value={estado}
          onChange={(v) => { setEstado(v); setPagina(1); }}
          minWidth={180}
          style={{ width: 190 }}
          options={[{ value: "pendiente", label: `Pendientes (${cuenta.pendiente || 0})` }, { value: "aprobada", label: `${clase === "demo" ? "Atendidas" : clase ? "Aprobadas" : "Aprobadas y atendidas"} (${cuenta.aprobada || 0})` }, { value: "rechazada", label: `Rechazadas (${cuenta.rechazada || 0})` }, { value: "", label: `Todas (${deClase.length})` }]}
        />
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copiarEnlace(RUTA_SOLICITAR_ACCESO)} title="Copiar el enlace del formulario para solicitar acceso"><Copy size={13} /> Enlace de acceso</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copiarEnlace(RUTA_SOLICITAR_DEMO)} title="Copiar el enlace del formulario para solicitar una demo"><Copy size={13} /> Enlace de demo</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRecargar} disabled={cargando}><RefreshCw size={13} className={cargando ? "spin" : ""} /> Actualizar</button>
      </div>

      {!lista.length && (
        <div className="sol-acceso-vacio">
          {cargando && !todas.length ? "Cargando…" : todas.length ? "Ninguna solicitud calza con el filtro." : "Todavía no hay solicitudes. Llegan de «Solicitar acceso» y «Solicitar demo gratis», en el ingreso del portal."}
        </div>
      )}
      {lista.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA).map((s) => {
        const e = estadoDe(s);
        const demo = s.clase === "demo";
        const tono = demo ? "btn-secondary" : "btn-primary"; // en una demo, lo principal es atenderla
        const ver = abierta === s.id;
        const pendiente = s.estado === "pendiente";
        return (
          <article key={s.id} className="sol-acceso-fila">
            <div className="sol-acceso-cabeza">
              <button type="button" className="sol-acceso-quien" aria-expanded={ver} onClick={() => setAbierta(ver ? null : s.id)}>
                <ChevronDown size={16} style={{ transform: ver ? "none" : "rotate(-90deg)", flexShrink: 0, marginTop: 2 }} />
                <span style={{ minWidth: 0 }}>
                  <b>{s.razon_social}</b> <span className="sol-suave">{rutVisual(s.rut)}</span>
                  <span className="sol-suave" style={{ display: "block" }}>{[nombreTipo(s.tipo), s.comuna, fecha(s.created_at)].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
              {demo && <span className="badge badge-primary">Demo</span>}
              <span className={`badge ${e.clase}`}>{e.texto}</span>
              <span className="sol-acceso-botones">
                {pendiente && demo && <button type="button" className="btn btn-primary btn-sm" disabled={ocupado != null} onClick={() => resolver(s, "aprobada")} title="Ya se contactó a la persona o se hizo la demo"><Check size={13} /> Marcar atendida</button>}
                {pendiente && (s.cliente
                  ? <button type="button" className={`btn ${tono} btn-sm`} disabled={ocupado != null} onClick={() => onHabilitar(s)}><UserPlus size={13} /> {s.acceso === "habilitado" ? "Volver a habilitar" : "Habilitar acceso"}</button>
                  : <button type="button" className={`btn ${tono} btn-sm`} disabled={ocupado != null} onClick={() => crearCliente(s)} title="Abre «Crear cliente» con estos datos; al volver podrás habilitar el acceso"><UserPlus size={13} /> Crear cliente</button>)}
                {pendiente && <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado != null} onClick={() => setRechazar({ solicitud: s, nota: "" })}>Rechazar</button>}
                {!pendiente && <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado != null} onClick={() => resolver(s, "pendiente")} title="Volver a dejarla pendiente"><RotateCcw size={13} /> Reabrir</button>}
              </span>
            </div>
            <div className="sol-acceso-situacion">
              {s.cliente
                ? <span>Ya es cliente{s.cliente.nombre && sinTildes(s.cliente.nombre) !== sinTildes(s.razon_social) ? <> (<b>{s.cliente.nombre}</b>)</> : ""}{s.acceso ? `: ${ACCESO[s.acceso]}` : ", sin acceso al portal"}.</span>
                : <span>El RUT no está en Clientes{s.ya_compra ? ", aunque dice que ya compra en Amsodent" : ""}.</span>}
              {s.correo_distinto && (
                <span className="sol-acceso-alerta"><AlertTriangle size={13} /> <span>El correo no es el que tiene registrado el cliente ({s.cliente.email}). Confirma con el cliente antes de habilitar.</span></span>
              )}
            </div>
            {ver && (
              <div className="sol-acceso-detalle">
                <Dato titulo="Contacto">{[s.contacto_nombre, s.contacto_cargo].filter(Boolean).join(" · ")}</Dato>
                <Dato titulo="Correo"><a href={`mailto:${s.contacto_email}`} className="table-link"><Mail size={12} style={{ verticalAlign: "-2px" }} /> {s.contacto_email}</a></Dato>
                <Dato titulo="Teléfono"><a href={`tel:${s.contacto_telefono.replace(/\s/g, "")}`} className="table-link"><Phone size={12} style={{ verticalAlign: "-2px" }} /> {s.contacto_telefono}</a></Dato>
                {!demo && <Dato titulo="Giro">{s.giro}</Dato>}
                <Dato titulo={demo ? "Ubicación" : "Dirección"}>{[s.direccion, s.comuna, s.region].filter(Boolean).join(", ")}</Dato>
                {!demo && (
                  <>
                    <Dato titulo="Sucursales">{s.sucursales}</Dato>
                    <Dato titulo="¿Ya compra en Amsodent?">{s.ya_compra == null ? "" : s.ya_compra ? "Sí" : "Todavía no"}</Dato>
                    <Dato titulo="Compra mensual de insumos">{nombreCompra(s.compra_mensual)}</Dato>
                  </>
                )}
                <Dato titulo={demo ? "Le gustaría ver" : "Quiere usar el portal para"}>{(s.intereses || []).map(nombreInteres).filter(Boolean).join(", ")}</Dato>
                {s.mensaje && <div style={{ gridColumn: "1 / -1" }}><Dato titulo="Mensaje"><span style={{ whiteSpace: "pre-wrap" }}>{s.mensaje}</span></Dato></div>}
                {(s.resuelta_por || s.nota_interna) && (
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Dato titulo={`${e.texto} ${s.resuelta_por ? `por ${s.resuelta_por}` : ""}${s.resuelta_at ? ` el ${fecha(s.resuelta_at)}` : ""}`}>{s.nota_interna || "Sin nota"}</Dato>
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}
      {lista.length > POR_PAGINA && (
        <div className="sol-acceso-paginas">
          <span>{(pag - 1) * POR_PAGINA + 1}–{Math.min(pag * POR_PAGINA, lista.length)} de {lista.length}</span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={pag <= 1} onClick={() => setPagina(pag - 1)}>Anterior</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={pag >= paginas} onClick={() => setPagina(pag + 1)}>Siguiente</button>
        </div>
      )}

      <ConfirmModal
        open={!!rechazar}
        title="Rechazar la solicitud"
        confirmText="Rechazar"
        confirmTone="warning"
        onCancel={() => setRechazar(null)}
        onConfirm={() => resolver(rechazar.solicitud, "rechazada", rechazar.nota)}
        confirmDisabled={ocupado != null}
        message={rechazar ? (
          <span style={{ display: "block" }}>
            La solicitud de <b>{rechazar.solicitud.razon_social}</b> queda cerrada. No se le envía ningún aviso: si corresponde, contáctalo tú.
            <label style={{ display: "block", marginTop: 10 }}>
              <span style={{ display: "block", fontSize: 12.5, marginBottom: 4 }}>Motivo (solo lo ve el equipo)</span>
              <textarea className="input" rows={3} maxLength={1000} value={rechazar.nota} onChange={(ev) => setRechazar({ ...rechazar, nota: ev.target.value })} style={{ width: "100%", height: "auto", resize: "vertical", padding: "8px 10px" }} />
            </label>
          </span>
        ) : null}
      />
    </section>
  );
}
