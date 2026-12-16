import type { Routes } from '@angular/router';
import { CompositionPage } from './pages/composition/composition';
import { LibraryPage } from './pages/library/library';

/** Path URLs (served under app://bandura/ by main's index.html fallback); «Бібліотека» and «Композиція» are eager, «Інструменти» is lazy (K6, bundle budget). */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'library' },
  { path: 'library', component: LibraryPage },
  { path: 'composition', component: CompositionPage },
  { path: 'instruments', loadComponent: () => import('./pages/instruments/instruments').then((m) => m.InstrumentsPage) },
  { path: '**', redirectTo: 'library' },
];
