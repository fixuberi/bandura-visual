import { ChangeDetectionStrategy, Component, OnInit, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import type { ScanEntry } from '../../../../core/library';
import { LibrarySession } from '../../library-session';

/** One page of the dialog: an object URL of the stored PNG. */
interface Sheet {
  readonly url: string;
  readonly alt: string;
}

const STEP = 1.25;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

/**
 * «Скан — <назва>» (W14): a modal <dialog> the page creates for one scan and drops on `closed`. The pages are the
 * stored PNGs of the scan's first composition, shown as object URLs (revoked when the dialog goes away) one under
 * another. Zoom is a multiple of the dialog's width: «По ширині» = 1, «−» / «+» step by 25 %.
 */
@Component({
  selector: 'app-scan-pages-dialog',
  templateUrl: './scan-pages-dialog.html',
  styleUrl: './scan-pages-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScanPagesDialog implements OnInit {
  readonly scan = input.required<ScanEntry>();
  readonly closed = output<void>();

  protected readonly sheets = signal<readonly Sheet[]>([]);
  protected readonly loaded = signal(false);
  protected readonly zoom = signal(1);
  protected readonly widthPercent = computed(() => this.zoom() * 100);
  private readonly lib = inject(LibrarySession);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private gone = false;

  constructor() {
    afterNextRender(() => {
      const d = this.dialog().nativeElement;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', ''); // jsdom
    });
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      for (const s of this.sheets()) URL.revokeObjectURL(s.url);
    });
  }

  ngOnInit(): void {
    void this.load(); // inputs are set by now
  }

  protected close(): void {
    const d = this.dialog().nativeElement;
    if (typeof d.close === 'function') d.close();
    else this.closed.emit();
  }

  protected zoomBy(factor: number): void {
    this.zoom.update((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * factor)));
  }

  protected readonly zoomIn = () => this.zoomBy(STEP);
  protected readonly zoomOut = () => this.zoomBy(1 / STEP);

  private async load(): Promise<void> {
    const first = this.scan().compositions[0];
    const pages = first ? await this.lib.pages(first.id) : [];
    if (this.gone) return;
    this.sheets.set(pages.map((p, i) => ({ url: URL.createObjectURL(p.png), alt: `Сторінка ${i + 1}` })));
    this.loaded.set(true);
  }
}
