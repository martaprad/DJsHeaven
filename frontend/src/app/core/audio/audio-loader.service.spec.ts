import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AudioSample } from '../../models';
import {
  AUDIO_STORAGE_PROVIDER,
  HttpAudioStorageProvider,
} from '../config/audio-storage.config';
import { AudioCacheService } from './audio-cache.service';
import { AudioLoadError, AudioLoaderService } from './audio-loader.service';

describe('AudioLoaderService', () => {
  let loader: AudioLoaderService;
  let cache: AudioCacheService;

  const sampleFixture: AudioSample = {
    id: 'drums-test-120',
    name: 'Test Drum Loop',
    url: 'samples/drums/drums-test-120.wav',
    type: 'loop',
    category: 'drums',
    duration: 2.0,
    originalBpm: 120,
    beats: 4,
    source: 'internal',
    license: 'CC0-1.0',
    author: 'Test',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: AUDIO_STORAGE_PROVIDER,
          useValue: new HttpAudioStorageProvider('http://media.test:4100'),
        },
      ],
    });
    loader = TestBed.inject(AudioLoaderService);
    cache = TestBed.inject(AudioCacheService);
    cache.clear();
  });

  it('descarga, decodifica y almacena en caché un sample sin repetir descargas', async () => {
    const decodedBuffer = { duration: 2.0 } as AudioBuffer;
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })
    );
    const fakeCtx = {
      decodeAudioData: jasmine.createSpy('decodeAudioData').and.resolveTo(decodedBuffer),
    } as unknown as BaseAudioContext;

    const first = await loader.loadSample(sampleFixture, fakeCtx);
    const second = await loader.loadSample(sampleFixture, fakeCtx);

    expect(first).toBe(decodedBuffer);
    expect(second).toBe(decodedBuffer);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://media.test:4100/samples/drums/drums-test-120.wav',
      { mode: 'cors' }
    );
    expect(cache.has(sampleFixture.id)).toBeTrue();
  });

  it('evita descargas simultáneas duplicadas para el mismo sampleId', async () => {
    const decodedBuffer = { duration: 2.0 } as AudioBuffer;
    let resolveFetch!: (value: Response) => void;
    const fetchSpy = spyOn(window, 'fetch').and.returnValue(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })
    );
    const fakeCtx = {
      decodeAudioData: jasmine.createSpy('decodeAudioData').and.resolveTo(decodedBuffer),
    } as unknown as BaseAudioContext;

    const p1 = loader.loadSample(sampleFixture, fakeCtx);
    const p2 = loader.loadSample(sampleFixture, fakeCtx);

    expect(loader.activeDownloadsCount).toBe(1);
    resolveFetch(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(decodedBuffer);
    expect(r2).toBe(decodedBuffer);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(loader.activeDownloadsCount).toBe(0);
  });

  it('lanza AudioLoadError con código HTTP_ERROR si el servidor responde 404', async () => {
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 404 }));
    const fakeCtx = {
      decodeAudioData: jasmine.createSpy('decodeAudioData'),
    } as unknown as BaseAudioContext;

    await expectAsync(loader.loadSample(sampleFixture, fakeCtx)).toBeRejectedWithError(
      AudioLoadError,
      /HTTP 404/
    );
  });

  it('lanza AudioLoadError con código CORS_OR_NETWORK si fetch falla por red o CORS', async () => {
    spyOn(window, 'fetch').and.rejectWith(new TypeError('Failed to fetch'));
    const fakeCtx = {
      decodeAudioData: jasmine.createSpy('decodeAudioData'),
    } as unknown as BaseAudioContext;

    try {
      await loader.loadSample(sampleFixture, fakeCtx);
      fail('Debería haber lanzado AudioLoadError');
    } catch (err) {
      expect(err instanceof AudioLoadError).toBeTrue();
      expect((err as AudioLoadError).code).toBe('CORS_OR_NETWORK');
    }
  });

  it('lanza AudioLoadError con código DECODE_ERROR si decodeAudioData falla', async () => {
    spyOn(window, 'fetch').and.resolveTo(new Response(new Uint8Array([0, 0]), { status: 200 }));
    const fakeCtx = {
      decodeAudioData: jasmine
        .createSpy('decodeAudioData')
        .and.rejectWith(new DOMException('Invalid audio data', 'EncodingError')),
    } as unknown as BaseAudioContext;

    try {
      await loader.loadSample(sampleFixture, fakeCtx);
      fail('Debería haber lanzado AudioLoadError');
    } catch (err) {
      expect(err instanceof AudioLoadError).toBeTrue();
      expect((err as AudioLoadError).code).toBe('DECODE_ERROR');
    }
  });
});
