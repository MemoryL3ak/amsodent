import { Module } from '@nestjs/common';
import { PagosProveedoresController } from './pagos-proveedores.controller';
import { PagosProveedoresService } from './pagos-proveedores.service';

/* (2026-12-03) Pagos a proveedores (grupo Abastecimiento): solicitudes de pago
   con su timeline de actividades. SupabaseService llega del módulo global, como
   en Proveedores y Órdenes de Compra. */
@Module({
  controllers: [PagosProveedoresController],
  providers: [PagosProveedoresService],
})
export class PagosProveedoresModule {}
