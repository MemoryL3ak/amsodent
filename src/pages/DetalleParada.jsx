import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { FileDown, Loader2, MapPin, PackageSearch, Truck } from "lucide-react";
import { descargarPdfDetalleParada, gruposDetalle, tipoParada } from "../lib/pdfRutaChofer";

/* ============================================================
   Detalle del pedido de una parada (/detalle-parada/<enlace>).

   (2026-12-18) Pedido de Ariel: en el PDF de la ruta, el detalle del pedido
   «debe redirigir [con] un link a otro PDF para ver el detalle de los
   productos del pedido correspondiente». A esta página llega quien pincha
   «ver PDF» en el PDF de la ruta: muestra los productos del pedido y descarga
   su PDF. Pública, sin sesión (la abre el chofer en su teléfono): solo
   funciona con el enlace firmado por el servidor, que vence a los 30 días.
   `?pedido=N` deja solo ese pedido de compra cuando el retiro lleva varios.
============================================================ */

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001/api";
const LOGO = "/logo-amsodent.png";
const fechaCL = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const num = (n) => (Number.isInteger(Number(n)) ? String(Number(n)) : String(Number(n)).replace(".", ","));

export default function DetalleParada() {
  const { token = "" } = useParams();
  const pedido = Number(new URLSearchParams(window.location.search).get("pedido")) || null;
  const [estado, setEstado] = useState("cargando"); // cargando | listo | error
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [generando, setGenerando] = useState(false);
  const [aviso, setAviso] = useState("");
  const descargado = useRef(false);

  useEffect(() => {
    let vivo = true;
    fetch(`${API_URL}/choferes/publico/detalle-parada/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (r.ok && j?.parada) { setDatos(j); setEstado("listo"); }
        else { setError(Array.isArray(j?.message) ? j.message.join(" ") : j?.message || "No se pudo abrir este enlace."); setEstado("error"); }
      })
      .catch(() => { if (vivo) { setError("No se pudo conectar con el servidor. Revisa tu conexión y vuelve a abrir el enlace."); setEstado("error"); } });
    return () => { vivo = false; };
  }, [token]);

  const grupos = useMemo(() => {
    if (!datos) return [];
    const todos = gruposDetalle(datos.parada, datos.detalle).filter((g) => g.items.length);
    const elegido = pedido ? todos.filter((g) => Number(g.pedido) === pedido) : [];
    return elegido.length ? elegido : todos;
  }, [datos, pedido]);

  async function descargar() {
    if (!datos || !grupos.length || generando) return;
    setGenerando(true);
    setAviso("");
    const ok = await descargarPdfDetalleParada({ parada: datos.parada, detalle: datos.detalle, pedido });
    setAviso(ok === false ? "No se pudo generar el PDF. Inténtalo de nuevo." : "PDF descargado.");
    setGenerando(false);
  }

  // El enlace promete un PDF: se descarga solo al abrir (una vez); el botón lo repite.
  useEffect(() => {
    if (estado !== "listo" || !grupos.length || descargado.current) return;
    descargado.current = true;
    descargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, grupos]);

  const p = datos?.parada;
  const que = p ? [p.numero_amso, p.titulo && !(p.numero_amso && String(p.titulo).includes(p.numero_amso)) ? p.titulo : null].filter(Boolean).join(" · ") : "";
  const direccion = p ? [p.destino_direccion, p.destino_comuna && !String(p.destino_direccion || "").includes(p.destino_comuna) ? p.destino_comuna : null].filter(Boolean).join(", ") : "";
  const totalProductos = grupos.reduce((a, g) => a + g.items.length, 0);
  const totalUnidades = grupos.reduce((a, g) => a + g.items.reduce((b, it) => b + (Number(it.cantidad) || 0), 0), 0);

  return (
    <div className="detalle-parada">
      <main className="detalle-parada-tarjeta">
        <header className="detalle-parada-cab">
          <img src={LOGO} alt="Amsodent Medical" />
          <div>
            <h1>Detalle del pedido</h1>
            {estado === "listo" && grupos.length > 0 && <p>{grupos.length <= 3 ? grupos.map((g) => g.titulo).join(" · ") : `${grupos.length} pedidos de compra`}</p>}
          </div>
        </header>

        {estado === "cargando" && (
          <div className="detalle-parada-estado"><Loader2 size={26} className="detalle-parada-gira" /> Cargando el detalle…</div>
        )}

        {estado === "error" && (
          <div className="detalle-parada-estado detalle-parada-error">
            <PackageSearch size={30} />
            <b>No se puede mostrar este pedido</b>
            <span>{error}</span>
          </div>
        )}

        {estado === "listo" && (
          <>
            <dl className="detalle-parada-datos">
              <div><dt>Tipo</dt><dd><Truck size={13} /> {tipoParada(p)}</dd></div>
              {que && <div><dt>Despacho / Qué</dt><dd>{que}</dd></div>}
              {p.chofer_nombre && <div><dt>Chofer</dt><dd>{p.chofer_nombre}</dd></div>}
              {p.ruta_fecha && <div><dt>Día de la ruta</dt><dd>{fechaCL(p.ruta_fecha)}</dd></div>}
              {direccion && <div className="detalle-parada-ancho"><dt>Dirección</dt><dd><MapPin size={13} /> {direccion}</dd></div>}
              {p.receptor_nombre && <div><dt>Recibe</dt><dd>{p.receptor_nombre}</dd></div>}
              {p.proveedor_nombre && <div><dt>Proveedor</dt><dd>{p.proveedor_nombre}</dd></div>}
              {(p.bultos || p.detalle_carga) && <div className="detalle-parada-ancho"><dt>Carga</dt><dd>{[p.bultos ? `${p.bultos} ${Number(p.bultos) === 1 ? "caja" : "cajas"}` : null, p.detalle_carga].filter(Boolean).join(" · ")}</dd></div>}
            </dl>

            {grupos.length === 0 ? (
              <div className="detalle-parada-estado">
                <PackageSearch size={28} />
                <b>Esta parada no tiene productos registrados</b>
                <span>Su detalle es lo que dice la carga, más arriba.</span>
              </div>
            ) : (
              <>
                <div className="detalle-parada-acciones">
                  <span>{totalProductos} producto{totalProductos === 1 ? "" : "s"}{totalUnidades ? ` · ${num(totalUnidades)} unidad${totalUnidades === 1 ? "" : "es"}` : ""}</span>
                  <button type="button" className="btn btn-primary btn-sm" onClick={descargar} disabled={generando}>
                    <FileDown size={14} /> {generando ? "Generando…" : "Descargar PDF"}
                  </button>
                </div>
                {aviso && <div className="detalle-parada-aviso" role="status">{aviso}</div>}
                {grupos.map((g) => (
                  <section key={g.titulo} className="detalle-parada-grupo">
                    <h2>{g.titulo}</h2>
                    <ol>
                      {g.items.map((it, i) => (
                        <li key={`${it.sku}-${i}`}>
                          <b>{Number(it.cantidad) > 0 ? `${num(it.cantidad)} ×` : "—"}</b>
                          <span>{it.producto || "Sin nombre"}{it.sku ? <small> {it.sku}</small> : null}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
