import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import Toast from "../components/Toast";
import DropdownSelect from "../components/ui/DropdownSelect";
import { cargarCanalVendedores, detalleVendedor, vendedoresCartera } from "../lib/vendedoresCartera";
import { Link, useLocation } from "react-router-dom";
import { REGIONES_CHILE } from "../constants/regiones";
import CondicionesVentaSelector from "../components/CondicionesVentaSelector";
import GirosEditor from "../components/GirosEditor";
import { leerCondiciones, tieneCredito30, unirCondiciones } from "../lib/condicionesVenta";
import { bsaleGirosFallo, GIRO_MIN, giroCorto, mensajeBsaleGiros } from "../lib/giros";

export default function CrearCliente() {
  // (2026-12-22) Desde una solicitud de acceso al portal llegan los datos que escribió la empresa.
  const previo = useLocation().state?.desdeSolicitud || null;
  const [tipoCliente, setTipoCliente] = useState(previo?.tipo_cliente || "");
  const [rut, setRut] = useState(previo?.rut || "");
  const [nombre, setNombre] = useState(previo?.nombre || "");
  const [departamento, setDepartamento] = useState("");
  const [municipalidad, setMunicipalidad] = useState("");
  const [region, setRegion] = useState(REGIONES_CHILE[previo?.region] ? previo.region : "");
  const [comuna, setComuna] = useState(REGIONES_CHILE[previo?.region]?.includes(previo?.comuna) ? previo.comuna : "");
  const [direccion, setDireccion] = useState(previo?.direccion || "");
  const [contacto, setContacto] = useState(previo?.contacto || "");
  const [email, setEmail] = useState(previo?.email || "");
  const [telefono, setTelefono] = useState(previo?.telefono || "");
  const [condVenta, setCondVenta] = useState("30 días");
  // (2026-10-23) Varios giros por cliente; el primero es el principal.
  const [giros, setGiros] = useState(() => (previo?.giro ? [previo.giro] : []));
  const [vendedorAsignado, setVendedorAsignado] = useState("");

  const [userEmail, setUserEmail] = useState("");
  const [esAdmin, setEsAdmin] = useState(false);
  const [esJefeVentasEspecial, setEsJefeVentasEspecial] = useState(false);
  const [vendedores, setVendedores] = useState([]);
  // correo → canal según Metas (null = no se pudo consultar).
  const [canalVendedores, setCanalVendedores] = useState(null);

  const [toast, setToast] = useState(null);

  const esParticular = tipoCliente === "Cliente Particular";
  // (2026-10-16) Crédito "30 días": solo el rol admin lo habilita, en cualquier tipo de cliente
  // (antes solo en particulares). Se aplica cuando ya se sabe el rol, para no quitárselo al admin.
  const [perfilListo, setPerfilListo] = useState(false);
  const puede30dias = esAdmin;
  const bloquea30 = perfilListo && !puede30dias;

  // Perfil del creador (para asignarlo por defecto) + lista de vendedores.
  useEffect(() => {
    (async () => {
      try {
        const perfil = await api.get("/auth/profile");
        const e = (perfil?.email || "").trim();
        const r = (perfil?.rol || "").toString().trim().toLowerCase();
        setUserEmail(e);
        setEsAdmin(r === "admin" || r === "administrador");
        setEsJefeVentasEspecial(r === "jefe_ventas_especial");
        setVendedorAsignado(e.toLowerCase());
        setPerfilListo(true);
      } catch { /* */ }
      try {
        const perfiles = await api.get("/usuarios/profiles");
        setVendedores(perfiles || []);
      } catch { /* */ }
      setCanalVendedores(await cargarCanalVendedores());
    })();
  }, []);

  // Si el usuario no puede habilitar "30 días", se la quita (queda "Contado").
  useEffect(() => {
    if (bloquea30 && tieneCredito30(condVenta)) {
      setCondVenta(unirCondiciones([...leerCondiciones(condVenta).filter((o) => o !== "30 días"), "Contado"]));
    }
  }, [bloquea30, condVenta]);

  const vendedoresMap = useMemo(() => {
    const m = {};
    (vendedores || []).forEach((p) => {
      const e = (p?.email || "").trim().toLowerCase();
      if (e) m[e] = (p?.nombre || "").trim();
    });
    return m;
  }, [vendedores]);

  const vendedorAsignadoNombre = useMemo(() => {
    const e = (vendedorAsignado || "").trim().toLowerCase();
    if (!e) return "Sin asignar";
    return vendedoresMap[e] || vendedorAsignado;
  }, [vendedorAsignado, vendedoresMap]);

  // (2026-11-09; sin administradores desde el 26-11) Solo vendedores cuyo canal en Metas vende a
  // particulares (lib/vendedoresCartera); antes salía todo el equipo de venta.
  const opcionesVendedores = useMemo(() => {
    const lista = vendedoresCartera(vendedores, canalVendedores)
      .map((p) => ({
        value: (p?.email || "").trim().toLowerCase(),
        label: (p?.nombre || p?.email || "").trim(),
        detalle: detalleVendedor(p, canalVendedores),
      }))
      .filter((o) => o.value);
    // El creador queda elegido por defecto aunque no esté en el listado.
    const actual = (vendedorAsignado || "").trim().toLowerCase();
    if (actual && !lista.some((o) => o.value === actual)) {
      lista.push({ value: actual, label: vendedoresMap[actual] || vendedorAsignado });
    }
    return lista.sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [vendedores, canalVendedores, vendedorAsignado, vendedoresMap]);

  async function guardarCliente() {
    if (!tipoCliente || !rut || !nombre || !region || !comuna || !direccion || !contacto || !email || !condVenta) {
      setToast({ type: "error", message: "Debes completar todos los campos obligatorios." });
      return;
    }

    // (2026-12-08) Pedido de Ariel: el giro es obligatorio, con al menos GIRO_MIN caracteres.
    if (!giros.length || giros.some(giroCorto)) {
      setToast({ type: "error", message: `El giro es obligatorio y debe tener al menos ${GIRO_MIN} caracteres (escríbelo y presiona «Agregar»).` });
      return;
    }

    if (bloquea30 && tieneCredito30(condVenta)) {
      setToast({ type: "error", message: "Solo el administrador puede habilitar el crédito de '30 días'." });
      return;
    }

    try {
      const creado = await api.post("/clientes", {
        tipo_cliente: tipoCliente,
        rut,
        nombre,
        departamento,
        municipalidad,
        region,
        comuna,
        direccion,
        contacto,
        email,
        telefono,
        condiciones_venta: condVenta,
        giros,
        // Cliente particular: queda anexado a un vendedor (por defecto, el creador).
        vendedor_asignado: esParticular ? ((vendedorAsignado || "").trim() || null) : null,
      });

      // Si el RUT ya estaba en Bsale, el backend le puso los giros allá y cuenta cómo le fue.
      const avisoBsale = mensajeBsaleGiros(creado?.bsale);
      setToast({
        type: avisoBsale && bsaleGirosFallo(creado?.bsale) ? "error" : "success",
        message: avisoBsale ? `Cliente creado con éxito. ${avisoBsale}` : "Cliente creado con éxito",
      });
    } catch (error) {
      console.error(error);
      setToast({ type: "error", message: "Error al guardar el cliente." });
      return;
    }

    setTipoCliente("");
    setRut("");
    setNombre("");
    setDepartamento("");
    setMunicipalidad("");
    setRegion("");
    setComuna("");
    setDireccion("");
    setContacto("");
    setEmail("");
    setTelefono("");
    setCondVenta("30 días");
    setGiros([]);
    setVendedorAsignado((userEmail || "").toLowerCase());
  }

  return (
    <div className="page">
      {toast && (
        <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />
      )}

      {/* HEADER */}
      <div className="page-header">
        <div>
          <Link
            to={previo ? "/portal-accesos?tab=solicitudes" : "/clientes"}
            style={{ fontSize: "13px", color: "var(--text-muted)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px", marginBottom: "6px" }}
          >
            {previo ? "← Volver a las solicitudes de acceso" : "← Volver al listado"}
          </Link>
          <h1 className="page-title">Crear Cliente</h1>
          {previo && <p className="page-subtitle">Los datos vienen de la solicitud de acceso al portal: revísalos antes de guardar. Después vuelve a las solicitudes para habilitar el acceso.</p>}
        </div>
      </div>

      {/* FORMULARIO */}
      <div className="surface">
        <div className="surface-header">
          <h3 className="surface-title">Datos del cliente</h3>
        </div>
        <div className="surface-body">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}>

            <div className="field">
              <label className="field-label">Tipo de Cliente *</label>
              <select
                className="input"
                value={tipoCliente}
                onChange={(e) => setTipoCliente(e.target.value)}
              >
                <option value="">Seleccione tipo de cliente…</option>
                <option value="Cliente Particular">Cliente Particular</option>
                <option value="Entidad Pública">Entidad Pública</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label">RUT *</label>
              <input className="input" value={rut} onChange={(e) => setRut(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Nombre Cliente *</label>
              <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Departamento</label>
              <input className="input" value={departamento} onChange={(e) => setDepartamento(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Municipalidad</label>
              <input className="input" value={municipalidad} onChange={(e) => setMunicipalidad(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Región *</label>
              <select
                className="input"
                value={region}
                onChange={(e) => {
                  setRegion(e.target.value);
                  setComuna("");
                }}
              >
                <option value="">Seleccione región</option>
                {Object.keys(REGIONES_CHILE).map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label">Comuna *</label>
              <select
                className="input"
                value={comuna}
                onChange={(e) => setComuna(e.target.value)}
                disabled={!region}
              >
                <option value="">{region ? "Seleccione comuna" : "Seleccione región primero"}</option>
                {region && REGIONES_CHILE[region].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label">Dirección *</label>
              <input className="input" value={direccion} onChange={(e) => setDireccion(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Contacto *</label>
              <input className="input" value={contacto} onChange={(e) => setContacto(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Email *</label>
              <input type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Teléfono</label>
              <input className="input" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Condiciones de Venta *</label>
              <CondicionesVentaSelector value={condVenta} onChange={setCondVenta} bloqueadas={bloquea30 ? ["30 días"] : []} />
              {bloquea30 && (
                <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  El crédito "30 días" solo puede habilitarlo el administrador.
                </p>
              )}
            </div>

            {/* (2026-10-23) Varios giros por cliente. Van también a Bsale (su único
                campo de giro, unidos con « / ») cuando el RUT ya existe allá. */}
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label className="field-label">Giros *</label>
              <GirosEditor value={giros} onChange={setGiros} minimo={GIRO_MIN} />
            </div>

            {esParticular && (
              <div className="field">
                <label className="field-label">Vendedor Asignado</label>
                {esAdmin ? (
                  <DropdownSelect
                    value={(vendedorAsignado || "").trim().toLowerCase()}
                    onChange={setVendedorAsignado}
                    options={[{ value: "", label: "Sin asignar" }, ...opcionesVendedores]}
                    style={{ width: "100%" }}
                  />
                ) : (
                  <input
                    className="input"
                    style={{ background: "var(--bg)" }}
                    readOnly
                    value={vendedorAsignadoNombre}
                  />
                )}
                <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  {esAdmin
                    ? "Por defecto se asigna a ti. Como admin puedes asignarlo a otro administrador o a un vendedor del canal particular (según Metas)."
                    : "Se te asigna automáticamente. Solo el administrador puede cambiarlo."}
                </p>
              </div>
            )}

          </div>

          <div style={{ marginTop: "24px" }}>
            <button type="button" onClick={guardarCliente} className="btn btn-primary">
              Guardar Cliente
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
