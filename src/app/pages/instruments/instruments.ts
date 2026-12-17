import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PlayerSession } from '../../session/player-session';
import { CalibrationPanel } from '../../transcription/calibration-panel/calibration-panel';
import { RecordingRecognizer } from '../../transcription/recording-recognizer';

/** «Інструменти»: heading + «Калібрування» (a temporary button until BV-34 chunk 3 + the dialog), with the recognizer's progress and errors. */
@Component({
  selector: 'app-instruments-page',
  imports: [CalibrationPanel],
  templateUrl: './instruments.html',
  styleUrl: './instruments.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstrumentsPage {
  protected readonly recognizer = inject(RecordingRecognizer);
  protected readonly session = inject(PlayerSession);
}
