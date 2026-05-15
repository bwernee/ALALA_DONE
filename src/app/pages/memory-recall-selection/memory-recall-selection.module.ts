import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { RouterModule } from '@angular/router';

import { MemoryRecallSelectionPageRoutingModule } from './memory-recall-selection-routing.module';
import { SharedModule } from '../../shared/shared.module';
import { MemoryRecallSelectionPage } from './memory-recall-selection.page';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    RouterModule,
    SharedModule,
    MemoryRecallSelectionPageRoutingModule,
  ],
  declarations: [MemoryRecallSelectionPage],
})
export class MemoryRecallSelectionPageModule {}
