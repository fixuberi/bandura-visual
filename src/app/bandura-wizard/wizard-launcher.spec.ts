import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../core/library';
import { InstrumentSession } from '../instrument/instrument-session';
import { LIBRARY } from '../library/library-session';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { WizardLauncher } from './wizard-launcher';

/** A library that answers with no live banduras (W5: unreachable with the real one, which seeds «Моя бандура»). */
const emptyLibrary = () => ({ banduras: async () => ({ activeId: null, items: [] }) }) as unknown as Library;

describe('WizardLauncher', () => {
  const setup = async (library: Library) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const launcher = TestBed.inject(WizardLauncher);
    await TestBed.inject(InstrumentSession).ready;
    TestBed.tick();
    return { launcher, navigate };
  };

  it('open() keeps the start and goes to «Інструменти»; close() drops it', async () => {
    const library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    const { launcher, navigate } = await setup(library);
    expect(launcher.start()).toBeNull();
    expect(navigate).not.toHaveBeenCalled();

    launcher.open({ kind: 'recalibrate', id: 'my-bandura' });
    expect(launcher.start()).toEqual({ kind: 'recalibrate', id: 'my-bandura' });
    expect(navigate).toHaveBeenCalledWith(['/instruments']);
    launcher.close();
    expect(launcher.start()).toBeNull();
    library.close();
  });

  it('W5: no banduras → opens the empty mode by itself', async () => {
    const { launcher, navigate } = await setup(emptyLibrary());
    expect(TestBed.inject(InstrumentSession).empty()).toBe(true);
    expect(launcher.start()).toEqual({ kind: 'empty' });
    expect(navigate).toHaveBeenCalledWith(['/instruments']);
  });

  it('mayLeave() asks the open dialog (W15); without one, or after close(), leaving is free', async () => {
    const { launcher } = await setup(emptyLibrary());
    expect(launcher.mayLeave()).toBe(true);
    const check = vi.fn(async () => false);
    launcher.guardLeave(check);
    expect(await launcher.mayLeave()).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
    launcher.close();
    expect(launcher.mayLeave()).toBe(true);
  });
});
