import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ProjectService } from '../../features/project/project.service';
import { SampleLibraryService } from '../../features/sample-library/sample-library.service';
import { AudioSample, LoopAudioSample, OneShotAudioSample, PlacedClip } from '../../models';
import { AudioCacheService } from './audio-cache.service';
import { AudioEngineService } from './audio-engine.service';
import { AudioLoaderService } from './audio-loader.service';
import { SchedulerService, computeClipPlaybackTiming } from './scheduler.service';

describe('SchedulerService y computeClipPlaybackTiming', () => {
  const loop120: LoopAudioSample = {
    id: 'loop-drums-120',
    name: 'Drum Loop 120',
    url: 'samples/drums/loop-drums-120.wav',
    type: 'loop',
    category: 'drums',
    duration: 2.0,
    originalBpm: 120,
    beats: 4,
    source: 'internal',
    license: 'CC0-1.0',
    author: 'Test',
  };

  const oneShotFx: OneShotAudioSample = {
    id: 'fx-hit',
    name: 'Impact Hit',
    url: 'samples/fx/fx-hit.wav',
    type: 'one-shot',
    category: 'fx',
    duration: 1.2,
    source: 'internal',
    license: 'CC0-1.0',
    author: 'Test',
  };

  describe('computeClipPlaybackTiming', () => {
    it('sincroniza un loop de 4 beats (120 BPM) reproducido a 140 BPM en ~1.714285714s', () => {
      const clip: PlacedClip = {
        id: 'clip-1',
        sampleId: loop120.id,
        startBeat: 0,
        durationBeats: 4,
        volume: 1,
        muted: false,
      };

      const timing = computeClipPlaybackTiming(clip, loop120, 140, 2.0);

      expect(timing.playbackRate).toBeCloseTo(140 / 120, 9);
      expect(timing.adjustedSampleDurationSeconds).toBeCloseTo(1.714285714, 9);
      expect(timing.musicalDurationSeconds).toBeCloseTo(1.714285714, 9);
      expect(timing.effectivePlayDurationSeconds).toBeCloseTo(
        timing.musicalDurationSeconds,
        9
      );
    });

    it('mantiene playbackRate = 1 para samples de tipo one-shot aunque cambie el BPM', () => {
      const clip: PlacedClip = {
        id: 'clip-fx',
        sampleId: oneShotFx.id,
        startBeat: 4,
        durationBeats: 4,
        volume: 1,
        muted: false,
      };

      const timing = computeClipPlaybackTiming(clip, oneShotFx, 140, 1.2);
      expect(timing.playbackRate).toBe(1);
      expect(timing.adjustedSampleDurationSeconds).toBeCloseTo(1.2, 9);
      expect(timing.effectivePlayDurationSeconds).toBeCloseTo(1.2, 9);
    });

    it('recorta la duración efectiva si durationBeats es más corto que el audio físico para evitar solapamientos', () => {
      const clip: PlacedClip = {
        id: 'clip-short',
        sampleId: loop120.id,
        startBeat: 0,
        durationBeats: 2, // 1.0s a 120 BPM frente a 2.0s del loop
        volume: 1,
        muted: false,
      };

      const timing = computeClipPlaybackTiming(clip, loop120, 120, 2.0);
      expect(timing.musicalDurationSeconds).toBeCloseTo(1.0, 9);
      expect(timing.effectivePlayDurationSeconds).toBeCloseTo(1.0, 9);
    });

    it('aplica playbackRateMultiplier individual del clip tanto en loops como en one-shots', () => {
      const doubleSpeedLoop: PlacedClip = {
        id: 'clip-fast-loop',
        sampleId: loop120.id,
        startBeat: 0,
        durationBeats: 4,
        volume: 1,
        muted: false,
        playbackRateMultiplier: 2,
      };
      const halfSpeedOneShot: PlacedClip = {
        id: 'clip-slow-fx',
        sampleId: oneShotFx.id,
        startBeat: 0,
        durationBeats: 8,
        volume: 1,
        muted: false,
        playbackRateMultiplier: 0.5,
      };

      const loopTiming = computeClipPlaybackTiming(doubleSpeedLoop, loop120, 120, 2.0);
      expect(loopTiming.playbackRate).toBeCloseTo(2.0, 9);
      expect(loopTiming.adjustedSampleDurationSeconds).toBeCloseTo(1.0, 9);

      const fxTiming = computeClipPlaybackTiming(halfSpeedOneShot, oneShotFx, 140, 1.2);
      expect(fxTiming.playbackRate).toBeCloseTo(0.5, 9);
      expect(fxTiming.adjustedSampleDurationSeconds).toBeCloseTo(2.4, 9);
    });
  });

  describe('SchedulerService lifecycle y programación lookahead', () => {
    let scheduler: SchedulerService;
    let projectService: ProjectService;
    let sampleLibrary: SampleLibraryService;
    let audioCache: AudioCacheService;
    let fakeEngine: jasmine.SpyObj<AudioEngineService>;
    let fakeLoader: jasmine.SpyObj<AudioLoaderService>;
    let mockNow = 10.0;

    beforeEach(() => {
      mockNow = 10.0;

      fakeEngine = jasmine.createSpyObj<AudioEngineService>('AudioEngineService', [
        'ensureContextRunning',
        'getCurrentTime',
        'setMasterVolume',
        'syncAllTracksMix',
        'scheduleClipPlayback',
        'stopAllActiveSources',
        'previewSample',
      ]);
      fakeEngine.ensureContextRunning.and.resolveTo({} as AudioContext);
      fakeEngine.getCurrentTime.and.callFake(() => mockNow);

      fakeLoader = jasmine.createSpyObj<AudioLoaderService>('AudioLoaderService', [
        'preloadSamples',
        'loadSample',
      ]);
      fakeLoader.preloadSamples.and.resolveTo(new Map());

      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          { provide: AudioEngineService, useValue: fakeEngine },
          { provide: AudioLoaderService, useValue: fakeLoader },
        ],
      });

      scheduler = TestBed.inject(SchedulerService);
      projectService = TestBed.inject(ProjectService);
      sampleLibrary = TestBed.inject(SampleLibraryService);
      audioCache = TestBed.inject(AudioCacheService);

      audioCache.clear();
      sampleLibrary.setSamples([loop120 as AudioSample, oneShotFx as AudioSample]);
      audioCache.set(loop120.id, { duration: 2.0 } as AudioBuffer);
      audioCache.set(oneShotFx.id, { duration: 1.2 } as AudioBuffer);
    });

    afterEach(() => {
      scheduler.stop();
    });

    it('precarga samples antes de reproducir y programa el clip en beat 0 con el playbackRate correcto', async () => {
      const project = projectService.createNewProject('Test Sync', 140, 4);
      const trackId = project.tracks[0].id;
      projectService.addClip(trackId, loop120, 0);

      await scheduler.play();

      expect(fakeLoader.preloadSamples).toHaveBeenCalledTimes(1);
      expect(scheduler.playbackState()).toBe('playing');
      expect(fakeEngine.scheduleClipPlayback).toHaveBeenCalledTimes(1);

      const scheduledArgs = fakeEngine.scheduleClipPlayback.calls.mostRecent().args[0];
      expect(scheduledArgs.playbackRate).toBeCloseTo(140 / 120, 9);
      expect(scheduledArgs.durationSeconds).toBeCloseTo(1.714285714, 9);
    });

    it('al cambiar el BPM en caliente detiene nodos previos y reprograma sin duplicar eventos', async () => {
      const project = projectService.createNewProject('Test BPM Change', 120, 4);
      const trackId = project.tracks[0].id;
      projectService.addClip(trackId, loop120, 0);

      await scheduler.play();
      fakeEngine.stopAllActiveSources.calls.reset();
      fakeEngine.scheduleClipPlayback.calls.reset();

      // Avanzamos el reloj 0.5s (1 beat a 120 BPM) y cambiamos a 140 BPM
      mockNow = 10.535;
      projectService.setBpm(140);
      scheduler.onBpmChanged(140);

      expect(fakeEngine.stopAllActiveSources).toHaveBeenCalledTimes(1);
      expect(scheduler.playbackState()).toBe('playing');
      // Debe reprogramar el tramo restante del clip en curso al nuevo playbackRate
      expect(fakeEngine.scheduleClipPlayback).toHaveBeenCalledTimes(1);
      const reprogrammed = fakeEngine.scheduleClipPlayback.calls.mostRecent().args[0];
      expect(reprogrammed.playbackRate).toBeCloseTo(140 / 120, 9);
      expect(reprogrammed.offsetSeconds).toBeGreaterThan(0);
    });

    it('gestiona Pause y Stop conservando o reiniciando el beat actual', async () => {
      const project = projectService.createNewProject('Test Transport', 120, 4);
      projectService.addClip(project.tracks[0].id, loop120, 0);

      await scheduler.play();
      mockNow = 11.035; // 1.0s después del inicio -> 2 beats a 120 BPM
      scheduler.pause();

      expect(scheduler.playbackState()).toBe('paused');
      expect(scheduler.currentBeat()).toBeCloseTo(2.0, 2);

      scheduler.stop();
      expect(scheduler.playbackState()).toBe('stopped');
      expect(scheduler.currentBeat()).toBe(0);
    });
  });
});
