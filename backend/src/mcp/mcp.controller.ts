import { All, Body, Controller, Delete, Get, Header, HttpCode, HttpException, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { McpOauthService, errorOauth } from './mcp-oauth.service';
import type { SolicitudOauth } from './mcp-oauth.service';
import { McpServidorService } from './mcp-servidor.service';
import { ALCANCE, CLIENTE_REGISTRADO, origenPermitido, origenPublico, retornoPermitido, urlConector, urlMetadatosRecurso, urlPlataforma } from './mcp.config';

/* ============================================================================
   Conector de Claude · rutas (2026-12-17)
   ----------------------------------------------------------------------------
     /api/mcp                     la dirección que se pega en Claude
     /api/mcp/oauth/*             lo que llama Claude (token, registro, revocar)
     /api/mcp/solicitud|autorizar lo que llama la pantalla de autorización
     /api/mcp/conexiones          lo que llama la pantalla «Conectar con Claude»
     /.well-known/*               metadatos (fuera de /api: ver main.ts)
============================================================================ */

@Controller('mcp')
export class McpController {
  constructor(
    private oauth: McpOauthService,
    private servidor: McpServidorService,
  ) {}

  /* ── Claude: consultas ────────────────────────────────────────────────── */

  @All()
  async mcp(@Req() req: any, @Res() res: Response) {
    if (!origenPermitido(req.headers.origin)) throw new HttpException('Origen no permitido', 403);
    const [, token] = /^Bearer (\S+)$/i.exec(String(req.headers.authorization || '')) || [];
    const sesion = token ? await this.oauth.verificar(token) : null;
    if (!sesion) {
      // Con este encabezado Claude sabe dónde pedir autorización.
      const motivo = token ? 'error="invalid_token", ' : '';
      res.setHeader('WWW-Authenticate', `Bearer ${motivo}resource_metadata="${urlMetadatosRecurso()}", scope="${ALCANCE}"`);
      throw new HttpException(token ? 'La conexión venció o fue desconectada' : 'Falta autorizar la conexión', 401);
    }
    req.user = { id: sesion.acceso.usuarioId, email: sesion.acceso.email }; // para el monitoreo
    req.auth = { token, clientId: sesion.clienteId, scopes: [ALCANCE], extra: { acceso: sesion.acceso } };
    res.setHeader('Cache-Control', 'no-store, no-transform');
    await this.servidor.atender(req, res, req.body);
  }

  /* ── Claude: OAuth ────────────────────────────────────────────────────── */

  @Post('oauth/token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  token(@Body() body: Record<string, any>) {
    return this.oauth.token(body || {});
  }

  /* Registro dinámico, para las versiones de Claude que no usan su URL propia.
     No guarda nada: todos reciben el mismo identificador público, que solo
     sirve con las direcciones de retorno de Claude. */
  @Post('oauth/registro')
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  registro(@Body() body: any) {
    const retornos = body?.redirect_uris;
    if (!Array.isArray(retornos) || !retornos.length || retornos.length > 10 || !retornos.every(retornoPermitido)) {
      throw errorOauth('invalid_redirect_uri', 'Este servidor solo acepta conexiones desde Claude.');
    }
    return {
      client_id: CLIENTE_REGISTRADO,
      client_name: 'Claude',
      redirect_uris: retornos,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: ALCANCE,
    };
  }

  @Post('oauth/revocar')
  @HttpCode(200)
  async revocar(@Body() body: any) {
    await this.oauth.revocarToken(body?.token);
    return {};
  }

  /* ── Plataforma: pantalla de autorización y conexiones ────────────────── */

  @Post('solicitud')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  solicitud(@Req() req: any, @Body() body: SolicitudOauth) {
    return this.oauth.describirSolicitud(req.user.id, body || {});
  }

  @Post('autorizar')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  autorizar(@Req() req: any, @Body() body: { solicitud?: SolicitudOauth; aprueba?: boolean }) {
    return this.oauth.autorizar(req.user.id, body?.solicitud || {}, body?.aprueba === true);
  }

  @Get('conexiones')
  @UseGuards(AuthGuard)
  conexiones(@Req() req: any) {
    return this.oauth.estado(req.user.id);
  }

  @Delete('conexiones/:id')
  @UseGuards(AuthGuard)
  desconectar(@Req() req: any, @Param('id') id: string) {
    return this.oauth.desconectar(req.user.id, id);
  }
}

@Controller('.well-known')
export class McpMetadatosController {
  // Claude prueba primero la ruta con el camino del conector y después la raíz.
  @Get(['oauth-protected-resource', 'oauth-protected-resource/api/mcp'])
  recurso() {
    return {
      resource: urlConector(),
      resource_name: 'Amsodent',
      authorization_servers: [origenPublico()],
      scopes_supported: [ALCANCE],
      bearer_methods_supported: ['header'],
    };
  }

  @Get('oauth-authorization-server')
  servidor() {
    const base = `${urlConector()}/oauth`;
    return {
      issuer: origenPublico(),
      authorization_endpoint: `${urlPlataforma()}/conector-claude/autorizar`,
      token_endpoint: `${base}/token`,
      registration_endpoint: `${base}/registro`,
      revocation_endpoint: `${base}/revocar`,
      scopes_supported: [ALCANCE],
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    };
  }
}
