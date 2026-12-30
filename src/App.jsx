import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute";
import MarcoPlataforma from "./components/MarcoPlataforma";
import { UnsavedChangesProvider } from "./context/UnsavedChangesContext";

// AUTH
import Login from "./pages/Login";
import ResetPassword from "./pages/ResetPassword";

// LICITACIONES
import CrearLicitacion from "./pages/CrearLicitacion";
import LicitacionesDisponibles from "./pages/LicitacionesDisponibles";
import OrdenesCompra from "./pages/OrdenesCompra";
import CrearOrdenCompra from "./pages/CrearOrdenCompra";
import Proveedores from "./pages/Proveedores";
import ListarLicitaciones from "./pages/ListarLicitaciones";
import DetalleLicitacion from "./pages/DetalleLicitacion";

// PRODUCTOS
import Productos from "./pages/Productos";
import CrearProducto from "./pages/CrearProducto";
import EditarProducto from "./pages/EditarProducto";
import Inventario from "./pages/Inventario";
import GestionCompras from "./pages/GestionCompras";
import MovimientoProductos from "./pages/MovimientoProductos";
import RecepcionStock from "./pages/RecepcionStock";
import ActualizacionPrecios from "./pages/ActualizacionPrecios";

// CLIENTES
import Clientes from "./pages/Clientes";
import BitacoraActividades from "./pages/BitacoraActividades";
import CrearCliente from "./pages/CrearCliente";
import EditarCliente from "./pages/EditarCliente";
import DetalleCliente from "./pages/DetalleCliente";
import MisClientes from "./pages/MisClientes";
import AsignacionCartera from "./pages/AsignacionCartera";

// MONITOREO
import MonitoreoUsuarios from "./pages/MonitoreoUsuarios";
import MonitoreoSistema from "./pages/MonitoreoSistema";

// USUARIOS
import ConfiguracionUsuarios from "./pages/ConfiguracionUsuarios";

// (2026-11-05) Apertura y cierre de caja de la sala de ventas.
import Caja from "./pages/Caja";
// (2026-11-05) Repositorio de documentos de la empresa con su vigencia.
import RepositorioDocumentos from "./pages/RepositorioDocumentos";
// CAMPAÑAS — (2026-11-05) un solo módulo: Campañas de margen. El módulo
// «Campañas» (precio fijo por SKU) y «Ofertas del Portal» se eliminaron; sus
// rutas antiguas redirigen acá.
import CampanasMargen from "./pages/CampanasMargen";
import CotizacionesPorVendedor from "./pages/CotizacionesPorVendedor";
import PanelIndicadores from "./pages/PanelIndicadores";
import AnalisisMercadoPublico from "./pages/AnalisisMercadoPublico";
import Reporteria from "./pages/Reporteria";
import PanelParticular from "./pages/PanelParticular";
import Comisiones from "./pages/Comisiones";
import PanelPublica from "./pages/PanelPublica";
import Metas from "./pages/Metas";
import Trazabilidad from "./pages/Trazabilidad";
import SeguimientoPagos from "./pages/SeguimientoPagos";
import Cobranza from "./pages/Cobranza";
import Factoring from "./pages/Factoring";
import Facturacion from "./pages/Facturacion";
import Postventa from "./pages/Postventa";
import PagosProveedores from "./pages/PagosProveedores";
import { MODULOS_PAGOS_PROVEEDORES, veGestionCompras } from "./constants/modulos";
import VentaDirecta from "./pages/VentaDirecta";
import MonitoreoAlertas from "./pages/MonitoreoAlertas";
import AlertasPendientes from "./pages/AlertasPendientes";
import BitacoraCotizaciones from "./pages/BitacoraCotizaciones";
import Buzon from "./pages/Buzon";

// SORTEO
import SorteoRegistro from "./pages/SorteoRegistro";
// EVENTO (inscripciones)
import EventoRegistro from "./pages/EventoRegistro";
import EventoInscripciones from "./pages/EventoInscripciones";
import Audiovisual from "./pages/Audiovisual";
import ComunidadRegistro from "./pages/ComunidadRegistro";
import ComunidadBaja from "./pages/ComunidadBaja";
import ComunidadRegistros from "./pages/ComunidadRegistros";
import ContactosCampana from "./pages/ContactosCampana";
import PortalCliente from "./pages/PortalCliente";
import PortalDespachos from "./pages/PortalDespachos";
import SorteoRegistros from "./pages/SorteoRegistros";
import RequireRole from "./components/RequireRole";
import RequireModulo from "./components/RequireModulo";

// COMUNICACIONES
import Comunicaciones from "./pages/Comunicaciones";

// RECURSOS HUMANOS
import RecursosHumanos from "./pages/RecursosHumanos";
import MiFicha from "./pages/MiFicha";
import ConectorClaude from "./pages/ConectorClaude";
import AutorizarClaude from "./pages/AutorizarClaude";
import CentroAyuda from "./pages/CentroAyuda";

// MARCAJE
import Marcaje from "./pages/Marcaje";
import MonitoreoMarcajes from "./pages/MonitoreoMarcajes";

// PORTAL DE STOCK
import PortalStockCliente from "./pages/PortalStockCliente";
import SolicitarAccesoPortal from "./pages/SolicitarAccesoPortal";
import MonitoreoStockClientes from "./pages/MonitoreoStockClientes";
import PedidosPortal from "./pages/PedidosPortal";
import ExploradorPrecios from "./pages/ExploradorPrecios";
import AccesoPortalClientes from "./pages/AccesoPortalClientes";
// DESPACHOS INTERNOS / CHOFERES
import DespachosChoferes from "./pages/DespachosChoferes";
import CosteoFletes from "./pages/CosteoFletes";
import TrackingChoferes from "./pages/TrackingChoferes";
import PortalChofer from "./pages/PortalChofer";
import DetalleParada from "./pages/DetalleParada";

// Envuelve DetalleLicitacion con key={id} para forzar el remontaje al cambiar
// de cotización (p. ej. al abrir otra desde las notificaciones): así el estado
// se reinicia y no queda "pegada" la cotización anterior.
function DetalleLicitacionRoute() {
  const { id } = useParams();
  return <DetalleLicitacion key={id} />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* RUTAS PÚBLICAS */}
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        {/* Sorteos: /sorteo/<slug> es el destino del QR de cada sorteo; /sorteo abre el sorteo abierto más reciente */}
        <Route path="/sorteo" element={<SorteoRegistro />} />
        <Route path="/sorteo/:slug" element={<SorteoRegistro />} />
        <Route path="/evento" element={<EventoRegistro evento="santiago" />} />
        <Route path="/evento-vina" element={<EventoRegistro evento="vina" />} />
        {/* Alias antiguo: el evento de Viña del Mar se publicó primero como "Brasil". */}
        <Route path="/evento-brasil" element={<EventoRegistro evento="vina" />} />
        {/* Comunidad Amsodent: formulario público al que apunta el QR */}
        <Route path="/comunidad" element={<ComunidadRegistro />} />
        {/* (2026-11-19) Baja de los mailings de Comunidad: destino del enlace «date de baja» de esos correos. */}
        <Route path="/comunidad/baja" element={<ComunidadBaja />} />
        <Route path="/portal" element={<PortalCliente />} />
        <Route path="/despachos" element={<PortalDespachos />} />
        <Route path="/portal-cliente" element={<PortalStockCliente />} />
        {/* (2026-12-22) Formulario público enlazado desde el ingreso del portal. */}
        <Route path="/portal-cliente/solicitar-acceso" element={<SolicitarAccesoPortal key="acceso" />} />
        <Route path="/portal-cliente/solicitar-demo" element={<SolicitarAccesoPortal key="demo" demo />} />
        <Route path="/portal-chofer" element={<PortalChofer />} />
        {/* (2026-12-18) Destino del enlace «ver PDF» del PDF de la ruta: productos de un pedido, sin sesión. */}
        <Route path="/detalle-parada/:token" element={<DetalleParada />} />

        {/* (2026-12-17) Claude abre esta página para pedir permiso. Sin menú; revisa la sesión por su cuenta. */}
        <Route path="/conector-claude/autorizar" element={<AutorizarClaude />} />

        {/* RUTAS PROTEGIDAS */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <UnsavedChangesProvider>
                <MarcoPlataforma />
              </UnsavedChangesProvider>
            </ProtectedRoute>
          }
        >
          {/* LICITACIONES */}
          <Route path="crear" element={<CrearLicitacion />} />
          <Route path="licitaciones-disponibles" element={<LicitacionesDisponibles />} />
          {/* ABASTECIMIENTO (2026-11-03): Órdenes de Compra a proveedores y
              Proveedores por permiso de perfil (antes solo los escondía el menú). */}
          <Route path="ordenes-compra" element={<RequireModulo modulo="ordenes_compra"><OrdenesCompra /></RequireModulo>} />
          <Route path="ordenes-compra/nueva" element={<RequireModulo modulo="ordenes_compra"><CrearOrdenCompra /></RequireModulo>} />
          <Route path="ordenes-compra/:id" element={<RequireModulo modulo="ordenes_compra"><CrearOrdenCompra /></RequireModulo>} />
          <Route path="proveedores" element={<RequireModulo modulo="proveedores"><Proveedores /></RequireModulo>} />
          {/* (2026-12-03) Abastecimiento → Pagos a proveedores: solicitar un pago y seguirlo. */}
          <Route path="pagos-proveedores" element={<RequireModulo modulo={MODULOS_PAGOS_PROVEEDORES}><PagosProveedores /></RequireModulo>} />
          <Route path="listar" element={<ListarLicitaciones />} />
          <Route path="detalle/:id" element={<DetalleLicitacionRoute />} />

          {/* PRODUCTOS */}
          <Route path="productos" element={<Productos />} />
          <Route path="productos/nuevo" element={<CrearProducto />} />
          <Route path="productos/editar/:id" element={<EditarProducto />} />

          {/* INVENTARIO — por permiso (2026-10-14): ventas ve el stock sin KPIs
              ni acciones; mover stock sigue siendo solo admin (lo valida el backend). */}
          <Route
            path="inventario"
            element={
              <RequireModulo modulo="inventario">
                <Inventario />
              </RequireModulo>
            }
          />
          {/* GESTIÓN DE COMPRAS (2026-10-16): adjudicadas vs. stock, por permiso. */}
          <Route
            path="gestion-compras"
            element={
              <RequireModulo modulo="gestion_compras" permitir={veGestionCompras}>
                <GestionCompras />
              </RequireModulo>
            }
          />
          {/* MOVIMIENTO DIARIO DE PRODUCTOS (2026-11-06): lo que salió cada día
              según las guías emitidas; lo ve quien tiene Gestión de compras. */}
          <Route
            path="movimiento-productos"
            element={
              <RequireModulo modulo="gestion_compras">
                <MovimientoProductos />
              </RequireModulo>
            }
          />
          {/* RECEPCIÓN DE STOCK (2026-11-06): la recepción de Bsale, por permiso. */}
          <Route
            path="recepcion-stock"
            element={
              <RequireModulo modulo="recepcion_stock">
                <RecepcionStock />
              </RequireModulo>
            }
          />
          {/* ACTUALIZACIÓN DE PRECIOS (2026-11-12): precios → Google Sheet, por permiso.
              (2026-11-17) Pasó a ser una sección de Productos; la dirección antigua redirige. */}
          <Route
            path="productos/actualizacion-precios"
            element={
              <RequireModulo modulo="actualizar_precios">
                <ActualizacionPrecios />
              </RequireModulo>
            }
          />
          <Route path="actualizacion-precios" element={<Navigate to={`/productos/actualizacion-precios${window.location.search || ""}`} replace />} />

          {/* CLIENTES */}
          <Route path="clientes" element={<Clientes />} />
          <Route path="conector-claude" element={<RequireModulo modulo="conector_claude"><ConectorClaude /></RequireModulo>} />
          <Route path="mis-clientes" element={<MisClientes />} />
          {/* Asignación de cartera en masa (2026-10-01) — solo admin. */}
          <Route
            path="asignacion-cartera"
            element={
              <RequireRole allow={["admin"]}>
                <AsignacionCartera />
              </RequireRole>
            }
          />
          <Route path="bitacora-actividades" element={<BitacoraActividades />} />
          <Route path="clientes/nuevo" element={<CrearCliente />} />
          <Route path="clientes/editar/:id" element={<EditarCliente />} />
          <Route path="clientes/:id" element={<DetalleCliente />} />

          {/* MONITOREO */}
          <Route path="monitoreo" element={<MonitoreoUsuarios />} />
          {/* Monitoreo de alertas por vendedor y su cumplimiento (2026-10-07). */}
          <Route
            path="monitoreo-alertas"
            element={
              <RequireModulo modulo="monitoreo_alertas">
                <MonitoreoAlertas />
              </RequireModulo>
            }
          />
          {/* (2026-10-09) Lo que cada vendedor tiene pendiente, mismo permiso. */}
          <Route
            path="alertas-pendientes"
            element={
              <RequireModulo modulo="monitoreo_alertas">
                <AlertasPendientes />
              </RequireModulo>
            }
          />

          {/* USUARIOS */}
          <Route path="usuarios" element={<ConfiguracionUsuarios />} />

          {/* CAMPAÑAS — (2026-10-14) solo admin y quien tenga el módulo en su perfil.
              (2026-11-05) El módulo «Campañas» (precio fijo por SKU) se eliminó:
              sus rutas llevan a Campañas de margen, el único módulo de campañas. */}
          <Route path="campanas" element={<Navigate to="/campanas-margen" replace />} />
          <Route path="campanas/nueva" element={<Navigate to="/campanas-margen" replace />} />
          <Route path="campanas/editar/:id" element={<Navigate to="/campanas-margen" replace />} />
          {/* Campañas de margen por marca/categoría (2026-10-01). La ven quienes
              ven Campañas; crear y cambiar es solo admin (lo valida el backend).
              También lleva las ofertas del portal del cliente (canal) y el cupo. */}
          <Route
            path="campanas-margen"
            element={
              <RequireModulo modulo="campanas">
                <CampanasMargen />
              </RequireModulo>
            }
          />
          <Route
            path="trazabilidad"
            element={
              <RequireModulo modulo="trazabilidad">
                <Trazabilidad />
              </RequireModulo>
            }
          />
          <Route
            path="seguimiento-pagos"
            element={
              <RequireModulo modulo="seguimiento_pagos">
                <SeguimientoPagos />
              </RequireModulo>
            }
          />
          <Route
            path="cobranza"
            element={
              <RequireModulo modulo="cobranza">
                <Cobranza />
              </RequireModulo>
            }
          />
          <Route
            path="factoring"
            element={
              <RequireModulo modulo="factoring">
                <Factoring />
              </RequireModulo>
            }
          />
          <Route
            path="facturacion"
            element={
              <RequireModulo modulo="facturacion">
                <Facturacion />
              </RequireModulo>
            }
          />
          {/* Post venta → Postventa (2026-11-26): reclamos de clientes y su gestión.
              (2026-12-03) También quien tiene Gestión de compras: levanta tickets desde ahí y los sigue acá. */}
          <Route
            path="postventa"
            element={
              <RequireModulo modulo={["postventa", "gestion_compras"]}>
                <Postventa />
              </RequireModulo>
            }
          />
          {/* Comercial → Venta directa (2026-10-07). Quien tiene Facturación
              también entra: emitir exige el mismo rol. */}
          <Route
            path="venta-directa"
            element={
              <RequireModulo modulo={["venta_directa", "facturacion"]}>
                <VentaDirecta />
              </RequireModulo>
            }
          />
          <Route
            path="despachos-choferes"
            element={
              <RequireModulo modulo="despachos_choferes">
                <DespachosChoferes />
              </RequireModulo>
            }
          />
          <Route
            path="tracking-choferes"
            element={
              <RequireModulo modulo="tracking_choferes">
                <TrackingChoferes />
              </RequireModulo>
            }
          />
          <Route
            path="costeo-fletes"
            element={
              <RequireModulo modulo="costeo_fletes">
                <CosteoFletes />
              </RequireModulo>
            }
          />
          {/* "Resumen Comercial" se fusionó en "Panel de Ejecutivos". */}
          <Route path="ventas" element={<Navigate to="/cotizaciones-vendedor" replace />} />
          <Route
            path="cotizaciones-vendedor"
            element={
              <RequireModulo modulo={["cotizaciones_vendedor", "resumen_comercial"]}>
                <CotizacionesPorVendedor />
              </RequireModulo>
            }
          />
          <Route
            path="analisis-mercado-publico"
            element={
              <RequireRole allow={["admin"]}>
                <AnalisisMercadoPublico />
              </RequireRole>
            }
          />
          {/* REPORTERÍA (reportes a medida sin SQL) — por perfil de permisos;
              las tablas crudas y el SQL libre siguen siendo solo admin (backend). */}
          <Route
            path="reporteria"
            element={
              <RequireModulo modulo="reporteria">
                <Reporteria />
              </RequireModulo>
            }
          />
          {/* MONITOREO DEL SISTEMA (logs técnicos) — solo admin */}
          <Route
            path="monitoreo-sistema"
            element={
              <RequireRole allow={["admin"]}>
                <MonitoreoSistema />
              </RequireRole>
            }
          />
          <Route
            path="panel-indicadores"
            element={
              <RequireModulo modulo="panel_indicadores">
                <PanelIndicadores />
              </RequireModulo>
            }
          />
          <Route
            path="panel-particular"
            element={
              <RequireModulo modulo="panel_indicadores">
                <PanelParticular />
              </RequireModulo>
            }
          />
          <Route
            path="panel-publica"
            element={
              <RequireModulo modulo="panel_indicadores">
                <PanelPublica />
              </RequireModulo>
            }
          />
          <Route path="metas" element={<Metas />} />
          {/* "Resumen canales" se fusionó dentro de Definición de metas. */}
          <Route path="metas-canal" element={<Navigate to="/metas" replace />} />
          <Route path="comisiones" element={<Comisiones />} />

          {/* SORTEO (admin + ventas_especial) */}
          <Route
            path="sorteo-registros"
            element={
              <RequireModulo modulo="sorteo">
                <SorteoRegistros />
              </RequireModulo>
            }
          />

          {/* EVENTO: inscripciones del portal público /evento */}
          <Route
            path="evento-inscripciones"
            element={
              <RequireModulo modulo="eventos">
                <EventoInscripciones />
              </RequireModulo>
            }
          />

          {/* (2026-12-22) AUDIOVISUAL/RRSS: calendario de grabaciones y eventos */}
          <Route
            path="audiovisual"
            element={
              <RequireModulo modulo="audiovisual">
                <Audiovisual />
              </RequireModulo>
            }
          />

          {/* COMUNIDAD: registros del portal público /comunidad (QR) */}
          <Route
            path="comunidad-registros"
            element={
              <RequireModulo modulo="comunidad">
                <ComunidadRegistros />
              </RequireModulo>
            }
          />
          {/* (2026-12-17) Contactos de campaña asignados: cada ejecutivo ve los suyos (sin módulo: llega por el aviso). */}
          <Route path="contactos-campana" element={<ContactosCampana />} />

          {/* COMUNICACIONES (solo admin) */}
          <Route
            path="comunicaciones"
            element={
              <RequireRole allow={["admin"]}>
                <Comunicaciones />
              </RequireRole>
            }
          />

          {/* CHAT GRUPAL — disponible para todos los autenticados */}
          <Route
            path="bitacora-cotizaciones"
            element={<BitacoraCotizaciones />}
          />

          {/* MI CORREO — habilitado para todos los roles */}
          <Route path="buzon" element={<Buzon />} />

          {/* RECURSOS HUMANOS — solo admin (sueldos y datos personales) */}
          <Route
            path="recursos-humanos"
            element={
              <RequireRole allow={["admin"]}>
                <RecursosHumanos />
              </RequireRole>
            }
          />

          {/* MI FICHA — portal del trabajador, cada uno ve solo lo suyo */}
          <Route path="mi-ficha" element={<MiFicha />} />
          {/* Centro de Ayuda: manual + DamarIA guía, para todos los roles. */}
          <Route path="ayuda" element={<CentroAyuda />} />

          {/* MARCAJE DE ASISTENCIA — solo admin */}
          <Route
            path="marcaje"
            element={
              <RequireModulo modulo="marcaje">
                <Marcaje />
              </RequireModulo>
            }
          />

          {/* MONITOREO DE MARCAJES — solo admin */}
          <Route
            path="monitoreo-marcajes"
            element={
              <RequireModulo modulo="monitoreo_asistencia">
                <MonitoreoMarcajes />
              </RequireModulo>
            }
          />

          {/* MONITOREO DE STOCK DE CLIENTES — admin y ventas_especial */}
          <Route
            path="monitoreo-stock"
            element={
              <RequireModulo modulo="monitoreo_stock">
                <MonitoreoStockClientes />
              </RequireModulo>
            }
          />

          {/* PEDIDOS DEL PORTAL — bandeja con todo lo pedido desde el portal cliente */}
          <Route
            path="pedidos-portal"
            element={
              /* (2026-11-05) El dueño de la cartera recibe el aviso de sus
                 pedidos: entra aunque no tenga «monitoreo_stock» y el servidor
                 le muestra solo los de sus clientes. */
              <RequireModulo modulo={["monitoreo_stock", "mis_clientes"]}>
                <PedidosPortal />
              </RequireModulo>
            }
          />

          {/* OFERTAS DEL PORTAL (2026-10-02): las ofertas especiales que ve el
              cliente en su portal. La ven quienes ven los pedidos del portal;
              crear y cambiar es solo admin (lo valida el backend). */}
          {/* (2026-11-05) Repositorio de documentos: lo ve y descarga cualquier
              usuario; subir, editar y eliminar es solo admin (lo valida el servidor). */}
          <Route path="repositorio-documentos" element={<RepositorioDocumentos />} />

          {/* (2026-11-05) Caja: administradores, el usuario de la tienda y los perfiles con el módulo «caja». */}
          <Route
            path="caja"
            element={
              <RequireModulo modulo="caja">
                <Caja />
              </RequireModulo>
            }
          />

          {/* (2026-11-05) Las ofertas del portal se gestionan en Campañas de margen (canal «Portal del cliente»). */}
          <Route path="ofertas-portal" element={<Navigate to="/campanas-margen" replace />} />

          {/* EXPLORADOR DE PRODUCTOS (antes de Precios, 2026-09-24). Es el mismo
              buscador del portal del cliente, traído a la plataforma.
              (2026-10-09) Pedido de Ariel: para todos los roles con sesión. */}
          <Route path="explorador-precios" element={<ExploradorPrecios />} />

          {/* ACCESO AL PORTAL DEL CLIENTE — solo admin */}
          <Route
            path="portal-accesos"
            element={
              <RequireModulo modulo="portal_accesos">
                <AccesoPortalClientes />
              </RequireModulo>
            }
          />
        </Route>

        {/* FALLBACK */}
        <Route path="*" element={<Login />} />
      </Routes>
    </BrowserRouter>
  );
}
