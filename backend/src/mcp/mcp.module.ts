import { Module } from '@nestjs/common';
import { LicitacionesModule } from '../licitaciones/licitaciones.module';
import { ReporteriaModule } from '../reporteria/reporteria.module';
import { McpController, McpMetadatosController } from './mcp.controller';
import { McpConsultasService } from './mcp-consultas.service';
import { McpOauthService } from './mcp-oauth.service';
import { McpServidorService } from './mcp-servidor.service';

@Module({
  // LicitacionesModule: situación de cobranza del cliente. ReporteriaModule: reportes.
  imports: [LicitacionesModule, ReporteriaModule],
  controllers: [McpController, McpMetadatosController],
  providers: [McpOauthService, McpConsultasService, McpServidorService],
})
export class McpModule {}
