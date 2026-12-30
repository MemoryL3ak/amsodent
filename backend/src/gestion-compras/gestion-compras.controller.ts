import { Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../auth/auth.guard';
import { GestionComprasGuard } from './gestion-compras.guard';
import { GestionComprasService } from './gestion-compras.service';
import { GestionComprasExtrasService, MAX_BYTES_RESPALDO } from './gestion-compras-extras.service';
import { MovimientoProductosService } from './movimiento-productos.service';

const email = (req: any) => String(req?.user?.email || '').trim().toLowerCase();

/* (2026-12-08) El vendedor (modo «propias») solo lee sus cotizaciones: todo lo
   demás (proveedores, quiebres, movimiento diario) exige el acceso completo. */
function exigirCompleto(req: any) {
  if (req?.gcModo !== 'completo') throw new ForbiddenException('Esta parte de Gestión de compras es para quienes gestionan las compras.');
}

// Gestión de compras (2026-10-16): cotizaciones adjudicadas vs. stock y lo que falta comprar.
@Controller('gestion-compras')
@UseGuards(AuthGuard, GestionComprasGuard)
export class GestionComprasController {
  constructor(
    private gestion: GestionComprasService,
    private extras: GestionComprasExtrasService,
    private movimiento: MovimientoProductosService,
  ) {}

  /* (2026-11-06) Movimiento diario de productos: lo que salió cada día según las guías emitidas. */
  @Get('movimiento-diario')
  movimientoDiario(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    exigirCompleto(req);
    return this.movimiento.diario(desde, hasta);
  }

  @Get()
  resumen(@Req() req: any, @Query('desde') desde?: string) {
    if (req?.gcModo !== 'completo') return this.gestion.resumenPropias(desde, email(req));
    return this.gestion.resumen(desde);
  }

  /* (2026-11-06) Proveedores por producto: deja exactamente los elegidos. */
  @Put('proveedores')
  asignar(@Body() body: any, @Req() req: any) {
    exigirCompleto(req);
    return this.extras.asignar(body, email(req));
  }

  /* (2026-12-10) Consolidado: «Pedido Gestionado» (cotización × producto). */
  @Put('pedidos-gestionados')
  pedidoGestionado(@Body() body: any, @Req() req: any) {
    exigirCompleto(req);
    return this.extras.marcarPedidoGestionado(body, email(req));
  }

  /* (2026-12-17) Consolidado por proveedor: «Pedido Gestionado» cierra la fila
     completa (todos sus pedidos, en un solo cierre) y «Deshacer» la reabre. */
  @Put('pedidos-gestionados/lote')
  pedidosGestionadosLote(@Body() body: any, @Req() req: any) {
    exigirCompleto(req);
    return this.extras.marcarPedidosGestionados(body, email(req));
  }

  /* (2026-12-30) Consolidado: cambiar la cantidad a comprar de una línea, quitarla o restaurarla. */
  @Put('pedidos-gestionados/linea')
  ajustarLinea(@Body() body: any, @Req() req: any) {
    exigirCompleto(req);
    return this.extras.ajustarLinea(body, email(req));
  }

  /* (2026-12-17) «Repartir stock»: cuántas unidades del stock de un producto
     van a cada cotización (o volver al orden de adjudicación). */
  @Put('reparto-stock')
  repartoStock(@Body() body: any, @Req() req: any) {
    exigirCompleto(req);
    return this.extras.guardarReparto(body, email(req));
  }

  // Alta rápida de un proveedor sin salir de Gestión de compras.
  @Post('proveedores')
  crearProveedor(@Body() body: any, @Req() req: any) {
    exigirCompleto(req);
    return this.extras.crearProveedor(body, email(req));
  }

  /* (2026-11-06) Quiebres de stock: declarar (con respaldo opcional), bajar el respaldo y quitar. */
  @Post('quiebres')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES_RESPALDO } }))
  declararQuiebre(@Body() body: any, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
    exigirCompleto(req);
    return this.gestion.declararQuiebre(body, file, email(req));
  }

  @Get('quiebres/:id/respaldo')
  respaldo(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    exigirCompleto(req);
    return this.extras.urlRespaldo(id);
  }

  @Post('quiebres/:id/quitar')
  async quitar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    exigirCompleto(req);
    return { quitados: await this.extras.resolver([id], 'manual', email(req)) };
  }
}
