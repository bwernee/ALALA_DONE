import { Component, OnDestroy } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { PatientModeService } from './services/patient-mode.service';
import { isPatientModeRouteAllowed } from './utils/patient-mode-routes.util';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent implements OnDestroy {
  private navSub?: Subscription;

  constructor(
    private router: Router,
    private patientMode: PatientModeService
  ) {
    this.navSub = this.router.events
      .pipe(filter((e): e is NavigationStart => e instanceof NavigationStart))
      .subscribe((e) => {
        if (!this.patientMode.isPatientModeEnabled()) return;
        if (isPatientModeRouteAllowed(e.url)) return;
        void this.router.navigateByUrl('/home', { replaceUrl: true });
      });

    if (this.patientMode.isPatientModeEnabled()) {
      this.patientMode.ensurePatientSafeRoute();
    }
  }

  ngOnDestroy(): void {
    this.navSub?.unsubscribe();
  }
}
