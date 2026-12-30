import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { SURAH_NAMES, SurahNameInfo } from '../../services/navigation/surah-names';
import { SurahOutline } from '../../services/qurantext.service';

@Component({
  selector: 'app-mushaf-sidebar',
  templateUrl: './mushaf-sidebar.component.html',
  styleUrls: ['./mushaf-sidebar.component.scss'],
  imports: [CommonModule],
})
export class MushafSidebarComponent {
  @Input() outline: SurahOutline[] = [];
  @Input() fontFamily = 'DigitalKhatt New Madina';
  @Output() outlineSelected = new EventEmitter<SurahOutline>();

  surahInfo(index: number): SurahNameInfo | undefined {
    return SURAH_NAMES[index];
  }

  select(item: SurahOutline): void {
    this.outlineSelected.emit(item);
  }
}
