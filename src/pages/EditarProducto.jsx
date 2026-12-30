// EditarProducto.jsx
import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import { soloVeProductos } from "../lib/productosSoloVer";
import { useParams, useNavigate } from "react-router-dom";
import Toast from "../components/Toast";
import Select from "react-select";
import { pdf } from "@react-pdf/renderer";
import { FichaTecnicaDocument } from "../components/FichaTecnica";
import { nombreArchivoFicha } from "../utils/nombreArchivoFicha";
import { FACTOR_LISTA_3, calcularLista3 } from "../lib/listas";
import CampoCosto2 from "../components/CampoCosto2";
import EquivalentesProducto from "../components/EquivalentesProducto";
import { mensajeBsale, tipoAvisoBsale } from "../lib/bsaleProducto";
import { avisarProductoActualizado } from "../lib/productosCanal";
import CampoCodigoBarra, { limpiarCodigoBarra } from "../components/CampoCodigoBarra";
import ContadorMinimoTexto from "../components/ContadorMinimoTexto";
import { CAMPOS_TEXTO_MINIMO, mensajeTextosCortos, textosCortos } from "../utils/minimoTextoProducto";

/* ============================================================
   BUSCADOR MEJORADO (igual que licitaciones)
============================================================ */
function normalizarTexto(str) {
  return (str ?? "")
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function filtrarPorTerminos(option, inputValue) {
  const q = normalizarTexto(inputValue);
  if (!q) return true;

  const label = normalizarTexto(option.label);
  const terms = q.split(" ").filter(Boolean);
  return terms.every((t) => label.includes(t));
}

/* ============================================================
   CATEGORÍAS (LISTA)
============================================================ */
const CATEGORIAS = [
  "Prevención e Higiene",
  "Consumibles",
  "Blanqueamiento",
  "Operatoria",
  "Endodoncia",
  "Periodoncia",
  "Cirugía",
  "Ortodoncia",
  "Equipos y Otros",
  "Esterilización",
  "Fresas y Pulido",
  "Instrumental",
  "Radiología",
  "Impresión",
  "Laboratorio",
  "Insumos Médicos",
  "Desinfección",
];

const opcionesCategoria = CATEGORIAS.map((c) => ({ value: c, label: c }));

// Formato monetario CLP — agrupa miles con punto, sin decimales.
function formatearCLDesdeString(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("es-CL");
}

// Categoría que entra al Showroom del portal (misma del servidor).
const CATEGORIA_SHOWROOM = "Prevención e Higiene";

function numFromCL(value) {
  if (typeof value === "number") return value;
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

// Input monetario CLP con "$" como prefijo. Comparte estética con el resto
// de inputs del form (class "input" del design system).
function MoneyInput({ value, onChange, readOnly = false, placeholder = "" }) {
  const display = typeof value === "number"
    ? (value > 0 ? value.toLocaleString("es-CL") : "")
    : (value ?? "");
  return (
    <div style={{ position: "relative" }}>
      <span
        style={{
          position: "absolute",
          left: 10,
          top: "50%",
          transform: "translateY(-50%)",
          color: "var(--text-muted)",
          fontSize: 13.5,
          pointerEvents: "none",
        }}
      >
        $
      </span>
      <input
        type="text"
        inputMode="numeric"
        readOnly={readOnly}
        placeholder={placeholder}
        className="input"
        style={{ paddingLeft: 22, background: readOnly ? "var(--bg)" : undefined }}
        value={display}
        onChange={(e) => onChange?.(e.target.value)}
      />
    </div>
  );
}

/* ============================================================
   ESTILOS react-select — design system
============================================================ */
const selectStyles = {
  control: (base, state) => ({
    ...base,
    minHeight: "36px",
    height: "36px",
    borderRadius: "var(--radius)",
    borderColor: state.isFocused ? "var(--primary)" : "var(--border-strong)",
    backgroundColor: "var(--surface)",
    boxShadow: state.isFocused ? "0 0 0 2px rgba(40,174,177,.15)" : "none",
    fontSize: "13.5px",
    ":hover": { borderColor: "var(--primary)" },
  }),
  valueContainer: (base) => ({ ...base, padding: "0 10px" }),
  indicatorsContainer: (base) => ({ ...base, height: "36px" }),
  indicatorSeparator: () => ({ display: "none" }),
  menu: (base) => ({ ...base, zIndex: 50, fontSize: "13.5px" }),
  menuPortal: (base) => ({ ...base, zIndex: 99999 }),
  option: (base, state) => ({
    ...base,
    backgroundColor: state.isFocused ? "var(--primary-light)" : "white",
    color: state.isFocused ? "var(--primary-dark)" : "var(--text)",
    cursor: "pointer",
  }),
};

export default function EditarProducto() {
  const { id } = useParams();
  const navigate = useNavigate();
  // (2026-10-22) ?desde=cotizacion → se abrió con el botón «Editar» de una
  // línea de cotización (otra pestaña). El guardado se propaga como siempre;
  // el aviso recuerda que la cotización abierta ya tomó los cambios.
  const desdeCotizacion = (() => {
    try {
      return new URLSearchParams(window.location.search).get("desde") === "cotizacion";
    } catch {
      return false;
    }
  })();
  // ?validacion=1 → la pantalla se abrió desde el modal de validación de un
  // transitorio, con una cotización en curso en otra pestaña: los cambios NO
  // se propagan a las cotizaciones ya creadas (solo a la que se está
  // creando, que los recoge al volver a su pestaña).
  const desdeValidacion = (() => {
    try {
      return new URLSearchParams(window.location.search).get("validacion") === "1";
    } catch {
      return false;
    }
  })();

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const [rol, setRol] = useState(null);
  // (2026-10-20) Permiso «ver_costos»: ve el costo (solo lectura) sin ser admin.
  const [verCostos, setVerCostos] = useState(false);
  // (2026-11-05) Historial de cambios de precio del producto (alerta de
  // actualización de precio): antes → después, quién y cuándo. El servidor
  // solo manda el costo a quien puede verlo.
  const [historialPrecios, setHistorialPrecios] = useState([]);
  const cargarHistorialPrecios = () =>
    api
      .get(`/productos/${id}/precios-cambios`)
      .then((r) => setHistorialPrecios(Array.isArray(r?.cambios) ? r.cambios : []))
      .catch(() => setHistorialPrecios([]));
  useEffect(() => { cargarHistorialPrecios(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // (2026-10-27) Permiso «editar_productos»: edita el formulario completo como
  // un admin (precios, costo, medidas, SKU, link), salvo aprobar pendientes.
  const [editaCatalogo, setEditaCatalogo] = useState(false);
  // (2026-11-26) Permiso «productos_ver»: ve el catálogo, no edita.
  const [soloVer, setSoloVer] = useState(false);

  // ✅ guardamos el SKU original para evitar "borrados" accidentales
  const [skuOriginal, setSkuOriginal] = useState("");
  // (2026-12-03) Textos del detalle como están guardados: el mínimo de 30
  // caracteres se exige solo en los que se modifican (utils/minimoTextoProducto.js).
  const [textosOriginales, setTextosOriginales] = useState({});
  /* (2026-11-17) Pedido de Ariel: «en el módulo de productos no se modifica el
     precio y costo; ahora se hace desde el nuevo módulo de actualización de
     precio». En un producto del catálogo el costo y las listas quedan de solo
     lectura aquí y se cambian en Productos → Actualización de precios (el
     servidor tampoco los acepta desde esta ficha). Un producto que todavía se
     está definiendo —Transitorio o Pendiente de aprobación, según como está
     GUARDADO, no según lo que se elija en el formulario— los conserva
     editables: es donde se le pone costo y precio por primera vez. */
  const [estadoGuardado, setEstadoGuardado] = useState("");
  // (2026-12-29) El Costo 2 aparece si el producto lo tiene habilitado o con el botón «Agregar Costo 2».
  const [conCosto2, setConCosto2] = useState(false);
  const [lista3Guardada, setLista3Guardada] = useState(0);
  const [puedeActualizarPrecios, setPuedeActualizarPrecios] = useState(false);
  const preciosBloqueados = useMemo(() => {
    const e = String(estadoGuardado || "").trim().toLowerCase();
    // (2026-11-19) «Temporal» (de otra casa dental): también se le pone costo y precio aquí.
    return !!e && !["transitorio", "transsitorio", "temporal", "pendiente aprobación", "pendiente aprobacion"].includes(e);
  }, [estadoGuardado]);

  const [producto, setProducto] = useState({
    sku: "",
    estado: "",
    nombre: "",
    marca: "",
    sku_marca: "",
    codigo_barra: "",
    equivalente_1: "",
    equivalente_2: "",
    equivalente_3: "",
    categoria: "",
    formato: "",
    imagen_url: "",
    presentacion: "",
    descripcion: "",
    composicion: "",
    uso_indicaciones: "",
    beneficios: "",
    modo_uso: "",
    almacenamiento: "",
    datos_clave: "",
    peso: 0,
    alto: 0,
    largo: 0,
    ancho: 0,
    metro_cubico: 0,
    costo: 0,
    costo2: "",
    lista1: 0,
    lista2: 0,
    lista3: 0,
    precio_sugerido: "",
    showroom: null,
    link_referencia: "",
    creado_por: "",
    created_at: "",
  });
  const [imagenFile, setImagenFile] = useState(null);
  const [imagenPreview, setImagenPreview] = useState("");
  const [imagenDisplayUrl, setImagenDisplayUrl] = useState("");
  const [generandoFicha, setGenerandoFicha] = useState(false);
  const [creadoPorNombre, setCreadoPorNombre] = useState("");

  /* ==========================================================
     Rol
  ========================================================== */
  const rolNorm = useMemo(() => {
    const r = (rol ?? "").toString().trim().toLowerCase();
    if (!r) return "";
    if (r === "admin" || r === "administrador") return "admin";
    if (
      r === "jefe_ventas" ||
      r === "jefe ventas" ||
      r === "jefe-ventas" ||
      r === "jefe de ventas" ||
      r === "jefe_ventas_especial" ||
      r === "contabilidad"
    ) {
      return "jefe_ventas";
    }
    if (r === "ventas" || r === "ventas_especial") return "ventas";
    return r;
  }, [rol]);

  const esAdmin = useMemo(
    () => rolNorm === "admin" || rolNorm === "administrador",
    [rolNorm]
  );
  // Edita como admin; aprobar un producto pendiente sigue siendo solo de esAdmin.
  const editaComoAdmin = esAdmin || editaCatalogo;

  const metroCubico = useMemo(() => {
    const a = Number(producto.alto) || 0;
    const l = Number(producto.largo) || 0;
    const an = Number(producto.ancho) || 0;
    if (!a || !l || !an) return "";
    return (a * l * an).toFixed(3);
  }, [producto.alto, producto.largo, producto.ancho]);

  const margenVenta = useMemo(() => {
    const precioVenta = numFromCL(producto.lista1);
    const costoNum = numFromCL(producto.costo);
    if (precioVenta <= 0) return "0.00%";
    const margen = ((precioVenta - costoNum) / precioVenta) * 100;
    return `${margen.toFixed(2)}%`;
  }, [producto.lista1, producto.costo]);

  const margenVentaNum = useMemo(() => {
    const precioVenta = numFromCL(producto.lista1);
    const costoNum = numFromCL(producto.costo);
    if (precioVenta <= 0) return 0;
    return ((precioVenta - costoNum) / precioVenta) * 100;
  }, [producto.lista1, producto.costo]);

  // (2026-12-22) Costo 2: el de las listas 2 y 3. Vacío = el mismo Costo 1.
  const costoListas23 = numFromCL(producto.costo2) || numFromCL(producto.costo);
  const margenVentaLista2 = useMemo(() => {
    const precioVenta = numFromCL(producto.lista2);
    const costoNum = costoListas23;
    if (precioVenta <= 0) return "0.00%";
    const margen = ((precioVenta - costoNum) / precioVenta) * 100;
    return `${margen.toFixed(2)}%`;
  }, [producto.lista2, costoListas23]);

  // Lista 3 siempre calculada (Lista 2 × factor), no editable.
  // (2026-11-17) En un producto del catálogo se muestra la Lista 3 que de verdad rige:
  // la fijada en Actualización de precios o, si no hay, la calculada.
  const lista3Fija = preciosBloqueados && lista3Guardada > 0;
  const lista3Calculada = useMemo(() => {
    return lista3Fija ? lista3Guardada : calcularLista3(numFromCL(producto.lista2));
  }, [producto.lista2, lista3Fija, lista3Guardada]);

  /* Venta showroom: precio al que le sugerimos al cliente del portal revender
     el producto a su paciente. Solo aplica a lo que entra al Showroom — la
     misma regla del servidor: `showroom` manda si está marcado y, si no,
     decide la categoría. */
  const entraAlShowroom =
    producto.showroom === true ||
    (producto.showroom !== false &&
      String(producto.categoria || "").trim().toLowerCase() === CATEGORIA_SHOWROOM.toLowerCase());

  // Lo que gana el cliente: contra la lista 2, que es la que él paga.
  const gananciaShowroom = useMemo(() => {
    const venta = numFromCL(producto.precio_sugerido);
    const paga = numFromCL(producto.lista2) || numFromCL(producto.lista1);
    if (!venta || !paga) return "";
    const gana = venta - paga;
    const pct = Math.round((gana / venta) * 1000) / 10;
    const signo = gana < 0 ? "−" : "";
    return `${signo}$${Math.abs(gana).toLocaleString("es-CL")} (${signo}${Math.abs(pct).toLocaleString("es-CL")}%)`;
  }, [producto.precio_sugerido, producto.lista2, producto.lista1]);

  const lista3Display = useMemo(() => {
    return lista3Calculada > 0 ? lista3Calculada.toLocaleString("es-CL") : "";
  }, [lista3Calculada]);

  const margenVentaLista3 = useMemo(() => {
    const precioVenta = lista3Calculada;
    const costoNum = costoListas23;
    if (precioVenta <= 0) return "0.00%";
    const margen = ((precioVenta - costoNum) / precioVenta) * 100;
    return `${margen.toFixed(2)}%`;
  }, [lista3Calculada, costoListas23]);

  // 1) ✅ ventas NO debe editar productos
    const esVentasOJefe = useMemo(
    () => rolNorm === "ventas" || rolNorm === "jefe_ventas",
    [rolNorm]
  );

  const esProductoTransitorio = useMemo(() => {
    const estado = (producto?.estado ?? "").toString().trim().toLowerCase();
    // (2026-11-19) Un «Temporal» (de otra casa dental) se edita igual que un transitorio.
    if (estado) return estado === "transitorio" || estado === "transsitorio" || estado === "temporal";
    const sku = (producto?.sku ?? "").toString().trim();
    return sku === "";
  }, [producto]);

  const puedeEditarProducto = useMemo(() => {
    if (!rolNorm) return false;
    // (2026-11-26) Permiso «productos_ver»: solo lectura del catálogo.
    if (soloVer) return false;
    // Ventas: puede acceder siempre. Si el producto NO es transitorio, solo
    // podrá editar la sección "Detalle del Producto" (controlado por
    // esVentasNoTransitorio más abajo). Si es transitorio, edita todo.
    return true;
  }, [rolNorm, soloVer]);

  // Ventas mirando un producto ya activo: solo edita "Detalle del Producto";
  // el resto de secciones quedan readonly u ocultas. Los "Pendiente
  // Aprobación" cuentan como transitorios (pedido 2026-09-04): nacen del
  // mismo flujo de ventas y necesitan poder corregir peso/dimensiones.
  const esVentasNoTransitorio = useMemo(() => {
    const estado = (producto?.estado ?? "").toString().trim().toLowerCase();
    const esPendiente = estado === "pendiente aprobación" || estado === "pendiente aprobacion";
    return rolNorm === "ventas" && !editaCatalogo && !esProductoTransitorio && !esPendiente;
  }, [rolNorm, editaCatalogo, esProductoTransitorio, producto]);

  const estadoMostrado =
    producto.estado ||
    ((producto.sku ?? "").toString().trim() ? "Activo" : "Transitorio");
  const esPendienteAprobacion = estadoMostrado === "Pendiente Aprobación";

  // Quién cambia los costos desde esta ficha; en un producto del catálogo se cambian en Actualización de precios.
  const editaCostos = !preciosBloqueados && (editaComoAdmin || (esVentasOJefe && (esProductoTransitorio || esPendienteAprobacion)));
  const urlActualizarPrecios = `/productos/actualizacion-precios?q=${encodeURIComponent(producto.sku || producto.nombre || "")}`;
  // Margen por lista visible para TODOS los roles (pedido 14-08): antes
  // ventas/jefes/contabilidad solo lo veían en transitorios o pendientes.
  const mostrarMargen = true;

  // 2) ✅ admin y jefe_ventas pueden editar SKU (y quien tenga «editar_productos»)
  const puedeEditarSKU = esAdmin || rolNorm === "jefe_ventas" || editaCatalogo;

  useEffect(() => {
    async function obtenerRol() {
      try {
        const perfil = await api.get("/auth/profile");
        setRol(perfil?.rol ?? null);
        setVerCostos(Array.isArray(perfil?.permisos) && perfil.permisos.includes("ver_costos"));
        setEditaCatalogo(Array.isArray(perfil?.permisos) && perfil.permisos.includes("editar_productos"));
        setSoloVer(soloVeProductos(perfil?.rol, perfil?.permisos));
        setPuedeActualizarPrecios(["admin", "administrador"].includes(String(perfil?.rol || "").trim().toLowerCase()) || (Array.isArray(perfil?.permisos) && perfil.permisos.includes("actualizar_precios")));
      } catch {
        setRol(null);
      }
    }

    obtenerRol();
  }, []);

  /* ============================================================
     Cargar datos producto
  ============================================================ */
  useEffect(() => {
    async function cargar() {
      setLoading(true);

      let data;
      try {
        data = await api.get(`/productos/${id}`);
      } catch {
        setToast({ type: "error", message: "Error cargando producto" });
        setLoading(false);
        return;
      }

      const skuDb = (data.sku ?? "").toString().trim();
      const estadoDb = (data.estado ?? (skuDb ? "Activo" : "Transitorio"))
        .toString()
        .trim();

      setSkuOriginal(skuDb);
      setTextosOriginales(Object.fromEntries(CAMPOS_TEXTO_MINIMO.map((c) => [c.clave, data[c.clave] ?? ""])));
      setEstadoGuardado(estadoDb);
      setLista3Guardada(Number(data.lista3) || 0);

      setProducto({
        sku: skuDb,
        estado: estadoDb,
        nombre: data.nombre ?? "",
        marca: data.marca ?? "",
        sku_marca: data.sku_marca ?? "",
        codigo_barra: data.codigo_barra ?? "",
        equivalente_1: data.equivalente_1 ?? "",
        equivalente_2: data.equivalente_2 ?? "",
        equivalente_3: data.equivalente_3 ?? "",
        categoria: data.categoria ?? "",
        formato: data.formato ?? "",
        imagen_url: data.imagen_url ?? "",
        presentacion: data.presentacion ?? "",
        descripcion: data.descripcion ?? "",
        composicion: data.composicion ?? "",
        uso_indicaciones: data.uso_indicaciones ?? "",
        beneficios: data.beneficios ?? "",
        modo_uso: data.modo_uso ?? "",
        almacenamiento: data.almacenamiento ?? "",
        datos_clave: data.datos_clave ?? "",
        peso: data.peso ?? 0,
        alto: data.alto ?? 0,
        largo: data.largo ?? 0,
        ancho: data.ancho ?? 0,
        metro_cubico: data.metro_cubico ?? 0,
        // Guardamos los precios como string formateado para mostrarlos con
        // separador de miles directamente en el input.
        // El costo puede traer centavos (los de una recepción): se muestra en pesos enteros.
        costo: data.costo == null ? "" : formatearCLDesdeString(String(Math.round(Number(data.costo) || 0))),
        costo2: Number(data.costo2) > 0 ? formatearCLDesdeString(String(Math.round(Number(data.costo2)))) : "",
        lista1: formatearCLDesdeString(String(data.lista1 ?? "")),
        lista2: formatearCLDesdeString(String(data.lista2 ?? "")),
        lista3: 0,
        precio_sugerido: formatearCLDesdeString(String(data.precio_sugerido ?? "")),
        showroom: data.showroom ?? null,
        link_referencia: data.link_referencia ?? "",
        creado_por: data.creado_por ?? "",
        created_at: data.created_at ?? "",
        precio_actualizado_at: data.precio_actualizado_at ?? "",
        // Sincronización con Bsale (migración 20261006; si falta, quedan vacíos).
        bsale_variant_id: data.bsale_variant_id ?? null,
        bsale_sync_error: data.bsale_sync_error ?? null,
      });
      setConCosto2(Number(data.costo2) > 0);

      setLoading(false);
    }

    cargar();
  }, [id]);

  // Resuelve el nombre del creador a partir de su email (creado_por).
  useEffect(() => {
    const email = (producto.creado_por || "").trim().toLowerCase();
    if (!email) {
      setCreadoPorNombre("");
      return;
    }
    let alive = true;
    (async () => {
      try {
        const perfiles = await api.post("/usuarios/profiles/by-emails", { emails: [email] });
        if (!alive) return;
        const p = (perfiles || []).find(
          (x) => (x?.email || "").trim().toLowerCase() === email,
        );
        setCreadoPorNombre((p?.nombre || "").trim());
      } catch {
        if (alive) setCreadoPorNombre("");
      }
    })();
    return () => {
      alive = false;
    };
  }, [producto.creado_por]);

  useEffect(() => {
    if (!imagenFile) {
      setImagenPreview("");
      return;
    }

    const url = URL.createObjectURL(imagenFile);
    setImagenPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imagenFile]);

  function sanitizeFilePath(value) {
    return (value ?? "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9 _.\\-]/g, "_")
      .replace(/\s+/g, " ")
      .trim();
  }
  function normalizarNombreArchivo(value) {
    return (value ?? "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^[_-]+|[_-]+$/g, "")
      .toLowerCase();
  }

  async function urlToDataUrl(url) {
    if (!url) return "";
    if (url.startsWith("data:")) return url;
    if (url.includes("/storage/v1/object/")) {
      const path = extractStoragePathFromUrl(url, "product-images");
      return (await dataUrlFromStoragePath("product-images", path)) || "";
    }
    try {
      const res = await fetch(url);
      if (!res.ok) return "";
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result || "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(blob);
      });
    } catch {
      return "";
    }
  }

  async function dataUrlFromStoragePath(bucket, path) {
    if (!bucket || !path) return "";
    try {
      const signedData = await api.get(`/licitaciones/storage/signed-url?bucket=${bucket}&path=${encodeURIComponent(path)}`);
      if (!signedData?.signedUrl) return "";
      const res = await fetch(signedData.signedUrl);
      if (!res.ok) return "";
      const data = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result || "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(data);
      });
    } catch {
      return "";
    }
  }

  function extractStoragePathFromUrl(url, bucket) {
    if (!url || !bucket) return "";
    try {
      const marker = `/${bucket}/`;
      const idx = url.indexOf(marker);
      if (idx === -1) return "";
      return url.slice(idx + marker.length);
    } catch {
      return "";
    }
  }

  async function blobToBase64(blob) {
    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  useEffect(() => {
    let alive = true;

    async function resolverUrl() {
      if (!producto.imagen_url || imagenFile) {
        if (alive) setImagenDisplayUrl("");
        return;
      }

      const raw = producto.imagen_url;
      if (raw.startsWith("http")) {
        if (alive) setImagenDisplayUrl(raw);
        return;
      }

      try {
        const signedData = await api.get(`/licitaciones/storage/signed-url?bucket=product-images&path=${encodeURIComponent(raw)}`);
        if (!alive) return;
        setImagenDisplayUrl(signedData?.signedUrl || "");
      } catch (error) {
        if (!alive) return;
        // La ruta guardada apunta a un archivo que ya no existe en el storage
        // (imagen borrada o nunca subida): se muestra sin imagen, no es fatal.
        console.warn(`Imagen del producto no encontrada en storage (${raw}):`, error?.message || error);
        setImagenDisplayUrl("");
      }
    }

    resolverUrl();
    return () => {
      alive = false;
    };
  }, [producto.imagen_url, imagenFile]);

  async function subirImagenProducto() {
    if (!imagenFile) return "";

    const skuBase = (producto.sku || skuOriginal || "").toString().trim().toUpperCase();
    const formData = new FormData();
    formData.append("file", imagenFile);
    const res = await api.postForm(`/productos/upload-image?sku=${encodeURIComponent(skuBase)}`, formData);
    return res.path;
  }

  async function resolverImagenFicha() {
    if (imagenPreview) return imagenPreview;
    if (imagenDisplayUrl) return imagenDisplayUrl;

    const raw = producto.imagen_url || "";
    if (!raw) return "";
    if (raw.startsWith("http")) return raw;

    const dataUrl = await dataUrlFromStoragePath("product-images", raw);
    if (!dataUrl) return "";
    return dataUrl;
  }
  async function guardarCambios() {
    setToast(null);

    if (!puedeEditarProducto) {
      setToast({
        type: "error",
        message: "Tu rol no permite editar productos.",
      });
      return;
    }

    /* En ACTUALIZACIÓN ningún campo es obligatorio (pedido 2026-08-27), con
       UNA excepción pedida el mismo día: la imagen. Un producto no puede
       quedar sin foto — se exige la existente o una nueva. El resto de los
       campos se puede corregir suelto sin que el guardado exija nada más. */
    if (!imagenFile && !(producto.imagen_url || "").toString().trim()) {
      setToast({
        type: "error",
        message: "La imagen del producto es obligatoria: sube una foto antes de guardar.",
      });
      return;
    }

    // (2026-12-03) Mínimo de 30 caracteres en los textos del detalle que se
    // modificaron en esta edición (pedido de Ariel). Los que no se tocaron no frenan.
    const cortos = textosCortos(producto, textosOriginales);
    if (cortos.length) {
      setToast({ type: "error", message: mensajeTextosCortos(cortos) });
      return;
    }

    let skuFinal = skuOriginal;

    if (puedeEditarSKU) {
      const skuLimpio = (producto.sku ?? "").toString().trim().toUpperCase();
      skuFinal = skuLimpio || skuOriginal;
    }

    skuFinal = (skuFinal ?? "").toString().trim();
    skuFinal = skuFinal.length ? skuFinal : null;

    let estadoFinal = skuFinal ? "Activo" : "Transitorio";
    if (producto.estado === "Pendiente Aprobación" && !esAdmin) {
      estadoFinal = "Pendiente Aprobación";
    }
    // (2026-11-19) Un producto «Temporal» (de otra casa dental) sigue siéndolo al
    // guardar su ficha; solo al asignarle SKU entra al catálogo como «Activo».
    if (!skuFinal && String(estadoGuardado || "").trim().toLowerCase() === "temporal") {
      estadoFinal = "Temporal";
    }

    let imagenUrl = producto.imagen_url || "";
    if (imagenFile) {
      try {
        imagenUrl = await subirImagenProducto();
      } catch (e) {
        console.error(e);
        setToast({ type: "error", message: "Error subiendo la imagen del producto." });
        return;
      }
    }

    const payload = {
      sku: skuFinal,
      estado: estadoFinal,
      nombre: producto.nombre,
      marca: producto.marca,
      sku_marca: (producto.sku_marca || "").trim() || null,
      // (2026-11-09) Código de barras (pistola); el servidor avisa si otro producto ya lo tiene.
      codigo_barra: limpiarCodigoBarra(producto.codigo_barra) || null,
      categoria: producto.categoria,
      formato: producto.formato,
      imagen_url: imagenUrl || null,
      presentacion: producto.presentacion,
      descripcion: producto.descripcion,
      composicion: producto.composicion,
      uso_indicaciones: producto.uso_indicaciones,
      beneficios: producto.beneficios,
      modo_uso: producto.modo_uso,
      almacenamiento: producto.almacenamiento,
      datos_clave: producto.datos_clave,
      peso: Number(producto.peso) || 0,
      alto: Number(producto.alto) || 0,
      largo: Number(producto.largo) || 0,
      ancho: Number(producto.ancho) || 0,
      metro_cubico: Number(metroCubico) || 0,
      // (2026-11-17) Los precios de un producto del catálogo no se envían desde la ficha:
      // se cambian en Actualización de precios. Solo viajan mientras el producto se define.
      ...(preciosBloqueados
        ? {}
        : {
            lista1: numFromCL(producto.lista1),
            lista2: numFromCL(producto.lista2),
            // Lista 3 siempre derivada (Lista 2 × 1.08); guardamos 0 y el frontend
            // hace fallback al leer.
            lista3: 0,
          }),
      equivalente_1: (producto.equivalente_1 || "").trim() || null,
      equivalente_2: (producto.equivalente_2 || "").trim() || null,
      equivalente_3: (producto.equivalente_3 || "").trim() || null,
    };

    if (editaCostos) {
      payload.costo = numFromCL(producto.costo);
      payload.costo2 = numFromCL(producto.costo2) || null;
    }

    // Solo se manda cuando el campo está a la vista: así un producto que no
    // entra al Showroom, o un rol que no ve los precios, no lo borra.
    if (entraAlShowroom && !esVentasNoTransitorio) {
      payload.precio_sugerido = numFromCL(producto.precio_sugerido) || null;
    }

    // El link de referencia solo lo puede modificar el administrador (o «editar_productos»).
    if (editaComoAdmin) {
      payload.link_referencia = (producto.link_referencia || "").trim() || null;
    }

    let guardado;
    try {
      // Al completar el SKU o el costo, el backend rellena esos mismos huecos
      // en los ítems de cotizaciones que ya usaban el producto (nunca pisa
      // valores existentes). Si esta pantalla se abrió desde la validación de
      // un transitorio mientras se crea una cotización (?validacion=1), NO se
      // propaga: ese flujo solo debe afectar la cotización en curso.
      guardado = await api.put(`/productos/${id}`, { ...payload, propagar: !desdeValidacion });
    } catch (error) {
      console.error(error);
      setToast({ type: "error", message: "Error al guardar cambios" });
      return;
    }

    // (2026-10-16) La cotización abierta en otra pestaña recibe el producto actualizado.
    avisarProductoActualizado(id);
    // El cambio de precio se registra en segundo plano: se relee un momento después.
    setTimeout(cargarHistorialPrecios, 1500);

    setSkuOriginal(skuFinal ?? "");
    setTextosOriginales(Object.fromEntries(CAMPOS_TEXTO_MINIMO.map((c) => [c.clave, producto[c.clave] ?? ""])));
    // Con el estado ya guardado se decide si los precios siguen editables en la ficha.
    setEstadoGuardado(String(estadoFinal || "").trim());
    // Un Costo 2 que quedó vacío no se habilita: vuelve a ofrecerse el botón.
    const quedaCosto2 = editaCostos ? !!payload.costo2 : conCosto2;
    setConCosto2(quedaCosto2);
    setProducto((prev) => ({
      ...prev,
      costo2: quedaCosto2 ? prev.costo2 : "",
      sku: skuFinal ?? "",
      estado: estadoFinal,
      imagen_url: imagenUrl || "",
    }));

    const prop = guardado?.propagado || {};
    const partes = [];
    if (prop.sku > 0) partes.push(`${prop.sku} ítem(s) recibieron el SKU`);
    if (prop.costo > 0) partes.push(`${prop.costo} ítem(s) recibieron el costo`);
    // SKU recién asignado: el servidor lo creó en Bsale (o dice por qué no).
    const bsale = guardado?.bsale || null;
    if (bsale) aplicarResultadoBsale(bsale);
    const base = partes.length
      ? `Producto actualizado · En cotizaciones ya creadas: ${partes.join(" y ")}.`
      : desdeValidacion || desdeCotizacion
      ? "Producto actualizado: la cotización abierta en la otra pestaña ya tiene los datos nuevos."
      : "Producto actualizado.";
    setToast({
      type: bsale ? tipoAvisoBsale(bsale) : "success",
      message: bsale ? `${base} ${mensajeBsale(bsale)}` : base,
    });
  }

  const [enviandoBsale, setEnviandoBsale] = useState(false);
  function aplicarResultadoBsale(r) {
    setProducto((prev) => ({
      ...prev,
      bsale_variant_id: r?.variante_id ?? (r?.estado === "error" ? prev.bsale_variant_id : prev.bsale_variant_id),
      bsale_sync_error: r?.estado === "error" ? r.mensaje || "error" : r?.error_precios ? r.error_precios : r?.variante_id ? null : prev.bsale_sync_error,
    }));
  }
  async function enviarABsale() {
    if (enviandoBsale || !id) return;
    setEnviandoBsale(true);
    try {
      const r = await api.post(`/productos/${id}/bsale`, {});
      aplicarResultadoBsale(r);
      setToast({ type: tipoAvisoBsale(r), message: mensajeBsale(r) || "Listo." });
    } catch (e) {
      setToast({ type: "error", message: e?.message || "No se pudo enviar a Bsale." });
    } finally {
      setEnviandoBsale(false);
    }
  }

  async function aprobarProducto() {
    if (!esAdmin) return;
    if (guardando) return;
    if (producto.estado !== "Pendiente Aprobación") return;

    setToast(null);
    setGuardando(true);

    try {
      await api.put(`/productos/${id}`, { estado: "Transitorio" });
      // (2026-10-22) La cotización abierta en otra pestaña se entera del nuevo estado.
      avisarProductoActualizado(id);

      setProducto((prev) => ({ ...prev, estado: "Transitorio" }));
      setEstadoGuardado("Transitorio");
      setToast({ type: "success", message: "Producto aprobado." });
    } catch (e) {
      console.error(e);
      setToast({ type: "error", message: "No se pudo aprobar el producto." });
    } finally {
      setGuardando(false);
    }
  }

    
  async function cargarProductoActualizado() {
    const data = await api.get(`/productos/${id}`);
    if (!data) throw new Error("No se pudo obtener el producto actualizado");

    return {
      sku: (data.sku ?? "").toString().trim(),
      nombre: data.nombre ?? "",
      marca: data.marca ?? "",
      sku_marca: data.sku_marca ?? "",
      codigo_barra: data.codigo_barra ?? "",
      categoria: data.categoria ?? "",
      formato: data.formato ?? "",
      imagen_url: data.imagen_url ?? "",
      presentacion: data.presentacion ?? "",
      descripcion: data.descripcion ?? "",
      composicion: data.composicion ?? "",
      uso_indicaciones: data.uso_indicaciones ?? "",
      beneficios: data.beneficios ?? "",
      modo_uso: data.modo_uso ?? "",
      almacenamiento: data.almacenamiento ?? "",
      datos_clave: data.datos_clave ?? "",
      peso: data.peso ?? 0,
      alto: data.alto ?? 0,
      largo: data.largo ?? 0,
      ancho: data.ancho ?? 0,
      metro_cubico: data.metro_cubico ?? 0,
    };
  }

  async function generarFichaTecnica() {
    if (generandoFicha) return;
    setGenerandoFicha(true);
    setToast({ type: "info", message: "Generando ficha tecnica..." });

    const logoUrl = `${window.location.origin}/logo_superior_ficha.png`;
    const marcaAguaUrl = `${window.location.origin}/logo_marca_agua.png`;

    const productoFicha = await cargarProductoActualizado();

try {
      const [logoData, marcaAguaData] = await Promise.all([
        urlToDataUrl(logoUrl),
        urlToDataUrl(marcaAguaUrl),
      ]);
      const productoImg = await resolverImagenFicha();
      const productoImgData = await urlToDataUrl(productoImg);

      const logoSrc      = logoData     || null;
      const marcaAguaSrc = marcaAguaData || null;
      const productoSrc  = productoImgData || productoImg || null;

      const pdfBlob = await pdf(
        <FichaTecnicaDocument
          producto={productoFicha}
          logoSrc={logoSrc}
          marcaAguaSrc={marcaAguaSrc}
          productoSrc={productoSrc}
        />
      ).toBlob();

      const sku = (productoFicha.sku || "").toString().trim();
      const safeSku = (sku || "producto")
        .replace(/[\\/]+/g, "-")
        .replace(/\s+/g, " ")
        .trim();
      // El respaldo en el almacenamiento sigue guardándose por SKU (una ficha por
      // producto, que se pisa al regenerar aunque cambie el nombre).
      const downloadName = `${safeSku}.pdf`;

      const blobUrl = URL.createObjectURL(pdfBlob);
      const link = document.createElement("a");
      link.href = blobUrl;
      // (2026-11-17) El archivo que baja el usuario: «Nombre del producto - SKU.pdf».
      link.download = `${nombreArchivoFicha(productoFicha)}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
      try {
        const pdfBase64 = await blobToBase64(pdfBlob);
        const uploadName = sanitizeFilePath(downloadName);
        const { error: fnError, data: fnData } = await supabase.functions.invoke(
          "upload_ficha",
          {
            body: {
              filePath: uploadName,
              pdfBase64,
            },
          }
        );
        if (fnError) {
          console.error("Error subiendo ficha (Edge Function):", fnError);
        } else if (fnData?.error) {
          console.error("Error subiendo ficha (Edge Function):", fnData.error);
        }
      } catch (uploadErr) {
        console.error("Error subiendo ficha (Edge Function):", uploadErr);
      }

      setToast({
        type: "success",
        message: "Ficha tecnica generada.",
      });
    } catch (e) {
      console.error(e);
      setToast({
        type: "error",
        message: "No se pudo generar la ficha tecnica.",
      });
    } finally {
      // (2026-11-17) Aquí quedaba un `if (container) …` de una versión anterior: la variable ya no
      // existía, el `finally` fallaba y el botón se quedaba en «Generando…» tras bajar la ficha.
      setGenerandoFicha(false);
    }
  }




















  if (loading) return <div className="page"><p style={{color:"var(--text-muted)"}}>Cargando…</p></div>;

  if (!puedeEditarProducto) {
    return (
      <div className="page">
        <div className="surface">
          <div className="surface-body">
            <p style={{fontWeight:600, marginBottom:6}}>Acceso restringido</p>
            <p style={{color:"var(--text-soft)", fontSize:13.5}}>
              {soloVer
                ? "Tu perfil solo permite ver los productos, no editarlos."
                : rolNorm === "ventas"
                ? "El rol ventas solo puede editar productos en estado Transitorio."
                : "Tu rol no permite editar productos."}
            </p>
            <p style={{color:"var(--text-muted)", fontSize:12, marginTop:4}}>
              Rol detectado: <b>{rol ?? "sin rol"}</b>
            </p>
            <div className="btn-row" style={{marginTop:16}}>
              <button type="button" onClick={() => navigate("/productos")} className="btn btn-ghost">← Volver</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {/* HEADER */}
      <div className="page-header">
        <h1 className="page-title">Editar Producto</h1>
        <div className="btn-row">
          {esAdmin && producto.estado === "Pendiente Aprobación" && (
            <button type="button" onClick={aprobarProducto} className="btn btn-primary" disabled={guardando}>
              {guardando ? "Aprobando…" : "Aprobar Producto"}
            </button>
          )}
          <button type="button" onClick={() => navigate("/productos")} className="btn btn-ghost">← Volver</button>
        </div>
      </div>

      {/* INFORMACIÓN GENERAL */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Información General</h3>
        </div>
        <div className="surface-body">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="label">Estado</label>
                  <input
                    className="input"
                    style={esPendienteAprobacion ? {borderColor:"#f59e0b", background:"#fffbeb", color:"#92400e"} : {background:"var(--bg)"}}
                    value={estadoMostrado}
                    readOnly
                  />
                  {esPendienteAprobacion && (
                    <p style={{fontSize:12, color:"#b45309", marginTop:4}}>Requiere aprobación de admin (margen &lt; 15%).</p>
                  )}
                  {/* (2026-11-19) Producto de otra casa dental creado desde un pedido del portal. */}
                  {String(estadoMostrado).toLowerCase() === "temporal" && (
                    <p className="aviso-producto-temporal" style={{fontSize:12, color:"#6d28d9", marginTop:4}}>
                      Producto temporal: es de otra casa dental y se creó desde un pedido del portal. No va a Bsale ni al Sheet de precios. Al asignarle un SKU pasa a «Activo».
                    </p>
                  )}
                </div>

                <div>
                  <label className="label">SKU</label>
                  <input
                    className="input"
                    value={producto.sku}
                    disabled={!puedeEditarSKU}
                    onChange={(e) => setProducto((prev) => ({ ...prev, sku: e.target.value.toUpperCase() }))}
                    placeholder="Ej: PH00001"
                  />
                  {!puedeEditarSKU && (
                    <p style={{fontSize:12, color:"var(--text-muted)", marginTop:4}}>Solo admin o jefe de ventas puede editar el SKU.</p>
                  )}
                  {/* (2026-10-07) También los transitorios sin SKU: van a Bsale con su variante sin código. */}
                  {id && (
                    <div style={{ fontSize: 12, marginTop: 6, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      {producto.bsale_variant_id ? (
                        <>
                          <span style={{ color: "#15803d", fontWeight: 600 }}>En Bsale · variante {producto.bsale_variant_id}{skuOriginal ? "" : " (sin SKU)"}</span>
                          {/* (2026-11-12) Enlazado, pero el último envío dejó algo sin llegar (p. ej. un precio). */}
                          {producto.bsale_sync_error && (
                            <span style={{ color: "#b91c1c", overflowWrap: "anywhere" }}>{producto.bsale_sync_error}</span>
                          )}
                        </>
                      ) : producto.bsale_sync_error ? (
                        <span style={{ color: "#b91c1c", overflowWrap: "anywhere" }}>No se pudo enviar a Bsale: {producto.bsale_sync_error}</span>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>Sin confirmar en Bsale</span>
                      )}
                      {puedeEditarSKU && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={enviarABsale} disabled={enviandoBsale}>
                          {enviandoBsale ? "Enviando…" : producto.bsale_variant_id ? "Revisar en Bsale" : "Enviar a Bsale"}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="label">Nombre del Producto</label>
                  <input className="input" value={producto.nombre}
                    disabled={esVentasNoTransitorio}
                    onChange={(e) => setProducto((prev) => ({ ...prev, nombre: e.target.value }))} />
                </div>

                <div>
                  <label className="label">Marca</label>
                  <input className="input" value={producto.marca}
                    disabled={esVentasNoTransitorio}
                    onChange={(e) => setProducto((prev) => ({ ...prev, marca: e.target.value }))} />
                </div>

                <div>
                  <label className="label">SKU Marca</label>
                  <input className="input" value={producto.sku_marca}
                    disabled={esVentasNoTransitorio}
                    placeholder="Código del fabricante (opcional)"
                    onChange={(e) => setProducto((prev) => ({ ...prev, sku_marca: e.target.value }))} />
                </div>

                {/* (2026-11-09) Código de barras: se escribe o se lee con la pistola («Pistolear»). */}
                <div>
                  <label className="label">Código de barras</label>
                  <CampoCodigoBarra
                    value={producto.codigo_barra}
                    onChange={(v) => setProducto((prev) => ({ ...prev, codigo_barra: v }))}
                    disabled={esVentasNoTransitorio}
                  />
                  <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>Con él se agrega el producto a una cotización pistoleándolo. Dos productos no pueden compartir código.</p>
                </div>

                <div className="md:col-span-2">
                  <EquivalentesProducto
                    value={[producto.equivalente_1, producto.equivalente_2, producto.equivalente_3]}
                    onChange={(eqs) => setProducto((prev) => ({ ...prev, equivalente_1: eqs[0] || "", equivalente_2: eqs[1] || "", equivalente_3: eqs[2] || "" }))}
                    excludeSku={producto.sku}
                  />
                </div>

                <div>
                  <label className="label">Categoría</label>
                  <Select
                    options={opcionesCategoria}
                    styles={selectStyles}
                    placeholder="Seleccione categoría…"
                    menuPortalTarget={document.body}
                    isSearchable
                    isDisabled={esVentasNoTransitorio}
                    filterOption={filtrarPorTerminos}
                    value={opcionesCategoria.find((o) => o.value === producto.categoria) || null}
                    onChange={(op) => setProducto((prev) => ({ ...prev, categoria: op ? op.value : "" }))}
                  />
                </div>

                <div>
                  <label className="label">Formato</label>
                  <input className="input" value={producto.formato}
                    disabled={esVentasNoTransitorio}
                    onChange={(e) => setProducto((prev) => ({ ...prev, formato: e.target.value }))} />
                </div>

                <div>
                  <label className="label">Creado por</label>
                  <input className="input" style={{ background: "var(--bg)" }} readOnly
                    value={creadoPorNombre || producto.creado_por || "—"} />
                </div>

                <div>
                  <label className="label">Fecha de creación</label>
                  <input className="input" style={{ background: "var(--bg)" }} readOnly
                    value={producto.created_at ? new Date(producto.created_at).toLocaleString("es-CL") : "—"} />
                </div>

                <div className="md:col-span-2">
                  <label className="label">Link de referencia</label>
                  <input
                    className="input"
                    type="url"
                    value={producto.link_referencia || ""}
                    disabled={!editaComoAdmin}
                    style={!editaComoAdmin ? { background: "var(--bg)" } : undefined}
                    onChange={(e) => setProducto((prev) => ({ ...prev, link_referencia: e.target.value }))}
                    placeholder="https://…"
                  />
                  <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
                    {editaComoAdmin
                      ? "Solo el administrador (o quien tenga «Editar productos») puede modificar este link. No aparece en la ficha PDF."
                      : "Link de referencia (solo el administrador puede modificarlo). No aparece en la ficha PDF."}
                  </p>
                </div>
              </div>
            </div>

            {/* Imagen */}
            <div className="lg:col-span-1">
              <div className="surface" style={{margin:0}}>
                <div className="surface-header">
                  <h3 className="surface-title">Imagen del Producto *</h3>
                </div>
                <div className="surface-body">
                  {(imagenPreview || imagenDisplayUrl) ? (
                    <div style={{height:180, borderRadius:"var(--radius)", border:"1px solid var(--border)", overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center", background:"#fff"}}>
                      <img src={imagenPreview || imagenDisplayUrl} alt="Preview" style={{maxHeight:"100%", maxWidth:"100%", objectFit:"contain"}} />
                    </div>
                  ) : (
                    <div style={{height:180, borderRadius:"var(--radius)", border:"1px dashed var(--border-strong)", background:"var(--bg)", display:"flex", alignItems:"center", justifyContent:"center", color:"var(--text-muted)", fontSize:13.5}}>
                      Sin imagen
                    </div>
                  )}
                  <div style={{marginTop:12}}>
                    <p style={{fontSize:11, color:"var(--text-muted)", marginBottom:6}}>JPG o PNG</p>
                    <div className="flex items-center gap-2">
                      <label className="btn btn-secondary btn-sm" style={{cursor:"pointer"}}>
                        Seleccionar imagen
                        <input type="file" accept="image/png,image/jpeg" style={{display:"none"}}
                          onChange={(e) => setImagenFile(e.target.files?.[0] || null)} />
                      </label>
                      <span style={{fontSize:12, color:"var(--text-muted)"}}>{imagenFile?.name || "Sin archivo"}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* DETALLE DEL PRODUCTO */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Detalle del Producto</h3>
        </div>
        <div className="surface-body">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="label">Presentación</label>
              <input className="input" value={producto.presentacion}
                onChange={(e) => setProducto((prev) => ({ ...prev, presentacion: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.presentacion} original={textosOriginales.presentacion} enEdicion />
            </div>
            <div>
              <label className="label">Descripción</label>
              <textarea rows={3} className="input" value={producto.descripcion}
                onChange={(e) => setProducto((prev) => ({ ...prev, descripcion: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.descripcion} original={textosOriginales.descripcion} enEdicion />
            </div>
            <div>
              <label className="label">Composición</label>
              <textarea rows={3} className="input" value={producto.composicion}
                onChange={(e) => setProducto((prev) => ({ ...prev, composicion: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.composicion} original={textosOriginales.composicion} enEdicion />
            </div>
            <div>
              <label className="label">Uso / Indicaciones</label>
              <textarea rows={3} className="input" value={producto.uso_indicaciones}
                onChange={(e) => setProducto((prev) => ({ ...prev, uso_indicaciones: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.uso_indicaciones} original={textosOriginales.uso_indicaciones} enEdicion />
            </div>
            <div>
              <label className="label">Beneficios</label>
              <textarea rows={3} className="input" value={producto.beneficios}
                onChange={(e) => setProducto((prev) => ({ ...prev, beneficios: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.beneficios} original={textosOriginales.beneficios} enEdicion />
            </div>
            <div>
              <label className="label">Modo de uso</label>
              <textarea rows={3} className="input" value={producto.modo_uso}
                onChange={(e) => setProducto((prev) => ({ ...prev, modo_uso: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.modo_uso} original={textosOriginales.modo_uso} enEdicion />
            </div>
            <div>
              <label className="label">Almacenamiento</label>
              <textarea rows={2} className="input" value={producto.almacenamiento}
                onChange={(e) => setProducto((prev) => ({ ...prev, almacenamiento: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.almacenamiento} original={textosOriginales.almacenamiento} enEdicion />
            </div>
            <div>
              <label className="label">Datos Clave</label>
              <textarea rows={3} className="input" value={producto.datos_clave}
                onChange={(e) => setProducto((prev) => ({ ...prev, datos_clave: e.target.value }))} />
              <ContadorMinimoTexto valor={producto.datos_clave} original={textosOriginales.datos_clave} enEdicion />
            </div>
          </div>
        </div>
      </div>

      {/* DIMENSIONES Y PESO — oculto para ventas en productos no transitorios.
          (Punto 13 — 2026-09-10) Solo los productos TRANSITORIOS (y los
          Pendiente Aprobación, que nacen del mismo flujo y necesitan corregir
          su peso) permiten editar medidas y peso; en los Activos el maestro
          (lista Jeremías) es la fuente y los campos quedan de solo lectura. */}
      {!esVentasNoTransitorio && (() => {
        // El admin mantiene el maestro: siempre puede corregir medidas y peso,
        // incluso en productos Activos. Para el resto de los roles sigue
        // limitado a transitorios (y a los Pendiente Aprobación, que nacen del
        // mismo flujo de ventas).
        const medidasEditables = editaComoAdmin || esProductoTransitorio || esPendienteAprobacion;
        return (
        <div className="surface">
          <div className="surface-header">
            <h3 className="surface-title">Dimensiones y Peso</h3>
            {!medidasEditables && (
              <span className="field-hint" style={{ margin: 0 }}>
                Solo editable en productos transitorios — en los activos las medidas vienen del maestro.
              </span>
            )}
          </div>
          <div className="surface-body">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="label">Peso (kg)</label>
                <input type="number" step="0.01" className="input" value={producto.peso} disabled={!medidasEditables}
                  onChange={(e) => setProducto((prev) => ({ ...prev, peso: e.target.value }))} />
              </div>
              <div>
                <label className="label">Alto (cm)</label>
                <input type="number" step="0.1" className="input" value={producto.alto} disabled={!medidasEditables}
                  onChange={(e) => setProducto((prev) => ({ ...prev, alto: e.target.value }))} />
              </div>
              <div>
                <label className="label">Largo (cm)</label>
                <input type="number" step="0.1" className="input" value={producto.largo} disabled={!medidasEditables}
                  onChange={(e) => setProducto((prev) => ({ ...prev, largo: e.target.value }))} />
              </div>
              <div>
                <label className="label">Ancho (cm)</label>
                <input type="number" step="0.1" className="input" value={producto.ancho} disabled={!medidasEditables}
                  onChange={(e) => setProducto((prev) => ({ ...prev, ancho: e.target.value }))} />
              </div>
              <div>
                <label className="label">Centímetro cúbico (cm³)</label>
                <input readOnly className="input" style={{background:"var(--bg)"}} value={metroCubico} />
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* LISTA DE PRECIOS — oculto para ventas en productos no transitorios */}
      {!esVentasNoTransitorio && (
        <div className="surface">
          <div className="surface-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <h3 className="surface-title">Lista de Precios</h3>
            {producto.precio_actualizado_at && (
              <span
                title="Se estampa automáticamente al cambiar costo o listas"
                style={{ fontSize: 12.5, color: "var(--text-muted)" }}
              >
                Última actualización de precio:{" "}
                <b>{new Date(producto.precio_actualizado_at).toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" })}</b>
              </span>
            )}
          </div>
          <div className="surface-body">
            {/* (2026-11-17) En un producto del catálogo el costo y los precios ya no se cambian aquí. */}
            {preciosBloqueados && (
              <div className="aviso-precios-bloqueados" style={{ display: "flex", gap: "8px 12px", alignItems: "center", flexWrap: "wrap", fontSize: 13, color: "#1e40af", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 10, padding: "9px 12px", marginBottom: 14, lineHeight: 1.45 }}>
                <span style={{ flex: "1 1 280px", minWidth: 0 }}>
                  El costo y los precios de este producto se ven aquí, pero se cambian en <b>Productos → Actualización de precios</b>.
                  {!puedeActualizarPrecios && " Pídeselo a quien actualiza los precios."}
                </span>
                {puedeActualizarPrecios && (
                  <a
                    href={urlActualizarPrecios}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                    style={{ textDecoration: "none", whiteSpace: "nowrap" }}
                    title="Abre Actualización de precios en otra pestaña, con este producto buscado"
                  >
                    Cambiar en Actualización de precios
                  </a>
                )}
              </div>
            )}
            <div className={`grid grid-cols-1 ${mostrarMargen ? "md:grid-cols-3" : "md:grid-cols-2"} gap-4`}>
              {(editaComoAdmin || (esVentasOJefe && (esProductoTransitorio || esPendienteAprobacion)) || verCostos) && (
                <>
                  <div>
                    <label className="label">Costo 1</label>
                    {editaCostos ? (
                      <MoneyInput
                        value={producto.costo}
                        onChange={(v) => setProducto((prev) => ({ ...prev, costo: formatearCLDesdeString(v) }))}
                      />
                    ) : (
                      // Solo lectura: ve el costo pero no lo cambia (el guardado tampoco lo envía).
                      <input className="input costo-solo-lectura" readOnly value={`$${formatearCLDesdeString(String(producto.costo ?? "")) || "0"}`} title="Costo del producto (solo lectura)" style={{ background: "var(--bg)" }} />
                    )}
                    <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>Para el listado de precios 1.</p>
                  </div>
                  {editaCostos ? (
                    <CampoCosto2
                      abierto={conCosto2}
                      onAgregar={() => setConCosto2(true)}
                      onQuitar={() => { setProducto((prev) => ({ ...prev, costo2: "" })); setConCosto2(false); }}
                      pista="Para los listados de precios 2 y 3."
                    >
                      <MoneyInput
                        value={producto.costo2}
                        onChange={(v) => setProducto((prev) => ({ ...prev, costo2: formatearCLDesdeString(v) }))}
                      />
                    </CampoCosto2>
                  ) : conCosto2 ? (
                    <CampoCosto2 abierto pista="Para los listados de precios 2 y 3.">
                      <input className="input costo2-solo-lectura" readOnly value={`$${producto.costo2 || "0"}`} title="Costo 2 del producto (solo lectura)" style={{ background: "var(--bg)" }} />
                    </CampoCosto2>
                  ) : preciosBloqueados && puedeActualizarPrecios ? (
                    <CampoCosto2 enlace={urlActualizarPrecios} />
                  ) : (
                    <div />
                  )}
                  {mostrarMargen && <div />}
                </>
              )}

              <div>
                <label className="label">
                  {esVentasOJefe ? "Precio Venta Neto 1" : "Listado de Precios 1"}
                </label>
                <MoneyInput
                  value={producto.lista1}
                  readOnly={preciosBloqueados}
                  onChange={(v) => setProducto((prev) => ({ ...prev, lista1: formatearCLDesdeString(v) }))}
                />
              </div>
              <div>
                <label className="label">Precio Bruto 1</label>
                <input
                  readOnly
                  className="input"
                  style={{background:"var(--bg)"}}
                  value={`$${Math.round((Number(String(producto.lista1).replace(/\./g, "")) || 0) * 1.19).toLocaleString("es-CL")}`}
                />
              </div>
              {mostrarMargen && (
                <div>
                  <label className="label">{esVentasOJefe ? "Margen Venta Neto 1" : "Margen Lista 1"}</label>
                  <input readOnly className="input" style={{background:"var(--bg)"}} value={margenVenta} />
                </div>
              )}

              <div>
                <label className="label">
                  {esVentasOJefe ? "Precio Venta Neto 2" : "Listado de Precios 2"}
                </label>
                <MoneyInput
                  value={producto.lista2}
                  readOnly={preciosBloqueados}
                  onChange={(v) => setProducto((prev) => ({ ...prev, lista2: formatearCLDesdeString(v) }))}
                />
              </div>
              <div>
                <label className="label">Precio Bruto 2</label>
                <input
                  readOnly
                  className="input"
                  style={{background:"var(--bg)"}}
                  value={`$${Math.round((Number(String(producto.lista2).replace(/\./g, "")) || 0) * 1.19).toLocaleString("es-CL")}`}
                />
              </div>
              {mostrarMargen && (
                <div>
                  <label className="label">{esVentasOJefe ? "Margen Venta Neto 2" : "Margen Lista 2"}</label>
                  <input readOnly className="input" style={{background:"var(--bg)"}} value={margenVentaLista2} />
                </div>
              )}

              <div>
                <label className="label">
                  {esVentasOJefe ? "Precio Venta Neto 3" : "Listado de Precios 3"}
                </label>
                <MoneyInput value={lista3Display} readOnly />
                <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  {lista3Fija
                    ? "Precio fijado en Actualización de precios. Usado en Licitación 9 a 24 meses."
                    : `Calculado automáticamente (Lista 2 × ${FACTOR_LISTA_3}). Usado en Licitación 9 a 24 meses.`}
                </p>
              </div>
              <div>
                <label className="label">Precio Bruto 3</label>
                <input
                  readOnly
                  className="input"
                  style={{background:"var(--bg)"}}
                  value={`$${Math.round((Number(String(lista3Display).replace(/\./g, "")) || 0) * 1.19).toLocaleString("es-CL")}`}
                />
              </div>
              {mostrarMargen && (
                <div>
                  <label className="label">{esVentasOJefe ? "Margen Venta Neto 3" : "Margen Lista 3"}</label>
                  <input readOnly className="input" style={{background:"var(--bg)"}} value={margenVentaLista3} />
                </div>
              )}

              {entraAlShowroom && (
                <>
                  <div>
                    <label className="label">Venta showroom</label>
                    <MoneyInput
                      value={producto.precio_sugerido}
                      onChange={(v) => setProducto((prev) => ({ ...prev, precio_sugerido: formatearCLDesdeString(v) }))}
                    />
                    <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                      Precio sugerido de venta al público: lo que el cliente del portal le cobra a su paciente. Se ve en el Showroom.
                    </p>
                  </div>
                  <div>
                    <label className="label">Ganancia del cliente</label>
                    <input
                      readOnly
                      className="input"
                      style={{background:"var(--bg)"}}
                      value={gananciaShowroom}
                      placeholder="—"
                      title="Venta showroom menos lo que paga el cliente del portal (lista 2)"
                    />
                  </div>
                  {mostrarMargen && <div />}
                </>
              )}
            </div>
            {historialPrecios.length > 0 && (
              <div className="historial-precios" style={{ marginTop: 16, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "var(--text-muted)", marginBottom: 6 }}>
                  Historial de cambios de precio
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 190, overflowY: "auto" }}>
                  {historialPrecios.map((c) => {
                    const sube = Number(c.nuevo) > Number(c.anterior);
                    return (
                      <div key={c.id} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline", fontSize: 12.5 }}>
                        <span style={{ color: "var(--text-muted)", whiteSpace: "nowrap", minWidth: 78 }}>
                          {new Date(c.created_at).toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" })}
                        </span>
                        <span style={{ fontWeight: 700, minWidth: 52 }}>{{ costo: "Costo 1", costo2: "Costo 2", lista1: "Lista 1", lista2: "Lista 2", lista3: "Lista 3" }[c.campo] || c.campo}</span>
                        <span style={{ whiteSpace: "nowrap" }}>
                          {c.anterior == null ? "—" : `$${Math.round(Number(c.anterior)).toLocaleString("es-CL")}`}{" → "}
                          <b style={{ color: sube ? "#b45309" : "#15803d" }}>{c.nuevo == null ? "—" : `$${Math.round(Number(c.nuevo)).toLocaleString("es-CL")}`}</b>
                        </span>
                        <span style={{ color: "var(--text-muted)", overflowWrap: "anywhere" }}>
                          {[c.origen === "carga_masiva" ? "carga masiva" : c.origen === "reversion" ? "carga deshecha" : "", c.usuario_email].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ACCIONES */}
      <div className="btn-row" style={{marginTop:"1.5rem"}}>
        <button type="button" onClick={guardarCambios} className="btn btn-primary">Guardar Cambios</button>
        <button type="button" onClick={generarFichaTecnica} className="btn btn-secondary" disabled={generandoFicha}>
          {generandoFicha ? "Generando…" : "Generar Ficha Técnica"}
        </button>
      </div>
    </div>
  );
}








































