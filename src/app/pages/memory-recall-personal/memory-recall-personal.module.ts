import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { MemoryRecallPersonalPageRoutingModule } from './memory-recall-personal-routing.module';
import { SharedModule } from '../../shared/shared.module';
import { MemoryRecallPersonalPage } from './memory-recall-personal.page';
import { PatientDashboardMenuPopoverComponent } from '../patients-dashboard/patient-dashboard-menu-popover.component';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    SharedModule,
    MemoryRecallPersonalPageRoutingModule,
    PatientDashboardMenuPopoverComponent,
  ],
  declarations: [MemoryRecallPersonalPage],
})
export class MemoryRecallPersonalPageModule {}
