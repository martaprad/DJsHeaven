import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  AudioSample,
  LoopAudioSample,
  hasRequiredThirdPartyAttribution,
  isLoopSample,
} from '../../models';
import { SampleLibraryService } from '../sample-library/sample-library.service';
import { ProjectService } from './project.service';

describe('ProjectService y referencias entre clips y samples', () => {
  let projectService: ProjectService;
  let sampleLibrary: SampleLibraryService;

  const validLoop: LoopAudioSample = {
    id: 'drums-120',
    name: 'Drums 120',
    url: 'samples/drums/drums-120.wav',
    type: 'loop',
    category: 'drums',
    duration: 2.0,
    originalBpm: 120,
    beats: 4,
    source: 'internal',
    license: 'CC0-1.0',
    author: 'Internal',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });
    projectService = TestBed.inject(ProjectService);
    sampleLibrary = TestBed.inject(SampleLibraryService);
    sampleLibrary.setSamples([validLoop]);
  });

  it('crea proyectos con identificadores únicos para pistas y clips antes de persistir en BD', () => {
    const project = projectService.createNewProject('Proyecto Test', 128, 8);
    expect(project.id).toBeUndefined();
    expect(project.tracks.length).toBeGreaterThanOrEqual(8);

    const trackIds = new Set(project.tracks.map((t) => t.id));
    expect(trackIds.size).toBe(project.tracks.length);

    const clip1 = projectService.addClip(project.tracks[0].id, validLoop, 0);
    const clip2 = projectService.addClip(project.tracks[0].id, validLoop, 4);

    expect(clip1).not.toBeNull();
    expect(clip2).not.toBeNull();
    expect(clip1!.id).not.toBe(clip2!.id);
    expect(clip1!.sampleId).toBe(validLoop.id);
    expect(clip2!.sampleId).toBe(validLoop.id);
  });

  it('resuelve correctamente las referencias entre PlacedClip.sampleId y SampleLibraryService', () => {
    const project = projectService.createNewProject('Refs Test', 120, 4);
    projectService.addClip(project.tracks[0].id, validLoop, 0);

    const referencedIds = projectService.getReferencedSampleIds();
    expect(referencedIds).toEqual([validLoop.id]);

    const resolved = sampleLibrary.getSampleById(referencedIds[0]);
    expect(resolved).toBeDefined();
    expect(isLoopSample(resolved!)).toBeTrue();
  });

  it('exige metadatos de autor, licencia y URL original para samples externos', () => {
    const incompleteThirdParty: AudioSample = {
      id: 'ext-invalid',
      name: 'Unverified Sound',
      url: 'samples/fx/unverified.wav',
      type: 'one-shot',
      category: 'fx',
      duration: 1.0,
      source: 'freesound',
    };

    const completeThirdParty: AudioSample = {
      id: 'ext-valid',
      name: 'Verified Freesound FX',
      url: 'samples/fx/verified.wav',
      type: 'one-shot',
      category: 'fx',
      duration: 1.0,
      source: 'freesound',
      externalId: '123456',
      sourceUrl: 'https://freesound.org/s/123456/',
      license: 'CC0-1.0',
      author: 'ExampleCreator',
    };

    expect(hasRequiredThirdPartyAttribution(incompleteThirdParty)).toBeFalse();
    expect(hasRequiredThirdPartyAttribution(completeThirdParty)).toBeTrue();

    sampleLibrary.setSamples([validLoop, incompleteThirdParty, completeThirdParty]);
    expect(sampleLibrary.getSampleById('ext-invalid')).toBeUndefined();
    expect(sampleLibrary.getSampleById('ext-valid')).toBeDefined();
  });

  it('mueve un clip a otro beat y a otra pista manteniendo la selección activa', () => {
    const project = projectService.createNewProject('Move Test', 120, 4);
    const sourceTrack = project.tracks[0];
    const targetTrack = project.tracks[2];

    const clip = projectService.addClip(sourceTrack.id, validLoop, 0)!;
    projectService.selectClip(sourceTrack.id, clip.id);

    projectService.moveClip(sourceTrack.id, clip.id, targetTrack.id, 6);

    const updated = projectService.project();
    expect(updated.tracks[0].clips.length).toBe(0);
    expect(updated.tracks[2].clips.length).toBe(1);
    expect(updated.tracks[2].clips[0].startBeat).toBe(6);
    expect(projectService.selectedClipRef()).toEqual({
      trackId: targetTrack.id,
      clipId: clip.id,
    });
    expect(projectService.selectedClipContext()?.clip.startBeat).toBe(6);
  });

  it('actualiza duración, beat de inicio y multiplicador de velocidad de un clip dentro de límites válidos', () => {
    const project = projectService.createNewProject('Edit Clip Test', 120, 4);
    const trackId = project.tracks[0].id;
    const clip = projectService.addClip(trackId, validLoop, 0)!;

    projectService.updateClip(trackId, clip.id, {
      startBeat: 4,
      durationBeats: 2,
      playbackRateMultiplier: 1.5,
      volume: 0.7,
    });

    const edited = projectService.project().tracks[0].clips[0];
    expect(edited.startBeat).toBe(4);
    expect(edited.durationBeats).toBe(2);
    expect(edited.playbackRateMultiplier).toBe(1.5);
    expect(edited.volume).toBeCloseTo(0.7, 9);
  });

  it('permite combinar distintos compases por barra y añadir nuevos compases dinámicamente', () => {
    projectService.createNewProject('Polyrhythm Test', 120, 2);
    expect(projectService.totalBeats()).toBe(8);

    projectService.setBarTimeSignature(1, [3, 4]);
    expect(projectService.totalBeats()).toBe(7);

    projectService.addBar([2, 4]);
    expect(projectService.totalBars()).toBe(3);
    expect(projectService.totalBeats()).toBe(9);
  });

  it('permite renombrar una pista nueva o existente sin aceptar nombres vacíos', () => {
    projectService.createNewProject('Rename Test', 120, 4);
    const created = projectService.addTrack('Track 9');
    expect(created.name).toBe('Track 9');

    projectService.updateTrack(created.id, { name: '  Coros Eurodance  ' });
    expect(projectService.tracks().find((t) => t.id === created.id)?.name).toBe(
      'Coros Eurodance'
    );

    projectService.updateTrack(created.id, { name: '   ' });
    expect(projectService.tracks().find((t) => t.id === created.id)?.name).toBe(
      'Coros Eurodance'
    );
  });
});
