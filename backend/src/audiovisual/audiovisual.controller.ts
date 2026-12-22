import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Req, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../auth/auth.guard';
import { ModuloGuard } from '../auth/modulo.guard';
import { AudiovisualService } from './audiovisual.service';
import { MAX_ARCHIVO_BYTES } from './audiovisual.reglas';

/* (2026-12-22) Audiovisual/RRSS (grupo Herramientas): entra el administrador o
   quien tenga «audiovisual» en su perfil de permisos. Todas las rutas exigen el
   módulo; quien entra puede crear, corregir y eliminar. */
@Controller('audiovisual')
@UseGuards(AuthGuard, ModuloGuard('audiovisual', 'Audiovisual/RRSS'))
export class AudiovisualController {
  constructor(private audiovisual: AudiovisualService) {}

  @Get('calendario')
  calendario(@Query('desde') desde: string, @Query('hasta') hasta: string) {
    return this.audiovisual.calendario(desde, hasta);
  }

  @Get('equipo')
  equipo() {
    return this.audiovisual.equipo();
  }

  @Post('actividades')
  async crearActividad(@Req() req: any, @Body() body: any) {
    return this.audiovisual.crearActividad(await this.audiovisual.usuario(req), body);
  }

  @Put('actividades/:id')
  async editarActividad(@Param('id', ParseIntPipe) id: number, @Req() req: any, @Body() body: any) {
    return this.audiovisual.editarActividad(id, await this.audiovisual.usuario(req), body);
  }

  @Delete('actividades/:id')
  async eliminarActividad(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.audiovisual.eliminarActividad(id, await this.audiovisual.usuario(req));
  }

  @Get('dias/:fecha')
  dia(@Param('fecha') fecha: string) {
    return this.audiovisual.dia(fecha);
  }

  @Put('dias/:fecha/observaciones')
  async guardarObservaciones(@Param('fecha') fecha: string, @Req() req: any, @Body() body: any) {
    return this.audiovisual.guardarObservaciones(fecha, await this.audiovisual.usuario(req), body);
  }

  @Post('dias/:fecha/pauta')
  async crearPunto(@Param('fecha') fecha: string, @Req() req: any, @Body() body: any) {
    return this.audiovisual.crearPunto(fecha, await this.audiovisual.usuario(req), body);
  }

  @Put('pauta/:id')
  editarPunto(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.audiovisual.editarPunto(id, body);
  }

  @Delete('pauta/:id')
  eliminarPunto(@Param('id', ParseIntPipe) id: number) {
    return this.audiovisual.eliminarPunto(id);
  }

  // Un archivo por petición: la pantalla sube de a uno y muestra el avance.
  @Post('dias/:fecha/archivos')
  @UseInterceptors(FileFieldsInterceptor([{ name: 'archivo', maxCount: 1 }, { name: 'miniatura', maxCount: 1 }], { limits: { fileSize: MAX_ARCHIVO_BYTES } }))
  async subirArchivo(@Param('fecha') fecha: string, @Req() req: any, @UploadedFiles() files: { archivo?: Express.Multer.File[]; miniatura?: Express.Multer.File[] }) {
    return this.audiovisual.subirArchivo(fecha, await this.audiovisual.usuario(req), files?.archivo?.[0], files?.miniatura?.[0]);
  }

  @Post('dias/:fecha/enlaces')
  async agregarEnlace(@Param('fecha') fecha: string, @Req() req: any, @Body() body: any) {
    return this.audiovisual.agregarEnlace(fecha, await this.audiovisual.usuario(req), body);
  }

  @Get('archivos/:id/url')
  urlArchivo(@Param('id', ParseIntPipe) id: number, @Query('ver') ver?: string) {
    return this.audiovisual.urlArchivo(id, ver === '1');
  }

  @Delete('archivos/:id')
  async eliminarArchivo(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.audiovisual.eliminarArchivo(id, await this.audiovisual.usuario(req));
  }
}
