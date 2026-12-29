import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AudioCacheService } from './audio-cache.service';

describe('AudioCacheService', () => {
  let service: AudioCacheService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });
    service = TestBed.inject(AudioCacheService);
    service.clear();
  });

  it('almacena, recupera y reutiliza el mismo AudioBuffer por sampleId', () => {
    const fakeBuffer = { duration: 2.0, sampleRate: 44100 } as AudioBuffer;

    expect(service.has('drums-01')).toBeFalse();
    service.set('drums-01', fakeBuffer);

    expect(service.has('drums-01')).toBeTrue();
    expect(service.get('drums-01')).toBe(fakeBuffer);
    expect(service.size).toBe(1);
    expect(service.getCachedIds()).toEqual(['drums-01']);
  });

  it('elimina una entrada individual y limpia toda la caché', () => {
    const bufA = { duration: 2.0 } as AudioBuffer;
    const bufB = { duration: 4.0 } as AudioBuffer;

    service.set('a', bufA);
    service.set('b', bufB);
    expect(service.size).toBe(2);

    expect(service.delete('a')).toBeTrue();
    expect(service.has('a')).toBeFalse();
    expect(service.size).toBe(1);

    service.clear();
    expect(service.size).toBe(0);
    expect(service.get('b')).toBeUndefined();
  });
});
