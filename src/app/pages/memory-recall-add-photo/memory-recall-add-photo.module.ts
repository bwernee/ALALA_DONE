import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { MemoryRecallAddPhotoPageRoutingModule } from './memory-recall-add-photo-routing.module';
import { SharedModule } from '../../shared/shared.module';
import { MemoryRecallAddPhotoPage } from './memory-recall-add-photo.page';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    SharedModule,
    MemoryRecallAddPhotoPageRoutingModule,
  ],
  declarations: [MemoryRecallAddPhotoPage],
})
export class MemoryRecallAddPhotoPageModule {}
