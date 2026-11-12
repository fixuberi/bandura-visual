import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { LibrarySession } from './app/library/library-session';

bootstrapApplication(App, appConfig)
  // Start with the last opened composition from the library, or the demo.
  .then((app) => app.injector.get(LibrarySession).reopenLast())
  .catch((err) => console.error(err));
