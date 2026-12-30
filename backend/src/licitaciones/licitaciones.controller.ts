import {
  Controller, Get, Post, Put, Delete,
  Body, Param, Query, ParseIntPipe, UseGuards, Req,
  UseInterceptors, UploadedFile, ForbiddenException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { LicitacionesService } from './licitaciones.service';
import { AuthGuard } from '../auth/auth.guard';
import { AdminGuard } from '../auth/admin.guard';
import { CobranzaGuard } from '../auth/cobranza.guard';
import { DevolucionesService } from './devoluciones.service';
import { MpOrdenesService } from './mp-ordenes.service';

@Controller('licitaciones')
@UseGuards(AuthGuard)
export class LicitacionesController {
  constructor(
    private licitacionesService: LicitacionesService,
    private devoluciones: DevolucionesService,
    private mpOrdenes: MpOrdenesService,
  ) {}

  @Get()
  findAll(@Query() filters: any) {
    return this.licitacionesService.findAll(filters);
  }

  @Get('with-fields')
  findAllWithFields(@Query('fields') fields: string, @Query('estado') estado?: string) {
    return this.licitacionesService.findAllWithFields(fields || '*', estado || null);
  }

  // Próximo correlativo (max(id) + 1). Aproximado: si otra persona inserta entre
  // el preview y el guardado, el id real puede diferir. El frontend lo confirma
  // tras el INSERT.
  @Get('next-id')
  nextId() {
    return this.licitacionesService.getNextId();
  }

  // Estado de bloqueo por mora de un cliente (para pre-check al cotizar).
  @Get('cliente-mora')
  clienteMora(@Query('rut') rut: string, @Query('tipo') tipo?: string) {
    return this.licitacionesService.estadoBloqueoCliente(rut, tipo);
  }

  // Mora por lote de ruts (para la lista de clientes).
  @Post('clientes-mora')
  clientesMora(@Body() body: { ruts: string[] }) {
    return this.licitacionesService.moraPorRuts(body?.ruts || []);
  }

  /* ── Licitaciones disponibles (listado para tomar/cargar) ── */
  @Get('disponibles')
  listarDisponibles() {
    return this.licitacionesService.listarDisponibles();
  }

  @Post('disponibles/bulk')
  bulkDisponibles(@Body() body: { rows: any[]; origen?: string }, @Req() req: any) {
    const email = (req?.user?.email || '').toLowerCase();
    // 'exploracion' = toma directa en el Explorador MP (no aparece en el
    // Listado); cualquier otro valor cae al Listado de siempre.
    const origen = body?.origen === 'exploracion' ? 'exploracion' : 'listado';
    return this.licitacionesService.bulkDisponibles(body?.rows || [], email, origen);
  }

  // Revisa contra Mercado Público si nuestro RUT ya figura entre los oferentes.
  // Se llama por tandas desde la pantalla, que muestra el avance.
  // (2026-10-21) Encola la verificación; el robot consulta Mercado Público.
  @Post('disponibles/verificar-postulacion')
  verificarPostulaciones(@Req() req: any, @Body() body: any) {
    return this.licitacionesService.encolarVerificacionPostulaciones(body || {}, (req?.user?.email || '').toLowerCase() || null);
  }

  @Put('disponibles/:dispId/cargar')
  marcarDisponibleCargada(@Param('dispId', ParseIntPipe) dispId: number, @Req() req: any) {
    const email = (req?.user?.email || '').toLowerCase();
    return this.licitacionesService.marcarDisponibleCargada(dispId, email);
  }

  @Put('disponibles/:dispId/descargar')
  desmarcarDisponible(@Param('dispId', ParseIntPipe) dispId: number) {
    return this.licitacionesService.desmarcarDisponible(dispId);
  }

  // Vaciar el listado completo es destructivo: solo admin (auditoría 2026-09-04).
  @Delete('disponibles/todas')
  @UseGuards(AdminGuard)
  eliminarTodasDisponibles() {
    return this.licitacionesService.eliminarTodasDisponibles();
  }

  @Put('disponibles/:dispId/tomar')
  tomarDisponible(
    @Param('dispId', ParseIntPipe) dispId: number,
    @Body() body: { tomar: boolean },
    @Req() req: any,
  ) {
    const email = (req?.user?.email || '').toLowerCase();
    return this.licitacionesService.tomarDisponible(dispId, email, !!body?.tomar);
  }

  @Put('disponibles/:dispId/no-aplica')
  noAplicaDisponible(
    @Param('dispId', ParseIntPipe) dispId: number,
    @Body() body: { noAplica: boolean },
    @Req() req: any,
  ) {
    const email = (req?.user?.email || '').toLowerCase();
    return this.licitacionesService.noAplicaDisponible(dispId, email, !!body?.noAplica);
  }

  @Delete('disponibles/:dispId')
  eliminarDisponible(@Param('dispId', ParseIntPipe) dispId: number) {
    return this.licitacionesService.eliminarDisponible(dispId);
  }

  // Buscador de procesos en Mercado Público (sección Explorar). Debe ir ANTES
  // de 'mercado-publico/:codigo' para que "buscar" no se tome como código.
  //
  // Restringido: la búsqueda completa son ~90 consultas contra la API (~4 min
  // y cuota compartida con la sincronización del Análisis). Para el resto del
  // equipo el resultado se genera solo (08:00 y 15:00) y se lee de
  // 'mercado-publico/exploracion'.
  @Get('mercado-publico/buscar')
  mercadoPublicoBuscar(@Query() query: any, @Req() req: any) {
    const email = (req?.user?.email || '').toLowerCase();
    if (!LicitacionesService.exploradoresMp().includes(email)) {
      throw new ForbiddenException(
        'La búsqueda manual está restringida: consume la cuota diaria de la API. El listado se actualiza solo a las 08:00 y 15:00.',
      );
    }
    return this.licitacionesService.mercadoPublicoBuscar(query || {});
  }

  // Última exploración automática guardada. Para todo el equipo: leerla no
  // consulta la API. Devuelve además si quien pregunta puede buscar a mano.
  @Get('mercado-publico/exploracion')
  async exploracionMp(@Req() req: any) {
    const email = (req?.user?.email || '').toLowerCase();
    const guardada = await this.licitacionesService.exploracionGuardada();
    return {
      ...(guardada || { items: null }),
      puede_buscar: LicitacionesService.exploradoresMp().includes(email),
    };
  }

  /* Análisis global de productos MP (adjudicadas de todo el mercado, hayamos
     postulado o no). Va antes de 'mercado-publico/:codigo'. */
  @Get('mercado-publico/analisis-productos')
  analisisProductosGlobal(@Req() req: any) {
    return this.licitacionesService.analisisProductosGlobalGuardado((req?.user?.email || '').toLowerCase());
  }

  @Post('mercado-publico/analisis-productos')
  refrescarAnalisisProductosGlobal(@Req() req: any) {
    return this.licitacionesService.iniciarAnalisisProductosGlobal((req?.user?.email || '').toLowerCase());
  }

  /* (2026-09-16, punto 26) Estado real de nuestras cotizaciones en Mercado
     Público. El diagnóstico solo mira; aplicar el cambio de estado es una
     llamada aparte y explícita. */
  // (2026-10-21) Encola el diagnóstico; el robot consulta y la pantalla lee el lote.
  @Post('mercado-publico/diagnostico-estados')
  diagnosticoMpCotizaciones(@Req() req: any, @Body() body: { ids?: number[]; limite?: number }) {
    return this.licitacionesService.encolarDiagnosticoEstados(body, (req?.user?.email || '').toLowerCase() || null);
  }

  @Post('mercado-publico/aplicar-estados')
  aplicarEstadoMp(@Req() req: any, @Body() body: { cambios: Array<{ id: number; estado: string }> }) {
    return this.licitacionesService.aplicarEstadoMp(body, (req?.user?.email || '').toLowerCase());
  }

  /* (2026-10-15) Barrido de las órdenes de compra emitidas a Amsodent en
     Mercado Público (API v1, la que sí responde): adjudica la cotización de
     cada OC sin depender de la ficha de la Compra Ágil. El cron lo corre en
     cada pasada; esto es para lanzarlo a mano. `simular: true` solo muestra
     el plan, sin cambiar nada. */
  @Post('mercado-publico/ordenes/barrer')
  @UseGuards(AdminGuard)
  barrerOrdenesMp(@Body() body: { dias?: number; simular?: boolean }) {
    return this.mpOrdenes.barrer({ dias: body?.dias, simular: body?.simular === true });
  }

  /* (2026-09-16, punto 22) Historial de precios de CUALQUIER producto que
     hayamos cotizado alguna vez, para validar un precio antes de ofertarlo. */
  @Get('productos/historial-precios')
  historialPreciosProducto(@Query('q') q: string, @Query('sku') sku?: string) {
    return this.licitacionesService.historialPreciosProducto(q, { sku });
  }

  /* (2026-11-12) Con qué precio se ha adjudicado un producto en Mercado
     Público (por nuestras cotizaciones públicas y sus fichas guardadas). Lo
     abre cada línea de Crear/Detalle de cotización: para todo el que cotiza,
     sin costos. */
  @Get('productos/precios-adjudicados')
  preciosAdjudicadosProducto(@Query('sku') sku?: string, @Query('producto') producto?: string) {
    return this.licitacionesService.preciosAdjudicadosProducto({ sku, producto });
  }

  /* (2026-11-05) Análisis histórico: todos los productos cotizados, uno por
     fila, con sus veces, unidades y precios (lo agrega la base). */
  @Get('productos/cotizados')
  productosCotizados(@Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('tipo') tipo?: string, @Query('q') q?: string) {
    return this.licitacionesService.productosCotizados({ desde, hasta, tipo, q });
  }

  /* Catálogo de palabras clave y búsquedas guardadas del explorador. Van antes
     de 'mercado-publico/:codigo' por la misma razón que 'buscar'. */
  @Get('mercado-publico/keywords')
  listarKeywordsMp() {
    return this.licitacionesService.listarKeywordsMp();
  }

  @Post('mercado-publico/keywords')
  crearKeywordMp(@Body() body: any, @Req() req: any) {
    return this.licitacionesService.crearKeywordMp(body?.texto, (req?.user?.email || '').toLowerCase());
  }

  @Delete('mercado-publico/keywords/:id')
  eliminarKeywordMp(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.eliminarKeywordMp(id);
  }

  @Post('mercado-publico/busquedas')
  guardarBusquedaMp(@Body() body: any, @Req() req: any) {
    return this.licitacionesService.guardarBusquedaMp(
      body?.nombre, body?.keywords, (req?.user?.email || '').toLowerCase(),
    );
  }

  @Delete('mercado-publico/busquedas/:id')
  eliminarBusquedaMp(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.eliminarBusquedaMp(id);
  }

  // Ficha en vivo desde Mercado Público (proxy: el ticket vive solo en el
  // backend). Debe declararse ANTES de @Get(':id').
  // (2026-10-21) Sirve la copia guardada (hasta 6 h) y consulta la API solo
  // si falta, está vieja o viene ?refrescar=1.
  @Get('mercado-publico/:codigo')
  mercadoPublicoDetalle(@Param('codigo') codigo: string, @Query('refrescar') refrescar?: string) {
    return this.licitacionesService.mercadoPublicoDetalle(codigo, { refrescar: refrescar === '1' || refrescar === 'true' });
  }

  // (2026-10-07) Guías de despacho del usuario que no tienen N° de
  // seguimiento: las muestra un aviso que insiste hasta completarlas.
  // Debe declararse ANTES de @Get(':id').
  @Get('guias/sin-seguimiento')
  guiasSinSeguimiento(@Req() req: any) {
    return this.licitacionesService.guiasSinSeguimiento(String(req?.user?.email || ''));
  }

  @Get(':id/hijas')
  getHijas(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.getHijas(id);
  }

  // Timeline de la cotización: compone en un solo listado todos los hitos
  // registrados (creación, adjudicación, documentos, pagos, actividades de
  // bitácora y gestiones de cobranza).
  // (2026-10-27) A los admin también les devuelve quién hizo qué (acciones).
  @Get(':id/historial')
  getHistorial(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.licitacionesService.getHistorial(id, { id: req?.user?.id, email: req?.user?.email });
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.findOne(id);
  }

  @Post()
  create(@Body() body: any) {
    return this.licitacionesService.create(body);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Req() req: any) {
    const aprobadorEmail = (req?.user?.email || '').toLowerCase();
    return this.licitacionesService.update(id, body, aprobadorEmail);
  }

  // Borrado duro de la cotización y sus documentos: solo admin (auditoría
  // 2026-09-04; el botón del listado ya era solo-admin, esto lo hace real).
  @Delete(':id')
  @UseGuards(AdminGuard)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.remove(id);
  }

  /* (2026-12-30) «Avisar al cliente»: a quién le llegaría y el envío. Guardar la
     cotización ya no le avisa solo. */
  @Get(':id/aviso-cliente')
  avisoCliente(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.avisoCliente(id);
  }

  @Post(':id/aviso-cliente')
  avisarCliente(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Req() req: any) {
    return this.licitacionesService.avisarCliente(id, body?.mensaje, String(req?.user?.email || '').toLowerCase() || undefined);
  }

  // Avisa a los admin que la cotización quedó "Pendiente Aprobación Peso"
  // (productos sin peso registrado). Lo llama el frontend tras guardar.
  @Post(':id/notificar-peso')
  notificarPeso(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.licitacionesService.notificarAprobacionPeso(id, String(req?.user?.email || '').toLowerCase() || undefined);
  }

  // Items
  @Get(':id/items')
  getItems(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.getItems(id);
  }

  @Post(':id/items')
  insertItems(@Param('id', ParseIntPipe) id: number, @Body() body: { items: any[] }) {
    const items = body.items.map((it) => ({ ...it, licitacion_id: id }));
    return this.licitacionesService.insertItems(items);
  }

  @Put(':id/items')
  upsertItems(@Body() body: { items: any[] }) {
    return this.licitacionesService.upsertItems(body.items);
  }

  @Post('items/filter')
  getItemsByFilter(@Body() body: { licitacion_ids: number[]; fields?: string }) {
    return this.licitacionesService.getItemsByFilter(body.licitacion_ids, body.fields);
  }

  @Put('items/:itemId')
  updateItem(@Param('itemId', ParseIntPipe) itemId: number, @Body() body: any) {
    return this.licitacionesService.updateItem(itemId, body);
  }

  @Delete('items/:itemId')
  deleteItem(@Param('itemId', ParseIntPipe) itemId: number) {
    return this.licitacionesService.deleteItem(itemId);
  }

  // Documentos
  @Get(':id/documentos')
  getDocumentos(@Param('id', ParseIntPipe) id: number) {
    return this.licitacionesService.getDocumentos(id);
  }

  @Post('documentos/filter')
  getDocumentosByFilter(@Body() body: { filter: Record<string, any>; fields?: string }) {
    return this.licitacionesService.getDocumentosByFilter(body.filter, body.fields);
  }

  @Post('documentos')
  createDocumento(@Body() body: any, @Req() req: any) {
    // Quién lo carga: la factura de entidad pública avisa a esa persona, no al vendedor.
    return this.licitacionesService.createDocumento(body, { usuarioEmail: String(req?.user?.email || '').toLowerCase() || null });
  }

  @Put('documentos/:docId')
  updateDocumento(@Param('docId', ParseIntPipe) docId: number, @Body() body: any, @Req() req: any) {
    // El correo va aparte del body: la observación del documento deja
    // histórico con autor y no puede depender de lo que mande el cliente.
    return this.licitacionesService.updateDocumento(docId, body, (req?.user?.email || '').toLowerCase());
  }

  // (2026-11-19) Comentario interno del documento: solo plataforma, no va a Bsale.
  @Put('documentos/:docId/comentario')
  comentarDocumento(@Param('docId', ParseIntPipe) docId: number, @Body() body: { comentario?: string }, @Req() req: any) {
    return this.licitacionesService.comentarDocumento(docId, body?.comentario, String(req?.user?.email || '').toLowerCase());
  }

  @Get('documentos/:docId/observaciones')
  observacionesDocumento(@Param('docId', ParseIntPipe) docId: number) {
    return this.licitacionesService.observacionesDocumento(docId);
  }

  @Delete('documentos/:docId')
  deleteDocumento(@Param('docId', ParseIntPipe) docId: number, @Req() req: any) {
    // Quién lo elimina queda en el historial de acciones de la cotización.
    return this.licitacionesService.deleteDocumento(docId, String(req?.user?.email || '').toLowerCase() || undefined);
  }

  // ── Dinero de las notas de crédito (2026-10-08): devolución al cliente o
  // saldo a favor. Lo registra quien cobra (admin, contabilidad, jefatura de
  // ventas especial), desde Trazabilidad → Facturas.
  @Get('devoluciones/nota/:ncId')
  @UseGuards(CobranzaGuard)
  cuentaNotaCredito(@Param('ncId', ParseIntPipe) ncId: number) {
    return this.devoluciones.candidatasSaldoFavor(ncId);
  }

  @Post('devoluciones')
  @UseGuards(CobranzaGuard)
  registrarDevolucion(@Req() req: any, @Body() body: any) {
    return this.devoluciones.registrarDevolucion({ id: String(req?.user?.id || ''), email: String(req?.user?.email || '').trim().toLowerCase() }, body);
  }

  @Post('devoluciones/saldo-favor')
  @UseGuards(CobranzaGuard)
  usarSaldoFavor(@Req() req: any, @Body() body: any) {
    return this.devoluciones.usarSaldoFavor({ id: String(req?.user?.id || ''), email: String(req?.user?.email || '').trim().toLowerCase() }, body);
  }

  // Storage
  @Post('storage/upload')
  @UseInterceptors(FileInterceptor('file'))
  uploadDocFile(
    @UploadedFile() file: Express.Multer.File,
    @Query('bucket') bucket: string,
    @Query('path') path: string,
  ) {
    return this.licitacionesService.uploadDocFile(bucket, path, file.buffer, file.mimetype);
  }

  @Get('storage/signed-url')
  getSignedUrl(@Query('bucket') bucket: string, @Query('path') path: string) {
    return this.licitacionesService.getSignedUrl(bucket, path);
  }

  @Delete('storage/file')
  removeFile(@Query('bucket') bucket: string, @Query('path') path: string) {
    return this.licitacionesService.removeFile(bucket, path);
  }
}
