import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { AddFlashcardPageRoutingModule } from './add-flashcard-routing.module';

import { AddFlashcardPage } from './add-flashcard.page';
import { SharedModule } from '../shared/shared.module';
import { PatientDashboardMenuPopoverComponent } from '../pages/patients-dashboard/patient-dashboard-menu-popover.component';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    SharedModule,
    AddFlashcardPageRoutingModule,
    PatientDashboardMenuPopoverComponent,
  ],
  declarations: [AddFlashcardPage]
})
export class AddFlashcardPageModule {}
