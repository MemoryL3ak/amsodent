import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Req, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../auth/auth.guard';
import { ModuloGuard } from '../auth/modulo.guard';
import { AbiertoASoloCalendario } from '../auth/solo-calendario';
import { AudiovisualService } from './audiovisual.service';
import { MAX_ARCHIVO_BYTES } from './audiovisual.reglas';

/* (2026-12-22) Audiovisual/RRSS (grupo Herramientas): entra el administrador o
   quien tenga «audiovisual» en su perfil de permisos. Todas las rutas exigen el
   módulo; quien entra puede crear, corregir y eliminar.
   (2026-12-30) Los usuarios «solo calendario» entran a las rutas marcadas con
   @AbiertoASoloCalendario: leer todos; agregar, editar y eliminar solo los que
   tienen acceso completo al calendario. Una ruta nueva queda cerrada para ellos
   mientras no se marque. */
@Controller('audiovisual')
@UseGuards(AuthGuard, ModuloGuard('audiovisual', 'Audiovisual/RRSS'))
export class AudiovisualController {
  constructor(private audiovisual: AudiovisualService) {}

  @AbiertoASoloCalendario()
  @Get('calendario')
  calendario(@Query('desde') desde: string, @Query('hasta') hasta: string) {
    return this.audiovisual.calendario(desde, hasta);
  }

  @AbiertoASoloCalendario()
  @Get('equipo')
  equipo() {
    return this.audiovisual.equipo();
  }

  @AbiertoASoloCalendario('editar')
  @Post('actividades')
  async crearActividad(@Req() req: any, @Body() body: any) {
    return this.audiovisual.crearActividad(await this.audiovisual.usuario(req), body);
  }

  @AbiertoASoloCalendario('editar')
  @Put('actividades/:id')
  async editarActividad(@Param('id', ParseIntPipe) id: number, @Req() req: any, @Body() body: any) {
    return this.audiovisual.editarActividad(id, await this.audiovisual.usuario(req), body);
  }

  @AbiertoASoloCalendario('editar')
  @Delete('actividades/:id')
  async eliminarActividad(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.audiovisual.eliminarActividad(id, await this.audiovisual.usuario(req));
  }

  @AbiertoASoloCalendario()
  @Get('dias/:fecha')
  dia(@Param('fecha') fecha: string) {
    return this.audiovisual.dia(fecha);
  }

  @AbiertoASoloCalendario('editar')
  @Put('dias/:fecha/observaciones')
  async guardarObservaciones(@Param('fecha') fecha: string, @Req() req: any, @Body() body: any) {
    return this.audiovisual.guardarObservaciones(fecha, await this.audiovisual.usuario(req), body);
  }

  @AbiertoASoloCalendario('editar')
  @Post('dias/:fecha/pauta')
  async crearPunto(@Param('fecha') fecha: string, @Req() req: any, @Body() body: any) {
    return this.audiovisual.crearPunto(fecha, await this.audiovisual.usuario(req), body);
  }

  @AbiertoASoloCalendario('editar')
  @Put('pauta/:id')
  editarPunto(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.audiovisual.editarPunto(id, body);
  }

  @AbiertoASoloCalendario('editar')
  @Delete('pauta/:id')
  eliminarPunto(@Param('id', ParseIntPipe) id: number) {
    return this.audiovisual.eliminarPunto(id);
  }

  // Un archivo por petición: la pantalla sube de a uno y muestra el avance.
  @AbiertoASoloCalendario('editar')
  @Post('dias/:fecha/archivos')
  @UseInterceptors(FileFieldsInterceptor([{ name: 'archivo', maxCount: 1 }, { name: 'miniatura', maxCount: 1 }], { limits: { fileSize: MAX_ARCHIVO_BYTES } }))
  async subirArchivo(@Param('fecha') fecha: string, @Req() req: any, @UploadedFiles() files: { archivo?: Express.Multer.File[]; miniatura?: Express.Multer.File[] }) {
    return this.audiovisual.subirArchivo(fecha, await this.audiovisual.usuario(req), files?.archivo?.[0], files?.miniatura?.[0]);
  }

  @AbiertoASoloCalendario('editar')
  @Post('dias/:fecha/enlaces')
  async agregarEnlace(@Param('fecha') fecha: string, @Req() req: any, @Body() body: any) {
    return this.audiovisual.agregarEnlace(fecha, await this.audiovisual.usuario(req), body);
  }

  @AbiertoASoloCalendario()
  @Get('archivos/:id/url')
  urlArchivo(@Param('id', ParseIntPipe) id: number, @Query('ver') ver?: string) {
    return this.audiovisual.urlArchivo(id, ver === '1');
  }

  @AbiertoASoloCalendario('editar')
  @Delete('archivos/:id')
  async eliminarArchivo(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.audiovisual.eliminarArchivo(id, await this.audiovisual.usuario(req));
  }
}
