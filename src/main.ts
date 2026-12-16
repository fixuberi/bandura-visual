import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { InstrumentSession } from './app/instrument/instrument-session';
import { LibrarySession } from './app/library/library-session';

bootstrapApplication(App, appConfig)
  // The active bandura first (critic #3), so the last piece is built once, on the right strings;
  // then the last opened composition from the library, or the demo.
  .then(async (app) => {
    await app.injector.get(InstrumentSession).ready;
    await app.injector.get(LibrarySession).reopenLast();
  })
  .catch((err) => console.error(err));
