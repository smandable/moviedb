import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { DbTitleUpdatesModalComponent } from '@modals/db-title-updates-modal/db-title-updates-modal.component';
import { of, Subject, throwError } from 'rxjs';
import { FileNormalizationModalComponent } from './file-normalization-modal.component';
import { FileService, NormalizedFile } from '@services/file.service';
import { SettingsService } from '@services/settings.service';

describe('FileNormalizationModalComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  let component: FileNormalizationModalComponent;
  let fixture: ComponentFixture<FileNormalizationModalComponent>;
  let fileService: FileService;

  const makeFile = (over: Partial<NormalizedFile> = {}): NormalizedFile => ({
    path: '/test',
    originalFileName: 'the.matrix.mp4',
    newFileName: 'The Matrix.mp4',
    fileExtension: 'mp4',
    fileNameNoExtension: 'The Matrix',
    needsNormalization: true,
    status: 'Needs Renaming',
    ...over,
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FileNormalizationModalComponent, HttpClientTestingModule],
      providers: [
        FileService,
        { provide: NgbActiveModal, useValue: { close: () => { }, dismiss: () => { } } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FileNormalizationModalComponent);
    component = fixture.componentInstance;
    fileService = TestBed.inject(FileService);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('says which file holds the "# 01" name when the scan could not offer it', () => {
    const onDisk = makeFile({
      originalFileName: 'Faux Movie.mp4',
      needsNormalization: false,
      newFileName: '',
      volume01Name: 'Faux Movie # 01.mp4',
      volume01TakenBy: 'Faux Movie # 01.mp4',
    });
    const pending = makeFile({
      originalFileName: 'Faux Movie.mp4',
      volume01Name: 'Faux Movie # 01.mp4',
      volume01TakenBy: 'faux.movie.1.mp4',
    });
    component.files = [onDisk, pending];
    fixture.detectChanges();

    expect(component.volume01Note(onDisk)).toBe(
      'Not numbered # 01: “Faux Movie # 01.mp4” is already in this folder.',
    );
    expect(component.volume01Note(pending)).toBe(
      'Not numbered # 01: “faux.movie.1.mp4” is being renamed to “Faux Movie # 01.mp4”.',
    );
    expect(component.volume01Note(makeFile())).toBe('');
    const notes = fixture.nativeElement.querySelectorAll('.volume01-note');
    expect(notes.length).toBe(2);
    expect(notes[0].textContent.trim()).toBe(component.volume01Note(onDisk));
  });

  describe('ngOnInit', () => {
    it('seeds the working name + preview from server data without extra calls', () => {
      const spy = vi.spyOn(fileService, 'normalizeName').mockReturnValue(undefined as never);
      component.files = [makeFile()];

      component.ngOnInit();

      expect(component.files[0].workingBaseName).toBe('the.matrix');
      expect(component.files[0].needsNormalization).toBe(true);
      expect(component.files[0].exclude).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('onWorkingNameChange', () => {
    // TestBed is zoneless, so the fixture auto-detects: left alone, its first
    // change detection runs ngOnInit (which re-derives every working name from
    // the file on disk) as soon as a test advances the clock, wiping the name
    // the test typed. Let that first pass happen before the test sets up.
    beforeEach(() => {
      fixture.detectChanges();
    });

    it('debounces, normalizes server-side, and updates the preview', async () => {
      const spy = vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'The Matrix' }));
      const file = makeFile({
        workingBaseName: 'the matrix',
        needsNormalization: false,
        newFileName: '',
      });
      component.files = [file];

      component.onWorkingNameChange(file);
      expect(file.userEdited).toBe(true);
      expect(spy).not.toHaveBeenCalled(); // still within debounce window

      await vi.advanceTimersByTimeAsync(250);
      expect(spy).toHaveBeenCalledWith('the matrix', true, false);
      expect(file.needsNormalization).toBe(true);
      expect(file.newFileName).toBe('The Matrix.mp4');
    });

    it('keeps a proposed "# 01" through an edit by echoing the scan\'s title', async () => {
      const spy = vi
        .spyOn(fileService, 'normalizeName')
        .mockReturnValue(of({ normalized: 'Faux Movie # 01 - Scene_1 - Jane Fauxheart' }));
      const file = makeFile({
        originalFileName: 'faux.movie.scene.1.mp4',
        workingBaseName: 'faux.movie.scene.1 - Jane Fauxheart',
        newFileName: 'Faux Movie # 01 - Scene_1.mp4',
        volume01Title: 'Faux Movie',
      });
      component.files = [file];

      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(spy).toHaveBeenCalledWith('faux.movie.scene.1 - Jane Fauxheart', true, false, 'Faux Movie');
      expect(file.newFileName).toBe('Faux Movie # 01 - Scene_1 - Jane Fauxheart.mp4');
    });

    // Regression: the New Filename column used to be gated on "normalization
    // changed the text", so typing an already-correct cast name blanked it out
    // and it only reappeared on a space or dangling dash.
    it('still shows the pending name when the typed text is already normalized', async () => {
      const typed = 'Ass Man - Scene_1 - Kissa';
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: typed }));
      const file = makeFile({
        originalFileName: 'Ass Man - Scene_1.mp4',
        newFileName: '',
        needsNormalization: false,
        workingBaseName: typed,
      });
      component.files = [file];

      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(file.needsNormalization).toBe(true);
      expect(file.newFileName).toBe(`${typed}.mp4`);
      expect(component.previewBaseName(file)).toBe(typed);
    });

    it('keeps a trailing separator in the preview while the input has focus', async () => {
      // The server strips a dangling " - "; while typing we put it back for
      // display so the preview doesn't look like it ate the separator.
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'Ass Man - Scene_1' }));
      const file = makeFile({
        originalFileName: 'ass man.scene 1.mp4',
        workingBaseName: 'Ass Man - Scene_1 - ',
      });
      component.files = [file];

      component.onNameFocus(file);
      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(component.previewBaseName(file)).toBe('Ass Man - Scene_1 - ');
      // ...but the actual rename target stays the true normalized name
      expect(file.newFileName).toBe('Ass Man - Scene_1.mp4');

      component.onNameBlur(file);
      expect(component.previewBaseName(file)).toBe('Ass Man - Scene_1');
    });

    it('does not double up a separator the server kept', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'Ass Man - Scene_1 - K' }));
      const file = makeFile({
        originalFileName: 'ass man.scene 1.mp4',
        workingBaseName: 'Ass Man - Scene_1 - K',
      });
      component.files = [file];

      component.onNameFocus(file);
      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(component.previewBaseName(file)).toBe('Ass Man - Scene_1 - K');
    });

    it('leaves other rows unaffected while one has focus', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'Ass Man - Scene_2' }));
      const focused = makeFile({ workingBaseName: 'Ass Man - Scene_1 - ' });
      const other = makeFile({
        originalFileName: 'ass man.scene 2.mp4',
        workingBaseName: 'Ass Man - Scene_2 - ',
        newFileName: 'Ass Man - Scene_2.mp4',
      });
      component.files = [focused, other];

      component.onNameFocus(focused);

      expect(component.previewBaseName(other)).toBe('Ass Man - Scene_2');
    });

    it('clears the column when the typed name already matches the file on disk', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'The Matrix' }));
      const file = makeFile({
        originalFileName: 'The Matrix.mp4',
        workingBaseName: 'The Matrix',
      });
      component.files = [file];

      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(file.needsNormalization).toBe(false);
      expect(file.newFileName).toBe('');
    });

    it('collapses rapid edits into a single server call', async () => {
      const spy = vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'The Matrix' }));
      const file = makeFile();
      component.files = [file];

      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(100);
      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(100);
      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  describe('Files to Normalize name boxes (rendered)', () => {
    // The list is set BEFORE the fixture's first change detection, which runs
    // ngOnInit and renders it.
    const show = async (files: NormalizedFile[]) => {
      component.files = files;
      fixture.detectChanges();
      await fixture.whenStable(); // ngModel writes its value a microtask later
    };
    const box = (selector: string, row = 0) =>
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(selector)[row];

    it('shows both names in one-line boxes: the name on disk and the pending one', async () => {
      const longName = `${'Faux.Movie.Scene.01.Jane.Fauxheart.'.repeat(6)}1080p`;
      await show([makeFile({ originalFileName: `${longName}.mp4`, newFileName: 'Faux Movie - Scene_1.mp4' })]);

      expect(box('.working-line-input').value).toBe(longName);
      expect(box('.new-name-input').value).toBe('Faux Movie - Scene_1');
      // an <input> cannot wrap, so a long name never makes its row taller
      expect((fixture.nativeElement as HTMLElement).querySelector('.normalize-table textarea')).toBeNull();
      expect(box('.working-line-input').scrollWidth).toBeGreaterThan(box('.working-line-input').clientWidth);
      expect(box('.working-line-input').offsetHeight).toBe(box('.new-name-input').offsetHeight);
    });

    it('leaves the New Filename box empty when no rename is pending', async () => {
      await show([makeFile({ originalFileName: 'The Matrix.mp4', newFileName: '', needsNormalization: false })]);
      expect(box('.new-name-input').value).toBe('');
    });

    it('uses a name typed into New Filename exactly as typed, without asking the normalizer', async () => {
      const spy = vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'Ignored' }));
      const file = makeFile();
      await show([file]);

      const input = box('.new-name-input');
      input.value = 'the MATRIX (uncut)';
      input.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(1000);

      expect(file.newFileName).toBe('the MATRIX (uncut).mp4');
      expect(file.needsNormalization).toBe(true);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('Files to Normalize name boxes', () => {
    // See onWorkingNameChange: let the first change detection (ngOnInit)
    // happen before a test arranges its rows and advances the clock.
    beforeEach(() => {
      fixture.detectChanges();
    });

    it('does not double a typed extension, and treats the on-disk name as "leave it"', () => {
      const file = makeFile({ originalFileName: 'the.matrix.MP4', fileExtension: 'MP4' });
      component.files = [file];

      component.onNewNameChange(file, '  Matrix Reloaded.mp4 ');
      expect(file.newFileName).toBe('Matrix Reloaded.MP4');

      component.onNewNameChange(file, 'the.matrix');
      expect(file.newFileName).toBe('');
      expect(file.needsNormalization).toBe(false);
    });

    it('keeps what is being typed in the box, and snaps to the stored name on blur', () => {
      const file = makeFile();
      component.files = [file];

      component.onNewNameChange(file, 'Matrix ');
      expect(component.newNameInputValue(file)).toBe('Matrix ');
      expect(file.newFileName).toBe('Matrix.mp4');

      component.onNewNameBlur(file);
      expect(component.newNameInputValue(file)).toBe('Matrix');
    });

    it('is not replaced by a working-name preview that was pending or in flight', async () => {
      const response = new Subject<{ normalized: string }>();
      const spy = vi.spyOn(fileService, 'normalizeName').mockReturnValue(response);
      const file = makeFile({ workingBaseName: 'the matrix' });
      component.files = [file];

      // in flight: asked for, not yet answered
      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);
      expect(spy).toHaveBeenCalledTimes(1);
      // pending: still inside the debounce window
      component.onWorkingNameChange(file);

      component.onNewNameChange(file, 'My Own Name');
      response.next({ normalized: 'The Matrix' });
      await vi.advanceTimersByTimeAsync(1000);

      expect(spy).toHaveBeenCalledTimes(1);
      expect(file.newFileName).toBe('My Own Name.mp4');
    });

    it('hands the row back to the normalizer when the working name is edited', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'The Matrix Reloaded' }));
      const file = makeFile({ workingBaseName: 'the matrix' });
      component.files = [file];
      component.onNewNameChange(file, 'My Own Name');
      component.onNewNameBlur(file);

      file.workingBaseName = 'the matrix reloaded';
      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(file.newFileName).toBe('The Matrix Reloaded.mp4');
    });

    it('brings the suggested name back when the box is emptied and left', () => {
      const spy = vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'The Matrix' }));
      const file = makeFile({ workingBaseName: 'the.matrix' });
      component.files = [file];

      component.onNewNameChange(file, 'My Own Name');
      component.onNewNameChange(file, '');
      expect(file.newFileName).toBe('');
      expect(file.needsNormalization).toBe(false);

      component.onNewNameBlur(file);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(file.newFileName).toBe('The Matrix.mp4');
      expect(file.needsNormalization).toBe(true);
    });

    it('leaving the box without typing changes nothing', () => {
      const spy = vi.spyOn(fileService, 'normalizeName');
      const file = makeFile();
      component.files = [file];
      component.onNewNameBlur(file);
      expect(spy).not.toHaveBeenCalled();
      expect(file.newFileName).toBe('The Matrix.mp4');
    });

    it('renames to the typed name, after which the row is the normalizer\'s again', async () => {
      const file = makeFile({ originalFileName: 'the.matrix.mp4' });
      const other = makeFile({ originalFileName: 'b scene_1.mp4', newFileName: 'B - Scene_1.mp4' });
      component.files = [file, other];
      component.onNewNameChange(file, 'My Own Name');

      // The rows are sent by reference and cleared on success, so note the
      // names at the moment of the call.
      let sent: string[] = [];
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockImplementation((files) => {
        sent = files.map((f) => f.newFileName);
        return of({
          results: [
            { originalFileName: 'the.matrix.mp4', newFileName: 'My Own Name.mp4', status: 'Renamed successfully' },
          ],
        });
      });
      component.renameFiles();

      expect(sent).toEqual(['My Own Name.mp4', 'B - Scene_1.mp4']);
      expect(file.originalFileName).toBe('My Own Name.mp4');
      expect(file.workingBaseName).toBe('My Own Name');
      expect(component.newNameInputValue(file)).toBe('');

      // no longer pinned: a preview may fill the column again
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'My Own Name Two' }));
      file.workingBaseName = 'my own name two';
      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);
      expect(file.newFileName).toBe('My Own Name Two.mp4');
    });
  });

  describe('names dropped from the cast', () => {
    // The scan and the live preview report what a proposal leaves out of the
    // cast (castDropped); the row says so and offers to put it back.
    const dropped = () => makeFile({
      originalFileName: 'Faux.Title.Scene.4.Jane.Fauxheart.Wren.Halloway.1080p.mp4',
      newFileName: 'Faux Title - Scene_4 - Jane Fauxheart.mp4',
      castDropped: [{ text: 'Wren Halloway', reason: 'unknown' }],
    });
    const note = (row = 0) =>
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.normalize-table tbody tr')[row]
        .querySelector<HTMLElement>('.cast-dropped-note');
    const oneLine = (el: HTMLElement | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

    it('says what was dropped and why, with the right link for each', async () => {
      component.files = [
        dropped(),
        makeFile({
          originalFileName: 'b.mp4',
          newFileName: 'B - Scene_1 - Jane Fauxheart.mp4',
          castDropped: [
            { text: 'Tobin Quarry', reason: 'male' },
            { text: 'Wren Halloway Zoe', reason: 'unknown' },
          ],
        }),
        makeFile({ originalFileName: 'c.mp4', newFileName: 'C.mp4' }),
      ];
      fixture.detectChanges();
      await fixture.whenStable();

      // rows are sorted by the name they will get: B, C, Faux Title
      expect(oneLine(note(0))).toBe(
        'Dropped from the cast: Tobin Quarry (listed as male) not male; Wren Halloway Zoe edit',
      );
      expect(note(1)).toBeNull();
      expect(oneLine(note(2))).toBe('Dropped from the cast: Wren Halloway keep');
    });

    it('keeps a dropped name: into the cast file, then every row that lost a name is previewed again', () => {
      fixture.detectChanges();
      const settings = TestBed.inject(SettingsService);
      const add = vi.spyOn(settings, 'addCastName').mockReturnValue(of({ names: ['Jane Fauxheart', 'Wren Halloway'] }));
      const preview = vi.spyOn(fileService, 'normalizeName').mockReturnValue(
        of({ normalized: 'Faux Title - Scene_4 - Jane Fauxheart, Wren Halloway', castDropped: [] }),
      );
      const file = dropped();
      const typedByHand = dropped();
      const untouched = makeFile({ originalFileName: 'c.mp4', newFileName: 'C.mp4' });
      component.files = [file, typedByHand, untouched];
      component.ngOnInit();
      component.onNewNameChange(typedByHand, 'My Own Name');
      typedByHand.castDropped = [{ text: 'Wren Halloway', reason: 'unknown' }];

      component.keepDropped(file.castDropped![0]);

      expect(add).toHaveBeenCalledWith('Wren Halloway');
      expect(component.castNames).toEqual(['Jane Fauxheart', 'Wren Halloway']);
      // only the row that lost a name and is still the normalizer's
      expect(preview).toHaveBeenCalledTimes(1);
      expect(preview).toHaveBeenCalledWith('Faux.Title.Scene.4.Jane.Fauxheart.Wren.Halloway.1080p', false, false);
      expect(file.newFileName).toBe('Faux Title - Scene_4 - Jane Fauxheart, Wren Halloway.mp4');
      expect(file.castDropped).toBeUndefined();
      expect(typedByHand.newFileName).toBe('My Own Name.mp4');
    });

    it('offers one-click keep for a listed man or a run short enough to be one name', () => {
      expect(component.canKeepDropped({ text: 'Tobin Quarry Vex', reason: 'male' })).toBe(true);
      expect(component.canKeepDropped({ text: 'Aria', reason: 'unknown' })).toBe(true);
      expect(component.canKeepDropped({ text: 'Wren Halloway', reason: 'unknown' })).toBe(true);
      // three words is usually two performers with no comma between them
      expect(component.canKeepDropped({ text: 'Wren Halloway Zoe', reason: 'unknown' })).toBe(false);
    });

    it('says so when the name could not be kept', () => {
      const settings = TestBed.inject(SettingsService);
      vi.spyOn(settings, 'addCastName').mockReturnValue(throwError(() => new Error('Not a usable name')));
      const alertSpy = vi.spyOn(window, 'alert').mockReturnValue(undefined);
      const preview = vi.spyOn(fileService, 'normalizeName');
      const file = dropped();
      component.files = [file];

      component.keepDropped(file.castDropped![0]);

      expect(alertSpy).toHaveBeenCalledWith('Couldn\'t keep “Wren Halloway”: Not a usable name');
      expect(preview).not.toHaveBeenCalled();
      expect(file.castDropped!.length).toBe(1);
    });

    it('puts a longer run back into New Filename for its commas', async () => {
      const file = makeFile({
        originalFileName: 'b.mp4',
        newFileName: 'B - Scene_1 - Jane Fauxheart.mp4',
        castDropped: [{ text: 'Wren Halloway Zoe', reason: 'unknown' }],
      });
      component.files = [file];
      fixture.detectChanges();
      await fixture.whenStable();

      note()!.querySelector<HTMLElement>('.cast-dropped-edit')!.click();
      // fake timers: let the scheduled change detection and ngModel's write run
      await vi.advanceTimersByTimeAsync(50);

      const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.new-name-input')!;
      expect(file.newFileName).toBe('B - Scene_1 - Jane Fauxheart, Wren Halloway Zoe.mp4');
      expect(box.value).toBe('B - Scene_1 - Jane Fauxheart, Wren Halloway Zoe');
      expect(document.activeElement).toBe(box);
      // the note described the proposal that has just been replaced
      expect(file.castDropped).toBeUndefined();
    });

    it('follows the live preview: a typed cast that drops a listed man says so', async () => {
      fixture.detectChanges();
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({
        normalized: 'B - Scene_1 - Jane Fauxheart',
        castDropped: [{ text: 'Tobin Quarry', reason: 'male' }],
      }));
      const file = makeFile({ originalFileName: 'B - Scene_1.mp4', newFileName: '', needsNormalization: false });
      component.files = [file];
      file.workingBaseName = 'B - Scene_1 - Jane Fauxheart, Tobin Quarry';

      component.onWorkingNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(file.castDropped).toEqual([{ text: 'Tobin Quarry', reason: 'male' }]);
    });
  });

  describe('renameFiles', () => {
    it('renames only included files whose name changes, stays open, and lands on Add Cast', () => {
      const a = makeFile({
        originalFileName: 'a scene_1.mp4',
        newFileName: 'A - Scene_1.mp4',
        exclude: false,
      });
      const b = makeFile({
        originalFileName: 'b.mp4',
        newFileName: 'B.mp4',
        exclude: true,
      });
      component.files = [a, b];

      const spy = vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'a scene_1.mp4',
              newFileName: 'A - Scene_1.mp4',
              status: 'Renamed successfully',
            },
          ],
      }));
      vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      expect(spy).toHaveBeenCalledWith([a]);
      expect(component.activeModal.close).not.toHaveBeenCalled();
      expect(component.activeTab).toBe('cast');

      // The renamed file now reflects its on-disk name
      expect(a.originalFileName).toBe('A - Scene_1.mp4');
      expect(a.workingBaseName).toBe('A - Scene_1');
      expect(a.newFileName).toBe('');
      expect(a.needsNormalization).toBe(false);
      expect(component.renameSummary).toEqual({
        renamed: 1,
        failed: 0,
        moved: 0,
        moveFailed: 0,
      });
    });

    it('marks failures with the server status and keeps them renameable', () => {
      const a = makeFile({
        originalFileName: 'a.mp4',
        newFileName: 'A.mp4',
        exclude: false,
      });
      component.files = [a];

      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'a.mp4',
              newFileName: 'A.mp4',
              status: 'New file name already exists',
            },
          ],
      }));

      component.renameFiles();

      expect(a.originalFileName).toBe('a.mp4');
      expect(a.renameError).toBe('New file name already exists');
      expect(a.needsNormalization).toBe(true);
      expect(component.renameSummary).toEqual({
        renamed: 0,
        failed: 1,
        moved: 0,
        moveFailed: 0,
      });
      expect(component.activeTab).toBe('cast');
    });

    it('still lands on Add Cast when nothing is selected for renaming', () => {
      const a = makeFile({ exclude: true });
      component.files = [a];
      const spy = vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(undefined as never);

      component.renameFiles();

      expect(spy).not.toHaveBeenCalled();
      expect(component.activeTab).toBe('cast');
      expect(component.renameSummary).toBeNull();
    });

    it('from Settings (landOnAddCastAfterRename off) stays on Files to Normalize', () => {
      const a = makeFile({
        originalFileName: 'a scene_1.mp4',
        newFileName: 'A - Scene_1.mp4',
        exclude: false,
      });
      component.files = [a];
      component.landOnAddCastAfterRename = false;
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            { originalFileName: 'a scene_1.mp4', newFileName: 'A - Scene_1.mp4', status: 'Renamed successfully' },
          ],
      }));
      vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      // A scene still lacks a cast: the modal stays open, on the same tab
      expect(component.activeModal.close).not.toHaveBeenCalled();
      expect(component.activeTab).toBe('normalize');
    });

    it('from Settings stays on Add Cast when the rename is run from there', () => {
      const a = makeFile({
        originalFileName: 'a scene_1.mp4',
        newFileName: 'A - Scene_1.mp4',
        exclude: false,
      });
      const b = makeFile({ originalFileName: 'b - Scene_2.mp4', newFileName: '' });
      component.files = [a, b];
      component.landOnAddCastAfterRename = false;
      component.activeTab = 'cast';
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            { originalFileName: 'a scene_1.mp4', newFileName: 'A - Scene_1.mp4', status: 'Renamed successfully' },
          ],
      }));

      component.renameFiles();

      expect(component.activeTab).toBe('cast');
    });

    it('closes the modal when the rename leaves nothing to normalize and no cast work', () => {
      const a = makeFile({
        originalFileName: 'a.mp4',
        newFileName: 'A.mp4', // renamed name has no scene suffix -> no cast row
        exclude: false,
      });
      component.files = [a];
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'a.mp4',
              newFileName: 'A.mp4',
              status: 'Renamed successfully',
            },
          ],
      }));
      const close = vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      expect(close).toHaveBeenCalledWith('all-done');
    });

    it('closes immediately when nothing needs renaming and no cast work remains', () => {
      const a = makeFile({
        originalFileName: 'Done Movie.mp4',
        newFileName: '',
        needsNormalization: false,
      });
      component.files = [a];
      const spy = vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(undefined as never);
      const close = vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      expect(spy).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledWith('all-done');
    });
  });

  describe('database title updates (offerDbTitleUpdates)', () => {
    const renamed = (from: string, to: string) => ({
      originalFileName: from,
      newFileName: to,
      status: 'Renamed successfully',
    });

    it('stays open with the landed renames instead of closing', () => {
      component.offerDbTitleUpdates = true;
      component.files = [
        makeFile({ originalFileName: 'Up And Away.mp4', newFileName: 'Up and Away.mp4', exclude: false }),
      ];
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({ results: [renamed('Up And Away.mp4', 'Up and Away.mp4')] }));
      const close = vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      expect(close).not.toHaveBeenCalled();
      expect(component.landedTitleRenames).toEqual([
        { path: '/test', originalFileName: 'Up And Away.mp4', newFileName: 'Up and Away.mp4' },
      ]);
      fixture.detectChanges();
      const button = fixture.nativeElement.querySelector('.db-titles-button');
      expect(button).not.toBeNull();
    });

    it('records nothing (and closes as before) when the flag is off', () => {
      component.files = [
        makeFile({ originalFileName: 'a.mp4', newFileName: 'A.mp4', exclude: false }),
      ];
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({ results: [renamed('a.mp4', 'A.mp4')] }));
      const close = vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      expect(component.landedTitleRenames).toEqual([]);
      expect(close).toHaveBeenCalledWith('all-done');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.db-titles-button')).toBeNull();
    });

    it('collapses a file renamed twice into one rename, and drops a round trip', () => {
      component.offerDbTitleUpdates = true;
      const file = makeFile({ originalFileName: 'x one.mp4', newFileName: 'X One.mp4', exclude: false });
      component.files = [file];
      const spy = vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({ results: [renamed('x one.mp4', 'X One.mp4')] }));
      component.renameFiles();

      file.newFileName = 'X 1.mp4';
      file.needsNormalization = true;
      spy.mockReturnValue(of({ results: [renamed('X One.mp4', 'X 1.mp4')] }));
      component.renameFiles();
      expect(component.landedTitleRenames).toEqual([
        { path: '/test', originalFileName: 'x one.mp4', newFileName: 'X 1.mp4' },
      ]);

      file.newFileName = 'x one.mp4';
      file.needsNormalization = true;
      spy.mockReturnValue(of({ results: [renamed('X 1.mp4', 'x one.mp4')] }));
      component.renameFiles();
      expect(component.landedTitleRenames).toEqual([]);
    });

    it('opens the review with a copy of the landed renames', () => {
      component.offerDbTitleUpdates = true;
      component.landedTitleRenames = [
        { path: '/test', originalFileName: 'A.mp4', newFileName: 'B.mp4' },
      ];
      const ref = { componentInstance: {} as any };
      const open = vi.spyOn(TestBed.inject(NgbModal), 'open').mockReturnValue(ref as any);

      component.openDbTitleUpdates();

      expect(open).toHaveBeenCalledTimes(1);

      expect(open).toHaveBeenCalledWith(DbTitleUpdatesModalComponent, expect.objectContaining({ scrollable: true }));
      expect(ref.componentInstance.renames).toEqual(component.landedTitleRenames);
      expect(ref.componentInstance.renames[0]).not.toBe(component.landedTitleRenames[0]);
    });
  });

  describe('needs-cast move-up results', () => {
    it('adopts movedTo as the row path and closes when nothing remains', () => {
      const a = makeFile({
        path: '/test/needs-cast',
        originalFileName: 'Fixture Flick - Scene_1.mp4',
        newFileName: 'Fixture Flick - Scene_1 - Casey Fixture.mp4',
        exclude: false,
      });
      component.files = [a];
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'Fixture Flick - Scene_1.mp4',
              newFileName: 'Fixture Flick - Scene_1 - Casey Fixture.mp4',
              status: 'Renamed successfully',
              movedTo: '/test',
            },
          ],
      }));
      const close = vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      // Later renames of this row must target the file's new home
      expect(a.path).toBe('/test');
      expect(a.originalFileName).toBe('Fixture Flick - Scene_1 - Casey Fixture.mp4');
      expect(component.renameSummary).toEqual({
        renamed: 1,
        failed: 0,
        moved: 1,
        moveFailed: 0,
      });
      expect(close).toHaveBeenCalledWith('all-done');
    });

    it('holds the modal open on a move error, landing where the row shows', () => {
      const a = makeFile({
        path: '/test/needs-cast',
        originalFileName: 'Fixture Flick - Scene_1.mp4',
        newFileName: 'Fixture Flick - Scene_1 - Casey Fixture.mp4',
        exclude: false,
      });
      component.files = [a];
      component.landOnAddCastAfterRename = false;
      component.activeTab = 'cast'; // run from Add Cast: the error row isn't listed there
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'Fixture Flick - Scene_1.mp4',
              newFileName: 'Fixture Flick - Scene_1 - Casey Fixture.mp4',
              status: 'Renamed successfully',
            moveError: 'Renamed, but not moved up: "Fixture Flick - Scene_1 - Casey Fixture.mp4" already exists in /test',
            },
          ],
      }));
      const close = vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      // The rename itself stood; only the move failed — the file is still in
      // staging, so the path must not change and the error must stay visible.
      expect(close).not.toHaveBeenCalled();
      expect(a.path).toBe('/test/needs-cast');
      expect(a.renameError).toContain('already exists');
      // The renamed row carries its cast, so the Add Cast list no longer
      // shows it — the modal lands on the tab where the message is visible.
      expect(component.activeTab).toBe('normalize');
      expect(component.renameSummary).toEqual({
        renamed: 1,
        failed: 0,
        moved: 0,
        moveFailed: 1,
      });
    });
  });

  describe('subfolderOf', () => {
    const at = (path: string) => ({ path, originalFileName: 'a.mp4' }) as NormalizedFile;

    it('names a subfolder relative to the scanned folder', () => {
      component.directory = '/Volumes/Etc/Extra/';
      expect(component.subfolderOf(at('/Volumes/Etc/Extra/Keep'))).toBe('Keep');
      expect(component.subfolderOf(at('/Volumes/Etc/Extra/Keep/Older'))).toBe('Keep/Older');
    });

    it('is empty for the folder itself and for a sibling sharing its prefix', () => {
      component.directory = '/Volumes/Etc/Extra';
      expect(component.subfolderOf(at('/Volumes/Etc/Extra'))).toBe('');
      expect(component.subfolderOf(at('/Volumes/Etc/ExtraMore'))).toBe('');
    });
  });

  describe('file-name length cap', () => {
    // The filesystem refuses names over 255 bytes (NAME_MAX); the modal warns
    // at the same threshold so the user sees it before a rename ever runs.

    it('measures the pending name in UTF-8 bytes, 0 when none is pending', () => {
      // "é" is one character but two UTF-8 bytes.
      expect(component.newNameLength(makeFile({ newFileName: 'Renée.mp4' }))).toBe(10);
      expect(component.newNameLength(makeFile({ newFileName: '' }))).toBe(0);
    });

    it('warns on the normalize tab only for rows over the limit', () => {
      const over = makeFile({
        originalFileName: 'long.mp4',
        newFileName: `${'A'.repeat(255)}.mp4`, // 259 bytes — over by 4
      });
      const under = makeFile();
      component.files = [over, under];
      fixture.detectChanges();

      const text = (fixture.nativeElement as HTMLElement).textContent!;
      expect((text.match(/File name too long/g) || []).length).toBe(1);
      expect(text).toContain('limit by 4');
    });

    it('warns while typing a cast list that pushes the name over the limit', async () => {
      const base = 'Ass Man - Scene_1';
      const cast = 'A'.repeat(250);
      const file = makeFile({
        originalFileName: `${base}.mp4`,
        newFileName: '',
        needsNormalization: false,
      });
      component.files = [file];
      fixture.detectChanges(); // runs ngOnInit
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: `${base} - ${cast}` }));

      component.activeTab = 'cast';
      component.setCast(file, cast);
      await vi.advanceTimersByTimeAsync(250);
      fixture.detectChanges();

      expect(component.newNameLength(file)).toBeGreaterThan(255);
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('File name too long');
    });
  });

  describe('scene-number ordering', () => {
    // Regression: plain localeCompare is lexicographic, so Scene_10 sorted
    // between Scene_1 and Scene_2. Digit runs must compare as numbers.
    const scene = (n: number) => makeFile({
        originalFileName: `Sample Reel # 02 - Scene_${n}.mp4`,
        newFileName: '',
        needsNormalization: false,
      });

    it('orders Scene_10 last on the normalize tab', () => {
      component.files = [scene(10), scene(1), scene(9), scene(2)];

      component.ngOnInit();

      expect(component.files.map((f) => f.workingBaseName)).toEqual([
        'Sample Reel # 02 - Scene_1',
        'Sample Reel # 02 - Scene_2',
        'Sample Reel # 02 - Scene_9',
        'Sample Reel # 02 - Scene_10',
      ]);
    });

    it('orders Scene_10 last in the Add Cast list', () => {
      component.files = [scene(10), scene(2), scene(1)];

      expect(component.castFiles.map((f) => f.originalFileName)).toEqual([
        'Sample Reel # 02 - Scene_1.mp4',
        'Sample Reel # 02 - Scene_2.mp4',
        'Sample Reel # 02 - Scene_10.mp4',
      ]);
    });
  });

  describe('group dismissal', () => {
    const sceneFile = (base: string) => makeFile({
        originalFileName: `${base}.mp4`,
        workingBaseName: base,
        newFileName: '',
        needsNormalization: false,
      });

    it('removes the group from the cast lists without touching exclude', () => {
      const a = sceneFile('Ass Man - Scene_1');
      const b = sceneFile('Other Movie - Scene_1');
      component.files = [a, b];

      const group = component.castFileGroups.find((g) => g.title === 'Ass Man');
      expect(group).toBeDefined();
      component.dismissGroup(group!);

      expect(component.castFiles).not.toContain(a);
      expect(component.castFiles).toContain(b);
      expect(component.castFileGroups.some((g) => g.title === 'Ass Man')).toBe(false);
      // View-state only: a dismissed file keeps its rename inclusion
      expect(a.exclude).toBeUndefined();
    });

    it('dismissed groups no longer hold the modal open after a rename pass', () => {
      const a = sceneFile('Ass Man - Scene_1');
      component.files = [a];
      component.dismissGroup(component.castFileGroups[0]);
      const spy = vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(undefined as never);
      const close = vi.spyOn(component.activeModal, 'close').mockReturnValue(undefined as never);

      component.renameFiles();

      expect(spy).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledWith('all-done');
    });

    it('renders the dismiss checkbox on headers and no checkbox on scene rows', () => {
      component.files = [
        sceneFile('Ass Man - Scene_1'),
        sceneFile('Ass Man - Scene_2'),
      ];
      component.activeTab = 'cast';
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelectorAll('.cast-group-row input.group-dismiss').length).toBe(1);
      expect(el.querySelectorAll('tbody tr:not(.cast-group-row) input[type="checkbox"]')
        .length).toBe(0);
    });

    it('unchecking the header checkbox removes the group from the DOM', () => {
      component.files = [sceneFile('Ass Man - Scene_1')];
      component.activeTab = 'cast';
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const checkbox = el.querySelector('.cast-group-row input.group-dismiss') as HTMLInputElement;
      checkbox.click();
      fixture.detectChanges();

      expect(el.querySelector('.cast-group-row')).toBeNull();
      expect(el.textContent).toContain('No scene files are waiting for a cast name.');
    });
  });

  describe('cast column', () => {
    it('splits the name into scene base and cast', () => {
      const file = makeFile({
        workingBaseName: 'Ass Man - Scene_1 - Angel Long, Paige Owens',
      });

      expect(component.sceneBaseOf(file)).toBe('Ass Man - Scene_1');
      expect(component.castOf(file)).toBe('Angel Long, Paige Owens');
    });

    it('reports an empty cast when none has been typed yet', () => {
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });

      expect(component.sceneBaseOf(file)).toBe('Ass Man - Scene_1');
      expect(component.castOf(file)).toBe('');
    });

    it('setCast rewrites only the cast half', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'Ass Man - Scene_1 - Angel Long' }));
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
      component.files = [file];

      component.setCast(file, 'Angel Long');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Angel Long');

      // clearing it puts the name back to the bare scene
      component.setCast(file, '');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1');
      await vi.advanceTimersByTimeAsync(250);
    });

    it('tidies a pasted cast list into "Name, Name"', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
      component.files = [file];

      component.setCast(file, '  Angel Long  &  Paige Owens\n');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Angel Long, Paige Owens');

      component.setCast(file, 'Jane Wilde and Blake Blossom');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Jane Wilde, Blake Blossom');

      component.setCast(file, '(Lisa Ann); Kianna Dior,');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Lisa Ann, Kianna Dior');
      await vi.advanceTimersByTimeAsync(250);
    });

    // Regression: copying a name off a lookup site also grabs the photo's
    // alt text, so the clipboard carries "<Name> <Name> Bodyshot".
    it('collapses the pasted "<Name> <Name> Bodyshot" copy echo', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
      component.files = [file];

      component.setCast(file, 'Shona River Shona River Bodyshot');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Shona River');

      // pasted after an already-typed name
      component.setCast(file, 'Angel Long, Shona River Shona River Bodyshot');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Angel Long, Shona River');

      // a previously tidied echo ("Name, Name Bodyshot") re-collapses
      component.setCast(file, 'Shona River, Shona River Bodyshot');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Shona River');

      // no doubled name, no echo: a Bodyshot "surname" is left alone
      component.setCast(file, 'Shona Bodyshot');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Shona Bodyshot');
      await vi.advanceTimersByTimeAsync(250);
    });

    // Regression: fresh group objects on every change-detection pass made
    // *ngFor rebuild all rows (with their datalist inputs) per pass — the
    // page froze the first time the tab was opened against a real batch.
    it('returns the SAME groups array while nothing changed (memoized)', () => {
      const s1 = makeFile({ workingBaseName: 'Ass Man - Scene_1', originalFileName: 'Ass Man - Scene_1.mp4', newFileName: '', needsNormalization: false });
      const s2 = makeFile({ workingBaseName: 'Ass Man - Scene_2', originalFileName: 'Ass Man - Scene_2.mp4', newFileName: '', needsNormalization: false });
      component.files = [s1, s2];

      const first = component.castFileGroups;
      expect(component.castFileGroups).toBe(first);

      // a real change invalidates the cache
      s1.workingBaseName = 'Ass Man - Scene_1 - Jane Doe';
      expect(component.castFileGroups).not.toBe(first);
    });

    it('suggests at most 12 composed names for the segment being typed', () => {
      component.castNames = ['Jane Wilde', 'Jane Doe', 'Janet Mason', 'Angel Long'];

      component.castSuggestions = [];
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
      component.files = [file];
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));

      component.setCast(file, 'Angel Long, jan');
      expect(component.castSuggestions).toEqual([
        'Angel Long, Jane Wilde',
        'Angel Long, Jane Doe',
        'Angel Long, Janet Mason',
      ]);

      component.setCast(file, 'a');
      expect(component.castSuggestions).toEqual([]); // under 2 chars
    });

    it('caps the suggestion list at 12, prefix matches before substring ones', async () => {
      component.castNames = [
        ...Array.from({ length: 14 }, (_, i) => `Jane Fictionelle ${i}`),
        'Marisol Janeway', // a substring match, so it queues behind the 12
      ];
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
      component.files = [file];
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));

      component.setCast(file, 'jane');

      expect(component.castSuggestions.length).toBe(12);
      expect(component.castSuggestions[0]).toBe('Jane Fictionelle 0');
      expect(component.castSuggestions).not.toContain('Marisol Janeway');
      await vi.advanceTimersByTimeAsync(250);
    });

    // Regression: typing a second name WITHOUT a comma produced no suggestions
    // at all, even though the New Filename preview already showed the comma.
    // updateCastSuggestions() split on commas only, so "Angel Long Jane Wil" was
    // one unmatchable segment, while tidyCastInput() had already segmented the
    // same text on vocabulary boundaries. Two parsers, two answers.
    describe('suggestions for a name typed without a separator', () => {
      // "Angel Long" / "Jane Wilde" are the pair from the reported repro (both
      // real store entries); everything else here is invented.
      const vocabulary = [
        'Angel Long',
        'Jane Wilde',
        'Marla Quintessa',
        'Vex Harrowgate',
        'Bly', // a one-word stage name — see the 4-word wrinkle below
        'Andra Fell', // starts with the word "and", which is also a separator
        'Rowan Vale', // and the longer name below starts with THIS one
        'Rowan Vale Ashby',
      ];
      let file: NormalizedFile;

      beforeEach(() => {
        vi.spyOn(fileService, 'getCastNames').mockReturnValue(of({ names: vocabulary }));
        vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
        // ngOnInit re-derives workingBaseName from originalFileName and loads
        // the vocabulary (castNames AND the lowercased set the parsers share).
        file = makeFile({ originalFileName: 'Ass Man - Scene_1.mp4' });
        component.files = [file];
        component.ngOnInit();
      });

      it('offers the second name as soon as two of its characters are typed', async () => {
        component.setCast(file, 'Angel Long J');
        expect(component.castSuggestions).toEqual([]); // one char so far

        component.setCast(file, 'Angel Long Jane W');
        expect(component.castSuggestions).toEqual(['Angel Long Jane Wilde']);

        component.setCast(file, 'Angel Long Jane Wil');
        expect(component.castSuggestions).toEqual(['Angel Long Jane Wilde']);
        await vi.advanceTimersByTimeAsync(250);
      });

      it('builds the option from the raw text and lets the tidier add the comma', async () => {
        component.setCast(file, 'Angel Long Jane Wil');
        const [option] = component.castSuggestions;

        // No comma in the option: the browser filters datalist options against
        // the input's whole value, so it has to prefix-match what was typed.
        expect(option).toBe('Angel Long Jane Wilde');
        expect(option.toLowerCase().startsWith('angel long jane wil')).toBe(true);

        // Picking it runs back through setCast, and tidyCastInput puts the
        // comma in — so the filename still ends up separated.
        component.setCast(file, option);
        expect(component.castOf(file)).toBe('Angel Long, Jane Wilde');
        expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Angel Long, Jane Wilde');
        await vi.advanceTimersByTimeAsync(250);
      });

      it('finds the third name in an unseparated run', async () => {
        component.setCast(file, 'Angel Long Jane Wilde Marla Q');
        expect(component.castSuggestions).toEqual([
          'Angel Long Jane Wilde Marla Quintessa',
        ]);

        component.setCast(file, 'Angel Long Jane Wilde Marla Quintessa');
        expect(component.castOf(file)).toBe('Angel Long, Jane Wilde, Marla Quintessa');
        await vi.advanceTimersByTimeAsync(250);
      });

      it('still matches after an explicit separator, reusing the raw spacing', async () => {
        component.setCast(file, 'Angel Long, Jane W');
        expect(component.castSuggestions).toEqual(['Angel Long, Jane Wilde']);

        // No space after the comma: the prefix is spliced back verbatim, so the
        // option still prefix-matches the field.
        component.setCast(file, 'Angel Long,Jane W');
        expect(component.castSuggestions).toEqual(['Angel Long,Jane Wilde']);

        // "and" is a separator tidyCastInput understands, so it is one here too.
        component.setCast(file, 'Angel Long and Vex H');
        expect(component.castSuggestions).toEqual(['Angel Long and Vex Harrowgate']);
        await vi.advanceTimersByTimeAsync(250);
      });

      it('keeps the two-character minimum for the new segment', async () => {
        component.setCast(file, 'Angel Long V');
        expect(component.castSuggestions).toEqual([]);

        component.setCast(file, 'Angel Long Ve');
        expect(component.castSuggestions).toEqual(['Angel Long Vex Harrowgate']);
        await vi.advanceTimersByTimeAsync(250);
      });

      // Regression: the boundary walk read a finished name off the front of the
      // name still being typed. "Rowan Vale" is a name AND the start of "Rowan
      // Vale Ashby", so consuming the short one made "As" the segment and
      // offered completions for that instead of the name in the field.
      it('keeps a longer name that starts with a shorter one offerable', async () => {
        component.setCast(file, 'Angel Long Rowan Vale As');
        expect(component.castSuggestions).toEqual(['Angel Long Rowan Vale Ashby']);

        // same one keystroke earlier, where both names are still candidates
        component.setCast(file, 'Angel Long Rowan Val');
        expect(component.castSuggestions).toEqual([
          'Angel Long Rowan Vale',
          'Angel Long Rowan Vale Ashby',
        ]);

        // the comma path had this right before and must not have moved
        component.setCast(file, 'Angel Long, Rowan Vale As');
        expect(component.castSuggestions).toEqual(['Angel Long, Rowan Vale Ashby']);

        // once the longer name is complete, the NEXT name is found again
        component.setCast(file, 'Angel Long Rowan Vale Ashby Jane W');
        expect(component.castSuggestions).toEqual([
          'Angel Long Rowan Vale Ashby Jane Wilde',
        ]);
        await vi.advanceTimersByTimeAsync(250);
      });

      // Regression: "and" is a separator, so a trailing "And" was treated as
      // one and the segment came out empty — typing the first three letters of
      // "Andra Fell" blanked the list for exactly that keystroke.
      it('treats a trailing "and" as a name being typed, not a separator', async () => {
        // (a two-letter segment also picks up substring matches, hence toContain)
        component.setCast(file, 'Angel Long, An');
        expect(component.castSuggestions).toContain('Angel Long, Andra Fell');

        // this keystroke used to come back empty — "And" ate itself
        component.setCast(file, 'Angel Long, And');
        expect(component.castSuggestions).toContain('Angel Long, Andra Fell');

        component.setCast(file, 'Angel Long, Andr');
        expect(component.castSuggestions).toEqual(['Angel Long, Andra Fell']);

        // and the same on a glued boundary
        component.setCast(file, 'Angel Long And');
        expect(component.castSuggestions).toEqual(['Angel Long Andra Fell']);

        // with a space after it, it really is the separator again
        component.setCast(file, 'Angel Long and Vex H');
        expect(component.castSuggestions).toEqual(['Angel Long and Vex Harrowgate']);
        await vi.advanceTimersByTimeAsync(250);
      });

      // The wrinkle, and it is NOT free: the TS tidier only segments a part of
      // 4+ words and only matches names of 2+ words, so it leaves "Angel Long
      // Bly" whole and pair-GUESSES the unknown stretch of longer runs a known
      // name anchors. PHP (castDesquash) re-splits a 3+-word part that segments
      // cleanly into store names, so the 3-word case does survive — but it can
      // never re-join a wrong guess, and it never splits a two-word part.
      // Allowing one-word names here produced wrong filenames in a measured
      // sweep, so on a glued boundary they are withheld.
      it('withholds a one-word name where the tidier would not split it', async () => {
        component.setCast(file, 'Angel Long Bl');
        expect(component.castSuggestions).toEqual([]);

        // why: even fully typed, that run keeps no comma
        component.setCast(file, 'Angel Long Bly');
        expect(component.castOf(file)).toBe('Angel Long Bly');

        // an explicit separator makes it a segment of its own again
        component.setCast(file, 'Angel Long, Bl');
        expect(component.castSuggestions).toEqual(['Angel Long, Bly']);
        component.setCast(file, 'Angel Long, Bly');
        expect(component.castOf(file)).toBe('Angel Long, Bly');
        await vi.advanceTimersByTimeAsync(250);
      });

      // Deliberate divergence, the safe way round: the walk trusts only names
      // the vocabulary confirms, never segmentCastRun's pair-guess fallback. An
      // unknown name ANYWHERE — not just first — stops the walk, and everything
      // after it is one unmatchable segment, so no suggestions (rather than
      // wrong ones) until a separator is typed after it.
      it('stays quiet around a name it does not know, wherever it sits', async () => {
        component.setCast(file, 'Nadia Volkova Jane W');
        expect(component.castSuggestions).toEqual([]);

        // known name first, unknown one second: still nothing, even though the
        // preview has already put a comma after "Angel Long"
        component.setCast(file, 'Angel Long Nadia Volkova Jane W');
        expect(component.castSuggestions).toEqual([]);
        expect(component.castOf(file)).toBe('Angel Long, Nadia Volkova, Jane W');

        // a separator after the unknown name is what brings them back
        component.setCast(file, 'Nadia Volkova, Jane W');
        expect(component.castSuggestions).toEqual(['Nadia Volkova, Jane Wilde']);
        await vi.advanceTimersByTimeAsync(250);
      });

      // Regression: a NEW performer's 4-word name, typed before the store
      // knew it, was pair-guessed into two names ("Alex De La Flor" became
      // "Alex De, La Flor"). A run the vocabulary corroborates NOWHERE is one
      // long new name, not several unknown names glued together — it stays
      // whole, and the rename feeds it into the store, where it anchors the
      // next run.
      it('never invents a comma inside a run with no known name in it', async () => {
        component.setCast(file, 'Vexa De La Harrow');
        expect(component.castOf(file)).toBe('Vexa De La Harrow');
        expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Vexa De La Harrow');

        // blur must not yank a comma in either — tidied equals typed now
        component.onNameBlur(file);
        expect(component.castInputValue(file)).toBe('Vexa De La Harrow');

        // a run a known name anchors still splits exactly as before
        component.setCast(file, 'Angel Long Vexa De La Harrow');
        expect(component.castOf(file)).toBe('Angel Long, Vexa De, La Harrow');
        await vi.advanceTimersByTimeAsync(250);
      });
    });

    // A pasted period is normalized away as usual; one the user TYPES (a
    // small edit that raises the period count) is deliberate, so the preview
    // request asks the server to keep the cast tail's periods.
    describe('deliberate periods in cast names', () => {
      let spy: Mock;
      let file: NormalizedFile;

      beforeEach(() => {
        fixture.detectChanges(); // first pass (ngOnInit) now, as in onWorkingNameChange
        spy = vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
        file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
        component.files = [file];
      });

      it('does not keep periods for a wholesale paste', async () => {
        component.setCast(file, 'Wren St. Cardew');
        await vi.advanceTimersByTimeAsync(250);

        expect(vi.mocked(spy).mock.lastCall).toEqual([
          'Ass Man - Scene_1 - Wren St. Cardew',
          true,
          false,
        ]);
      });

      it('keeps periods once one is typed, until none remain', async () => {
        component.setCast(file, 'Wren St');
        await vi.advanceTimersByTimeAsync(250);
        expect(vi.mocked(spy).mock.lastCall![2]).toBe(false);

        component.setCast(file, 'Wren St.');
        await vi.advanceTimersByTimeAsync(250);
        expect(vi.mocked(spy).mock.lastCall![2]).toBe(true);

        // Later keystrokes keep the intent…
        component.setCast(file, 'Wren St. Cardew');
        await vi.advanceTimersByTimeAsync(250);
        expect(vi.mocked(spy).mock.lastCall![2]).toBe(true);

        // …and removing every period withdraws it.
        component.setCast(file, 'Wren Cardew');
        await vi.advanceTimersByTimeAsync(250);
        expect(vi.mocked(spy).mock.lastCall![2]).toBe(false);
      });

      // Regression: a TRAILING period ("Kylie G.") was tidied off as wrapping
      // punctuation before the server ever saw it — the preview stayed
      // dotless and blur snapped the input back to the dotless name.
      it('keeps a typed trailing period through tidy, preview, and blur', async () => {
        component.setCast(file, 'Wren J');
        await vi.advanceTimersByTimeAsync(250);
        component.setCast(file, 'Wren J.');
        await vi.advanceTimersByTimeAsync(250);

        expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Wren J.');
        expect(vi.mocked(spy).mock.lastCall).toEqual([
          'Ass Man - Scene_1 - Wren J.',
          true,
          true,
        ]);

        component.onNameBlur(file);
        expect(component.castInputValue(file)).toBe('Wren J.');
      });

      it('still strips a pasted trailing period', async () => {
        component.setCast(file, 'Wren J.');
        await vi.advanceTimersByTimeAsync(250);

        expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Wren J');
      });

      it('a replacement paste with more periods does not count as typing one', async () => {
        component.setCast(file, 'Wren St');
        await vi.advanceTimersByTimeAsync(250);
        component.setCast(file, 'Vex J. Marrow, Wren St');
        await vi.advanceTimersByTimeAsync(250);

        expect(vi.mocked(spy).mock.lastCall![2]).toBe(false);
      });
    });

    it('groups related scenes under one title with one lookup', () => {
      const s1 = makeFile({ workingBaseName: 'Ass Man - Scene_1', originalFileName: 'Ass Man - Scene_1.mp4', newFileName: '', needsNormalization: false });
      const s2 = makeFile({ workingBaseName: 'Ass Man - Scene_2', originalFileName: 'Ass Man - Scene_2.mp4', newFileName: '', needsNormalization: false });
      const other = makeFile({ workingBaseName: 'Anal Massage - Scene_1', originalFileName: 'Anal Massage - Scene_1.mp4', newFileName: '', needsNormalization: false });
      component.files = [s1, other, s2];

      const groups = component.castFileGroups;
      expect(groups.length).toBe(2);
      const assMan = groups.find((g) => g.title === 'Ass Man')!;
      expect(assMan.files).toEqual([s1, s2]);
      expect(groups.find((g) => g.title === 'Anal Massage')!.files).toEqual([other]);
    });

    // Regression: binding the tidied value straight back into the input ate a
    // trailing comma the moment it was typed — you could never type "X, Y".
    it('keeps an in-progress trailing comma in the input while typing', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
      component.files = [file];

      component.setCast(file, 'Angel Long, ');

      // the visible input keeps the comma; the filename is tidied
      expect(component.castInputValue(file)).toBe('Angel Long, ');
      expect(file.workingBaseName).toBe('Ass Man - Scene_1 - Angel Long');

      // blur snaps the input to the tidied form
      component.onNameBlur(file);
      expect(component.castInputValue(file)).toBe('Angel Long');
      await vi.advanceTimersByTimeAsync(250);
    });

    it('segments a pasted run of unseparated names using the vocabulary', async () => {
      vi.spyOn(fileService, 'getCastNames').mockReturnValue(of({ names: ['Angel Long', 'Paige Owens', 'Anna Claire Clouds'] }));
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
      // ngOnInit re-derives workingBaseName from originalFileName, so the
      // fixture needs its scene marker there, not just in workingBaseName.
      const file = makeFile({ originalFileName: 'Ass Man - Scene_1.mp4' });
      component.files = [file];
      component.ngOnInit();

      // two known 2-word names, no separator
      component.setCast(file, 'angel long paige owens');
      expect(component.castOf(file)).toBe('angel long, paige owens');

      // a known 3-word name is not chopped at two
      component.setCast(file, 'anna claire clouds paige owens');
      expect(component.castOf(file)).toBe('anna claire clouds, paige owens');

      // unknown names fall back to pairs when a known name anchors the run…
      component.setCast(file, 'angel long zz aa');
      expect(component.castOf(file)).toBe('angel long, zz aa');

      // …but a run the vocabulary corroborates nowhere is one NEW name and
      // stays whole ("Alex De La Flor" must not become "Alex De, La Flor")
      component.setCast(file, 'zz aa bb cc');
      expect(component.castOf(file)).toBe('zz aa bb cc');
      await vi.advanceTimersByTimeAsync(250);
    });

    // Regression: SCENE_SPLIT only knew canonical "Scene_N", so on a raw name
    // ("test movie.scene 1") sceneBaseOf fell back to the whole name and each
    // keystroke APPENDED the cast again: "... - Angel Long - Angel Long - ...".
    it('replaces, never accumulates, cast on a raw un-normalized scene name', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
      const file = makeFile({
        originalFileName: 'test movie.scene 1.mp4',
        workingBaseName: 'test movie.scene 1',
      });
      component.files = [file];

      component.setCast(file, 'Angel Long');
      component.setCast(file, 'Angel Long, Pai');
      component.setCast(file, 'Angel Long, Paige Owens');

      expect(file.workingBaseName).toBe('test movie.scene 1 - Angel Long, Paige Owens');
      expect(component.castOf(file)).toBe('Angel Long, Paige Owens');
      expect(component.sceneBaseOf(file)).toBe('test movie.scene 1');
      await vi.advanceTimersByTimeAsync(250);
    });

    it('does not segment while a short name is being typed', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'x' }));
      const file = makeFile({ workingBaseName: 'Ass Man - Scene_1' });
      component.files = [file];

      // 3 words stay whole — could be one name still being typed
      component.setCast(file, 'anna claire clouds');
      expect(component.castOf(file)).toBe('anna claire clouds');
      await vi.advanceTimersByTimeAsync(250);
    });

    it('searches the movie title only, without scene number or cast', () => {
      const file = makeFile({
        workingBaseName: 'Ass Man # 03 - Scene_1 - Angel Long',
      });

      // The template searches the GROUP title, and lookupQuery is what builds
      // that title — so assert the same composition the app performs.
      expect(component.lookupQuery(file)).toBe('Ass Man');
      const iafd = component.lookupSites.find((s) => s.label === 'IAFD')!;
      const url = component.lookupUrlForTitle(iafd, component.lookupQuery(file));
      expect(url).toContain('Ass%20Man');
      expect(url).not.toContain('Scene');
    });

    describe('tabbing between cast fields', () => {
      function renderCastRows(): HTMLInputElement[] {
        component.files = [
          makeFile({ workingBaseName: 'Ass Man - Scene_1', originalFileName: 'Ass Man - Scene_1.mp4', newFileName: '', needsNormalization: false }),
          makeFile({ workingBaseName: 'Ass Man - Scene_2', originalFileName: 'Ass Man - Scene_2.mp4', newFileName: '', needsNormalization: false }),
          makeFile({ workingBaseName: 'Anal Massage - Scene_1', originalFileName: 'Anal Massage - Scene_1.mp4', newFileName: '', needsNormalization: false }),
        ];
        component.activeTab = 'cast';
        fixture.detectChanges();
        return Array.from(fixture.nativeElement.querySelectorAll('input.cast-input'));
      }

      it('tab skips the working-name box and lands on the next cast field', () => {
        const inputs = renderCastRows();
        expect(inputs.length).toBe(3);
        inputs[0].focus();

        const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        inputs[0].dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(inputs[1]);
      });

      it('shift+tab goes back to the previous cast field', () => {
        const inputs = renderCastRows();
        inputs[2].focus();

        const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
        inputs[2].dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(inputs[1]);
      });

      // Focus must never be trapped in the table: at either end the browser's
      // own tab order takes over so the footer buttons stay reachable.
      it('does not trap focus at either end of the list', () => {
        const inputs = renderCastRows();

        const last = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        inputs[2].dispatchEvent(last);
        expect(last.defaultPrevented).toBe(false);

        const first = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
        inputs[0].dispatchEvent(first);
        expect(first.defaultPrevented).toBe(false);
      });
    });

    it('leaves the lookup links to the browser, with noopener', () => {
      // A plain anchor on purpose — see the comment in the template. Nothing
      // may intercept the click: window.open can only produce a tab (no
      // features) or a popup (features), never a normal window, and a popup
      // has no tab strip, so links opened from it land back in the main window.
      component.files = [
        makeFile({
          workingBaseName: 'Ass Man # 03 - Scene_1',
          originalFileName: 'Ass Man # 03 - Scene_1.mp4',
          newFileName: '',
          needsNormalization: false,
        }),
      ];
      component.activeTab = 'cast';
      fixture.detectChanges();

      const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.lookup-link'));
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.target).toBe('_blank');
        expect(link.rel).toBe('noopener noreferrer');
        expect(link.href).toContain('Ass%20Man');
      }
    });

    describe('copy title button', () => {
      function renderHeaderButton(): HTMLButtonElement {
        component.files = [
          makeFile({
            workingBaseName: 'Ass Man # 03 - Scene_1',
            originalFileName: 'Ass Man # 03 - Scene_1.mp4',
            newFileName: '',
            needsNormalization: false,
          }),
        ];
        component.activeTab = 'cast';
        fixture.detectChanges();
        return fixture.nativeElement.querySelector('button.copy-title');
      }

      it('copies the group title and confirms until the timeout', async () => {
        const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
        const button = renderHeaderButton();
        expect(button.textContent!.trim()).toBe('Copy');

        button.click();
        await vi.advanceTimersByTimeAsync(0); // resolve the clipboard promise
        fixture.detectChanges();

        expect(write).toHaveBeenCalledWith('Ass Man');
        expect(button.textContent).toContain('Copied');
        expect(button.classList).toContain('copied');

        await vi.advanceTimersByTimeAsync(1500);
        fixture.detectChanges();
        expect(button.textContent!.trim()).toBe('Copy');
        expect(button.classList).not.toContain('copied');
      });

      it('keeps the plain label when the clipboard write fails', async () => {
        vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
        vi.spyOn(console, 'error').mockReturnValue(undefined as never);
        const button = renderHeaderButton();

        button.click();
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();

        expect(button.textContent!.trim()).toBe('Copy');
        expect(button.classList).not.toContain('copied');
      });
    });

    it('loads the cast vocabulary on init', () => {
      const spy = vi.spyOn(fileService, 'getCastNames').mockReturnValue(of({ names: ['Angel Long', 'Jane Wilde'] }));
      component.files = [makeFile()];
      component.directory = '/Volumes/Download/fixed';

      component.ngOnInit();

      expect(spy).toHaveBeenCalledWith('/Volumes/Download/fixed', undefined);
      expect(component.castNames).toEqual(['Angel Long', 'Jane Wilde']);
    });

    it('feeds cast that landed on disk back into the vocabulary', () => {
      const spy = vi.spyOn(fileService, 'getCastNames').mockReturnValue(of({ names: [] }));
      const file = makeFile({
        originalFileName: 'Ass Man - Scene_1.mp4',
        newFileName: 'Ass Man - Scene_1 - Angel Long.mp4',
      });
      component.files = [file];
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'Ass Man - Scene_1.mp4',
              newFileName: 'Ass Man - Scene_1 - Angel Long.mp4',
              status: 'Renamed successfully',
            },
          ],
      }));

      component.directory = '/Volumes/Download/fixed';

      component.renameFiles();

      expect(spy).toHaveBeenCalledWith('/Volumes/Download/fixed', ['Angel Long']);
    });

    it('can skip harvesting the directory, yet still feed typed cast back', () => {
      // The Settings page opens this on whole library roots, where a harvest
      // would re-add names deliberately deleted from the store.
      const spy = vi.spyOn(fileService, 'getCastNames').mockReturnValue(of({ names: [] }));
      component.harvestDirectoryCastNames = false;
      component.directory = '/Volumes/Fixture/recorded';
      const file = makeFile({
        originalFileName: 'Ass Man - Scene_1.mp4',
        newFileName: 'Ass Man - Scene_1 - Angel Long.mp4',
      });
      component.files = [file];
      component.ngOnInit();
      expect(spy).toHaveBeenCalledWith(undefined, undefined);

      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'Ass Man - Scene_1.mp4',
              newFileName: 'Ass Man - Scene_1 - Angel Long.mp4',
              status: 'Renamed successfully',
            },
          ],
      }));
      component.renameFiles();
      expect(spy).toHaveBeenCalledWith(undefined, ['Angel Long']);
    });

    it('survives a vocabulary fetch failure', () => {
      vi.spyOn(fileService, 'getCastNames').mockReturnValue(throwError(() => new Error('offline')));
      component.files = [makeFile()];

      expect(() => component.ngOnInit()).not.toThrow();
      expect(component.castNames).toEqual([]);
    });
  });

  describe('tabs and castFiles', () => {
    it('starts on the normalize tab and can switch freely before renaming', () => {
      expect(component.activeTab).toBe('normalize');
      component.activeTab = 'cast';
      expect(component.activeTab).toBe('cast');
    });

    it('lists scene files that have no cast yet, and skips the rest', () => {
      const needsCast = makeFile({
        originalFileName: 'Ass Man - Scene_1.mp4',
        newFileName: '',
        needsNormalization: false,
      });
      const hasCast = makeFile({
        originalFileName: 'Ass Worship # 17 - Scene_1 - Kissa Sins.mp4',
        newFileName: '',
        needsNormalization: false,
      });
      const noScene = makeFile({
        originalFileName: 'Plain Title.mp4',
        newFileName: '',
        needsNormalization: false,
      });
      component.files = [noScene, hasCast, needsCast];

      expect(component.castFiles).toEqual([needsCast]);
    });

    it('shows names without extensions', () => {
      const file = makeFile({
        originalFileName: 'Ass Man - Scene_1.mp4',
        newFileName: 'Ass Man - Scene_1 - Jane Doe.mp4',
      });

      expect(component.effectiveBaseName(file)).toBe('Ass Man - Scene_1 - Jane Doe');
      expect(component.previewBaseName(file)).toBe('Ass Man - Scene_1 - Jane Doe');
    });

    it('uses the pending new name for included files and the on-disk name for excluded ones', () => {
      // Included: raw name has no canonical marker yet, but the pending
      // rename ends in one → counts under its future name.
      const pending = makeFile({
        originalFileName: 'title.sc4.mp4',
        newFileName: 'Title - Scene_4.mp4',
        exclude: false,
      });
      // Excluded: pending name would add a scene number, but it won't be
      // applied → judged (and shown) by its current on-disk name.
      const excluded = makeFile({
        originalFileName: 'other title.mp4',
        newFileName: 'Other Title - Scene_1.mp4',
        exclude: true,
      });
      component.files = [pending, excluded];

      expect(component.effectiveBaseName(pending)).toBe('Title - Scene_4');
      expect(component.effectiveBaseName(excluded)).toBe('other title');
      expect(component.castFiles).toEqual([pending]);
    });

    it('keeps a row in the list while a cast name is being typed into it', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'Ass Man - Scene_1 - Jane Doe' }));
      const file = makeFile({
        originalFileName: 'Ass Man - Scene_1.mp4',
        newFileName: '',
        needsNormalization: false,
      });
      component.files = [file];
      expect(component.castFiles).toEqual([file]);

      // Typing a cast name makes it stop qualifying — it must not vanish
      file.workingBaseName = 'Ass Man - Scene_1 - Jane Doe';
      component.onCastNameChange(file);
      await vi.advanceTimersByTimeAsync(250);

      expect(component.castFiles).toEqual([file]);
      expect(file.newFileName).toBe('Ass Man - Scene_1 - Jane Doe.mp4');
    });

    it('drops a row once its cast name is renamed onto disk', async () => {
      vi.spyOn(fileService, 'normalizeName').mockReturnValue(of({ normalized: 'Ass Man - Scene_1 - Jane Doe' }));
      vi.spyOn(fileService, 'renameTheFilesToNormalize').mockReturnValue(of({
          results: [
            {
              originalFileName: 'Ass Man - Scene_1.mp4',
              newFileName: 'Ass Man - Scene_1 - Jane Doe.mp4',
              status: 'Renamed successfully',
            },
          ],
      }));
      const file = makeFile({
        originalFileName: 'Ass Man - Scene_1.mp4',
        newFileName: '',
        needsNormalization: false,
      });
      component.files = [file];

      file.workingBaseName = 'Ass Man - Scene_1 - Jane Doe';
      component.onCastNameChange(file);
      await vi.advanceTimersByTimeAsync(250);
      component.renameFiles();

      expect(file.originalFileName).toBe('Ass Man - Scene_1 - Jane Doe.mp4');
      expect(component.castFiles).toEqual([]);
    });
  });
  describe('Add Cast grouping survives editing the title', () => {
    const volume = (scene: string) => makeFile({
        originalFileName: `Party of Three # 03 (2024) - ${scene}.mp4`,
        workingBaseName: `Party of Three # 03 (2024) - ${scene}`,
        newFileName: '',
      });

    it('keeps a row in its group while the title is being retyped', () => {
      const s1 = volume('Scene_1');
      const s2 = volume('Scene_2');
      component.files = [s1, s2];

      const keyBefore = component.trackGroup(0, component.castFileGroups[0]);

      // Mid-keystroke: a character has just been deleted from the title.
      s1.workingBaseName = 'Party of Three # 03 (2024 - Scene_1';
      component.onCastNameChange(s1);

      const after = component.castFileGroups;
      expect(after.length, 'row split into its own group').toBe(1);
      expect(after[0].files).toContain(s1);
      expect(component.trackGroup(0, after[0]), 'group identity changed -> *ngFor tears the row down').toBe(keyBefore);
    });

    it('does not drop the focused textarea when the title changes', () => {
      component.files = [volume('Scene_1'), volume('Scene_2')];
      component.activeTab = 'cast';
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const inputs = el.querySelectorAll<HTMLTextAreaElement>('.working-name-input');
      const typing = inputs[0];
      typing.focus();
      // Chrome skips the focus event when its window isn't the active one.
      // Fire it ourselves so (focus) runs every time, not just some runs.
      typing.dispatchEvent(new FocusEvent('focus'));
      expect(document.activeElement).toBe(typing);

      // Type the way a keystroke does. TestBed is zoneless, so
      // fixture.detectChanges() only refreshes views a template event has
      // marked dirty; setting the model directly left the row unchecked
      // whenever the focus event above was skipped, and NG0100 followed.
      typing.value = 'Party of Thre # 03 (2024) - Scene_1';
      typing.dispatchEvent(new Event('input'));
      expect(component.files[0].workingBaseName).toBe(typing.value);
      fixture.detectChanges();

      expect(document.activeElement, 'the row was rebuilt and the caret was lost').toBe(typing);
      expect(el.querySelectorAll<HTMLTextAreaElement>('.working-name-input')[0]).toBe(typing);
    });

    it('still shows the corrected title on the header and Copy button', () => {
      const s1 = volume('Scene_1');
      component.files = [s1];

      s1.workingBaseName = 'Party of Four # 03 (2024) - Scene_1';
      component.onCastNameChange(s1);

      expect(component.castFileGroups[0].title).toBe('Party of Four');
    });

    it('keeps a dismissed group dismissed after its title is edited', () => {
      const s1 = volume('Scene_1');
      component.files = [s1];
      component.dismissGroup(component.castFileGroups[0]);
      expect(component.castFiles).not.toContain(s1);

      s1.workingBaseName = 'Party of Four # 03 (2024) - Scene_1';
      component.onCastNameChange(s1);

      expect(component.castFiles, 'editing the title resurrected a dismissed group').not.toContain(s1);
    });
  });
});
