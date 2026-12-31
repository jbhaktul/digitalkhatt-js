import { AfterViewInit, Directive, ElementRef, HostListener, NgZone, OnDestroy, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { Subscription, animationFrameScheduler } from 'rxjs';
import { auditTime, startWith } from 'rxjs/operators';
import { UntypedFormControl, UntypedFormGroup, Validators } from '@angular/forms';
import { BreakpointObserver } from '@angular/cdk/layout';
import { CdkScrollable, ScrollDispatcher } from '@angular/cdk/scrolling';
import { ActivatedRoute } from '@angular/router';
import { PageNumberBoxComponent } from '../page-number-box/page-number-box.component';
import { QuranTextService, SurahOutline } from '../../services/qurantext.service';
import { RenderingStates } from './rendering_states';

export const DEFAULT_CACHE_SIZE = 10;

export interface PageFormat {
  width: number;
  height: number;
  fontSize: number;
}

export interface MushafPageView {
  id: number;
  div: HTMLElement;
  renderingState: RenderingStates;
  resume(): void;
  pause(): void;
  destroy(): void;
}

export class PDFPageViewBuffer<TView extends MushafPageView> {
  private data: TView[] = [];
  constructor(private size: number) {}

  push(view: TView): void {
    const i = this.data.indexOf(view);
    if (i >= 0) {
      this.data.splice(i, 1);
    }
    this.data.push(view);
    if (this.data.length > this.size) {
      this.data.shift()?.destroy();
    }
  }

  resize(newSize: number, pagesToKeep?: { id: number }[]): void {
    this.size = newSize;
    if (pagesToKeep) {
      const pageIdsToKeep = new Set(pagesToKeep.map(p => p.id));
      this.moveToEndOfArray(this.data, page => pageIdsToKeep.has(page.id));
    }
    while (this.data.length > this.size) {
      this.data.shift()?.destroy();
    }
  }

  reset(): void {
    while (this.data.length > 0) {
      this.data.shift()?.destroy();
    }
  }

  private moveToEndOfArray(arr: TView[], condition: (view: TView) => boolean): void {
    const moved: TView[] = [];
    const len = arr.length;
    let write = 0;
    for (let read = 0; read < len; ++read) {
      if (condition(arr[read])) {
        moved.push(arr[read]);
      } else {
        arr[write] = arr[read];
        ++write;
      }
    }
    for (let read = 0; write < len; ++read, ++write) {
      arr[write] = moved[read];
    }
  }
}

@Directive()
export abstract class BaseMushafViewerComponent<TView extends MushafPageView> implements AfterViewInit, OnDestroy {
  protected quranTextService: QuranTextService;

  scale = 1;
  viewport!: PageFormat;
  pages: undefined[] = [];
  scrollingSubscription?: Subscription;
  itemSize: number;
  buffer: PDFPageViewBuffer<TView> = new PDFPageViewBuffer<TView>(DEFAULT_CACHE_SIZE);
  views: TView[] = [];
  outline: SurahOutline[] = [];

  protected static readonly DEFAULT_SCALE = 15 / 1000;
  private static readonly PAGE_STORAGE_KEY = 'medina-quran-page';
  private static readonly LEGACY_PAGE_STORAGE_KEY = 'lastPageNumber';
  pageSize: { width: number; height: number; marginWidth: number };
  defaultFontSize: number;

  totalPages: number;
  currentPageNumber: number;
  private initialPageReady = false;
  private lastSyncedPage: number | null = null;
  scrollState = { right: true, down: true, lastX: 0, lastY: 0 };

  @ViewChildren('page') pageElements!: QueryList<ElementRef>;
  @ViewChild(PageNumberBoxComponent, { static: false }) pageNumberBox?: PageNumberBoxComponent;
  @ViewChild('viewerContainer', { static: false, read: CdkScrollable }) firstMyCustomDirective!: CdkScrollable;

  form: UntypedFormGroup;
  viewAreaElement!: HTMLElement;
  visibleViews: { first: { id: number }; last: { id: number }; views: { id: number; x: number; y: number; view: TView; percent: number }[] } | null = null;
  loaded = false;
  wasmStatus = 'Loading Madina…';
  highestPriorityPage: TView | null = null;

  constructor(
    public scrollDispatcher: ScrollDispatcher,
    protected ngZone: NgZone,
    protected elRef: ElementRef,
    protected breakpointObserver: BreakpointObserver,
    protected route: ActivatedRoute,
  ) {
    const edition: QuranTextService = route.snapshot.data['textLayout'];
    this.quranTextService = edition;
    const { pageWidth, pageHeight, leftMargin } = edition.geometry;
    const unit = BaseMushafViewerComponent.DEFAULT_SCALE;
    this.pageSize = { width: pageWidth * unit, height: pageHeight * unit, marginWidth: leftMargin * unit };
    this.defaultFontSize = 1000 * unit;

    this.totalPages = this.quranTextService.nbPages;
    this.pages = new Array(this.totalPages);
    this.itemSize = this.pageSize.height;

    const initialPage = this.resolveInitialPage(route);
    this.currentPageNumber = initialPage;
    this.form = new UntypedFormGroup({
      currentPageNumber: new UntypedFormControl(initialPage, [Validators.required]),
    });
  }

  private resolveInitialPage(route: ActivatedRoute): number {
    const rawQueryPage = route.snapshot.queryParams['page'];
    if (rawQueryPage !== undefined && rawQueryPage !== null && String(rawQueryPage).trim() !== '') {
      const queryPage = Number(rawQueryPage);
      if (Number.isInteger(queryPage) && queryPage >= 1 && queryPage <= this.totalPages) {
        return queryPage;
      }
    }

    try {
      const saved = localStorage.getItem(BaseMushafViewerComponent.PAGE_STORAGE_KEY)
        ?? localStorage.getItem(BaseMushafViewerComponent.LEGACY_PAGE_STORAGE_KEY);
      if (saved !== null && saved.trim() !== '') {
        const parsed = Number(saved);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= this.totalPages) {
          return parsed;
        }
      }
    } catch {}

    return 1;
  }

  protected syncPageState(page: number): void {
    if (!Number.isInteger(page) || page < 1 || page > this.totalPages) return;
    if (this.lastSyncedPage === page) return;
    this.lastSyncedPage = page;

    try {
      localStorage.setItem(BaseMushafViewerComponent.PAGE_STORAGE_KEY, String(page));
    } catch {}

    if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.get('page') !== String(page)) {
          url.searchParams.set('page', String(page));
          window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
        }
      } catch {}
    }
  }

  abstract ngAfterViewInit(): void;
  protected abstract createPageView(pageElement: HTMLElement, index: number): TView;
  protected abstract updateViewsGeometry(): void;
  protected abstract drawView(view: TView): Promise<void>;
  protected abstract computeOutlineY(outline: SurahOutline): number;

  protected initViewArea(): void {
    this.viewAreaElement = this.firstMyCustomDirective.getElementRef().nativeElement;
    if (this.pageNumberBox) {
      this.pageNumberBox.scrollable = this.firstMyCustomDirective;
    }
  }

  protected startCommonPostLoadFlow(): void {
    this.pageElements.forEach((page, index) => {
      this.views[index] = this.createPageView(page.nativeElement, index);
    });

    this.outline = this.quranTextService.outline;

    const layoutChanges = this.breakpointObserver.observe([
      '(orientation: portrait)',
      '(orientation: landscape)',
    ]);

    const layoutSub = layoutChanges.subscribe(() => {
      this.fitPageWidth();
    });

    // Scroll to the requested/restored initial page before activating scroll-driven
    // persistence so startup scrollTop === 0 can never overwrite localStorage or ?page=.
    this.setPage(this.currentPageNumber);
    this.initialPageReady = true;

    this.scrollState = {
      right: true,
      down: true,
      lastX: this.viewAreaElement.scrollLeft,
      lastY: this.viewAreaElement.scrollTop,
    };

    this.scrollingSubscription = this.firstMyCustomDirective.elementScrolled()
      .pipe(startWith(null!), auditTime(0, animationFrameScheduler))
      .subscribe(() => this.scrollUpdated());
    this.scrollingSubscription.add(layoutSub);
  }

  trackByIndex(index: number): number {
    return index;
  }

  updatePageNumber(): void {
    const value = Number(this.form.controls['currentPageNumber'].value);
    if (!Number.isInteger(value) || value < 1 || value > this.totalPages) {
      this.form.controls['currentPageNumber'].setValue(this.currentPageNumber);
    } else if (value !== this.currentPageNumber) {
      this.setPage(value);
    }
  }

  ngOnDestroy(): void {
    this.scrollingSubscription?.unsubscribe();
    this.buffer.reset();
    this.views = [];
  }

  navigateTo(target: 'first' | 'prev' | 'next' | 'last'): void {
    if (target === 'first') this.setPage(1);
    else if (target === 'prev') this.setPage(Math.max(1, this.currentPageNumber - 1));
    else if (target === 'next') this.setPage(Math.min(this.totalPages, this.currentPageNumber + 1));
    else if (target === 'last') this.setPage(this.totalPages);
  }

  protected pageTop(index: number): number {
    return index * this.itemSize;
  }

  protected pageAt(y: number): number {
    return Math.floor(y / this.itemSize);
  }

  setPage(pageNumber: number): void {
    const clamped = Math.max(1, Math.min(pageNumber, this.totalPages));
    const offset = this.pageTop(clamped - 1);
    this.currentPageNumber = clamped;
    this.form.controls['currentPageNumber'].setValue(this.currentPageNumber);
    this.syncPageState(this.currentPageNumber);
    this.firstMyCustomDirective.scrollTo({ top: offset });
  }

  protected setViewport(scale: number, updateView: boolean): void {
    const borderWidth = 2;
    this.scale = scale;
    this.viewport = {
      width: Math.floor(this.pageSize.width * this.scale),
      height: Math.floor(this.pageSize.height * this.scale + borderWidth),
      fontSize: this.defaultFontSize * scale,
    };
    this.itemSize = this.viewport.height;
    if (updateView) {
      this.updateViewsGeometry();
    }
  }

  protected getPageWidthScale(): number {
    const availWidth = this.viewAreaElement?.clientWidth || this.elRef.nativeElement.clientWidth;
    return availWidth / this.pageSize.width;
  }

  protected fitPageWidth(): void {
    this.setScale(this.getPageWidthScale());
  }

  @HostListener('window:resize')
  onResize(): void {
    this.fitPageWidth();
    this.pageNumberBox?.move();
  }

  update(): void {
    if (!this.views.length) return;

    const visible = this._getVisiblePages();
    if (visible.views.length === 0) return;

    const newCacheSize = Math.max(DEFAULT_CACHE_SIZE, 2 * visible.views.length + 1);
    this.buffer.resize(newCacheSize, visible.views);
    this.forceRendering(visible);

    const nextPage = visible.views[0].id;
    this.ngZone.run(() => {
      this.currentPageNumber = nextPage;
      this.form.controls['currentPageNumber'].setValue(this.currentPageNumber);
      this.visibleViews = visible;
      this.loaded = true;
    });
    if (this.initialPageReady) {
      this.syncPageState(nextPage);
    }
  }

  setOutline(outline: SurahOutline): void {
    const y = this.computeOutlineY(outline);
    const offset = this.pageTop(outline.pageIndex) + y;
    this.currentPageNumber = outline.pageIndex + 1;
    this.form.controls['currentPageNumber'].setValue(this.currentPageNumber);
    this.syncPageState(this.currentPageNumber);
    this.firstMyCustomDirective.scrollTo({ top: offset });
  }

  setScale(newScale: number): void {
    if (!this.visibleViews) {
      this.setViewport(newScale, true);
      return;
    }
    if (Math.abs(newScale - this.scale) < 1e-4) {
      return;
    }

    const oldScale = this.scale;
    const pageIndex = (this.visibleViews.first.id - 1) || 0;
    const element = this.views[pageIndex].div;
    const top = this.firstMyCustomDirective.measureScrollOffset('top');
    const offset = (Math.max(0, top - element.offsetTop) / oldScale) * newScale;

    this.ngZone.runOutsideAngular(() => {
      this.setViewport(newScale, true);
      this.firstMyCustomDirective.scrollTo({ top: this.pageTop(pageIndex) + offset });
      this.update();
    });
  }

  isViewFinished(view: TView): boolean {
    return view.renderingState === RenderingStates.FINISHED;
  }

  private getHighestPriority(
    visible: { first: { id: number }; last: { id: number }; views: { view: TView }[] },
    views: TView[],
    scrolledDown: boolean,
    totalPages: number,
  ): TView | null {
    if (visible.views.length === 0) return null;

    for (const item of visible.views) {
      if (!this.isViewFinished(item.view)) return item.view;
    }

    if (scrolledDown) {
      const nextPageIndex = visible.last.id;
      if (views[nextPageIndex] && !this.isViewFinished(views[nextPageIndex]) && nextPageIndex < totalPages) {
        return views[nextPageIndex];
      }
    } else {
      const previousPageIndex = visible.first.id - 2;
      if (views[previousPageIndex] && !this.isViewFinished(views[previousPageIndex])) {
        return views[previousPageIndex];
      }
    }
    return null;
  }

  forceRendering(currentlyVisiblePages?: ReturnType<BaseMushafViewerComponent<TView>['_getVisiblePages']>): boolean {
    const visiblePages = currentlyVisiblePages || this._getVisiblePages();
    const pageView = this.getHighestPriority(visiblePages, this.views, this.scrollState.down, this.totalPages);
    if (pageView) {
      this.buffer.push(pageView);
      return this.renderView(pageView);
    }
    return false;
  }

  protected renderView(view: TView): boolean {
    const oldHigh = this.highestPriorityPage;
    switch (view.renderingState) {
      case RenderingStates.FINISHED:
        return false;
      case RenderingStates.PAUSED:
        this.highestPriorityPage = view;
        view.resume();
        break;
      case RenderingStates.RUNNING:
        this.highestPriorityPage = view;
        break;
      case RenderingStates.INITIAL:
        this.highestPriorityPage = view;
        this.drawView(view)
          .catch(error => console.error(error))
          .finally(() => {
            if (this.views.length) this.forceRendering();
          });
        break;
    }
    if (oldHigh != null && oldHigh !== this.highestPriorityPage) {
      oldHigh.pause();
    }
    return true;
  }

  private _getVisiblePages() {
    const scrollEl = this.firstMyCustomDirective.getElementRef().nativeElement;
    let top = this.firstMyCustomDirective.measureScrollOffset('top');
    if (top < 0) top = 0;
    const bottom = top + scrollEl.clientHeight;
    const left = this.firstMyCustomDirective.measureScrollOffset('start');
    const right = left + scrollEl.clientWidth;

    const firstVisibleIndex = this.pageAt(top);
    const lastVisibleIndex = Math.min(this.totalPages - 1, this.pageAt(bottom));

    const visible: { id: number; x: number; y: number; view: TView; percent: number }[] = [];
    for (let currIndex = firstVisibleIndex; currIndex <= lastVisibleIndex; currIndex++) {
      const view = this.views[currIndex];
      const element = view.div;
      const currentWidth = element.offsetLeft + element.clientLeft;
      const currentHeight = element.offsetTop + element.clientTop;
      const viewWidth = element.clientWidth;
      const viewHeight = element.clientHeight;
      const viewRight = currentWidth + viewWidth;
      const viewBottom = currentHeight + viewHeight;

      const hiddenHeight = Math.max(0, top - currentHeight) + Math.max(0, viewBottom - bottom);
      const hiddenWidth = Math.max(0, left - currentWidth) + Math.max(0, viewRight - right);
      const percent = ((viewHeight - hiddenHeight) * (viewWidth - hiddenWidth) * 100 / viewHeight / viewWidth) | 0;

      visible.push({ id: view.id, x: currentWidth, y: currentHeight, view, percent });
    }

    const first = visible[0];
    const last = visible[visible.length - 1];

    visible.sort((a, b) => {
      const pc = a.percent - b.percent;
      return Math.abs(pc) > 0.001 ? -pc : a.id - b.id;
    });

    return { first, last, views: visible };
  }

  toggleFullScreen(): void {
    const doc = window.document as any;
    const docEl = this.viewAreaElement as any;
    const requestFullScreen = docEl.requestFullscreen || docEl.mozRequestFullScreen || docEl.webkitRequestFullScreen || docEl.msRequestFullscreen;
    const cancelFullScreen = doc.exitFullscreen || doc.mozCancelFullScreen || doc.webkitExitFullscreen || doc.msExitFullscreen;

    if (requestFullScreen && !doc.fullscreenElement && !doc.mozFullScreenElement && !doc.webkitFullscreenElement && !doc.msFullscreenElement) {
      requestFullScreen.call(docEl);
    } else if (cancelFullScreen) {
      cancelFullScreen.call(doc);
    }
  }

  protected scrollUpdated(): void {
    const currentX = this.viewAreaElement.scrollLeft;
    if (currentX !== this.scrollState.lastX) {
      this.scrollState.right = currentX > this.scrollState.lastX;
    }
    this.scrollState.lastX = currentX;

    const currentY = this.viewAreaElement.scrollTop;
    if (currentY !== this.scrollState.lastY) {
      this.scrollState.down = currentY > this.scrollState.lastY;
    }
    this.scrollState.lastY = currentY;

    this.pageNumberBox?.syncToScroll();

    this.ngZone.runOutsideAngular(() => {
      this.update();
    });
  }
}
