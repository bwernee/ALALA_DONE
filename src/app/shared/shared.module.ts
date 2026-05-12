import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { GlobalHeaderComponent } from './global-header/global-header.component';
import { ConfirmModalComponent } from './confirm-modal/confirm-modal.component';
import { PasswordEntryModalComponent } from './password-entry-modal/password-entry-modal.component';

@NgModule({
  imports: [CommonModule, FormsModule, IonicModule, GlobalHeaderComponent, ConfirmModalComponent],
  declarations: [PasswordEntryModalComponent],
  exports: [GlobalHeaderComponent, ConfirmModalComponent, PasswordEntryModalComponent],
})
export class SharedModule {}
