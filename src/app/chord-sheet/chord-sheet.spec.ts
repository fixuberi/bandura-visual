import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../core/library';
import { InstrumentSession } from '../instrument/instrument-session';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { otherBandura } from '../testing/banduras';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { ChordSheet } from './chord-sheet';

describe('ChordSheet (N6: fixed names)', () => {
  let library: Library;

  const render = async () => {
    const f = TestBed.createComponent(ChordSheet);
    await f.whenStable();
    return [...(f.nativeElement as HTMLElement).querySelectorAll('.strings')].map((e) => e.textContent?.trim());
  };

  beforeEach(() => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
      ],
    });
  });
  afterEach(() => library.close());

  it('shows «Моя бандура»\'s string names whichever bandura is active', async () => {
    const instruments = TestBed.inject(InstrumentSession);
    await instruments.ready;
    const fixed = await render();
    expect(fixed.length).toBeGreaterThan(0);

    await library.saveInstrument(otherBandura());
    await instruments.setActive('druha');
    expect(TestBed.inject(PlayerSession).instrument().strings[0].name).toContain('·2');
    const again = await render();
    expect(again).toEqual(fixed);
    expect(again.join(' ')).not.toContain('·2');
  });
});
