import { Controller, Get, Param, ParseIntPipe, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { PostventaService } from './postventa.service';

/* (2026-12-03) Historia de postventa de una cotización. Pedido de Ariel:
   «Generar una historia de postventa para cada cotización».

   Va aparte del controlador de Postventa porque NO exige el módulo: la lee
   cualquiera del equipo que abre la cotización (pestaña «Postventa» de su
   Historial). Es solo lectura; `usuario(req)` rechaza las cuentas sin perfil
   interno. */
@Controller('postventa-historia')
@UseGuards(AuthGuard)
export class PostventaHistoriaController {
  constructor(private postventa: PostventaService) {}

  @Get('cotizacion/:id')
  async deCotizacion(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    await this.postventa.usuario(req);
    return this.postventa.historiaCotizacion(id);
  }
}
