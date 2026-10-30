import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

// Stroke icons copied from design/mockups so the app matches them exactly.
type Shape = { d: string } | { circle: [number, number, number] } | { rect: [number, number, number, number, number] };

const ICONS: Record<string, Shape[]> = {
  'chevron-down': [{ d: 'M6 9l6 6 6-6' }],
  'chevron-right': [{ d: 'M9 18l6-6-6-6' }],
  alert: [
    { d: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z' },
    { d: 'M12 9v4' },
    { d: 'M12 17h.01' },
  ],
  plus: [{ d: 'M12 5v14M5 12h14' }],
  home: [{ d: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' }],
  clock: [{ circle: [12, 12, 9] }, { d: 'M12 7v5l3 2' }],
  inbox: [
    { d: 'M22 12h-6l-2 3h-4l-2-3H2' },
    { d: 'M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z' },
  ],
  sliders: [{ d: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6' }],
  back: [{ d: 'M19 12H5M12 19l-7-7 7-7' }],
  more: [{ circle: [12, 5, 1] }, { circle: [12, 12, 1] }, { circle: [12, 19, 1] }],
  pharmacy: [{ d: 'm10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z' }, { d: 'm8.5 8.5 7 7' }],
  food: [
    { d: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2' },
    { d: 'M7 2v20' },
    { d: 'M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7' },
  ],
  fuel: [
    { d: 'M3 22h12' },
    { d: 'M4 9h10' },
    { d: 'M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18' },
    { d: 'M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2 2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5' },
  ],
  other: [{ d: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z' }, { d: 'M3 6h18' }, { d: 'M16 10a4 4 0 0 1-8 0' }],
  fee: [
    { d: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z' },
    { d: 'M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 0 0 4H8' },
    { d: 'M12 17.5v-11' },
  ],
  check: [{ d: 'M20 6 9 17l-5-5' }],
  'arrow-right': [{ d: 'M5 12h14M13 6l6 6-6 6' }],
  share: [
    { circle: [18, 5, 3] },
    { circle: [6, 12, 3] },
    { circle: [18, 19, 3] },
    { d: 'm8.6 13.5 6.8 4M15.4 6.5l-6.8 4' },
  ],
  pencil: [{ d: 'M12 20h9' }, { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z' }],
  message: [{ d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }],
  copy: [{ rect: [9, 9, 13, 13, 2] }, { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
  close: [{ d: 'M18 6 6 18M6 6l12 12' }],
  bell: [{ d: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9' }, { d: 'M10.3 21a1.94 1.94 0 0 0 3.4 0' }],
  search: [{ circle: [11, 11, 8] }, { d: 'm21 21-4.3-4.3' }],
  trash: [
    { d: 'M3 6h18' },
    { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' },
    { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' },
  ],
  lock: [{ rect: [3, 11, 18, 11, 2] }, { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
  refresh: [
    { d: 'M21 12a9 9 0 0 1-15.5 6.2L3 16' },
    { d: 'M3 12a9 9 0 0 1 15.5-6.2L21 8' },
    { d: 'M21 3v5h-5' },
    { d: 'M3 21v-5h5' },
  ],
  download: [{ d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }, { d: 'M7 10l5 5 5-5' }, { d: 'M12 15V3' }],
  upload: [{ d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }, { d: 'M17 8l-5-5-5 5' }, { d: 'M12 3v12' }],
  shield: [{ d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }, { d: 'm9 12 2 2 4-4' }],
  card: [{ rect: [2, 5, 20, 14, 2] }, { d: 'M2 10h20' }],
  calendar: [{ rect: [3, 4, 18, 18, 2] }, { d: 'M16 2v4M8 2v4M3 10h18' }],
  sms: [{ d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }, { d: 'M8 9h8M8 13h5' }],
  battery: [{ rect: [2, 7, 16, 10, 2] }, { d: 'M22 11v2' }, { d: 'M6 10v4M10 10v4' }],
  settle: [{ d: 'M12 2v20' }, { d: 'M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' }],
  select: [{ rect: [3, 3, 18, 18, 4] }, { d: 'm8 12 3 3 5-6' }],
};

@Component({
  selector: 'app-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex shrink-0', 'aria-hidden': 'true' },
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      [attr.stroke-width]="stroke()"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      @for (s of shapes(); track $index) {
        @if (s.d) {
          <path [attr.d]="s.d" />
        } @else if (s.circle) {
          <circle [attr.cx]="s.circle[0]" [attr.cy]="s.circle[1]" [attr.r]="s.circle[2]" />
        } @else if (s.rect) {
          <rect
            [attr.x]="s.rect[0]"
            [attr.y]="s.rect[1]"
            [attr.width]="s.rect[2]"
            [attr.height]="s.rect[3]"
            [attr.rx]="s.rect[4]"
          />
        }
      }
    </svg>
  `,
})
export class IconComponent {
  readonly name = input.required<string>();
  readonly size = input(20);
  readonly stroke = input(2);

  readonly shapes = computed(() =>
    (ICONS[this.name()] ?? []).map((s) => ({
      d: 'd' in s ? s.d : null,
      circle: 'circle' in s ? s.circle : null,
      rect: 'rect' in s ? s.rect : null,
    })),
  );
}
