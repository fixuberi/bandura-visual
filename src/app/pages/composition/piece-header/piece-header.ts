import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SOURCE_LABEL, pagesLabel } from '../../../library/wording';
import { ScanImport } from '../../../scan/scan-import';
import { DEMO_NAME, PlayerSession, type LoadedPiece } from '../../../session/player-session';
import { RecordingRecognizer } from '../../../transcription/recording-recognizer';

/**
 * The top of the side column (K11, K1): the piece's title, a meta line with its source, then the status — scan
 * recognition progress + «Скасувати», recording recognition progress, and the last error (`PlayerSession.error`,
 * which every open / library / playback failure writes to).
 */
@Component({
  selector: 'app-piece-header',
  templateUrl: './piece-header.html',
  styleUrl: './piece-header.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PieceHeader {
  protected readonly session = inject(PlayerSession);
  protected readonly scan = inject(ScanImport);
  protected readonly recognizer = inject(RecordingRecognizer);
  protected readonly meta = computed(() => {
    const piece = this.session.piece();
    return piece ? sourceText(piece) : '';
  });
}

/**
 * «демо», «скан · 7 сторінок», «MusicXML», «MIDI», «запис». The page count of a scan comes from the Score itself
 * (the highest source page of its systems), so no library read is needed.
 */
export function sourceText(piece: LoadedPiece): string {
  if (!piece.compositionId && piece.name === DEMO_NAME) return 'демо';
  const { source, systems } = piece.score;
  if (source !== 'omr') return SOURCE_LABEL[source];
  const pages = systems.reduce((max, s) => Math.max(max, s.page), 0);
  return pages > 0 ? `${SOURCE_LABEL.omr} · ${pagesLabel(pages)}` : SOURCE_LABEL.omr;
}
