import { useMemo, useState } from "react";
import { Loader2, Workflow } from "lucide-react";
import { api } from "../../lib/api";
import DropdownSelect from "../ui/DropdownSelect";
import { Aviso, Ventana } from "./Piezas";
import { DIAS_MAX, MENSAJE_MAX, MENSAJE_SUGERIDO, RUTAS, RUTA_OMISION, fechaHora, nombreRuta, num, pasoDe, pasosDe, personalizar, siguientePaso } from "./comun";

/* ── Nueva campaña / editar campaña (2026-12-03) ─────────────────────────────
   Al crear se elige el mailing de origen (uno ya enviado desde Comunidad y
   que todavía no tenga su flujo), el nombre, el mensaje de WhatsApp —{nombre}
   pone el de cada persona— y cuántos días se espera en cada paso. Al editar
   se cambia todo menos el mailing. */

const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 };
const suave = { fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 };
const nombreSugerido = (asunto) => `Seguimiento: ${String(asunto || "").trim()}`.slice(0, 120);

export default function FormularioCampana({ campana = null, envios = [], envioInicial = null, onCerrar, onGuardada, setToast }) {
  const editando = !!campana;
  const [envioId, setEnvioId] = useState(() => (editando ? String(campana.envio_id) : envioInicial && envios.some((e) => Number(e.id) === Number(envioInicial)) ? String(envioInicial) : ""));
  const envio = useMemo(() => envios.find((e) => String(e.id) === String(envioId)) || null, [envios, envioId]);
  const [nombre, setNombre] = useState(() => (editando ? campana.nombre : envio ? nombreSugerido(envio.asunto) : ""));
  const [mensaje, setMensaje] = useState(() => (editando ? campana.mensaje_whatsapp || "" : MENSAJE_SUGERIDO));
  const [diasMailing, setDiasMailing] = useState(() => String(editando ? campana.dias_mailing : 3));
  const [diasWhatsapp, setDiasWhatsapp] = useState(() => String(editando ? campana.dias_whatsapp : 2));
  // (2026-12-08) Ruta de la campaña: se elige al crearla y no cambia después.
  const [ruta, setRuta] = useState(() => (editando ? pasosDe(campana) : RUTA_OMISION).join(","));
  const pasos = ruta.split(",");
  const usa = (p) => pasos.includes(p);
  const despues = (p) => {
    const s = siguientePaso(p, pasos);
    return s ? <>pasa a <b>{pasoDe(s).nombre}</b></> : <>queda <b>cerrada sin respuesta</b> (es el último paso)</>;
  };
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  function elegirEnvio(v) {
    const nuevo = envios.find((e) => String(e.id) === String(v)) || null;
    // El nombre sugerido solo reemplaza a uno vacío o al sugerido por otro mailing: lo escrito se respeta.
    if (nuevo && (!nombre.trim() || (envio && nombre === nombreSugerido(envio.asunto)))) setNombre(nombreSugerido(nuevo.asunto));
    setEnvioId(v);
  }

  const diasValidos = (v) => /^\d{1,2}$/.test(String(v).trim()) && Number(v) <= DIAS_MAX;
  const problemas = [
    !editando && !envioId ? "Elige el mailing de origen." : null,
    nombre.trim().length < 3 ? "Escribe el nombre de la campaña." : null,
    mensaje.length > MENSAJE_MAX ? `El mensaje de WhatsApp no puede pasar de ${MENSAJE_MAX} caracteres.` : null,
    !diasValidos(diasMailing) || !diasValidos(diasWhatsapp) ? `Los días de espera van de 0 a ${DIAS_MAX}.` : null,
  ].filter(Boolean);

  async function guardar() {
    if (problemas.length || guardando) return;
    setGuardando(true);
    setError("");
    const cuerpo = { nombre: nombre.trim(), mensaje_whatsapp: mensaje, dias_mailing: Number(diasMailing), dias_whatsapp: Number(diasWhatsapp) };
    try {
      const r = editando
        ? await api.put(`/comunidad/campanas/${campana.id}`, cuerpo)
        : await api.post("/comunidad/campanas", { ...cuerpo, envio_id: Number(envioId), pasos });
      if (r?.listo === false) throw new Error(r.mensaje || "Falta aplicar la migración del flujo de campaña.");
      if (editando) setToast?.({ type: "success", message: "Campaña actualizada." });
      else {
        const s = r?.resumen || {};
        const extras = [
          s.fallidos ? `${num(s.fallidos)} con el correo no entregado${pasos[0] === "mailing" ? " (quedan cerrados)" : ""}` : null,
          s.de_baja ? `${num(s.de_baja)} dado(s) de baja fuera` : null,
          s.sin_telefono ? `${num(s.sin_telefono)} sin teléfono para WhatsApp` : null,
        ].filter(Boolean);
        setToast?.({ type: "success", message: `Campaña creada con ${num(s.enviados ?? r?.contactos?.length)} contacto(s)${extras.length ? ` · ${extras.join(" · ")}` : ""}.` });
      }
      onGuardada?.(r);
    } catch (e) {
      setError(e?.message || "No se pudo guardar la campaña.");
    } finally {
      setGuardando(false);
    }
  }

  const opcionesEnvio = envios.map((e) => ({ value: String(e.id), label: e.asunto || `Mailing ${e.id}`, detalle: `${fechaHora(e.creado_at)} · ${num(e.enviados)} enviado${e.enviados === 1 ? "" : "s"}${e.fallidos ? ` · ${num(e.fallidos)} fallido${e.fallidos === 1 ? "" : "s"}` : ""}` }));
  const ejemplo = personalizar(mensaje, "Ana");

  return (
    <Ventana
      titulo={editando ? `Editar la campaña «${campana.nombre}»` : "Nueva campaña de seguimiento"}
      Icono={Workflow}
      ancho={640}
      onCerrar={onCerrar}
      bloqueada={guardando}
      pie={
        <>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={guardar} disabled={guardando || problemas.length > 0} title={problemas[0] || ""} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {guardando ? <Loader2 size={14} className="spin" /> : null} {editando ? "Guardar cambios" : "Crear campaña"}
          </button>
        </>
      }
    >
      {error && <Aviso tipo="error">{error}</Aviso>}

      {editando ? (
        <div style={{ fontSize: 12.5, color: "var(--text-soft)" }}>
          Mailing de origen: <b style={{ color: "var(--text)" }}>{campana.envio?.asunto || `envío ${campana.envio_id}`}</b>{campana.envio?.creado_at ? ` · ${fechaHora(campana.envio.creado_at)}` : ""}
        </div>
      ) : (
        <div>
          <span style={etiqueta}>Mailing de origen</span>
          {envios.length === 0 ? (
            <Aviso>No hay mailings disponibles: envía uno desde la pestaña «Mailing» (los que ya tienen su flujo de campaña no aparecen aquí).</Aviso>
          ) : (
            <DropdownSelect value={envioId} onChange={elegirEnvio} options={opcionesEnvio} placeholder="Elige el mailing enviado…" minWidth={380} style={{ width: "100%" }} disabled={guardando} />
          )}
          <span style={{ ...suave, display: "block", marginTop: 4 }}>
            Entra un contacto por cada persona a la que le salió el correo, con el nombre y el teléfono que tiene en Comunidad. Quienes se dieron de baja quedan fuera.
          </span>
        </div>
      )}

      <div>
        <span style={etiqueta}>Ruta de la campaña</span>
        {editando ? (
          <div style={{ fontSize: 13, fontWeight: 600 }}>{nombreRuta(pasos)} <span style={{ ...suave, fontWeight: 400 }}>· la ruta no se cambia después de crearla</span></div>
        ) : (
          <>
            <DropdownSelect
              value={ruta}
              onChange={setRuta}
              options={RUTAS.map((r) => ({ value: r.join(","), label: nombreRuta(r), detalle: r[0] === "mailing" ? "Parte esperando la respuesta del correo" : `Parte directo en ${pasoDe(r[0]).nombre}; el mailing solo da la lista` }))}
              minWidth={300}
              style={{ width: "100%" }}
              disabled={guardando}
            />
            <span style={{ ...suave, display: "block", marginTop: 4 }}>
              Elige qué pasos usa y en qué orden. El Mailing, si está, va primero (es el correo que ya salió).
            </span>
          </>
        )}
      </div>

      <label>
        <span style={etiqueta}>Nombre de la campaña</span>
        <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value.slice(0, 120))} placeholder="Ej.: Seguimiento workshop de diciembre" disabled={guardando} style={{ width: "100%" }} />
      </label>

      {(usa("mailing") || usa("whatsapp")) && (
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {usa("mailing") && (
        <label style={{ flex: "1 1 220px", minWidth: 0 }}>
          <span style={etiqueta}>Días esperando la respuesta del correo</span>
          <input className="input" type="number" min={0} max={DIAS_MAX} step={1} inputMode="numeric" value={diasMailing} onChange={(e) => setDiasMailing(e.target.value)} disabled={guardando} style={{ width: "100%" }} />
          <span style={{ ...suave, display: "block", marginTop: 4 }}>Cuentan desde que salió el correo. Sin respuesta, la persona {despues("mailing")}.</span>
        </label>
        )}
        {usa("whatsapp") && (
        <label style={{ flex: "1 1 220px", minWidth: 0 }}>
          <span style={etiqueta}>Días esperando la respuesta del WhatsApp</span>
          <input className="input" type="number" min={0} max={DIAS_MAX} step={1} inputMode="numeric" value={diasWhatsapp} onChange={(e) => setDiasWhatsapp(e.target.value)} disabled={guardando} style={{ width: "100%" }} />
          <span style={{ ...suave, display: "block", marginTop: 4 }}>Cuentan desde que se le escribió. Sin interacción, {despues("whatsapp")}.</span>
        </label>
        )}
      </div>
      )}

      {usa("whatsapp") && (<>
      <label>
        <span style={etiqueta}>Mensaje de WhatsApp</span>
        <textarea className="input" rows={4} value={mensaje} onChange={(e) => setMensaje(e.target.value)} disabled={guardando} placeholder="Lo que se le escribe a cada persona por WhatsApp." style={{ width: "100%", resize: "vertical", minHeight: 92, fontSize: 13.5, lineHeight: 1.5 }} />
        <span style={{ ...suave, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
          <span><b>{"{nombre}"}</b> se reemplaza por el nombre de cada persona (o el de la clínica). El mensaje queda escrito en el chat: lo envía quien abre WhatsApp.</span>
          <span style={{ color: mensaje.length > MENSAJE_MAX ? "#b91c1c" : undefined, fontVariantNumeric: "tabular-nums" }}>{num(mensaje.length)} / {num(MENSAJE_MAX)}</span>
        </span>
      </label>
      {ejemplo && (
        <div style={{ fontSize: 12.5 }}>
          <span style={etiqueta}>Así le llega a Ana</span>
          <div style={{ background: "#dcfce7", border: "1px solid #bbf7d0", borderRadius: "10px 10px 10px 2px", padding: "8px 11px", color: "#14532d", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 }}>{ejemplo}</div>
        </div>
      )}
      </>)}
    </Ventana>
  );
}
