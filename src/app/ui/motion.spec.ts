import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideIonicAngular } from '@ionic/angular/standalone';

import { HoldConfirmComponent } from './hold-confirm.component';
import { MenuService } from './menu.service';
import { magneticOffset, placeMenu, tiltFor } from './motion';
import { ProgressButtonComponent } from './progress-button.component';
import type { ProgressState } from './progress-button.component';
import { SegmentedComponent } from './segmented.component';

const PHONE = { width: 384, height: 832 };

describe('placeMenu (origin-aware menu)', () => {
  it('opens below a ⋮ button at the top right, right-aligned, growing from its centre', () => {
    const p = placeMenu({ left: 332, top: 8, width: 44, height: 44 }, { width: 220, height: 160 }, PHONE);
    expect(p.above).toBeFalse();
    expect(p.left + 220).toBe(376); // right edges line up
    expect(p.top).toBe(58);
    expect(p.originX).toBe(354 - p.left);
    expect(p.originY).toBe(30 - 58); // the trigger's centre, above the menu
  });

  it('opens left-aligned under a trigger on the left half', () => {
    const p = placeMenu({ left: 16, top: 100, width: 120, height: 44 }, { width: 220, height: 160 }, PHONE);
    expect(p.left).toBe(16);
    expect(p.originX).toBe(60);
  });

  it('flips above a trigger near the bottom and caps its height', () => {
    const p = placeMenu({ left: 300, top: 760, width: 56, height: 56 }, { width: 220, height: 300 }, PHONE);
    expect(p.above).toBeTrue();
    expect(p.top + 300).toBe(754);
    expect(p.originY).toBeGreaterThan(300); // grows up out of the button below it
  });

  it('never leaves the screen', () => {
    const p = placeMenu({ left: 370, top: 8, width: 10, height: 10 }, { width: 500, height: 2000 }, PHONE);
    expect(p.left).toBe(8);
    expect(p.maxHeight).toBeLessThanOrEqual(PHONE.height - 8 - 24);
  });
});

describe('tiltFor (velocity tilt)', () => {
  it('leans with the speed and direction of the drag, within ±2.5°', () => {
    expect(tiltFor(0)).toBe(0);
    expect(tiltFor(1)).toBeCloseTo(1.4);
    expect(tiltFor(-1)).toBeCloseTo(-1.4);
    expect(tiltFor(10)).toBe(2.5);
    expect(tiltFor(-10)).toBe(-2.5);
    expect(tiltFor(0.01)).toBe(0);
  });
});

describe('magneticOffset', () => {
  it('pulls toward the pointer, capped, and lets go outside the radius', () => {
    expect(magneticOffset(0, 0, 72)).toEqual({ x: 0, y: 0 });
    expect(magneticOffset(20, 0, 72)).toEqual({ x: 6, y: 0 });
    expect(magneticOffset(0, -40, 72).y).toBe(-10);
    expect(magneticOffset(65, 0, 72).x).toBeLessThan(10);
    expect(magneticOffset(80, 0, 72)).toEqual({ x: 0, y: 0 });
  });
});

@Component({
  standalone: true,
  imports: [SegmentedComponent],
  template: `<app-segmented label="Filter" [options]="opts" [value]="value()" (valueChange)="value.set($event)" />`,
})
class SegmentedHostComponent {
  readonly opts = [
    { value: 'all', label: 'All 3' },
    { value: 'pending', label: 'Pending 1' },
    { value: 'added', label: 'Added 2' },
  ];
  readonly value = signal('all');
}

describe('SegmentedComponent (tab pill glide)', () => {
  it('moves the pill to the chosen tab and keeps tab semantics', () => {
    const fixture = TestBed.createComponent(SegmentedHostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const pill = el.querySelector<HTMLElement>('.glide-pill')!;
    expect(el.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Filter');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(pill.style.transform).toBe('translateX(calc(0% + 0px))');

    tabs[2].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('added');
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('aria-selected')).toBe('false');
    expect(pill.style.transform).toBe('translateX(calc(200% + 8px))');
  });
});

@Component({
  standalone: true,
  imports: [ProgressButtonComponent],
  template: `<button class="btn-primary" [appProgress]="state()">Send code</button>`,
})
class ProgressHostComponent {
  readonly state = signal<ProgressState>('idle');
}

describe('ProgressButtonComponent (button to progress)', () => {
  it('folds while busy and keeps its accessible name', () => {
    const fixture = TestBed.createComponent(ProgressHostComponent);
    fixture.detectChanges();
    const btn: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(btn.classList).toContain('pb');
    expect(btn.classList).not.toContain('pb-busy');

    fixture.componentInstance.state.set('busy');
    fixture.detectChanges();
    expect(btn.classList).toContain('pb-busy');
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.textContent?.trim()).toBe('Send code');

    fixture.componentInstance.state.set('done');
    fixture.detectChanges();
    expect(btn.classList).toContain('pb-done');
    expect(btn.classList).not.toContain('pb-busy');
  });
});

@Component({
  standalone: true,
  imports: [HoldConfirmComponent],
  template: `<button appHoldConfirm [holdMs]="120" (confirmed)="confirmed = confirmed + 1" (hint)="hints = hints + 1">
    Clear all
  </button>`,
})
class HoldHostComponent {
  confirmed = 0;
  hints = 0;
}

describe('HoldConfirmComponent (hold to confirm)', () => {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  function setup(): { host: HoldHostComponent; btn: HTMLButtonElement } {
    const fixture = TestBed.createComponent(HoldHostComponent);
    fixture.detectChanges();
    return { host: fixture.componentInstance, btn: fixture.nativeElement.querySelector('button') };
  }
  const press = (btn: HTMLElement, type: string): boolean =>
    btn.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0 }));

  it('confirms only after the full hold, and swallows the click that follows', async () => {
    const { host, btn } = setup();
    press(btn, 'pointerdown');
    await wait(220);
    press(btn, 'pointerup');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(host.confirmed).toBe(1);
    expect(host.hints).toBe(0);
  });

  it('a short tap only shows the hint', async () => {
    const { host, btn } = setup();
    press(btn, 'pointerdown');
    await wait(30);
    press(btn, 'pointerup');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await wait(200);
    expect(host.confirmed).toBe(0);
    expect(host.hints).toBe(1);
  });

  it('works by holding Enter', async () => {
    const { host, btn } = setup();
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(220);
    btn.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    expect(host.confirmed).toBe(1);
    expect(host.hints).toBe(0);
  });
});

describe('MenuService (origin-aware menu)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideIonicAngular()] }));
  afterEach(async () => TestBed.inject(MenuService).close());

  function trigger(): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.textContent = '⋮';
    Object.assign(btn.style, { position: 'fixed', top: '8px', right: '8px', width: '44px', height: '44px' });
    document.body.appendChild(btn);
    return btn;
  }

  it('opens a menu next to its trigger, runs the chosen item and returns focus', async () => {
    const menus = TestBed.inject(MenuService);
    const btn = trigger();
    let chosen = '';
    await menus.open(btn, {
      label: 'Card options',
      items: [
        { text: 'Settle this cycle', handler: () => (chosen = 'settle') },
        { text: 'Edit card', handler: () => (chosen = 'edit') },
      ],
    });
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu.getAttribute('aria-label')).toBe('Card options');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.textContent?.trim()).toBe('Settle this cycle');
    await new Promise((r) => setTimeout(r, 450)); // let it finish growing before measuring
    const box = menu.getBoundingClientRect();
    const t = btn.getBoundingClientRect();
    expect(Math.round(box.top)).toBeGreaterThanOrEqual(Math.round(t.bottom));
    expect(Math.abs(box.right - t.right)).toBeLessThan(2);

    menu.querySelectorAll<HTMLElement>('[role="menuitem"]')[1].click();
    await new Promise((r) => setTimeout(r, 300));
    expect(chosen).toBe('edit');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(btn);
    btn.remove();
  });

  it('Escape closes without choosing; arrow keys move between items', async () => {
    const menus = TestBed.inject(MenuService);
    const btn = trigger();
    let chosen = false;
    await menus.open(btn, {
      label: 'Billing cycle',
      items: [
        { text: 'A', checked: true, handler: () => (chosen = true) },
        { text: 'B', checked: false },
      ],
    });
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu.querySelector('[role="menuitemradio"]')?.getAttribute('aria-checked')).toBe('true');
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement?.textContent?.trim()).toBe('B');
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(chosen).toBeFalse();
    btn.remove();
  });
});
