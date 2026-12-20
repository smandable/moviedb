import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController, } from '@angular/common/http/testing';
import { FileService, NormalizedFile, ProcessFilesResponse, } from './file.service';
import { environment } from '@env/environment';

describe('FileService', () => {
  let service: FileService;
  let httpMock: HttpTestingController;
  const baseUrl = environment.apiBaseUrl;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [FileService],
    });
    service = TestBed.inject(FileService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('sends the CSRF header on every request', () => {
    // rename, process, edit, Finder search and cast merges are server-gated;
    // the read-only calls send it too, so no call site has to choose
    const calls: Array<[
      string,
      () => void
    ]> = [
      ['checkFileNamesToNormalize.php', () => service.checkFileNamesToNormalize('/test').subscribe()],
      ['renameTheFilesToNormalize.php', () => service.renameTheFilesToNormalize([]).subscribe()],
      ['processFilesForDB.php', () => service.processFilesForDB('/test').subscribe()],
      ['openExternalDriveSearch.php', () => service.openExternalDriveSearch('q').subscribe()],
      ['normalizeName.php', () => service.normalizeName('x', false).subscribe()],
      ['castNames.php', () => service.getCastNames('/test', ['Marla Vex']).subscribe()],
      ['editCurrentRow.php', () => service.updateRow(1, { dimensions: '', filesize: 0, duration: 0 }).subscribe()],
    ];
    for (const [endpoint, call] of calls) {
      call();
      const req = httpMock.expectOne(`${baseUrl}${endpoint}`);
      expect(req.request.headers.get('X-Requested-With'), endpoint).toBe('XMLHttpRequest');
      req.flush({});
    }
  });

  describe('checkFileNamesToNormalize', () => {
    it('should POST directory and return normalized files', () => {
      const mockResponse = {
        files: [
          {
            path: '/test',
            originalFileName: 'My File.mp4',
            newFileName: 'my-file.mp4',
            fileExtension: 'mp4',
            fileNameNoExtension: 'my-file',
            needsNormalization: true,
            status: 'Needs Renaming',
          },
        ] as NormalizedFile[],
      };

      service.checkFileNamesToNormalize('/test').subscribe((res) => {
        expect(res.files.length).toBe(1);
        expect(res.files[0].needsNormalization).toBe(true);
      });

      const req = httpMock.expectOne(`${baseUrl}checkFileNamesToNormalize.php`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ directory: '/test' });
      req.flush(mockResponse);
    });

    it('asks for a recursive video-only scan when told to', () => {
      service.checkFileNamesToNormalize('/lib', true, true).subscribe();
      const req = httpMock.expectOne(`${baseUrl}checkFileNamesToNormalize.php`);
      expect(req.request.body).toEqual({ directory: '/lib', videoOnly: true, recursive: true });
      req.flush({ files: [] });
    });

    it('asks the scan to propose "# 01" only when told to', () => {
      service.checkFileNamesToNormalize('/staging', false, false, true).subscribe();
      const req = httpMock.expectOne(`${baseUrl}checkFileNamesToNormalize.php`);
      expect(req.request.body).toEqual({ directory: '/staging', proposeVolume01: true });
      req.flush({ files: [] });
    });

    it('echoes a proposed "# 01" title to the preview, and nothing otherwise', () => {
      service.normalizeName('faux movie', true, false, 'Faux Movie').subscribe();
      const withTitle = httpMock.expectOne(`${baseUrl}normalizeName.php`);
      expect(withTitle.request.body).toEqual({
        name: 'faux movie',
        respectUserCasing: true,
        keepCastDots: false,
        volume01Title: 'Faux Movie',
      });
      withTitle.flush({ normalized: 'Faux Movie # 01' });

      service.normalizeName('faux movie', true).subscribe();
      const without = httpMock.expectOne(`${baseUrl}normalizeName.php`);
      expect(without.request.body).toEqual({ name: 'faux movie', respectUserCasing: true, keepCastDots: false });
      without.flush({ normalized: 'Faux Movie' });
    });

    it('should handle HTTP errors via catchError', () => {
      let capturedMessage = '';
      service.checkFileNamesToNormalize('/bad').subscribe({
        error: (err) => {
          // handleError surfaces the server-provided message via catchError
          capturedMessage = err.message;
        },
      });

      const req = httpMock.expectOne(`${baseUrl}checkFileNamesToNormalize.php`);
      req.flush('Server error', { status: 500, statusText: 'Internal Server Error' });

      expect(capturedMessage).toContain('Server error');
    });
  });

  describe('renameTheFilesToNormalize', () => {
    it('should POST files and return rename results', () => {
      const files: NormalizedFile[] = [
        {
          path: '/test',
          originalFileName: 'Old Name.mp4',
          newFileName: 'new-name.mp4',
          fileExtension: 'mp4',
          fileNameNoExtension: 'new-name',
          needsNormalization: true,
          status: 'Needs Renaming',
        },
      ];

      const mockResponse = {
        results: [
          {
            originalFileName: 'Old Name.mp4',
            newFileName: 'new-name.mp4',
            status: 'Renamed successfully',
          },
        ],
      };

      service.renameTheFilesToNormalize(files).subscribe((res) => {
        expect(res.results.length).toBe(1);
        expect(res.results[0].status).toBe('Renamed successfully');
      });

      const req = httpMock.expectOne(`${baseUrl}renameTheFilesToNormalize.php`);
      expect(req.request.method).toBe('POST');
      req.flush(mockResponse);
    });
  });

  describe('processFilesForDB', () => {
    it('should POST directory and return processing results', () => {
      const mockResponse: ProcessFilesResponse = {
        message: 'Processed',
        titles: [
          {
            title: 'Test Movie',
            titleSize: 1048576,
            fileDimensions: '1920x1080',
            titleDuration: 3600,
            titlePath: '/test/test-movie.mp4',
          },
        ],
      };

      service.processFilesForDB('/test').subscribe((res) => {
        expect(res.titles.length).toBe(1);
        expect(res.titles[0].title).toBe('Test Movie');
      });

      const req = httpMock.expectOne(`${baseUrl}processFilesForDB.php`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ directory: '/test' });
      req.flush(mockResponse);
    });
  });

  describe('openExternalDriveSearch', () => {
    it('should POST query and return response', () => {
      service.openExternalDriveSearch('test query').subscribe((res) => {
        expect(res.success).toBe(true);
      });

      const req = httpMock.expectOne(`${baseUrl}openExternalDriveSearch.php`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ query: 'test query' });
      req.flush({ success: true });
    });
  });

  describe('updateRow', () => {
    it('should POST id and updateFields', () => {
      const updateFields = { dimensions: '1920x1080', filesize: 1048576, duration: 3600 };

      service.updateRow(1, updateFields).subscribe((res) => {
        expect(res.success).toBe(true);
      });

      const req = httpMock.expectOne(`${baseUrl}editCurrentRow.php`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ id: 1, updateFields, table: null });
      req.flush({ success: true });
    });

    it("surfaces the server's refusal after a table switch", async () => {
      service.updateRow(1, { dimensions: '640 x 480', filesize: 1, duration: 1 }).subscribe({
        error: (e: Error) => {
          expect(e.message).toContain('reload this list');
          ;
        },
      });
      httpMock.expectOne(`${baseUrl}editCurrentRow.php`).flush({ success: false, tableChanged: true, message: 'The catalog table is now movies_bi — reload this list before changing rows.' }, { status: 409, statusText: 'Conflict' });
    });

    it('echoes the table processFilesForDB ran against', () => {
      service.processFilesForDB('/Volumes/X').subscribe();
      httpMock
        .expectOne(`${baseUrl}processFilesForDB.php`)
        .flush({ message: 'done', titles: [], table: 'movies_bi' });

      service.updateRow(2, { dimensions: '640 x 480', filesize: 1, duration: 1 }).subscribe();
      const req = httpMock.expectOne(`${baseUrl}editCurrentRow.php`);
      expect(req.request.body.table).toBe('movies_bi');
      req.flush({ success: true });
    });
  });
});
