import { Module } from '@nestjs/common';
import { AudiovisualController } from './audiovisual.controller';
import { AudiovisualService } from './audiovisual.service';

/* (2026-12-22) Audiovisual/RRSS: calendario de grabaciones y eventos con el
   detalle de cada día. SupabaseService y MonitorService llegan de sus módulos globales. */
@Module({
  controllers: [AudiovisualController],
  providers: [AudiovisualService],
})
export class AudiovisualModule {}
