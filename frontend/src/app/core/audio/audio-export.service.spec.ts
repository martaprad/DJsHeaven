import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ProjectService } from '../../features/project/project.service';
import { SampleLibraryService } from '../../features/sample-library/sample-library.service';
import { LoopAudioSample } from '../../models';
import { AudioCacheService } from './audio-cache.service';
import { AudioExportService, encodeAudioBufferToWav } from './audio-export.service';
import { AudioLoaderService } from './audio-loader.service';

describe('AudioExportService y encodeAudioBufferToWav', () => {
  it('codifica un AudioBuffer estéreo a WAV PCM de 16 bits con cabecera RIFF/WAVE exacta', () => {
    const sampleRate = 44100;
    const length = 100;
    const left = new Float32Array(length).fill(0.5);
    const right = new Float32Array(length).fill(-0.5);

    const fakeBuffer = {
      numberOfChannels: 2,
      sampleRate,
      length,
      getChannelData: (ch: number) => (ch === 0 ? left : right),
    } as unknown as AudioBuffer;

    const wav = encodeAudioBufferToWav(fakeBuffer);
    const view = new DataView(wav);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...new Uint8Array(wav, start, len));

    expect(wav.byteLength).toBe(44 + length * 2 * 2);
    expect(ascii(0, 4)).toBe('RIFF');
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(sampleRate);
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(length * 4);
    expect(view.getInt16(44, true)).toBeGreaterThan(16000);
    expect(view.getInt16(46, true)).toBeLessThan(-16000);
  });

  it('renderiza un proyecto con múltiples compases (4/4 + 3/4) en OfflineAudioContext con duración exacta', async () => {
    const fakeLoader = jasmine.createSpyObj<AudioLoaderService>('AudioLoaderService', [
      'preloadSamples',
    ]);
    fakeLoader.preloadSamples.and.resolveTo(new Map());

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AudioLoaderService, useValue: fakeLoader },
      ],
    });

    const exportService = TestBed.inject(AudioExportService);
    const projectService = TestBed.inject(ProjectService);
    const sampleLibrary = TestBed.inject(SampleLibraryService);
    const audioCache = TestBed.inject(AudioCacheService);

    audioCache.clear();

    const loop: LoopAudioSample = {
      id: 'export-loop-120',
      name: 'Export Test Loop',
      url: 'samples/drums/export-loop-120.wav',
      type: 'loop',
      category: 'drums',
      duration: 2.0,
      originalBpm: 120,
      beats: 4,
      source: 'internal',
      license: 'CC0-1.0',
      author: 'Test',
    };
    sampleLibrary.setSamples([loop]);

    // Creamos un AudioBuffer real en memoria para el OfflineAudioContext
    const helperCtx = new OfflineAudioContext(1, 22050, 22050);
    const realBuffer = helperCtx.createBuffer(1, 22050, 22050);
    realBuffer.getChannelData(0).fill(0.25);
    audioCache.set(loop.id, realBuffer);

    // 2 barras: Bar 1 en 4/4 (4 beats) + Bar 2 en 3/4 (3 beats) = 7 beats = 3.5s a 120 BPM
    const project = projectService.createNewProject('Mix Export', 120, 2);
    projectService.setBarTimeSignature(1, [3, 4]);
    projectService.addClip(project.tracks[0].id, loop, 0);

    const rendered = await exportService.renderProjectToAudioBuffer(
      projectService.project(),
      22050
    );

    expect(rendered.numberOfChannels).toBe(2);
    expect(rendered.duration).toBeCloseTo(3.5, 2);
  });
});
