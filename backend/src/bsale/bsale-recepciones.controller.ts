import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { ModuloGuard } from '../auth/modulo.guard';
import { BsaleRecepcionesService } from './bsale-recepciones.service';

// (2026-11-06) Recepción de stock (la de Bsale): entra el admin o quien tenga
// «recepcion_stock» en su perfil. Simular no escribe; registrar crea la
// recepción en Bsale y suma el stock al inventario.
@Controller('recepciones-stock')
@UseGuards(AuthGuard, ModuloGuard('recepcion_stock', 'Recepción de stock'))
export class BsaleRecepcionesController {
  constructor(private recepciones: BsaleRecepcionesService) {}

  @Get('contexto')
  contexto() {
    return this.recepciones.contexto();
  }

  @Get('productos')
  productos(@Query('q') q?: string) {
    return this.recepciones.buscarProductos(q || '');
  }

  @Get()
  listar(@Query('limite') limite?: string) {
    return this.recepciones.listar(Number(limite) || undefined);
  }

  @Get(':id')
  una(@Param('id', ParseIntPipe) id: number) {
    return this.recepciones.porId(id);
  }

  @Post('simular')
  simular(@Body() body: any) {
    return this.recepciones.simular(body || {});
  }

  // (2026-12-08) Corregir el documento (tipo, número y fecha) de una recepción.
  @Put(':id/documento')
  corregirDocumento(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Req() req: any) {
    return this.recepciones.corregirDocumento(id, body || {}, String(req?.user?.email || '').trim().toLowerCase());
  }

  // (2026-12-03) Corregir lote, vencimiento o costo de una línea ya registrada.
  @Put(':id/lineas/:lineaId')
  corregirLinea(@Param('id', ParseIntPipe) id: number, @Param('lineaId', ParseIntPipe) lineaId: number, @Body() body: any, @Req() req: any) {
    return this.recepciones.corregirLinea(id, lineaId, body || {}, String(req?.user?.email || '').trim().toLowerCase());
  }

  @Post()
  registrar(@Body() body: any, @Req() req: any) {
    return this.recepciones.registrar(body || {}, String(req?.user?.email || '').trim().toLowerCase());
  }
}
