export enum LineType {
  Content = 0,
  Sura,
  Basmala,
}

export interface PageGeometry {
  paperWidthMM?: number;
  pageWidth: number;
  pageHeight: number;
  leftMargin: number;
  rightMargin: number;
  topSpace: number;
  lineSpacing: number;
}

// One-based inclusive word ranges or structural references. Only exceptional
// lines need a target width or extra space. The last field is a signed adjustment to the preceding interval (FU).
type Row = [number | 'surah_name' | 'basmallah', number, number?, number?, number?];

interface Layout {
  structureFingerprint: string;
  corpus: string;
  geometry: PageGeometry;
  interline?: { enabled: boolean };
  pages: (string | number)[][][];
}

interface Corpus {
  structureFingerprint: string;
  id: string;
  words: string[];
  titles: string[];
  basmalas: string[];
}

interface LineInfo {
  lineType: LineType;
  lineWidthRatio: number;
  gapBefore: number;
  spacingChange: number;
}

export interface SurahOutline {
  name: string;
  pageIndex: number;
  endPageIndex: number;
  lineIndex: number;
}

export class QuranTextService {
  readonly geometry: PageGeometry;
  readonly textWidth: number;
  readonly adaptiveInterline: boolean;
  readonly quranText: string[][];
  readonly outline: SurahOutline[] = [];
  private readonly quranInfo: LineInfo[][] = [];

  constructor(corpus: Corpus, layout: Layout) {
    if (layout.corpus !== corpus.id || layout.structureFingerprint !== corpus.structureFingerprint) {
      throw new Error('Mismatched Mushaf layout and text');
    }
    this.geometry = layout.geometry;
    this.adaptiveInterline = layout.interline?.enabled ?? false;
    const { pageWidth, leftMargin, rightMargin } = this.geometry;
    this.textWidth = pageWidth - leftMargin - rightMargin;

    this.quranText = layout.pages.map((page, pageIndex) => {
      const pageInfo: LineInfo[] = [];
      this.quranInfo.push(pageInfo);
      return page.map((row, lineIndex) => {
        if (row.length < 2 || row.length > 5 || !row.slice(1).every(Number.isInteger) ||
            !(Number.isInteger(row[0]) || row[0] === 'surah_name' || row[0] === 'basmallah')) {
          throw new Error('Invalid Mushaf layout row');
        }
        const [start, end, width, gapBefore = 0, spacingChange = 0] = row as Row;
        const line = typeof start === 'number'
          ? corpus.words.slice(start - 1, end).join(' ')
          : (start === 'surah_name' ? corpus.titles : corpus.basmalas)[end - 1];
        const lineInfo: LineInfo = {
          lineWidthRatio: width ? width / this.textWidth : 1,
          lineType: start === 'surah_name' ? LineType.Sura :
            start === 'basmallah' ? LineType.Basmala : LineType.Content,
          gapBefore,
          spacingChange,
        };
        pageInfo.push(lineInfo);
        if (lineInfo.lineType === LineType.Sura) {
          this.outline.push({ name: line, pageIndex, endPageIndex: pageIndex, lineIndex });
        } else {
          const currentSurah = this.outline[this.outline.length - 1];
          if (currentSurah) {
            currentSurah.endPageIndex = pageIndex;
          }
        }
        return line;
      });
    });
  }

  getLineInfo(pageIndex: number, lineIndex: number): LineInfo {
    return this.quranInfo[pageIndex][lineIndex];
  }

  get nbPages(): number {
    return this.quranText.length;
  }
}
