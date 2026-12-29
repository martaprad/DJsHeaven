import { Injectable, computed, inject, signal } from '@angular/core';
import { AUDIO_STORAGE_PROVIDER } from '../../core/config/audio-storage.config';
import {
  AudioSample,
  SampleCatalog,
  SampleCategory,
  SampleType,
  hasRequiredThirdPartyAttribution,
} from '../../models';

export const SAMPLE_CATEGORIES: readonly { id: SampleCategory; label: string }[] = [
  { id: 'drums', label: 'Drums' },
  { id: 'bass', label: 'Bass' },
  { id: 'synth', label: 'Synth' },
  { id: 'vocals', label: 'Vocals' },
  { id: 'percussion', label: 'Percussion' },
  { id: 'keys', label: 'Keys' },
  { id: 'guitar', label: 'Guitar' },
  { id: 'brass-and-woodwinds', label: 'Brass & Winds' },
  { id: 'strings', label: 'Strings' },
  { id: 'fx', label: 'FX' },
  { id: 'live-sounds', label: 'Live Sounds' },
];

/**
 * Servicio de gestión de la biblioteca de samples y sus metadatos.
 *
 * Responsabilidades:
 * - Cargar el catálogo JSON desde el AudioStorageProvider configurado.
 * - Verificar metadatos mínimos de licencia/autoría para recursos de terceros.
 * - Filtrar por categoría, tipo ('loop' | 'one-shot') y búsqueda por nombre/etiquetas.
 * - Resolver samples por ID en tiempo O(1).
 */
@Injectable({
  providedIn: 'root',
})
export class SampleLibraryService {
  private readonly storageProvider = inject(AUDIO_STORAGE_PROVIDER);

  private readonly samplesSignal = signal<AudioSample[]>([]);
  private readonly loadingSignal = signal<boolean>(false);
  private readonly errorSignal = signal<string | null>(null);

  readonly selectedCategory = signal<SampleCategory | 'all'>('all');
  readonly selectedType = signal<SampleType | 'all'>('all');
  readonly searchQuery = signal<string>('');

  readonly samples = this.samplesSignal.asReadonly();
  readonly loading = this.loadingSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();

  private readonly sampleMap = computed(() => {
    const map = new Map<string, AudioSample>();
    for (const sample of this.samplesSignal()) {
      map.set(sample.id, sample);
    }
    return map;
  });

  readonly filteredSamples = computed(() => {
    return this.filterSamples(
      this.samplesSignal(),
      this.selectedCategory(),
      this.selectedType(),
      this.searchQuery()
    );
  });

  /**
   * Obtiene el catálogo JSON desde el proveedor de almacenamiento externo.
   */
  async loadCatalog(): Promise<AudioSample[]> {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);

    const catalogUrl = this.storageProvider.getCatalogUrl();
    try {
      const response = await fetch(catalogUrl, { mode: 'cors' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} al cargar el catálogo desde ${catalogUrl}`);
      }

      const catalog = (await response.json()) as SampleCatalog;
      const validSamples = this.filterValidSamples(catalog.samples ?? []);
      this.samplesSignal.set(validSamples);
      return validSamples;
    } catch (err) {
      const details = err instanceof Error ? err.message : String(err);
      this.errorSignal.set(
        `No se pudo cargar el catálogo desde ${catalogUrl}. Asegúrate de iniciar el servidor local de audio (node scripts/media-server/server.mjs). Detalle: ${details}`
      );
      return [];
    } finally {
      this.loadingSignal.set(false);
    }
  }

  /** Carga manual de samples en memoria (útil para tests unitarios o fuentes alternativas). */
  setSamples(samples: AudioSample[]): void {
    this.samplesSignal.set(this.filterValidSamples(samples));
    this.errorSignal.set(null);
  }

  /** Busca un sample por su identificador único. */
  getSampleById(sampleId: string): AudioSample | undefined {
    return this.sampleMap().get(sampleId);
  }

  /** Filtra los samples actuales por categoría. */
  filterByCategory(category: SampleCategory | 'all'): AudioSample[] {
    if (category === 'all') return this.samplesSignal();
    return this.samplesSignal().filter((sample) => sample.category === category);
  }

  /** Filtra los samples actuales por tipo ('loop' o 'one-shot'). */
  filterByType(type: SampleType | 'all'): AudioSample[] {
    if (type === 'all') return this.samplesSignal();
    return this.samplesSignal().filter((sample) => sample.type === type);
  }

  /** Busca samples por coincidencias en nombre, categoría o etiquetas. */
  searchSamples(query: string): AudioSample[] {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return this.samplesSignal();

    return this.samplesSignal().filter((sample) => {
      const inName = sample.name.toLowerCase().includes(normalized);
      const inCategory = sample.category.toLowerCase().includes(normalized);
      const inTags = sample.tags?.some((tag) => tag.toLowerCase().includes(normalized)) ?? false;
      return inName || inCategory || inTags;
    });
  }

  private filterSamples(
    samples: AudioSample[],
    category: SampleCategory | 'all',
    type: SampleType | 'all',
    query: string
  ): AudioSample[] {
    const normalizedQuery = query.trim().toLowerCase();

    return samples.filter((sample) => {
      if (category !== 'all' && sample.category !== category) return false;
      if (type !== 'all' && sample.type !== type) return false;
      if (normalizedQuery) {
        const matchesName = sample.name.toLowerCase().includes(normalizedQuery);
        const matchesTags =
          sample.tags?.some((tag) => tag.toLowerCase().includes(normalizedQuery)) ?? false;
        const matchesCategory = sample.category.toLowerCase().includes(normalizedQuery);
        if (!matchesName && !matchesTags && !matchesCategory) return false;
      }
      return true;
    });
  }

  private filterValidSamples(samples: AudioSample[]): AudioSample[] {
    return samples.filter((sample) => {
      if (!hasRequiredThirdPartyAttribution(sample)) {
        console.warn(
          `[SampleLibraryService] Sample externo descartado por metadatos de licencia/autor incompletos: ${sample.id}`
        );
        return false;
      }
      return true;
    });
  }
}
