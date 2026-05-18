import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { MemoryRecallAddPhotoPageRoutingModule } from './memory-recall-add-photo-routing.module';
import { SharedModule } from '../../shared/shared.module';
import { MemoryRecallAddPhotoPage } from './memory-recall-add-photo.page';
import { PatientDashboardMenuPopoverComponent } from '../patients-dashboard/patient-dashboard-menu-popover.component';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    SharedModule,
    MemoryRecallAddPhotoPageRoutingModule,
    PatientDashboardMenuPopoverComponent,
  ],
  declarations: [MemoryRecallAddPhotoPage],
})
export class MemoryRecallAddPhotoPageModule {}
