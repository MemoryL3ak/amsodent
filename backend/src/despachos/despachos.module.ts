import { Module } from '@nestjs/common';
import { DespachosController } from './despachos.controller';
import { DespachosService } from './despachos.service';
import { DespachosPostventaController } from './despachos-postventa.controller';
import { DespachosPostventaService } from './despachos-postventa.service';

// (2026-12-10) + despacho Post Venta pedido desde un ticket de Postventa.
@Module({
  controllers: [DespachosController, DespachosPostventaController],
  providers: [DespachosService, DespachosPostventaService],
})
export class DespachosModule {}
