import { CommonModule } from '@angular/common';
import { AfterViewInit, ChangeDetectorRef, Component, DestroyRef, ElementRef, NgZone, ViewChild, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { BreakpointObserver } from '@angular/cdk/layout';
import { ScrollDispatcher, ScrollingModule } from '@angular/cdk/scrolling';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { ActivatedRoute } from '@angular/router';
import { SurahOutline } from '../../services/qurantext.service';
import { MushafSidebarComponent } from '../mushaf-sidebar/mushaf-sidebar.component';
import { BaseMushafViewerComponent } from '../mushaf-viewer/base-mushaf-viewer.component';
import { PageNumberBoxComponent } from '../page-number-box/page-number-box.component';
import { TextPageView, loadTextComponent } from './text_page_view';

@Component({
  selector: 'app-wasm-masahif',
  templateUrl: './quran.component.html',
  styleUrls: ['./quran.component.scss'],
  host: {
    'class': 'newmadina',
    '[class.dark-theme]': 'isDarkMode',
  },
  imports: [
    CommonModule,
    ReactiveFormsModule,
    ScrollingModule,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatSidenavModule,
    MatInputModule,
    MatFormFieldModule,
    MushafSidebarComponent,
    PageNumberBoxComponent,
  ],
})
export class WasmMasahifComponent extends BaseMushafViewerComponent<TextPageView> implements AfterViewInit {
  private readonly destroyRef = inject(DestroyRef);
  private destroyed = false;
  private pendingHeading?: { outline: SurahOutline; scrollTop: number };

  private static readonly THEME_STORAGE_KEY = 'medina-quran-theme';
  private static readonly TAJWEED_STORAGE_KEY = 'medina-quran-tajweed';
  private static readonly TAP_MAX_MOVEMENT_PX = 10;
  private static readonly TAP_MAX_DURATION_MS = 300;
  private tapStartX = 0;
  private tapStartY = 0;
  private tapStartTime = 0;

  isTouchDevice = false;
  @ViewChild('sidenav') sidenav?: MatSidenav;
  loading = true;
  isDarkMode = false;
  isTajweedEnabled = true;

  constructor(
    private cdr: ChangeDetectorRef,
    scrollDispatcher: ScrollDispatcher,
    ngZone: NgZone,
    elRef: ElementRef,
    breakpointObserver: BreakpointObserver,
    route: ActivatedRoute,
  ) {
    super(scrollDispatcher, ngZone, elRef, breakpointObserver, route);

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
    });

    const page = Number(route.snapshot.queryParams['page']);
    if (Number.isInteger(page) && page >= 1 && page <= this.totalPages) {
      this.currentPageNumber = page;
    }
    this.currentPageNumber = Math.max(1, Math.min(this.currentPageNumber, this.totalPages));

    const userAgent = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    const isAndroid = /Android/.test(userAgent);
    const isIOS = /\b(iPad|iPhone|iPod)(?=;)/.test(userAgent);
    this.isTouchDevice = isIOS || isAndroid
      || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

    try {
      this.isDarkMode = localStorage.getItem(WasmMasahifComponent.THEME_STORAGE_KEY) === 'dark';
    } catch {
      this.isDarkMode = false;
    }
    this.applyThemeClass();

    try {
      this.isTajweedEnabled = localStorage.getItem(WasmMasahifComponent.TAJWEED_STORAGE_KEY) !== 'false';
    } catch {
      this.isTajweedEnabled = true;
    }
  }

  private applyThemeClass(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark-theme', this.isDarkMode);
      document.body?.classList.toggle('dark-theme', this.isDarkMode);
    }
  }

  toggleTajweed(): void {
    this.isTajweedEnabled = !this.isTajweedEnabled;
    try {
      localStorage.setItem(WasmMasahifComponent.TAJWEED_STORAGE_KEY, String(this.isTajweedEnabled));
    } catch {}
    this.cdr.detectChanges();
    if (this.views.length) {
      this.ngZone.runOutsideAngular(() => {
        this.markAllViewsStale();
        this.update();
      });
    }
  }

  toggleDarkMode(): void {
    this.isDarkMode = !this.isDarkMode;
    try {
      localStorage.setItem(WasmMasahifComponent.THEME_STORAGE_KEY, this.isDarkMode ? 'dark' : 'light');
    } catch {}
    this.applyThemeClass();
    this.cdr.detectChanges();
    if (this.views.length) {
      this.ngZone.runOutsideAngular(() => {
        this.markAllViewsStale();
        this.update();
      });
    }
  }

  onToolbarClick(): void {
    if (this.sidenav?.opened) {
      this.sidenav.close();
    }
  }

  onViewerTouchStart(event: TouchEvent): void {
    if (event.touches.length !== 1) {
      this.tapStartTime = 0;
      return;
    }
    this.tapStartX = event.touches[0].clientX;
    this.tapStartY = event.touches[0].clientY;
    this.tapStartTime = Date.now();
  }

  onViewerTouchEnd(event: TouchEvent): void {
    if (this.tapStartTime === 0 || event.touches.length > 0) {
      this.tapStartTime = 0;
      return;
    }
    const elapsed = Date.now() - this.tapStartTime;
    this.tapStartTime = 0;
    const touch = event.changedTouches[0];
    if (!touch || elapsed > WasmMasahifComponent.TAP_MAX_DURATION_MS) return;
    if (Math.hypot(touch.clientX - this.tapStartX, touch.clientY - this.tapStartY) > WasmMasahifComponent.TAP_MAX_MOVEMENT_PX) {
      return;
    }
    this.toggleFullScreen();
  }

  ngAfterViewInit(): void {
    this.initViewArea();

    if (typeof ResizeObserver !== 'undefined' && this.viewAreaElement) {
      let lastWidth = this.viewAreaElement.clientWidth;
      let lastHeight = this.viewAreaElement.clientHeight;
      const observer = new ResizeObserver(() => {
        if (this.destroyed || !this.viewAreaElement) return;
        const w = this.viewAreaElement.clientWidth;
        const h = this.viewAreaElement.clientHeight;
        if (w === lastWidth && h === lastHeight) return;
        lastWidth = w;
        lastHeight = h;
        this.fitPageWidth();
        this.pageNumberBox?.move();
      });
      observer.observe(this.viewAreaElement);
      this.destroyRef.onDestroy(() => observer.disconnect());
    }

    this.setViewport(this.getPageWidthScale(), false);

    loadTextComponent().then(() => {
      if (this.destroyed) return;
      this.ngZone.runOutsideAngular(() => {
        this.startCommonPostLoadFlow();

        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!this.loaded && !this.destroyed) {
            this.update();
          }
        }));

        const outline = this.outline[Number(this.route.snapshot.queryParams['surah']) - 1];
        if (outline?.pageIndex === this.currentPageNumber - 1) {
          this.setOutline(outline);
        }
      });
    }).catch(error => {
      this.wasmStatus = 'Could not load the reader. ' + (error?.message ?? '');
      this.loading = false;
      console.error(this.wasmStatus, error);
    });
  }

  protected createPageView(pageElement: HTMLElement, index: number): TextPageView {
    return new TextPageView(pageElement, index, this.viewport, this.quranTextService);
  }

  protected override pageTop(index: number): number {
    return this.views[index] ? this.views[index].div.offsetTop : super.pageTop(index);
  }

  protected override pageAt(y: number): number {
    let low = 0;
    let high = this.views.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (this.pageTop(mid) <= y) low = mid;
      else high = mid;
    }
    return low;
  }

  private markAllViewsStale(): void {
    for (const view of this.views) {
      view.markStaleForRerender();
    }
  }

  protected updateViewsGeometry(): void {
    this.views.forEach(view => view.update(this.viewport, false, false));
  }

  protected async drawView(view: TextPageView): Promise<void> {
    await view.draw({
      fontScale: 1,
      originalLines: true,
      highlight: false,
      tajweed: this.isTajweedEnabled,
    });
    const target = this.pendingHeading;
    if (target && target.outline.pageIndex === view.id - 1 && this.isViewFinished(view)) {
      this.pendingHeading = undefined;
      if (Math.abs(this.viewAreaElement.scrollTop - target.scrollTop) < 1) {
        super.setOutline(target.outline);
      }
    }
  }

  override setOutline(outline: SurahOutline): void {
    this.pendingHeading = undefined;
    super.setOutline(outline);
    if (outline.lineIndex && !this.isViewFinished(this.views[outline.pageIndex])) {
      this.pendingHeading = { outline, scrollTop: this.viewAreaElement.scrollTop };
    }
  }

  protected computeOutlineY(outline: SurahOutline): number {
    const page = this.views[outline.pageIndex];
    const heading = page?.div.querySelector<HTMLElement>('h2[data-line="' + outline.lineIndex + '"]');
    const { pageWidth, topSpace, lineSpacing } = this.quranTextService.geometry;
    return heading
      ? Math.max(0, heading.offsetTop - 4)
      : (topSpace + lineSpacing * (outline.lineIndex - 1)) * this.viewport.width / pageWidth;
  }
}
