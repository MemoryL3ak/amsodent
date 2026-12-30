import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Req,
  Query,
  ParseIntPipe,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ComunidadService } from './comunidad.service';
import { ComunidadMailingService, PORTADA_LISTA_MAX } from './comunidad-mailing.service';
import { RastreoService } from './rastreo.service';
import { CampanasFlujoService } from './campanas-flujo.service';
import { CampanasWhatsappService } from './campanas-whatsapp.service';
import { CampanasCorreoService } from './campanas-correo.service';
import { AuthGuard } from '../auth/auth.guard';
import { ModuloGuard } from '../auth/modulo.guard';
import { baseDesdePeticion } from './mailing-aperturas';

function extractIp(req: any): string {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.connection?.remoteAddress || req.socket?.remoteAddress || '';
}

/* (2026-11-17) Las rutas de administración exigen el módulo «Comunidad» (el
   administrador lo tiene siempre). Antes bastaba con estar autenticado y solo
   el menú las escondía; ahora la lista trae además a las personas de sorteos
   y eventos y las clínicas rastreadas. */
const Comunidad = ModuloGuard('comunidad', 'Comunidad Amsodent');
const correoDe = (req: any) => String(req?.user?.email || '').trim().toLowerCase() || null;

@Controller('comunidad')
export class ComunidadController {
  constructor(
    private comunidad: ComunidadService,
    private rastreo: RastreoService,
    private mailing: ComunidadMailingService,
    private campanas: CampanasFlujoService,
    private whatsapp: CampanasWhatsappService,
    private respuestasCorreo: CampanasCorreoService,
  ) {}

  // PÚBLICO (sin AuthGuard) — lo usa el portal /comunidad (destino del QR)
  @Post('registrar')
  registrar(@Body() body: any, @Req() req: any) {
    const ip = extractIp(req);
    const userAgent = String(req.headers?.['user-agent'] || '');
    return this.comunidad.registrar(body, ip, userAgent);
  }

  // ADMIN: URL pública del portal (para el QR del submódulo)
  @Get('portal')
  @UseGuards(AuthGuard, Comunidad)
  portal() {
    return this.comunidad.portalInfo();
  }

  // ADMIN: la comunidad completa (formulario del QR + sorteos + eventos + clínicas rastreadas), con su categoría
  @Get('registros')
  @UseGuards(AuthGuard, Comunidad)
  listar() {
    return this.comunidad.listar();
  }

  // ADMIN: guardar la categoría de una o más filas ({ refs, categoria })
  @Put('registros/categoria')
  @UseGuards(AuthGuard, Comunidad)
  categorizar(@Req() req: any, @Body() body: { refs?: string[]; categoria?: string }) {
    return this.comunidad.categorizar(body, correoDe(req));
  }

  // ADMIN: eliminar un registro
  @Delete('registros/:id')
  @UseGuards(AuthGuard, Comunidad)
  eliminar(@Param('id', ParseIntPipe) id: number) {
    return this.comunidad.eliminar(id);
  }

  // ADMIN: reenviar el correo de bienvenida
  @Post('registros/:id/reenviar')
  @UseGuards(AuthGuard, Comunidad)
  reenviar(@Param('id', ParseIntPipe) id: number) {
    return this.comunidad.reenviarBienvenida(id);
  }

  /* ── Rastreo de clínicas dentales en Google Maps (2026-11-17) ──
     Buscar y leer contactos no guardan nada; guardar es el paso real. */
  @Get('rastreo/estado')
  @UseGuards(AuthGuard, Comunidad)
  rastreoEstado() {
    return this.rastreo.estado();
  }

  @Post('rastreo/buscar')
  @UseGuards(AuthGuard, Comunidad)
  rastreoBuscar(@Body() body: { region?: string; comuna?: string }) {
    return this.rastreo.buscar(body);
  }

  @Post('rastreo/contactos')
  @UseGuards(AuthGuard, Comunidad)
  rastreoContactos(@Body() body: { sitios?: { place_id?: string; url?: string }[] }) {
    return this.rastreo.contactos(body);
  }

  @Post('rastreo/guardar')
  @UseGuards(AuthGuard, Comunidad)
  rastreoGuardar(@Req() req: any, @Body() body: any) {
    return this.rastreo.guardar(body, correoDe(req));
  }

  /* ── Mailing a la comunidad (2026-11-19) ──
     Simular no envía ni registra nada; la prueba va solo a quien redacta;
     enviar despacha en segundo plano y el avance se consulta en `envios`.
     Los tres aceptan una imagen opcional (campo `imagen`). */
  @Post('mailing/simular')
  @UseGuards(AuthGuard, Comunidad)
  @UseInterceptors(FileInterceptor('imagen'))
  mailingSimular(@Req() req: any, @Body() body: any, @UploadedFile() imagen?: Express.Multer.File) {
    return this.mailing.simular(body, imagen, baseDesdePeticion(req));
  }

  /* (2026-11-26) Plantillas de campaña: el catálogo (campos y miniatura de cada
     una) y la vista previa de lo que se va escribiendo. Ninguna de las dos lee
     la comunidad ni envía nada. */
  @Get('mailing/plantillas')
  @UseGuards(AuthGuard, Comunidad)
  mailingPlantillas() {
    return this.mailing.plantillas();
  }

  @Post('mailing/plantillas/vista-previa')
  @UseGuards(AuthGuard, Comunidad)
  mailingVistaPreviaPlantilla(@Body() body: any) {
    return this.mailing.vistaPreviaPlantilla(body);
  }

  /* (2026-12-29) Portada de los videos: buscarla por el link (no guarda nada) y
     guardar la que preparó la pantalla. */
  @Post('mailing/videos/portada')
  @UseGuards(AuthGuard, Comunidad)
  mailingPortadaVideo(@Body() body: any) {
    return this.mailing.portadaDeVideo(body);
  }

  @Post('mailing/videos/portada/subir')
  @UseGuards(AuthGuard, Comunidad)
  @UseInterceptors(FileInterceptor('imagen', { limits: { fileSize: PORTADA_LISTA_MAX } }))
  mailingSubirPortada(@UploadedFile() imagen?: Express.Multer.File) {
    return this.mailing.subirPortada(imagen);
  }

  @Post('mailing/prueba')
  @UseGuards(AuthGuard, Comunidad)
  @UseInterceptors(FileInterceptor('imagen'))
  mailingPrueba(@Req() req: any, @Body() body: any, @UploadedFile() imagen?: Express.Multer.File) {
    return this.mailing.prueba(body, imagen, correoDe(req));
  }

  @Post('mailing/enviar')
  @UseGuards(AuthGuard, Comunidad)
  @UseInterceptors(FileInterceptor('imagen'))
  mailingEnviar(@Req() req: any, @Body() body: any, @UploadedFile() imagen?: Express.Multer.File) {
    return this.mailing.enviar(body, imagen, correoDe(req), baseDesdePeticion(req));
  }

  @Get('mailing/envios')
  @UseGuards(AuthGuard, Comunidad)
  mailingEnvios() {
    return this.mailing.envios();
  }

  @Get('mailing/envios/:id')
  @UseGuards(AuthGuard, Comunidad)
  mailingEnvio(@Param('id', ParseIntPipe) id: number) {
    return this.mailing.envio(id);
  }

  @Get('mailing/bajas')
  @UseGuards(AuthGuard, Comunidad)
  mailingBajas() {
    return this.mailing.bajas();
  }

  @Post('mailing/bajas')
  @UseGuards(AuthGuard, Comunidad)
  mailingDarDeBaja(@Req() req: any, @Body() body: { correo?: string }) {
    return this.mailing.darDeBaja(String(body?.correo || ''), correoDe(req));
  }

  @Post('mailing/bajas/reactivar')
  @UseGuards(AuthGuard, Comunidad)
  mailingReactivar(@Body() body: { correo?: string }) {
    return this.mailing.reactivar(String(body?.correo || ''));
  }

  /* ── Flujo de campaña: Mailing → WhatsApp → Llamada (2026-12-03) ──
     Seguimiento por contacto sobre un mailing ya enviado. Leer una campaña
     aplica el avance automático (quien venció su plazo pasa al paso
     siguiente); `avanzar` lo fuerza sin esperar a que alguien la abra. Estas
     rutas solo registran las gestiones del equipo; el envío automático del
     WhatsApp va más abajo (campanas-whatsapp.service.ts). */
  @Get('campanas')
  @UseGuards(AuthGuard, Comunidad)
  campanasListar() {
    return this.campanas.listar();
  }

  @Post('campanas')
  @UseGuards(AuthGuard, Comunidad)
  campanasCrear(@Req() req: any, @Body() body: any) {
    return this.campanas.crear(body, correoDe(req));
  }

  @Get('campanas/:id')
  @UseGuards(AuthGuard, Comunidad)
  campanasDetalle(@Param('id', ParseIntPipe) id: number) {
    return this.campanas.detalle(id);
  }

  @Put('campanas/:id')
  @UseGuards(AuthGuard, Comunidad)
  campanasActualizar(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.campanas.actualizar(id, body);
  }

  @Post('campanas/:id/avanzar')
  @UseGuards(AuthGuard, Comunidad)
  campanasAvanzar(@Param('id', ParseIntPipe) id: number) {
    return this.campanas.detalle(id);
  }

  // (2026-12-10) Lee ya el buzón de contacto@ (y el de quien envió el mailing) y
  // marca «Respondió» a quien contestó el correo. Cuenta qué buzones pudo leer.
  @Post('campanas/:id/revisar-respuestas')
  @UseGuards(AuthGuard, Comunidad)
  campanasRevisarRespuestas(@Param('id', ParseIntPipe) id: number) {
    return this.respuestasCorreo.revisar({ campanaId: id });
  }

  // { ids: [], accion, resultado?, nota?, telefono? } — una fila o varias marcadas.
  @Post('campanas/:id/contactos/accion')
  @UseGuards(AuthGuard, Comunidad)
  campanasAccion(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.campanas.accion(id, body, correoDe(req));
  }

  @Delete('campanas/:id')
  @UseGuards(AuthGuard, Comunidad)
  campanasEliminar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.campanas.eliminar(id, correoDe(req));
  }

  /* ── Fin del ciclo: asignar a ejecutivo (2026-12-17) ──
     Asignar se hace con `contactos/accion` (accion «asignar», ejecutivo = su
     correo). Aquí: a quién se puede asignar, lo asignado (todo, para quien
     lleva Comunidad) y lo que ve cada ejecutivo: SOLO lo suyo, con cualquier
     sesión del equipo, porque un vendedor no tiene el módulo Comunidad. */
  @Get('campanas-ejecutivos')
  @UseGuards(AuthGuard, Comunidad)
  campanasEjecutivos() {
    return this.campanas.ejecutivos();
  }

  @Get('campanas-asignados')
  @UseGuards(AuthGuard, Comunidad)
  campanasAsignados() {
    return this.campanas.asignados(null);
  }

  @Get('campanas-asignados/mios')
  @UseGuards(AuthGuard)
  campanasAsignadosMios(@Req() req: any) {
    return this.campanas.asignados(correoDe(req) || '');
  }

  // { seguimiento: contactado | cotizo | compro | descartado, nota? } — solo sobre un contacto asignado a quien llama.
  @Post('campanas-asignados/:contactoId/seguimiento')
  @UseGuards(AuthGuard)
  campanasSeguimiento(@Req() req: any, @Param('contactoId', ParseIntPipe) contactoId: number, @Body() body: any) {
    return this.campanas.seguimientoPropio(contactoId, body, correoDe(req));
  }

  /* ── WhatsApp automático del flujo (2026-12-03) ──
     Número aparte conectado por Green API (WHATSAPP_CAMPANAS_*). Encolar o
     activar el envío automático tiene su «Simular» al lado; el envío real lo
     hace el proceso de fondo, de a uno y con pausas. */
  @Get('campanas-whatsapp/estado')
  @UseGuards(AuthGuard, Comunidad)
  campanasWhatsappEstado() {
    return this.whatsapp.estado();
  }

  // { ids?: number[] } — con ids, los marcados; sin ids, lo que haría el envío automático.
  @Post('campanas/:id/whatsapp/simular')
  @UseGuards(AuthGuard, Comunidad)
  campanasWhatsappSimular(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.whatsapp.simular(id, body);
  }

  @Post('campanas/:id/whatsapp/encolar')
  @UseGuards(AuthGuard, Comunidad)
  campanasWhatsappEncolar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.whatsapp.encolar(id, body, correoDe(req));
  }

  @Post('campanas/:id/whatsapp/quitar-cola')
  @UseGuards(AuthGuard, Comunidad)
  campanasWhatsappQuitar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.whatsapp.quitarDeCola(id, body, correoDe(req));
  }

  // { activo: boolean }
  @Post('campanas/:id/whatsapp/automatico')
  @UseGuards(AuthGuard, Comunidad)
  campanasWhatsappAutomatico(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.whatsapp.automatico(id, body, correoDe(req));
  }

  // PÚBLICO — webhook de Green API de la instancia de campañas. La URL lleva
  // WHATSAPP_CAMPANAS_WEBHOOK_SECRET. Responde 200 aunque algo falle de
  // nuestro lado: un error haría que Green API reintente en bucle.
  @Post('campanas-whatsapp/entrante/:secreto')
  async campanasWhatsappEntrante(@Param('secreto') secreto: string, @Body() body: any) {
    this.whatsapp.validarSecreto(secreto);
    try {
      return await this.whatsapp.entrante(body);
    } catch (e: any) {
      return { ok: false, motivo: String(e?.message || e).slice(0, 200) };
    }
  }

  // PÚBLICO — el enlace «date de baja» de los correos. El correo viaja firmado:
  // consultar solo lo muestra (enmascarado); la baja exige el botón (POST), así
  // los filtros de correo que abren los enlaces no dan de baja a nadie.
  @Get('baja')
  bajaConsultar(@Query('c') c?: string, @Query('f') f?: string) {
    return this.mailing.consultarBaja(c, f);
  }

  @Post('baja')
  bajaConfirmar(@Body() body: { c?: string; f?: string }) {
    return this.mailing.confirmarBaja(body?.c, body?.f);
  }
}
