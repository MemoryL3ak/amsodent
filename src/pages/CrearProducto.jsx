// CrearProducto.jsx
import { useState, useEffect, useMemo } from "react";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import { soloVeProductos } from "../lib/productosSoloVer";
import Toast from "../components/Toast";
import { Link } from "react-router-dom";
import Select from "react-select";
import { FACTOR_LISTA_3, calcularLista3 } from "../lib/listas";
import CampoCosto2 from "../components/CampoCosto2";
import EquivalentesProducto from "../components/EquivalentesProducto";
import ConfirmModal from "../components/ConfirmModal";
import { abrirFichaTecnica, descargarFichaTecnica } from "../utils/generarFichaTecnica";
import { mensajeBsale, tipoAvisoBsale } from "../lib/bsaleProducto";
import ProductoCreadoAviso from "../components/ProductoCreadoAviso";
import CampoCodigoBarra, { limpiarCodigoBarra } from "../components/CampoCodigoBarra";
import ContadorMinimoTexto from "../components/ContadorMinimoTexto";
import { mensajeTextosCortos, textosCortos } from "../utils/minimoTextoProducto";

/* ============================================================
   BUSCADOR MEJORADO (igual que CrearLicitacion)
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

// Formato monetario chileno: "1.234.567" (sin signo $, el signo va por fuera).
function formatearCLDesdeString(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("es-CL");
}

// Devuelve el número entero detrás de un string con separadores ("1.234" → 1234).
function numFromCL(value) {
  if (typeof value === "number") return value;
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

// Input monetario CLP: muestra "$" como prefijo y separador de miles.
function MoneyInput({ value, onChange, readOnly = false, placeholder = "" }) {
  const display = typeof value === "number"
    ? (value > 0 ? value.toLocaleString("es-CL") : "")
    : (value ?? "");
  return (
    <div style={{ position: "relative" }}>
      <span
        style={{
          position: "absolute",
          left: 12,
          top: "50%",
          transform: "translateY(-50%)",
          color: "#6b7280",
          fontSize: 14,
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
        className={`w-full rounded-md border border-gray-300 ${readOnly ? "bg-gray-100" : "bg-gray-50"} pl-7 pr-3 py-2`}
        value={display}
        onChange={(e) => onChange?.(e.target.value)}
      />
    </div>
  );
}

/* ============================================================
   CATEGORÍAS (LISTA)
   ✅ se guardan tal cual (texto)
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

/* ============================================================
   ESTILOS react-select
   ✅ Igual al input "Marca" (rounded-md, bg-gray-50, border, text-sm)
============================================================ */
const customStyles = {
  control: (base) => ({
    ...base,
    minHeight: "42px",
    height: "42px",
    borderRadius: "6px",        // rounded-md
    borderColor: "#d1d5db",     // border-gray-300
    backgroundColor: "#f9fafb", // bg-gray-50
    boxShadow: "none",
    fontFamily: "inherit",
    fontSize: "14px",           // text-sm
    paddingLeft: "2px",
    ":hover": { borderColor: "#d1d5db" },
  }),

  valueContainer: (base) => ({
    ...base,
    height: "42px",
    padding: "0 12px",          // px-3
    fontFamily: "inherit",
    fontSize: "14px",
  }),

  input: (base) => ({
    ...base,
    margin: 0,
    padding: 0,
    fontFamily: "inherit",
    fontSize: "14px",
    color: "#111827",
  }),

  singleValue: (base) => ({
    ...base,
    fontFamily: "inherit",
    fontSize: "14px",
    color: "#111827",
  }),

  placeholder: (base) => ({
    ...base,
    fontFamily: "inherit",
    fontSize: "14px",
    color: "#6b7280",
  }),

  indicatorSeparator: () => ({ display: "none" }),

  dropdownIndicator: (base) => ({
    ...base,
    padding: "0 8px",
    color: "#6b7280",
  }),

  option: (base, state) => ({
    ...base,
    fontFamily: "inherit",
    fontSize: "14px",
    backgroundColor: state.isFocused ? "#1A73E8" : "white",
    color: state.isFocused ? "white" : "#111827",
    cursor: "pointer",
  }),

  // ✅ para que el menú no quede detrás de otros elementos
  menuPortal: (base) => ({ ...base, zIndex: 99999 }),
};

export default function CrearProducto() {
  const [sku, setSku] = useState("");
  const [estado, setEstado] = useState("Transitorio");
  const [equivalentes, setEquivalentes] = useState(["", "", ""]); // SKUs equivalentes 1-3
  const [nombre, setNombre] = useState("");
  const [marca, setMarca] = useState("");
  const [skuMarca, setSkuMarca] = useState("");
  // (2026-11-09) Código de barras (pistola), opcional.
  const [codigoBarra, setCodigoBarra] = useState("");
  const [categoria, setCategoria] = useState(""); // ✅ ahora viene del Select
  const [formato, setFormato] = useState("");
  const [costo, setCosto] = useState("");
  // (2026-12-22) Costo 2: el de las listas 2 y 3. Vacío = el mismo Costo 1.
  const [costo2, setCosto2] = useState("");
  const [conCosto2, setConCosto2] = useState(false); // (2026-12-29) el campo aparece con «Agregar Costo 2»
  const costoListas23 = numFromCL(costo2) || numFromCL(costo);
  const [presentacion, setPresentacion] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [composicion, setComposicion] = useState("");
  const [usoIndicaciones, setUsoIndicaciones] = useState("");
  const [beneficios, setBeneficios] = useState("");
  const [modoUso, setModoUso] = useState("");
  const [almacenamiento, setAlmacenamiento] = useState("");
  const [datosClave, setDatosClave] = useState("");
  const [linkReferencia, setLinkReferencia] = useState("");
  const [peso, setPeso] = useState("");
  const [alto, setAlto] = useState("");
  const [largo, setLargo] = useState("");
  const [ancho, setAncho] = useState("");
  const [imagenFile, setImagenFile] = useState(null);
  const [imagenPreview, setImagenPreview] = useState("");

  const [precios, setPrecios] = useState({
    lista1: "",
    lista2: "",
    lista3: "",
    lista4: "",
    // Venta showroom: precio sugerido de venta al público. Solo para lo que
    // entra al Showroom del portal (categoría Prevención e Higiene).
    precio_sugerido: "",
  });

  const [toast, setToast] = useState(null);
  // Anti doble-submit + aviso de duplicado (fix 2026-08-28: se generaban
  // productos repetidos por dobles clics y por recrear nombres existentes).
  const [guardando, setGuardando] = useState(false);
  const [dupMensaje, setDupMensaje] = useState(null);

  const [rol, setRol] = useState(null);
  const [rolLoading, setRolLoading] = useState(true);
  const [userEmail, setUserEmail] = useState("");
  // (2026-10-23) Permisos efectivos del perfil: «crear_productos» habilita el formulario completo.
  const [permisos, setPermisos] = useState([]);

  /* ==========================================================
     Cargar rol del usuario
  ========================================================== */
  useEffect(() => {
    let alive = true;

    async function obtenerRol() {
      try {
        setRolLoading(true);

        const perfil = await api.get("/auth/profile");
        if (alive) {
          setRol(perfil?.rol ?? null);
          setUserEmail(perfil?.email || "");
          setPermisos(Array.isArray(perfil?.permisos) ? perfil.permisos : []);
        }
      } finally {
        if (alive) setRolLoading(false);
      }
    }

    obtenerRol();
    return () => {
      alive = false;
    };
  }, []);

  const rolNorm = useMemo(() => (rol ?? "").toString().trim().toLowerCase(), [rol]);
  // ✅ En tu DB el rol suele ser "admin" (y por compatibilidad también "Administrador")
  const esAdmin = useMemo(() => rol === "admin" || rol === "Administrador", [rol]);
  // (2026-10-23) Pedido de Ariel: quien tenga «Crear productos» en su perfil
  // (Francisco) crea con el formulario completo, SKU y costo incluidos, igual
  // que un admin. El resto de los vendedores sigue creando transitorios.
  const puedeIngresarSKU = useMemo(
    () => esAdmin || permisos.includes("crear_productos"),
    [esAdmin, permisos]
  );
  const esVentasOJefe = useMemo(
    () =>
      rolNorm === "ventas" ||
      rolNorm === "ventas_especial" ||
      rolNorm === "jefe_ventas" ||
      rolNorm === "jefe_ventas_especial" ||
      rolNorm === "contabilidad",
    [rolNorm]
  );
  const esTransitorio = (sku ?? "").toString().trim() === "";
  // Margen por lista visible para TODOS los roles (pedido 14-08): antes
  // ventas/jefes/contabilidad solo lo veían en transitorios o pendientes.
  const mostrarMargen = true;
  const puedeVerCosto =
    puedeIngresarSKU || (esVentasOJefe && (esTransitorio || esPendienteAprobacion));

  const metroCubico = useMemo(() => {
    const a = Number(alto) || 0;
    const l = Number(largo) || 0;
    const an = Number(ancho) || 0;
    if (!a || !l || !an) return "";
    return (a * l * an).toFixed(3);
  }, [alto, largo, ancho]);

  const margenVenta = useMemo(() => {
    const precioVenta = numFromCL(precios.lista1);
    const costoNum = numFromCL(costo);
    if (precioVenta <= 0) return "0.00%";
    const margen = ((precioVenta - costoNum) / precioVenta) * 100;
    return `${margen.toFixed(2)}%`;
  }, [precios.lista1, costo]);

  const margenVentaNum = useMemo(() => {
    const precioVenta = numFromCL(precios.lista1);
    const costoNum = numFromCL(costo);
    if (precioVenta <= 0) return 0;
    return ((precioVenta - costoNum) / precioVenta) * 100;
  }, [precios.lista1, costo]);

  const margenVentaLista2 = useMemo(() => {
    const precioVenta = numFromCL(precios.lista2);
    if (precioVenta <= 0) return "0.00%";
    const margen = ((precioVenta - costoListas23) / precioVenta) * 100;
    return `${margen.toFixed(2)}%`;
  }, [precios.lista2, costoListas23]);

  // Lista 3 es siempre calculada (Lista 2 × factor), no editable.
  // Venta showroom (2026-10-02): mismo criterio que la ficha del producto y el
  // servidor — entra al Showroom lo de la categoría Prevención e Higiene.
  const entraAlShowroom = String(categoria || "").trim().toLowerCase() === "prevención e higiene";
  const gananciaShowroom = useMemo(() => {
    const venta = numFromCL(precios.precio_sugerido);
    const paga = numFromCL(precios.lista2) || numFromCL(precios.lista1);
    if (!venta || !paga) return "";
    const gana = venta - paga;
    const pct = Math.round((gana / venta) * 1000) / 10;
    const signo = gana < 0 ? "−" : "";
    return `${signo}$${Math.abs(gana).toLocaleString("es-CL")} (${signo}${Math.abs(pct).toLocaleString("es-CL")}%)`;
  }, [precios.precio_sugerido, precios.lista2, precios.lista1]);

  const lista3Calculada = useMemo(() => {
    return calcularLista3(numFromCL(precios.lista2));
  }, [precios.lista2]);

  const lista3Display = useMemo(() => {
    return lista3Calculada > 0 ? lista3Calculada.toLocaleString("es-CL") : "";
  }, [lista3Calculada]);

  const margenVentaLista3 = useMemo(() => {
    const precioVenta = lista3Calculada;
    if (precioVenta <= 0) return "0.00%";
    const margen = ((precioVenta - costoListas23) / precioVenta) * 100;
    return `${margen.toFixed(2)}%`;
  }, [lista3Calculada, costoListas23]);

  const estadoMostrado = useMemo(() => {
    if (sku.trim()) return "Activo";
    return estado || "Transitorio";
  }, [sku, estado]);

  const esPendienteAprobacion = estadoMostrado === "Pendiente Aprobación";

  useEffect(() => {
    if (!imagenFile) {
      setImagenPreview("");
      return;
    }

    const url = URL.createObjectURL(imagenFile);
    setImagenPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imagenFile]);

  function actualizarPrecio(lista, valor) {
    setPrecios((prev) => ({ ...prev, [lista]: formatearCLDesdeString(valor) }));
  }

  async function subirImagenProducto() {
    if (!imagenFile) return "";

    const formData = new FormData();
    formData.append("file", imagenFile);

    const skuBase = (sku ?? "").toString().trim().toUpperCase();
    const res = await api.postForm(`/productos/upload-image?sku=${encodeURIComponent(skuBase)}`, formData);
    return res.path;
  }

  /* Recién creado (2026-10-03): queda a la vista con sus botones para abrir o
     descargar la ficha técnica, y lo que pasó al enviarlo a Bsale. */
  const [creado, setCreado] = useState(null);
  const [generandoFicha, setGenerandoFicha] = useState("");

  async function fichaDelCreado(accion) {
    if (!creado?.id || generandoFicha) return;
    setGenerandoFicha(accion);
    try {
      if (accion === "abrir") {
        await abrirFichaTecnica(creado);
      } else {
        const completo = await api.get(`/productos/${creado.id}`).catch(() => null);
        await descargarFichaTecnica({ ...creado, ...(completo || {}) });
      }
    } catch (e) {
      console.error(e);
      setToast({ type: "error", message: "No se pudo generar la ficha técnica." });
    } finally {
      setGenerandoFicha("");
    }
  }

  async function guardarProducto(permitirDuplicado = false) {
    // El botón se deshabilita al guardar, pero el estado tarda un render en
    // llegar al DOM: este retorno temprano corta el doble clic igual.
    if (guardando) return;
    setToast(null);

    const skuLimpio = (sku ?? "").toString().trim().toUpperCase();
    let estadoFinal = skuLimpio ? "Activo" : "Transitorio";
    if (!skuLimpio && margenVentaNum > 0 && margenVentaNum < 20) {
      estadoFinal = "Pendiente Aprobación";
    }

    // Al CREAR, TODOS los campos son obligatorios (pedido 2026-08-27): el
    // producto nace completo (ficha, costeo de fletes y foto). La única
    // excepción es el SKU, que solo el admin puede asignar y puede quedar
    // vacío (transitorio). En EDICIÓN, en cambio, nada es obligatorio.
    const missing = [];
    if (!(nombre ?? "").toString().trim()) missing.push("Nombre del Producto");
    if (!(marca ?? "").toString().trim()) missing.push("Marca");
    if (!(skuMarca ?? "").toString().trim()) missing.push("SKU Marca");
    if (!(categoria ?? "").toString().trim()) missing.push("Categoría");
    if (!(formato ?? "").toString().trim()) missing.push("Formato");
    if (!(presentacion ?? "").toString().trim()) missing.push("Presentación");
    if (!(descripcion ?? "").toString().trim()) missing.push("Descripción");
    if (!(composicion ?? "").toString().trim()) missing.push("Composición");
    if (!(usoIndicaciones ?? "").toString().trim()) missing.push("Uso/Indicaciones");
    if (!(beneficios ?? "").toString().trim()) missing.push("Beneficios");
    if (!(modoUso ?? "").toString().trim()) missing.push("Modo de uso");
    if (!(almacenamiento ?? "").toString().trim()) missing.push("Almacenamiento");
    if (!(datosClave ?? "").toString().trim()) missing.push("Datos Clave");
    if (!(linkReferencia ?? "").toString().trim()) missing.push("Link de referencia");
    if (!(Number(peso) > 0)) missing.push("Peso (kg)");
    if (!(Number(alto) > 0)) missing.push("Alto");
    if (!(Number(largo) > 0)) missing.push("Largo");
    if (!(Number(ancho) > 0)) missing.push("Ancho");
    if (!imagenFile) missing.push("Foto del producto");
    if (puedeVerCosto && !(numFromCL(costo) > 0)) missing.push("Costo 1");
    if (!(numFromCL(precios.lista1) > 0)) missing.push("Precio de Venta (Lista 1)");
    if (!(numFromCL(precios.lista2) > 0)) missing.push("Precio de Venta (Lista 2)");

    if (missing.length) {
      setToast({
        type: "error",
        message: `Debes completar: ${missing.join(", ")}.`,
      });
      return;
    }

    // (2026-12-03) Pedido de Ariel: los textos del producto (todos menos SKU,
    // ID y nombre) llevan un mínimo de 30 caracteres. Ver utils/minimoTextoProducto.js.
    const cortos = textosCortos({
      presentacion, descripcion, composicion, uso_indicaciones: usoIndicaciones,
      beneficios, modo_uso: modoUso, almacenamiento, datos_clave: datosClave,
    });
    if (cortos.length) {
      setToast({ type: "error", message: mensajeTextosCortos(cortos) });
      return;
    }

    // ✅ Solo admin (o perfil con «crear_productos») envía sku; si está vacío => null (evita constraint)
    const skuPermitido = puedeIngresarSKU && skuLimpio ? skuLimpio : null;

    setGuardando(true);
    let imagenUrl = "";
    try {
      imagenUrl = await subirImagenProducto();
    } catch (e) {
      console.error(e);
      setToast({
        type: "error",
        message: "Error subiendo la imagen del producto.",
      });
      setGuardando(false);
      return;
    }

    const payload = {
      sku: skuPermitido,
      estado: estadoFinal,
      nombre,
      marca,
      sku_marca: (skuMarca || "").trim() || null,
      codigo_barra: limpiarCodigoBarra(codigoBarra) || null,
      categoria,
      formato,
      imagen_url: imagenUrl || null,
      presentacion,
      descripcion,
      composicion,
      uso_indicaciones: usoIndicaciones,
      beneficios,
      modo_uso: modoUso,
      almacenamiento,
      datos_clave: datosClave,
      link_referencia: (linkReferencia || "").trim() || null,
      peso: Number(peso) || 0,
      alto: Number(alto) || 0,
      largo: Number(largo) || 0,
      ancho: Number(ancho) || 0,
      metro_cubico: Number(metroCubico) || 0,
      lista1: numFromCL(precios.lista1),
      lista2: numFromCL(precios.lista2),
      // Lista 3 siempre es derivada (Lista 2 × 1.08); guardamos 0 y el
      // frontend hace fallback al leer.
      lista3: 0,
      lista4: 0,
      // Solo se manda cuando el campo está a la vista (categoría del Showroom).
      ...(entraAlShowroom ? { precio_sugerido: numFromCL(precios.precio_sugerido) || null } : {}),
      equivalente_1: (equivalentes[0] || "").trim() || null,
      equivalente_2: (equivalentes[1] || "").trim() || null,
      equivalente_3: (equivalentes[2] || "").trim() || null,
      creado_por: userEmail || null,
    };

    if (puedeVerCosto) {
      payload.costo = numFromCL(costo);
      if (numFromCL(costo2) > 0) payload.costo2 = numFromCL(costo2);
    }
    // Segundo intento consciente tras el aviso de duplicado.
    if (permitirDuplicado === true) {
      payload.permitir_duplicado = true;
    }

    let nuevo = null;
    try {
      nuevo = await api.post("/productos", payload);
    } catch (error) {
      console.error(error);
      setGuardando(false);
      const msg = String(error?.message || "");
      if (msg.startsWith("DUPLICADO:")) {
        // Ya existe un producto igual: se pregunta antes de duplicar.
        setDupMensaje(msg.replace(/^DUPLICADO:\s*/, ""));
      } else {
        setToast({
          type: "error",
          message: msg || "Error al guardar el producto.",
        });
      }
      return;
    }

    if (estadoFinal === "Pendiente Aprobación") {
      setToast({
        type: "warning",
        message:
          "Producto creado en estado \"Pendiente Aprobación\" (margen < 20%).",
      });
    } else {
      setToast({
        type: nuevo?.bsale ? tipoAvisoBsale(nuevo.bsale) : "success",
        message: `Producto creado con éxito.${nuevo?.bsale ? ` ${mensajeBsale(nuevo.bsale)}` : ""}`,
      });
    }
    if (nuevo?.id) setCreado({ ...nuevo, estado: nuevo.estado || estadoFinal });

    setSku("");
    setEstado(estadoFinal);
    setNombre("");
    setMarca("");
    setSkuMarca("");
    setCategoria("");
    setFormato("");
    setCosto("");
    setCosto2("");
    setConCosto2(false);
    setPresentacion("");
    setDescripcion("");
    setComposicion("");
    setUsoIndicaciones("");
    setBeneficios("");
    setModoUso("");
    setAlmacenamiento("");
    setDatosClave("");
    setLinkReferencia("");
    setPeso("");
    setAlto("");
    setLargo("");
    setAncho("");
    setImagenFile(null);
    setPrecios({ lista1: "", lista2: "", lista3: "", lista4: "", precio_sugerido: "" });
    setGuardando(false);
  }

  // (2026-11-26) Permiso «productos_ver»: ve el catálogo, no crea productos.
  if (!rolLoading && soloVeProductos(rol, permisos)) {
    return (
      <div className="page">
        <div className="surface">
          <div className="surface-body">
            <p style={{ fontWeight: 600, marginBottom: 6 }}>Acceso restringido</p>
            <p style={{ color: "var(--text-soft)", fontSize: 13.5 }}>Tu perfil solo permite ver los productos, no crearlos.</p>
            <div className="btn-row" style={{ marginTop: 16 }}>
              <a href="/productos" className="btn btn-ghost">← Volver a Productos</a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl p-8">
      {toast && (
        <Toast
          type={toast.type}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}

      <ConfirmModal
        open={!!dupMensaje}
        title="Producto posiblemente duplicado"
        message={`${dupMensaje || ""}\n\n¿Quieres crearlo de todos modos?`}
        confirmText="Crear de todos modos"
        cancelText="Cancelar"
        confirmTone="warning"
        onConfirm={() => {
          setDupMensaje(null);
          guardarProducto(true);
        }}
        onCancel={() => setDupMensaje(null)}
      />

      <h1 className="text-3xl font-semibold text-gray-900 mb-8">
        Crear Producto
      </h1>

      <ProductoCreadoAviso
        creado={creado}
        generando={generandoFicha}
        onAbrir={() => fichaDelCreado("abrir")}
        onDescargar={() => fichaDelCreado("descargar")}
        onCerrar={() => setCreado(null)}
      />

      <Link
        to="/productos"
        className="text-blue-600 hover:text-blue-800 text-sm mb-4 block"
      >
        ← Volver al listado
      </Link>

      <div className="bg-white border border-gray-300 rounded-xl shadow-sm p-6">
        <p className="text-xs text-gray-500 mb-4">
          Los campos marcados con <span className="text-red-600 font-semibold">*</span> son
          obligatorios para crear el producto. Solo el SKU puede quedar vacío (lo asigna el administrador). Los textos del detalle (presentación, descripción, composición, uso, beneficios, modo de uso, almacenamiento y datos clave) necesitan al menos 30 caracteres cada uno.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* INFORMACIÓN GENERAL */}
          <div className="md:col-span-2">
            <h3 className="text-lg font-semibold text-gray-800 mb-3">
              Información General
            </h3>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Estado
                    </label>
                    <input
                      className={`w-full rounded-md border px-3 py-2 ${
                        esPendienteAprobacion
                          ? "border-orange-400 bg-orange-50 text-orange-900"
                          : "border-gray-300 bg-gray-100"
                      }`}
                      value={estadoMostrado}
                      readOnly
                    />
                    {esPendienteAprobacion && (
                      <p className="text-xs text-orange-700 mt-1">
                        Requiere aprobación de admin (margen &lt; 20%).
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      SKU
                    </label>
                    <input
                      className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                      value={sku}
                      disabled={rolLoading || !puedeIngresarSKU}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setSku(val);
                        setEstado(val.trim() ? "Activo" : "Transitorio");
                      }}
                      placeholder="Ej: PH00001"
                    />

                    {rolLoading ? (
                      <p className="text-xs text-gray-500 mt-1">Cargando permisos…</p>
                    ) : !puedeIngresarSKU ? (
                      <p className="text-xs text-red-600 mt-1">
                        Tu rol no permite ingresar SKU.
                      </p>
                    ) : (
                      <p className="text-xs text-gray-500 mt-1">
                        Solo admin puede asignar SKU (opcional).
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Nombre del Producto *
                    </label>
                    <input
                      className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                      value={nombre}
                      onChange={(e) => setNombre(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Marca *
                    </label>
                    <input
                      className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                      value={marca}
                      onChange={(e) => setMarca(e.target.value)}
                      placeholder="Ej: Curaprox, Vitis, Dentaid"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      SKU Marca *
                    </label>
                    <input
                      className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                      value={skuMarca}
                      onChange={(e) => setSkuMarca(e.target.value)}
                      placeholder="Código del fabricante"
                    />
                  </div>

                  {/* (2026-11-09) Código de barras: se escribe o se lee con la pistola. */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Código de barras
                    </label>
                    <CampoCodigoBarra
                      value={codigoBarra}
                      onChange={setCodigoBarra}
                      className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Categoría *
                    </label>

                    <Select
                      options={opcionesCategoria}
                      styles={customStyles}
                      placeholder="Seleccione categoría…"
                      menuPortalTarget={document.body}
                      isSearchable={true}
                      filterOption={filtrarPorTerminos}
                      value={
                        opcionesCategoria.find((o) => o.value === categoria) || null
                      }
                      onChange={(op) => setCategoria(op ? op.value : "")}
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Formato *
                    </label>
                    <input
                      className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                      value={formato}
                      onChange={(e) => setFormato(e.target.value)}
                    />
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-gray-200">
                  <EquivalentesProducto value={equivalentes} onChange={setEquivalentes} excludeSku={sku} />
                </div>
              </div>

              <div className="lg:col-span-1">
                <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                  <div className="text-sm font-semibold text-gray-800 mb-3">
                    Imagen del Producto *
                  </div>

                  {imagenPreview ? (
                    <div className="h-56 w-full rounded-lg border border-gray-200 bg-white flex items-center justify-center overflow-hidden">
                      <img
                        src={imagenPreview}
                        alt="Preview"
                        className="h-full w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="h-56 w-full rounded-lg border border-dashed border-gray-300 bg-gray-50 text-sm text-gray-500 flex items-center justify-center">
                      Sin imagen
                    </div>
                  )}

                  <div className="mt-3">
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      JPG o PNG
                    </label>
                    <div className="flex items-center gap-3">
                      <label className="cursor-pointer inline-flex items-center justify-center rounded-md border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-50">
                        Seleccionar imagen
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          className="hidden"
                          onChange={(e) =>
                            setImagenFile(e.target.files?.[0] || null)
                          }
                        />
                      </label>
                      <span className="text-xs text-gray-500 truncate">
                        {imagenFile?.name || "Sin archivo"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* DETALLE DEL PRODUCTO */}
          <div className="md:col-span-2">
            <h3 className="text-lg font-semibold text-gray-800 mb-3">
              Detalle del Producto
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Presentación *
                </label>
                <input
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={presentacion}
                  onChange={(e) => setPresentacion(e.target.value)}
                />
                <ContadorMinimoTexto valor={presentacion} />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Descripción *
                </label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                />
                <ContadorMinimoTexto valor={descripcion} />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Composición *
                </label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={composicion}
                  onChange={(e) => setComposicion(e.target.value)}
                />
                <ContadorMinimoTexto valor={composicion} />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Uso/Indicaciones *
                </label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={usoIndicaciones}
                  onChange={(e) => setUsoIndicaciones(e.target.value)}
                />
                <ContadorMinimoTexto valor={usoIndicaciones} />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Beneficios *
                </label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={beneficios}
                  onChange={(e) => setBeneficios(e.target.value)}
                />
                <ContadorMinimoTexto valor={beneficios} />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Modo de uso *
                </label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={modoUso}
                  onChange={(e) => setModoUso(e.target.value)}
                />
                <ContadorMinimoTexto valor={modoUso} />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Almacenamiento *
                </label>
                <textarea
                  rows={2}
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={almacenamiento}
                  onChange={(e) => setAlmacenamiento(e.target.value)}
                />
                <ContadorMinimoTexto valor={almacenamiento} />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Datos Clave *
                </label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={datosClave}
                  onChange={(e) => setDatosClave(e.target.value)}
                />
                <ContadorMinimoTexto valor={datosClave} />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm text-gray-600 mb-1">
                  Link de referencia *
                </label>
                <input
                  type="url"
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={linkReferencia}
                  onChange={(e) => setLinkReferencia(e.target.value)}
                  placeholder="https://… de dónde tomaste la información del producto"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Obligatorio para todos los productos. Una vez guardado, solo el administrador podrá modificarlo. No aparece en la ficha PDF.
                </p>
              </div>
            </div>
          </div>

          {/* DIMENSIONES */}
          <div className="md:col-span-2">
            <h3 className="text-lg font-semibold text-gray-800 mb-3">
              Dimensiones y Peso
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Peso (kg) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={peso}
                  onChange={(e) => setPeso(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Alto (cm) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={alto}
                  onChange={(e) => setAlto(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Largo (cm) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={largo}
                  onChange={(e) => setLargo(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Ancho (cm) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  className="w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2"
                  value={ancho}
                  onChange={(e) => setAncho(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Centímetro cúbico (cm³)
                </label>
                <input
                  readOnly
                  className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                  value={metroCubico}
                />
              </div>
            </div>
          </div>

          {/* LISTA DE PRECIOS */}
          <div className="md:col-span-2">
            <h3 className="text-lg font-semibold text-gray-800 mb-3">
              Lista de Precios
            </h3>

            <div className={`grid grid-cols-1 ${mostrarMargen ? "md:grid-cols-3" : "md:grid-cols-2"} gap-4`}>
              {puedeVerCosto && (
                <>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">
                      Costo 1 *
                    </label>
                    <MoneyInput
                      value={costo}
                      onChange={(v) => setCosto(formatearCLDesdeString(v))}
                    />
                    <p className="text-[11px] text-gray-500 mt-1">Para el listado de precios 1.</p>
                  </div>
                  <CampoCosto2
                    abierto={conCosto2}
                    onAgregar={() => setConCosto2(true)}
                    onQuitar={() => { setCosto2(""); setConCosto2(false); }}
                    claseEtiqueta="block text-sm text-gray-600 mb-1"
                    pista="Para los listados de precios 2 y 3."
                  >
                    <MoneyInput
                      value={costo2}
                      onChange={(v) => setCosto2(formatearCLDesdeString(v))}
                    />
                  </CampoCosto2>
                  {mostrarMargen && <div />}
                </>
              )}

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  {esVentasOJefe ? "Precio Venta Neto 1 *" : "Listado de Precios 1 *"}
                </label>
                <MoneyInput
                  value={precios.lista1}
                  onChange={(v) => actualizarPrecio("lista1", v)}
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Precio Bruto 1</label>
                <input
                  readOnly
                  className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                  value={`$${Math.round((numFromCL(precios.lista1) || 0) * 1.19).toLocaleString("es-CL")}`}
                />
              </div>
              {mostrarMargen && (
                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    {esVentasOJefe ? "Margen Venta Neto 1" : "Margen Lista 1"}
                  </label>
                  <input
                    readOnly
                    className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                    value={margenVenta}
                  />
                </div>
              )}

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  {esVentasOJefe ? "Precio Venta Neto 2 *" : "Listado de Precios 2 *"}
                </label>
                <MoneyInput
                  value={precios.lista2}
                  onChange={(v) => actualizarPrecio("lista2", v)}
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Precio Bruto 2</label>
                <input
                  readOnly
                  className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                  value={`$${Math.round((numFromCL(precios.lista2) || 0) * 1.19).toLocaleString("es-CL")}`}
                />
              </div>
              {mostrarMargen && (
                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    {esVentasOJefe ? "Margen Venta Neto 2" : "Margen Lista 2"}
                  </label>
                  <input
                    readOnly
                    className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                    value={margenVentaLista2}
                  />
                </div>
              )}

              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  {esVentasOJefe ? "Precio Venta Neto 3" : "Listado de Precios 3"}
                </label>
                <MoneyInput value={lista3Display} readOnly />
                <p className="text-[11px] text-gray-500 mt-1">
                  Calculado automáticamente (Lista 2 × {FACTOR_LISTA_3}). Usado en Licitación 9 a 24 meses.
                </p>
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Precio Bruto 3</label>
                <input
                  readOnly
                  className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                  value={`$${Math.round((lista3Calculada || 0) * 1.19).toLocaleString("es-CL")}`}
                />
              </div>
              {mostrarMargen && (
                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    {esVentasOJefe ? "Margen Venta Neto 3" : "Margen Lista 3"}
                  </label>
                  <input
                    readOnly
                    className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                    value={margenVentaLista3}
                  />
                </div>
              )}

              {entraAlShowroom && (
                <>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Venta showroom</label>
                    <MoneyInput
                      value={precios.precio_sugerido}
                      onChange={(v) => actualizarPrecio("precio_sugerido", v)}
                    />
                    <p className="text-[11px] text-gray-500 mt-1">
                      Precio sugerido de venta al público: lo que el cliente del portal le cobra a su paciente. Se ve en el Showroom.
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Ganancia del cliente</label>
                    <input
                      readOnly
                      className="w-full rounded-md border border-gray-300 bg-gray-100 px-3 py-2"
                      value={gananciaShowroom}
                      placeholder="—"
                      title="Venta showroom menos lo que paga el cliente del portal (lista 2)"
                    />
                  </div>
                  {mostrarMargen && <div />}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="btn-row" style={{ marginTop: "1.5rem" }}>
          <button
            type="button"
            // Arrow function: onClick pasa el evento como primer argumento y
            // NO debe llegar como `permitirDuplicado`.
            onClick={() => guardarProducto()}
            disabled={guardando}
            className="btn btn-primary"
          >
            {guardando ? "Guardando…" : "Guardar Producto"}
          </button>
        </div>
      </div>
    </div>
  );
}
