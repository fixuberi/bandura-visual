import type { Routes } from '@angular/router';
import { CompositionPage } from './pages/composition/composition';
import { InstrumentsPage } from './pages/instruments/instruments';
import { LibraryPage } from './pages/library/library';

/** Path URLs (served under app://bandura/ by main's index.html fallback); eager, the pages are small. */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'library' },
  { path: 'library', component: LibraryPage },
  { path: 'composition', component: CompositionPage },
  { path: 'instruments', component: InstrumentsPage },
  { path: '**', redirectTo: 'library' },
];
