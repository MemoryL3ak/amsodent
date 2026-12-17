import { useEffect, useState } from "react";
import { Check, Lock, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import { recordarDestino } from "../lib/ingresoEquipo";

/* ── Autorizar a Claude (2026-12-17) ────────────────────────────────────────
   Claude abre esta página en el navegador cuando alguien conecta Amsodent. La
   persona entra con su usuario de siempre, ve qué podrá consultar Claude y
   aprueba; el servidor responde con la dirección de Claude a la que se vuelve.
   La dirección de retorno la valida SIEMPRE el servidor: aquí no se redirige a
   nada que venga de la URL. */

const CAMPOS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"];

function leerSolicitud() {
  const q = new URLSearchParams(window.location.search);
  const s = {};
  for (const c of CAMPOS) if (q.has(c)) s[c] = q.get(c);
  return s;
}

function irAlLogin() {
  recordarDestino(window.location.pathname + window.location.search);
  window.location.replace("/login");
}

export default function AutorizarClaude() {
  const [solicitud] = useState(leerSolicitud);
  const [correo, setCorreo] = useState("");
  const [datos, setDatos] = useState(null); // { aplicacion, habilitado, puede_consultar, solo_propias }
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data?.session) { irAlLogin(); return; }
      if (vivo) setCorreo(data.session.user?.email || "");
      try {
        const r = await api.post("/mcp/solicitud", solicitud);
        if (vivo) setDatos(r);
      } catch (e) {
        if (e?.status === 401) { irAlLogin(); return; }
        if (vivo) setError(e?.message || "No se pudo revisar la solicitud de Claude.");
      }
    })();
    return () => { vivo = false; };
  }, [solicitud]);

  async function responder(aprueba) {
    setEnviando(aprueba ? "si" : "no");
    setError("");
    try {
      const r = await api.post("/mcp/autorizar", { solicitud, aprueba });
      window.location.assign(r.redirigir_a);
    } catch (e) {
      setError(e?.message || "No se pudo completar. Intenta de nuevo.");
      setEnviando("");
    }
  }

  async function otraCuenta() {
    setEnviando("cuenta");
    // Solo esta pestaña: las demás sesiones abiertas de la persona siguen.
    try { await supabase.auth.signOut({ scope: "local" }); } catch { /* ya sin sesión */ }
    irAlLogin();
  }

  const app = datos?.aplicacion || "Claude";
  const ocupado = Boolean(enviando);

  return (
    <main className="autorizar-claude">
      <section className="autorizar-claude-caja" aria-busy={!datos && !error}>
        <img src="/logo-amsodent.png" alt="Amsodent" className="autorizar-claude-logo" />

        {!datos && !error && <p className="autorizar-claude-nota">Revisando la solicitud…</p>}

        {!datos && error && (
          <>
            <h1>No se puede conectar</h1>
            <p role="alert">{error}</p>
          </>
        )}

        {datos && !datos.habilitado && (
          <>
            <h1>Tu usuario no tiene este permiso</h1>
            <p>
              Para usar Amsodent desde {app}, administración debe agregar «Conectar con Claude» a tu perfil de permisos.
            </p>
            <div className="autorizar-claude-acciones">
              <button type="button" className="btn btn-secondary" disabled={ocupado} onClick={() => responder(false)}>Volver a {app}</button>
            </div>
          </>
        )}

        {datos?.habilitado && (
          <>
            <h1>{app} quiere consultar Amsodent</h1>
            <p>Verá lo mismo que tú en la plataforma{datos.solo_propias ? ", y solo tus propias cotizaciones" : ""}:</p>
            <ul className="autorizar-claude-lista">
              {datos.puede_consultar.map((t) => (
                <li key={t}><Check size={15} aria-hidden="true" /> {t}</li>
              ))}
            </ul>
            <p className="autorizar-claude-limite">
              <Lock size={15} aria-hidden="true" />
              <span>No puede crear, modificar ni emitir nada.</span>
            </p>
            <p className="autorizar-claude-nota">
              Lo que Claude consulte se envía a Anthropic para responderte. Puedes desconectarlo cuando quieras en Herramientas, «Conectar con Claude».
            </p>
            {error && <p role="alert" className="autorizar-claude-error">{error}</p>}
            <div className="autorizar-claude-acciones">
              <button type="button" className="btn btn-secondary" disabled={ocupado} onClick={() => responder(false)}>Cancelar</button>
              <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => responder(true)}>
                <ShieldCheck size={15} aria-hidden="true" /> {enviando === "si" ? "Conectando…" : "Autorizar"}
              </button>
            </div>
          </>
        )}

        {correo && (
          <p className="autorizar-claude-cuenta">
            Entraste como <strong>{correo}</strong>.{" "}
            <button type="button" onClick={otraCuenta} disabled={ocupado}>Usar otra cuenta</button>
          </p>
        )}
      </section>
    </main>
  );
}
