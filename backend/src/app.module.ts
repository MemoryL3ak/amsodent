import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { SupabaseModule } from './supabase/supabase.module';
import { AuthModule } from './auth/auth.module';
import { ClientesModule } from './clientes/clientes.module';
import { ProductosModule } from './productos/productos.module';
import { CampanasModule } from './campanas/campanas.module';
import { LicitacionesModule } from './licitaciones/licitaciones.module';
import { MetasModule } from './metas/metas.module';
import { ReporteriaModule } from './reporteria/reporteria.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { SorteoModule } from './sorteo/sorteo.module';
import { FeriadosModule } from './feriados/feriados.module';
import { MailingsModule } from './mailings/mailings.module';
import { CorreosModule } from './correos/correos.module';
import { PortalModule } from './portal/portal.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';
import { BitacoraModule } from './bitacora/bitacora.module';
import { IaModule } from './ia/ia.module';
import { DespachosModule } from './despachos/despachos.module';
import { ChatModule } from './chat/chat.module';
import { MarcajesModule } from './marcajes/marcajes.module';
import { StockClientesModule } from './stock-clientes/stock-clientes.module';
import { RecordatoriosModule } from './recordatorios/recordatorios.module';
import { ChoferesModule } from './choferes/choferes.module';
import { ActividadesModule } from './actividades/actividades.module';
import { OrdenesCompraModule } from './ordenes-compra/ordenes-compra.module';
import { ComisionesModule } from './comisiones/comisiones.module';
import { ProveedoresModule } from './proveedores/proveedores.module';
import { FletesModule } from './fletes/fletes.module';
import { EventosModule } from './eventos/eventos.module';
import { ComunidadModule } from './comunidad/comunidad.module';
import { MercadopublicoModule } from './mercadopublico/mercadopublico.module';
import { MonitorModule } from './monitor/monitor.module';
import { RrhhModule } from './rrhh/rrhh.module';
import { InventarioModule } from './inventario/inventario.module';
import { GestionComprasModule } from './gestion-compras/gestion-compras.module';
import { BsaleModule } from './bsale/bsale.module';
import { RepositorioModule } from './repositorio/repositorio.module';
import { CajaModule } from './caja/caja.module';
import { PostventaModule } from './postventa/postventa.module';
import { NotasModule } from './notas/notas.module';
import { PagosProveedoresModule } from './pagos-proveedores/pagos-proveedores.module';
main

import { TiendaWebModule } from './tienda-web/tienda-web.module';
dev
import { McpModule } from './mcp/mcp.module';
import { AudiovisualModule } from './audiovisual/audiovisual.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Rate limiting global (contención auditoría 2026-09-04): tope generoso
    // para el uso normal de la app; los logins e IA llevan además límites
    // estrictos con @Throttle en sus controladores. Usa req.ip (trust proxy
    // está configurado en main.ts, así que es la IP real tras Railway).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 600 }]),
    SupabaseModule,
    AuthModule,
    ClientesModule,
    ProductosModule,
    CampanasModule,
    LicitacionesModule,
    MetasModule,
    ReporteriaModule,
    UsuariosModule,
    SorteoModule,
    FeriadosModule,
    MailingsModule,
    CorreosModule,
    PortalModule,
    NotificacionesModule,
    BitacoraModule,
    IaModule,
    DespachosModule,
    ChatModule,
    MarcajesModule,
    StockClientesModule,
    RecordatoriosModule,
    ChoferesModule,
    ActividadesModule,
    OrdenesCompraModule,
    ComisionesModule,
    ProveedoresModule,
    FletesModule,
    EventosModule,
    ComunidadModule,
    MercadopublicoModule,
    MonitorModule,
    RrhhModule,
    InventarioModule,
    GestionComprasModule,
    BsaleModule,
    RepositorioModule,
    CajaModule,
    PostventaModule,
    NotasModule,
    PagosProveedoresModule,
main
    TiendaWebModule,
dev
    McpModule,
    AudiovisualModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
