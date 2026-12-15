import { TestBed } from '@angular/core/testing';
import { Confirm } from './confirm';
import { ConfirmDialog } from './confirm-dialog';

describe('Confirm + ConfirmDialog', () => {
  const setup = async () => {
    const f = TestBed.createComponent(ConfirmDialog);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const dialog = el.querySelector('dialog')!;
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    return { f, dialog, button, confirm: TestBed.inject(Confirm) };
  };

  it('shows the question; OK answers true and closes', async () => {
    const { f, dialog, button, confirm } = await setup();
    expect(dialog.hasAttribute('open')).toBe(false);
    const answer = confirm.ask({ title: 'Видалити назавжди?', detail: 'Відновити вже не вийде.', ok: 'Видалити назавжди', danger: true });
    await f.whenStable();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('h2')?.textContent).toBe('Видалити назавжди?');
    expect(dialog.querySelector('.detail')?.textContent).toBe('Відновити вже не вийде.');
    expect(button('Видалити назавжди').classList.contains('danger')).toBe(true);

    button('Видалити назавжди').click();
    expect(await answer).toBe(true);
    await f.whenStable();
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(confirm.request()).toBeNull();
  });

  it('«Скасувати», closing the dialog (Esc) or a newer question answer false', async () => {
    const { f, dialog, button, confirm } = await setup();
    const first = confirm.ask({ title: 'Перше?', ok: 'Так' });
    const second = confirm.ask({ title: 'Друге?', ok: 'Так' });
    expect(await first).toBe(false);
    await f.whenStable();
    expect(dialog.querySelector('h2')?.textContent).toBe('Друге?');
    expect(button('Так').classList.contains('danger')).toBe(false);
    button('Скасувати').click();
    expect(await second).toBe(false);

    const third = confirm.ask({ title: 'Третє?', ok: 'Так' });
    await f.whenStable();
    dialog.dispatchEvent(new Event('close'));
    expect(await third).toBe(false);
  });
});
