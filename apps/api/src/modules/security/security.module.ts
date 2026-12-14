import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ProjectsModule } from '../projects/projects.module';
import { RequestsModule } from '../requests/requests.module';
import { DetectionService } from './detection.service';
import { FindingsService } from './findings.service';
import { SecurityController } from './security.controller';

@Module({
  imports: [AuthModule, ProjectsModule, RequestsModule],
  controllers: [SecurityController],
  providers: [DetectionService, FindingsService]
})
export class SecurityModule {}
