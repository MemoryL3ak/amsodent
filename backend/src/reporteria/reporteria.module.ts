import { Module } from '@nestjs/common';
import { ReporteriaController } from './reporteria.controller';
import { ReporteriaService } from './reporteria.service';

@Module({
  controllers: [ReporteriaController],
  providers: [ReporteriaService],
  // (2026-12-17) McpModule: los reportes del conector de Claude.
  exports: [ReporteriaService],
})
export class ReporteriaModule {}
