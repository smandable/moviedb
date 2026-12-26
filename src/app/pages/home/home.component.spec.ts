import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule, HttpTestingController, } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { PLATFORM_ID } from '@angular/core';
import { HomeComponent } from './home.component';
import { MovieService, Movie } from '@services/movie.service';
import { FileService } from '@services/file.service';
import { environment } from '@env/environment';
import { of, throwError } from 'rxjs';
import { GridApi } from 'ag-grid-community';

describe('HomeComponent', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;
  let movieService: MovieService;
  let fileService: FileService;
  let httpMock: HttpTestingController;

  const mockMovies: Movie[] = [
    {
      id: 1,
      title: 'Test Movie',
      dimensions: '1920x1080',
      duration: 3600,
      filesize: 1048576,
      date_created: '2024-01-01',
      duplicate: false,
      isLarger: '',
    },
    {
      id: 2,
      title: 'Another Movie',
      dimensions: '1280x720',
      duration: 7200,
      filesize: 2097152,
      date_created: '2024-01-02',
      duplicate: true,
      isLarger: 'isLarger',
    },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HomeComponent,
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      providers: [
        provideTranslateService(),
        MovieService,
        FileService,
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    movieService = TestBed.inject(MovieService);
    fileService = TestBed.inject(FileService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should initialize with empty rowData', () => {
    expect(component.rowData).toEqual([]);
    expect(component.totalItems).toBe(0);
  });

  describe('loadMovies', () => {
    it('should populate rowData and totalItems on success', () => {
      vi.spyOn(movieService, 'getAllMovies').mockReturnValue(of(mockMovies));

      component.loadMovies();

      expect(component.rowData.length).toBe(2);
      expect(component.totalItems).toBe(2);
      expect(component.rowData[0].title).toBe('Test Movie');
    });

    it('should parse string filesize and duration values', () => {
      const moviesWithStrings = [
        {
          ...mockMovies[0],
          filesize: '2048' as any,
          duration: '90.5' as any,
        },
      ];
      vi.spyOn(movieService, 'getAllMovies').mockReturnValue(of(moviesWithStrings));

      component.loadMovies();

      expect(component.rowData[0].filesize).toBe(2048);
      expect(component.rowData[0].duration).toBe(91); // Math.round(90.5)
    });

    it('should log error on failure', () => {
      vi.spyOn(movieService, 'getAllMovies').mockReturnValue(throwError(() => new Error('Network error')));
      vi.spyOn(console, 'error').mockReturnValue(undefined as never);

      component.loadMovies();

      expect(console.error).toHaveBeenCalledWith('Failed to load movies:', expect.any(Error));
    });
  });

  describe('deleteRow', () => {
    beforeEach(() => {
      component.rowData = [...mockMovies];
      component.totalItems = mockMovies.length;
    });

    it('should not delete if user cancels confirm', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      vi.spyOn(movieService, 'deleteRow').mockReturnValue(undefined as never);

      component.deleteRow(mockMovies[0]);

      expect(movieService.deleteRow).not.toHaveBeenCalled();
    });

    it('should remove the movie from rowData on success', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      vi.spyOn(movieService, 'deleteRow').mockReturnValue(of({ success: true }));

      component.deleteRow(mockMovies[0]);

      expect(component.rowData.length).toBe(1);
      expect(component.rowData[0].id).toBe(2);
      expect(component.totalItems).toBe(1);
    });

    it('should alert on delete failure', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      vi.spyOn(movieService, 'deleteRow').mockReturnValue(throwError(() => new Error('Delete failed')));
      vi.spyOn(window, 'alert').mockReturnValue(undefined as never);
      vi.spyOn(console, 'error').mockReturnValue(undefined as never);

      component.deleteRow(mockMovies[0]);

      expect(window.alert).toHaveBeenCalledWith('Failed to delete row: Delete failed');
    });
  });

  describe('onCellValueChanged', () => {
    it('should call updateRow when value changes', () => {
      vi.spyOn(movieService, 'updateRow').mockReturnValue(of({ success: true }));

      component.onCellValueChanged({
        data: { id: 1 },
        colDef: { field: 'title' },
        newValue: 'New Title',
        oldValue: 'Old Title',
      });

      expect(movieService.updateRow).toHaveBeenCalledWith(1, 'title', 'New Title');
    });

    it('should not call updateRow when value is unchanged', () => {
      vi.spyOn(movieService, 'updateRow').mockReturnValue(undefined as never);

      component.onCellValueChanged({
        data: { id: 1 },
        colDef: { field: 'title' },
        newValue: 'Same',
        oldValue: 'Same',
      });

      expect(movieService.updateRow).not.toHaveBeenCalled();
    });
  });

  describe('editing a row the title filter found', () => {
    // ag-grid does not re-run its filter after a cell edit, so a row whose
    // new title no longer matched the search stayed in the results until the
    // search was typed again. Rendered with the real grid: that is the
    // behaviour under test.
    const waitFor = async (check: () => boolean): Promise<void> => {
      for (let i = 0; i < 100 && !check(); i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };
    const api = () => (component as unknown as { gridApi?: GridApi<Movie> }).gridApi;
    const shownTitles = (): string[] => {
      const titles: string[] = [];
      api()!.forEachNodeAfterFilterAndSort((node) => titles.push(node.data!.title));
      return titles;
    };
    const searchTitles = async (text: string): Promise<void> => {
      vi.spyOn(movieService, 'getAllMovies').mockReturnValue(of([
        ...mockMovies,
        { ...mockMovies[0], id: 3, title: 'Movie Night' },
      ]));
      fixture.detectChanges();
      await waitFor(() => !!api() && api()!.getDisplayedRowCount() === 3);
      await api()!.setColumnFilterModel('title', { filterType: 'text', type: 'contains', filter: text });
      api()!.onFilterChanged();
      // The grid calls its handlers a tick later: wait for the page's own
      // "sort by title while searching" to land.
      await waitFor(() => api()!.getColumnState().some((c) => c.colId === 'title' && c.sort === 'asc'));
    };
    /** Commit a title edit the way the grid's editor does, and let the save's handler run. */
    const editTitle = async (id: string, title: string): Promise<void> => {
      api()!.getRowNode(id)!.setDataValue('title', title);
      await waitFor(() => vi.mocked(movieService.updateRow).mock.calls.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
    };

    it('drops the row from the results once its saved title no longer matches', async () => {
      vi.spyOn(movieService, 'updateRow').mockReturnValue(of({ success: true }));
      await searchTitles('Movie');
      expect(shownTitles()).toEqual(['Another Movie', 'Movie Night', 'Test Movie']);

      await editTitle('2', 'Another Film');

      expect(movieService.updateRow).toHaveBeenCalledWith(2, 'title', 'Another Film');
      expect(shownTitles()).toEqual(['Movie Night', 'Test Movie']);
      expect(component.resultsCount).toBe(2);
    });

    it('keeps a row that still matches, moved to where its new title sorts', async () => {
      vi.spyOn(movieService, 'updateRow').mockReturnValue(of({ success: true }));
      await searchTitles('Movie');

      await editTitle('2', 'Zebra Movie');

      expect(shownTitles()).toEqual(['Movie Night', 'Test Movie', 'Zebra Movie']);
    });

    it('leaves the results alone when the save fails', async () => {
      vi.spyOn(movieService, 'updateRow').mockReturnValue(throwError(() => new Error('nope')));
      vi.spyOn(window, 'alert').mockReturnValue(undefined);
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      await searchTitles('Movie');

      await editTitle('2', 'Another Film');

      // still listed, so the unsaved edit can be seen and retried
      expect(shownTitles().length).toBe(3);
    });
  });

  describe('actions column', () => {
    const renderActions = (movie: object): HTMLElement => {
      const col = component.columnDefs.find((c) => c.colId === 'actions')!;
      return (col.cellRenderer as (p: unknown) => HTMLElement)({ data: movie });
    };

    it('renders trash, Finder search, and drive-index icons on every row', () => {
      const el = renderActions({ id: 1, title: 'Galaxy Quest Chronicles # 03' });

      expect(el.querySelectorAll('[role="button"]').length).toBe(3);
      expect(el.querySelector('.fa-hard-drive')).toBeTruthy();
      expect(el.querySelector('.fa-magnifying-glass')).toBeTruthy();
    });

    it('drive-index icon opens the modal with the base title', () => {
      const spy = vi.spyOn(component, 'openDriveIndexModal').mockReturnValue(undefined as never);
      const el = renderActions({ id: 1, title: 'Galaxy Quest Chronicles # 03' });

      (el.querySelector('.fa-hard-drive') as HTMLElement).click();

      expect(spy).toHaveBeenCalledWith('Galaxy Quest Chronicles');
    });
  });

  describe('title filter menu', () => {
    // The second condition's "Contains" default reaches into ag-grid's
    // TextFilter internals (its eTypes pickers): this renders the real grid
    // so an upgrade that renames them fails here instead of quietly
    // reverting the menu to "Begins with" twice.
    const waitFor = async (check: () => boolean): Promise<void> => {
      for (let i = 0; i < 100 && !check(); i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };

    it('opens with the second condition on Contains without changing the applied filter', async () => {
      vi.spyOn(movieService, 'getAllMovies').mockReturnValue(of(mockMovies));
      fixture.detectChanges();
      const api = () => (component as unknown as {
        gridApi?: GridApi<Movie>;
      }).gridApi;
      await waitFor(() => !!api());

      const filter = (await api()!.getColumnFilterInstance('title')) as unknown as {
        onFloatingFilterChanged(type: string, value: string): void;
        getConditionType(position: number): string | null;
      };
      filter.onFloatingFilterChanged('contains', 'Movie');
      expect(filter.getConditionType(1)).toBe('startsWith');

      api()!.showColumnFilter('title');
      await waitFor(() => filter.getConditionType(1) === 'contains');

      expect(filter.getConditionType(0)).toBe('contains');
      expect(filter.getConditionType(1)).toBe('contains');
      expect(api()!.getFilterModel()).toEqual({
        title: { filterType: 'text', type: 'contains', filter: 'Movie' },
      });
    });
  });

  describe('ngOnDestroy', () => {
    it('should clean up resources', () => {
      component.ngOnInit();
      component.ngOnDestroy();
      // Should not throw
      expect(component).toBeTruthy();
    });
  });
});
