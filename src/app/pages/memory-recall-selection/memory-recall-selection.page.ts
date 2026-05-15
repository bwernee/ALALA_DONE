import { Component } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-memory-recall-selection',
  templateUrl: './memory-recall-selection.page.html',
  styleUrls: ['./memory-recall-selection.page.scss'],
  standalone: false,
})
export class MemoryRecallSelectionPage {
  constructor(private router: Router) {}

  goBack(): void {
    void this.router.navigate(['/brain-games']);
  }

  openQuick(): void {
    void this.router.navigate(['/memory-recall-challenge'], { queryParams: { mode: 'quick' } });
  }

  openPersonal(): void {
    void this.router.navigate(['/memory-recall-personal']);
  }
}
