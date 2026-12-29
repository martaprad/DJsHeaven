import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { AuthService } from './features/auth/auth.service';
import { SampleLibraryService } from './features/sample-library/sample-library.service';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const library = TestBed.inject(SampleLibraryService);
    spyOn(library, 'loadCatalog').and.resolveTo([]);
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'restoreSession').and.resolveTo(false);
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render DJsHeaven Studio header', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('DJsHeaven Studio');
  });
});
