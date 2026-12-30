import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { StockClientesService, rolDeToken } from './stock-clientes.service';
import { ExploradorService } from './explorador.service';
import { ExploradorProductosService } from './explorador-productos.service';
import { InventarioPortalService } from './inventario-portal.service';
import { RecepcionPortalService } from './recepcion-portal.service';
import { FacturasPortalService } from './facturas-portal.service';
import { PedidosFlujoService } from './pedidos-flujo.service';
import { WebpayService } from './webpay.service';
import { OfertasPortalService } from './ofertas-portal.service';
import { SolicitudesAccesoService } from './solicitudes-acceso.service';
import { StockPortalGuard } from './stock-clientes.guard';
import { PortalModulosService, MODULOS_PORTAL } from './portal-modulos.service';
import { AuthGuard } from '../auth/auth.guard';
import { ModuloGuard } from '../auth/modulo.guard';
import { AdminGuard } from '../auth/admin.guard';

@Controller('stock-clientes')
export class StockClientesController {
  constructor(
    private stockClientes: StockClientesService,
    private explorador: ExploradorService,
    private pedidosFlujo: PedidosFlujoService,
    private webpay: WebpayService,
    private ofertas: OfertasPortalService,
    private modulos: PortalModulosService,
    private exploradorProductos: ExploradorProductosService,
    private inventario: InventarioPortalService,
    private recepcion: RecepcionPortalService,
    private facturas: FacturasPortalService,
    private solicitudesAcceso: SolicitudesAccesoService,
  ) {}

  /* ── Módulos del portal (2026-10-05) ── Qué secciones ve la cuenta. */
  @UseGuards(StockPortalGuard)
  @Get('mis-modulos')
  async misModulos(@Req() req: any) {
    return { modulos: await this.modulos.de(req.stockPortal.rut), catalogo: MODULOS_PORTAL };
  }

  /* ── Facturas (2026-11-09) ── Las facturas emitidas de las cotizaciones del
     RUT con lo que hace su cuenta (notas, pagos, OC, guías). La ven el
     administrador y el asistente de la cuenta; va con el módulo `facturas`. */
  @UseGuards(StockPortalGuard)
  @Get('mis-facturas')
  async misFacturas(@Req() req: any) {
    await this.modulos.exigir(req.stockPortal.rut, 'facturas');
    return await this.facturas.listar(req.stockPortal.rut);
  }

  @UseGuards(StockPortalGuard)
  @Get('mis-facturas/:id/pdf')
  async pdfFactura(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    await this.modulos.exigir(req.stockPortal.rut, 'facturas');
    return await this.facturas.pdf(req.stockPortal.rut, id);
  }

  // ============================================================
  // Público — acceso del cliente al portal
  // ============================================================

  // Verifica si el RUT existe en el portal y si ya aceptó el acuerdo.
  // El frontend usa esto para decidir el flujo: directo al portal o acuerdo
  // + razón social primero.
  @Post('verificar-rut')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async verificarRut(@Body() body: { rut: string }) {
    return await this.stockClientes.verificarRut(body?.rut);
  }

  // Login del cliente con RUT + contraseña. El correo es opcional: se usa
  // cuando el RUT tiene varios usuarios (2026-09-16).
  @Post('login')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async login(
    @Req() req: any,
    @Body() body: { rut: string; password: string; email?: string },
  ) {
    const ip =
      req?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req?.ip ||
      null;
    return await this.stockClientes.login({ ...body, ip });
  }

  // Solicitud de recuperación de clave (el cliente no está autenticado).
  @Post('recuperacion')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  async solicitarRecuperacion(@Req() req: any, @Body() body: any) {
    const ip =
      req?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req?.ip ||
      null;
    const userAgent = req?.headers?.['user-agent'] || null;
    return await this.stockClientes.solicitarRecuperacion({
      ...body,
      ip,
      user_agent: userAgent,
    });
  }

  /* (2026-12-22) «Solicitar acceso»: formulario público enlazado desde el
     ingreso del portal. La solicitud se revisa en Acceso Portal Clientes.
     (2026-12-29) «Solicitar demo gratis» usa la misma ruta con clase «demo». */
  @Post('solicitud-acceso')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  async solicitarAcceso(@Req() req: any, @Body() body: any) {
    const ip =
      req?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req?.ip ||
      null;
    return await this.solicitudesAcceso.crear(body, ip, req?.headers?.['user-agent'] || null);
  }

  // Cambio de clave del cliente autenticado (incluye el cambio obligatorio
  // del primer ingreso).
  @UseGuards(StockPortalGuard)
  @Post('cambiar-clave')
  async cambiarClave(
    @Req() req: any,
    @Body() body: { password_nueva: string },
  ) {
    return await this.stockClientes.cambiarClave(
      req.stockPortal.rut,
      body?.password_nueva,
      req.stockPortal.usuario_id ?? null,
    );
  }

  /* ── Usuarios del portal del propio cliente (2026-09-16) ────────────────
     Solo el rol admin del portal administra a los usuarios de su RUT; el
     asistente no puede crear ni cambiar roles. */
  @UseGuards(StockPortalGuard)
  @Get('usuarios')
  async listarUsuarios(@Req() req: any) {
    return await this.stockClientes.listarUsuariosPortal(req.stockPortal.rut);
  }

  @UseGuards(StockPortalGuard)
  @Post('usuarios')
  async guardarUsuario(@Req() req: any, @Body() body: any) {
    this.exigirAdminPortal(req);
    return await this.stockClientes.guardarUsuarioPortal(
      req.stockPortal.rut,
      body,
      req.stockPortal.usuario_email || 'cuenta principal',
    );
  }

  @UseGuards(StockPortalGuard)
  @Delete('usuarios/:id')
  async eliminarUsuario(@Req() req: any, @Param('id') id: string) {
    this.exigirAdminPortal(req);
    if (Number(id) === Number(req.stockPortal.usuario_id)) {
      throw new ForbiddenException('No puede eliminar su propio usuario.');
    }
    return await this.stockClientes.eliminarUsuarioPortal(req.stockPortal.rut, Number(id));
  }

  /* ── Flujo del pedido: lado del cliente (2026-09-16) ────────────────────
     Aprobar y pagar son exclusivos del rol admin del portal (punto 6). */

  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/aprobar')
  async aprobarPedido(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    this.exigirAdminPortal(req, 'Solo el administrador de la cuenta puede aprobar el pedido.');
    return await this.pedidosFlujo.aprobarComoCliente(
      id,
      req.stockPortal.usuario_email || 'cuenta principal',
      req.stockPortal.rut,
    );
  }

  /* (2026-09-24) El cliente, sobre la cotizacion que ya recibio: pedir
     cambios. Es del administrador de la cuenta, igual que aprobar y pagar.
     (2026-11-09) «Darla por buena» (POST validar-cotizacion) se retiró: no
     movía el pedido; aceptar la cotización es pagarla. */

  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/modificar')
  async modificarPedidoCliente(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    this.exigirAdminPortal(req, 'Solo el administrador de la cuenta puede modificar el pedido.');
    return await this.pedidosFlujo.pedirModificacion(
      id,
      body || {},
      req.stockPortal.usuario_email || 'cuenta principal',
      req.stockPortal.rut,
    );
  }

  /* (2026-11-09) Amsodent dejó una observación sobre el pedido (sin stock,
     reemplazo, dato que falta) y el administrador de la cuenta acepta seguir
     con el pedido tal como está, con un comentario opcional. Si prefiere
     cambiar productos, usa «modificar». */
  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/aceptar-observacion')
  async aceptarObservacionCliente(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { respuesta?: string }) {
    this.exigirAdminPortal(req, 'Solo el administrador de la cuenta puede responder la observación.');
    return await this.pedidosFlujo.responderObservacion(
      id,
      String(body?.respuesta || ''),
      req.stockPortal.usuario_email || 'cuenta principal',
      req.stockPortal.rut,
    );
  }

  /* ── Actividad por pedido (2026-10-02): una línea de tiempo por cada
     pedido de la cuenta, con el detalle de cada paso. */
  @UseGuards(StockPortalGuard)
  @Get('mi-actividad')
  async miActividad(@Req() req: any, @Query('limite') limite?: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'actividad');
    return await this.pedidosFlujo.actividadPorPedido(req.stockPortal.rut, Number(limite) || 40);
  }

  /* ── Historial de actividad de la cuenta (2026-09-24) ──────────────────
     La misma informacion para los dos lados: el cliente lo ve en su portal y
     Amsodent en la bandeja de pedidos. */

  @UseGuards(StockPortalGuard)
  @Get('mi-historial')
  async miHistorial(@Req() req: any, @Query('limite') limite?: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'actividad');
    return await this.pedidosFlujo.historialDeCuenta(req.stockPortal.rut, Number(limite) || 120);
  }

  @UseGuards(StockPortalGuard)
  @Get('mis-avisos')
  async misAvisos(@Req() req: any) {
    return await this.pedidosFlujo.avisosSinLeer(req.stockPortal.rut);
  }

  @UseGuards(StockPortalGuard)
  @Post('mis-avisos/leidos')
  async marcarAvisosLeidos(@Req() req: any) {
    return await this.pedidosFlujo.marcarAvisosLeidos(req.stockPortal.rut);
  }

  /* (2026-11-09) Campana del portal y bloque «Pendientes / Novedades» del
     Resumen: lo que le toca hacer al cliente y lo que hizo Amsodent. */
  @UseGuards(StockPortalGuard)
  @Get('mis-notificaciones')
  async misNotificaciones(@Req() req: any) {
    return await this.pedidosFlujo.notificacionesCliente(req.stockPortal.rut, rolDeToken(req.stockPortal) === 'admin');
  }

  @UseGuards(StockPortalGuard)
  @Post('mis-notificaciones/leidas')
  async marcarNotificacionesLeidas(@Req() req: any, @Body() body: { ids?: number[] }) {
    return await this.pedidosFlujo.marcarNotificacionesLeidas(req.stockPortal.rut, body?.ids);
  }

  /** Lado Amsodent: historial de la cuenta de un cliente, por RUT. Exige
      sesion de la plataforma: sin guard, cualquiera podia leer la actividad
      de un cliente con solo saber su RUT. */
  @UseGuards(AuthGuard)
  @Get('historial')
  async historialCliente(@Query('rut') rut: string, @Query('limite') limite?: string) {
    return await this.pedidosFlujo.historialDeCuenta(String(rut || '').trim(), Number(limite) || 120);
  }

  @UseGuards(StockPortalGuard)
  @Get('mis-solicitudes/:id/eventos')
  async eventosPedidoCliente(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    const pedido = await this.pedidosFlujo.obtener(id);
    if (String(pedido.rut) !== String(req.stockPortal.rut)) {
      throw new ForbiddenException('Este pedido pertenece a otra cuenta.');
    }
    return await this.pedidosFlujo.eventosDe(id);
  }

  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/pagar')
  async pagarPedido(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { return_url?: string }) {
    this.exigirAdminPortal(req, 'Solo el administrador de la cuenta puede pagar el pedido.');
    const base = String(process.env.PORTAL_URL || 'https://amsodent.vercel.app').replace(/\/+$/, '');
    const returnUrl = String(body?.return_url || `${base}/portal-cliente?pago=retorno`);
    return await this.pedidosFlujo.iniciarPago(id, req.stockPortal.rut, returnUrl, this.webpay);
  }

  // Punto 29: pagar con la línea de crédito, sin pasar por Webpay.
  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/pagar-credito')
  async pagarConCredito(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    this.exigirAdminPortal(req, 'Solo el administrador de la cuenta puede pagar el pedido.');
    return await this.pedidosFlujo.pagarConCredito(
      id,
      req.stockPortal.rut,
      req.stockPortal.usuario_email || 'cuenta principal',
    );
  }

  /* (2026-11-09) Pago por el link fijo de Webpay: el cliente avisa que ya
     pagó. No cierra el pedido; lo cierra Amsodent al registrar el pago. */
  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/informar-pago')
  async informarPago(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { nota?: string }) {
    this.exigirAdminPortal(req, 'Solo el administrador de la cuenta puede pagar el pedido.');
    return await this.pedidosFlujo.informarPago(
      id,
      req.stockPortal.rut,
      req.stockPortal.usuario_email || 'cuenta principal',
      String(body?.nota || ''),
    );
  }

  // Cupo de crédito del cliente, para mostrarlo en el portal.
  @UseGuards(StockPortalGuard)
  @Get('mi-credito')
  async miCredito(@Req() req: any) {
    return await this.pedidosFlujo.creditoDisponible(req.stockPortal.rut);
  }

  // Retorno de Webpay. Es público a propósito: quien vuelve del formulario de
  // Transbank no trae el token del portal. La verdad del pago la da Transbank
  // (se confirma contra su API), no quien llama a este endpoint.
  @Post('pagos/webpay/confirmar')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  async confirmarPagoWebpay(@Body() body: { token_ws?: string; token?: string }) {
    return await this.pedidosFlujo.confirmarPago(
      String(body?.token_ws || body?.token || ''),
      this.webpay,
    );
  }

  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/sos')
  async sosPedidoCliente(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string }) {
    const pedido = await this.pedidosFlujo.obtener(id);
    if (String(pedido.rut) !== String(req.stockPortal.rut)) {
      throw new ForbiddenException('Este pedido pertenece a otra cuenta.');
    }
    return await this.pedidosFlujo.marcarSos(id, String(body?.motivo || ''), {
      tipo: 'cliente',
      email: req.stockPortal.usuario_email || 'cuenta principal',
    });
  }

  private exigirAdminPortal(req: any, mensaje?: string) {
    if (rolDeToken(req.stockPortal) !== 'admin') {
      throw new ForbiddenException(
        mensaje || 'Solo el administrador de la cuenta puede administrar usuarios.',
      );
    }
  }

  // Aceptación del acuerdo de confidencialidad (cliente autenticado).
  @UseGuards(StockPortalGuard)
  @Post('aceptar-acuerdo')
  async aceptarAcuerdo(@Req() req: any) {
    const ip =
      req?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req?.ip ||
      null;
    return await this.stockClientes.aceptarAcuerdo(req.stockPortal.rut, ip);
  }

  // ============================================================
  // Cliente autenticado con StockPortalGuard
  // ============================================================
  @UseGuards(StockPortalGuard)
  @Get('mis-productos')
  async misProductos(@Req() req: any, @Query('sucursal_id') sucursalId?: string) {
    return await this.stockClientes.listarProductos(
      req.stockPortal.rut,
      sucursalId ? Number(sucursalId) : null,
    );
  }

  @UseGuards(StockPortalGuard)
  @Get('mis-declaraciones')
  async misDeclaraciones(@Req() req: any, @Query('sucursal_id') sucursalId?: string) {
    return await this.stockClientes.listarMisDeclaraciones(
      req.stockPortal.rut,
      sucursalId ? Number(sucursalId) : null,
    );
  }

  // Sucursales del cliente (catálogos por dirección).
  @UseGuards(StockPortalGuard)
  @Get('mis-sucursales')
  async misSucursales(@Req() req: any) {
    return await this.stockClientes.listarSucursales(req.stockPortal.rut);
  }

  @UseGuards(StockPortalGuard)
  @Post('sucursales')
  async crearSucursal(@Req() req: any, @Body() body: any) {
    return await this.stockClientes.crearSucursal(req.stockPortal.rut, body);
  }

  @UseGuards(StockPortalGuard)
  @Put('sucursales/:id')
  async actualizarSucursal(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return await this.stockClientes.actualizarSucursal(req.stockPortal.rut, id, body);
  }

  @UseGuards(StockPortalGuard)
  @Delete('sucursales/:id')
  async eliminarSucursal(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.eliminarSucursal(req.stockPortal.rut, id);
  }

  // Ubicaciones del cliente (bodega, caja, etc.) — el cliente gestiona su lista.
  @UseGuards(StockPortalGuard)
  @Get('mis-ubicaciones')
  async misUbicaciones(@Req() req: any) {
    return await this.stockClientes.listarUbicaciones(req.stockPortal.rut);
  }

  @UseGuards(StockPortalGuard)
  @Post('ubicaciones')
  async crearUbicacion(@Req() req: any, @Body() body: any) {
    return await this.stockClientes.crearUbicacion(req.stockPortal.rut, body);
  }

  @UseGuards(StockPortalGuard)
  @Put('ubicaciones/:id')
  async actualizarUbicacion(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return await this.stockClientes.actualizarUbicacion(req.stockPortal.rut, id, body);
  }

  @UseGuards(StockPortalGuard)
  @Delete('ubicaciones/:id')
  async eliminarUbicacion(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.eliminarUbicacion(req.stockPortal.rut, id);
  }

  /* Ejecutivo asignado al cliente, para escribirle por WhatsApp desde el
     detalle de un pedido. */
  @UseGuards(StockPortalGuard)
  @Get('mi-ejecutivo')
  async miEjecutivo(@Req() req: any) {
    return await this.stockClientes.ejecutivoDeCliente(req.stockPortal.rut);
  }

  @UseGuards(StockPortalGuard)
  @Get('mis-solicitudes')
  async misSolicitudes(@Req() req: any) {
    return await this.stockClientes.listarMisSolicitudes(req.stockPortal.rut);
  }

  // Historial de todas las cotizaciones del sistema a nombre del cliente (por RUT),
  // no solo las que nacen de una solicitud de stock.
  @UseGuards(StockPortalGuard)
  @Get('mis-cotizaciones')
  async misCotizaciones(@Req() req: any) {
    return await this.stockClientes.listarMisCotizaciones(req.stockPortal.rut);
  }

  // Detalle de una cotización del historial (productos + datos para el PDF),
  // validado por el RUT del token.
  @UseGuards(StockPortalGuard)
  @Get('mis-cotizaciones/:id')
  async miCotizacionHistorial(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.cotizacionDeLicitacion(id, req.stockPortal.rut);
  }

  // (2026-10-07) Últimos 5 movimientos de stock por producto. Solo el
  // administrador de la cuenta del portal.
  @UseGuards(StockPortalGuard)
  @Get('mis-movimientos')
  async misMovimientos(@Req() req: any, @Query('sucursal_id') sucursalId?: string) {
    this.exigirAdminPortal(req, 'El historial de movimientos es solo para el administrador de la cuenta.');
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.stockClientes.movimientosProductos(req.stockPortal.rut, sucursalId ? Number(sucursalId) : null);
  }

  /* ── Inventario por lotes de costo (2026-10-19) ── Lo editan el administrador
     y el asistente de la cuenta; va con la sección Gestión de Stock. */
  @UseGuards(StockPortalGuard)
  @Get('inventario/estado')
  async inventarioEstado() {
    return { listo: await this.inventario.listo() };
  }

  @UseGuards(StockPortalGuard)
  @Get('inventario')
  async inventarioListar(@Req() req: any, @Query('sucursal_id') sucursalId?: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.inventario.listar(req.stockPortal.rut, sucursalId);
  }

  @UseGuards(StockPortalGuard)
  @Post('inventario/ingreso')
  async inventarioIngreso(@Req() req: any, @Body() body: any) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.inventario.ingresar(req.stockPortal, body);
  }

  @UseGuards(StockPortalGuard)
  @Post('inventario/carga-masiva')
  async inventarioCargaMasiva(@Req() req: any, @Body() body: any) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.inventario.cargaMasiva(req.stockPortal, body);
  }

  /* ── Recepción de mercadería (2026-11-05) ── Cargar stock según la guía, la
     factura o el despacho interno que Amsodent le emitió al cliente, o sin
     documento. Cada línea recibida es un lote del Inventario. Va con Gestión
     de Stock; la registran el administrador y el asistente de la cuenta. */
  @UseGuards(StockPortalGuard)
  @Get('recepciones')
  async recepcionesListar(@Req() req: any, @Query('sucursal_id') sucursalId?: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.recepcion.listar(req.stockPortal.rut, sucursalId);
  }

  @UseGuards(StockPortalGuard)
  @Get('recepciones/documentos')
  async recepcionesDocumentos(@Req() req: any, @Query('tipo') tipo?: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.recepcion.documentos(req.stockPortal.rut, tipo);
  }

  @UseGuards(StockPortalGuard)
  @Get('recepciones/documentos/:id/lineas')
  async recepcionesLineas(@Req() req: any, @Param('id') id: string, @Query('sucursal_id') sucursalId?: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.recepcion.lineasDeDocumento(req.stockPortal.rut, Number(id), sucursalId);
  }

  @UseGuards(StockPortalGuard)
  @Post('recepciones')
  async recepcionesCrear(@Req() req: any, @Body() body: any) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    return await this.recepcion.crear(req.stockPortal, body);
  }

  /* ── Solicitar una reunión (2026-10-19) ── Le llega a Lisbeth para agendarla. */
  @UseGuards(StockPortalGuard)
  @Post('solicitud-reunion')
  async solicitudReunion(@Req() req: any, @Body() body: any) {
    const r = await this.stockClientes.solicitarReunion(req.stockPortal, body);
    await this.pedidosFlujo.anotarActividad({
      rut: req.stockPortal.rut,
      tipo: 'solicitud_reunion',
      descripcion: `Solicitó una reunión: ${r.motivo}`,
      actorEmail: req.stockPortal.usuario_email || null,
      actorNombre: req.stockPortal.usuario_nombre || null,
      origen: 'portal',
      metadata: { motivo: r.motivo, detalle: r.detalle },
    });
    return { ok: true, avisados: r.avisados };
  }

  @UseGuards(StockPortalGuard)
  @Post('declaracion')
  async crearDeclaracion(@Req() req: any, @Body() body: any) {
    await this.modulos.exigir(req.stockPortal.rut, 'declaracion');
    const ip =
      req?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req?.ip ||
      null;
    const userAgent = req?.headers?.['user-agent'] || null;
    return await this.stockClientes.crearDeclaracion(req.stockPortal, body, {
      ip,
      user_agent: userAgent,
    });
  }

  @UseGuards(StockPortalGuard)
  @Post('solicitud-cotizacion')
  async crearSolicitudCotizacion(@Req() req: any, @Body() body: any) {
    const ip =
      req?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req?.ip ||
      null;
    const userAgent = req?.headers?.['user-agent'] || null;
    return await this.stockClientes.crearSolicitudCotizacion(
      req.stockPortal,
      body,
      { ip, user_agent: userAgent },
    );
  }

  // Cotización vinculada a una solicitud (estado + datos para el PDF).
  @UseGuards(StockPortalGuard)
  @Get('mis-solicitudes/:id/cotizacion')
  async miCotizacion(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.cotizacionDeSolicitud(id, req.stockPortal.rut);
  }

  // Hilo de mensajes (cliente).
  @UseGuards(StockPortalGuard)
  @Get('mis-solicitudes/:id/mensajes')
  async misMensajes(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.listarMensajes(id, { rut: req.stockPortal.rut });
  }

  @UseGuards(StockPortalGuard)
  @Post('mis-solicitudes/:id/mensajes')
  async crearMiMensaje(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { mensaje: string }) {
    return await this.stockClientes.crearMensaje(
      id,
      { mensaje: body?.mensaje, autorTipo: 'cliente', autorNombre: req.stockPortal.razon_social || null },
      { rut: req.stockPortal.rut },
    );
  }

  // Búsqueda en el catálogo Amsodent para agregar productos a una solicitud
  // de cotización (ayuda de autocompletado en el portal del cliente).
  @UseGuards(StockPortalGuard)
  @Get('catalogo')
  async buscarCatalogo(@Query('q') q: string, @Query('limit') limit?: string) {
    return await this.stockClientes.buscarCatalogo(
      q,
      limit ? Number(limit) : undefined,
    );
  }

  // Explorador de precios dentales (2026-09-04): busca la palabra clave en
  // las tiendas dentales chilenas con API pública y devuelve precios en vivo
  // + histórico de capturas (estilo Knasta/SoloTodo). (El endpoint está más
  // abajo, después del Showroom.)
  /* ── Showroom (2026-09-24) ──────────────────────────────────────────────
     Catalogo de venta al publico para el cliente del portal: lo que le
     cuesta a el, lo que le sugerimos cobrar y cuanto gana con cada producto. */
  @UseGuards(StockPortalGuard)
  @Get('showroom')
  async showroom(@Req() req: any, @Query('q') q?: string, @Query('marca') marca?: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'showroom');
    return await this.stockClientes.catalogoShowroom({ q, marca });
  }

  /* ── Ofertas especiales (2026-10-02) ────────────────────────────────────
     Lo que ve el cliente en la pestaña Ofertas: las ofertas vigentes y los
     productos en oferta con su precio normal y su precio rebajado. */
  @UseGuards(StockPortalGuard)
  @Get('ofertas')
  async ofertasVigentes(@Req() req: any) {
    await this.modulos.exigir(req.stockPortal.rut, 'ofertas');
    return await this.ofertas.vitrina();
  }

  // El explorador del PORTAL DEL CLIENTE: solo ve las tiendas de ambito
  // 'cliente' o 'ambos'. Exige sesion del portal: cada busqueda consulta en
  // vivo todas las tiendas.
  @UseGuards(StockPortalGuard)
  @Get('explorador')
  async explorarPrecios(@Req() req: any, @Query('q') q: string) {
    await this.modulos.exigir(req.stockPortal.rut, 'explorador');
    // (2026-10-09) Solo las tiendas que venden a la región del cliente (o a todo Chile).
    const region = await this.explorador.regionDeCliente(String(req.stockPortal.rut || ''));
    return await this.explorador.buscar(q, 'cliente', region);
  }

  /* (2026-09-24) El mismo explorador, pero desde la plataforma interna. Va por
     su propia ruta con AdminGuard en vez de reutilizar la de arriba: esa la
     consume el portal del cliente y no exige sesion de la plataforma, asi que
     colgar de ella una pantalla de admin dejaria el control de acceso solo en
     el frontend. El motor de busqueda es el mismo. */
  // (2026-10-09) Abierto a todos los roles con sesión (pedido de Ariel); antes solo admin.
  @UseGuards(AuthGuard)
  @Get('explorador/interno')
  async explorarPreciosInterno(@Query('q') q: string, @Query('region') region?: string) {
    // (2026-10-07) Cada resultado dice si ya hay un producto con ese link.
    return await this.exploradorProductos.anotar(await this.explorador.buscar(q, 'plataforma', region || null));
  }

  /* (2026-10-09) Lo que la tienda publica del producto (marca, SKU, descripción…)
     para precargar «Crear producto». */
  @UseGuards(AuthGuard)
  @Get('explorador/interno/detalle')
  async detalleProductoExplorador(@Query('url') url: string, @Query('tienda') tienda?: string) {
    return await this.explorador.detalleProducto(url, tienda || null);
  }

  /* (2026-10-07) Crear un producto transitorio desde un resultado del
     explorador interno (el del portal no lo tiene). simular: true revisa sin
     crear. */
  @UseGuards(AuthGuard)
  @Post('explorador/interno/crear-producto')
  async crearProductoExplorador(@Req() req: any, @Body() body: any) {
    return await this.exploradorProductos.crear({ email: req?.user?.email || null }, body);
  }

  /* (2026-11-17) Pedidos del Portal: qué productos de un pedido están en el
     catálogo (por SKU, por nombre o por link) y cuáles no. Devuelve, en el
     mismo orden de `items`, el producto del catálogo o null. Solo lectura. */
  @UseGuards(AuthGuard)
  @Post('explorador/interno/en-catalogo')
  async productosEnCatalogo(@Body() body: { items?: any[] }) {
    return { productos: await this.exploradorProductos.enCatalogo(Array.isArray(body?.items) ? body.items : []) };
  }

  /* (2026-11-17) La página de un producto en nuestra web, por SKU o nombre:
     para «Crear Transitorio» de una línea de pedido que no trae link. */
  @UseGuards(AuthGuard)
  @Get('explorador/interno/pagina-amsodent')
  async paginaAmsodent(@Query('sku') sku?: string, @Query('nombre') nombre?: string) {
    return { pagina: await this.explorador.paginaAmsodent({ sku, nombre }) };
  }

  // Mantenedor de tiendas del explorador (2026-09-10, solo admin): permite
  // customizar las páginas que consulta el buscador de precios.
  @UseGuards(AdminGuard)
  @Get('explorador/tiendas')
  async listarTiendasExplorador() {
    return await this.explorador.listarTiendas();
  }

  @UseGuards(AdminGuard)
  @Post('explorador/tiendas')
  async guardarTiendaExplorador(@Body() body: Record<string, any>) {
    return await this.explorador.guardarTienda(body);
  }

  @UseGuards(AdminGuard)
  @Delete('explorador/tiendas/:id')
  async eliminarTiendaExplorador(@Param('id') id: string) {
    return await this.explorador.eliminarTienda(id);
  }

  @UseGuards(AdminGuard)
  @Post('explorador/tiendas/probar')
  async probarTiendaExplorador(@Body() body: Record<string, any>) {
    return await this.explorador.probarTienda(body);
  }

  // ============================================================
  // Admin — dashboard, clientes y configuración de destinatarios
  // ============================================================
  @UseGuards(AuthGuard)
  @Get('declaraciones')
  async listarDeclaraciones(
    @Query('rut') rut?: string,
    @Query('razon_social') razonSocial?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('solo_alertas') soloAlertas?: string,
    @Query('limit') limit?: string,
  ) {
    return await this.stockClientes.listarDeclaraciones({
      rut,
      razonSocial,
      desde,
      hasta,
      soloAlertas: soloAlertas === 'true',
      limit: limit ? Number(limit) : undefined,
    });
  }

  @UseGuards(AuthGuard)
  @Get('clientes')
  async listarClientes() {
    return await this.stockClientes.listarClientesPortal();
  }

  @UseGuards(AuthGuard)
  @Get('clientes-con-declaraciones')
  async listarClientesConDeclaraciones() {
    return await this.stockClientes.listarClientesConDeclaraciones();
  }

  @UseGuards(AuthGuard)
  @Get('solicitudes-por-rut')
  async listarSolicitudesPorRut(@Query('rut') rut: string) {
    return await this.stockClientes.listarSolicitudesPorRut(rut);
  }

  // (2026-09-10) Bandeja "Pedidos del Portal": todos los pedidos/solicitudes
  // del portal cliente, de cualquier cliente y origen.
  // (2026-11-05) Sin «monitoreo_stock» solo se ven los pedidos de la propia cartera.
  @UseGuards(AuthGuard)
  @Get('solicitudes')
  async listarSolicitudesTodas(@Req() req: any) {
    const alcance = await this.stockClientes.alcancePedidos({ id: req?.user?.id, email: req?.user?.email });
    return await this.stockClientes.listarSolicitudesTodas(400, alcance.todos ? null : alcance.ruts);
  }

  /* (2026-11-26) Recepción de stock → pestaña «Otras casas dentales» (pedido de
     Ariel: «agregar panel de otras casas dentales en recepción de stock para
     visualizar»). Bodega no siempre tiene «monitoreo_stock», así que el panel
     lee los pedidos por esta ruta, que exige el permiso de Recepción de stock.
     Solo lectura; trae todos los pedidos porque mide lo que llega de otras
     casas, no la cartera de quien mira. */
  @UseGuards(AuthGuard, ModuloGuard('recepcion_stock', 'Recepción de stock'))
  @Get('solicitudes-otras-casas')
  async pedidosParaPanelOtrasCasas() {
    return await this.stockClientes.listarSolicitudesTodas(400, null);
  }

  // Sucursales de un cliente (para el detalle/monitoreo admin).
  @UseGuards(AuthGuard)
  @Get('sucursales-por-rut')
  async listarSucursalesPorRut(@Query('rut') rut: string) {
    return await this.stockClientes.listarSucursalesPorRut(rut);
  }

  // Gestión de sucursales desde la plataforma (admin) — el cliente ya no las crea.
  @UseGuards(AuthGuard)
  @Post('admin/sucursales')
  async adminCrearSucursal(@Body() body: any) {
    return await this.stockClientes.crearSucursal(body?.rut, body);
  }

  @UseGuards(AuthGuard)
  @Put('admin/sucursales/:id')
  async adminActualizarSucursal(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return await this.stockClientes.actualizarSucursal(body?.rut, id, body);
  }

  @UseGuards(AuthGuard)
  @Delete('admin/sucursales/:id')
  async adminEliminarSucursal(@Param('id', ParseIntPipe) id: number, @Query('rut') rut: string) {
    return await this.stockClientes.eliminarSucursal(rut, id);
  }

  // Habilita/deshabilita una sucursal para el portal del cliente.
  @UseGuards(AuthGuard)
  @Put('admin/sucursales/:id/habilitar')
  async adminHabilitarSucursal(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { rut: string; habilitada: boolean },
  ) {
    return await this.stockClientes.habilitarSucursalPortal(body?.rut, id, !!body?.habilitada);
  }

  // Ubicaciones de un cliente (para mostrarlas en el monitoreo admin).
  @UseGuards(AuthGuard)
  @Get('ubicaciones-por-rut')
  async listarUbicacionesPorRut(@Query('rut') rut: string) {
    return await this.stockClientes.listarUbicaciones(rut, true);
  }

  @UseGuards(AuthGuard)
  @Put('solicitudes/:id/estado')
  async actualizarEstadoSolicitud(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { estado: string },
  ) {
    const data = await this.stockClientes.actualizarEstadoSolicitud(id, body?.estado);
    // (2026-11-09) Cancelar cierra la etapa del flujo; sacar de cancelada la
    // reabre. Antes las dos dimensiones quedaban desincronizadas.
    const sincronizado = await this.pedidosFlujo.alCambiarEstadoComercial(
      id,
      String(body?.estado || '').toLowerCase().trim(),
      (req?.user?.email || '').toLowerCase(),
    );
    return sincronizado || data;
  }

  /* ── Flujo del pedido: lado de la plataforma (2026-09-16) ────────────── */

  // Punto 11: validar existencias producto por producto y emitir el link de
  // pago. Punto 12: el cliente se entera por el portal y por correo.
  @UseGuards(AuthGuard)
  @Post('solicitudes/:id/validar')
  async validarPedido(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return await this.pedidosFlujo.validarDesdePlataforma(
      id,
      body,
      (req?.user?.email || '').toLowerCase(),
    );
  }

  // Punto 14: volver un paso atrás mientras el pedido no esté pagado.
  @UseGuards(AuthGuard)
  @Post('solicitudes/:id/revertir')
  async revertirPedido(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string }) {
    return await this.pedidosFlujo.revertir(id, String(body?.motivo || ''), {
      tipo: 'plataforma',
      email: (req?.user?.email || '').toLowerCase(),
    });
  }

  /* (2026-11-09) Etapas intermedias de la validación: dejarle una
     observación al cliente y rechazarlo con motivo. «Tomar el pedido» (POST
     solicitudes/:id/tomar) se retiró esa noche: la revisión queda a nombre
     de quien hace la primera acción (cotizar, observar o validar). */

  @UseGuards(AuthGuard)
  @Post('solicitudes/:id/observar')
  async observarPedido(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { texto?: string }) {
    return await this.pedidosFlujo.observar(id, String(body?.texto || ''), (req?.user?.email || '').toLowerCase());
  }

  @UseGuards(AuthGuard)
  @Post('solicitudes/:id/rechazar')
  async rechazarPedido(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string }) {
    return await this.pedidosFlujo.rechazar(id, String(body?.motivo || ''), (req?.user?.email || '').toLowerCase());
  }

  /* (2026-11-09) Amsodent registra el pago recibido por el link fijo de
     Webpay (verificado en el portal de Transbank) y el pedido queda pagado. */
  @UseGuards(AuthGuard)
  @Post('solicitudes/:id/registrar-pago')
  async registrarPagoPedido(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { monto?: number | string; autorizacion?: string; nota?: string },
  ) {
    return await this.pedidosFlujo.registrarPagoManual(id, body, (req?.user?.email || '').toLowerCase());
  }

  @UseGuards(AuthGuard)
  @Get('solicitudes/:id/eventos')
  async eventosPedido(@Param('id', ParseIntPipe) id: number) {
    return await this.pedidosFlujo.eventosDe(id);
  }

  // Punto 17: SOS — despacho comprometido en 24 hrs.
  @UseGuards(AuthGuard)
  @Post('solicitudes/:id/sos')
  async sosPedido(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string; quitar?: boolean }) {
    const actor = { tipo: 'plataforma' as const, email: (req?.user?.email || '').toLowerCase() };
    return body?.quitar
      ? await this.pedidosFlujo.quitarSos(id, actor)
      : await this.pedidosFlujo.marcarSos(id, String(body?.motivo || ''), actor);
  }

  // Punto 18: KPI de tiempos de respuesta del submódulo de pedidos.
  @UseGuards(AuthGuard)
  @Get('solicitudes-kpis')
  async kpisPedidos(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    const alcance = await this.stockClientes.alcancePedidos({ id: req?.user?.id, email: req?.user?.email });
    return await this.pedidosFlujo.kpis(desde, hasta, alcance.todos ? null : alcance.ruts);
  }

  // (2026-11-12) Cotizaciones ya creadas del cliente del pedido, para
  // «Asociar una cotización ya creada» de la bandeja.
  @UseGuards(AuthGuard)
  @Get('solicitudes/:id/cotizaciones-asociables')
  async cotizacionesAsociables(@Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.cotizacionesAsociables(id);
  }

  // Vincula la solicitud con la cotización creada a partir de ella, o con una
  // ya creada que se elige en la bandeja (`reemplazar` = cambiar la que tiene).
  @UseGuards(AuthGuard)
  @Put('solicitudes/:id/vincular')
  async vincularSolicitud(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { licitacion_id: number; reemplazar?: boolean },
  ) {
    const { pedido, reemplazada } = await this.stockClientes.vincularLicitacion(id, Number(body?.licitacion_id), {
      reemplazar: body?.reemplazar === true,
    });
    // (2026-11-09) Con la cotización vinculada el pedido queda «En revisión»
    // y el cliente recibe el aviso en su portal. Best-effort: el guardado de
    // la cotización ya ocurrió.
    const movido = await this.pedidosFlujo.marcarCotizacionEnviada(
      id,
      Number(body?.licitacion_id),
      (req?.user?.email || '').toLowerCase(),
      reemplazada,
    );
    return movido || pedido;
  }

  // Hilo de mensajes (equipo).
  @UseGuards(AuthGuard)
  @Get('solicitudes/:id/mensajes')
  async mensajesSolicitud(@Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.listarMensajes(id, {});
  }

  @UseGuards(AuthGuard)
  @Post('solicitudes/:id/mensajes')
  async crearMensajeEquipo(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { mensaje: string },
  ) {
    const email = (req?.user?.email || '').toLowerCase();
    return await this.stockClientes.crearMensaje(
      id,
      { mensaje: body?.mensaje, autorTipo: 'equipo', autorEmail: email, autorNombre: email },
      {},
    );
  }

  // Datos de contacto del cliente (correo/teléfono) para comunicarse desde el
  // dashboard. Se resuelven contra el maestro de clientes.
  @UseGuards(AuthGuard)
  @Get('contacto')
  async obtenerContacto(@Query('rut') rut: string) {
    return await this.stockClientes.obtenerContactoCliente(rut);
  }

  // Envía un correo de redacción libre al cliente (comunicación admin → cliente).
  @UseGuards(AuthGuard)
  @Post('comunicar')
  async comunicar(
    @Req() req: any,
    @Body()
    body: {
      rut?: string;
      para?: string;
      cc?: string[];
      asunto: string;
      mensaje: string;
    },
  ) {
    return await this.stockClientes.enviarComunicacionCliente({
      ...body,
      userId: req?.user?.id,
    });
  }

  @UseGuards(AuthGuard)
  @Get('destinatarios')
  async listarDestinatarios() {
    return await this.stockClientes.listarDestinatarios();
  }

  @UseGuards(AdminGuard)
  @Post('destinatarios')
  async crearDestinatario(@Body() body: any) {
    return await this.stockClientes.upsertDestinatario(body);
  }

  @UseGuards(AdminGuard)
  @Put('destinatarios/:id')
  async actualizarDestinatario(
    @Param('id', ParseIntPipe) _id: number,
    @Body() body: any,
  ) {
    return await this.stockClientes.upsertDestinatario(body);
  }

  @UseGuards(AdminGuard)
  @Delete('destinatarios/:id')
  async eliminarDestinatario(@Param('id', ParseIntPipe) id: number) {
    return await this.stockClientes.eliminarDestinatario(id);
  }

  // ============================================================
  // Admin — habilitación de acceso al portal y recuperaciones
  // ============================================================
  @UseGuards(AdminGuard)
  @Get('accesos')
  async listarAccesos() {
    return await this.stockClientes.listarAccesos();
  }

  // (2026-11-17) Usuarios del portal (activos, de cuentas vigentes) que llevan 5 días o más sin iniciar sesión.
  @UseGuards(AdminGuard)
  @Get('accesos/inactivos')
  async usuariosInactivos() {
    return await this.stockClientes.usuariosInactivosPortal();
  }

  // Búsqueda en el maestro de clientes para habilitar un acceso nuevo.
  // Módulos del portal de un cliente (2026-10-05): qué secciones ve.
  @UseGuards(AdminGuard)
  @Put('accesos/modulos')
  async guardarModulosPortal(@Req() req: any, @Body() body: { rut: string; modulos: Record<string, boolean> }) {
    return await this.modulos.guardar(String(body?.rut || ''), body?.modulos || {}, req?.user?.email || null);
  }

  @UseGuards(AdminGuard)
  @Get('accesos/buscar-cliente')
  async buscarClienteParaAcceso(@Query('q') q: string) {
    return await this.stockClientes.buscarClientesParaAcceso(q);
  }

  @UseGuards(AdminGuard)
  @Post('accesos/habilitar')
  async habilitarAcceso(
    @Req() req: any,
    @Body() body: { rut: string; password: string; vigencia: string; solicitud_id?: number },
  ) {
    const r = await this.stockClientes.habilitarAcceso({
      ...body,
      adminEmail: req?.user?.email || null,
    });
    // (2026-12-22) Si vino de una solicitud de acceso, queda aprobada.
    if (body?.solicitud_id) await this.solicitudesAcceso.aprobarPorAcceso(body.solicitud_id, body.rut, req?.user?.email || null);
    return r;
  }

  // (2026-12-22) Bandeja de solicitudes de acceso que llegan del formulario del portal.
  @UseGuards(AdminGuard)
  @Get('accesos/solicitudes')
  async listarSolicitudesAcceso() {
    return await this.solicitudesAcceso.listar();
  }

  @UseGuards(AdminGuard)
  @Put('accesos/solicitudes/:id')
  async resolverSolicitudAcceso(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { estado?: string; nota?: string },
  ) {
    return await this.solicitudesAcceso.resolver(id, body, req?.user?.email || null);
  }

  /* Usuarios del portal de un RUT, administrados desde la plataforma
     (2026-09-16). El admin del cliente también los administra desde el
     portal — comparten el mismo mantenedor del servicio. */
  @UseGuards(AdminGuard)
  @Get('accesos/usuarios')
  async listarUsuariosDeAcceso(@Query('rut') rut: string) {
    return await this.stockClientes.listarUsuariosPortal(rut);
  }

  @UseGuards(AdminGuard)
  @Post('accesos/usuarios')
  async guardarUsuarioDeAcceso(@Req() req: any, @Body() body: any) {
    return await this.stockClientes.guardarUsuarioPortal(
      String(body?.rut || ''),
      body,
      req?.user?.email || 'plataforma',
    );
  }

  // (2026-10-23) «Enviar acceso»: correo con enlace, RUT, correo de acceso
  // y una clave temporal nueva para un usuario ya creado.
  @UseGuards(AdminGuard)
  @Post('accesos/usuarios/:id/enviar-acceso')
  async enviarAccesoUsuarioDeAcceso(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { rut: string },
  ) {
    return await this.stockClientes.enviarAccesoUsuarioPortal(String(body?.rut || ''), id);
  }

  @UseGuards(AdminGuard)
  @Delete('accesos/usuarios/:id')
  async eliminarUsuarioDeAcceso(
    @Param('id', ParseIntPipe) id: number,
    @Query('rut') rut: string,
  ) {
    return await this.stockClientes.eliminarUsuarioPortal(rut, id);
  }

  @UseGuards(AdminGuard)
  @Post('accesos/deshabilitar')
  async deshabilitarAcceso(@Body() body: { rut: string }) {
    return await this.stockClientes.deshabilitarAcceso(body?.rut);
  }

  @UseGuards(AdminGuard)
  @Post('accesos/regenerar-clave')
  async regenerarClave(
    @Req() req: any,
    @Body()
    body: {
      rut: string;
      password: string;
      reenviar_correo?: boolean;
      recuperacion_id?: number;
    },
  ) {
    return await this.stockClientes.regenerarClave({
      ...body,
      adminEmail: req?.user?.email || null,
    });
  }

  @UseGuards(AdminGuard)
  @Get('recuperaciones')
  async listarRecuperaciones(@Query('estado') estado?: string) {
    return await this.stockClientes.listarRecuperaciones(estado);
  }

  @UseGuards(AdminGuard)
  @Put('recuperaciones/:id/resolver')
  async resolverRecuperacion(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return await this.stockClientes.resolverRecuperacion(
      id,
      req?.user?.email || null,
    );
  }
}
