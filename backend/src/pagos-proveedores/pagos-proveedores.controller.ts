import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Query, Req, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../auth/auth.guard';
import { ModuloGuard } from '../auth/modulo.guard';
import { PagosProveedoresService } from './pagos-proveedores.service';
import { ARCHIVO_MAX_BYTES, RESPALDOS_MAX } from './pagos-proveedores.reglas';

/* (2026-12-03) Pagos a proveedores (grupo Abastecimiento): entra el
   administrador o quien tenga «pagos_proveedores» entre sus permisos, y también
   quien ya trabaja las compras («gestion_compras» u «ordenes_compra»), que es
   quien necesita pedir los pagos. Qué
   solicitudes ve cada uno y quién puede moverlas (los gestores: Ruth, Damaris
   y administración) lo decide el servicio.

   Las rutas fijas van ANTES de `:id`. Las que reciben archivo son multipart:
   «respaldo» al crear (hasta RESPALDOS_MAX), «archivo» en un comentario y
   «comprobante» al pagar (PDF, imagen o Excel, máx. 10 MB cada uno). */
const archivo = (campo: string) => FileInterceptor(campo, { limits: { fileSize: ARCHIVO_MAX_BYTES } });

@Controller('pagos-proveedores')
@UseGuards(AuthGuard, ModuloGuard(['pagos_proveedores', 'gestion_compras', 'ordenes_compra'], 'Pagos a proveedores'))
export class PagosProveedoresController {
  constructor(private pagos: PagosProveedoresService) {}

  @Get('contexto')
  async contexto(@Req() req: any) {
    return this.pagos.contexto(await this.pagos.usuario(req));
  }

  // (2026-12-17) Marca de la barra lateral: solicitudes nuevas (pendientes de tomar).
  @Get('marcas')
  async marcas(@Req() req: any) {
    return this.pagos.marcas(await this.pagos.usuario(req));
  }

  @Get('ordenes-compra')
  ordenesCompra(@Query('proveedor_id') proveedorId?: string) {
    return this.pagos.ordenesCompraDe(Number(proveedorId));
  }

  // `n`: cuál de los archivos de la actividad (0 = el primero).
  @Get('actividades/:id/archivo')
  async archivoDeActividad(@Param('id', ParseIntPipe) id: number, @Req() req: any, @Query('n') n?: string) {
    return this.pagos.urlArchivo(id, await this.pagos.usuario(req), Number(n) || 0);
  }

  // (2026-12-10) Eliminar una actividad del timeline (gestores: cualquiera; el resto: sus comentarios).
  @Delete('actividades/:id')
  async eliminarActividad(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.pagos.eliminarActividad(id, await this.pagos.usuario(req));
  }

  @Get()
  async listar(@Req() req: any) {
    return this.pagos.listar(await this.pagos.usuario(req));
  }

  @Post()
  @UseInterceptors(FilesInterceptor('respaldo', RESPALDOS_MAX, { limits: { fileSize: ARCHIVO_MAX_BYTES } }))
  async crear(@Body() body: any, @UploadedFiles() files: Express.Multer.File[], @Req() req: any) {
    return this.pagos.crear(await this.pagos.usuario(req), body || {}, files || []);
  }

  // (2026-12-10) Eliminar la solicitud completa (timeline y archivos incluidos).
  @Delete(':id')
  async eliminar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.pagos.eliminarPago(id, await this.pagos.usuario(req));
  }

  @Get(':id')
  async detalle(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.pagos.detalle(id, await this.pagos.usuario(req));
  }

  @Post(':id/tomar')
  async tomar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.pagos.tomar(id, await this.pagos.usuario(req));
  }

  @Post(':id/comentario')
  @UseInterceptors(archivo('archivo'))
  async comentar(@Param('id', ParseIntPipe) id: number, @Body() body: any, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
    return this.pagos.comentar(id, await this.pagos.usuario(req), body || {}, file);
  }

  @Post(':id/pagar')
  @UseInterceptors(archivo('comprobante'))
  async pagar(@Param('id', ParseIntPipe) id: number, @Body() body: any, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
    return this.pagos.pagar(id, await this.pagos.usuario(req), body || {}, file);
  }

  @Post(':id/rechazar')
  async rechazar(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Req() req: any) {
    return this.pagos.rechazar(id, await this.pagos.usuario(req), body || {});
  }

  @Post(':id/reabrir')
  async reabrir(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Req() req: any) {
    return this.pagos.reabrir(id, await this.pagos.usuario(req), body || {});
  }
}
