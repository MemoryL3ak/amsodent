import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardCheck, X, ExternalLink, Check, ShoppingCart, PackageX, Paperclip, Download, MessageSquareWarning, Banknote, UserPlus, Flag } from "lucide-react";
import { api } from "../lib/api";
import { avisoConRespaldo, descargarRespaldoQuiebre } from "../lib/respaldoQuiebre";
import { supabase } from "../lib/supabase";
import { useUnsavedChanges } from "../context/UnsavedChangesContext";

/* (2026-11-04) Ventana flotante para el dueño de la cotización cuando OTRA
   persona carga una orden de compra en ella. El backend deja el aviso
   `oc_cargada` en la campana (y manda el correo); acá se muestra apenas llega
   (realtime sobre `notificaciones`, con sondeo de respaldo) y se queda hasta
   que la persona la atiende: «Ver cotización» abre el detalle y «Entendido»
   solo la marca leída. No tapa la pantalla: va abajo a la derecha, como el
   aviso del chat, y si hay varias se muestran de a una. */

const POLL_MS = 45_000;

/* (2026-11-05) La misma ventana avisa también los pedidos que llegan del
   portal del cliente, al administrador y al dueño de la cartera (pedido de
   Ariel). Es una sola cola, de a un aviso, para que no se monten dos ventanas
   en la misma esquina. Los avisos del portal solo saltan si son recientes:
   los antiguos sin leer se quedan en la campana y no inundan la pantalla. */
const RECIENTE_MS = 72 * 3600 * 1000;
const esReciente = (n) => Date.now() - new Date(n?.creado_at || 0).getTime() < RECIENTE_MS;
const pedidoPortal = (titulo) => ({
  titulo,
  aria: titulo,
  Icono: ShoppingCart,
  valido: (n) => !!n?.metadata?.solicitud_id && esReciente(n),
  quien: (m) => m.razon_social || m.rut_formateado || "Cliente del portal",
  datos: (m) => [
    ["Pedido", `N° ${m.solicitud_id}`],
    Number(m.total_items) > 0 ? ["Productos", m.total_items] : null,
    m.rut_formateado ? ["RUT", m.rut_formateado] : null,
  ],
  destino: (n) => `/pedidos-portal?pedido=${n.metadata.solicitud_id}`,
  boton: "Ver pedido",
});
/* (2026-12-03) Avisos de Postventa: solicitud a tu cargo, asignación y avance
   del ticket que levantaste. Solo los recientes (los viejos sin leer se quedan
   en la campana). `tituloDe` permite un título según lo que pasó. */
const TITULO_AVANCE = {
  tomada: "Tu solicitud de postventa está en gestión",
  accion: "Acción registrada en tu solicitud de postventa",
  comentario: "Comentario en tu solicitud de postventa",
  resuelta: "Tu solicitud de postventa fue resuelta",
  rechazada: "Tu solicitud de postventa fue rechazada",
  reabierta: "Tu solicitud de postventa se reabrió",
  responsable: "Tu solicitud de postventa ya tiene responsable",
};
const postventa = (titulo, tituloDe) => ({
  titulo,
  tituloDe,
  aria: titulo,
  Icono: MessageSquareWarning,
  valido: (n) => !!n?.metadata?.solicitud_id && esReciente(n),
  quien: (m) => m.cliente || m.cliente_rut_formateado || "Cliente",
  datos: (m) => [
    ["Solicitud", `N° ${m.solicitud_id}`],
    m.categoria_nombre ? ["Categoría", m.categoria_nombre] : null,
    m.accion ? ["Acción", `${m.accion}${m.documento_numero ? ` N° ${m.documento_numero}` : ""}`] : null,
    m.responsable ? ["Responsable", m.responsable] : null,
    m.por ? ["Por", m.por] : null,
  ],
  destino: (n) => n.link || `/postventa?solicitud=${n.metadata.solicitud_id}`,
  boton: "Ver solicitud",
});
/* (2026-12-03) Pagos a proveedores: la solicitud nueva salta a quienes pagan
   (Ruth y Damaris) y cada avance a quien la pidió. La metadata la arma
   pagos-proveedores.service.ts (`campana`). */
const TITULO_PAGO = {
  tomada: "Tu solicitud de pago está en gestión",
  pagada: "Tu solicitud de pago fue pagada",
  rechazada: "Tu solicitud de pago fue rechazada",
  reabierta: "Tu solicitud de pago se reabrió",
  comentario: "Comentario en una solicitud de pago",
};
const pagoProveedor = (titulo, tituloDe) => ({
  titulo,
  tituloDe,
  aria: titulo,
  Icono: Banknote,
  valido: (n) => !!n?.metadata?.pago_id && esReciente(n),
  quien: (m) => m.proveedor || "Proveedor",
  datos: (m) => [
    ["Solicitud", `N° ${m.pago_id}`],
    Number(m.monto) > 0 ? ["Monto", clp(m.monto)] : null,
    m.fecha_vencimiento ? ["Vence", fechaCorta(m.fecha_vencimiento)] : null,
    m.prioridad === "urgente" ? ["Prioridad", "Urgente"] : null,
    m.solicitada_por_nombre ? ["Pedida por", m.solicitada_por_nombre] : null,
  ],
  destino: (n) => n.link || `/pagos-proveedores?pago=${n.metadata.pago_id}`,
  boton: "Ver solicitud",
});
const TIPOS = {
  oc_cargada: {
    titulo: "Orden de compra cargada",
    aria: "Orden de compra cargada en tu cotización",
    Icono: ClipboardCheck,
    valido: (n) => !!n?.metadata?.licitacion_id,
    quien: (m) => m.cargado_por_nombre || m.cargado_por || "Otro usuario",
    datos: (m) => [
      m.numero ? ["N° OC", m.numero] : null,
      Number(m.monto) > 0 ? ["Monto neto", clp(m.monto)] : null,
      m.fecha_oc ? ["Fecha OC", fechaCorta(m.fecha_oc)] : null,
    ],
    destino: (n) => n.link || `/detalle/${n.metadata.licitacion_id}`,
    boton: "Ver cotización",
  },
  /* (2026-11-06) Quiebre de stock declarado en Gestión de compras: salta al
     vendedor de cada cotización que tiene ese producto por despachar. */
  quiebre_stock: {
    titulo: "Quiebre de stock",
    aria: "Quiebre de stock en un producto de tu cotización",
    Icono: PackageX,
    valido: (n) => !!n?.metadata?.licitacion_id && esReciente(n),
    quien: (m) => m.cliente || `Cotización #${m.licitacion_id}`,
    datos: (m) => [
      ["Cotización", `#${m.licitacion_id}`],
      m.sku ? ["SKU", m.sku] : null,
      Number(m.pendiente) > 0 ? ["Por despachar", Number(m.pendiente).toLocaleString("es-CL")] : null,
      m.fecha_estimada ? ["Reposición", fechaCorta(m.fecha_estimada)] : null,
    ],
    destino: (n) => n.link || `/detalle/${n.metadata.licitacion_id}`,
    boton: "Ver cotización",
  },
  stock_solicitud_cotizacion: pedidoPortal("Nuevo pedido del portal"),
  pedido_portal_aprobado: pedidoPortal("Pedido del portal aprobado"),
  // (2026-11-09) El cliente respondió y el pedido vuelve a nuestras manos.
  pedido_portal_conforme: pedidoPortal("El cliente aceptó la cotización"),
  pedido_portal_observacion_respondida: pedidoPortal("El cliente respondió la observación"),
  // (2026-11-09) Pago por el link fijo de Webpay: hay que verificarlo y registrarlo.
  pedido_portal_pago_informado: pedidoPortal("El cliente informó su pago"),
  /* (2026-12-03) Postventa, pedidos de Ariel: «Al asignar un responsable en
     postventa, levantar notificación al usuario (tipo popup)» y «Generar una
     notificación a la persona que levantó el ticket de postventa […] mediante
     popup». La metadata la arma postventa.service.ts (`campana`). */
  postventa_solicitud: postventa("Solicitud de postventa a tu cargo", (m) => (m.sin_responsable ? "Solicitud de postventa sin responsable" : "Solicitud de postventa a tu cargo")),
  postventa_asignada: postventa("Te asignaron una solicitud de postventa"),
  postventa_avance: postventa("Novedad en tu solicitud de postventa", (m) => TITULO_AVANCE[m.evento] || "Novedad en tu solicitud de postventa"),
  pago_proveedor_solicitud: pagoProveedor("Nueva solicitud de pago a proveedor", (m) => (m.evento === "comentario" ? "Comentario en una solicitud de pago" : m.prioridad === "urgente" ? "Solicitud de pago URGENTE" : "Nueva solicitud de pago a proveedor")),
  pago_proveedor_estado: pagoProveedor("Novedad en tu solicitud de pago", (m) => TITULO_PAGO[m.evento] || "Novedad en tu solicitud de pago"),
  /* (2026-12-17) Fin del ciclo de una campaña de Comunidad, pedido de Ariel:
     «debe dar la opción de asignar a ejecutivo. Debe levantar una
     alerta/notificación». Salta al ejecutivo al que le asignaron contactos y a
     quien lleva la campaña cuando ya no queda nadie en curso. La metadata la
     arma campanas-asignacion.ts. */
  campana_asignada: {
    titulo: "Te asignaron un contacto de campaña",
    tituloDe: (m) => (Number(m.total) > 1 ? `Te asignaron ${m.total} contactos de campaña` : "Te asignaron un contacto de campaña"),
    aria: "Contactos de campaña asignados",
    Icono: UserPlus,
    valido: (n) => !!n?.metadata?.campana_id && esReciente(n),
    quien: (m) => m.por_nombre || m.por || "Comunidad",
    datos: (m) => [
      m.campana ? ["Campaña", m.campana] : null,
      Number(m.total) === 1 && m.telefono ? ["Teléfono", m.telefono] : null,
      m.como_termino ? ["Terminó", m.como_termino] : null,
      m.nota ? ["Nota", m.nota.length > 60 ? `${m.nota.slice(0, 60)}…` : m.nota] : null,
    ],
    destino: (n) => n.link || `/contactos-campana?campana=${n.metadata.campana_id}`,
    boton: "Ver contactos",
  },
  campana_ciclo_terminado: {
    titulo: "La campaña terminó su ciclo",
    aria: "Una campaña terminó su ciclo",
    Icono: Flag,
    valido: (n) => !!n?.metadata?.campana_id && esReciente(n),
    quien: (m) => m.campana || "Flujo de campaña",
    datos: (m) => [
      ["Respondieron", `${m.respondieron}${m.tasa_respuesta == null ? "" : ` (${m.tasa_respuesta} %)`}`],
      ["Sin respuesta", m.cerrados],
      Number(m.sin_asignar) > 0 ? ["Por asignar", m.sin_asignar] : null,
    ],
    destino: (n) => n.link || `/comunidad-registros?vista=flujo&campana=${n.metadata.campana_id}`,
    boton: "Asignar a ejecutivo",
  },
};

const clp = (n) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;

function fechaCorta(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

function haceCuanto(iso) {
  const d = new Date(iso || "");
  if (Number.isNaN(d.getTime())) return "";
  const min = Math.floor((Date.now() - d.getTime()) / 60000);
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return d.toLocaleDateString("es-CL");
}

export default function AvisoOcCargada() {
  const [pendientes, setPendientes] = useState([]);
  // (2026-11-09) Descarga del respaldo de un quiebre de stock: { id del aviso, bajando, error }.
  const [respaldo, setRespaldo] = useState({ id: null, bajando: false, error: "" });
  const atendidasRef = useRef(new Set());
  const { requestNavigation } = useUnsavedChanges();

  const cargar = useCallback(async () => {
    try {
      const r = await api.get("/notificaciones?soloNoLeidas=true");
      const lista = (Array.isArray(r) ? r : []).filter(
        (n) => TIPOS[n?.tipo]?.valido(n) && !atendidasRef.current.has(n.id),
      );
      setPendientes(lista);
    } catch {
      // silencioso: una ventana de aviso no puede romper la app
    }
  }, []);

  useEffect(() => {
    cargar();
    const id = setInterval(cargar, POLL_MS);
    return () => clearInterval(id);
  }, [cargar]);

  // Realtime: la ventana aparece al instante cuando el backend inserta el aviso.
  useEffect(() => {
    let canal = null;
    let cancelado = false;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const email = data?.session?.user?.email?.toLowerCase();
      if (!email || cancelado) return;
      canal = supabase
        .channel(`oc-cargada-${email}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "notificaciones", filter: `user_email=eq.${email}` },
          (payload) => {
            if (TIPOS[payload?.new?.tipo]) cargar();
          },
        )
        .subscribe();
    })();
    return () => {
      cancelado = true;
      if (canal) supabase.removeChannel(canal);
    };
  }, [cargar]);

  async function marcarLeida(id) {
    atendidasRef.current.add(id);
    setPendientes((prev) => prev.filter((n) => n.id !== id));
    try {
      await api.post(`/notificaciones/${id}/leer`, {});
    } catch {
      // si falla, al menos queda atendida en esta sesión
    }
  }

  const actual = pendientes[0] || null;
  if (!actual) return null;

  const m = actual.metadata || {};
  const cfg = TIPOS[actual.tipo];
  const Icono = cfg.Icono;
  const quien = cfg.quien(m);
  const restantes = pendientes.length - 1;
  const datos = cfg.datos(m).filter(Boolean);

  function verCotizacion() {
    const destino = cfg.destino(actual);
    marcarLeida(actual.id);
    requestNavigation(destino);
  }

  // No marca leído: el aviso sigue a la vista hasta «Entendido» o «Ver cotización».
  async function bajarRespaldo() {
    const id = actual.id;
    setRespaldo({ id, bajando: true, error: "" });
    try {
      await descargarRespaldoQuiebre(m.quiebre_id);
      setRespaldo({ id, bajando: false, error: "" });
    } catch (e) {
      setRespaldo({ id, bajando: false, error: e?.message || "No se pudo descargar el respaldo." });
    }
  }
  const estadoRespaldo = respaldo.id === actual.id ? respaldo : { bajando: false, error: "" };

  const ventana = (
    <div
      role="dialog"
      aria-live="polite"
      aria-label={cfg.aria}
      data-tipo={actual.tipo}
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        zIndex: 10600,
        width: 400,
        maxWidth: "calc(100vw - 32px)",
        background: "var(--surface, #fff)",
        border: "1px solid var(--border, #e2e8f0)",
        borderRadius: 14,
        boxShadow: "0 24px 50px rgba(15,23,42,.22), 0 4px 10px rgba(15,23,42,.06)",
        overflow: "hidden",
        animation: "aviso-oc-in .22s ease-out",
      }}
    >
      <style>{`
        @keyframes aviso-oc-in {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .aviso-oc-btn:hover { filter: brightness(.96); }
      `}</style>

      {/* Encabezado con el gradiente de marca */}
      <div
        style={{
          background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%)",
          color: "#fff",
          padding: "12px 14px",
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 9,
            background: "rgba(255,255,255,.18)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <Icono size={17} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ display: "block", fontSize: 14, lineHeight: 1.2 }}>{cfg.tituloDe ? cfg.tituloDe(m) : cfg.titulo}</strong>
          <span
            style={{
              fontSize: 11.5,
              opacity: 0.85,
              display: "block",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {quien} · {haceCuanto(actual.creado_at)}
          </span>
        </div>
        <button
          type="button"
          onClick={() => marcarLeida(actual.id)}
          title="Cerrar (queda como leída en la campana)"
          aria-label="Cerrar"
          style={{
            width: 26,
            height: 26,
            borderRadius: 7,
            border: "none",
            background: "rgba(255,255,255,.14)",
            color: "#fff",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <X size={14} />
        </button>
      </div>

      {/* Cuerpo */}
      <div style={{ padding: "12px 14px 10px" }}>
        <p style={{ margin: 0, fontSize: 13.5, color: "var(--text)", lineHeight: 1.5, wordBreak: "break-word" }}>
          {actual.mensaje}
        </p>
        {datos.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            {datos.map(([k, v]) => (
              <span
                key={k}
                style={{
                  fontSize: 11.5,
                  padding: "3px 8px",
                  borderRadius: 999,
                  background: "var(--primary-light, #e7f8f8)",
                  color: "var(--primary-dark, #178a8f)",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                {k}: {v}
              </span>
            ))}
          </div>
        )}
        {avisoConRespaldo(actual) && (
          <div
            className="aviso-respaldo"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 10,
              padding: "6px 6px 6px 10px",
              border: "1px solid var(--border, #e2e8f0)",
              borderRadius: 10,
              background: "var(--bg, #f8fafc)",
            }}
          >
            <Paperclip size={14} style={{ color: "var(--text-muted, #64748b)", flexShrink: 0 }} aria-hidden />
            <span
              title={m.file_name || "Documento de respaldo"}
              style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {m.file_name || "Documento de respaldo"}
            </span>
            <button
              type="button"
              className="aviso-oc-btn"
              onClick={bajarRespaldo}
              disabled={estadoRespaldo.bajando}
              title="Descargar el documento de respaldo del quiebre"
              style={{
                padding: "5px 10px",
                borderRadius: 7,
                border: "1px solid var(--border-strong, #cbd5e1)",
                background: "var(--surface, #fff)",
                color: "var(--primary-dark, #178a8f)",
                fontWeight: 700,
                fontSize: 12,
                cursor: estadoRespaldo.bajando ? "wait" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                flexShrink: 0,
              }}
            >
              <Download size={13} /> {estadoRespaldo.bajando ? "Descargando…" : "Descargar"}
            </button>
          </div>
        )}
        {estadoRespaldo.error && (
          <div role="alert" style={{ marginTop: 6, fontSize: 12, color: "var(--danger, #dc2626)" }}>
            {estadoRespaldo.error}
          </div>
        )}
      </div>

      {/* Acciones */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          flexWrap: "wrap",
          gap: 8,
          padding: "10px 14px 12px",
          borderTop: "1px solid var(--border, #e2e8f0)",
          background: "var(--bg, #f8fafc)",
        }}
      >
        {restantes > 0 && (
          <span style={{ marginRight: "auto", fontSize: 11.5, color: "var(--text-muted, #64748b)" }}>
            +{restantes} {restantes === 1 ? "aviso más" : "avisos más"}
          </span>
        )}
        <button
          type="button"
          className="aviso-oc-btn"
          onClick={() => marcarLeida(actual.id)}
          style={{
            padding: "8px 12px",
            borderRadius: "var(--radius, 8px)",
            border: "1px solid var(--border-strong, #cbd5e1)",
            background: "var(--surface, #fff)",
            color: "var(--text)",
            fontWeight: 600,
            fontSize: 13,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Check size={14} /> Entendido
        </button>
        <button
          type="button"
          className="aviso-oc-btn"
          onClick={verCotizacion}
          style={{
            padding: "8px 14px",
            borderRadius: "var(--radius, 8px)",
            border: "none",
            background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%)",
            color: "#fff",
            fontWeight: 700,
            fontSize: 13,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            boxShadow: "var(--shadow-sm)",
          }}
        >
          {cfg.boton} <ExternalLink size={13} />
        </button>
      </div>
    </div>
  );

  return createPortal(ventana, document.body);
}
