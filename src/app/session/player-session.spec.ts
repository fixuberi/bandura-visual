import { TestBed } from '@angular/core/testing';
import { fixture } from '../../core/fixtures/load';
import { importMusicXml } from '../../core/score';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { PlayerSession } from './player-session';
import { readScoreFile } from './read-score-file';

describe('PlayerSession', () => {
  let session: PlayerSession;
  let transport: SilentTransport;

  beforeEach(() => {
    transport = new SilentTransport(() => 0);
    TestBed.configureTestingModule({ providers: [{ provide: TRANSPORT, useValue: transport }] });
    session = TestBed.inject(PlayerSession);
  });

  const loadDemo = () => session.load('Демо', importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')));

  it('loads a score into a Timeline and the Transport', () => {
    loadDemo();
    const piece = session.piece()!;
    expect(piece.timeline.events.length).toBeGreaterThan(0);
    expect(piece.timeline.missing.length).toBe(1); // F#4
    expect(session.playback().status).toBe('stopped');
    expect(session.error()).toBeNull();
  });

  it('mirrors Transport state through subscribe', async () => {
    loadDemo();
    session.togglePlay();
    await Promise.resolve();
    expect(session.playing()).toBe(true);
    session.setTempo(0.5);
    expect(session.playback().tempoFactor).toBe(0.5);
    session.togglePlay();
    expect(session.playing()).toBe(false);
  });

  it('wires the voice toggle to the Transport', () => {
    loadDemo();
    expect(session.playback().voice).toBe(true);
    session.setVoice(false);
    expect(session.playback().voice).toBe(false);
    session.setVoice(true);
    expect(transport.state().voice).toBe(true);
  });

  it('wires the voice volume to the Transport (clamped, independent of the toggle)', () => {
    loadDemo();
    expect(session.playback().voiceVolume).toBe(1);
    session.setVoiceVolume(0.5);
    expect(transport.state().voiceVolume).toBe(0.5);
    session.setVoice(false);
    expect(session.playback().voiceVolume).toBe(0.5);
    session.setVoiceVolume(9);
    expect(session.playback().voiceVolume).toBe(1.5);
  });

  it('selects, toggles and clears the loop', () => {
    loadDemo();
    session.selectLoop({ from: 2, to: 1 });
    expect(session.loopRange()).toEqual({ from: 1, to: 2 });
    expect(session.loopOn()).toBe(true);
    session.setLoopOn(false);
    expect(session.loopOn()).toBe(false);
    expect(session.loopRange()).toEqual({ from: 1, to: 2 });
    session.setLoopOn(true);
    expect(transport.state().loop).toEqual({ from: 1, to: 2 });
    session.clearLoop();
    expect(session.loopRange()).toBeNull();
    expect(session.loopOn()).toBe(false);
  });

  it('a new piece drops the old loop', () => {
    loadDemo();
    session.selectLoop({ from: 0.5, to: 1 });
    loadDemo();
    expect(session.loopRange()).toBeNull();
    expect(transport.state().loop).toBeNull();
  });

  it('reports unreadable files in Ukrainian', async () => {
    await session.openFile(new File(['x'], 'song.pdf'));
    expect(session.error()).toContain('Не вдалося відкрити «song.pdf»');
    expect(session.piece()).toBeNull();
  });
});

describe('readScoreFile', () => {
  const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

  it('picks the importer by extension', () => {
    const xml = fixture('musicxml/no-time-signature.musicxml');
    expect(readScoreFile('A.MusicXML', bytes(xml)).source).toBe('musicxml');
    expect(readScoreFile('a.xml', bytes(xml)).source).toBe('musicxml');
  });

  it('rejects .mxl and unknown formats with a hint', () => {
    expect(() => readScoreFile('a.mxl', bytes(''))).toThrow(/\.musicxml/);
    expect(() => readScoreFile('a.txt', bytes(''))).toThrow(/невідомий формат/);
  });
});
