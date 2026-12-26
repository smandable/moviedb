import { ChangeDetectorRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { HttpClientTestingModule, HttpTestingController, } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { NormalizedFile } from '@services/file.service';
import { FileNormalizationModalComponent, RENAME_SUCCESS_STATUS, } from '@modals/file-normalization-modal/file-normalization-modal.component';

import { SETTINGS_COLLAPSED_CARDS_KEY, SettingsComponent, } from './settings.component';

describe('SettingsComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  let component: SettingsComponent;
  let fixture: ComponentFixture<SettingsComponent>;
  let httpMock: HttpTestingController;

  const settingsUrl = `${environment.apiBaseUrl}appSettings.php`;
  const manageUrl = `${environment.apiBaseUrl}castNamesManage.php`;
  const driveIndexUrl = `${environment.apiBaseUrl}driveIndex.php`;
  const consolidateUrl = `${environment.apiBaseUrl}consolidateMovies.php`;

  const neverBuiltStatus = {
    exists: false,
    builtAt: null,
    fileCount: 0,
    roots: [],
    missingRoots: [],
  };

  const fixtureConsolidateSettings = {
    drives: ['/Volumes/Fixture A/recorded', '/Volumes/Fixture B/recorded'],
    balanceTo: '/Volumes/Fixture B/recorded',
    targetFreeGb: 100,
    reserveGb: 20,
    balance: true,
    recursive: false,
  };

  const idleConsolidateStatus = {
    running: false,
    pid: null,
    lastRun: null,
    settings: fixtureConsolidateSettings,
  };

  beforeEach(async () => {
    localStorage.removeItem(SETTINGS_COLLAPSED_CARDS_KEY);
    await TestBed.configureTestingModule({
      imports: [
        SettingsComponent,
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      providers: [provideTranslateService()],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges(); // triggers ngOnInit
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.removeItem(SETTINGS_COLLAPSED_CARDS_KEY);
  });

  describe('collapsible cards', () => {
    const header = (id: string) => fixture.nativeElement.querySelector(`.card-header[data-card="${id}"]`) as HTMLElement;
    const body = (id: string) => header(id).nextElementSibling as HTMLElement;

    it('starts with every card open', () => {
      flushInit({});
      fixture.detectChanges();
      const headers = Array.from(fixture.nativeElement.querySelectorAll('.card-header.card-toggle')) as HTMLElement[];
      expect(headers.length).toBe(5);
      headers.forEach((h) => {
        expect(h.getAttribute('aria-expanded')).toBe('true');
        expect((h.nextElementSibling as HTMLElement).hidden).toBe(false);
      });
    });

    it('keeps the filename normalizer in the Normalization & Renaming card, not beside the drive index', () => {
      flushInit({});
      fixture.detectChanges();
      const headings = Array.from(body('normalization').querySelectorAll('h6')).map((h) => (h as HTMLElement).textContent!.trim());
      expect(headings).toEqual(['Cast Name Vocabulary', 'Normalize Library Filenames']);
      expect(body('normalization').querySelector('.normalize-toggle')).not.toBeNull();
      expect(header('normalize')).toBeNull();
      expect(body('index').querySelector('.normalize-toggle')).toBeNull();
    });

    it('collapses and expands on click, remembering the state', () => {
      flushInit({});
      fixture.detectChanges();

      header('index').click();
      fixture.detectChanges();
      expect(body('index').hidden).toBe(true);
      expect(header('index').getAttribute('aria-expanded')).toBe('false');
      expect(JSON.parse(localStorage.getItem(SETTINGS_COLLAPSED_CARDS_KEY)!)).toEqual(['index']);

      header('index').click();
      fixture.detectChanges();
      expect(body('index').hidden).toBe(false);
      expect(JSON.parse(localStorage.getItem(SETTINGS_COLLAPSED_CARDS_KEY)!)).toEqual([]);
    });

    it('toggles from the keyboard', () => {
      flushInit({});
      fixture.detectChanges();

      header('table').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      fixture.detectChanges();
      expect(body('table').hidden).toBe(true);
    });

    it('restores the remembered state on the next visit', () => {
      flushInit({});
      localStorage.setItem(SETTINGS_COLLAPSED_CARDS_KEY, JSON.stringify(['consolidation', 'directory']));

      const next = TestBed.createComponent(SettingsComponent);
      expect(next.componentInstance.isCardCollapsed('consolidation')).toBe(true);
      expect(next.componentInstance.isCardCollapsed('directory')).toBe(true);
      expect(next.componentInstance.isCardCollapsed('index')).toBe(false);
    });

    it('ignores unreadable stored state', () => {
      flushInit({});
      localStorage.setItem(SETTINGS_COLLAPSED_CARDS_KEY, '{not json');

      const next = TestBed.createComponent(SettingsComponent);
      expect(next.componentInstance.collapsedCards.size).toBe(0);
    });
  });

  function flushInit(settings: object = {}, names: string[] = ['Anna Example', 'Zoe Example'], indexStatus: object = neverBuiltStatus, consolidateStatus: object = idleConsolidateStatus, tableInfo: object = { activeDbTable: 'movies_het', dbTables: ['movies_het', 'movies_bi'] }) {
    httpMock
      .expectOne(settingsUrl)
      .flush({ settings, ...tableInfo });
    httpMock
      .expectOne(manageUrl)
      .flush({ names });
    httpMock
      .expectOne(driveIndexUrl)
      .flush(indexStatus);
    httpMock
      .expectOne(consolidateUrl)
      .flush(consolidateStatus);
  }

  it('should create and load settings + cast names on init', () => {
    flushInit({ defaultDirectory: '/Volumes/Elsewhere/' });

    expect(component).toBeTruthy();
    expect(component.defaultDirectory).toBe('/Volumes/Elsewhere/');
    expect(component.castNames.length).toBe(2);
    expect(component.castNamesLoaded).toBe(true);
  });

  it('falls back to the environment default directory when none is stored', () => {
    flushInit({});

    expect(component.defaultDirectory).toBe(environment.defaultDirectory);
  });

  it('filters names case-insensitively', () => {
    flushInit({}, ['Anna Example', 'Zoe Example', 'Annabelle Other']);

    component.filterText = 'anna';
    expect(component.filteredNames).toEqual([
      'Anna Example',
      'Annabelle Other',
    ]);
  });

  it('adds a name through the manage endpoint and clears the input', () => {
    flushInit({});

    component.newName = 'New Person';
    component.addName();

    const req = httpMock.expectOne(manageUrl);
    expect(req.request.body).toEqual({ action: 'add', name: 'New Person' });
    req.flush({
      names: ['Anna Example', 'New Person', 'Zoe Example'],
      added: 'New Person',
    });

    expect(component.castNames).toContain('New Person');
    expect(component.newName).toBe('');
    expect(component.castStatus).toBe('Added “New Person”.');
  });

  it('says a name is already listed instead of claiming an add that kept the stored casing', () => {
    // The server echoes the spelling the store KEPT — add is not authoritative
    // about casing, rename is. Reporting 'Added “Anna Example”' beside a list
    // still reading 'anna example' is the bug this covers.
    flushInit({}, ['anna example', 'Zoe Example']);

    component.newName = 'Anna Example';
    component.addName();

    const req = httpMock.expectOne(manageUrl);
    req.flush({
      names: ['anna example', 'Zoe Example'],
      added: 'anna example',
    });

    expect(component.castStatus).toBe('Already listed as “anna example”.');
    expect(component.castNames).toEqual(['anna example', 'Zoe Example']);
  });

  describe('cast name audit', () => {
    const auditUrl = `${environment.apiBaseUrl}castNamesAudit.php`;

    const auditResponse = {
      findings: [
        {
          key: 'duplicate|marla vex|marlavex',
          kind: 'duplicate',
          reason: 'Same name apart from case, accents, spacing or punctuation',
          names: [
            { name: 'MarlaVex', uses: 0, files: [] },
            { name: 'Marla Vex', uses: 4, files: ['/Volumes/X/a.mp4'] },
          ],
        },
        {
          key: 'variant|orlena rain|orlena rains|orlenna rains',
          kind: 'variant',
          reason: 'Spelled a letter or so apart',
          names: [
            { name: 'Orlena Rain', uses: 1, files: ['/Volumes/X/b.mp4'] },
            { name: 'Orlena Rains', uses: 2, files: [] },
            { name: 'Orlenna Rains', uses: 0, files: [] },
          ],
        },
        {
          key: 'junk|intro',
          kind: 'junk',
          reason: 'Contains the word “Intro”',
          names: [{ name: 'Intro', uses: 3, files: [] }],
        },
        {
          key: 'male|brock hale',
          kind: 'male',
          reason: 'Male first name “Brock”',
          names: [{ name: 'Brock Hale', uses: 1, files: [] }],
        },
      ],
      hidden: 2,
      total: 6,
      index: { builtAt: '2026-10-04T00:00:00+00:00', roots: [], fileCount: 100 },
    };

    function runAudit(response: object = auditResponse) {
      component.runCastAudit();
      const req = httpMock.expectOne(auditUrl);
      expect(req.request.body).toEqual({ action: 'run' });
      req.flush(response);
      fixture.detectChanges();
    }

    function auditEl(): HTMLElement {
      return fixture.nativeElement.querySelector('.cast-audit');
    }

    beforeEach(() => flushInit({}, ['Intro', 'Marla Vex', 'MarlaVex']));

    it('runs from the button and lists findings under their headings', () => {
      fixture.detectChanges();
      (auditEl().querySelector('.cast-audit-run') as HTMLButtonElement).click();
      httpMock.expectOne(auditUrl).flush(auditResponse);
      fixture.detectChanges();

      const sections = Array.from(auditEl().querySelectorAll<HTMLElement>('.cast-audit-section')).map((el) => el.dataset['kind']);
      expect(sections).toEqual(['duplicate', 'variant', 'junk', 'male']);
      expect(auditEl().querySelectorAll('.cast-audit-row').length).toBe(4);
      expect(auditEl().querySelector('.cast-audit-summary')!.textContent)
        .toContain('4 to review');
      expect(auditEl().querySelector('.cast-audit-summary')!.textContent)
        .toContain('2 marked not a problem');
      // A junk finding says why; a pair doesn't need to
      const rows = auditEl().querySelectorAll('.cast-audit-row');
      expect(rows[2].textContent).toContain('Contains the word “Intro”');
      expect(rows[3].querySelector('.cast-audit-name')!.textContent).toContain('Brock Hale');
      expect(rows[0].textContent).not.toContain('Same name apart');
      expect(rows[0].textContent).toContain('4 files');
    });

    it('disables the button while a check is in flight', () => {
      fixture.detectChanges();
      component.runCastAudit();
      component.runCastAudit(); // ignored: one request only
      fixture.detectChanges();
      const button = auditEl().querySelector('.cast-audit-run') as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      httpMock.expectOne(auditUrl).flush(auditResponse);
      fixture.detectChanges();
      expect(button.disabled).toBe(false);
    });

    it('says so when there is nothing to review', () => {
      runAudit({ ...auditResponse, findings: [], hidden: 0 });
      expect(auditEl().querySelector('.cast-audit-clean')).not.toBeNull();
      expect(auditEl().querySelector('.cast-audit-results')).toBeNull();
    });

    it('surfaces a failed check and re-enables the button', () => {
      component.runCastAudit();
      httpMock
        .expectOne(auditUrl)
        .flush({ message: 'Boom' }, { status: 500, statusText: 'Server Error' });
      expect(component.castAuditError).toBe('Boom');
      expect(component.castAuditRunning).toBe(false);
    });

    it('deleting a pair member keeps the other spelling on screen, resolved', () => {
      runAudit();
      vi.spyOn(window, 'confirm').mockReturnValue(true);

      component.deleteAuditName(auditResponse.findings[0].names[1]);
      const req = httpMock.expectOne(manageUrl);
      expect(req.request.body).toEqual({ action: 'delete', name: 'Marla Vex' });
      req.flush({ names: ['Intro', 'MarlaVex'], blocked: ['Marla Vex'], deleted: true });

      expect(component.castNames).toEqual(['Intro', 'MarlaVex']);
      expect(component.castBlocked).toEqual(['Marla Vex']);
      const duplicate = component.castAudit!.findings.find((f) => f.kind === 'duplicate')!;
      expect(duplicate.names.map((n) => n.name)).toEqual(['MarlaVex']);
      expect(component.isResolved(duplicate)).toBe(true);
      expect(component.castAuditStatus).toBe('Deleted “Marla Vex”.');

      fixture.detectChanges();
      const row = auditEl().querySelector('.cast-audit-resolved') as HTMLElement;
      expect(row.textContent).toContain('MarlaVex');
      expect(row.querySelector('.cast-audit-resolved-note')!.textContent).toContain('The only spelling left');
      // Nothing left to compare: no "use", no "Not a problem"; delete stays
      expect(row.querySelector('.cast-audit-use')).toBeNull();
      expect(row.querySelector('.cast-audit-dismiss')).toBeNull();
      expect(row.querySelector('[title="Delete"]')).not.toBeNull();
      // And it no longer counts as one to review
      expect(component.castAuditToReview).toBe(3);
    });

    describe('Delete all (Possibly male)', () => {
      const maleResponse = {
        ...auditResponse,
        findings: [
          ...auditResponse.findings,
          {
            key: 'male|tobin quarry',
            kind: 'male',
            reason: 'Male first name “Tobin”',
            names: [{ name: 'Tobin Quarry', uses: 0, files: [] }],
          },
        ],
      };

      it('is offered on the male section only', () => {
        runAudit(maleResponse);
        const buttons = auditEl().querySelectorAll('.cast-audit-delete-all');
        expect(buttons.length).toBe(1);
        expect(buttons[0].closest('.cast-audit-section')!.getAttribute('data-kind')).toBe('male');
        expect(buttons[0].textContent).toContain('Delete all 2');
      });

      it('deletes every name in the section in one request, after confirming', () => {
        runAudit(maleResponse);
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        (auditEl().querySelector('.cast-audit-delete-all') as HTMLButtonElement).click();
        const req = httpMock.expectOne(manageUrl);
        expect(req.request.body).toEqual({ action: 'deleteMany', names: ['Brock Hale', 'Tobin Quarry'] });
        expect(req.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
        req.flush({ names: ['Intro'], blocked: ['Brock Hale', 'Tobin Quarry'], deleted: 2 });

        expect(component.castAudit!.findings.some((f) => f.kind === 'male')).toBe(false);
        expect(component.castAudit!.findings.length).toBe(3);
        expect(component.castBlocked).toEqual(['Brock Hale', 'Tobin Quarry']);
        expect(component.castAuditStatus).toBe('Deleted 2 names.');
      });

      it('declining the confirm deletes nothing', () => {
        runAudit(maleResponse);
        vi.spyOn(window, 'confirm').mockReturnValue(false);
        component.deleteAllInSection(component.castAuditSections.find((s) => s.kind === 'male')!);
        expect(component.castAudit!.findings.length).toBe(5);
      });
    });

    it('deleting one of three spellings keeps the rest of the finding', () => {
      runAudit();
      vi.spyOn(window, 'confirm').mockReturnValue(true);

      component.deleteAuditName(auditResponse.findings[1].names[2]);
      httpMock.expectOne(manageUrl).flush({ names: [], deleted: true });

      const variant = component.castAudit!.findings.find((f) => f.kind === 'variant')!;
      expect(variant.names.map((n) => n.name)).toEqual(['Orlena Rain', 'Orlena Rains']);
      expect(component.castAuditStatus).toBe('Deleted “Orlenna Rains”.');
    });

    it('declining the confirm deletes nothing', () => {
      runAudit();
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      component.deleteAuditName(auditResponse.findings[2].names[0]);
      expect(component.castAudit!.findings.length).toBe(4);
    });

    it('renaming a name from the list drops it from the findings', () => {
      runAudit();
      component.startEdit('Intro');
      component.editValue = 'Introna Vale';
      component.saveEdit();
      httpMock
        .expectOne(manageUrl)
        .flush({ names: ['Introna Vale'], renamed: 'Introna Vale' });
      expect(component.castAudit!.findings.some((f) => f.kind === 'junk')).toBe(false);
    });

    it('"Not a problem" dismisses the finding and counts it hidden', () => {
      runAudit();
      (auditEl().querySelectorAll('.cast-audit-dismiss')[2] as HTMLButtonElement).click();
      const req = httpMock.expectOne(auditUrl);
      expect(req.request.body).toEqual({ action: 'dismiss', key: 'junk|intro' });
      req.flush({ success: true });

      expect(component.castAudit!.findings.length).toBe(3);
      expect(component.castAudit!.hidden).toBe(3);
      // The name itself stays in the vocabulary
      expect(component.castNames).toContain('Intro');
    });

    describe('findings marked "Not a problem"', () => {
      const withHidden = {
        ...auditResponse,
        findings: [
          ...auditResponse.findings,
          {
            key: 'male|tommy vale',
            kind: 'male',
            reason: 'Male first name “Tommy”',
            names: [{ name: 'Tommy Vale', uses: 20, files: [] }],
            hidden: true,
          },
        ],
        hidden: 1,
      };

      /** Click "show them" and answer the re-run with the hidden one included. */
      function showHidden() {
        runAudit({ ...auditResponse, hidden: 1 });
        (auditEl().querySelector('.cast-audit-show-hidden') as HTMLElement).click();
        const req = httpMock.expectOne(auditUrl);
        expect(req.request.body).toEqual({ action: 'run', includeHidden: true });
        req.flush(withHidden);
        fixture.detectChanges();
      }

      it('"show them" only shows them — nothing is un-hidden', () => {
        showHidden();
        const hiddenRows = auditEl().querySelectorAll('.cast-audit-hidden');
        expect(hiddenRows.length).toBe(1);
        expect(hiddenRows[0].querySelector('.cast-audit-undismiss')).not.toBeNull();
        expect(hiddenRows[0].querySelector('.cast-audit-dismiss')).toBeNull();
        // Counts leave the hidden one out
        expect(auditEl().querySelector('.cast-audit-summary')!.textContent).toContain('4 to review');
        expect(auditEl().querySelector('.cast-audit-show-hidden')!.textContent).toContain('hide them');
      });

      it('undo un-hides just that finding', () => {
        showHidden();
        (auditEl().querySelector('.cast-audit-undismiss') as HTMLElement).click();
        const req = httpMock.expectOne(auditUrl);
        expect(req.request.body).toEqual({ action: 'undismiss', key: 'male|tommy vale' });
        req.flush({ success: true });
        fixture.detectChanges();
        expect(component.castAudit!.hidden).toBe(0);
        expect(auditEl().querySelectorAll('.cast-audit-hidden').length).toBe(0);
        expect(auditEl().querySelector('.cast-audit-summary')!.textContent).toContain('5 to review');
      });

      it('marking one while hidden ones are shown keeps it in place, greyed', () => {
        showHidden();
        (auditEl().querySelectorAll('.cast-audit-dismiss')[0] as HTMLElement).click();
        httpMock.expectOne(auditUrl).flush({ success: true });
        fixture.detectChanges();
        expect(auditEl().querySelectorAll('.cast-audit-hidden').length).toBe(2);
        expect(component.castAudit!.hidden).toBe(2);
      });

      it('Delete all skips the women marked "Not a problem"', () => {
        showHidden();
        const button = auditEl().querySelector('.cast-audit-delete-all') as HTMLButtonElement;
        expect(button.textContent).toContain('Delete all 1');
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        button.click();
        const req = httpMock.expectOne(manageUrl);
        expect(req.request.body).toEqual({ action: 'deleteMany', names: ['Brock Hale'] });
        req.flush({ names: [], blocked: ['Brock Hale'], deleted: 1 });
      });

      it('"hide them" goes back to the plain list', () => {
        showHidden();
        (auditEl().querySelector('.cast-audit-show-hidden') as HTMLElement).click();
        const req = httpMock.expectOne(auditUrl);
        expect(req.request.body).toEqual({ action: 'run' });
        req.flush({ ...auditResponse, hidden: 1 });
        fixture.detectChanges();
        expect(auditEl().querySelectorAll('.cast-audit-hidden').length).toBe(0);
      });
    });

    it('folds the findings away under the summary, and a new check opens them', () => {
      runAudit();
      const toggle = auditEl().querySelector('.cast-audit-toggle') as HTMLElement;
      expect(toggle.getAttribute('aria-expanded')).toBe('true');

      toggle.click();
      fixture.detectChanges();
      expect(auditEl().querySelector('.cast-audit-results')).toBeNull();
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      // The count stays visible while folded
      expect(auditEl().querySelector('.cast-audit-summary')!.textContent)
        .toContain('4 to review');

      toggle.click();
      fixture.detectChanges();
      expect(auditEl().querySelector('.cast-audit-results')).not.toBeNull();

      toggle.click();
      fixture.detectChanges();
      runAudit();
      expect(auditEl().querySelector('.cast-audit-results')).not.toBeNull();
    });

    describe('use this spelling', () => {
      const previewFiles = [
        {
          path: '/Volumes/X/Sample # 01 - Scene_1 - Orlena Rain.mp4',
          dir: '/Volumes/X',
          file: 'Sample # 01 - Scene_1 - Orlena Rain.mp4',
          newFile: 'Sample # 01 - Scene_1 - Orlena Rains.mp4',
          conflict: false,
        },
        {
          path: '/Volumes/X/Sample # 02 - Scene_1 - Orlenna Rains.mp4',
          dir: '/Volumes/X',
          file: 'Sample # 02 - Scene_1 - Orlenna Rains.mp4',
          newFile: 'Sample # 02 - Scene_1 - Orlena Rains.mp4',
          conflict: true,
        },
      ];

      /** Click ✅ on "Orlena Rains" (the variant finding's 2nd name) and answer the preview. */
      function preview(files: object[] = previewFiles) {
        runAudit();
        const variantRow = auditEl().querySelectorAll('.cast-audit-row')[1];
        (variantRow.querySelectorAll('.cast-audit-use')[1] as HTMLElement).click();
        const req = httpMock.expectOne(auditUrl);
        expect(req.request.body).toEqual({
          action: 'respellPreview',
          from: ['Orlena Rain', 'Orlenna Rains'],
          to: 'Orlena Rains',
        });
        req.flush({ files });
        fixture.detectChanges();
      }

      function respellEl(): HTMLElement | null {
        return auditEl().querySelector('.cast-respell');
      }

      it('offers ✅ on duplicates and variants only', () => {
        runAudit();
        const rows = auditEl().querySelectorAll('.cast-audit-row');
        expect(rows[0].querySelectorAll('.cast-audit-use').length).toBe(2);
        expect(rows[1].querySelectorAll('.cast-audit-use').length).toBe(3);
        expect(rows[2].querySelectorAll('.cast-audit-use').length).toBe(0);
        expect(rows[3].querySelectorAll('.cast-audit-use').length).toBe(0);
      });

      it('previews the renames under the finding, flagging blocked ones', () => {
        preview();
        const box = respellEl()!;
        expect(box.closest('.cast-audit-row')).toBe(auditEl().querySelectorAll('.cast-audit-row')[1]);
        expect(box.textContent).toContain('Rename 1 file to Orlena Rains');
        const items = box.querySelectorAll('.cast-respell-files li');
        expect(items.length).toBe(2);
        expect(items[1].classList).toContain('text-danger');
        expect(items[1].textContent).toContain('already exists');
        expect(box.querySelector('.cast-respell-confirm')!.textContent).toContain('Rename 1 file');
      });

      it('confirming renames only the unblocked files and leaves the kept spelling, resolved', () => {
        preview([previewFiles[0]]);
        (respellEl()!.querySelector('.cast-respell-confirm') as HTMLButtonElement).click();
        const req = httpMock.expectOne(auditUrl);
        expect(req.request.body).toEqual({
          action: 'respell',
          from: ['Orlena Rain', 'Orlenna Rains'],
          to: 'Orlena Rains',
          files: [previewFiles[0].path],
        });
        expect(req.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
        req.flush({
          results: [{ path: previewFiles[0].path, newFile: previewFiles[0].newFile, renamed: true }],
          renamed: 1,
          failed: 0,
          notPreviewed: 0,
          indexUpdated: true,
          names: ['Intro', 'Marla Vex', 'MarlaVex', 'Orlena Rains'],
          removed: true,
        });
        fixture.detectChanges();

        expect(component.castNames).toContain('Orlena Rains');
        const variant = component.castAudit!.findings.find((f) => f.kind === 'variant')!;
        expect(variant.names.map((n) => n.name)).toEqual(['Orlena Rains']);
        expect(component.isResolved(variant)).toBe(true);
        expect(respellEl()).toBeNull();
        expect(component.castAuditStatus).toBe('Renamed 1 file to “Orlena Rains”. Removed “Orlena Rain”, “Orlenna Rains” from the list.');
      });

      /** The re-preview an unfinished respell sends, answered with what's left. */
      function flushRefresh(files: object[]) {
        const req = httpMock.expectOne(auditUrl);
        expect(req.request.body.action).toBe('respellPreview');
        req.flush({ files });
        fixture.detectChanges();
      }

      it('keeps the finding, says why in the box, and shows what is left', () => {
        preview();
        component.confirmRespell();
        const req = httpMock.expectOne(auditUrl);
        // The blocked file is never sent
        expect(req.request.body.files).toEqual([previewFiles[0].path]);
        req.flush({
          results: [{ path: previewFiles[0].path, newFile: previewFiles[0].newFile, renamed: true }],
          renamed: 1,
          failed: 0,
          notPreviewed: 1,
          indexUpdated: true,
          names: ['Orlena Rain', 'Orlena Rains', 'Orlenna Rains'],
          removed: false,
        });
        expect(component.castRespellBusy).toBe(true); // until the refresh lands
        flushRefresh([previewFiles[1]]);

        expect(component.castAudit!.findings.some((f) => f.kind === 'variant')).toBe(true);
        expect(component.castRespellBusy).toBe(false);
        expect(respellEl()!.querySelector('.cast-respell-message')!.textContent!.trim()).toBe('Renamed 1 file to “Orlena Rains”. 1 was left alone. ' +
          '“Orlena Rain”, “Orlenna Rains” stays in the list while files still use it.');
        expect(respellEl()!.querySelectorAll('.cast-respell-files li').length).toBe(1);
      });

      it('reports a failed rename and a stale index', () => {
        preview([previewFiles[0]]);
        component.confirmRespell();
        httpMock.expectOne(auditUrl).flush({
          results: [{ path: previewFiles[0].path, newFile: previewFiles[0].newFile, renamed: false, error: 'Rename failed: Permission denied' }],
          renamed: 0,
          failed: 1,
          notPreviewed: 0,
          indexUpdated: false,
          names: ['Orlena Rain', 'Orlena Rains', 'Orlenna Rains'],
          removed: false,
        });
        flushRefresh([previewFiles[0]]);
        expect(component.castRespellMessage).toContain("1 couldn't be renamed (Rename failed: Permission denied)");
        expect(component.castRespellMessage).toContain('rebuild it under Drive Index');
      });

      it('a respell that dies partway says so in the box and shows what is left', () => {
        preview([previewFiles[0], { ...previewFiles[0], path: '/Volumes/Y/b.mp4', file: 'b.mp4' }]);
        component.confirmRespell();
        httpMock.expectOne(auditUrl).flush(null, { status: 500, statusText: 'Internal Server Error' });
        flushRefresh([{ ...previewFiles[0], path: '/Volumes/Y/b.mp4', file: 'b.mp4' }]);

        const message = respellEl()!.querySelector('.cast-respell-message')!.textContent!;
        expect(message).toContain('500');
        expect(message).toContain("Renames that went through are kept; what's left is below.");
        expect(respellEl()!.querySelector('.cast-respell-confirm')!.textContent).toContain('Rename 1 file');
        expect((respellEl()!.querySelector('.cast-respell-confirm') as HTMLButtonElement).disabled).toBe(false);
      });

      it('once nothing is left, the box offers to just remove the spellings', () => {
        preview([previewFiles[0]]);
        component.confirmRespell();
        httpMock.expectOne(auditUrl).flush(null, { status: 500, statusText: 'Internal Server Error' });
        flushRefresh([]);
        expect(respellEl()!.querySelector('.cast-respell-confirm')!.textContent).toContain('Remove from list');
      });

      it('with no files to rename, offers to just remove the spellings', () => {
        preview([]);
        expect(respellEl()!.textContent).toContain('No indexed file uses');
        expect(respellEl()!.querySelector('.cast-respell-confirm')!.textContent).toContain('Remove from list');
      });

      it('unticking a look-alike spelling previews and renames only the ticked ones', () => {
        preview();
        const boxes = respellEl()!.querySelectorAll<HTMLInputElement>('.cast-respell-spellings input');
        expect(Array.from(boxes).map((b) => b.checked)).toEqual([true, true]);

        boxes[1].click(); // "Orlenna Rains" is someone else
        const req = httpMock.expectOne(auditUrl);
        expect(req.request.body).toEqual({ action: 'respellPreview', from: ['Orlena Rain'], to: 'Orlena Rains' });
        req.flush({ files: [previewFiles[0]] });
        fixture.detectChanges();
        expect(respellEl()!.textContent).toContain('then remove “Orlena Rain” from the list');

        component.confirmRespell();
        const respell = httpMock.expectOne(auditUrl);
        expect(respell.request.body.from).toEqual(['Orlena Rain']);
        respell.flush({
          results: [{ path: previewFiles[0].path, newFile: previewFiles[0].newFile, renamed: true }],
          renamed: 1,
          failed: 0,
          notPreviewed: 0,
          indexUpdated: true,
          names: ['Orlena Rains', 'Orlenna Rains'],
          removed: true,
        });
        // The look-alike pair stays, to be marked "Not a problem"
        const variant = component.castAudit!.findings.find((f) => f.kind === 'variant')!;
        expect(variant.names.map((n) => n.name)).toEqual(['Orlena Rains', 'Orlenna Rains']);
        expect(component.castAuditStatus).toBe('Renamed 1 file to “Orlena Rains”. Removed “Orlena Rain” from the list.');
      });

      it('with every spelling unticked there is nothing to confirm', () => {
        preview();
        component.toggleRespellSpelling('Orlena Rain');
        httpMock.expectOne(auditUrl).flush({ files: [previewFiles[1]] });
        component.toggleRespellSpelling('Orlenna Rains'); // the last one: no request
        fixture.detectChanges();
        expect(respellEl()!.textContent).toContain('Tick a spelling to replace');
        const confirm = respellEl()!.querySelector('.cast-respell-confirm') as HTMLButtonElement;
        expect(confirm.disabled).toBe(true);
        component.confirmRespell(); // afterEach's verify() fails on any request
        // Ticking one again previews it
        component.toggleRespellSpelling('Orlenna Rains');
        expect(httpMock.expectOne(auditUrl).request.body.from).toEqual(['Orlenna Rains']);
      });

      it('a two-spelling finding has no checkboxes', () => {
        runAudit();
        (auditEl().querySelectorAll('.cast-audit-row')[0].querySelector('.cast-audit-use') as HTMLElement).click();
        httpMock.expectOne(auditUrl).flush({ files: [] });
        fixture.detectChanges();
        expect(respellEl()!.querySelector('.cast-respell-spellings')).toBeNull();
      });

      it('cancel closes the preview without renaming', () => {
        preview();
        (respellEl()!.querySelector('.cast-respell-cancel') as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(respellEl()).toBeNull();
      });

      it('a refused respell (consolidation running) surfaces inline and keeps the preview', () => {
        preview();
        component.confirmRespell();
        httpMock
          .expectOne(auditUrl)
          .flush({ message: 'A consolidation is moving files' }, { status: 409, statusText: 'Conflict' });
        flushRefresh(previewFiles);
        expect(component.castRespellMessage).toContain('A consolidation is moving files');
        expect(component.castRespell).not.toBeNull();
        expect(component.castRespellBusy).toBe(false);
      });

      it('is unavailable while a consolidation runs', () => {
        runAudit();
        component.isConsolidating = true;
        (auditEl().querySelectorAll('.cast-audit-use')[0] as HTMLElement).click();
        // afterEach's verify() fails on any preview request
        expect(component.castRespell).toBeNull();
      });

      it('deleting a spelling closes a preview that involves it', () => {
        preview();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        component.deleteAuditName(auditResponse.findings[1].names[0]);
        httpMock.expectOne(manageUrl).flush({ names: [], deleted: true });
        expect(component.castRespell).toBeNull();
      });
    });

    it('clicking a name shows it in the list above', () => {
      runAudit();
      (auditEl().querySelector('.cast-audit-name a') as HTMLElement).click();
      expect(component.filterText).toBe('MarlaVex');
    });
  });

  describe('male names', () => {
    it('marks a listed name as male after asking, and takes one off the list', () => {
      flushInit({}, ['Anna Example', 'Tobin Quarry']);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.cast-male-toggle')!.textContent).toContain('Male names (0)');

      const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
      el.querySelectorAll<HTMLElement>('.cast-mark-male')[1].click();
      expect(ask).toHaveBeenCalled();
      const mark = httpMock.expectOne(manageUrl);
      expect(mark.request.body).toEqual({ action: 'markMale', name: 'Tobin Quarry' });
      mark.flush({ names: ['Anna Example'], blocked: [], male: ['Tobin Quarry'], markedMale: 'Tobin Quarry' });

      expect(component.castNames).toEqual(['Anna Example']);
      expect(component.castMale).toEqual(['Tobin Quarry']);
      expect(component.castStatus).toBe('Marked “Tobin Quarry” as male.');

      fixture.detectChanges();
      (el.querySelector('.cast-male-toggle') as HTMLElement).click();
      fixture.detectChanges();
      (el.querySelector('.cast-male-remove') as HTMLElement).click();
      const unmark = httpMock.expectOne(manageUrl);
      expect(unmark.request.body).toEqual({ action: 'unmarkMale', name: 'Tobin Quarry' });
      unmark.flush({ names: ['Anna Example'], blocked: [], male: [], unmarkedMale: 'Tobin Quarry' });
      expect(component.castMale).toEqual([]);
      // nothing goes back into the vocabulary
      expect(component.castNames).toEqual(['Anna Example']);
    });

    it('does nothing when the question is declined', () => {
      flushInit({}, ['Anna Example']);
      fixture.detectChanges();
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      (fixture.nativeElement.querySelector('.cast-mark-male') as HTMLElement).click();
      httpMock.expectNone(manageUrl);
    });

    it('adds a name the vocabulary never held, without asking', () => {
      flushInit({}, ['Anna Example']);
      const ask = vi.spyOn(window, 'confirm');
      component.newMaleName = '  Marlon Vexley ';
      component.markMale(component.newMaleName);
      expect(ask).not.toHaveBeenCalled();
      const req = httpMock.expectOne(manageUrl);
      expect(req.request.body).toEqual({ action: 'markMale', name: 'Marlon Vexley' });
      req.flush({ names: ['Anna Example'], blocked: [], male: ['Marlon Vexley'], markedMale: 'Marlon Vexley' });
      expect(component.castMale).toEqual(['Marlon Vexley']);
      expect(component.newMaleName).toBe('');
    });

    it('"not male" takes a name off the list and into the vocabulary in one click', () => {
      flushInit({}, ['Anna Example']);
      component.castMale = ['Tobin Quarry', 'Wren Halloway'];
      component.castMaleExpanded = true;
      component.newName = 'half-typed';
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;

      el.querySelectorAll<HTMLElement>('.cast-male-not-male')[1].click();

      // The vocabulary's own add: the server takes an added name off the male list
      const req = httpMock.expectOne(manageUrl);
      expect(req.request.body).toEqual({ action: 'add', name: 'Wren Halloway' });
      req.flush({
        names: ['Anna Example', 'Wren Halloway'],
        blocked: [],
        male: ['Tobin Quarry'],
        added: 'Wren Halloway',
        unmarkedMale: 'Wren Halloway',
      });

      expect(component.castMale).toEqual(['Tobin Quarry']);
      expect(component.castNames).toEqual(['Anna Example', 'Wren Halloway']);
      expect(component.castStatus).toBe('“Wren Halloway” is back in the vocabulary, no longer listed as male.');
      // a click in the male list leaves the Add box's text alone
      expect(component.newName).toBe('half-typed');
      fixture.detectChanges();
      expect(el.querySelectorAll('.cast-male-not-male').length).toBe(1);
    });

    it('says so when a name typed into Add was listed as male', () => {
      flushInit({}, ['Anna Example']);
      component.castMale = ['Wren Halloway'];
      component.newName = 'Wren Halloway';
      component.addName();

      httpMock.expectOne(manageUrl).flush({
        names: ['Anna Example', 'Wren Halloway'],
        blocked: [],
        male: [],
        added: 'Wren Halloway',
        unmarkedMale: 'Wren Halloway',
      });

      expect(component.castStatus).toBe('Added “Wren Halloway” (was listed as male).');
      expect(component.castMale).toEqual([]);
      expect(component.newName).toBe('');
    });
  });

  describe('deleted names', () => {
    it('lists them collapsed, and restores one', () => {
      flushInit({}, ['Anna Example']);
      // flushInit answers the list without a blocklist; deletes bring one in
      component.castBlocked = ['Marla Vex', 'Tobin Quarry'];
      fixture.componentRef.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.cast-blocked-toggle')!.textContent).toContain('Deleted names (2)');
      expect(el.querySelector('.cast-blocked-list')).toBeNull();

      (el.querySelector('.cast-blocked-toggle') as HTMLElement).click();
      fixture.detectChanges();
      const restore = el.querySelectorAll<HTMLElement>('.cast-blocked-restore');
      expect(restore.length).toBe(2);
      restore[1].click();
      const req = httpMock.expectOne(manageUrl);
      expect(req.request.body).toEqual({ action: 'restore', name: 'Tobin Quarry' });
      req.flush({ names: ['Anna Example', 'Tobin Quarry'], blocked: ['Marla Vex'], restored: 'Tobin Quarry' });

      expect(component.castNames).toEqual(['Anna Example', 'Tobin Quarry']);
      expect(component.castBlocked).toEqual(['Marla Vex']);
      expect(component.castStatus).toBe('Restored “Tobin Quarry”.');
    });

    it('loads the blocklist with the names', () => {
      httpMock.expectOne(settingsUrl).flush({ settings: {} });
      httpMock.expectOne(manageUrl).flush({ names: ['Anna Example'], blocked: ['Marla Vex'] });
      httpMock.expectOne(driveIndexUrl).flush(neverBuiltStatus);
      httpMock.expectOne(consolidateUrl).flush(idleConsolidateStatus);
      expect(component.castBlocked).toEqual(['Marla Vex']);
    });

    it('"Forget all" empties the list after a confirm, and undo brings it back', () => {
      flushInit({}, ['Anna Example']);
      component.castBlocked = ['Marla Vex', 'Tobin Quarry'];
      fixture.componentRef.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

      (el.querySelector('.cast-blocked-forget') as HTMLElement).click();
      expect(vi.mocked(confirmSpy).mock.lastCall![0]).toContain('come back when Add Cast');
      // The link sits in the toggle row but must not toggle it
      expect(component.castBlockedExpanded).toBe(false);
      const req = httpMock.expectOne(manageUrl);
      expect(req.request.body).toEqual({ action: 'forgetBlocked' });
      expect(req.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
      req.flush({ names: ['Anna Example'], blocked: [], forgotten: 2 });
      fixture.detectChanges();

      expect(el.querySelector('.cast-blocked')).toBeNull();
      expect(el.querySelector('.cast-blocked-forgotten')!.textContent).toContain('Forgot 2 deleted names.');

      (el.querySelector('.cast-blocked-undo') as HTMLElement).click();
      const undo = httpMock.expectOne(manageUrl);
      expect(undo.request.body).toEqual({ action: 'undoForget' });
      undo.flush({ names: ['Anna Example'], blocked: ['Marla Vex', 'Tobin Quarry'], restored: 2 });
      fixture.detectChanges();
      expect(component.castBlocked).toEqual(['Marla Vex', 'Tobin Quarry']);
      expect(el.querySelector('.cast-blocked-forgotten')).toBeNull();
    });

    it('declining the confirm forgets nothing', () => {
      flushInit({}, ['Anna Example']);
      component.castBlocked = ['Marla Vex'];
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      component.forgetAllBlocked(); // afterEach's verify() fails on any request
      expect(component.castBlocked).toEqual(['Marla Vex']);
    });

    it('a later delete withdraws the undo (its backup is gone)', () => {
      flushInit({}, ['Anna Example']);
      component.castBlockedForgotten = 2;
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      component.deleteName('Anna Example');
      httpMock.expectOne(manageUrl).flush({ names: [], blocked: ['Anna Example'], deleted: true });
      expect(component.castBlockedForgotten).toBe(0);
    });

    it('is hidden when nothing has been deleted', () => {
      flushInit({});
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.cast-blocked')).toBeNull();
    });
  });

  it('saves the default directory and reports unmounted volumes', () => {
    flushInit({});

    component.defaultDirectory = '/Volumes/NotMounted/';
    component.saveDirectory();

    const req = httpMock.expectOne(settingsUrl);
    expect(req.request.body).toEqual({
      defaultDirectory: '/Volumes/NotMounted/',
    });
    req.flush({
      success: true,
      settings: { defaultDirectory: '/Volumes/NotMounted/' },
      directoryExists: false,
    });

    expect(component.directoryStatus).toBe('saved');
    expect(component.directoryMessage).toContain('unmounted');
  });

  describe('catalog table', () => {
    const radios = () => Array.from(fixture.nativeElement.querySelectorAll('input[name="dbTable"]')) as HTMLInputElement[];

    it('shows the table in effect', () => {
      flushInit({}, undefined, undefined, undefined, {
        activeDbTable: 'movies_bi',
        dbTables: ['movies_het', 'movies_bi'],
      });
      fixture.detectChanges();

      expect(component.dbTable).toBe('movies_bi');
      expect(radios().map((r) => [r.value, r.checked])).toEqual([
        ['movies_het', false],
        ['movies_bi', true],
      ]);
    });

    it('saves on change', () => {
      flushInit({});
      fixture.detectChanges();

      radios()[1].click();

      const req = httpMock.expectOne(settingsUrl);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ dbTable: 'movies_bi' });
      req.flush({
        success: true,
        settings: { dbTable: 'movies_bi' },
        directoryExists: null,
        activeDbTable: 'movies_bi',
        dbTables: ['movies_het', 'movies_bi'],
      });

      expect(component.dbTable).toBe('movies_bi');
      expect(component.dbTableStatus).toBe('saved');
      expect(component.dbTableMessage).toContain('movies_bi');
    });

    it('reverts when the save fails', () => {
      flushInit({});

      component.saveDbTable('movies_bi');
      httpMock
        .expectOne(settingsUrl)
        .flush({ message: 'dbTable must be one of: movies_het, movies_bi' }, { status: 400, statusText: 'Bad Request' });

      expect(component.dbTable).toBe('movies_het');
      expect(component.dbTableStatus).toBe('error');
      expect(component.dbTableMessage).toContain('must be one of');
    });

    it('does nothing when the choice is unchanged', () => {
      flushInit({});

      component.saveDbTable('movies_het');

      httpMock.expectNone(settingsUrl);
      expect(component.dbTableStatus).toBe('idle');
    });
  });

  describe('needs-cast move-up toggle', () => {
    it('defaults ON when the settings omit the key', () => {
      flushInit({});

      expect(component.moveRenamedUpFromNeedsCast).toBe(true);
    });

    it('adopts a stored false', () => {
      flushInit({ moveRenamedUpFromNeedsCast: false });

      expect(component.moveRenamedUpFromNeedsCast).toBe(false);
    });

    it('saves on toggle', () => {
      flushInit({});

      component.saveMoveUpSetting(false);

      const req = httpMock.expectOne(settingsUrl);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ moveRenamedUpFromNeedsCast: false });
      req.flush({
        success: true,
        settings: { moveRenamedUpFromNeedsCast: false },
        directoryExists: null,
      });

      expect(component.moveRenamedUpFromNeedsCast).toBe(false);
      expect(component.moveUpStatus).toBe('saved');
    });

    it('reverts the checkbox when the save fails', () => {
      flushInit({});

      component.saveMoveUpSetting(false);
      httpMock
        .expectOne(settingsUrl)
        .flush({ message: 'Failed to write settings file' }, { status: 500, statusText: 'Server Error' });

      // The server kept the old value, so the checkbox must show it
      expect(component.moveRenamedUpFromNeedsCast).toBe(true);
      expect(component.moveUpStatus).toBe('error');
      expect(component.moveUpMessage).toContain('Failed to write');
    });
  });

  describe('drive index card', () => {
    it('adopts the server\'s effective roots when none are stored', () => {
      // The server (drive_index_lib.php) owns the defaults; the status
      // endpoint reports the effective roots and the editor shows those.
      flushInit({}, undefined, {
        ...neverBuiltStatus,
        roots: ['/Volumes/Fixture A/recorded', '/Volumes/Fixture B/recorded'],
      });

      expect(component.driveIndexRoots).toEqual([
        '/Volumes/Fixture A/recorded',
        '/Volumes/Fixture B/recorded',
      ]);
    });

    it('stored roots win over the server\'s effective roots', () => {
      flushInit({ driveIndexRoots: ['/Volumes/Stored Root'] }, undefined, {
        ...neverBuiltStatus,
        roots: ['/Volumes/Server Root'],
      });

      expect(component.driveIndexRoots).toEqual(['/Volumes/Stored Root']);
    });

    it('loads stored roots from app settings', () => {
      flushInit({
        driveIndexRoots: ['/Volumes/Fixture A/recorded', '/Volumes/Fixture B'],
      });

      expect(component.driveIndexRoots).toEqual([
        '/Volumes/Fixture A/recorded',
        '/Volumes/Fixture B',
      ]);
    });

    it('reports "Never built" from the status endpoint', () => {
      flushInit({});

      expect(component.indexStatus?.exists).toBe(false);
      expect(component.indexStatusLine).toBe('Never built');
    });

    it('saves the roots, trimming and dropping blank rows', () => {
      flushInit({});

      component.driveIndexRoots = [
        '/Volumes/Fixture A/recorded ',
        '   ',
        '/Volumes/Fixture B',
      ];
      component.saveRoots();

      const req = httpMock.expectOne(settingsUrl);
      expect(req.request.body).toEqual({
        driveIndexRoots: ['/Volumes/Fixture A/recorded', '/Volumes/Fixture B'],
      });
      req.flush({
        success: true,
        settings: {
          driveIndexRoots: [
            '/Volumes/Fixture A/recorded',
            '/Volumes/Fixture B',
          ],
        },
        directoryExists: null,
      });

      expect(component.rootsStatus).toBe('saved');
      expect(component.driveIndexRoots).toEqual([
        '/Volumes/Fixture A/recorded',
        '/Volumes/Fixture B',
      ]);
    });

    it('refuses to save when every root is blank', () => {
      flushInit({});

      component.driveIndexRoots = ['   ', ''];
      component.saveRoots();

      // No request goes out — afterEach's verify() would catch one
      expect(component.rootsStatus).toBe('error');
      expect(component.rootsMessage).toContain('At least one root');
    });

    it('rebuild posts to the endpoint and refreshes the shown status', () => {
      flushInit({});
      expect(component.indexStatusLine).toBe('Never built');

      component.rebuildIndex();
      expect(component.isRebuilding).toBe(true);

      const req = httpMock.expectOne(driveIndexUrl);
      expect(req.request.body).toEqual({ action: 'rebuild' });
      // The live endpoint's success shape: no `exists` key — a successful
      // rebuild must still flip the status line off "Never built"
      req.flush({
        success: true,
        builtAt: '2026-08-08T10:00:00Z',
        fileCount: 42,
        roots: ['/Volumes/Fixture A/recorded'],
        missingRoots: [],
      });

      expect(component.isRebuilding).toBe(false);
      expect(component.indexStatus?.exists).toBe(true);
      expect(component.indexStatus?.fileCount).toBe(42);
      expect(component.indexStatusLine).toContain('Indexed 42 files');
    });

    it('polls progress every 500ms during a rebuild and stops after', async () => {
      flushInit({});
      component.rebuildIndex();
      const rebuildReq = httpMock.expectOne((r) => r.url === driveIndexUrl && r.body.action === 'rebuild');

      await vi.advanceTimersByTimeAsync(500);
      httpMock
        .expectOne((r) => r.url === driveIndexUrl && r.body.action === 'progress')
        .flush({
          active: true,
          root: '/Volumes/Fixture A/recorded',
          rootsDone: 1,
          rootsTotal: 5,
          entries: 12345,
        });
      expect(component.rebuildProgressLine).toContain('Fixture A/recorded');
      expect(component.rebuildProgressLine).toContain('(2/5)');
      expect(component.rebuildProgressLine).toContain('12,345');

      rebuildReq.flush({
        success: true,
        builtAt: '2026-08-08T10:00:00Z',
        fileCount: 42,
        roots: [],
        missingRoots: [],
      });
      expect(component.isRebuilding).toBe(false);
      expect(component.rebuildProgress).toBeNull();

      // Polling must stop with the rebuild
      await vi.advanceTimersByTimeAsync(2000);
      httpMock.expectNone((r) => r.url === driveIndexUrl && r.body.action === 'progress');
    });

    it('surfaces a rebuild failure without wedging the button', () => {
      flushInit({});

      component.rebuildIndex();
      httpMock
        .expectOne(driveIndexUrl)
        .flush({ message: 'A rebuild is already running' }, { status: 500, statusText: 'Server Error' });

      expect(component.isRebuilding).toBe(false);
      expect(component.rebuildError).toBe('A rebuild is already running');
    });

    it('collapses the roots editor by default and expands on toggle', () => {
      flushInit({ driveIndexRoots: ['/Volumes/Fixture A/recorded'] });
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(component.rootsExpanded).toBe(false);
      expect(el.querySelector('.root-input')).toBeNull();
      const toggle = el.querySelector('.roots-toggle') as HTMLElement;
      expect(toggle.textContent).toContain('Library roots (1)');

      toggle.click();
      fixture.detectChanges();

      expect(component.rootsExpanded).toBe(true);
      expect(el.querySelector('.root-input')).toBeTruthy();
    });
  });

  describe('normalize library filenames card', () => {
    const checkUrl = `${environment.apiBaseUrl}checkFileNamesToNormalize.php`;
    const rootA = '/Volumes/Fixture A/recorded';
    const rootB = '/Volumes/Fixture B/recorded';

    function scanFile(name: string, newName = ''): NormalizedFile {
      return {
        path: rootA,
        originalFileName: name,
        newFileName: newName,
        fileExtension: 'mp4',
        fileNameNoExtension: (newName || name).replace(/\.mp4$/, ''),
        needsNormalization: newName !== '',
        status: newName ? 'Needs Renaming' : '',
      };
    }

    /** A stand-in for the opened modal, closed or dismissed on demand. */
    function fakeModal() {
      let close!: (reason: unknown) => void;
      let dismiss!: (reason: unknown) => void;
      const result = new Promise((res, rej) => {
        close = res;
        dismiss = rej;
      });
      const ref = { componentInstance: {}, result } as unknown as NgbModalRef;
      return { ref, close: () => close('all-done'), dismiss: () => dismiss('cancel') };
    }

    /** The folder rows, with the (collapsed-by-default) list expanded. */
    function rows(): HTMLElement[] {
      component.normalizeFoldersExpanded = true;
      // OnPush: a field set from outside the component doesn't dirty ITS view
      (component['cdr'] as ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.normalize-row'));
    }

    const inputOf = (row: HTMLElement) => row.querySelector<HTMLInputElement>('input.root-input')!;

    it('collapses the folder list by default and expands on toggle', () => {
      flushInit({ driveIndexRoots: [rootA] });
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.normalize-row')).toBeNull();
      const toggle = el.querySelector('.normalize-toggle') as HTMLElement;
      expect(toggle.textContent).toContain('Folders (1)');

      toggle.click();
      fixture.detectChanges();

      expect(el.querySelectorAll('.normalize-row').length).toBe(1);
    });

    it('offers the drive-index roots, editable, until a list is saved', async () => {
      flushInit({ driveIndexRoots: [rootA, rootB] }, undefined, {
        ...neverBuiltStatus,
        unmountedRoots: [rootB],
      });

      const [a, b, ...rest] = rows();
      await fixture.whenStable(); // ngModel writes input values asynchronously
      expect(rest.length).toBe(0);
      expect(inputOf(a).value).toBe(rootA);
      expect(a.textContent).not.toContain('Not mounted');
      expect(inputOf(b).value).toBe(rootB);
      expect(b.textContent).toContain('Not mounted right now.');
    });

    it('a saved folder list wins over the drive-index roots', () => {
      const sub = `${rootA}/Subfolder`;
      flushInit({ driveIndexRoots: [rootA, rootB], normalizeRoots: [sub] });

      expect(component.normalizeFolders).toEqual([sub]);
    });

    it('saves the folders, trimming and dropping blank rows', () => {
      flushInit({ driveIndexRoots: [rootA] });

      component.normalizeFolders = [` ${rootA}/Subfolder `, '   ', rootB];
      component.saveNormalizeFolders();

      const req = httpMock.expectOne(settingsUrl);
      expect(req.request.body).toEqual({
        normalizeRoots: [`${rootA}/Subfolder`, rootB],
      });
      req.flush({
        success: true,
        settings: { normalizeRoots: [`${rootA}/Subfolder`, rootB] },
        directoryExists: null,
      });

      expect(component.normalizeFoldersStatus).toBe('saved');
      expect(component.normalizeFolders).toEqual([`${rootA}/Subfolder`, rootB]);
    });

    it('saving an empty list goes back to the drive-index roots', () => {
      flushInit({ driveIndexRoots: [rootA, rootB], normalizeRoots: ['/Volumes/Elsewhere'] });

      component.normalizeFolders = ['  '];
      component.saveNormalizeFolders();
      const req = httpMock.expectOne(settingsUrl);
      expect(req.request.body).toEqual({ normalizeRoots: [] });
      req.flush({ success: true, settings: { driveIndexRoots: [rootA, rootB] }, directoryExists: null });

      expect(component.normalizeFolders).toEqual([rootA, rootB]);
      expect(component.normalizeFoldersMessage).toBe('Saved — back to the drive-index roots.');
    });

    it('surfaces a rejected folder inline', () => {
      flushInit({ driveIndexRoots: [rootA] });
      vi.spyOn(console, 'error').mockReturnValue(undefined as never);

      component.normalizeFolders = ['/etc'];
      component.saveNormalizeFolders();
      httpMock.expectOne(settingsUrl).flush({ success: false, message: 'normalizeRoots entry is not an allowed absolute path: /etc' }, { status: 400, statusText: 'Bad Request' });

      const el: HTMLElement = fixture.nativeElement;
      rows();
      expect(component.normalizeFoldersStatus).toBe('error');
      expect(el.textContent).toContain('normalizeRoots entry is not an allowed absolute path: /etc');
    });

    it('adds and removes folder rows', () => {
      flushInit({ driveIndexRoots: [rootA, rootB] });

      component.addNormalizeFolder();
      expect(component.normalizeFolders).toEqual([rootA, rootB, '']);
      component.removeNormalizeFolder(0);
      expect(component.normalizeFolders).toEqual([rootB, '']);
      // A blank row has nothing to scan
      expect(rows()[1].querySelector<HTMLButtonElement>('button.normalize-btn')!.disabled).toBe(true);
    });

    it('scans the root and reviews only the files whose names would change', () => {
      flushInit({ driveIndexRoots: [rootA] });
      const fake = fakeModal();
      const open = vi.spyOn(TestBed.inject(NgbModal), 'open').mockReturnValue(fake.ref);

      component.normalizeRoot(rootA);
      const req = httpMock.expectOne(checkUrl);
      expect(req.request.body).toEqual({ directory: rootA, videoOnly: true, recursive: true });
      req.flush({
        files: [
          scanFile('kept me up.mp4', 'Kept Me Up.mp4'),
          scanFile('Already Fine.mp4'),
          scanFile('wrap me up.mp4', 'Wrap Me Up.mp4'),
        ],
      });

      expect(open).toHaveBeenCalledTimes(1);

      expect(open).toHaveBeenCalledWith(FileNormalizationModalComponent, expect.objectContaining({ size: 'xl' }));
      const instance = fake.ref.componentInstance;
      expect(instance.files.map((f: NormalizedFile) => f.originalFileName)).toEqual([
        'kept me up.mp4',
        'wrap me up.mp4',
      ]);
      expect(instance.directory).toBe(rootA);
      // A whole root must not be mined into the cast store
      expect(instance.harvestDirectoryCastNames).toBe(false);
      expect(instance.landOnAddCastAfterRename).toBe(false);
      // Library files are catalogued: offer to update their database titles
      expect(instance.offerDbTitleUpdates).toBe(true);
    });

    it('shows the scan in flight and ignores clicks until it answers', () => {
      flushInit({ driveIndexRoots: [rootA, rootB] });
      const [a, b] = rows();

      a.querySelector('button')!.click();
      // The guard, not just the disabled attribute
      component.normalizeRoot(rootB);
      const req = httpMock.expectOne(checkUrl);
      rows();
      expect(a.querySelector('button')!.textContent).toContain('Scanning…');
      expect(b.querySelector('button')!.disabled).toBe(true);

      req.flush({ files: [scanFile('Already Fine.mp4')] });
      rows();
      expect(a.querySelector('button')!.textContent).toContain('Normalize…');
      expect(b.querySelector('button')!.disabled).toBe(false);
    });

    it('says so instead of opening an empty review', () => {
      flushInit({ driveIndexRoots: [rootA] });
      const open = vi.spyOn(TestBed.inject(NgbModal), 'open').mockReturnValue(undefined as never);

      component.normalizeRoot(rootA);
      httpMock
        .expectOne(checkUrl)
        .flush({ files: [scanFile('Already Fine.mp4'), scanFile('Also Fine.mp4')] });

      expect(open).not.toHaveBeenCalled();
      expect(rows()[0].textContent).toContain('All 2 files are already normalized.');
    });

    it('surfaces a failed scan inline and re-enables the button', () => {
      flushInit({ driveIndexRoots: [rootA] });
      vi.spyOn(console, 'error').mockReturnValue(undefined as never); // FileService logs the HTTP failure

      component.normalizeRoot(rootA);
      httpMock
        .expectOne(checkUrl)
        .flush({ success: false, message: 'Invalid directory path' }, { status: 400, statusText: 'Bad Request' });

      const [a] = rows();
      expect(a.querySelector('.normalize-result')!.textContent).toContain("Couldn't scan: Invalid directory path");
      expect(a.querySelector('.normalize-result')!.classList).toContain('text-danger');
      expect(a.querySelector('button')!.disabled).toBe(false);
    });

    it('after renames, reports the count and rebuilds the index', async () => {
      flushInit({ driveIndexRoots: [rootA] });
      const fake = fakeModal();
      vi.spyOn(TestBed.inject(NgbModal), 'open').mockReturnValue(fake.ref);
      const rebuild = vi.spyOn(component, 'rebuildIndex').mockReturnValue(undefined as never);

      component.normalizeRoot(rootA);
      httpMock.expectOne(checkUrl).flush({
        files: [scanFile('a.mp4', 'A.mp4'), scanFile('b.mp4', 'B.mp4')],
      });
      // The modal folds rename results into the very objects it was given
      fake.ref.componentInstance.files[0].status = RENAME_SUCCESS_STATUS;
      fake.close();
      await fake.ref.result;

      expect(component.normalizeResults[rootA]).toEqual({
        text: 'Renamed 1 of 2 proposed.',
        error: false,
      });
      expect(rebuild).toHaveBeenCalledTimes(1);
    });

    it('closing without renaming leaves the index alone', async () => {
      flushInit({ driveIndexRoots: [rootA] });
      const fake = fakeModal();
      vi.spyOn(TestBed.inject(NgbModal), 'open').mockReturnValue(fake.ref);
      const rebuild = vi.spyOn(component, 'rebuildIndex').mockReturnValue(undefined as never);

      component.normalizeRoot(rootA);
      httpMock.expectOne(checkUrl).flush({
        files: [scanFile('a.mp4', 'A.mp4'), scanFile('b.mp4', 'B.mp4')],
      });
      fake.dismiss();
      await fake.ref.result.catch(() => undefined);

      expect(component.normalizeResults[rootA].text).toBe('Nothing renamed (2 proposed).');
      expect(rebuild).not.toHaveBeenCalled();
    });

    it('is paused while a consolidation is moving files', () => {
      flushInit({ driveIndexRoots: [rootA] });
      component.isConsolidating = true;
      // OnPush: a field set from outside the component doesn't dirty ITS view
      (component['cdr'] as ChangeDetectorRef).markForCheck();

      const [a] = rows();
      expect(a.querySelector('button')!.disabled).toBe(true);
      expect(fixture.nativeElement.querySelector('.normalize-paused')).toBeTruthy();
      component.normalizeRoot(rootA);
      httpMock.expectNone(checkUrl);

      component.isConsolidating = false;
    });
  });

  describe('consolidation card', () => {
    it('loads consolidate settings from the status endpoint into the form', () => {
      flushInit();

      expect(component.consolidateDrives).toEqual(fixtureConsolidateSettings.drives);
      expect(component.consolidateBalanceTo).toBe('/Volumes/Fixture B/recorded');
      expect(component.consolidateTargetFreeGb).toBe(100);
      expect(component.consolidateReserveGb).toBe(20);
      expect(component.consolidateBalance).toBe(true);
      expect(component.consolidateRecursive).toBe(false);
      expect(component.isConsolidating).toBe(false);
    });

    it('collapses Paths & options by default and expands on toggle', () => {
      flushInit();
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(component.consolidateOptionsExpanded).toBe(false);
      expect(el.querySelector('.drive-input')).toBeNull();

      (el.querySelector('.consolidate-options-toggle') as HTMLElement).click();
      fixture.detectChanges();

      expect(component.consolidateOptionsExpanded).toBe(true);
      expect(el.querySelectorAll('.drive-input').length).toBe(2);
    });

    it('saves consolidate settings under the "consolidate" key, trimming drives', () => {
      flushInit();

      component.consolidateDrives = [
        '/Volumes/Fixture A/recorded ',
        '   ',
        '/Volumes/Fixture C/recorded',
      ];
      component.consolidateBalanceTo = '/Volumes/Fixture C/recorded';
      component.consolidateTargetFreeGb = 150;
      component.consolidateReserveGb = 25;
      component.consolidateBalance = false;
      component.consolidateRecursive = true;
      component.saveConsolidateSettings();

      const expected = {
        drives: [
          '/Volumes/Fixture A/recorded',
          '/Volumes/Fixture C/recorded',
        ],
        balanceTo: '/Volumes/Fixture C/recorded',
        targetFreeGb: 150,
        reserveGb: 25,
        balance: false,
        recursive: true,
      };
      const req = httpMock.expectOne(settingsUrl);
      expect(req.request.body).toEqual({ consolidate: expected });
      req.flush({
        success: true,
        settings: { consolidate: expected },
        directoryExists: null,
      });

      expect(component.consolidateSaveStatus).toBe('saved');
      expect(component.consolidateDrives).toEqual(expected.drives);
    });

    it('refuses to save when balance-to is not one of the drives', () => {
      flushInit();

      component.consolidateBalanceTo = '/Volumes/Not A Drive';
      component.saveConsolidateSettings();

      // No request goes out — afterEach's verify() would catch one
      expect(component.consolidateSaveStatus).toBe('error');
      expect(component.consolidateSaveMessage).toContain('balance-to');
    });

    it('a dry run posts execute:false and polls progress every 1s', async () => {
      flushInit();

      component.dryRun = true;
      component.runConsolidate();

      const runReq = httpMock.expectOne((r) => r.url === consolidateUrl && r.body.action === 'run');
      expect(runReq.request.body).toEqual({ action: 'run', execute: false });
      expect(runReq.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
      runReq.flush({ started: true, pid: 4242 });
      expect(component.isConsolidating).toBe(true);

      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({
          active: true,
          phase: 'groups',
          group: 'Imaginary Serial Adventures',
          groupsDone: 2,
          groupsTotal: 10,
        currentSrc: '/Volumes/Fixture A/recorded/Imaginary Serial Adventures # 03.mp4',
          movedBytes: 1500000000,
          moved: 3,
          duped: 1,
          failed: 0,
          dryRun: true,
        });
      fixture.detectChanges();

      // Three short lines, not one that wraps several times mid-run
      expect(component.consolidatePhaseLine).toBe('Consolidating groups — group 3 of 10:');
      expect(component.consolidateGroupLine).toBe('Imaginary Serial Adventures — Imaginary Serial Adventures # 03.mp4');
      expect(component.consolidateStalledNote).toBe('');
      expect(component.consolidateCountsLine).toContain('3 moved');
      expect(component.consolidateCountsLine).toContain('1.50');

      const readout = fixture.nativeElement.querySelector('.consolidate-progress');
      expect(readout).toBeTruthy();
      expect(readout.textContent).toContain('group 3 of 10');
      expect(readout.textContent).toContain('DRY RUN');

      // Leaving the page stops the poll, so no interval outlives the test.
      component.ngOnDestroy();
    });

    it('stops polling when progress goes inactive and refreshes status', async () => {
      flushInit();

      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 4242 });

      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({ active: false });

      // Inactive progress ends the run: status is refreshed for the summary
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'status')
        .flush({
          running: false,
          pid: null,
          lastRun: {
            finishedAt: '2026-08-09T12:00:00Z',
            durationSeconds: 154,
            dryRun: true,
            exitCode: 0,
            moved: 12,
            duped: 2,
            skipped: 1,
            failed: 0,
            movedBytes: 3500000000,
          },
          settings: fixtureConsolidateSettings,
        });

      expect(component.isConsolidating).toBe(false);
      expect(component.consolidateLastRunLine).toContain('Dry run finished');
      expect(component.consolidateLastRunLine).toContain('(took 2m 34s)');
      expect(component.consolidateLastRunLine).toContain('12 moved');
      expect(component.consolidateLastRunLine).toContain('3.50');

      // Polling must stop with the run
      await vi.advanceTimersByTimeAsync(3000);
      httpMock.expectNone((r) => r.url === consolidateUrl && r.body.action === 'progress');
    });

    it('one inactive poll does NOT end the run while status says running (long mv)', async () => {
      flushInit();

      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 4242 });

      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({ active: false }); // e.g. sidecar read raced the spawn

      // The process is the completion oracle: still running -> resume polling
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'status')
        .flush({
          running: true,
          pid: 4242,
          lastRun: null,
          settings: fixtureConsolidateSettings,
        });
      expect(component.isConsolidating).toBe(true);

      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({
          active: true,
          phase: 'groups',
          stalled: true,
          currentSrc: '/Volumes/Fixture A/recorded/Imaginary Serial Adventures # 03.mp4',
          moved: 1,
          movedBytes: 5,
          duped: 0,
          failed: 0,
          dryRun: false,
        });
      expect(component.consolidateStalledNote).toContain('Still copying');
      // …and it is its own line, not appended to the phase line
      expect(component.consolidatePhaseLine).not.toContain('Still copying');

      component.ngOnDestroy();
    });

    it('skipped groups surface in the counts and last-run lines', async () => {
      flushInit();
      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 1 });
      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({
          active: true,
          phase: 'groups',
          moved: 3,
          movedBytes: 10,
          duped: 0,
          failed: 0,
          skipped: 2,
          dryRun: true,
        });
      expect(component.consolidateCountsLine).toContain('2 skipped');
      component.ngOnDestroy();

      const run = {
        finishedAt: '2026-08-09T12:00:00Z',
        dryRun: false,
        exitCode: 0,
        moved: 5,
        duped: 0,
        skipped: 3,
        failed: 0,
        movedBytes: 100,
      };
      component.consolidateStatus = {
        running: false,
        pid: null,
        lastRun: run,
        settings: fixtureConsolidateSettings,
      };
      expect(component.consolidateLastRunLine).toContain('3 groups skipped');
    });

    it('# 01 renames surface in the counts and last-run lines', async () => {
      flushInit();
      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 1 });
      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({
          active: true,
          phase: 'groups',
          moved: 3,
          movedBytes: 10,
          duped: 0,
          failed: 0,
          renamed: 2,
          dryRun: true,
        });
      expect(component.consolidateCountsLine).toContain('2 renamed to # 01');
      component.ngOnDestroy();

      component.consolidateStatus = {
        running: false,
        pid: null,
        lastRun: {
          finishedAt: '2026-08-09T12:00:00Z',
          dryRun: true,
          exitCode: 0,
          moved: 46,
          duped: 0,
          skipped: 0,
          renamed: 1,
          failed: 0,
          movedBytes: 100,
        },
        settings: fixtureConsolidateSettings,
      };
      expect(component.consolidateLastRunLine).toContain('1 renamed to # 01');
      // A pre-durationSeconds .last file must not invent a took clause
      expect(component.consolidateLastRunLine).not.toContain('took');
      // renamed stays out of the line entirely when the run had none
      component.consolidateStatus.lastRun!.renamed = 0;
      expect(component.consolidateLastRunLine).not.toContain('renamed');
    });

    it('the index-rebuild phase reads as its own step, not a stalled copy', async () => {
      flushInit();
      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 1 });
      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({
          active: true,
          phase: 'index',
          // Left over from the finished move phase — must not be echoed here
          group: 'Imaginary Serial Adventures',
          currentSrc: '/Volumes/Fixture A/recorded/whatever.mp4',
          groupsDone: 10,
          groupsTotal: 10,
          stalled: true,
          moved: 3,
          movedBytes: 10,
          duped: 0,
          failed: 0,
        });

      expect(component.consolidatePhaseLine).toBe('Rebuilding the drive index');
      // Stale move-phase detail must not resurface during the rebuild
      expect(component.consolidateGroupLine).toBe('');
      expect(component.consolidateStalledNote).toBe('This can take a minute.');

      component.ngOnDestroy();
    });

    it('a finished run that rebuilt the index refreshes the index card', async () => {
      flushInit();
      // Roots the user is mid-edit — the refresh must not overwrite them
      component.driveIndexRoots = ['/Volumes/User Edited'];
      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 1 });
      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({ active: false });
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'status')
        .flush({
          running: false,
          pid: null,
          lastRun: {
            finishedAt: '2026-08-09T12:00:00Z',
            durationSeconds: 10,
            indexRebuilt: true,
            dryRun: false,
            exitCode: 0,
            moved: 5,
            duped: 0,
            skipped: 0,
            failed: 0,
            movedBytes: 100,
          },
          settings: fixtureConsolidateSettings,
        });

      // The rebuilt index means the card's count/timestamp are stale
      const statusReq = httpMock.expectOne((r) => r.url === driveIndexUrl && r.body.action === 'status');
      statusReq.flush({
        exists: true,
        fileCount: 4242,
        builtAt: '2026-08-09T18:00:00Z',
        roots: ['/Volumes/Server Says'],
        missingRoots: [],
      });
      expect(component.indexStatus?.fileCount).toBe(4242);
      // Roots the user may be editing must NOT be overwritten by that refresh
      expect(component.driveIndexRoots).toEqual(['/Volumes/User Edited']);
      expect(component.consolidateLastRunLine).toContain('Drive index rebuilt');
    });

    it('the post-run index refresh clears a stale error and repaints the card', async () => {
      flushInit();
      // An earlier status read failed; the card is hidden behind that error
      component.indexStatusError = 'Failed to fetch';
      const markForCheck = vi.spyOn(component['cdr'] as ChangeDetectorRef, 'markForCheck');

      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 1 });
      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({ active: false });
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'status')
        .flush({
          running: false,
          pid: null,
          lastRun: {
            finishedAt: '2026-08-09T12:00:00Z',
            indexRebuilt: true,
            dryRun: false,
            exitCode: 0,
            moved: 5,
            duped: 0,
            skipped: 0,
            failed: 0,
            movedBytes: 100,
          },
          settings: fixtureConsolidateSettings,
        });

      markForCheck.mockClear();
      httpMock
        .expectOne((r) => r.url === driveIndexUrl && r.body.action === 'status')
        .flush({
          exists: true,
          fileCount: 30319,
          builtAt: '2026-08-09T18:00:00Z',
          roots: [],
          missingRoots: [],
        });

      expect(component.indexStatusError).toBe('');
      expect(component.indexStatus?.fileCount).toBe(30319);
      // Zoneless: without this the view keeps showing the old numbers
      expect(markForCheck).toHaveBeenCalled();

      fixture.detectChanges();
      const card = fixture.nativeElement.querySelector('.index-status-line');
      expect(card?.textContent ?? '').toContain('30319');
    });

    it('Rebuild Index is disabled while a consolidation owns the index', () => {
      flushInit();
      fixture.detectChanges();
      const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.card button.btn-secondary');
      expect(button?.textContent).toContain('Rebuild Index');
      expect(button?.disabled).toBe(false);

      component.isConsolidating = true;
      // OnPush: a field set from outside the component doesn't dirty ITS view
      (component['cdr'] as ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      expect(button?.disabled).toBe(true);
      expect(fixture.nativeElement.querySelector('.consolidation-owns-index')).toBeTruthy();

      component.isConsolidating = false;
    });

    it('files needing review are called out in both lines', async () => {
      flushInit();
      component.dryRun = true;
      component.runConsolidate();
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'run')
        .flush({ started: true, pid: 1 });
      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({
          active: true,
          phase: 'groups',
          moved: 1,
          movedBytes: 10,
          duped: 0,
          failed: 0,
          flagged: 2,
        });
      expect(component.consolidateCountsLine).toContain('2 to review');
      component.ngOnDestroy();

      component.consolidateStatus = {
        running: false,
        pid: null,
        lastRun: {
          finishedAt: '2026-08-09T12:00:00Z',
          flagged: 1,
          dryRun: false,
          exitCode: 0,
          moved: 1,
          duped: 0,
          skipped: 0,
          failed: 0,
          movedBytes: 10,
        },
        settings: fixtureConsolidateSettings,
      };
      expect(component.consolidateLastRunLine).toContain('1 file needs review');
      expect(component.consolidateLastRunLine).toContain('RENAME_01_SKIP');
      // Silent when there is nothing to review
      component.consolidateStatus.lastRun!.flagged = 0;
      expect(component.consolidateLastRunLine).not.toContain('review');
    });

    it('a failed index rebuild is called out in the last-run line', () => {
      flushInit();
      component.consolidateStatus = {
        running: false,
        pid: null,
        lastRun: {
          finishedAt: '2026-08-09T12:00:00Z',
          indexRebuilt: false,
          dryRun: false,
          exitCode: 0,
          moved: 5,
          duped: 0,
          skipped: 0,
          failed: 0,
          movedBytes: 100,
        },
        settings: fixtureConsolidateSettings,
      };
      expect(component.consolidateLastRunLine).toContain('Drive index rebuild FAILED');

      // Not attempted (dry run / no changes) says nothing at all
      component.consolidateStatus.lastRun!.indexRebuilt = null;
      expect(component.consolidateLastRunLine).not.toContain('Drive index');
    });

    it('balance rows render as drive checks, not as a file named "recorded"', () => {
      flushInit();
      component.consolidateLogLines = [
        [
          '2026-08-09T15:08:00-04:00',
          'DRYRUN',
          '',
          'BALANCE_CHECK',
          '/Volumes/Recorded 3/recorded',
          '/Volumes/Recorded 4/recorded',
          '349650000000',
          'SKIP',
          'free 349.65 GB >= target 100 GB — nothing to evacuate',
        ].join('\t'),
      ];

      const [row] = component.consolidateLogRows;
      expect(row.action).toBe('BALANCE_CHECK');
      // The drive root's basename would read as a file called "recorded"
      expect(row.srcName).toBe('');
      expect(row.srcDrive).toBe('Recorded 3');
      expect(row.destDrive).toBe('Recorded 4');
      expect(row.bytes).toContain('349.65');
      expect(row.message).toContain('nothing to evacuate');
      // and it must survive the default (actions-only) filter
      expect(component.visibleLogRows.length).toBe(1);
    });

    it('an all-bookkeeping log explains itself instead of saying "No log yet"', () => {
      flushInit();
      // No run has happened yet
      expect(component.consolidateLogEmptyMessage).toContain('No log yet');

      // A finished run whose rows are all GROUP_DONE: the actions view filters
      // them out, so the table is empty while the log is not
      component.consolidateStatus = {
        running: false,
        pid: null,
        lastRun: {
          finishedAt: '2026-08-09T19:24:41Z',
          durationSeconds: 56,
          dryRun: false,
          exitCode: 0,
          moved: 0,
          duped: 0,
          skipped: 0,
          failed: 0,
          movedBytes: 0,
        },
        settings: fixtureConsolidateSettings,
      };
      component.consolidateLogLines = [
        ['2026-08-09T19:24:41-04:00', 'EXEC', 'Some Title', 'GROUP_DONE', '', '', '0', 'OK', ''].join('\t'),
      ];
      expect(component.visibleLogRows.length).toBe(0);
      expect(component.consolidateLogEmptyMessage).toContain('no file actions');
      expect(component.consolidateLogEmptyMessage).toContain('Raw tail');

      // With the raw tail on, those rows are visible again
      component.logShowAll = true;
      expect(component.visibleLogRows.length).toBe(1);
    });

    it('warns about drives that are not mounted right now', () => {
      flushInit({}, undefined, {
          ...neverBuiltStatus,
          roots: ['/Volumes/Recorded 1/recorded', '/Volumes/Etc/Extra'],
          unmountedRoots: ['/Volumes/Etc/Extra'],
      }, {
          ...idleConsolidateStatus,
          unmountedDrives: ['/Volumes/Recorded 4/recorded'],
      });
      fixture.detectChanges();

      expect(component.unmountedRoots).toEqual(['/Volumes/Etc/Extra']);
      expect(component.unmountedDrives).toEqual(['/Volumes/Recorded 4/recorded']);

      const el = fixture.nativeElement as HTMLElement;
      const rootsWarning = el.querySelector('.not-mounted-roots');
      const drivesWarning = el.querySelector('.not-mounted-drives');
      expect(rootsWarning?.textContent).toContain('/Volumes/Etc/Extra');
      // Says what the consequence is, not just that it is missing
      expect(rootsWarning?.textContent).toContain('keeps their existing entries');
      expect(drivesWarning?.textContent).toContain('/Volumes/Recorded 4/recorded');
      expect(drivesWarning?.textContent).toContain('refuse to start');
    });

    it('says nothing when every configured path is mounted', () => {
      flushInit();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(component.unmountedRoots).toEqual([]);
      expect(component.unmountedDrives).toEqual([]);
      expect(el.querySelector('.not-mounted-roots')).toBeNull();
      expect(el.querySelector('.not-mounted-drives')).toBeNull();
    });

    it('unsaved consolidate edits disable Run until saved', () => {
      flushInit();

      expect(component.consolidateFormDirty).toBe(false);
      component.consolidateReserveGb = 55;
      expect(component.consolidateFormDirty).toBe(true);

      component.runConsolidate();
      // A dirty form must not fire a run — nothing hits the endpoint
      httpMock.expectNone((r) => r.url === consolidateUrl && r.body.action === 'run');

      component.saveConsolidateSettings();
      const req = httpMock.expectOne(settingsUrl);
      req.flush({
        success: true,
        settings: {
          consolidate: {
            ...fixtureConsolidateSettings,
            reserveGb: 55,
          },
        },
        directoryExists: null,
      });
      expect(component.consolidateFormDirty).toBe(false);
    });

    it('a non-dry run requires confirmation; declining sends nothing', () => {
      flushInit();

      vi.spyOn(window, 'confirm').mockReturnValue(false);
      // A real run is the DEFAULT — dry-run is the opt-in
      expect(component.dryRun).toBe(false);
      component.runConsolidate();

      expect(window.confirm).toHaveBeenCalled();
      // No run request goes out — afterEach's verify() would catch one
      httpMock.expectNone((r) => r.url === consolidateUrl && r.body.action === 'run');
      expect(component.isConsolidating).toBe(false);
    });

    it('a confirmed non-dry run posts execute:true; a 409 refusal surfaces inline', () => {
      flushInit();

      vi.spyOn(window, 'confirm').mockReturnValue(true);
      component.dryRun = false;
      component.runConsolidate();

      const req = httpMock.expectOne((r) => r.url === consolidateUrl && r.body.action === 'run');
      expect(req.request.body).toEqual({ action: 'run', execute: true });
      req.flush({ message: 'A consolidation is already running' }, { status: 409, statusText: 'Conflict' });

      expect(component.isConsolidating).toBe(false);
      expect(component.consolidateRunError).toBe('A consolidation is already running');
    });

    it('resumes polling on init when a run is already active', async () => {
      flushInit({}, undefined, neverBuiltStatus, {
        ...idleConsolidateStatus,
        running: true,
        pid: 999,
      });

      expect(component.isConsolidating).toBe(true);

      await vi.advanceTimersByTimeAsync(1000);
      httpMock
        .expectOne((r) => r.url === consolidateUrl && r.body.action === 'progress')
        .flush({ active: true, phase: 'scan', dryRun: false });
      expect(component.consolidatePhaseLine).toContain('Scanning drives');

      // Leaving the page stops the poll (see the dry-run test's note)
      component.ngOnDestroy();
    });

    it('fetches the log tail when the log section expands and parses it into rows', () => {
      flushInit();

      component.toggleConsolidateLog();
      const req = httpMock.expectOne((r) => r.url === consolidateUrl && r.body.action === 'logTail');
      expect(req.request.body).toEqual({ action: 'logTail', lines: 400, actions: true });
      req.flush({
        lines: [
          'ts\tmode\tgroup\taction\tsrc\tdest\tbytes\tstatus\tmessage',
          '2026-08-09T12:16:43-04:00\tDRYRUN\tImaginary Serial Adventures\tMOVE' +
            '\t/Volumes/Fixture A/recorded/Imaginary Serial Adventures # 03.mp4' +
            '\t/Volumes/Fixture B/recorded/Imaginary Serial Adventures # 03.mp4' +
            '\t1500000000\tDRYRUN\t',
          '2026-08-09T12:16:44-04:00\tDRYRUN\tImaginary Serial Adventures\tGROUP_DONE' +
            '\t\t/Volumes/Fixture B/recorded\t1500000000\tOK\t',
        ],
      });

      // Header dropped; two data rows parsed
      expect(component.consolidateLogRows.length).toBe(2);
      const move = component.consolidateLogRows[0];
      expect(move.action).toBe('MOVE');
      expect(move.srcName).toBe('Imaginary Serial Adventures # 03.mp4');
      expect(move.srcDrive).toBe('Fixture A');
      expect(move.destDrive).toBe('Fixture B');
      expect(move.bytes).toContain('1.5');
      expect(move.status).toBe('DRYRUN');

      // Bookkeeping rows hidden by default, shown with the toggle
      expect(component.visibleLogRows.length).toBe(1);
      component.logShowAll = true;
      expect(component.visibleLogRows.length).toBe(2);

      // Collapsing must not refetch — afterEach's verify() would catch one
      component.toggleConsolidateLog();
      expect(component.consolidateLogExpanded).toBe(false);
    });
  });
});
