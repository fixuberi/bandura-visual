import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PlayerSession } from '../../../session/player-session';

/**
 * «Звук» (W11, W16): one row above the piano-roll — tempo, metronome, voice + its volume (only when the score has a
 * melody), latency calibration. Everything calls PlayerSession; the values come from its `playback` state.
 */
@Component({
  selector: 'app-sound-bar',
  templateUrl: './sound-bar.html',
  styleUrl: './sound-bar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', 'aria-labelledby': 'sound-title' },
})
export class SoundBar {
  protected readonly session = inject(PlayerSession);
  protected readonly hasMelody = computed(() => (this.session.piece()?.timeline.melody.length ?? 0) > 0);
  protected readonly tempoPercent = computed(() => Math.round(this.session.playback().tempoFactor * 100));
  protected readonly voicePercent = computed(() => Math.round(this.session.playback().voiceVolume * 100));
}
