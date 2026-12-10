import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import Toast from "../components/Toast";
import DropdownSelect from "../components/ui/DropdownSelect";
import { cargarCanalVendedores, detalleVendedor, vendedoresCartera } from "../lib/vendedoresCartera";
import CondicionesVentaSelector from "../components/CondicionesVentaSelector";
import GirosEditor from "../components/GirosEditor";
import { tieneCredito30 } from "../lib/condicionesVenta";
import { bsaleGirosFallo, GIRO_MIN, giroCorto, leerGiros, mensajeBsaleGiros } from "../lib/giros";
import { Link, useParams } from "react-router-dom";
import { REGIONES_CHILE } from "../constants/regiones";

export default function EditarCliente() {
  const { id } = useParams();

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const [tipoCliente, setTipoCliente] = useState("");
  const [rut, setRut] = useState("");
  const [nombre, setNombre] = useState("");
  const [departamento, setDepartamento] = useState("");
  const [municipalidad, setMunicipalidad] = useState("");
  const [region, setRegion] = useState("");
  const [comuna, setComuna] = useState("");
  const [direccion, setDireccion] = useState("");
  const [contacto, setContacto] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [condVenta, setCondVenta] = useState("");
  const [condVentaOriginal, setCondVentaOriginal] = useState("");
  // (2026-10-23) Varios giros por cliente; el primero es el principal.
  const [giros, setGiros] = useState([]);
  const [vendedorAsignado, setVendedorAsignado] = useState("");
  /* Crédito del cliente particular (2026-09-16): habilita pagar a crédito en
     el portal, además de Webpay. Solo lo define un administrador. */
  const [creditoHabilitado, setCreditoHabilitado] = useState(false);
  const [creditoMonto, setCreditoMonto] = useState("");
  const [creditoDias, setCreditoDias] = useState("");

  const [esAdmin, setEsAdmin] = useState(false);
  const [esJefeVentasEspecial, setEsJefeVentasEspecial] = useState(false);
  const [vendedores, setVendedores] = useState([]);
  // correo → canal según Metas (null = no se pudo consultar).
  const [canalVendedores, setCanalVendedores] = useState(null);

  const esParticular = tipoCliente === "Cliente Particular";
  // (2026-10-16) Crédito "30 días": solo el rol admin lo habilita, en cualquier tipo de cliente.
  const puede30dias = esAdmin;
  const bloquea30 = !puede30dias;

  const comunasDisponibles = useMemo(() => {
    return (REGIONES_CHILE?.[region] ?? []);
  }, [region]);

  // Rol (para saber si puede editar el vendedor asignado) + lista de vendedores.
  useEffect(() => {
    (async () => {
      try {
        const perfil = await api.get("/auth/profile");
        const r = (perfil?.rol || "").toString().trim().toLowerCase();
        setEsAdmin(r === "admin" || r === "administrador");
        setEsJefeVentasEspecial(r === "jefe_ventas_especial");
      } catch { /* */ }
      try {
        const perfiles = await api.get("/usuarios/profiles");
        setVendedores(perfiles || []);
      } catch { /* */ }
      setCanalVendedores(await cargarCanalVendedores());
    })();
  }, []);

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
    // Asegura que el vendedor actual aparezca aunque ya no esté en el listado.
    const actual = (vendedorAsignado || "").trim().toLowerCase();
    if (actual && !lista.some((o) => o.value === actual)) {
      lista.push({ value: actual, label: vendedoresMap[actual] || vendedorAsignado });
    }
    return lista.sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [vendedores, canalVendedores, vendedorAsignado, vendedoresMap]);

  /* ============================================================
     CARGAR CLIENTE
  ============================================================ */
  useEffect(() => {
    async function cargarCliente() {
      setLoading(true);

      let data;
      try {
        data = await api.get(`/clientes/${id}`);
      } catch (error) {
        console.error(error);
        setToast({ type: "error", message: `Error cargando cliente: ${error?.message || "intenta de nuevo"}` });
        setLoading(false);
        return;
      }

      if (!data) {
        setToast({ type: "error", message: "Cliente no encontrado." });
        setLoading(false);
        return;
      }

      const regionDB = (data.region || "").toString().trim();
      const comunaDB = (data.comuna || "").toString().trim();

      setTipoCliente((data.tipo_cliente || "").toString());
      setRut((data.rut || "").toString());
      setNombre((data.nombre || "").toString());
      setDepartamento((data.departamento || "").toString());
      setMunicipalidad((data.municipalidad || "").toString());
      setRegion(regionDB);
      setComuna(comunaDB);
      setDireccion((data.direccion || "").toString());
      setContacto((data.contacto || "").toString());
      setEmail((data.email || "").toString());
      setTelefono((data.telefono || "").toString());
      setCondVenta((data.condiciones_venta || "").toString());
      setCondVentaOriginal((data.condiciones_venta || "").toString());
      setGiros(leerGiros(data));
      setVendedorAsignado((data.vendedor_asignado || "").toString());
      setCreditoHabilitado(Boolean(data.credito_habilitado));
      setCreditoMonto(data.credito_monto ?? "");
      setCreditoDias(data.credito_dias ?? "");

      setLoading(false);

      if (regionDB && !(regionDB in (REGIONES_CHILE || {}))) {
        setToast({
          type: "error",
          message: `La región guardada "${regionDB}" no existe en REGIONES_CHILE.\nSelecciona una región válida para continuar.`,
        });
      }
    }

    cargarCliente();
  }, [id]);

  /* ============================================================
     SI CAMBIA REGIÓN: reset comuna si no pertenece
  ============================================================ */
  useEffect(() => {
    if (!region) {
      if (comuna) setComuna("");
      return;
    }
    if (comuna && !(comunasDisponibles || []).includes(comuna)) {
      setComuna("");
    }
  }, [region, comunasDisponibles]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ============================================================
     GUARDAR CAMBIOS
  ============================================================ */
  async function guardarCambios() {
    if (!tipoCliente || !rut || !nombre || !region || !comuna || !direccion) {
      setToast({ type: "error", message: "Debes completar todos los campos obligatorios." });
      return;
    }

    // (2026-12-10) Pedido de Ariel: al crear y al EDITAR, el giro es obligatorio
    // y de al menos GIRO_MIN caracteres (un giro antiguo más corto hay que corregirlo).
    if (!giros.length || giros.some(giroCorto)) {
      setToast({ type: "error", message: `El giro es obligatorio y cada giro debe tener al menos ${GIRO_MIN} caracteres. Corrige o reemplaza los giros cortos (escríbelo y presiona «Agregar»).` });
      return;
    }

    // Bloquear agregar "30 días" si no es admin (si ya venía puesto por un admin, se respeta).
    if (bloquea30 && tieneCredito30(condVenta) && !tieneCredito30(condVentaOriginal)) {
      setToast({ type: "error", message: "Solo el administrador puede habilitar el crédito de '30 días'." });
      return;
    }

    try {
      const payload = {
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
      };
      // El crédito del portal solo lo define un administrador, y solo aplica a
      // clientes particulares.
      if (esAdmin && esParticular) {
        payload.credito_habilitado = creditoHabilitado;
        payload.credito_monto = creditoHabilitado && creditoMonto !== "" ? Number(creditoMonto) : null;
        payload.credito_dias = creditoHabilitado && creditoDias !== "" ? Number(creditoDias) : null;
      }
      // El vendedor asignado solo lo puede reasignar el administrador.
      if (esAdmin) {
        payload.vendedor_asignado = (vendedorAsignado || "").trim() || null;
      }
      const actualizado = await api.put(`/clientes/${id}`, payload);

      // Si cambiaron los giros y el RUT está en Bsale, el backend los puso allá y cuenta cómo le fue.
      const avisoBsale = mensajeBsaleGiros(actualizado?.bsale);
      setToast({
        type: avisoBsale && bsaleGirosFallo(actualizado?.bsale) ? "error" : "success",
        message: avisoBsale ? `Cliente actualizado correctamente. ${avisoBsale}` : "Cliente actualizado correctamente",
      });
    } catch (error) {
      console.error(error);
      setToast({ type: "error", message: "Error al guardar cambios" });
    }
  }

  /* ============================================================
     UI
  ============================================================ */
  if (loading) return <div className="page" style={{ color: "var(--text-muted)" }}>Cargando...</div>;

  return (
    <div className="page">
      {toast && (
        <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />
      )}

      {/* HEADER */}
      <div className="page-header">
        <div>
          <Link
            to="/clientes"
            style={{ fontSize: "13px", color: "var(--text-muted)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px", marginBottom: "6px" }}
          >
            ← Volver al listado
          </Link>
          <h1 className="page-title">Editar Cliente</h1>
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
                  setRegion((e.target.value || "").trim());
                  setComuna("");
                }}
              >
                <option value="">Seleccione región</option>
                {Object.keys(REGIONES_CHILE || {}).map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label">Comuna *</label>
              <select
                className="input"
                value={comuna}
                onChange={(e) => setComuna((e.target.value || "").trim())}
                disabled={!region}
              >
                <option value="">{region ? "Seleccione comuna" : "Seleccione región primero"}</option>
                {(comunasDisponibles ?? []).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label">Dirección *</label>
              <input className="input" value={direccion} onChange={(e) => setDireccion(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Contacto</label>
              <input className="input" value={contacto} onChange={(e) => setContacto(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Email</label>
              <input type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Teléfono</label>
              <input className="input" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
            </div>

            <div className="field">
              <label className="field-label">Condiciones de Venta</label>
              <CondicionesVentaSelector value={condVenta} onChange={setCondVenta} bloqueadas={bloquea30 && !tieneCredito30(condVentaOriginal) ? ["30 días"] : []} />
              {bloquea30 && !tieneCredito30(condVentaOriginal) && (
                <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  El crédito "30 días" solo puede habilitarlo el administrador.
                </p>
              )}
            </div>

            {/* (2026-10-23) Varios giros por cliente. Al guardar van también a Bsale
                (su único campo de giro, unidos con « / ») si el RUT ya existe allá. */}
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label className="field-label">Giros *</label>
              <GirosEditor value={giros} onChange={setGiros} minimo={GIRO_MIN} />
            </div>

            {/* (2026-09-16) Crédito en el portal: solo para particulares y
                solo lo autoriza un administrador, igual que el "30 días". */}
            {esParticular && (
              <>
                <div className="field">
                  <label className="field-label">Crédito en el portal</label>
                  <DropdownSelect
                    value={creditoHabilitado ? "si" : "no"}
                    onChange={(v) => setCreditoHabilitado(v === "si")}
                    disabled={!esAdmin}
                    title={!esAdmin ? "Solo un administrador puede habilitar el crédito" : ""}
                    options={[
                      { value: "no", label: "Sin crédito (solo pago al contado)" },
                      { value: "si", label: "Habilitado" },
                    ]}
                  />
                  {!esAdmin && (
                    <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                      El crédito para clientes particulares solo puede autorizarlo el administrador.
                    </p>
                  )}
                </div>

                <div className="field">
                  <label className="field-label">Cupo de crédito</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={creditoMonto}
                    onChange={(e) => setCreditoMonto(e.target.value)}
                    placeholder="Ej: 500000"
                    disabled={!esAdmin || !creditoHabilitado}
                  />
                </div>

                <div className="field">
                  <label className="field-label">Plazo del crédito (días)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={creditoDias}
                    onChange={(e) => setCreditoDias(e.target.value)}
                    placeholder="Ej: 30"
                    disabled={!esAdmin || !creditoHabilitado}
                  />
                </div>
              </>
            )}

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
                  ? "Solo el administrador puede reasignar el vendedor. Se listan los vendedores del canal particular (según Metas)."
                  : "Asignado automáticamente al crear el cliente. Solo el administrador puede cambiarlo."}
              </p>
            </div>

          </div>

          <div style={{ marginTop: "24px" }}>
            <button type="button" onClick={guardarCambios} className="btn btn-primary">
              Guardar Cambios
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
