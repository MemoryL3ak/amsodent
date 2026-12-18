import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, FileDown, Loader2, MapPin, Plus, Route, Save, Shuffle, StickyNote, Truck, X } from "lucide-react";
import { api } from "../lib/api";
import DropdownSelect from "./ui/DropdownSelect";
import DateFilter from "./DateFilter";
import { cargarGoogleMaps } from "../lib/googleMaps";
import { useStickyState } from "../lib/useStickyState";
import { esRetiro, hoyChile, marcaPedidosCompra, paradaTexto, pedidosDeRetiro, textoPedidosCompra, tieneUbicacion, urlRutaGoogle } from "../lib/rutaChofer";
import { descargarPdfRuta } from "../lib/pdfRutaChofer";

/* ── Rutas del chofer (2026-12-08) ───────────────────────────────────────────
   Pedido de Ariel: «permitir crear viajes a demanda de tipo retiro y permitir
   armar la ruta con despachos y retiros y que muestre la ruta final del chofer
   a través de un mapa».
   Se elige el chofer y el día: arriba quedan sus paradas en orden (sus viajes
   activos, despachos y retiros), que se reordenan con las flechas o con
   «Ordenar por cercanía» (Google calcula el mejor orden). Se le pueden sumar
   despachos «Por despachar» (se le asignan) o un retiro nuevo. El mapa
   dibuja la ruta; «Guardar ruta» deja el orden, que el chofer ve en su
   portal, y «Abrir en Google Maps» la abre para navegarla.
   (2026-12-10) Punto 10 del lote: la nota de cada viaje/retiro se ve en el
   listado de paradas, «Exportar PDF» descarga la ruta en orden para el
   chofer, y se marcan los despachos «Post Venta» y el proveedor del retiro. */

/* Clave de una fila «Por despachar»: la guía, o el despacho adicional (una
   misma guía puede tener varios desde 2026-12-10). */
const claveDe = (g) => (g?.adicional_id ? `adic-${g.adicional_id}` : `guia-${g?.documento_id}`);

const ESTADO_COLOR = { Asignado: "#1d4ed8", "En ruta": "#0d9488", Entregado: "#15803d", "No entregado": "#b91c1c" };

function Etiqueta({ retiro, postVenta }) {
  return (
    <>
      <span style={{ fontSize: 10.5, fontWeight: 800, padding: "1px 7px", borderRadius: 999, color: retiro ? "#7c2d12" : "#1e3a8a", background: retiro ? "#ffedd5" : "#dbeafe", whiteSpace: "nowrap" }}>
        {retiro ? "Retiro" : "Despacho"}
      </span>
      {postVenta && <span className="ruta-chofer-postventa">Post Venta</span>}
    </>
  );
}

export default function RutaChofer({ choferes, porDespachar, setToast, onNuevoRetiro, onCambio, recarga = 0 }) {
  const [choferId, setChoferId] = useStickyState("despachos.ruta.chofer", "");
  const [fecha, setFecha] = useState(hoyChile());
  const [origen, setOrigen] = useStickyState("despachos.ruta.origen", "");
  const [datos, setDatos] = useState(null); // { listo, mensaje, paradas }
  const [orden, setOrden] = useState([]); // ids de las paradas en la ruta
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [optimizando, setOptimizando] = useState(false);
  const [agregando, setAgregando] = useState(null);
  const [resumenMapa, setResumenMapa] = useState("");
  const [avisoMapa, setAvisoMapa] = useState("");
  const [cambios, setCambios] = useState(false);
  const [exportando, setExportando] = useState(false);

  const mapaRef = useRef(null);
  const mapaObj = useRef(null);
  const capas = useRef({ renderer: null, marcas: [], linea: null });

  const cargar = useCallback(async () => {
    if (!choferId || !fecha) { setDatos(null); setOrden([]); return; }
    setCargando(true);
    try {
      const r = await api.get(`/choferes/rutas?chofer_id=${encodeURIComponent(choferId)}&fecha=${fecha}`);
      setDatos(r);
      const paradas = Array.isArray(r?.paradas) ? r.paradas : [];
      // En la ruta: las del día con orden y, si no hay ninguna, todas las activas.
      const delDia = paradas.filter((v) => v.ruta_fecha === fecha && v.ruta_orden != null).map((v) => v.id);
      setOrden(delDia.length ? delDia : paradas.filter((v) => v.estado === "Asignado" || v.estado === "En ruta").map((v) => v.id));
      setCambios(false);
    } catch (e) {
      setDatos({ listo: true, error: e?.message || "No se pudo leer la ruta.", paradas: [] });
    } finally {
      setCargando(false);
    }
  }, [choferId, fecha]);
  useEffect(() => { cargar(); }, [cargar, recarga]);

  const porId = useMemo(() => new Map((datos?.paradas || []).map((v) => [v.id, v])), [datos]);
  const enRuta = useMemo(() => orden.map((id) => porId.get(id)).filter(Boolean), [orden, porId]);
  const fuera = useMemo(() => (datos?.paradas || []).filter((v) => !orden.includes(v.id) && (v.estado === "Asignado" || v.estado === "En ruta")), [datos, orden]);
  const sinUbicacion = enRuta.filter((v) => !tieneUbicacion(v)).length;
  const enlace = urlRutaGoogle(enRuta, origen);

  function mover(i, d) {
    const j = i + d;
    if (j < 0 || j >= orden.length) return;
    const n = [...orden];
    [n[i], n[j]] = [n[j], n[i]];
    setOrden(n);
    setCambios(true);
  }
  const quitar = (id) => { setOrden((o) => o.filter((x) => x !== id)); setCambios(true); };
  const sumar = (id) => { setOrden((o) => [...o, id]); setCambios(true); };

  async function guardar() {
    setGuardando(true);
    try {
      const r = await api.put("/choferes/rutas", { chofer_id: choferId, fecha, viaje_ids: orden });
      setDatos(r);
      setCambios(false);
      setToast?.({ type: "success", message: `Ruta guardada: ${orden.length} parada${orden.length === 1 ? "" : "s"}. El chofer la ve en ese orden en su portal.` });
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo guardar la ruta." });
    } finally {
      setGuardando(false);
    }
  }

  // Asigna un despacho «Por despachar» a este chofer y lo suma a la ruta.
  // (2026-12-10) Un despacho adicional (Post Venta) se asigna por su id.
  async function agregarDespacho(g) {
    setAgregando(claveDe(g));
    try {
      const v = await api.post("/choferes/viajes", g.adicional_id
        ? { chofer_id: choferId, despacho_adicional_id: g.adicional_id, ruta_fecha: fecha }
        : { chofer_id: choferId, licitacion_documento_id: g.documento_id, ruta_fecha: fecha });
      setToast?.({ type: "success", message: `Despacho ${g.numero_amso || g.numero_guia || g.documento_id} asignado y sumado a la ruta.` });
      await cargar();
      if (v?.id) setOrden((o) => (o.includes(v.id) ? o : [...o, v.id]));
      setCambios(true);
      onCambio?.();
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo asignar el despacho." });
    } finally {
      setAgregando(null);
    }
  }

  // (2026-12-10) PDF con la ruta en orden (lo que está en pantalla, guardado o no).
  async function exportarPdf() {
    if (!enRuta.length) return;
    setExportando(true);
    try {
      // (2026-12-17) Productos y cantidades de cada parada. Si no se pueden leer, el PDF sale igual.
      // (2026-12-18) También los retiros con pedidos de compra traen productos.
      const conDocumento = enRuta.some((v) => v.licitacion_documento_id || pedidosDeRetiro(v).length > 0);
      const detalle = conDocumento ? await api.post("/choferes/rutas/detalle", { viaje_ids: enRuta.map((v) => v.id) }).catch(() => null) : { detalles: {} };
      const ok = await descargarPdfRuta({ chofer: choferes.find((c) => c.id === choferId), fecha, origen, paradas: enRuta, resumen: resumenMapa, detalles: detalle?.detalles || {}, enlaces: detalle?.enlaces || {}, base: window.location.origin });
      if (ok === false) throw new Error("No se pudo generar el PDF.");
      if (!detalle) setToast?.({ type: "warning", message: "PDF descargado, pero sin los productos de cada despacho: no se pudieron leer. Vuelve a exportarlo en un momento." });
      else if (cambios) setToast?.({ type: "success", message: "PDF descargado con el orden en pantalla. Recuerda guardar la ruta para que el chofer la vea así." });
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo generar el PDF." });
    } finally {
      setExportando(false);
    }
  }

  /* ── Mapa ── */
  const limpiarCapas = () => {
    const c = capas.current;
    c.renderer?.setMap(null);
    c.marcas.forEach((m) => m.setMap(null));
    c.linea?.setMap(null);
    capas.current = { renderer: null, marcas: [], linea: null };
  };

  useEffect(() => {
    let cancelado = false;
    const puntos = enRuta.filter(tieneUbicacion);
    setResumenMapa("");
    setAvisoMapa("");
    if (!mapaRef.current) return undefined;
    cargarGoogleMaps()
      .then((google) => {
        if (cancelado || !mapaRef.current) return;
        if (!mapaObj.current) {
          mapaObj.current = new google.maps.Map(mapaRef.current, { center: { lat: -33.45, lng: -70.66 }, zoom: 10, mapTypeControl: false, streetViewControl: false, fullscreenControl: true });
        }
        limpiarCapas();
        if (!puntos.length) return;
        const salida = origen.trim() || paradaTexto(puntos[0]);
        const paradas = origen.trim() ? puntos : puntos.slice(1);
        if (!paradas.length) {
          // Una sola parada sin salida: un marcador.
          const p = puntos[0];
          if (p.destino_lat != null) {
            const m = new google.maps.Marker({ map: mapaObj.current, position: { lat: Number(p.destino_lat), lng: Number(p.destino_lng) }, label: "1" });
            capas.current.marcas.push(m);
            mapaObj.current.setCenter(m.getPosition());
            mapaObj.current.setZoom(14);
          }
          return;
        }
        const servicio = new google.maps.DirectionsService();
        servicio.route(
          {
            origin: salida,
            destination: paradaTexto(paradas[paradas.length - 1]),
            waypoints: paradas.slice(0, -1).slice(0, 23).map((p) => ({ location: paradaTexto(p), stopover: true })),
            travelMode: google.maps.TravelMode.DRIVING,
          },
          (res, estado) => {
            if (cancelado) return;
            if (estado === "OK" && res) {
              const renderer = new google.maps.DirectionsRenderer({ map: mapaObj.current, directions: res, polylineOptions: { strokeColor: "#1e9295", strokeWeight: 5 } });
              capas.current.renderer = renderer;
              const tramos = res.routes?.[0]?.legs || [];
              const km = tramos.reduce((a, l) => a + (l.distance?.value || 0), 0) / 1000;
              const min = Math.round(tramos.reduce((a, l) => a + (l.duration?.value || 0), 0) / 60);
              setResumenMapa(`${km.toLocaleString("es-CL", { maximumFractionDigits: 1 })} km · ${min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`} manejando (sin contar las paradas)`);
              return;
            }
            // Sin el servicio de rutas: marcadores numerados unidos por una línea.
            const conCoords = puntos.filter((p) => p.destino_lat != null && p.destino_lng != null);
            const limites = new google.maps.LatLngBounds();
            conCoords.forEach((p) => {
              const pos = { lat: Number(p.destino_lat), lng: Number(p.destino_lng) };
              capas.current.marcas.push(new google.maps.Marker({ map: mapaObj.current, position: pos, label: String(enRuta.indexOf(p) + 1) }));
              limites.extend(pos);
            });
            if (conCoords.length > 1) {
              capas.current.linea = new google.maps.Polyline({ map: mapaObj.current, path: conCoords.map((p) => ({ lat: Number(p.destino_lat), lng: Number(p.destino_lng) })), strokeColor: "#1e9295", strokeWeight: 4 });
              mapaObj.current.fitBounds(limites);
            } else if (conCoords.length === 1) {
              mapaObj.current.setCenter(limites.getCenter());
              mapaObj.current.setZoom(14);
            }
            setAvisoMapa(`Google no pudo trazar el camino (${estado}): se muestran las paradas con ubicación exacta unidas en orden. «Abrir en Google Maps» igual funciona.`);
          },
        );
      })
      .catch((e) => { if (!cancelado) setAvisoMapa(e?.message || "No se pudo cargar Google Maps."); });
    return () => { cancelado = true; };
  }, [enRuta, origen]);

  // «Ordenar por cercanía»: Google ordena las paradas intermedias.
  async function optimizar() {
    const puntos = enRuta.filter(tieneUbicacion);
    if (puntos.length < 3 && !(origen.trim() && puntos.length >= 2)) { setToast?.({ type: "error", message: "Hacen falta al menos 3 paradas con dirección (o 2 con «Salida desde»)." }); return; }
    setOptimizando(true);
    try {
      const google = await cargarGoogleMaps();
      const conSalida = !!origen.trim();
      const salida = conSalida ? origen.trim() : paradaTexto(puntos[0]);
      const medio = conSalida ? puntos : puntos.slice(1, -1);
      const destino = conSalida ? origen.trim() : paradaTexto(puntos[puntos.length - 1]);
      const res = await new Promise((ok, mal) => new google.maps.DirectionsService().route({
        origin: salida,
        destination: destino,
        waypoints: medio.slice(0, 23).map((p) => ({ location: paradaTexto(p), stopover: true })),
        optimizeWaypoints: true,
        travelMode: google.maps.TravelMode.DRIVING,
      }, (r, estado) => (estado === "OK" ? ok(r) : mal(new Error(`Google no pudo ordenar la ruta (${estado}).`)))));
      const ordenGoogle = res.routes?.[0]?.waypoint_order || [];
      const medioOrdenado = ordenGoogle.map((i) => medio[i]).filter(Boolean);
      const nuevos = conSalida ? medioOrdenado : [puntos[0], ...medioOrdenado, puntos[puntos.length - 1]];
      const sinDir = enRuta.filter((v) => !tieneUbicacion(v));
      setOrden([...nuevos, ...sinDir].map((v) => v.id));
      setCambios(true);
      setToast?.({ type: "success", message: `Paradas ordenadas por cercanía${conSalida ? " (ida y vuelta desde la salida)" : ""}. Revisa y guarda la ruta.` });
    } catch (e) {
      setToast?.({ type: "error", message: e?.message || "No se pudo ordenar la ruta." });
    } finally {
      setOptimizando(false);
    }
  }

  const chofer = choferes.find((c) => c.id === choferId);
  const opcionesChofer = choferes.filter((c) => c.activo).map((c) => ({ value: c.id, label: c.nombre }));

  return (
    <div className="ruta-chofer">
      <div className="filter-bar">
        <div className="filter-field">
          <label className="filter-label">Chofer</label>
          <DropdownSelect value={choferId} onChange={setChoferId} placeholder="Elige un chofer…" options={opcionesChofer} minWidth={200} />
        </div>
        <div className="filter-field">
          <label className="filter-label">Día de la ruta</label>
          <DateFilter value={fecha} onChange={(v) => setFecha(v || hoyChile())} placeholder="Día" />
        </div>
        <div className="filter-field" style={{ minWidth: 220, flex: "1 1 240px" }}>
          <label className="filter-label">Salida desde (opcional)</label>
          <input className="input" value={origen} onChange={(e) => setOrigen(e.target.value)} placeholder="Ej.: dirección de la bodega" />
        </div>
      </div>

      {!choferId ? (
        <div className="surface"><div className="surface-body" style={{ textAlign: "center", color: "var(--text-muted)", padding: "36px 0" }}>Elige un chofer para armar su ruta del día.</div></div>
      ) : datos?.listo === false ? (
        <div className="surface"><div className="surface-body" style={{ color: "#b45309" }}>{datos.mensaje}</div></div>
      ) : (
        <div className="ruta-chofer-cuerpo">
          <div className="ruta-chofer-lista">
            <div className="ruta-chofer-acciones">
              <button type="button" className="btn btn-primary btn-sm" onClick={guardar} disabled={guardando || cargando || !cambios} title={cambios ? "Guarda el orden: el chofer lo ve así en su portal" : "Sin cambios por guardar"}>
                {guardando ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Guardar ruta
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={optimizar} disabled={optimizando || enRuta.length < 2} title="Google ordena las paradas para recorrer menos">
                {optimizando ? <Loader2 size={14} className="spin" /> : <Shuffle size={14} />} Ordenar por cercanía
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNuevoRetiro?.({ choferId, fecha })} title={`Crear un retiro para ${chofer?.nombre || "este chofer"}`}>
                <Plus size={14} /> Nuevo retiro
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={exportarPdf} disabled={exportando || cargando || enRuta.length === 0} title="Descarga la ruta en orden, con la dirección, la carga y la nota de cada parada">
                {exportando ? <Loader2 size={14} className="spin" /> : <FileDown size={14} />} Exportar PDF
              </button>
              {enlace && (
                <a className="btn btn-secondary btn-sm" href={enlace} target="_blank" rel="noreferrer" title="Abre la ruta completa en Google Maps (sirve para navegarla)">
                  <ExternalLink size={14} /> Abrir en Google Maps
                </a>
              )}
            </div>
            {datos?.error && <div style={{ color: "#b91c1c", fontSize: 12.5 }}>{datos.error}</div>}
            {cambios && <div style={{ fontSize: 12, color: "#b45309" }}>Hay cambios sin guardar.</div>}

            <div className="ruta-chofer-titulo"><Route size={14} /> Paradas en la ruta · {enRuta.length}</div>
            {cargando ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Cargando…</div>
            ) : enRuta.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Sin paradas. Suma sus viajes, un despacho «Por despachar» o un retiro.</div>
            ) : (
              <ol className="ruta-chofer-paradas">
                {enRuta.map((v, i) => (
                  <li key={v.id}>
                    <span className="ruta-chofer-n">{i + 1}</span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <Etiqueta retiro={esRetiro(v)} postVenta={v.post_venta} />
                        {/* (2026-12-17) Retiro de pedidos de compra de Gestión de compras ((2026-12-18) puede ser más de uno). */}
                        {pedidosDeRetiro(v).length > 0 && <span className="despachos-pedido-chip" title={`${textoPedidosCompra(pedidosDeRetiro(v))}: lo que este retiro va a buscar; sus productos salen en el PDF`}>{marcaPedidosCompra(pedidosDeRetiro(v))}</span>}
                        <b style={{ fontSize: 13, overflowWrap: "anywhere" }}>{v.numero_amso || v.titulo || "Viaje"}</b>
                        <span style={{ fontSize: 11, fontWeight: 700, color: ESTADO_COLOR[v.estado] || "#64748b" }}>{v.estado}</span>
                      </div>
                      {v.numero_amso && v.titulo && !String(v.titulo).includes(v.numero_amso) && <div style={{ fontSize: 12, color: "#1f2937", overflowWrap: "anywhere" }}>{v.titulo}</div>}
                      {v.proveedor_nombre && <div style={{ fontSize: 12, color: "#475569", overflowWrap: "anywhere" }}>Proveedor: <b>{v.proveedor_nombre}</b></div>}
                      <div style={{ fontSize: 12, color: tieneUbicacion(v) ? "#475569" : "#b45309", overflowWrap: "anywhere" }}>
                        <MapPin size={11} style={{ verticalAlign: -1 }} /> {[v.destino_direccion, v.destino_comuna].filter(Boolean).join(", ") || "Sin dirección: edítala en «Despachos» para verla en el mapa"}
                      </div>
                      {v.notas && (
                        <div className="ruta-chofer-nota" title="Nota del viaje">
                          <StickyNote size={11} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{v.notas}</span>
                        </div>
                      )}
                    </div>
                    <div className="ruta-chofer-botones">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir"><ArrowUp size={14} /></button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => mover(i, 1)} disabled={i === enRuta.length - 1} aria-label="Bajar"><ArrowDown size={14} /></button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => quitar(v.id)} aria-label="Sacar de la ruta" title="Sacar de la ruta (el viaje sigue asignado)"><X size={14} /></button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {sinUbicacion > 0 && <div style={{ fontSize: 12, color: "#b45309" }}>{sinUbicacion} parada{sinUbicacion === 1 ? "" : "s"} sin dirección no sale{sinUbicacion === 1 ? "" : "n"} en el mapa.</div>}

            {fuera.length > 0 && (
              <>
                <div className="ruta-chofer-titulo">Otros viajes activos del chofer · {fuera.length}</div>
                <ul className="ruta-chofer-extra">
                  {fuera.map((v) => (
                    <li key={v.id}>
                      <Etiqueta retiro={esRetiro(v)} postVenta={v.post_venta} />
                      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{v.numero_amso || v.titulo || "Viaje"} <span style={{ color: "var(--text-muted)" }}>{v.destino_comuna || ""}</span>{v.notas && <span className="ruta-chofer-nota-corta" title={v.notas}> · {v.notas}</span>}</span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => sumar(v.id)}><Plus size={13} /> A la ruta</button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {porDespachar.length > 0 && (
              <>
                <div className="ruta-chofer-titulo"><Truck size={14} /> Por despachar (sin chofer) · {porDespachar.length}</div>
                <ul className="ruta-chofer-extra ruta-chofer-pendientes">
                  {porDespachar.slice(0, 40).map((g) => (
                    <li key={claveDe(g)}>
                      <Etiqueta retiro={false} postVenta={g.post_venta} />
                      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{g.numero_amso || g.numero_guia || `Doc ${g.documento_id}`} <span style={{ color: "var(--text-muted)" }}>{g.cliente_nombre || ""}{g.comuna ? ` · ${g.comuna}` : ""}</span>{g.nota && <span className="ruta-chofer-nota-corta" title={g.nota}> · {g.nota}</span>}</span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => agregarDespacho(g)} disabled={agregando === claveDe(g)} title={`Asignar a ${chofer?.nombre || "este chofer"} y sumarlo a la ruta`}>
                        {agregando === claveDe(g) ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} Asignar
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="ruta-chofer-mapa-caja">
            <div ref={mapaRef} className="ruta-chofer-mapa" aria-label="Mapa de la ruta del chofer" />
            {resumenMapa && <div style={{ fontSize: 12.5, color: "#0f766e", fontWeight: 600 }}>{resumenMapa}</div>}
            {avisoMapa && <div style={{ fontSize: 12, color: "#b45309" }}>{avisoMapa}</div>}
            <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
              {origen.trim() ? "La ruta parte en «Salida desde»." : "Sin «Salida desde», la ruta parte en la primera parada."} Las paradas sin dirección no se dibujan.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
