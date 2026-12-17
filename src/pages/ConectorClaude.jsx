import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw, Unplug } from "lucide-react";
import { api } from "../lib/api";
import Toast from "../components/Toast";
import ConfirmModal from "../components/ConfirmModal";

/* ── Conectar con Claude (2026-12-17) ───────────────────────────────────────
   La dirección que se pega en Claude, los pasos y las conexiones activas. Cada
   persona ve y desconecta las suyas; administración, las de todos. */

const fechaHora = (iso) =>
  iso
    ? new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "Sin uso todavía";

export default function ConectorClaude() {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [toast, setToast] = useState(null);
  const [aCortar, setACortar] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      setDatos(await api.get("/mcp/conexiones"));
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudieron cargar las conexiones." });
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(datos.url);
      setToast({ type: "success", message: "Dirección copiada." });
    } catch {
      setToast({ type: "error", message: "No se pudo copiar. Selecciónala y cópiala a mano." });
    }
  }

  async function desconectar() {
    const c = aCortar;
    setACortar(null);
    try {
      await api.delete(`/mcp/conexiones/${c.id}`);
      setToast({ type: "success", message: "Conexión cortada. Claude ya no puede consultar con ella." });
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo desconectar." });
    }
    cargar();
  }

  const conexiones = datos?.conexiones || [];
  const columnas = datos?.es_admin ? 5 : 4;

  return (
    <div className="page">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      <ConfirmModal
        open={aCortar !== null}
        title="¿Desconectar Claude?"
        message={`${aCortar?.propia ? "Tu conexión" : `La conexión de ${aCortar?.usuario_email || ""}`} dejará de funcionar de inmediato. Para volver a usarla hay que autorizar otra vez desde Claude.`}
        confirmText="Desconectar"
        confirmTone="danger"
        onConfirm={desconectar}
        onCancel={() => setACortar(null)}
      />

      <div className="page-header">
        <div>
          <h1 className="page-title">Conectar con Claude</h1>
          <p className="page-subtitle">
            Pregúntale a Claude por cotizaciones, clientes, stock o facturas. Consulta la plataforma con tus mismos permisos y no puede modificar nada.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={cargar} disabled={cargando} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <RefreshCw size={14} /> Actualizar
          </button>
        </div>
      </div>

      {datos?.listo === false && <div className="conector-claude-aviso" role="alert">{datos.mensaje}</div>}

      <div className="surface conector-claude-pasos">
        <label className="filter-label" htmlFor="url-conector">Dirección del conector</label>
        <div className="conector-claude-url">
          <input id="url-conector" className="input" readOnly value={datos?.url || ""} placeholder="Cargando…" onFocus={(e) => e.target.select()} />
          <button type="button" className="btn btn-primary" onClick={copiar} disabled={!datos?.url} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Copy size={14} /> Copiar
          </button>
        </div>
        <ol>
          <li>En Claude, quien administra la organización abre los conectores, elige <strong>Agregar conector personalizado</strong> y pega esta dirección. Se hace una sola vez.</li>
          <li>Después, cada persona busca Amsodent en sus conectores y aprieta <strong>Conectar</strong>.</li>
          <li>Se abre esta plataforma: entra con tu usuario y autoriza.</li>
        </ol>
        {datos?.es_admin && (
          <p>
            Pueden conectarse los administradores y quienes tengan «Conectar con Claude» en su perfil de permisos (Usuarios → Perfiles).
          </p>
        )}
      </div>

      <h2 className="conector-claude-titulo">{datos?.es_admin ? "Conexiones activas del equipo" : "Tus conexiones activas"}</h2>
      <div className="table-wrap">
        <table className="data-table tabla-compacta tabla-texto" style={{ minWidth: 560 }}>
          <thead>
            <tr>
              {datos?.es_admin && <th>Persona</th>}
              <th>Aplicación</th>
              <th>Autorizada</th>
              <th>Último uso</th>
              <th style={{ textAlign: "right" }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {conexiones.length === 0 && (
              <tr>
                <td colSpan={columnas} style={{ textAlign: "center", padding: "36px 16px", color: "var(--text-muted)" }}>
                  {cargando ? "Cargando…" : "Todavía no hay conexiones. Sigue los pasos de arriba para crear la primera."}
                </td>
              </tr>
            )}
            {conexiones.map((c) => (
              <tr key={c.id}>
                {datos.es_admin && <td>{c.usuario_email}{c.propia ? " (tú)" : ""}</td>}
                <td>{c.cliente_nombre}</td>
                <td style={{ whiteSpace: "nowrap" }}>{fechaHora(c.creada_at)}</td>
                <td style={{ whiteSpace: "nowrap" }}>{fechaHora(c.ultimo_uso_at)}</td>
                <td style={{ textAlign: "right" }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setACortar(c)} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Unplug size={13} /> Desconectar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
