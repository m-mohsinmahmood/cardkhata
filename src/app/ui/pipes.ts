import { Pipe } from '@angular/core';
import type { PipeTransform } from '@angular/core';

import { cycleLabel } from '../core/billing-cycle';
import type { Cycle } from '../core/billing-cycle';
import { formatDayMonth, formatLongDay, formatShortDate, formatTime } from '../core/dates';
import { formatPaisa } from '../core/money';

/** 298140 → "2,981.40" */
@Pipe({ name: 'paisa', standalone: true })
export class PaisaPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return value === null || value === undefined ? '—' : formatPaisa(value);
  }
}

/** 'day' → "25 Oct", 'long' → "Sunday, 25 Oct", 'short' → "Sun, 25 Oct 2026" */
@Pipe({ name: 'day', standalone: true })
export class DayPipe implements PipeTransform {
  transform(iso: string | null | undefined, style: 'day' | 'long' | 'short' = 'day'): string {
    if (!iso) {
      return '';
    }
    return style === 'long' ? formatLongDay(iso) : style === 'short' ? formatShortDate(iso) : formatDayMonth(iso);
  }
}

@Pipe({ name: 'time', standalone: true })
export class TimePipe implements PipeTransform {
  transform(ms: number): string {
    return formatTime(ms);
  }
}

@Pipe({ name: 'cycle', standalone: true })
export class CyclePipe implements PipeTransform {
  transform(cycle: Cycle): string {
    return cycleLabel(cycle);
  }
}

/** "1 charge" / "3 charges" */
@Pipe({ name: 'plural', standalone: true })
export class PluralPipe implements PipeTransform {
  transform(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
  }
}
