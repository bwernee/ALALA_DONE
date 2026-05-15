import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';

import { MemoryRecallPersonalPage } from './memory-recall-personal.page';

const routes: Routes = [
  {
    path: '',
    component: MemoryRecallPersonalPage,
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class MemoryRecallPersonalPageRoutingModule {}
