import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';

import { MemoryRecallAddPhotoPage } from './memory-recall-add-photo.page';

const routes: Routes = [
  {
    path: '',
    component: MemoryRecallAddPhotoPage,
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class MemoryRecallAddPhotoPageRoutingModule {}
