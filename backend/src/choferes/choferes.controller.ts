import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { ChoferesService } from './choferes.service';
import { ChoferPortalGuard } from './choferes.guard';
import { ModuloGuard } from '../auth/modulo.guard';

/* (2026-12-11) Pedido de Ariel: «habilitar el módulo logística a Pancho». Las
   rutas internas eran solo admin (AdminGuard) aunque el módulo se asigna por
   perfil: quien tenía el permiso veía el menú y la pantalla fallaba. Ahora pasa
   el admin y quien tenga el módulo en su perfil (ModuloGuard deja pasar al
   admin siempre). Tracking en Vivo usa solo el mapa y el recorrido. */
const Despachos = ModuloGuard('despachos_choferes', 'Despachos y Choferes');
const DespachosOTracking = ModuloGuard(['despachos_choferes', 'tracking_choferes'], 'Tracking en Vivo');

function ipDe(req: any): string | null {
  return (
    req?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
    req?.ip ||
    null
  );
}

// IMPORTANTE: las rutas literales se declaran ANTES de cualquier `:id` para que
// Nest no las confunda. Lo interno es del módulo Despachos y Choferes (admin o
// perfil con el módulo) salvo el portal del chofer (ChoferPortalGuard) y los endpoints públicos de login/recuperación.
@Controller('choferes')
export class ChoferesController {
  constructor(private choferes: ChoferesService) {}

  // ── Portal del chofer (público / token propio) ───────────────────────
  @Post('login')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async login(@Req() req: any, @Body() body: { rut: string; password: string }) {
    return this.choferes.login({ ...body, ip: ipDe(req) });
  }

  /* (2026-12-18) PÚBLICA A PROPÓSITO (sin guard): es el destino del enlace que
     va en el PDF de la ruta («ver PDF» de cada pedido) y lo abre el chofer sin
     sesión. Solo responde a un enlace firmado por el servidor y vigente, y
     entrega lo que ese PDF ya muestra de la parada más sus productos. */
  @Get('publico/detalle-parada/:token')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  async detalleParadaPublico(@Param('token') token: string) {
    return this.choferes.detalleParadaPublico(token);
  }

  @Post('recuperacion')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  async recuperacion(@Req() req: any, @Body() body: any) {
    return this.choferes.solicitarRecuperacion({
      ...body,
      ip: ipDe(req),
      user_agent: req?.headers?.['user-agent'] || null,
    });
  }

  @UseGuards(ChoferPortalGuard)
  @Post('cambiar-clave')
  async cambiarClave(@Req() req: any, @Body() body: { password_nueva: string }) {
    return this.choferes.cambiarClave(req.choferPortal.chofer_id, body?.password_nueva);
  }

  @UseGuards(ChoferPortalGuard)
  @Get('mis-viajes')
  async misViajes(@Req() req: any, @Query('estado') estado?: string) {
    return this.choferes.misViajes(req.choferPortal.chofer_id, estado);
  }

  @UseGuards(ChoferPortalGuard)
  @Get('mis-viajes/:id')
  async miViaje(@Req() req: any, @Param('id') id: string) {
    return this.choferes.obtenerMiViaje(req.choferPortal.chofer_id, id);
  }

  @UseGuards(ChoferPortalGuard)
  @Put('mis-viajes/:id/estado')
  async cambiarEstadoMiViaje(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { estado: string; lat?: number; lng?: number; nota?: string },
  ) {
    return this.choferes.cambiarEstadoViaje(req.choferPortal.chofer_id, id, body);
  }

  @UseGuards(ChoferPortalGuard)
  @Post('mis-viajes/:id/foto')
  @UseInterceptors(FileInterceptor('file'))
  async subirFotoMiViaje(
    @Req() req: any,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.choferes.subirFotoViaje(
      req.choferPortal.chofer_id,
      id,
      file,
      `chofer:${req.choferPortal.chofer_id}`,
    );
  }

  @UseGuards(ChoferPortalGuard)
  @Post('posicion')
  async registrarPosicion(@Req() req: any, @Body() body: any) {
    return this.choferes.registrarPosicion(req.choferPortal.chofer_id, body);
  }

  @UseGuards(ChoferPortalGuard)
  @Post('presencia/detener')
  async detenerPresencia(@Req() req: any) {
    return this.choferes.detenerPresencia(req.choferPortal.chofer_id);
  }

  // ── Admin: guías internas + viajes + tracking ────────────────────────
  @UseGuards(Despachos)
  @Get('guias-disponibles')
  async guiasDisponibles() {
    return this.choferes.listarGuiasInternasDisponibles();
  }

  @UseGuards(Despachos)
  @Get('despachos/pendientes')
  async despachosPendientes() {
    return this.choferes.listarDespachosPendientes();
  }

  // (2026-12-08) Quitar guías del listado «Por despachar» (sin borrarlas) y devolverlas.
  @UseGuards(Despachos)
  @Post('despachos/descartar')
  async descartarDespachos(@Req() req: any, @Body() body: any) {
    return this.choferes.descartarDespachos(body, req?.user?.email || null);
  }

  @UseGuards(Despachos)
  @Get('despachos/descartados')
  async despachosDescartados() {
    return this.choferes.listarDescartados();
  }

  @UseGuards(Despachos)
  @Post('despachos/restaurar')
  async restaurarDespachos(@Body() body: any) {
    return this.choferes.restaurarDespachos(body);
  }

  // (2026-12-08) Ruta del día de un chofer (despachos y retiros en orden).
  // (2026-12-10) Proveedores con sus direcciones para el viaje libre y el retiro.
  @UseGuards(Despachos)
  @Get('proveedores')
  async proveedores() {
    return this.choferes.proveedoresParaViajes();
  }

  // (2026-12-17) Pedidos de compra (los cierres numerados del Consolidado de
  // Gestión de compras) para asignarles un retiro.
  @UseGuards(Despachos)
  @Get('pedidos-compra')
  async pedidosCompra() {
    return this.choferes.pedidosCompraParaRetiros();
  }

  @UseGuards(Despachos)
  @Get('rutas')
  async rutaDelDia(@Query('chofer_id') choferId: string, @Query('fecha') fecha: string) {
    return this.choferes.rutaDelDia(String(choferId || ''), String(fecha || ''));
  }

  // (2026-12-17) Productos y cantidades de cada parada, para el PDF de la ruta.
  @UseGuards(Despachos)
  @Post('rutas/detalle')
  async detalleParadas(@Body() body: any) {
    return this.choferes.detalleParadas(body?.viaje_ids);
  }

  @UseGuards(Despachos)
  @Put('rutas')
  async guardarRuta(@Req() req: any, @Body() body: any) {
    return this.choferes.guardarRuta(body, req?.user?.email || null);
  }

  @UseGuards(Despachos)
  @Get('viajes')
  async listarViajes(@Query('chofer_id') choferId?: string, @Query('estado') estado?: string) {
    return this.choferes.listarViajes({ chofer_id: choferId, estado });
  }

  @UseGuards(Despachos)
  @Post('viajes')
  async crearViaje(@Req() req: any, @Body() body: any) {
    return this.choferes.crearViaje(body, req?.user?.email || null);
  }

  @UseGuards(DespachosOTracking)
  @Get('viajes/:id')
  async obtenerViaje(@Param('id') id: string) {
    return this.choferes.obtenerViaje(id);
  }

  @UseGuards(DespachosOTracking)
  @Get('viajes/:id/recorrido')
  async recorridoViaje(@Param('id') id: string) {
    return this.choferes.recorridoViaje(id);
  }

  @UseGuards(Despachos)
  @Put('viajes/:id/estado')
  async cambiarEstadoViaje(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { estado: string; nota?: string },
  ) {
    return this.choferes.cambiarEstadoViajeAdmin(
      id,
      body?.estado,
      body?.nota || '',
      req?.user?.email || null,
    );
  }

  @UseGuards(Despachos)
  @Put('viajes/:id')
  async actualizarViaje(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    return this.choferes.actualizarViaje(id, body, req?.user?.email || null);
  }

  @UseGuards(Despachos)
  @Post('viajes/:id/cancelar')
  async cancelarViaje(@Req() req: any, @Param('id') id: string) {
    return this.choferes.cancelarViaje(id, req?.user?.email || null);
  }

  @UseGuards(DespachosOTracking)
  @Get('tracking/snapshot')
  async snapshot() {
    return this.choferes.snapshotMapa();
  }

  @UseGuards(Despachos)
  @Get('estadisticas')
  async estadisticas(
    @Query('dias') dias?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
  ) {
    return this.choferes.estadisticasChoferes({ dias, desde, hasta });
  }

  // ── Admin: accesos y recuperaciones ──────────────────────────────────
  @UseGuards(Despachos)
  @Get('accesos')
  async listarAccesos() {
    return this.choferes.listarChoferes();
  }

  @UseGuards(Despachos)
  @Post('accesos/habilitar')
  async habilitarAcceso(
    @Req() req: any,
    @Body() body: { chofer_id?: string; rut?: string; password: string; vigencia: string },
  ) {
    return this.choferes.habilitarAcceso({ ...body, adminEmail: req?.user?.email || null });
  }

  @UseGuards(Despachos)
  @Post('accesos/deshabilitar')
  async deshabilitarAcceso(@Body() body: { chofer_id?: string; rut?: string }) {
    return this.choferes.deshabilitarAcceso(body);
  }

  @UseGuards(Despachos)
  @Post('accesos/regenerar-clave')
  async regenerarClave(
    @Req() req: any,
    @Body()
    body: {
      chofer_id?: string;
      rut?: string;
      password: string;
      reenviar_correo?: boolean;
      recuperacion_id?: number;
    },
  ) {
    return this.choferes.regenerarClave({ ...body, adminEmail: req?.user?.email || null });
  }

  @UseGuards(Despachos)
  @Get('recuperaciones')
  async listarRecuperaciones(@Query('estado') estado?: string) {
    return this.choferes.listarRecuperaciones(estado);
  }

  @UseGuards(Despachos)
  @Put('recuperaciones/:id/resolver')
  async resolverRecuperacion(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.choferes.resolverRecuperacion(id, req?.user?.email || null);
  }

  // ── Admin: CRUD de choferes ──────────────────────────────────────────
  @UseGuards(Despachos)
  @Get()
  async listarChoferes() {
    return this.choferes.listarChoferes();
  }

  @UseGuards(Despachos)
  @Post()
  async crearChofer(@Body() body: any) {
    return this.choferes.crearChofer(body);
  }

  @UseGuards(Despachos)
  @Put(':id')
  async actualizarChofer(@Param('id') id: string, @Body() body: any) {
    return this.choferes.actualizarChofer(id, body);
  }

  @UseGuards(Despachos)
  @Post(':id/desactivar')
  async desactivarChofer(@Param('id') id: string) {
    return this.choferes.desactivarChofer(id);
  }
}
