import { Module } from '@nestjs/common';
import { ChoferesController } from './choferes.controller';
import { ChoferesService } from './choferes.service';
import { ChoferPortalGuard } from './choferes.guard';
import { MailingsModule } from '../mailings/mailings.module';
import { AdminGuard } from '../auth/admin.guard';
import { BsaleModule } from '../bsale/bsale.module';

@Module({
  // BsaleModule (2026-12-17): el PDF de la ruta lleva las líneas de cada guía.
  imports: [MailingsModule, BsaleModule],
  controllers: [ChoferesController],
  providers: [ChoferesService, ChoferPortalGuard, AdminGuard],
  exports: [ChoferesService],
})
export class ChoferesModule {}
