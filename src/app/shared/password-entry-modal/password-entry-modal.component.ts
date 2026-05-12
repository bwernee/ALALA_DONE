import { Component, Input, OnInit } from '@angular/core';
import { ModalController } from '@ionic/angular';

export interface PasswordEntryFieldDef {
  key: string;
  label: string;
  placeholder?: string;
  maxlength?: number;
  autocomplete?: string;
}

@Component({
  selector: 'app-password-entry-modal',
  templateUrl: './password-entry-modal.component.html',
  styleUrls: ['./password-entry-modal.component.scss'],
  standalone: false
})
export class PasswordEntryModalComponent implements OnInit {
  @Input() title = '';
  @Input() message = '';
  @Input() fields: PasswordEntryFieldDef[] = [];
  @Input() primaryButtonText = 'OK';

  values: Record<string, string> = {};
  visibility: Record<string, boolean> = {};

  constructor(private modalCtrl: ModalController) {}

  ngOnInit(): void {
    for (const f of this.fields || []) {
      this.values[f.key] = '';
      this.visibility[f.key] = false;
    }
  }

  toggle(key: string): void {
    this.visibility[key] = !this.visibility[key];
  }

  dismissCancel(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  submit(): void {
    void this.modalCtrl.dismiss({ confirmed: true, values: { ...this.values } }, 'confirm');
  }
}
