import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, input, output, viewChild } from '@angular/core';

/** Inline rename in place of a title: Enter / «Зберегти» saves (an empty title is ignored), Esc / «Скасувати» cancels. */
@Component({
  selector: 'app-rename-field',
  templateUrl: './rename-field.html',
  styleUrl: './rename-field.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RenameField {
  readonly value = input.required<string>();
  readonly renamed = output<string>();
  readonly cancelled = output<void>();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    afterNextRender(() => {
      const el = this.field().nativeElement;
      el.focus();
      el.select();
    });
  }

  protected submit(title: string): void {
    if (title.trim()) this.renamed.emit(title.trim());
  }

  protected escape(e: Event): void {
    e.preventDefault();
    this.cancelled.emit();
  }
}
