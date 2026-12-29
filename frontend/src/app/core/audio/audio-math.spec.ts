import {
  beatsToSeconds,
  getAdjustedDuration,
  getBarDurationBeats,
  getBeatDuration,
  getClipStartTime,
  getPlaybackRate,
  getPositionAtBeat,
  getProjectBarLayouts,
  getTotalBeats,
  secondsToBeats,
} from './audio-math';

describe('audio-math utilities', () => {
  describe('getBeatDuration', () => {
    it('calcula 0.5 segundos por beat a 120 BPM', () => {
      expect(getBeatDuration(120)).toBeCloseTo(0.5, 9);
    });

    it('calcula 0.46875 segundos por beat a 128 BPM', () => {
      expect(getBeatDuration(128)).toBeCloseTo(0.46875, 9);
    });

    it('lanza RangeError para BPM <= 0, NaN o Infinity', () => {
      expect(() => getBeatDuration(0)).toThrowError(RangeError);
      expect(() => getBeatDuration(-120)).toThrowError(RangeError);
      expect(() => getBeatDuration(Number.NaN)).toThrowError(RangeError);
      expect(() => getBeatDuration(Number.POSITIVE_INFINITY)).toThrowError(RangeError);
      expect(() => getBeatDuration(Number.NEGATIVE_INFINITY)).toThrowError(RangeError);
    });
  });

  describe('getPlaybackRate', () => {
    it('devuelve 1 cuando originalBpm y targetBpm son iguales', () => {
      expect(getPlaybackRate(120, 120)).toBeCloseTo(1, 9);
    });

    it('calcula correctamente targetBpm / originalBpm (140 / 120)', () => {
      expect(getPlaybackRate(120, 140)).toBeCloseTo(140 / 120, 9);
    });

    it('valida BPMs inválidos en ambos parámetros', () => {
      expect(() => getPlaybackRate(0, 120)).toThrowError(RangeError);
      expect(() => getPlaybackRate(120, -10)).toThrowError(RangeError);
      expect(() => getPlaybackRate(Number.NaN, 120)).toThrowError(RangeError);
      expect(() => getPlaybackRate(120, Number.POSITIVE_INFINITY)).toThrowError(RangeError);
    });
  });

  describe('getAdjustedDuration y sincronización de loops (120 BPM -> 140 BPM)', () => {
    it('un loop de 4 beats grabado a 120 BPM (2.0s) reproducido a 140 BPM dura ~1.714285714s', () => {
      const originalBpm = 120;
      const targetBpm = 140;
      const beats = 4;
      const originalDuration = beats * getBeatDuration(originalBpm); // 2.0 s

      const playbackRate = getPlaybackRate(originalBpm, targetBpm);
      const adjustedDuration = getAdjustedDuration(originalDuration, playbackRate);
      const musicalDurationAtTargetBpm = beatsToSeconds(beats, targetBpm);

      expect(originalDuration).toBeCloseTo(2.0, 9);
      expect(adjustedDuration).toBeCloseTo(1.714285714, 9);
      expect(adjustedDuration).toBeCloseTo(musicalDurationAtTargetBpm, 9);
    });

    it('valida entradas inválidas en getAdjustedDuration', () => {
      expect(() => getAdjustedDuration(0, 1)).toThrowError(RangeError);
      expect(() => getAdjustedDuration(2, 0)).toThrowError(RangeError);
      expect(() => getAdjustedDuration(-2, 1)).toThrowError(RangeError);
      expect(() => getAdjustedDuration(2, Number.NaN)).toThrowError(RangeError);
    });
  });

  describe('conversión entre beats y segundos', () => {
    it('convierte startBeat a segundos con getClipStartTime', () => {
      expect(getClipStartTime(0, 120)).toBe(0);
      expect(getClipStartTime(4, 120)).toBeCloseTo(2.0, 9);
      expect(getClipStartTime(8, 128)).toBeCloseTo(3.75, 9);
    });

    it('rechaza startBeat negativo o no finito', () => {
      expect(() => getClipStartTime(-1, 120)).toThrowError(RangeError);
      expect(() => getClipStartTime(Number.NaN, 120)).toThrowError(RangeError);
    });

    it('es simétrica entre beatsToSeconds y secondsToBeats', () => {
      const seconds = beatsToSeconds(6, 140);
      expect(secondsToBeats(seconds, 140)).toBeCloseTo(6, 9);
    });

    it('calcula total de beats en compás 4/4', () => {
      expect(getTotalBeats(8, [4, 4])).toBe(32);
    });

    it('soporta múltiples compases (4/4, 3/4, 6/8) en la misma línea temporal', () => {
      expect(getBarDurationBeats([4, 4])).toBe(4);
      expect(getBarDurationBeats([3, 4])).toBe(3);
      expect(getBarDurationBeats([6, 8])).toBe(3);

      const layouts = getProjectBarLayouts(3, [4, 4], [
        [4, 4],
        [3, 4],
        [6, 8],
      ]);

      expect(layouts.map((b) => b.startBeat)).toEqual([0, 4, 7]);
      expect(getTotalBeats(3, [4, 4], [[4, 4], [3, 4], [6, 8]])).toBe(10);

      // Beat 5 cae en Bar 2 (compás 3/4, pulso 2)
      const posBar2 = getPositionAtBeat(5, layouts);
      expect(posBar2.barNumber).toBe(2);
      expect(posBar2.pulseInBar).toBeCloseTo(2, 6);
      expect(posBar2.timeSignature).toEqual([3, 4]);

      // Beat 8 cae en Bar 3 (compás 6/8 -> 1 negra = 2 corcheas -> pulso 3)
      const posBar3 = getPositionAtBeat(8, layouts);
      expect(posBar3.barNumber).toBe(3);
      expect(posBar3.pulseInBar).toBeCloseTo(3, 6);
      expect(posBar3.timeSignature).toEqual([6, 8]);
    });
  });
});
