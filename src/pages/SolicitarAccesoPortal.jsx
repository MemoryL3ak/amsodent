import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Building2, CheckCircle2, ClipboardList, Send, ShieldCheck, User } from "lucide-react";
import DropdownSelect from "../components/ui/DropdownSelect";
import { REGIONES_CHILE } from "../constants/regiones";
import { COMPRAS_MENSUALES, INTERESES, TIPOS_ESTABLECIMIENTO, limpiarRut, rutValido, rutVisual, telefonoVisual } from "../lib/solicitudAccesoPortal";

/* ── Portal del cliente → «Solicitar acceso» (2026-12-22) ────────────────────
   Pedido de Ariel: «En portal de cliente agregar un link para solicitar
   acceso. Esto debe redirigir a un formulario donde se ingresa información del
   cliente relevante para considerar su acceso».

   Página pública (/portal-cliente/solicitar-acceso), enlazada desde el ingreso
   del portal. Lo enviado llega a Acceso Portal Clientes → «Solicitudes de
   acceso» y avisa en la campana a los administradores. No crea la cuenta ni
   envía correos: eso ocurre cuando un administrador habilita el acceso.

   (2026-12-29) Pedido de Ariel: botón «Solicitar demo gratis» en el ingreso,
   con su formulario (/portal-cliente/solicitar-demo). Es esta misma página con
   `demo`: pide menos datos y llega a la misma bandeja, marcada como demo. */
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001/api";
const VACIO = {
  rut: "", razon_social: "", giro: "", tipo: "", region: "", comuna: "", direccion: "", sucursales: "", ya_compra: null, compra_mensual: "",
  contacto_nombre: "", contacto_cargo: "", contacto_email: "", contacto_telefono: "", intereses: [], mensaje: "", autoriza_datos: false, sitio_web: "",
};

/* Qué falta, por campo. El servidor vuelve a revisar lo mismo. */
function revisar(f, demo) {
  const e = {};
  if (!rutValido(f.rut)) e.rut = f.rut.trim() ? "El RUT no es válido." : "Indique el RUT.";
  if (f.razon_social.trim().length < 3) e.razon_social = "Indique la razón social.";
  if (!f.tipo) e.tipo = "Elija una opción.";
  if (!f.region) e.region = "Elija la región.";
  if (!f.comuna) e.comuna = "Elija la comuna.";
  if (!demo && f.ya_compra === null) e.ya_compra = "Elija una opción.";
  if (f.contacto_nombre.trim().length < 3) e.contacto_nombre = "Indique su nombre.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.contacto_email.trim())) e.contacto_email = f.contacto_email.trim() ? "El correo no es válido." : "Indique su correo.";
  if ((f.contacto_telefono.match(/\d/g) || []).length < 10) e.contacto_telefono = "Indique un teléfono de 9 dígitos.";
  if (!f.autoriza_datos) e.autoriza_datos = `Necesitamos su autorización para ${demo ? "contactarle" : "revisar la solicitud"}.`;
  return e;
}

function Campo({ id, titulo, obligatorio, error, ancho, children }) {
  return (
    <div className={`sap-campo${ancho ? " sap-ancho" : ""}`} data-campo={id}>
      <label htmlFor={`sap-${id}`}>{titulo}{obligatorio ? <span aria-hidden> *</span> : <small> (opcional)</small>}</label>
      {children}
      {error && <div className="sap-error" id={`sap-${id}-error`}>{error}</div>}
    </div>
  );
}

export default function SolicitarAccesoPortal({ demo = false }) {
  const [f, setF] = useState(VACIO);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviada, setEnviada] = useState(false);
  const formRef = useRef(null);

  const poner = (campo, valor) => {
    setF((p) => ({ ...p, [campo]: valor }));
    setErrores((p) => (p[campo] ? { ...p, [campo]: undefined } : p));
    setError("");
  };
  const texto = (campo, extra = {}) => ({
    id: `sap-${campo}`,
    className: "sap-input",
    value: f[campo],
    onChange: (e) => poner(campo, e.target.value),
    disabled: enviando,
    "aria-invalid": errores[campo] ? true : undefined,
    "aria-describedby": errores[campo] ? `sap-${campo}-error` : undefined,
    ...extra,
  });

  async function enviar(e) {
    e.preventDefault();
    if (enviando) return;
    const faltan = revisar(f, demo);
    setErrores(faltan);
    const primero = Object.keys(faltan)[0];
    if (primero) {
      setError("Revise los datos marcados en rojo.");
      const caja = [...formRef.current.querySelectorAll("[data-campo]")].find((c) => faltan[c.dataset.campo]);
      caja?.scrollIntoView({ block: "center", behavior: "smooth" });
      caja?.querySelector("input, button, textarea")?.focus({ preventScroll: true });
      return;
    }
    setEnviando(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/stock-clientes/solicitud-acceso`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, rut: limpiarRut(f.rut), clase: demo ? "demo" : "acceso" }),
      });
      if (!res.ok) {
        const cuerpo = await res.json().catch(() => ({}));
        throw new Error(res.status === 429 && /throttl/i.test(cuerpo?.message || "") ? "Demasiados intentos seguidos. Espere un minuto y vuelva a enviar." : cuerpo?.message || "No pudimos enviar su solicitud. Inténtelo de nuevo.");
      }
      setEnviada(true);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(err instanceof TypeError ? "No pudimos conectarnos. Revise su conexión e inténtelo de nuevo." : err?.message || "No pudimos enviar su solicitud.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="sap-pagina">
      <style>{ESTILOS}</style>
      <main className="sap-cuerpo">
        <header className="sap-cabecera">
          <img src="/logo-amsodent.png" alt="Amsodent Medical" />
          <Link to="/portal-cliente" className="sap-volver"><ArrowLeft size={15} /> Volver al ingreso</Link>
        </header>

        {enviada ? (
          <section className="sap-tarjeta sap-lista" role="status">
            <CheckCircle2 size={40} />
            <h1>Recibimos su solicitud</h1>
            {demo
              ? <p>Nuestro equipo se pondrá en contacto con usted para coordinar la demo de <b>{f.razon_social.trim()}</b>, al correo <b>{f.contacto_email.trim().toLowerCase()}</b> o al teléfono <b>{f.contacto_telefono}</b>.</p>
              : <p>Nuestro equipo revisará los datos de <b>{f.razon_social.trim()}</b> y le responderá a <b>{f.contacto_email.trim().toLowerCase()}</b>. Si el acceso se aprueba, recibirá un correo con su clave y las instrucciones para ingresar.</p>}
            <Link to="/portal-cliente" className="sap-boton sap-secundario">Volver al ingreso</Link>
          </section>
        ) : (
          <form ref={formRef} onSubmit={enviar} noValidate className="sap-tarjeta">
            <h1>{demo ? "Solicitar demo gratis" : "Solicitar acceso al portal"}</h1>
            <p className="sap-intro">{demo ? "Déjenos sus datos y le contactaremos para mostrarle cómo funciona el portal, sin costo." : "Complete los datos de su empresa y de la persona de contacto. Los revisamos antes de crear la cuenta."} Los campos con * son obligatorios.</p>

            <fieldset disabled={enviando}>
              <legend><Building2 size={16} /> Su empresa</legend>
              <div className="sap-grilla">
                <Campo id="rut" titulo="RUT de la empresa" obligatorio error={errores.rut}>
                  <input {...texto("rut", { value: rutVisual(f.rut), placeholder: "12.345.678-9", autoComplete: "off", maxLength: 14 })} />
                </Campo>
                <Campo id="razon_social" titulo="Razón social" obligatorio error={errores.razon_social}>
                  <input {...texto("razon_social", { autoComplete: "organization", maxLength: 160 })} />
                </Campo>
                <Campo id="tipo" titulo="Tipo de establecimiento" obligatorio ancho={demo} error={errores.tipo}>
                  <DropdownSelect className={`sap-input${errores.tipo ? " sap-malo" : ""}`} value={f.tipo} onChange={(v) => poner("tipo", v)} options={TIPOS_ESTABLECIMIENTO} placeholder="Elija una opción" disabled={enviando} />
                </Campo>
                {!demo && (
                  <Campo id="giro" titulo="Giro" error={errores.giro}>
                    <input {...texto("giro", { placeholder: "Ej: servicios odontológicos", maxLength: 160 })} />
                  </Campo>
                )}
                <Campo id="region" titulo="Región" obligatorio error={errores.region}>
                  <DropdownSelect className={`sap-input${errores.region ? " sap-malo" : ""}`} value={f.region} onChange={(v) => { poner("region", v); poner("comuna", ""); }} options={Object.keys(REGIONES_CHILE).map((r) => ({ value: r, label: r }))} placeholder="Elija la región" disabled={enviando} />
                </Campo>
                <Campo id="comuna" titulo="Comuna" obligatorio error={errores.comuna}>
                  <DropdownSelect className={`sap-input${errores.comuna ? " sap-malo" : ""}`} value={f.comuna} onChange={(v) => poner("comuna", v)} options={(REGIONES_CHILE[f.region] || []).map((c) => ({ value: c, label: c }))} placeholder={f.region ? "Elija la comuna" : "Primero la región"} disabled={enviando || !f.region} />
                </Campo>
                {!demo && (
                  <>
                    <Campo id="direccion" titulo="Dirección" error={errores.direccion}>
                      <input {...texto("direccion", { autoComplete: "street-address", maxLength: 200 })} />
                    </Campo>
                    <Campo id="sucursales" titulo="N.º de sucursales" error={errores.sucursales}>
                      <input {...texto("sucursales", { inputMode: "numeric", placeholder: "Ej: 2", onChange: (e) => poner("sucursales", e.target.value.replace(/\D/g, "").slice(0, 3)) })} />
                    </Campo>
                  </>
                )}
              </div>
            </fieldset>

            <fieldset disabled={enviando}>
              <legend><User size={16} /> Persona de contacto</legend>
              <div className="sap-grilla">
                <Campo id="contacto_nombre" titulo="Nombre y apellido" obligatorio error={errores.contacto_nombre}>
                  <input {...texto("contacto_nombre", { autoComplete: "name", maxLength: 120 })} />
                </Campo>
                <Campo id="contacto_cargo" titulo="Cargo" error={errores.contacto_cargo}>
                  <input {...texto("contacto_cargo", { placeholder: "Ej: administración", autoComplete: "organization-title", maxLength: 100 })} />
                </Campo>
                <Campo id="contacto_email" titulo="Correo" obligatorio error={errores.contacto_email}>
                  <input {...texto("contacto_email", { type: "email", placeholder: "nombre@empresa.cl", autoComplete: "email", maxLength: 160 })} />
                </Campo>
                <Campo id="contacto_telefono" titulo="Teléfono" obligatorio error={errores.contacto_telefono}>
                  <input {...texto("contacto_telefono", { type: "tel", placeholder: "+56 9 1234 5678", autoComplete: "tel", onChange: (e) => poner("contacto_telefono", telefonoVisual(e.target.value)) })} />
                </Campo>
              </div>
            </fieldset>

            <fieldset disabled={enviando}>
              <legend><ClipboardList size={16} /> {demo ? "Sobre la demo" : "Sobre su solicitud"}</legend>
              <div className="sap-grilla">
                {!demo && (
                  <>
                    <Campo id="ya_compra" titulo="¿Ya compra en Amsodent?" obligatorio error={errores.ya_compra}>
                      <div className="sap-opciones" role="group" aria-label="¿Ya compra en Amsodent?">
                        {[[true, "Sí"], [false, "Todavía no"]].map(([v, t]) => (
                          <button key={t} type="button" aria-pressed={f.ya_compra === v} className={f.ya_compra === v ? "elegida" : ""} onClick={() => poner("ya_compra", v)}>{t}</button>
                        ))}
                      </div>
                    </Campo>
                    <Campo id="compra_mensual" titulo="Compra mensual de insumos" error={errores.compra_mensual}>
                      <DropdownSelect className="sap-input" value={f.compra_mensual} onChange={(v) => poner("compra_mensual", v)} options={COMPRAS_MENSUALES} placeholder="Aproximada, con todos sus proveedores" disabled={enviando} />
                    </Campo>
                  </>
                )}
                <Campo id="intereses" titulo={demo ? "¿Qué le gustaría ver?" : "¿Para qué usaría el portal?"} ancho>
                  <div className="sap-casillas">
                    {INTERESES.map((o) => (
                      <label key={o.value} className={f.intereses.includes(o.value) ? "elegida" : ""}>
                        <input type="checkbox" checked={f.intereses.includes(o.value)} onChange={(e) => poner("intereses", e.target.checked ? [...f.intereses, o.value] : f.intereses.filter((x) => x !== o.value))} /> {o.label}
                      </label>
                    ))}
                  </div>
                </Campo>
                <Campo id="mensaje" titulo="¿Algo más que debamos saber?" ancho>
                  <textarea {...texto("mensaje", { rows: 3, maxLength: 1500, placeholder: demo ? "Ej: qué días y horarios le acomodan" : undefined })} />
                </Campo>
              </div>
              {/* Trampa para robots: no se ve ni se alcanza con el teclado. */}
              <input className="sap-oculto" name="sitio_web" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.sitio_web} onChange={(e) => poner("sitio_web", e.target.value)} />
            </fieldset>

            <div data-campo="autoriza_datos">
              <label className="sap-autoriza">
                <input type="checkbox" checked={f.autoriza_datos} disabled={enviando} onChange={(e) => poner("autoriza_datos", e.target.checked)} />
                <span>Autorizo a Amsodent Medical a usar estos datos para {demo ? "contactarme y coordinar la demo" : "revisar mi solicitud y contactarme"}. *</span>
              </label>
              {errores.autoriza_datos && <div className="sap-error">{errores.autoriza_datos}</div>}
            </div>

            {error && <div className="sap-aviso" role="alert">{error}</div>}
            <button type="submit" className="sap-boton" disabled={enviando}><Send size={16} /> {enviando ? "Enviando…" : "Enviar solicitud"}</button>
            <div className="sap-pie"><ShieldCheck size={13} /> Conexión cifrada</div>
          </form>
        )}
      </main>
    </div>
  );
}

const ESTILOS = `
.sap-pagina { min-height: 100vh; background: linear-gradient(135deg, #f0fdfa 0%, #ecfeff 50%, #f0f9ff 100%); font-family: "Jost", system-ui, -apple-system, Arial, sans-serif; color: #0f172a; }
.sap-cuerpo { max-width: 820px; margin: 0 auto; padding: 28px 20px 56px; }
.sap-cabecera { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }
.sap-cabecera img { height: 44px; width: auto; display: block; }
.sap-volver { display: inline-flex; align-items: center; gap: 6px; color: #0f766e; font-size: 14px; font-weight: 600; text-decoration: none; }
.sap-volver:hover { text-decoration: underline; }
.sap-tarjeta { background: #fff; border: 1px solid rgba(15,118,110,.10); border-radius: 18px; box-shadow: 0 20px 44px rgba(15,118,110,.09); padding: 30px 34px; }
.sap-tarjeta h1 { font-size: 25px; font-weight: 700; margin: 0 0 6px; line-height: 1.2; }
.sap-intro { font-size: 14.5px; color: #475569; line-height: 1.55; margin: 0 0 8px; }
.sap-tarjeta fieldset { border: none; border-top: 1px solid #e2e8f0; margin: 20px 0 0; padding: 18px 0 0; min-width: 0; }
.sap-tarjeta legend { float: left; width: 100%; padding: 0; margin: 0 0 14px; display: flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 700; color: #0f766e; }
.sap-grilla { clear: both; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 18px; }
.sap-ancho { grid-column: 1 / -1; }
.sap-campo { min-width: 0; }
.sap-campo > label { display: block; font-size: 13.5px; font-weight: 600; color: #334155; margin-bottom: 5px; }
.sap-campo > label small { font-size: 12px; font-weight: 400; color: #64748b; }
.sap-campo > label span { color: #b91c1c; }
.sap-input { width: 100%; box-sizing: border-box; min-height: 42px; padding: 9px 12px; border: 1.5px solid #cbd5e1; border-radius: 10px; font-size: 14.5px; font-family: inherit; color: #0f172a; background: #fff; outline: none; }
.sap-input:focus, .sap-input:focus-visible { border-color: #0f766e; box-shadow: 0 0 0 3px rgba(15,118,110,.14); }
.sap-input[aria-invalid="true"], .sap-malo { border-color: #dc2626; }
.sap-input::placeholder { color: #94a3b8; }
textarea.sap-input { resize: vertical; line-height: 1.5; }
.sap-error { font-size: 12.5px; color: #b91c1c; margin-top: 4px; }
.sap-opciones { display: flex; gap: 8px; }
.sap-opciones button { flex: 1; min-height: 42px; border: 1.5px solid #cbd5e1; border-radius: 10px; background: #fff; font: inherit; font-size: 14.5px; font-weight: 600; color: #475569; cursor: pointer; }
.sap-opciones button.elegida, .sap-casillas label.elegida { border-color: #0f766e; background: #f0fdfa; color: #0f766e; }
.sap-casillas { display: flex; flex-wrap: wrap; gap: 8px; }
.sap-casillas label { display: inline-flex; align-items: center; gap: 8px; padding: 9px 13px; border: 1.5px solid #cbd5e1; border-radius: 10px; font-size: 14px; color: #475569; cursor: pointer; }
.sap-casillas input, .sap-autoriza input { accent-color: #0f766e; width: 16px; height: 16px; margin: 0; flex-shrink: 0; }
.sap-oculto { position: absolute; left: -9999px; width: 1px; height: 1px; opacity: 0; }
.sap-autoriza { display: flex; align-items: flex-start; gap: 10px; margin-top: 22px; font-size: 14px; line-height: 1.5; color: #334155; cursor: pointer; }
.sap-autoriza input { margin-top: 3px; }
.sap-aviso { margin-top: 16px; padding: 10px 13px; border: 1px solid #fecaca; background: #fef2f2; color: #991b1b; border-radius: 10px; font-size: 14px; }
.sap-boton { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; margin-top: 18px; min-height: 48px; border: none; border-radius: 11px; background: #0f766e; color: #fff; font: inherit; font-size: 16px; font-weight: 600; cursor: pointer; text-decoration: none; box-sizing: border-box; }
.sap-boton:hover { background: #115e59; }
.sap-boton:disabled { opacity: .65; cursor: default; }
.sap-secundario { width: auto; padding: 0 22px; background: #fff; color: #0f766e; border: 1.5px solid #0f766e; }
.sap-secundario:hover { background: #f0fdfa; }
.sap-pie { display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 14px; font-size: 12.5px; color: #64748b; }
.sap-lista { text-align: center; padding: 46px 34px; }
.sap-lista svg { display: block; margin: 0 auto; color: #0f766e; }
.sap-lista h1 { margin-top: 12px; }
.sap-lista p { max-width: 520px; margin: 8px auto 0; font-size: 15px; line-height: 1.6; color: #475569; overflow-wrap: anywhere; }
@media (max-width: 640px) {
  .sap-cuerpo { padding: 18px 12px 40px; }
  .sap-tarjeta { padding: 22px 18px; border-radius: 14px; }
  .sap-grilla { grid-template-columns: minmax(0, 1fr); }
}
`;
