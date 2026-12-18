import { useMemo, useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import DropdownSelect from "../ui/DropdownSelect";
import { Aviso, Ventana } from "./Piezas";
import { num } from "./comun";

/* ── Asignar contactos a un ejecutivo (2026-12-17) ───────────────────────────
   Pedido de Ariel: «Cuando finaliza el ciclo de campaña (Mailing, wsp,
   llamada, etc), debe dar la opción de asignar a ejecutivo. Debe levantar una
   alerta/notificación.»
   Se asignan los contactos que ya salieron del flujo (respondieron o se
   cerraron); los que siguen en curso se saltan. El ejecutivo recibe el aviso
   en su campana y en una ventana emergente, y los ve en «Contactos de
   campaña», donde anota en qué quedó cada uno. */

const etiqueta = { fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", display: "block", marginBottom: 5 };

export default function VentanaAsignar({ contactos, ejecutivos, cargandoEjecutivos = false, errorEjecutivos = "", onCerrar, onGuardar }) {
  const [ejecutivo, setEjecutivo] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  const { listos, enCurso, yaAsignados } = useMemo(() => {
    const fuera = contactos.filter((c) => c.estado !== "en_curso");
    return { listos: fuera, enCurso: contactos.length - fuera.length, yaAsignados: fuera.filter((c) => c.asignado_a).length };
  }, [contactos]);
  const opciones = useMemo(() => (ejecutivos || []).map((e) => ({ value: e.email, label: e.nombre, detalle: e.nombre === e.email ? undefined : e.email })), [ejecutivos]);
  const elegido = (ejecutivos || []).find((e) => e.email === ejecutivo) || null;
  // A quien ya lo tiene a cargo no se le vuelve a asignar: el servidor los salta.
  const repetidos = elegido ? listos.filter((c) => c.asignado_a === elegido.email).length : 0;
  const aAsignar = listos.length - repetidos;
  const unico = listos.length === 1 ? listos[0] : null;

  async function guardar() {
    if (!elegido || !aAsignar || guardando) return;
    setGuardando(true);
    const ok = await onGuardar({ ejecutivo: elegido.email, nota: nota.trim(), ids: listos.map((c) => c.id) });
    // Si se guardó, la ventana ya la cerró quien la abrió.
    if (!ok) setGuardando(false);
  }

  return (
    <Ventana
      titulo={unico ? `Asignar a ${unico.nombre || unico.email}` : `Asignar ${num(listos.length)} contactos a un ejecutivo`}
      Icono={UserPlus}
      ancho={520}
      onCerrar={onCerrar}
      bloqueada={guardando}
      pie={
        <>
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={guardar} disabled={!elegido || !aAsignar || guardando} title={!elegido ? "Elige el ejecutivo" : !aAsignar ? "Ya los tiene a cargo" : ""} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {guardando ? <Loader2 size={14} className="spin" /> : <UserPlus size={14} />} Asignar{aAsignar > 1 ? ` ${num(aAsignar)}` : ""}
          </button>
        </>
      }
    >
      {listos.length === 0 ? (
        <Aviso>Los contactos marcados siguen en curso: se asignan cuando responden o terminan su ruta.</Aviso>
      ) : (
        <>
          {enCurso > 0 && <Aviso>{num(enCurso)} de los marcados sigue{enCurso === 1 ? "" : "n"} en curso y no se asigna{enCurso === 1 ? "" : "n"} todavía.</Aviso>}
          {errorEjecutivos ? <Aviso tipo="error">{errorEjecutivos}</Aviso> : null}
          <div>
            <span style={etiqueta}>Ejecutivo</span>
            <DropdownSelect value={ejecutivo} onChange={setEjecutivo} options={opciones} placeholder={cargandoEjecutivos ? "Cargando el equipo…" : opciones.length ? "Elige a quién asignar…" : "No hay ejecutivos en el equipo comercial"} disabled={guardando || !opciones.length} style={{ width: "100%" }} />
            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4, lineHeight: 1.45 }}>
              Le llega un aviso (campana y ventana emergente) y {aAsignar === 1 || unico ? "lo" : "los"} verá en «Contactos de campaña», donde anota en qué quedó.
              {yaAsignados > 0 ? ` ${num(yaAsignados)} ya ${yaAsignados === 1 ? "tiene" : "tienen"} ejecutivo: ${yaAsignados === 1 ? "pasa" : "pasan"} al que elijas.` : ""}
              {repetidos > 0 ? ` ${num(repetidos)} ya ${repetidos === 1 ? "está" : "están"} con ${elegido.nombre}.` : ""}
            </div>
          </div>
          <label>
            <span style={etiqueta}>Nota para el ejecutivo (opcional)</span>
            <textarea className="input" rows={3} value={nota} onChange={(e) => setNota(e.target.value.slice(0, 1000))} disabled={guardando} placeholder="Ej.: pidió la lista de precios de resinas; llamar en la mañana." style={{ width: "100%", resize: "vertical", minHeight: 70, fontSize: 13.5, lineHeight: 1.5 }} />
          </label>
        </>
      )}
    </Ventana>
  );
}
