import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { CompositionInfo, VersionInfo } from '../../../core/library';
import { PlayerSession } from '../../session/player-session';
import { LibrarySession } from '../library-session';
import { REASON_LABEL, SOURCE_LABEL, formatDate, pagesLabel } from './wording';

/**
 * The library list shown on the «Бібліотека» page: compositions (open → «Композиція», rename, versions → restore, to trash),
 * the trash (restore, delete forever) and «Зберегти версію» for the one playing. All actions go through LibrarySession.
 */
@Component({
  selector: 'app-library-panel',
  templateUrl: './library-panel.html',
  styleUrl: './library-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryPanel {
  protected readonly lib = inject(LibrarySession);
  protected readonly session = inject(PlayerSession);

  protected readonly view = signal<'active' | 'trash'>('active');
  protected readonly renaming = signal<string | null>(null);
  /** Composition whose versions are shown, and those versions. */
  protected readonly versionsOf = signal<string | null>(null);
  protected readonly versions = signal<VersionInfo[]>([]);
  /** Composition waiting for «Так» before it is deleted forever. */
  protected readonly confirmPurge = signal<string | null>(null);
  protected readonly status = signal('');

  protected readonly reasonLabel = REASON_LABEL;
  protected readonly date = formatDate;

  private readonly router = inject(Router);

  constructor() {
    void this.lib.refresh();
  }

  protected meta(c: CompositionInfo): string {
    return [SOURCE_LABEL[c.source] ?? c.source, c.pageCount ? pagesLabel(c.pageCount) : '', formatDate(c.updatedAt)].filter(Boolean).join(' · ');
  }

  protected async open(id: string): Promise<void> {
    if (await this.lib.open(id)) await this.router.navigate(['/composition']);
  }

  protected async rename(id: string, title: string): Promise<void> {
    if (!title.trim()) return;
    await this.lib.rename(id, title);
    this.renaming.set(null);
  }

  protected cancelRename(e: Event): void {
    e.preventDefault();
    this.renaming.set(null);
  }

  protected async toggleVersions(id: string): Promise<void> {
    if (this.versionsOf() === id) {
      this.versionsOf.set(null);
      return;
    }
    this.versions.set(await this.lib.history(id));
    this.versionsOf.set(id);
  }

  protected async restoreVersion(id: string, versionId: string): Promise<void> {
    await this.lib.restoreVersion(id, versionId);
    this.versions.set(await this.lib.history(id));
    this.status.set('Версію відновлено; попередній стан збережено як версію.');
  }

  protected async saveVersion(): Promise<void> {
    const r = await this.lib.saveVersion();
    if (!r) return;
    this.status.set(r.created ? 'Версію збережено.' : 'Змін немає — остання версія така сама.');
    if (this.versionsOf() === r.version.compositionId) this.versions.set(await this.lib.history(r.version.compositionId));
  }

  protected async purge(id: string): Promise<void> {
    this.confirmPurge.set(null);
    await this.lib.purge(id);
  }
}
