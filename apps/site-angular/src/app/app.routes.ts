import { Routes } from '@angular/router';
import { WasmMasahifComponent } from './components/wasm_masahif/quran.component';
import { resolveMadinaLayout } from './services/mushaf-layout';

// The Mushaf reader is served directly at root / using the Original V4 layout
// with fixed printed line breaks, accepting page and surah query parameters.
export const routes: Routes = [{
  path: '**',
  component: WasmMasahifComponent,
  resolve: { textLayout: resolveMadinaLayout },
}];
