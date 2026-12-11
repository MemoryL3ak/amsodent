import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { ModuloGuard } from '../auth/modulo.guard';
import { DespachosPostventaService } from './despachos-postventa.service';

/* (2026-12-10) Despacho Post Venta pedido desde un ticket de Postventa (punto
   14 del lote). Entra quien entra a Postventa (mismo guard); el servicio
   revisa además que pueda ver esa solicitud. Controlador aparte para no
   chocar con las rutas `:id` de /despachos. */
@Controller('despachos-postventa')
@UseGuards(AuthGuard, ModuloGuard(['postventa', 'gestion_compras'], 'Postventa'))
export class DespachosPostventaController {
  constructor(private servicio: DespachosPostventaService) {}

  @Get(':solicitudId')
  opciones(@Param('solicitudId', ParseIntPipe) solicitudId: number, @Req() req: any) {
    return this.servicio.opciones(solicitudId, req);
  }

  @Post(':solicitudId')
  crear(@Param('solicitudId', ParseIntPipe) solicitudId: number, @Req() req: any, @Body() body: any) {
    return this.servicio.crear(solicitudId, req, body);
  }

  // (2026-12-10) N° de seguimiento de un despacho Post Venta por transporte externo.
  @Put(':solicitudId/despachos/:despachoId')
  seguimiento(@Param('solicitudId', ParseIntPipe) solicitudId: number, @Param('despachoId', ParseIntPipe) despachoId: number, @Req() req: any, @Body() body: any) {
    return this.servicio.actualizarSeguimiento(solicitudId, despachoId, req, body);
  }
}
