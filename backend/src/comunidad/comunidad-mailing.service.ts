import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service';
import { MailingsService, remitenteCampanas } from '../mailings/mailings.service';
import { LOGO_AMSODENT_URL, APP_PUBLICA_URL } from '../correos/logo';
import { ComunidadService } from './comunidad.service';
import {
  CATEGORIA_EXTRA, CID_IMAGEN, MAX_CORREOS_EXTRA, MAX_DESTINATARIOS, elegirDestinatarios, enlaceBaja, estadoDeEnvio, htmlMailing, leerCorreosExtra, leerEnlaceBaja,
  sumarCorreosExtra, validarContenido,
} from './comunidad-mailing';
import { CAMPOS_PRODUCTO, MAX_PRODUCTOS, catalogoPlantillas, htmlPlantilla, nombreDePlantilla, plantillaUsaNombre, validarPlantilla } from './mailing-plantillas';
import { buscarPortada, tipoDeImagen } from './portadas-video';

/* ── Mailing a la Comunidad Amsodent (2026-11-19) ────────────────────────────
   Ver comunidad-mailing.ts (la lógica). Este servicio pone la base de datos y
   el correo:
     · simular  → a cuántos llega, a quiénes no y por qué, y la vista previa.
                  No envía ni registra nada.
     · prueba   → el mismo correo, solo a quien lo está redactando.
     · enviar   → registra el envío y lo despacha en segundo plano, uno por
                  persona; el avance se consulta en `envios`.
     · bajas    → quien pincha «date de baja» deja de recibir los mailings.
   La tabla `comunidad_bajas` y el origen del envío vienen de la migración
   20261119_comunidad_mailing.sql. Sin ella el mailing funciona igual, pero el
   pie del correo pide responder «BAJA» (no hay enlace) y no hay historial.

   (2026-11-26) Dos agregados:
     · plantillas de campaña → el cuerpo puede salir de una plantilla
       (mailing-plantillas.ts) en vez del mensaje libre; el mismo camino
       simular → prueba → enviar sirve para las dos formas.
     · aperturas → cada correo lleva su píxel; el seguimiento muestra quién
       abrió, cuándo y cuántas veces, y quien envió recibe un aviso en la
       campana (mailing-aperturas.ts). El contador y la última apertura vienen
       de 20261126_mailing_aperturas.sql; sin ella se ve solo la primera. */

const FALTA_MIGRACION_APERTURAS = 'Falta aplicar la migración 20261126_mailing_aperturas.sql en Supabase: se ve quién abrió cada correo y cuándo, pero no cuántas veces ni la última apertura.';
const SIN_DIRECCION_PUBLICA = 'Este servidor no tiene una dirección pública (variable PUBLIC_API_URL): el correo sale igual, pero no se va a saber quién lo abrió.';
const FALTA_MIGRACION ='Falta aplicar la migración 20261119_comunidad_mailing.sql en Supabase: sin ella no hay enlace para darse de baja ni historial de los envíos de Comunidad.';
const noExiste = (e: any) => /^(42P01|42703|PGRST204|PGRST205)$/.test(String(e?.code || '')) || /does not exist|schema cache|could not find/i.test(String(e?.message || ''));
const IMAGEN_MAX = 4 * 1024 * 1024;
const AVISO_TOPE_DIARIO = 450;
/** Bucket público con las imágenes de los correos (20261229_mailing_portadas.sql). */
const BUCKET_MAILING = 'mailing';
export const PORTADA_LISTA_MAX = 2 * 1024 * 1024;

type Imagen = { buffer: Buffer; mimetype: string; originalname?: string } | null | undefined;

@Injectable()
export class ComunidadMailingService {
  private readonly logger = new Logger(ComunidadMailingService.name);

  constructor(
    private supabase: SupabaseService,
    private mailings: MailingsService,
    private comunidad: ComunidadService,
  ) {}

  private get db() {
    return this.supabase.getClient();
  }

  private secreto(): string {
    return String(process.env.COMUNIDAD_BAJA_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'amsodent');
  }

  /** Correos dados de baja. `listo: false` = falta la migración (nadie está de baja). */
  private async leerBajas(): Promise<{ listo: boolean; bajas: { correo: string; created_at: string; origen: string | null }[] }> {
    const bajas: any[] = [];
    for (let desde = 0; desde < 50000; desde += 1000) {
      const { data, error } = await this.db.from('comunidad_bajas').select('correo, created_at, origen').order('created_at', { ascending: false }).range(desde, desde + 999);
      if (error) {
        if (!noExiste(error)) this.logger.warn(`Comunidad: no se leyeron las bajas: ${error.message}`);
        return { listo: false, bajas: [] };
      }
      bajas.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return { listo: true, bajas };
  }

  private refsDe(body: any): string[] | null {
    if (body?.todos === true || body?.todos === 'true') return null;
    let refs = body?.refs;
    if (typeof refs === 'string') {
      try { refs = JSON.parse(refs); } catch { refs = []; }
    }
    const lista = [...new Set((Array.isArray(refs) ? refs : []).map((r) => String(r)))].slice(0, 20000);
    if (!lista.length) throw new BadRequestException('Elige a quién va el correo.');
    return lista;
  }

  private validarImagen(imagen: Imagen): string | null {
    if (!imagen) return null;
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(String(imagen.mimetype || ''))) return 'La imagen debe ser PNG, JPG, GIF o WEBP.';
    if (!imagen.buffer?.length || imagen.buffer.length > IMAGEN_MAX) return 'La imagen pesa más de 4 MB: achícala antes de adjuntarla.';
    return null;
  }

  /* Todo lo que simular, la prueba y el envío comparten: a quiénes, qué y cómo se ve. */
  private async preparar(body: any, imagen: Imagen, baseApi?: string | null) {
    // Con plantilla de campaña el cuerpo lo arma la plantilla; sin ella, el mensaje libre de siempre.
    const clavePlantilla = String(body?.plantilla || '').trim();
    const plantilla = clavePlantilla ? validarPlantilla(clavePlantilla, body?.plantilla_datos) : null;
    const { contenido, problemas } = validarContenido({ ...body, con_imagen: !!imagen || body?.con_imagen }, { conPlantilla: !!plantilla });
    // (2026-12-08) «Correos personalizados» (casilla del mailing; sin el campo,
    // como siempre: personalizado). Personalizado y sin {nombre} en el mensaje
    // libre → se agrega el saludo; sin personalizar → {nombre} queda vacío.
    const personalizado = !(body?.personalizado === false || body?.personalizado === 'false');
    if (personalizado && !plantilla && contenido.mensaje && !/\{\s*nombre\s*\}/i.test(contenido.mensaje)) {
      contenido.mensaje = `Hola {nombre}:\n\n${contenido.mensaje}`;
    }
    if (plantilla) problemas.push(...plantilla.problemas);
    const errImagen = this.validarImagen(imagen);
    if (errImagen) problemas.push(errImagen);
    // (2026-12-08) Correos escritos a mano: se suman a la lista elegida, o van
    // solos («Solo los correos que escribo»: no se toma ninguna fila).
    const extras = leerCorreosExtra(body?.correos_extra);
    const soloExtras = body?.solo_extras === true || body?.solo_extras === 'true';
    if (extras.invalidos.length) problemas.push(`Revisa estos correos agregados, no son válidos: ${extras.invalidos.slice(0, 8).join(', ')}${extras.invalidos.length > 8 ? '…' : ''}.`);
    if (extras.destinatarios.length > MAX_CORREOS_EXTRA) problemas.push(`Se pueden agregar hasta ${MAX_CORREOS_EXTRA} correos a mano; para más, súmalos a la comunidad.`);
    if (soloExtras && !extras.destinatarios.length && !extras.invalidos.length) problemas.push('Escribe al menos un correo en «Correos agregados».');
    const [filas, bajas] = await Promise.all([soloExtras ? Promise.resolve([]) : this.comunidad.listar(), this.leerBajas()]);
    const deLista = soloExtras
      ? { destinatarios: [], excluidos: { sin_correo: 0, correo_invalido: 0, repetidos: 0, de_baja: 0, no_encontradas: 0 }, filas: 0, por_categoria: [] }
      : elegirDestinatarios(filas as any[], this.refsDe(body), bajas.bajas.map((b) => b.correo));
    const { seleccion, agregados } = sumarCorreosExtra(deLista, extras.destinatarios.slice(0, MAX_CORREOS_EXTRA), bajas.bajas.map((b) => b.correo));
    if (seleccion.destinatarios.length > MAX_DESTINATARIOS) problemas.push(`Son más de ${MAX_DESTINATARIOS.toLocaleString('es-CL')} destinatarios: divide el envío por categoría.`);
    const avisos: string[] = [];
    if (!bajas.listo) avisos.push(FALTA_MIGRACION);
    if (!this.mailings.smtpConfigurado()) avisos.push('El servidor no tiene configurado el correo de envío (SMTP_USER / SMTP_PASS): el mailing no puede salir desde aquí.');
    if (seleccion.destinatarios.length > AVISO_TOPE_DIARIO) avisos.push(`Son ${seleccion.destinatarios.length.toLocaleString('es-CL')} correos: Gmail limita los envíos diarios de la cuenta (500 en una cuenta común, 2.000 en Workspace). Si el tope se alcanza, los que falten quedan como fallidos.`);
    const aperturas = this.mailings.aperturasRastreables(baseApi);
    if (!aperturas) avisos.push(SIN_DIRECCION_PUBLICA);
    if (personalizado && (plantilla ? plantillaUsaNombre(plantilla.datos) : /\{\s*nombre\s*\}/i.test(contenido.mensaje))) {
      const sinNombre = seleccion.destinatarios.filter((d) => !d.nombre).length;
      if (sinNombre) avisos.push(`${sinNombre} destinatario(s) no tienen nombre: su saludo sale sin él.`);
    }
    const htmlDe = (d: { correo: string; nombre: string }) => {
      const marco = { logoUrl: LOGO_AMSODENT_URL, urlBaja: bajas.listo ? enlaceBaja(APP_PUBLICA_URL, d.correo, this.secreto()) : null };
      return plantilla?.clave
        ? htmlPlantilla(plantilla.clave, plantilla.datos, personalizado ? d : { ...d, nombre: '' }, { ...marco, conImagen: contenido.con_imagen, imagenUrl: contenido.imagen_url })
        : htmlMailing(contenido, personalizado ? d : { ...d, nombre: '' }, marco);
    };
    return { contenido, problemas, avisos, seleccion, bajas, htmlDe, plantilla: plantilla?.clave || null, aperturas, personalizado, agregados, soloExtras };
  }

  /* ── Plantillas de campaña (2026-11-26) ── */
  /** El catálogo: cada plantilla con sus campos, con qué parte el formulario y su miniatura. */
  plantillas() {
    return {
      plantillas: catalogoPlantillas({ appUrl: APP_PUBLICA_URL, logoUrl: LOGO_AMSODENT_URL }),
      campos_producto: CAMPOS_PRODUCTO.map((c) => ({ clave: c.clave, etiqueta: c.etiqueta, tipo: c.tipo, obligatorio: !!c.obligatorio, max: c.max || null, corto: !!c.corto, ejemplo: String(c.ejemplo ?? '') })),
      max_productos: MAX_PRODUCTOS,
      cid_imagen: CID_IMAGEN,
    };
  }

  /**
   * Cómo queda la plantilla con lo escrito hasta ahora. No lee la comunidad ni
   * envía nada: es para ver el correo mientras se llena el formulario (saludo
   * de ejemplo «Ana»; lo que falta no se dibuja y se lista en `problemas`).
   */
  vistaPreviaPlantilla(body: any) {
    const v = validarPlantilla(body?.plantilla, body?.plantilla_datos ?? body?.datos);
    if (!v.clave) throw new BadRequestException(v.problemas[0]);
    const conImagen = body?.con_imagen === true || body?.con_imagen === 'true';
    return {
      plantilla: v.clave,
      problemas: v.problemas,
      cid_imagen: CID_IMAGEN,
      html: htmlPlantilla(v.clave, v.datos, { nombre: 'Ana' }, { logoUrl: LOGO_AMSODENT_URL, urlBaja: `${APP_PUBLICA_URL}/comunidad/baja`, conImagen, borrador: true }),
    };
  }

  /* ── Portadas de los videos (2026-12-29) ── */
  /** La portada del video de ese link, para que la pantalla la prepare. No guarda nada. */
  portadaDeVideo(body: any) {
    return buscarPortada(String(body?.enlace || '').slice(0, 2000));
  }

  /**
   * Guarda la portada ya preparada por la pantalla (JPG 16:9 con el símbolo de
   * reproducir) y devuelve su dirección pública. El nombre sale del contenido:
   * la misma portada no se guarda dos veces.
   */
  async subirPortada(imagen: Imagen): Promise<{ url: string }> {
    if (!imagen?.buffer?.length) throw new BadRequestException('Falta la imagen de la portada.');
    if (tipoDeImagen(imagen.buffer) !== 'image/jpeg' || imagen.buffer.length > PORTADA_LISTA_MAX) throw new BadRequestException('Esa imagen no se puede usar como portada.');
    const ruta = `videos/${createHash('sha256').update(imagen.buffer).digest('hex').slice(0, 32)}.jpg`;
    const bucket = this.db.storage.from(BUCKET_MAILING);
    const { error } = await bucket.upload(ruta, imagen.buffer, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: true });
    if (error) {
      if (/bucket not found/i.test(error.message)) throw new BadRequestException('Falta aplicar la migración 20261229_mailing_portadas.sql en Supabase: sin ella no se pueden guardar las portadas.');
      throw new BadRequestException(`No se pudo guardar la portada: ${error.message}`);
    }
    return { url: bucket.getPublicUrl(ruta).data.publicUrl };
  }

  async simular(body: any, imagen: Imagen, baseApi?: string | null) {
    const p = await this.preparar(body, imagen, baseApi);
    const ejemplo = p.seleccion.destinatarios[0] || { correo: 'persona@ejemplo.cl', nombre: 'Ana' };
    return {
      simulacion: true,
      bloqueada: p.problemas.length > 0 || p.seleccion.destinatarios.length === 0,
      problemas: p.seleccion.destinatarios.length === 0 && !p.problemas.length ? ['Ninguna de las filas elegidas tiene un correo al que escribir.'] : p.problemas,
      avisos: p.avisos,
      filas: p.seleccion.filas,
      destinatarios: p.seleccion.destinatarios.length,
      excluidos: p.seleccion.excluidos,
      por_categoria: p.seleccion.por_categoria,
      agregados: p.agregados,
      muestra: p.seleccion.destinatarios.slice(0, 12).map((d) => ({ correo: d.correo, nombre: d.nombre })),
      asunto: p.contenido.asunto,
      // La vista previa es el correo del primer destinatario; la imagen la pone la pantalla (cid).
      ejemplo: { correo: ejemplo.correo, nombre: ejemplo.nombre },
      html: p.htmlDe(ejemplo),
      cid_imagen: CID_IMAGEN,
      con_baja: p.bajas.listo,
      smtp: this.mailings.smtpConfigurado(),
      remitente: remitenteCampanas(),
      plantilla: p.plantilla,
      aperturas: p.aperturas,
    };
  }

  private adjuntos(imagen: Imagen) {
    return imagen ? [{ filename: imagen.originalname || 'imagen.png', content: imagen.buffer, contentType: String(imagen.mimetype), cid: CID_IMAGEN }] : undefined;
  }

  /** El correo tal cual, solo a quien lo redacta (el saludo usa el primer destinatario como ejemplo). */
  async prueba(body: any, imagen: Imagen, usuarioEmail: string | null) {
    if (!usuarioEmail) throw new BadRequestException('No se sabe a qué correo enviarte la prueba.');
    const p = await this.preparar({ ...body, todos: body?.refs ? body?.todos : true }, imagen);
    if (p.problemas.length) throw new BadRequestException(p.problemas.join(' '));
    const ejemplo = p.seleccion.destinatarios[0] || { correo: usuarioEmail, nombre: '' };
    try {
      await this.mailings.enviarUno({
        para: usuarioEmail,
        asunto: `[PRUEBA] ${p.contenido.asunto}`,
        remitenteNombre: 'Amsodent Medical',
        deCampana: true,
        cuerpoHtml: p.htmlDe({ correo: usuarioEmail, nombre: ejemplo.nombre }),
        attachments: this.adjuntos(imagen),
      });
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException(`No se pudo enviar la prueba: ${String(e?.message || e).slice(0, 220)}`);
    }
    return { ok: true, para: usuarioEmail };
  }

  async enviar(body: any, imagen: Imagen, usuarioEmail: string | null, baseApi?: string | null) {
    const p = await this.preparar(body, imagen, baseApi);
    if (p.problemas.length) throw new BadRequestException(p.problemas.join(' '));
    if (!p.seleccion.destinatarios.length) throw new BadRequestException('Ninguna de las filas elegidas tiene un correo al que escribir.');
    // El envío real exige haber visto la simulación de ESTE mismo público.
    const esperados = Number(body?.destinatarios_esperados);
    if (Number.isFinite(esperados) && esperados > 0 && esperados !== p.seleccion.destinatarios.length) {
      throw new BadRequestException(`La lista cambió desde la simulación (eran ${esperados} destinatarios y ahora son ${p.seleccion.destinatarios.length}): simula de nuevo antes de enviar.`);
    }
    const porCorreo = new Map(p.seleccion.destinatarios.map((d) => [d.correo, d]));
    const secreto = this.secreto();
    const r = await this.mailings.iniciarEnvioPersonalizado({
      destinatarios: p.seleccion.destinatarios.map((d) => d.correo),
      asunto: p.contenido.asunto,
      remitenteNombre: 'Amsodent Medical',
      // (2026-12-10) Las respuestas van a contacto@, como el remitente: ahí las lee la
      // campaña para marcar «Respondió» (campanas-correo.service.ts). Antes iban a quien enviaba.
      replyTo: remitenteCampanas(),
      htmlPara: (email) => p.htmlDe(porCorreo.get(email) || { correo: email, nombre: '' }),
      cabecerasPara: p.bajas.listo ? (email) => ({ 'List-Unsubscribe': `<${enlaceBaja(APP_PUBLICA_URL, email, secreto)}>` }) : undefined,
      inlineAttachments: this.adjuntos(imagen) as any,
      creadoPor: usuarioEmail,
      origen: 'comunidad',
      apiBaseUrl: baseApi,
      detalle: {
        plantilla: p.plantilla,
        aperturas: p.aperturas,
        filas: p.seleccion.filas,
        excluidos: p.seleccion.excluidos,
        por_categoria: p.seleccion.por_categoria,
        todos: body?.todos === true || body?.todos === 'true',
        publico: String(body?.publico || '').slice(0, 200) || null,
        boton: p.contenido.boton_texto || null,
        personalizado: p.personalizado,
        // (2026-12-08) Correos escritos a mano (fuera de la comunidad).
        agregados: p.agregados,
        correos_agregados: p.seleccion.destinatarios.filter((d) => d.categoria === CATEGORIA_EXTRA).map((d) => d.correo),
        solo_agregados: p.soloExtras,
      },
    });
    this.logger.log(`Comunidad: mailing «${p.contenido.asunto}» iniciado por ${usuarioEmail} a ${r.total} destinatario(s) (envío ${r.envioId})`);
    return { iniciado: true, envio_id: r.envioId, total: r.total, excluidos: p.seleccion.excluidos };
  }

  /** Los mailings de Comunidad, del más nuevo al más viejo, con su avance y aperturas. */
  async envios() {
    const { data, error } = await this.db.from('mailings_envios').select('id, asunto, total, enviados, fallidos, con_flyer, creado_por, creado_at, detalle').eq('origen', 'comunidad').order('id', { ascending: false }).limit(30);
    if (error) return { listo: false, mensaje: noExiste(error) ? FALTA_MIGRACION : error.message, envios: [] };
    const envios = (data || []) as any[];
    if (!envios.length) return { listo: true, mensaje: null, envios: [] };
    const dest: any[] = [];
    const ids = envios.map((e) => Number(e.id));
    for (let desde = 0; desde < 60000; desde += 1000) {
      const { data: d, error: e } = await this.db.from('mailings_destinatarios').select('envio_id, enviado_at, abierto_at, fallo').in('envio_id', ids).order('id', { ascending: true }).range(desde, desde + 999);
      if (e) break;
      dest.push(...(d || []));
      if (!d || d.length < 1000) break;
    }
    const porEnvio = new Map<number, any[]>();
    for (const d of dest) porEnvio.set(Number(d.envio_id), [...(porEnvio.get(Number(d.envio_id)) || []), d]);
    return {
      listo: true,
      mensaje: null,
      envios: envios.map((e) => ({
        id: e.id, asunto: e.asunto, total: e.total, con_imagen: !!e.con_flyer, creado_por: e.creado_por, creado_at: e.creado_at,
        publico: e.detalle?.publico || null, excluidos: e.detalle?.excluidos || null,
        plantilla: nombreDePlantilla(e.detalle?.plantilla),
        // false = salió desde un servidor sin dirección pública: sus aperturas no se pueden registrar.
        aperturas: e.detalle?.aperturas !== false,
        ...estadoDeEnvio(Number(e.total) || 0, porEnvio.get(Number(e.id)) || [], this.mailings.envioEnCurso(Number(e.id))),
      })),
    };
  }

  /** Un envío con cada destinatario: enviado, abierto o por qué falló. */
  async envio(id: number) {
    const { data: e, error } = await this.db.from('mailings_envios').select('id, asunto, total, creado_por, creado_at, origen').eq('id', id).maybeSingle();
    if (error) throw new BadRequestException(noExiste(error) ? FALTA_MIGRACION : error.message);
    if (!e || (e as any).origen !== 'comunidad') throw new BadRequestException('Ese envío no es de Comunidad.');
    const dest: any[] = [];
    // Con la migración 20261126 viene además cuántas veces lo abrió cada persona y la última vez.
    let conContador = true;
    for (let desde = 0; desde < 20000; desde += 1000) {
      const columnas = `email, enviado_at, abierto_at, fallo${conContador ? ', aperturas, ultima_apertura_at' : ''}`;
      const { data: d, error: err } = await this.db.from('mailings_destinatarios').select(columnas).eq('envio_id', id).order('email', { ascending: true }).range(desde, desde + 999);
      if (err && conContador && noExiste(err)) {
        conContador = false;
        desde -= 1000; // la misma página, sin las columnas nuevas
        continue;
      }
      if (err) throw new BadRequestException(err.message);
      dest.push(...((d || []) as any[]));
      if (!d || d.length < 1000) break;
    }
    return {
      envio: e,
      destinatarios: dest,
      con_contador: conContador,
      aviso_aperturas: conContador ? null : FALTA_MIGRACION_APERTURAS,
      ...estadoDeEnvio(Number((e as any).total) || 0, dest, this.mailings.envioEnCurso(id)),
    };
  }

  async bajas() {
    const r = await this.leerBajas();
    return { listo: r.listo, mensaje: r.listo ? null : FALTA_MIGRACION, bajas: r.bajas };
  }

  /** Volver a escribirle a alguien que se dio de baja (porque lo pidió o fue un error). */
  async reactivar(correo: string) {
    const c = String(correo || '').trim().toLowerCase();
    if (!c) throw new BadRequestException('Indica el correo.');
    const { error } = await this.db.from('comunidad_bajas').delete().eq('correo', c);
    if (error) throw new BadRequestException(noExiste(error) ? FALTA_MIGRACION : error.message);
    return { ok: true, correo: c };
  }

  /** Baja a mano desde la plataforma (alguien lo pidió por teléfono o respondiendo el correo). */
  async darDeBaja(correo: string, usuarioEmail: string | null) {
    const c = String(correo || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) throw new BadRequestException('Ese correo no es válido.');
    const { error } = await this.db.from('comunidad_bajas').upsert({ correo: c, origen: 'manual', anotado_por: usuarioEmail || null }, { onConflict: 'correo' });
    if (error) throw new BadRequestException(noExiste(error) ? FALTA_MIGRACION : error.message);
    return { ok: true, correo: c };
  }

  /* ── Público: el enlace «date de baja» del correo ── */
  /** Qué correo trae el enlace (para mostrarlo antes de confirmar). No cambia nada. */
  consultarBaja(c: any, f: any) {
    const correo = leerEnlaceBaja(c, f, this.secreto());
    if (!correo) throw new BadRequestException('El enlace de baja no es válido o está incompleto.');
    const [usuario, dominio] = correo.split('@');
    return { correo: `${usuario.slice(0, 2)}${'*'.repeat(Math.max(1, usuario.length - 2))}@${dominio}` };
  }

  async confirmarBaja(c: any, f: any) {
    const correo = leerEnlaceBaja(c, f, this.secreto());
    if (!correo) throw new BadRequestException('El enlace de baja no es válido o está incompleto.');
    const { error } = await this.db.from('comunidad_bajas').upsert({ correo, origen: 'enlace' }, { onConflict: 'correo' });
    if (error) {
      this.logger.warn(`Comunidad: no se pudo anotar la baja de ${correo}: ${error.message}`);
      throw new BadRequestException('No pudimos registrar tu baja en este momento. Responde el correo con la palabra BAJA y lo hacemos a mano.');
    }
    this.logger.log(`Comunidad: ${correo} se dio de baja de los mailings`);
    return { ok: true };
  }
}
